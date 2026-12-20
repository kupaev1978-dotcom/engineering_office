import type { CalculationStep } from '../calculations/model';

/** Материалы кладки для предварительного расчёта: упругая характеристика α и типовое R. */
export type MasonryMaterialId = 'brick-ceramic' | 'brick-silicate' | 'aerated' | 'expanded-clay';

export interface MasonryMaterialParams {
  label: string;
  alphaElastic: number;
  defaultRMPa: number;
}

export const MASONRY_MATERIALS: Record<MasonryMaterialId, MasonryMaterialParams> = {
  'brick-ceramic': { label: 'Кирпич керамический (раствор М75 и выше)', alphaElastic: 1000, defaultRMPa: 1.5 },
  'brick-silicate': { label: 'Кирпич силикатный (раствор М75 и выше)', alphaElastic: 1000, defaultRMPa: 1.3 },
  aerated: { label: 'Газобетон автоклавный (клей)', alphaElastic: 500, defaultRMPa: 1.0 },
  'expanded-clay': { label: 'Керамзитобетонные блоки', alphaElastic: 500, defaultRMPa: 1.2 },
};

export type MasonrySupportMode = 'floor' | 'pinned' | 'cantilever';

/** Коэффициент расчётной длины l₀/H: перекрытие 0,9; шарниры 1,0; консоль 2,0. */
const SUPPORT_LENGTH_FACTOR: Record<MasonrySupportMode, number> = {
  floor: 0.9,
  pinned: 1,
  cantilever: 2,
};

/** Гибкость λ_h, для которой заданы коэффициенты продольного изгиба φ. */
const PHI_SLENDERNESS: readonly number[] = [0, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 36, 40, 44];

/** Табличная аппроксимация φ по упругой характеристике α (СП 15.13330). */
const PHI_ROWS: Record<number, readonly number[]> = {
  1000: [1, 1, 1, 1, 0.98, 0.96, 0.94, 0.91, 0.88, 0.85, 0.81, 0.78, 0.74, 0.7, 0.66, 0.62, 0.55, 0.47, 0.4],
  750: [1, 1, 1, 0.98, 0.96, 0.93, 0.9, 0.87, 0.83, 0.79, 0.75, 0.71, 0.66, 0.62, 0.58, 0.54, 0.46, 0.39, 0.32],
  500: [1, 1, 0.98, 0.96, 0.93, 0.89, 0.86, 0.82, 0.78, 0.74, 0.69, 0.65, 0.6, 0.56, 0.51, 0.47, 0.4, 0.33, 0.27],
  350: [1, 0.99, 0.97, 0.94, 0.9, 0.86, 0.82, 0.77, 0.73, 0.68, 0.63, 0.58, 0.53, 0.49, 0.44, 0.4, 0.33, 0.27, 0.22],
  200: [0.99, 0.97, 0.94, 0.9, 0.86, 0.81, 0.76, 0.71, 0.66, 0.61, 0.56, 0.51, 0.46, 0.42, 0.37, 0.33, 0.27, 0.21, 0.17],
};

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/** Коэффициент продольного изгиба φ по гибкости λ_h и упругой характеристике α. */
export function masonryPhi(alphaElastic: number, slenderness: number): number {
  const row = PHI_ROWS[alphaElastic] ?? PHI_ROWS[500];
  if (!Number.isFinite(slenderness) || slenderness <= 0) return 1;
  const last = PHI_SLENDERNESS.length - 1;
  if (slenderness >= PHI_SLENDERNESS[last]) return row[last];
  for (let i = 1; i <= last; i += 1) {
    if (slenderness <= PHI_SLENDERNESS[i]) {
      const t = (slenderness - PHI_SLENDERNESS[i - 1]) / (PHI_SLENDERNESS[i] - PHI_SLENDERNESS[i - 1]);
      return row[i - 1] + t * (row[i] - row[i - 1]);
    }
  }
  return row[last];
}

