import type { CalculationStep } from '../calculations/model';
import { checkMasonryPier } from './masonryChecks';
import {
  checkFootingBearing,
  checkRcAdoptedReinforcement,
  checkRcShearAndCracking,
  checkRcSlabShear,
  checkSlabPunchingShear,
  checkSteelColumnBuckling,
} from './normChecks';
import { checkSteelLocalStability, checkSteelWebPanel } from './steelLocalStability';
import { checkSteelCorbel } from './steelCorbel';
import { checkBoltedConnection, checkFilletWeld, checkFrictionConnection, checkTimberElementSp64 } from './loadsAndElements';
import { checkPileFullSp24 } from './pileChecksSp24';
import { checkMasonryAnchor } from './masonryAnchors';
import { FIRE_MEMBER_KIND_LABELS, checkFireResistance } from './fireResistance';
import { analyzeStripOnElasticFoundation, checkFoundationSlabEccentric } from './elasticFoundation';
import { checkLiftingTraverse, checkMountingLoop } from '../field/mountingLoopsAndTraverse';

/** Проверки СП, доступные в пакетном режиме по элементам проекта. */
export type BatchCheckKind =
  | 'rc-shear-crack' | 'punching-shear' | 'rc-adopted-rebar' | 'rc-slab-transverse'
  | 'steel-buckling' | 'footing-bearing' | 'masonry'
  | 'steel-local' | 'steel-web-panel' | 'steel-corbel'
  | 'steel-bolts' | 'steel-friction' | 'steel-weld'
  | 'masonry-anchor'
  | 'mounting-loops' | 'lifting-traverse'
  | 'fire-resistance'
  | 'elastic-strip' | 'elastic-slab' | 'pile-sp24' | 'timber-sp64';

export const BATCH_CHECK_LABELS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'СП 63 · Срез и трещины ЖБ (хомуты, отгибы)',
  'punching-shear': 'СП 63 · Продавливание плиты',
  'rc-adopted-rebar': 'СП 63 · Принятое армирование по прочности',
  'rc-slab-transverse': 'СП 63 · Поперечная арматура плиты (срез)',
  'steel-buckling': 'СП 16 · Устойчивость стальной стойки',
  'steel-local': 'СП 16 · Местная устойчивость стенки и полки',
  'steel-web-panel': 'СП 16 · Устойчивость отсека стенки (п. 8.5.2)',
  'steel-corbel': 'СП 16 · Консоль и кронштейн',
  'steel-bolts': 'СП 16 · Болты: срез, растяжение, срез+растяжение',
  'steel-friction': 'СП 16 · Фрикционный стык',
  'steel-weld': 'СП 16 · Угловой шов (R_wf и R_wz)',
  'masonry': 'СП 15 · Сжатие кладки (простенок)',
  'masonry-anchor': 'СП 15 · Анкер в кладку',
  'footing-bearing': 'СП 22 · Давление под подошвой',
  'elastic-strip': 'СП 22 · Лента на упругом основании',
  'elastic-slab': 'СП 22 · Плита на упругом основании',
  'pile-sp24': 'СП 24 · Сваи: осадка, горизонт, трение',
  'timber-sp64': 'СП 64 · Дерево: изгиб, скалывание, смятие, устойчивость',
  'fire-resistance': 'СП 2.13130 · Огнестойкость конструкции',
  'mounting-loops': 'Монтажные петли ЖБ (СП 63)',
  'lifting-traverse': 'Траверса для подъёма (СП 16)',
};

export const BATCH_CHECK_SHORT_LABELS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'Срез и трещины',
  'punching-shear': 'Продавливание',
  'rc-adopted-rebar': 'Принятая арматура',
  'rc-slab-transverse': 'Срез плиты',
  'steel-buckling': 'Устойчивость стойки',
  'steel-local': 'Местная устойчивость',
  'steel-web-panel': 'Отсек стенки',
  'steel-corbel': 'Консоль',
  'steel-bolts': 'Болты (N–V)',
  'steel-friction': 'Фрикционный стык',
  'steel-weld': 'Шов R_wf/R_wz',
  'masonry': 'Сжатие кладки',
  'masonry-anchor': 'Анкер в кладку',
  'footing-bearing': 'Подошва',
  'elastic-strip': 'Лента на осн.',
  'elastic-slab': 'Плита на осн.',
  'pile-sp24': 'Сваи СП 24',
  'timber-sp64': 'Дерево СП 64',
  'fire-resistance': 'Огнестойкость',
  'mounting-loops': 'Монтажные петли',
  'lifting-traverse': 'Траверса',
};

