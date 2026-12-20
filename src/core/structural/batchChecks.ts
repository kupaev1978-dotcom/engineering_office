import type { CalculationStep } from '../calculations/model';
import { checkMasonryPier } from './masonryChecks';
import {
  checkFootingBearing,
  checkRcShearAndCracking,
  checkSlabPunchingShear,
  checkSteelColumnBuckling,
} from './normChecks';

/** Проверки СП, доступные в пакетном режиме по элементам проекта. */
export type BatchCheckKind = 'rc-shear-crack' | 'punching-shear' | 'steel-buckling' | 'footing-bearing' | 'masonry';

export const BATCH_CHECK_LABELS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'СП 63 · Срез и трещины ЖБ',
  'punching-shear': 'СП 63 · Продавливание плиты',
  'steel-buckling': 'СП 16 · Устойчивость стальной стойки',
  'footing-bearing': 'СП 22 · Давление под подошвой',
  masonry: 'СП 15 · Сжатие кладки (простенок)',
};

/** Типы конструктивных элементов, к которым применима проверка. */
export const BATCH_CHECK_ELEMENT_TYPES: Record<BatchCheckKind, readonly string[]> = {
  'rc-shear-crack': ['beam', 'slab', 'wall'],
  'punching-shear': ['slab'],
  'steel-buckling': ['column'],
  'footing-bearing': ['foundation'],
  masonry: ['wall', 'column'],
};

export const BATCH_CHECK_ELEMENT_HINTS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'балки, плиты и стены',
  'punching-shear': 'плиты',
  'steel-buckling': 'колонны',
  'footing-bearing': 'фундаменты',
  masonry: 'стены и простенки',
};

/** Нагрузка, которая в пакетном режиме задаётся отдельно для каждого элемента. */
export const BATCH_LOAD_LABELS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'Q, кН',
  'punching-shear': 'F, кН',
  'steel-buckling': 'N, кН',
  'footing-bearing': 'N, кН',
  masonry: 'N, кН',
};

export interface BatchCheckElement {
  id: string;
  code: string;
  name: string;
  elementType: string;
}

export type BatchCheckInput =
  | { kind: 'rc-shear-crack'; args: Parameters<typeof checkRcShearAndCracking>[0] }
  | { kind: 'punching-shear'; args: Parameters<typeof checkSlabPunchingShear>[0] }
  | { kind: 'steel-buckling'; args: Parameters<typeof checkSteelColumnBuckling>[0] }
  | { kind: 'footing-bearing'; args: Parameters<typeof checkFootingBearing>[0] }
  | { kind: 'masonry'; args: Parameters<typeof checkMasonryPier>[0] };

export interface BatchCheckOutcome {
  elementId: string;
  code: string;
  name: string;
  elementType: string;
  kind: BatchCheckKind;
  passes: boolean;
  headline: string;
  details: Array<{ label: string; value: string }>;
  steps: CalculationStep[];
  error?: string;
}

/** Подставляет индивидуальную нагрузку элемента в общие параметры проверки. */
export function applyBatchLoad(input: BatchCheckInput, load: number): BatchCheckInput {
  if (input.kind === 'rc-shear-crack') return { kind: input.kind, args: { ...input.args, shearForceKN: load } };
  if (input.kind === 'punching-shear') return { kind: input.kind, args: { ...input.args, forceKN: load } };
  if (input.kind === 'steel-buckling') return { kind: input.kind, args: { ...input.args, axialForceKN: load } };
  if (input.kind === 'masonry') return { kind: input.kind, args: { ...input.args, axialForceKN: load } };
  return { kind: input.kind, args: { ...input.args, verticalLoadKN: load } };
}