/** Процент сетчатого армирования по объёму кладки: сетка d×s через s_z по высоте, стена толщиной t. */
export function masonryMeshPercent(diameterMm: number, cellMm: number, layerStepMm: number, wallThicknessMm: number): number {
  const barAreaMm2 = (Math.PI * diameterMm * diameterMm) / 4;
  const layersPerM = 1000 / layerStepMm;
  const barsLengthPerLayerMm = 2 * (1000 / cellMm) * 1000;
  const steelVolumeMm3 = layersPerM * barsLengthPerLayerMm * barAreaMm2;
  const masonryVolumeMm3 = 1000 * 1000 * wallThicknessMm;
  return (steelVolumeMm3 / masonryVolumeMm3) * 100;
}

export interface MasonryMeshSuggestion {
  diameterMm: number;
  cellMm: number;
  layerStepMm: number;
  percentMu: number;
  rSkMPa: number;
}

export interface MasonryPierResult {
  check: 'pier';
  effectiveLengthM: number;
  slenderness: number;
  phi: number;
  mg: number;
  areaMm2: number;
  eccentricityMm: number;
  eccentricityRatio: number;
  compressedAreaMm2: number;
  omega: number;
  capacityKN: number;
  utilization: number;
  passes: boolean;
  requiredRMPa: number | null;
  meshSuggestion: MasonryMeshSuggestion | null;
  warnings: string[];
  steps: CalculationStep[];
}

export interface MasonryBearingResult {
  check: 'bearing';
  areaMm2: number;
  psi: number;
  dCoefficient: number;
  capacityKN: number;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

export interface MasonryLintelResult {
  check: 'lintel';
  reactionKN: number;
  areaMm2: number;
  psi: number;
  dCoefficient: number;
  capacityKN: number;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/**
 * Простенок или столб из кладки на центральное и внецентренное сжатие
 * по СП 15.13330: N ≤ mg·φ·R·A_c·ω·γ_c, гибкость λ_h = l₀/h и φ по α.
 * При недоборе подбирается сетчатое армирование: R_sk = R + 2·μ·R_s / 100.
 */
export function checkMasonryPier(args: {
  material: MasonryMaterialId;
  resistanceMPa: number;
  /** Ширина простенка (размер в плоскости действия момента), мм. */
  widthMm: number;
  /** Толщина сечения (размер, по которому считается гибкость λ_h = l₀/h), мм. */
  heightMm: number;
  wallHeightM: number;
  support?: MasonrySupportMode;
  axialForceKN: number;
  momentKNM?: number;
  /** Расчётное сопротивление проволоки сеток, МПа (по умолчанию 350). */
  meshSteelRsMPa?: number;
}): MasonryPierResult {
  positive(args.widthMm, 'Ширина простенка b, мм');
  positive(args.heightMm, 'Толщина сечения h, мм');
  positive(args.wallHeightM, 'Высота стены H, м');
  positive(args.resistanceMPa, 'Расчётное сопротивление кладки R, МПа');
  positive(args.axialForceKN, 'Продольная сила N, кН');
  nonNeg(args.momentKNM ?? 0, 'Момент M, кН·м');

  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const support = args.support ?? 'floor';
  const b = args.widthMm;
  const h = args.heightMm;
  const areaMm2 = b * h;
  const l0M = args.wallHeightM * SUPPORT_LENGTH_FACTOR[support];
  const slenderness = (l0M * 1000) / h;
  const phi = masonryPhi(material.alphaElastic, slenderness);
  const mg = h >= 300 ? 1 : 0.85;

  const momentKNM = args.momentKNM ?? 0;
  const eccentricityMm = momentKNM > 0 ? (momentKNM * 1000) / args.axialForceKN : 0;
  const eccentricityRatio = eccentricityMm / b;
  if (eccentricityRatio >= 0.5) {
    throw new RangeError('Эксцентриситет e₀ ≥ b/2 — сечение полностью растянуто; проверьте M и N или увеличьте сечение простенка.');
  }
  const compressedAreaMm2 = areaMm2 * Math.max(0.05, 1 - 2 * eccentricityRatio);
  const omega = 1 + Math.min(eccentricityRatio, 0.45);
  const capacityKN = (mg * phi * args.resistanceMPa * compressedAreaMm2 * omega) / 1000;
  const utilization = args.axialForceKN / capacityKN;
  const passes = utilization <= 1;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётная длина и гибкость простенка',
      formula: 'l₀ = k·H;  λ_h = l₀ / h',
      substitution: `l₀ = ${num(SUPPORT_LENGTH_FACTOR[support])}·${num(args.wallHeightM)} = ${num(l0M)} м; `
        + `λ_h = ${num(l0M * 1000, 0)} / ${num(h, 0)} = ${num(slenderness, 1)}`,
      result: `λ_h = ${num(slenderness, 1)}`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Коэффициент продольного изгиба φ',
      formula: 'φ = f(λ_h; α)',
      substitution: `α = ${material.alphaElastic} (${material.label}); λ_h = ${num(slenderness, 1)} → φ = ${num(phi, 3)}`,
      result: `φ = ${num(phi, 3)}`,
      clauseRef: 'СП 15.13330',
    },
  ];