/** Порядок видов проверок в пакетном режиме и в сводной таблице. */
export const ALL_BATCH_CHECK_KINDS: readonly BatchCheckKind[] = [
  'rc-shear-crack', 'punching-shear', 'rc-adopted-rebar', 'rc-slab-transverse',
  'steel-buckling', 'steel-local', 'steel-web-panel', 'steel-corbel',
  'steel-bolts', 'steel-friction', 'steel-weld',
  'masonry', 'masonry-anchor',
  'footing-bearing', 'elastic-strip', 'elastic-slab', 'pile-sp24',
  'timber-sp64',
  'fire-resistance',
  'mounting-loops', 'lifting-traverse',
];

/** Типы конструктивных элементов, к которым применима проверка. */
export const BATCH_CHECK_ELEMENT_TYPES: Record<BatchCheckKind, readonly string[]> = {
  'rc-shear-crack': ['beam', 'slab', 'wall'],
  'punching-shear': ['slab'],
  'rc-adopted-rebar': ['beam', 'slab', 'column'],
  'rc-slab-transverse': ['slab'],
  'steel-buckling': ['column'],
  'steel-local': ['beam', 'column'],
  'steel-web-panel': ['beam'],
  'steel-corbel': ['beam', 'column'],
  'steel-bolts': ['beam', 'column'],
  'steel-friction': ['beam', 'column'],
  'steel-weld': ['beam', 'column'],
  'footing-bearing': ['foundation'],
  'masonry': ['wall', 'column'],
  'masonry-anchor': ['wall', 'column'],
  'elastic-strip': ['foundation'],
  'elastic-slab': ['foundation'],
  'pile-sp24': ['foundation'],
  'timber-sp64': ['beam', 'column'],
  'fire-resistance': ['column', 'beam', 'slab'],
  'mounting-loops': ['slab', 'beam', 'column', 'wall', 'foundation', 'stair'],
  'lifting-traverse': ['slab', 'beam', 'column', 'wall', 'foundation', 'stair'],
};

export const BATCH_CHECK_ELEMENT_HINTS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'балки, плиты и стены',
  'punching-shear': 'плиты',
  'rc-adopted-rebar': 'балки, плиты и колонны',
  'rc-slab-transverse': 'плиты',
  'steel-buckling': 'колонны',
  'steel-local': 'балки и колонны (двутавр)',
  'steel-web-panel': 'балки (двутавр)',
  'steel-corbel': 'балки и колонны',
  'steel-bolts': 'балки и колонны',
  'steel-friction': 'балки и колонны',
  'steel-weld': 'балки и колонны',
  'footing-bearing': 'фундаменты',
  'masonry': 'стены и простенки',
  'masonry-anchor': 'стены и простенки',
  'elastic-strip': 'фундаменты (лента)',
  'elastic-slab': 'фундаменты (плита)',
  'pile-sp24': 'свайные фундаменты',
  'timber-sp64': 'деревянные балки и стойки',
  'fire-resistance': 'колонны, балки и плиты',
  'mounting-loops': 'сборные ЖБ элементы',
  'lifting-traverse': 'тяжёлые элементы',
};