function buildOutcome(el: BatchCheckElement, input: BatchCheckInput): BatchCheckOutcome {
  if (input.kind === 'rc-shear-crack') {
    const r = checkRcShearAndCracking(input.args);
    const passes = r.shearPasses && r.crackPasses;
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes,
      headline: `Q=${input.args.shearForceKN} кН ≤ Q_ult=${r.totalShearCapacityKN.toFixed(1)} кН · a_crc=${r.crackWidthMm.toFixed(3)} мм ≤ ${r.crackLimitMm} мм`,
      details: [
        { label: 'Q_ult', value: `${r.totalShearCapacityKN.toFixed(1)} кН` },
        { label: 'a_crc', value: `${r.crackWidthMm.toFixed(3)} мм` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'punching-shear') {
    const r = checkSlabPunchingShear(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `F=${input.args.forceKN} кН · F_b,ult=${r.concreteCapacityKN.toFixed(1)} кН · использование ${(r.totalUtilization * 100).toFixed(0)}%`,
      details: [
        { label: 'F_b,ult', value: `${r.concreteCapacityKN.toFixed(1)} кН` },
        { label: 'Использование', value: `${(r.totalUtilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'steel-buckling') {
    const r = checkSteelColumnBuckling(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `λ=${r.slenderness.toFixed(1)} · φ=${r.phi.toFixed(3)} · σ=${r.actualStressMPa.toFixed(1)} / ${r.criticalStressMPa.toFixed(1)} МПа`,
      details: [
        { label: 'Гибкость λ', value: r.slenderness.toFixed(1) },
        { label: 'Коэффициент φ', value: r.phi.toFixed(3) },
        { label: 'Напряжение σ', value: `${r.actualStressMPa.toFixed(1)} МПа` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'masonry') {
    const r = checkMasonryPier(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N=${input.args.axialForceKN} кН ${r.passes ? '≤' : '>'} N_ult=${r.capacityKN.toFixed(1)} кН · λ=${r.slenderness.toFixed(1)} · φ=${r.phi.toFixed(3)}`,
      details: [
        { label: 'Несущая способность N_ult', value: `${r.capacityKN.toFixed(1)} кН` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
        { label: 'Гибкость λ_h', value: r.slenderness.toFixed(1) },
      ],
      steps: r.steps,
    };
  }
  const r = checkFootingBearing(input.args);
  return {
    elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
    kind: input.kind, passes: r.passes,
    headline: `p=${r.pAvgKPa.toFixed(1)} кПа · p_max=${r.pMaxKPa.toFixed(1)} кПа при R=${input.args.soilResistanceKPa} кПа`,
    details: [
      { label: 'p среднее', value: `${r.pAvgKPa.toFixed(1)} кПа` },
      { label: 'p_max', value: `${r.pMaxKPa.toFixed(1)} кПа` },
      { label: 'p_min', value: `${r.pMinKPa.toFixed(1)} кПа` },
    ],
    steps: r.steps,
  };
}

/**
 * Прогоняет проверку по списку элементов: общие параметры берутся из формы,
 * а нагрузка подставляется индивидуально через {@link applyBatchLoad}.
 */
export function runBatchCheck(
  input: BatchCheckInput,
  elements: readonly BatchCheckElement[],
  loadByElement?: Readonly<Record<string, number>>,
): BatchCheckOutcome[] {
  return elements.map(el => {
    try {
      const load = loadByElement?.[el.id];
      const effective = typeof load === 'number' && Number.isFinite(load) ? applyBatchLoad(input, load) : input;
      return buildOutcome(el, effective);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Проверьте числовые параметры.';
      return {
        elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
        kind: input.kind, passes: false,
        headline: message,
        details: [],
        steps: [],
        error: message,
      };
    }
  });
}

/** Сводка по пакетному прогону: сколько прошло и список не прошедших. */
export function summarizeBatchOutcomes(outcomes: readonly BatchCheckOutcome[]): {
  total: number;
  passed: number;
  failed: BatchCheckOutcome[];
} {
  const failed = outcomes.filter(o => !o.passes);
  return { total: outcomes.length, passed: outcomes.length - failed.length, failed };
}