  if (eccentricityRatio > 0) {
    steps.push({
      stepTitle: 'Эксцентриситет и сжатая часть сечения',
      formula: 'e₀ = M / N;  A_c = A·(1 − 2e₀/b);  ω = 1 + e₀/b',
      substitution: `e₀ = ${num(momentKNM)}·10³ / ${num(args.axialForceKN, 1)} = ${num(eccentricityMm, 1)} мм (e₀/b = ${num(eccentricityRatio, 3)}); `
        + `A_c = ${num(areaMm2, 0)}·(1 − 2·${num(eccentricityRatio, 3)}) = ${num(compressedAreaMm2, 0)} мм²; ω = ${num(omega, 3)}`,
      result: `A_c = ${num(compressedAreaMm2, 0)} мм²; ω = ${num(omega, 3)}`,
      clauseRef: 'СП 15.13330',
    });
  }

  steps.push({
    stepTitle: 'Несущая способность простенка',
    formula: 'N_ult = mg·φ·R·A_c·ω',
    substitution: `N_ult = ${num(mg)}·${num(phi, 3)}·${num(args.resistanceMPa)}·${num(compressedAreaMm2, 0)}·${num(omega, 3)} / 1000 = ${num(capacityKN, 1)} кН`,
    result: `${num(capacityKN, 1)} кН`,
    clauseRef: 'СП 15.13330',
  });