/** Нагрузка (или иной индивидуальный параметр), которая задаётся отдельно для каждого элемента. */
export const BATCH_LOAD_LABELS: Record<BatchCheckKind, string> = {
  'rc-shear-crack': 'Q, кН',
  'punching-shear': 'F, кН',
  'rc-adopted-rebar': 'M, кН·м',
  'rc-slab-transverse': 'Q, кН/м',
  'steel-buckling': 'N, кН',
  'footing-bearing': 'N, кН',
  'masonry': 'N, кН',
  'steel-local': 'λ (колонны)',
  'steel-web-panel': 'M, кН·м',
  'steel-corbel': 'P, кН',
  'steel-bolts': 'V, кН',
  'steel-friction': 'N, кН',
  'steel-weld': 'N, кН',
  'masonry-anchor': 'N, кН',
  'elastic-strip': 'q, кН/м',
  'elastic-slab': 'N, кН',
  'pile-sp24': 'N, кН',
  'timber-sp64': 'q, кН/м',
  'fire-resistance': 'η_fi',
  'mounting-loops': 'G, т',
  'lifting-traverse': 'G, т',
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
  | { kind: 'rc-adopted-rebar'; args: Parameters<typeof checkRcAdoptedReinforcement>[0] }
  | { kind: 'rc-slab-transverse'; args: Parameters<typeof checkRcSlabShear>[0] }
  | { kind: 'steel-buckling'; args: Parameters<typeof checkSteelColumnBuckling>[0] }
  | { kind: 'steel-web-panel'; args: Parameters<typeof checkSteelWebPanel>[0] }
  | { kind: 'footing-bearing'; args: Parameters<typeof checkFootingBearing>[0] }
  | { kind: 'masonry'; args: Parameters<typeof checkMasonryPier>[0] }
  | { kind: 'steel-local'; args: Parameters<typeof checkSteelLocalStability>[0] }
  | { kind: 'steel-corbel'; args: Parameters<typeof checkSteelCorbel>[0] }
  | { kind: 'steel-bolts'; args: Parameters<typeof checkBoltedConnection>[0] }
  | { kind: 'steel-friction'; args: Parameters<typeof checkFrictionConnection>[0] }
  | { kind: 'steel-weld'; args: Parameters<typeof checkFilletWeld>[0] }
  | { kind: 'masonry-anchor'; args: Parameters<typeof checkMasonryAnchor>[0] }
  | { kind: 'mounting-loops'; args: Parameters<typeof checkMountingLoop>[0] }
  | { kind: 'lifting-traverse'; args: Parameters<typeof checkLiftingTraverse>[0] }
  | { kind: 'fire-resistance'; args: Parameters<typeof checkFireResistance>[0] }
  | { kind: 'elastic-strip'; args: Parameters<typeof analyzeStripOnElasticFoundation>[0] }
  | { kind: 'elastic-slab'; args: Parameters<typeof checkFoundationSlabEccentric>[0] }
  | { kind: 'pile-sp24'; args: Parameters<typeof checkPileFullSp24>[0] }
  | { kind: 'timber-sp64'; args: Parameters<typeof checkTimberElementSp64>[0] };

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
  if (input.kind === 'rc-adopted-rebar') return { kind: input.kind, args: { ...input.args, designMomentKNM: load } };
  if (input.kind === 'rc-slab-transverse') return { kind: input.kind, args: { ...input.args, shearForceKNPerM: load } };
  if (input.kind === 'steel-buckling') return { kind: input.kind, args: { ...input.args, axialForceKN: load } };
  if (input.kind === 'steel-web-panel') return { kind: input.kind, args: { ...input.args, momentKNM: load } };
  if (input.kind === 'masonry') return { kind: input.kind, args: { ...input.args, axialForceKN: load } };
  if (input.kind === 'steel-local') return { kind: input.kind, args: { ...input.args, memberSlenderness: load } };
  if (input.kind === 'steel-bolts') return { kind: input.kind, args: { ...input.args, shearForceKN: load } };
  if (input.kind === 'steel-friction') return { kind: input.kind, args: { ...input.args, shearForceKN: load } };
  if (input.kind === 'steel-weld') return { kind: input.kind, args: { ...input.args, forceKN: load } };
  if (input.kind === 'steel-corbel') {
    return {
      kind: input.kind,
      args: input.args.loadKind === 'uniform'
        ? { ...input.args, uniformLoadKNM: load }
        : { ...input.args, pointLoadKN: load },
    };
  }
  if (input.kind === 'masonry-anchor') return { kind: input.kind, args: { ...input.args, tensionKN: load } };
  if (input.kind === 'mounting-loops') return { kind: input.kind, args: { ...input.args, elementMassTons: load } };
  if (input.kind === 'lifting-traverse') return { kind: input.kind, args: { ...input.args, loadMassTons: load } };
  if (input.kind === 'fire-resistance') return { kind: input.kind, args: { ...input.args, loadUtilization: load } };
  if (input.kind === 'elastic-strip') return { kind: input.kind, args: { ...input.args, uniformLoadKNPerM: load } };
  if (input.kind === 'elastic-slab') return { kind: input.kind, args: { ...input.args, verticalLoadKN: load } };
  if (input.kind === 'pile-sp24') return { kind: input.kind, args: { ...input.args, verticalLoadKN: load } };
  if (input.kind === 'timber-sp64') return { kind: input.kind, args: { ...input.args, uniformLoadKNM: load } };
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
      headline: `F=${input.args.forceKN} кН · F_b,ult=${r.concreteCapacityKN.toFixed(1)} кН · использование ${(r.totalUtilization * 100).toFixed(0)}%${r.needsShearRebar ? (r.exceedsUpperLimit ? ' · превышен предел 2·F_b,ult' : ' · требуется поперечная арматура') : ''}`,
      details: [
        { label: 'F_b,ult', value: `${r.concreteCapacityKN.toFixed(1)} кН` },
        { label: 'Использование', value: `${(r.totalUtilization * 100).toFixed(0)} %` },
        { label: 'Поперечная арматура', value: r.needsShearRebar ? (r.exceedsUpperLimit ? 'недостаточно (2·F_b,ult)' : `требуется q_sw=${r.requiredQswKNPerM.toFixed(1)} кН/м, шаг ≤ ${r.recommendedStirrupSpacingMm} мм`) : 'не требуется' },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'rc-adopted-rebar') {
    const r = checkRcAdoptedReinforcement(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `${r.sectionKind === 'column' ? 'N·e' : 'M'}=${r.designMomentKNM.toFixed(1)} кН·м ${r.passes ? '≤' : '>'} M_ult=${r.ultimateMomentKNM.toFixed(1)} кН·м · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'M_ult по принятому армированию', value: `${r.ultimateMomentKNM.toFixed(1)} кН·м` },
        { label: 'Высота сжатой зоны x', value: `${r.compressionZoneHeightMm.toFixed(1)} мм (ξ=${r.xi.toFixed(3)})` },
        { label: 'Процент армирования μ', value: `${r.rebarPercent.toFixed(3)} % (минимум ${r.minRebarPercent} %)` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'rc-slab-transverse') {
    const r = checkRcSlabShear(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.shearPasses,
      headline: `Q=${input.args.shearForceKNPerM} кН/м ${r.shearPasses ? '≤' : '>'} Q_ult=${r.totalShearCapacityKNPerM.toFixed(1)} кН/м · ${r.transverseRequired ? (r.shearPasses ? 'требуется поперечная арматура' : 'поперечная арматура недостаточна') : 'поперечная арматура не требуется'}`,
      details: [
        { label: 'Q_b бетона', value: `${r.concreteCapacityKNPerM.toFixed(1)} кН/м` },
        { label: 'Q_max полосы', value: `${r.maxConcreteStrutKNPerM.toFixed(1)} кН/м` },
        { label: 'Требуемая поперечная арматура q_sw', value: r.transverseRequired ? `${r.requiredQswKNPerM.toFixed(1)} кН/м (шаг ≤ ${r.recommendedStirrupSpacingMm} мм)` : 'не требуется' },
        { label: 'Использование', value: `${((input.args.shearForceKNPerM / Math.max(1e-9, r.totalShearCapacityKNPerM)) * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'steel-web-panel') {
    const r = checkSteelWebPanel(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `σ=${r.sigmaMPa.toFixed(1)} МПа/σ_cr=${r.sigmaCrMPa.toFixed(0)} · τ=${r.tauMPa.toFixed(1)} МПа/τ_cr=${r.tauCrMPa.toFixed(0)} · использование ${(r.utilization * 100).toFixed(0)}%${r.checkRequired ? '' : ' (проверка не требуется)'}`,
      details: [
        { label: 'λ̄_w', value: `${r.webSlenderness.toFixed(2)} (предел ${r.webSlendernessLimit.toFixed(1)})` },
        { label: 'σ / σ_cr', value: `${r.sigmaMPa.toFixed(1)} / ${r.sigmaCrMPa.toFixed(1)} МПа` },
        { label: 'τ / τ_cr', value: `${r.tauMPa.toFixed(1)} / ${r.tauCrMPa.toFixed(1)} МПа` },
        { label: 'σ_loc / σ_loc,cr', value: r.sigmaLocMPa > 0 ? `${r.sigmaLocMPa.toFixed(1)} / ${r.sigmaLocCrMPa.toFixed(1)} МПа` : '0' },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'steel-bolts') {
    const r = checkBoltedConnection(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `V=${input.args.shearForceKN} кН · N_t=${input.args.tensionForceKN ?? 0} кН · срез ${(r.shearUtilization * 100).toFixed(0)}% · растяжение ${(r.tensionUtilization * 100).toFixed(0)}% · N–V ${(r.combinedUtilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Срез/смятие одного болта', value: `${Math.min(r.oneBoltShearKN, r.oneBoltBearingKN).toFixed(1)} кН` },
        { label: 'Растяжение одного болта N_bt', value: `${r.oneBoltTensionKN.toFixed(1)} кН` },
        { label: 'Группа на срез N_cap', value: `${r.totalCapacityKN.toFixed(1)} кН` },
        { label: 'Совместная проверка (190)', value: `${(r.combinedUtilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'steel-friction') {
    const r = checkFrictionConnection(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N=${input.args.shearForceKN} кН ${r.passes ? '≤' : '>'} N_cap=${r.totalCapacityKN.toFixed(1)} кН · Q_bh=${r.qbhPerPlaneKN.toFixed(2)} кН/плоск. · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Q_bh на плоскость трения', value: `${r.qbhPerPlaneKN.toFixed(2)} кН` },
        { label: 'μ / γ_h', value: `${r.mu} / ${r.gammaH.toFixed(2)}` },
        { label: 'γ_b (число болтов)', value: r.gammaB.toFixed(1) },
        { label: 'Несущая способность N_cap', value: `${r.totalCapacityKN.toFixed(1)} кН` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'steel-weld') {
    const r = checkFilletWeld(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N=${input.args.forceKN} кН ${r.passes ? '≤' : '>'} N_w=${r.capacityKN.toFixed(1)} кН · шов ${(r.utilizationWeldMetal * 100).toFixed(0)}% · сплавление ${(r.utilizationFusion * 100).toFixed(0)}%`,
      details: [
        { label: 'По металлу шва N_wf', value: `${r.capWeldMetalKN.toFixed(1)} кН` },
        { label: 'По границе сплавления N_wz', value: `${r.capFusionKN.toFixed(1)} кН` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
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
  if (input.kind === 'steel-local') {
    const r = checkSteelLocalStability(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `λ̄_w=${r.webSlenderness.toFixed(2)} ${r.webPasses ? '≤' : '>'} ${r.webLimit.toFixed(2)} · пояс ${r.flangeSlenderness.toFixed(1)} ${r.flangePasses ? '≤' : '>'} ${r.flangeLimit.toFixed(1)} · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Условная гибкость стенки λ̄_w', value: `${r.webSlenderness.toFixed(2)} (предел ${r.webLimit.toFixed(2)})` },
        { label: 'Свес сжатого пояса b_ef/t_f', value: `${r.flangeSlenderness.toFixed(2)} (предел ${r.flangeLimit.toFixed(2)})` },
        { label: 'Поперечные рёбра жёсткости', value: r.stiffenersRequired ? `требуются, шаг ≤ ${r.stiffenerSpacingMaxMm} мм` : 'не требуются' },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'steel-corbel') {
    const r = checkSteelCorbel(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `M=${r.momentKNM.toFixed(1)} кН·м · σ=${r.bendingStressMPa.toFixed(1)}/${input.args.ryMPa} МПа · f=${r.deflectionMm.toFixed(1)}/${r.deflectionLimitMm.toFixed(1)} мм · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Профиль', value: r.profile.name },
        { label: 'Напряжение σ', value: `${r.bendingStressMPa.toFixed(1)} МПа` },
        { label: 'Общая устойчивость φ_b', value: `${r.lateralPhiB.toFixed(3)} (${r.lateralPasses ? 'проходит' : 'не проходит'})` },
        { label: 'Прогиб f', value: `${r.deflectionMm.toFixed(1)} / ${r.deflectionLimitMm.toFixed(1)} мм` },
        { label: 'Сварной шов', value: `${r.weldStressMPa.toFixed(1)} МПа (${r.weldPasses ? 'проходит' : 'не проходит'})` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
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
  if (input.kind === 'masonry-anchor') {
    const r = checkMasonryAnchor(input.args);
    const tensionCapacityKN = Math.min(r.pulloutCapacityKN, r.steelTensionCapacityKN);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N=${input.args.tensionKN} кН ≤ ${tensionCapacityKN.toFixed(1)} кН · V=${input.args.shearKN} кН ≤ ${r.shearCapacityKN.toFixed(1)} кН · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Вырыв по кладке', value: `${r.pulloutCapacityKN.toFixed(1)} кН` },
        { label: 'Растяжение стали анкеров', value: `${r.steelTensionCapacityKN.toFixed(1)} кН` },
        { label: 'Срез (сталь / кладка)', value: `${r.shearCapacitySteelKN.toFixed(1)} / ${r.shearCapacityMasonryKN.toFixed(1)} кН` },
        { label: 'Растяжение на крайний анкер', value: `${r.maxTensionPerAnchorKN.toFixed(1)} кН` },
        { label: 'Минимальная глубина анкеровки', value: `${r.minEmbedmentMm.toFixed(0)} мм` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'mounting-loops') {
    const r = checkMountingLoop(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N_п=${r.tensionPerLoopKN.toFixed(2)} кН · A_s,тр=${r.requiredAreaMm2.toFixed(0)} мм² ≤ ${r.providedAreaMm2.toFixed(0)} мм² (Ø${input.args.providedDiameterMm} мм) · анкеровка ${input.args.anchorageLengthMm}/${r.minAnchorageMm} мм · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Растяжение в одной петле', value: `${r.tensionPerLoopKN.toFixed(2)} кН` },
        { label: 'Рабочих петель', value: String(r.effectiveLoops) },
        { label: 'Требуемая площадь петли', value: `${r.requiredAreaMm2.toFixed(1)} мм²` },
        { label: 'Требуемый диаметр', value: `Ø${r.selectedDiameterMm} мм` },
        { label: 'Минимальная анкеровка', value: `${r.minAnchorageMm} мм` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'lifting-traverse') {
    const r = checkLiftingTraverse(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N_в=${r.branchTensionKN.toFixed(1)} кН · H=${r.horizontalThrustKN.toFixed(1)} кН · σ=${r.totalStressMPa.toFixed(1)} МПа · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Усилие в ветви', value: `${r.branchTensionKN.toFixed(2)} кН` },
        { label: 'Горизонтальный распор H', value: `${r.horizontalThrustKN.toFixed(2)} кН` },
        { label: 'Момент в трубе M', value: `${r.momentKNM.toFixed(3)} кН·м` },
        { label: 'Напряжение σ', value: `${r.totalStressMPa.toFixed(1)} МПа` },
        { label: 'Срез стенки трубы τ', value: `${r.shearStressMPa.toFixed(1)} МПа` },
        { label: 'Шов проушины τ_w', value: `${r.weldStressMPa.toFixed(1)} МПа` },
        { label: 'Использование', value: `${(r.utilization * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'fire-resistance') {
    const r = checkFireResistance(input.args);
    const protectionText = r.memberKind === 'steel'
      ? (r.protectionRequired
        ? `требуется: ${r.firePaintThicknessMm !== null ? r.firePaintThicknessMm.toFixed(2) : '—'} мм (${r.firePaintRateKgPerM2 !== null ? r.firePaintRateKgPerM2.toFixed(2) : '—'} кг/м²)`
        : 'не требуется')
      : '— (ЖБ)';
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `предел ${r.actualRatingLabel} (${r.actualResistanceMin.toFixed(0)} мин) ${r.passes ? '≥' : '<'} требуемого ${r.requiredRatingLabel} (${r.requiredRatingMin} мин)`,
      details: [
        { label: 'Вид конструкции', value: FIRE_MEMBER_KIND_LABELS[r.memberKind] },
        { label: 'Требуемый предел', value: `${r.requiredRatingLabel} (${r.requiredRatingMin} мин)` },
        { label: 'Расчётный предел', value: `${r.actualRatingLabel} (${r.actualResistanceMin.toFixed(1)} мин)` },
        { label: 'Огнезащитное покрытие', value: protectionText },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'elastic-strip') {
    const r = analyzeStripOnElasticFoundation(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `p_max=${r.maxPressureKPa.toFixed(1)} кПа (предел ${r.edgeLimitKPa.toFixed(1)} кПа) · осадка ${r.maxSettlementMm.toFixed(1)}/${r.allowableSettlementMm} мм · M_max=${r.maxMomentKNM.toFixed(1)} кН·м`,
      details: [
        { label: 'Максимальное давление p_max', value: `${r.maxPressureKPa.toFixed(1)} кПа` },
        { label: 'Предельное краевое давление k·R', value: `${r.edgeLimitKPa.toFixed(1)} кПа` },
        { label: 'Максимальная осадка', value: `${r.maxSettlementMm.toFixed(1)} / ${r.allowableSettlementMm} мм` },
        { label: 'Максимальный момент', value: `${r.maxMomentKNM.toFixed(1)} кН·м` },
        { label: 'Максимальная поперечная сила', value: `${r.maxShearKN.toFixed(1)} кН` },
        { label: 'Невязка равновесия', value: `${r.equilibriumErrorPct.toFixed(2)} %` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'elastic-slab') {
    const r = checkFoundationSlabEccentric(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `p_max=${r.maxPressureKPa.toFixed(1)} кПа (предел ${r.edgeLimitKPa.toFixed(1)} кПа) · крен ${(r.maxTilt * 1000).toFixed(2)}‰ · осадка ${r.maxSettlementMm.toFixed(1)}/${r.settlementLimitMm} мм`,
      details: [
        { label: 'Среднее давление', value: `${r.averagePressureKPa.toFixed(1)} кПа` },
        { label: 'Максимальное давление p_max', value: `${r.maxPressureKPa.toFixed(1)} кПа` },
        { label: 'Предельное краевое давление k·R', value: `${r.edgeLimitKPa.toFixed(1)} кПа` },
        { label: 'Контакт подошвы', value: `${(r.contactFraction * 100).toFixed(0)} %` },
        { label: 'Крен', value: `${(r.maxTilt * 1000).toFixed(2)} ‰ (предел ${(r.tiltLimit * 1000).toFixed(2)} ‰)` },
        { label: 'Максимальная осадка', value: `${r.maxSettlementMm.toFixed(1)} / ${r.settlementLimitMm} мм` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'pile-sp24') {
    const r = checkPileFullSp24(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `N_max=${r.maxPileLoadKN.toFixed(1)} / ${r.allowPileKN.toFixed(1)} кН · s_гр=${r.groupSettlementMm.toFixed(1)} мм · u=${r.horizontalDisplacementMm.toFixed(1)} мм · использование ${(r.utilization * 100).toFixed(0)}%`,
      details: [
        { label: 'Несущая способность сваи N_доп', value: `${r.allowPileKN.toFixed(1)} кН (N_max ${r.maxPileLoadKN.toFixed(1)} кН)` },
        { label: 'Осадка одиночной / группы', value: `${r.singleSettlementMm.toFixed(1)} / ${r.groupSettlementMm.toFixed(1)} мм (предел ${r.allowableSettlementMm} мм)` },
        { label: 'Горизонтальное перемещение', value: `${r.horizontalDisplacementMm.toFixed(2)} мм (предел ${r.horizontalAllowanceMm} мм)` },
        { label: 'Отрицательное трение F_neg', value: `${r.negativeFrictionKN.toFixed(1)} кН` },
      ],
      steps: r.steps,
    };
  }
  if (input.kind === 'timber-sp64') {
    const r = checkTimberElementSp64(input.args);
    return {
      elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
      kind: input.kind, passes: r.passes,
      headline: `σ=${r.bendingStressMPa.toFixed(1)} МПа · τ=${r.shearStressMPa.toFixed(2)} МПа · σ_cm90=${r.bearingStressMPa.toFixed(2)} МПа · φ_м=${r.lateralPhi.toFixed(2)} · исп. ${(Math.max(r.bendingRatio, r.shearRatio, r.bearingRatio, r.lateralRatio, r.compRatio) * 100).toFixed(0)}%`,
      details: [
        { label: 'Изгиб', value: `${(r.bendingRatio * 100).toFixed(0)} %` },
        { label: 'Скалывание', value: `${(r.shearRatio * 100).toFixed(0)} %` },
        { label: 'Смятие поперёк волокон', value: `${(r.bearingRatio * 100).toFixed(0)} %` },
        { label: 'Устойчивость плоской формы (φ_м)', value: `${r.lateralPhi.toFixed(3)} (${(r.lateralRatio * 100).toFixed(0)} %)` },
        { label: 'Сжатие (φ)', value: `${(r.compRatio * 100).toFixed(0)} %` },
      ],
      steps: r.steps,
    };
  }
  const r = checkFootingBearing(input.args);
  return {
    elementId: el.id, code: el.code, name: el.name, elementType: el.elementType,
    kind: input.kind, passes: r.passes,
    headline: `p=${r.pAvgKPa.toFixed(1)} кПа · p_max=${r.pMaxKPa.toFixed(1)} кПа при R=${input.args.soilResistanceKPa ?? '—'} кПа`,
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

/**
 * Прогоняет по каждому элементу все проверки из набора, применимые к его типу
 * (режим «все проверки»). Индивидуальная нагрузка при необходимости подставляется
 * только для одного вида проверки — loadKind.
 */
export function runBatchChecksForAllKinds(
  inputs: readonly BatchCheckInput[],
  elements: readonly BatchCheckElement[],
  options?: {
    loadByElement?: Readonly<Record<string, number>>;
    loadKind?: BatchCheckKind;
  },
): BatchCheckOutcome[] {
  const byKind = new Map<BatchCheckKind, BatchCheckInput>();
  for (const input of inputs) byKind.set(input.kind, input);
  const outcomes: BatchCheckOutcome[] = [];
  for (const el of elements) {
    for (const kind of ALL_BATCH_CHECK_KINDS) {
      if (!BATCH_CHECK_ELEMENT_TYPES[kind].includes(el.elementType)) continue;
      const input = byKind.get(kind);
      if (!input) continue;
      const loads = options?.loadKind === kind ? options.loadByElement : undefined;
      outcomes.push(...runBatchCheck(input, [el], loads));
    }
  }
  return outcomes;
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

export interface BatchKindSummary {
  kind: BatchCheckKind;
  total: number;
  passed: number;
  failed: number;
}

/** Сводная таблица «проходит / не проходит» по видам проверок (для режима всех проверок). */
export function summarizeBatchByKind(outcomes: readonly BatchCheckOutcome[]): BatchKindSummary[] {
  const rows = new Map<BatchCheckKind, BatchKindSummary>();
  for (const o of outcomes) {
    const row = rows.get(o.kind) ?? { kind: o.kind, total: 0, passed: 0, failed: 0 };
    row.total += 1;
    if (o.passes) row.passed += 1;
    else row.failed += 1;
    rows.set(o.kind, row);
  }
  return ALL_BATCH_CHECK_KINDS.filter(kind => rows.has(kind)).map(kind => rows.get(kind)!);
}