  steps.push({
    stepTitle: 'Проверка сжатия кладки',
    formula: 'N ≤ mg·φ·R·A_c·ω·γ_c',
    substitution: `${num(args.axialForceKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
    result: passes ? 'выполняется' : 'не выполняется',
    clauseRef: 'СП 15.13330',
  });

  const warnings: string[] = [
    'Расчёт оценочный: R кладки принято по введённому значению, сверьте его с СП 15.13330 и проектом; φ — табличная аппроксимация по упругой характеристике α.',
  ];
  if (h < 300) {
    warnings.push('Толщина сечения h менее 300 мм — коэффициент mg принят 0,85; уточните по СП 15.13330.');
  }
  if (eccentricityRatio > 0) {
    warnings.push('Внецентренное сжатие: ω = 1 + e₀/b принято оценочно (не более 1,45); при e₀ > 0,45b уточните расчёт по СП 15.13330.');
  }

  let requiredRMPa: number | null = null;
  let meshSuggestion: MasonryMeshSuggestion | null = null;

  if (!passes) {
    requiredRMPa = (args.axialForceKN * 1000) / (mg * phi * compressedAreaMm2 * omega);
    const rs = args.meshSteelRsMPa ?? 350;
    const muRequired = ((requiredRMPa - args.resistanceMPa) * 100) / (2 * rs);

    steps.push({
      stepTitle: 'Требуемое расчётное сопротивление кладки',
      formula: 'R_тр = N / (mg·φ·A_c·ω)',
      substitution: `R_тр = ${num(args.axialForceKN, 1)}·10³ / (${num(mg)}·${num(phi, 3)}·${num(compressedAreaMm2, 0)}·${num(omega, 3)}) = ${num(requiredRMPa, 2)} МПа`,
      result: `${num(requiredRMPa, 2)} МПа`,
      clauseRef: 'СП 15.13330',
    });

    steps.push({
      stepTitle: 'Требуемый процент сетчатого армирования',
      formula: 'R_sk = R + 2·μ·R_s / 100  →  μ = (R_тр − R)·100 / (2·R_s)',
      substitution: `μ = (${num(requiredRMPa, 2)} − ${num(args.resistanceMPa, 2)})·100 / (2·${num(rs, 0)}) = ${num(muRequired, 2)} %`,
      result: `${num(muRequired, 2)} %`,
      clauseRef: 'СП 15.13330',
    });

    let best: MasonryMeshSuggestion | null = null;
    for (const diameterMm of [3, 4, 5]) {
      for (const cellMm of [50, 75, 100, 150]) {
        for (const layerStepMm of [150, 200, 250, 300]) {
          const percentMu = masonryMeshPercent(diameterMm, cellMm, layerStepMm, h);
          const rSkMPa = args.resistanceMPa + (2 * percentMu * rs) / 100;
          if (rSkMPa + 1e-9 < requiredRMPa) continue;
          if (best === null || percentMu < best.percentMu) {
            best = { diameterMm, cellMm, layerStepMm, percentMu, rSkMPa };
          }
        }
      }
    }
    meshSuggestion = best;

    if (meshSuggestion) {
      steps.push({
        stepTitle: 'Подбор сетчатого армирования',
        formula: 'R_sk = R + 2·μ·R_s / 100',
        substitution: `Сетка Ø${meshSuggestion.diameterMm} мм, ячейка ${meshSuggestion.cellMm}×${meshSuggestion.cellMm} мм, `
          + `шаг по высоте ${meshSuggestion.layerStepMm} мм → μ = ${num(meshSuggestion.percentMu, 2)} %; `
          + `R_sk = ${num(args.resistanceMPa, 2)} + 2·${num(meshSuggestion.percentMu, 2)}·${num(rs, 0)}/100 = ${num(meshSuggestion.rSkMPa, 2)} МПа`,
        result: `${num(meshSuggestion.rSkMPa, 2)} МПа ≥ ${num(requiredRMPa, 2)} МПа`,
        clauseRef: 'СП 15.13330',
      });
    } else {
      warnings.push('Сетчатое армирование в принятом диапазоне (Ø3–5, ячейка 50–150 мм) не перекрывает недобор — увеличьте сечение или R кладки.');
    }
    if (muRequired > 0.3) {
      warnings.push('Требуемый процент армирования выше 0,3 % — проверьте допустимый процент сетчатого армирования по СП 15.13330.');
    }
  }

  return {
    check: 'pier',
    effectiveLengthM: l0M,
    slenderness,
    phi,
    mg,
    areaMm2,
    eccentricityMm,
    eccentricityRatio,
    compressedAreaMm2,
    omega,
    capacityKN,
    utilization,
    passes,
    requiredRMPa,
    meshSuggestion,
    warnings,
    steps,
  };
}

/** Смятие (местное сжатие) кладки под опорой плиты или балки: N ≤ ψ·d·R·A_c, d = 1,5 − 0,5·ψ. */
export function checkMasonryLocalCompression(args: {
  material: MasonryMaterialId;
  resistanceMPa: number;
  loadKN: number;
  bearingWidthMm: number;
  bearingLengthMm: number;
  loadPattern?: 'uniform' | 'concentrated';
}): MasonryBearingResult {
  positive(args.loadKN, 'Нагрузка на опору N, кН');
  positive(args.resistanceMPa, 'Расчётное сопротивление кладки R, МПа');
  positive(args.bearingWidthMm, 'Ширина опирания b, мм');
  positive(args.bearingLengthMm, 'Длина опирания a, мм');

  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const psi = args.loadPattern === 'concentrated' ? 0.5 : 1;
  const dCoefficient = 1.5 - 0.5 * psi;
  const areaMm2 = args.bearingWidthMm * args.bearingLengthMm;
  const capacityKN = (psi * dCoefficient * args.resistanceMPa * areaMm2) / 1000;
  const utilization = args.loadKN / capacityKN;
  const passes = utilization <= 1;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Площадь смятия под опорой',
      formula: 'A_c = b·a',
      substitution: `A_c = ${num(args.bearingWidthMm, 0)}·${num(args.bearingLengthMm, 0)} = ${num(areaMm2, 0)} мм²`,
      result: `${num(areaMm2, 0)} мм²`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Коэффициенты смятия ψ и d',
      formula: 'd = 1,5 − 0,5·ψ',
      substitution: `ψ = ${num(psi)} (${psi === 1 ? 'равномерная нагрузка' : 'сосредоточенная у края'}); d = 1,5 − 0,5·${num(psi)} = ${num(dCoefficient)}`,
      result: `ψ = ${num(psi)}; d = ${num(dCoefficient)}`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Несущая способность при смятии',
      formula: 'N_ult = ψ·d·R·A_c',
      substitution: `N_ult = ${num(psi)}·${num(dCoefficient)}·${num(args.resistanceMPa)}·${num(areaMm2, 0)} / 1000 = ${num(capacityKN, 1)} кН`,
      result: `${num(capacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Проверка смятия кладки',
      formula: 'N ≤ ψ·d·R·A_c',
      substitution: `${num(args.loadKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330',
    },
  ];

  const warnings: string[] = [
    `Расчёт оценочный: ψ и d приняты по СП 15.13330 для ${material.label.toLowerCase()}; уточните коэффициенты по проекту и площади опирания.`,
  ];

  return { check: 'bearing', areaMm2, psi, dCoefficient, capacityKN, utilization, passes, warnings, steps };
}

/** Опирание сборной перемычки на кладку: реакция N = q·L/2 и проверка смятия под опорой. */
export function checkMasonryLintel(args: {
  material: MasonryMaterialId;
  resistanceMPa: number;
  uniformLoadKNM: number;
  spanM: number;
  supportDepthMm: number;
  wallThicknessMm: number;
}): MasonryLintelResult {
  positive(args.uniformLoadKNM, 'Нагрузка на перемычку q, кН/м');
  positive(args.spanM, 'Пролёт перемычки L, м');
  positive(args.supportDepthMm, 'Глубина опирания a, мм');
  positive(args.wallThicknessMm, 'Толщина стены b, мм');
  positive(args.resistanceMPa, 'Расчётное сопротивление кладки R, МПа');

  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const reactionKN = (args.uniformLoadKNM * args.spanM) / 2;
  const psi = 1;
  const dCoefficient = 1;
  const areaMm2 = args.wallThicknessMm * args.supportDepthMm;
  const capacityKN = (psi * dCoefficient * args.resistanceMPa * areaMm2) / 1000;
  const utilization = reactionKN / capacityKN;
  const passes = utilization <= 1;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Опорная реакция от перемычки',
      formula: 'N = q·L / 2',
      substitution: `N = ${num(args.uniformLoadKNM)}·${num(args.spanM)} / 2 = ${num(reactionKN, 1)} кН`,
      result: `${num(reactionKN, 1)} кН`,
    },
    {
      stepTitle: 'Площадь смятия под опорой перемычки',
      formula: 'A_c = b·a',
      substitution: `A_c = ${num(args.wallThicknessMm, 0)}·${num(args.supportDepthMm, 0)} = ${num(areaMm2, 0)} мм²`,
      result: `${num(areaMm2, 0)} мм²`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Несущая способность кладки под опорой',
      formula: 'N_ult = ψ·d·R·A_c;  ψ = 1;  d = 1',
      substitution: `N_ult = 1·1·${num(args.resistanceMPa)}·${num(areaMm2, 0)} / 1000 = ${num(capacityKN, 1)} кН`,
      result: `${num(capacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Проверка опирания перемычки',
      formula: 'N ≤ ψ·d·R·A_c',
      substitution: `${num(reactionKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330',
    },
  ];

  const warnings: string[] = [
    `Расчёт оценочный: проверяется только смятие кладки под опорой перемычки (${material.label.toLowerCase()}); прочность и прогиб самой перемычки — по серии или СП 63.13330.`,
  ];
  if (args.supportDepthMm < 120) {
    warnings.push('Глубина опирания сборной перемычки менее 120 мм — уточните по серии и проекту.');
  }

  return { check: 'lintel', reactionKN, areaMm2, psi, dCoefficient, capacityKN, utilization, passes, warnings, steps };
}
