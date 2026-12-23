import type { CalculationStep } from '../calculations/model';

/** Материалы кладки для предварительного расчёта: упругая характеристика α и типовое R. */
export type MasonryMaterialId = 'brick-ceramic' | 'brick-silicate' | 'aerated' | 'expanded-clay';

/** Группа кладки по табл. 9.1 СП 15.13330.2020. */
export type MasonryGroup = 'I' | 'II' | 'III' | 'IV';

export const MASONRY_GROUP_LABELS: Record<MasonryGroup, string> = {
  I: 'I — кирпич пластического прессования марки 50 и выше на растворе М10 и выше',
  II: 'II — кирпич марок 35–25, крупные блоки, постелистый бут',
  III: 'III — кирпич марок 15–7, пустотелые камни, ячеистые блоки',
  IV: 'IV — кладка на низких марках раствора, рваный бут',
};

export interface MasonryMaterialParams {
  label: string;
  alphaElastic: number;
  defaultRMPa: number;
  /** Группа кладки по табл. 9.1 СП 15.13330.2020 (для предельных отношений β). */
  group: MasonryGroup;
}

export const MASONRY_MATERIALS: Record<MasonryMaterialId, MasonryMaterialParams> = {
  'brick-ceramic': { label: 'Кирпич керамический (раствор М75 и выше)', alphaElastic: 1000, defaultRMPa: 1.5, group: 'I' },
  'brick-silicate': { label: 'Кирпич силикатный (раствор М75 и выше)', alphaElastic: 750, defaultRMPa: 1.3, group: 'II' },
  aerated: { label: 'Газобетон автоклавный (клей)', alphaElastic: 500, defaultRMPa: 1.0, group: 'III' },
  'expanded-clay': { label: 'Керамзитобетонные блоки', alphaElastic: 500, defaultRMPa: 1.2, group: 'III' },
};

export type MasonrySupportMode = 'floor' | 'monolithic' | 'pinned' | 'cantilever';

/**
 * Коэффициент расчётной длины l₀/H по СП 15.13330.2020 п. 7.3:
 * сборные перекрытия — 0,9H (7.3, д); монолитные по четырём сторонам — 0,8H;
 * неподвижные шарниры — H (7.3, а); свободно стоящие — 2H (7.3, в).
 */
export const MASONRY_SUPPORT_LENGTH_FACTOR: Record<MasonrySupportMode, number> = {
  floor: 0.9,
  monolithic: 0.8,
  pinned: 1,
  cantilever: 2,
};

/** Узлы гибкости λ_h таблицы 7.1 СП 15.13330.2020. */
const PHI_SLENDERNESS: readonly number[] = [4, 6, 8, 10, 12, 14, 16, 18, 22, 26, 30, 34, 38, 42, 46, 50, 54];

/**
 * Коэффициент продольного изгиба φ по табл. 7.1 СП 15.13330.2020
 * для упругих характеристик кладки α = 1500…100.
 */
const PHI_ROWS: Record<number, readonly number[]> = {
  1500: [1, 0.98, 0.95, 0.92, 0.88, 0.85, 0.81, 0.77, 0.69, 0.61, 0.53, 0.44, 0.36, 0.29, 0.21, 0.17, 0.13],
  1000: [1, 0.96, 0.92, 0.88, 0.84, 0.79, 0.74, 0.7, 0.61, 0.52, 0.45, 0.38, 0.31, 0.25, 0.18, 0.15, 0.12],
  750: [1, 0.95, 0.9, 0.84, 0.79, 0.73, 0.68, 0.63, 0.53, 0.45, 0.39, 0.32, 0.26, 0.21, 0.16, 0.13, 0.1],
  500: [0.98, 0.91, 0.85, 0.79, 0.72, 0.66, 0.59, 0.53, 0.43, 0.36, 0.32, 0.26, 0.21, 0.17, 0.13, 0.1, 0.08],
  350: [0.94, 0.88, 0.8, 0.72, 0.64, 0.57, 0.5, 0.45, 0.35, 0.29, 0.25, 0.21, 0.17, 0.14, 0.1, 0.08, 0.06],
  200: [0.9, 0.81, 0.7, 0.6, 0.51, 0.43, 0.37, 0.32, 0.24, 0.2, 0.17, 0.14, 0.12, 0.09, 0.07, 0.05, 0.04],
  // При α = 100 таблица 7.1 обрывается на λ_h = 16; далее принято последнее значение с предупреждением.
  100: [0.82, 0.68, 0.54, 0.43, 0.34, 0.28, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23, 0.23],
};

/** Упругие характеристики α, для которых задана таблица 7.1. */
const PHI_ALPHA_NODES: readonly number[] = [100, 200, 350, 500, 750, 1000, 1500];

/** Марки раствора для Rsq по табл. 6.11 (неперевязанное сечение). */
export const MASONRY_MORTAR_GRADES: readonly number[] = [50, 25, 10, 4, 0.2];
/** Rsq по табл. 6.11 п. 5: срез по неперевязанному сечению (касательное сцепление), МПа. */
const RSQ_UNBONDED_MPA: readonly number[] = [0.16, 0.11, 0.05, 0.02, 0.01];

/** Марки кирпича (камня) для Rsq по табл. 6.12 (перевязанное сечение). */
export const MASONRY_BRICK_GRADES: readonly number[] = [200, 150, 100, 75, 50, 35, 25, 15, 10];
/** Rsq по табл. 6.12 п. 3: срез по перевязанному сечению (по кирпичу или камню), МПа. */
const RSQ_BONDED_MPA: readonly number[] = [1.0, 0.8, 0.65, 0.55, 0.4, 0.3, 0.2, 0.14, 0.09];

function interpolateByNodes(nodes: readonly number[], values: readonly number[], x: number): number {
  if (x <= nodes[0]) return values[0];
  const last = nodes.length - 1;
  if (x >= nodes[last]) return values[last];
  for (let i = 1; i <= last; i += 1) {
    if (x <= nodes[i]) {
      const t = (x - nodes[i - 1]) / (nodes[i] - nodes[i - 1]);
      return values[i - 1] + t * (values[i] - values[i - 1]);
    }
  }
  return values[last];
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/**
 * Коэффициент продольного изгиба φ по гибкости λ_h и упругой характеристике α
 * (табл. 7.1 СП 15.13330.2020, двойная интерполяция по λ_h и α).
 */
export function masonryPhi(alphaElastic: number, slenderness: number): number {
  const alpha = Number.isFinite(alphaElastic) && alphaElastic > 0 ? alphaElastic : 500;
  if (!Number.isFinite(slenderness) || slenderness <= 0) return 1;

  const rowValue = (node: number) => {
    const row = PHI_ROWS[node] ?? PHI_ROWS[500];
    if (slenderness < PHI_SLENDERNESS[0]) {
      // От λ_h = 0 (φ = 1) до первого узла таблицы.
      return 1 - (slenderness / PHI_SLENDERNESS[0]) * (1 - row[0]);
    }
    return interpolateByNodes(PHI_SLENDERNESS, row, slenderness);
  };

  if (alpha <= PHI_ALPHA_NODES[0]) return rowValue(PHI_ALPHA_NODES[0]);
  const top = PHI_ALPHA_NODES.length - 1;
  if (alpha >= PHI_ALPHA_NODES[top]) return rowValue(PHI_ALPHA_NODES[top]);
  for (let i = 1; i <= top; i += 1) {
    if (alpha <= PHI_ALPHA_NODES[i]) {
      const t = (alpha - PHI_ALPHA_NODES[i - 1]) / (PHI_ALPHA_NODES[i] - PHI_ALPHA_NODES[i - 1]);
      return rowValue(PHI_ALPHA_NODES[i - 1]) + t * (rowValue(PHI_ALPHA_NODES[i]) - rowValue(PHI_ALPHA_NODES[i - 1]));
    }
  }
  return rowValue(PHI_ALPHA_NODES[top]);
}

/**
 * Коэффициент mg, учитывающий влияние длительной нагрузки (СП 15.13330.2020 п. 7.1, 7.7):
 * mg = 1,2 − (N_g/N)·(1 + η·e₀g/h); при меньшем размере сечения ≥ 30 см mg = 1.
 */
export function masonryLongTermFactor(args: {
  /** Меньший размер сечения (толщина), мм. */
  heightMm: number;
  /** Доля длительной нагрузки N_g/N (по умолчанию 0,35). */
  longTermRatio?: number;
  /** Отношение e₀g/h (по умолчанию 0). */
  eccentricityRatio?: number;
  /** Коэффициент η по табл. 7.3 (по умолчанию 0). */
  eta?: number;
}): number {
  if (!Number.isFinite(args.heightMm) || args.heightMm >= 300) return 1;
  const ratio = Math.min(1, Math.max(0, args.longTermRatio ?? 0.35));
  const eccRatio = Math.max(0, args.eccentricityRatio ?? 0);
  const eta = Math.max(0, args.eta ?? 0);
  return Math.min(1, Math.max(0.1, 1.2 - ratio * (1 + eta * eccRatio)));
}

/**
 * Процент сетчатого армирования по объёму (СП 15.13330.2020 п. 7.31):
 * μ = 2·A_st·100/(C·S) — сетка с ячейкой C, шаг сеток по высоте S.
 */
export function masonryMeshPercent(diameterMm: number, cellMm: number, layerStepMm: number): number {
  const barAreaMm2 = (Math.PI * diameterMm * diameterMm) / 4;
  return (2 * barAreaMm2 * 100) / (cellMm * layerStepMm);
}

/** Вид расчётного сечения при проверке кладки на срез (СП 15.13330.2020 п. 7.20). */
export type MasonryShearSection = 'unbonded' | 'bonded';

export const MASONRY_SHEAR_SECTION_LABELS: Record<MasonryShearSection, string> = {
  unbonded: 'По неперевязанным швам (касательное сцепление), табл. 6.11',
  bonded: 'По перевязанному сечению (по кирпичу или камню), табл. 6.12',
};

/**
 * Расчётное сопротивление кладки срезу Rsq по СП 15.13330.2020:
 * по неперевязанному сечению — табл. 6.11 п. 5 (по марке раствора);
 * по перевязанному сечению — табл. 6.12 п. 3 (по марке кирпича или камня).
 */
export function masonrySqResistance(args: {
  section?: MasonryShearSection;
  mortarGrade?: number;
  brickGrade?: number;
}): number {
  if (args.section === 'bonded') {
    const grade = args.brickGrade ?? 100;
    if (!Number.isFinite(grade) || grade < 10) throw new RangeError('Марка изделия ниже диапазона табл. 6.12 (10…200).');
    return interpolateByNodes([...MASONRY_BRICK_GRADES].reverse(), [...RSQ_BONDED_MPA].reverse(), grade);
  }
  const grade = args.mortarGrade ?? 50;
  if (!Number.isFinite(grade) || grade < 0.2) throw new RangeError('Прочность раствора ниже диапазона табл. 6.11 (0,2…50 МПа).');
  return interpolateByNodes([...MASONRY_MORTAR_GRADES].reverse(), [...RSQ_UNBONDED_MPA].reverse(), grade);
}

/** Базовая β по табл. 9.3: марка раствора × группа кладки. */
const BETA_TABLE_9_3: Record<number, Partial<Record<MasonryGroup, number>>> = {
  50: { I: 25, II: 22 },
  25: { I: 22, II: 20, III: 17 },
  10: { I: 20, II: 17, III: 15, IV: 14 },
  4: { II: 15, III: 14, IV: 13 },
};

function baseBetaLimit(mortarGrade: number, group: MasonryGroup): number | null {
  const grades = [50, 25, 10, 4];
  const pick = (grade: number) => BETA_TABLE_9_3[grade]?.[group];
  if (mortarGrade >= 50) return pick(50) ?? null;
  if (mortarGrade <= 4) return pick(4) ?? null;
  for (let i = 1; i < grades.length; i += 1) {
    const high = grades[i - 1];
    const low = grades[i];
    if (mortarGrade >= low) {
      const hi = pick(high);
      const lo = pick(low);
      if (hi === undefined && lo === undefined) return null;
      const a = lo ?? hi!;
      const b = hi ?? lo!;
      const t = (mortarGrade - low) / (high - low);
      return a + t * (b - a);
    }
  }
  return null;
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
  phiC: number;
  phi1: number;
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

export interface MasonryShearResult {
  check: 'shear';
  section: MasonryShearSection;
  resistanceSqMPa: number;
  frictionCoefficient: number;
  hollowFactor: number;
  /** Среднее напряжение сжатия σ₀ = 0,9·N/A, МПа. */
  averageCompressionMPa: number;
  /** Второй член формулы (7.14): 0,8·n·μ·σ₀, МПа. */
  compressionTermMPa: number;
  areaMm2: number;
  eccentricityMm: number;
  capacityKN: number;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

export interface MasonryWallStabilityResult {
  check: 'wall-stability';
  effectiveLengthM: number;
  inPlaneCapacityKN: number;
  inPlanePhi: number;
  inPlanePhiC: number;
  inPlanePhi1: number;
  inPlaneOmega: number;
  inPlaneCompressedAreaMm2: number;
  inPlaneUtilization: number;
  outOfPlaneCapacityKN: number;
  outOfPlanePhi: number;
  outOfPlaneUtilization: number;
  mg: number;
  /** Предельное отношение β_u = H/h с учётом коэффициентов табл. 9.4. */
  slendernessLimit: number;
  /** Фактическое отношение β = H/h. */
  slendernessRatio: number;
  /** Базовая β по табл. 9.3 до поправок (0 — не установлена). */
  baseSlendernessLimit: number;
  /** Предел отношения свободной длины l/h = 1,2·β_u. */
  freeLengthLimitRatio: number;
  capacityKN: number;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

export interface MasonryReinforcedResult {
  check: 'reinforced';
  meshAreaMm2: number;
  percentMu: number;
  meshLimitPercent: number;
  voidsCoefficient: number;
  resistanceSkMPa: number;
  resistanceSkLimitMPa: number;
  alphaElastic: number;
  alphaElasticSk: number;
  slenderness: number;
  phi: number;
  phi1: number;
  mg: number;
  compressedAreaMm2: number;
  omega: number;
  capacityKN: number;
  utilization: number;
  meshApplicable: boolean;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

export type MasonryCheckResult =
  | MasonryPierResult
  | MasonryBearingResult
  | MasonryLintelResult
  | MasonryShearResult
  | MasonryWallStabilityResult
  | MasonryReinforcedResult;

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/**
 * Простенок или столб из кладки на центральное и внецентренное сжатие
 * по СП 15.13330.2020: N ≤ mg·φ₁·R·A_c·ω (7.4), гибкость λ_h = l₀/h и φ по табл. 7.1.
 * При недоборе подбирается сетчатое армирование: R_sk = R + p·R_s·μ/100 (7.23), μ по 7.31.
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
  const l0M = args.wallHeightM * MASONRY_SUPPORT_LENGTH_FACTOR[support];
  const slenderness = (l0M * 1000) / h;
  const phi = masonryPhi(material.alphaElastic, slenderness);

  const momentKNM = args.momentKNM ?? 0;
  const eccentricityMm = momentKNM > 0 ? (momentKNM * 1000) / args.axialForceKN : 0;
  const eccentricityRatio = eccentricityMm / b;
  if (eccentricityRatio >= 0.5) {
    throw new RangeError('Эксцентриситет e₀ ≥ b/2 — сечение полностью растянуто; проверьте M и N или увеличьте сечение простенка.');
  }
  const mg = masonryLongTermFactor({ heightMm: h, eccentricityRatio });
  const compressedAreaMm2 = areaMm2 * Math.max(0.05, 1 - 2 * eccentricityRatio);

  // ω по табл. 7.2: для прямоугольного сечения ω = 1 + e₀/h ≤ 1,45.
  const omega = eccentricityRatio > 0 ? 1 + Math.min(eccentricityRatio, 0.45) : 1;

  // φ₁ = (φ + φ_c)/2 по (7.6); φ_c — по фактической высоте H и h_c = b − 2e₀.
  const compressedHeightMm = Math.max(1, b - 2 * eccentricityMm);
  const phiC = eccentricityRatio > 0
    ? masonryPhi(material.alphaElastic, (args.wallHeightM * 1000) / compressedHeightMm)
    : phi;
  const phi1 = (phi + phiC) / 2;

  const capacityKN = (mg * phi1 * args.resistanceMPa * compressedAreaMm2 * omega) / 1000;
  const utilization = args.axialForceKN / capacityKN;
  const passes = utilization <= 1;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётная длина и гибкость простенка',
      formula: 'l₀ = k·H;  λ_h = l₀ / h',
      substitution: `l₀ = ${num(MASONRY_SUPPORT_LENGTH_FACTOR[support])}·${num(args.wallHeightM)} = ${num(l0M)} м; `
        + `λ_h = ${num(l0M * 1000, 0)} / ${num(h, 0)} = ${num(slenderness, 1)}`,
      result: `λ_h = ${num(slenderness, 1)}`,
      clauseRef: 'СП 15.13330.2020 п. 7.2–7.3',
    },
    {
      stepTitle: 'Коэффициент продольного изгиба φ и коэффициент mg',
      formula: 'φ = f(λ_h; α) по табл. 7.1;  mg = 1,2 − (N_g/N)·(1 + η·e₀g/h)',
      substitution: `α = ${material.alphaElastic} (${material.label}); λ_h = ${num(slenderness, 1)} → φ = ${num(phi, 3)}; `
        + (h >= 300 ? 'h ≥ 300 мм → mg = 1,000' : `mg = ${num(mg, 3)} при N_g/N = 0,35`),
      result: `φ = ${num(phi, 3)}; mg = ${num(mg, 3)}`,
      clauseRef: 'СП 15.13330.2020 п. 7.1 (7.7), табл. 7.1',
    },
  ];

  if (eccentricityRatio > 0) {
    steps.push({
      stepTitle: 'Эксцентриситет, сжатая часть сечения и коэффициенты ω, φ₁',
      formula: 'e₀ = M/N;  A_c = A·(1 − 2e₀/h);  ω = 1 + e₀/h ≤ 1,45;  φ₁ = (φ + φ_c)/2',
      substitution: `e₀ = ${num(momentKNM)}·10³ / ${num(args.axialForceKN, 1)} = ${num(eccentricityMm, 1)} мм (e₀/h = ${num(eccentricityRatio, 3)}); `
        + `A_c = ${num(areaMm2, 0)}·(1 − 2·${num(eccentricityRatio, 3)}) = ${num(compressedAreaMm2, 0)} мм²; ω = ${num(omega, 3)}; `
        + `φ_c = ${num(phiC, 3)} при H/h_c = ${num((args.wallHeightM * 1000) / compressedHeightMm, 1)}; φ₁ = ${num(phi1, 3)}`,
      result: `A_c = ${num(compressedAreaMm2, 0)} мм²; ω = ${num(omega, 3)}; φ₁ = ${num(phi1, 3)}`,
      clauseRef: 'СП 15.13330.2020 п. 7.7 (7.4–7.6), табл. 7.2',
    });
  }

  steps.push({
    stepTitle: 'Несущая способность простенка',
    formula: 'N_ult = mg·φ₁·R·A_c·ω',
    substitution: `N_ult = ${num(mg, 3)}·${num(phi1, 3)}·${num(args.resistanceMPa)}·${num(compressedAreaMm2, 0)}·${num(omega, 3)} / 1000 = ${num(capacityKN, 1)} кН`,
    result: `${num(capacityKN, 1)} кН`,
    clauseRef: 'СП 15.13330.2020 п. 7.1, 7.7 (формулы 7.1, 7.4)',
  });

  steps.push({
    stepTitle: 'Проверка сжатия кладки',
    formula: 'N ≤ mg·φ₁·R·A_c·ω·γ_c',
    substitution: `${num(args.axialForceKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
    result: passes ? 'выполняется' : 'не выполняется',
    clauseRef: 'СП 15.13330.2020 п. 7.1, 7.7',
  });

  const warnings: string[] = [
    'Расчёт оценочный: R кладки принято по введённому значению, сверьте его с СП 15.13330.2020 (табл. 6.1–6.10) и проектом; φ — по табл. 7.1, mg — по п. 7.1 (7.7) при N_g/N = 0,35. Уточните по рабочей документации КМ.',
  ];
  if (h < 300) {
    warnings.push('Толщина сечения h менее 300 мм — коэффициент mg принят по формуле (7.7) при доле длительной нагрузки 0,35; уточните N_g/N по проекту.');
  }
  if (slenderness > 54) {
    warnings.push('Гибкость λ_h более 54 — за пределом таблицы 7.1; проверьте предельное отношение β по п. 9.21–9.24.');
  }
  if (eccentricityRatio > 0) {
    warnings.push('Внецентренное сжатие: A_c = A(1 − 2e₀/h), ω = 1 + e₀/h (не более 1,45) по п. 7.7 и табл. 7.2; при e₀ > 0,7·y требуется расчёт по раскрытию трещин (п. 7.8, 8.3).');
  }

  let requiredRMPa: number | null = null;
  let meshSuggestion: MasonryMeshSuggestion | null = null;

  if (!passes) {
    requiredRMPa = (args.axialForceKN * 1000) / (mg * phi1 * compressedAreaMm2 * omega);
    const rs = args.meshSteelRsMPa ?? 350;
    const muRequired = ((requiredRMPa - args.resistanceMPa) * 100) / (2 * rs);
    const meshLimit = (50 * args.resistanceMPa) / rs;

    steps.push({
      stepTitle: 'Требуемое расчётное сопротивление кладки',
      formula: 'R_тр = N / (mg·φ₁·A_c·ω)',
      substitution: `R_тр = ${num(args.axialForceKN, 1)}·10³ / (${num(mg, 3)}·${num(phi1, 3)}·${num(compressedAreaMm2, 0)}·${num(omega, 3)}) = ${num(requiredRMPa, 2)} МПа`,
      result: `${num(requiredRMPa, 2)} МПа`,
      clauseRef: 'СП 15.13330.2020 п. 7.7',
    });

    steps.push({
      stepTitle: 'Требуемый процент сетчатого армирования',
      formula: 'R_sk = R + p·R_s·μ/100  →  μ = (R_тр − R)·100 / (p·R_s)',
      substitution: `μ = (${num(requiredRMPa, 2)} − ${num(args.resistanceMPa, 2)})·100 / (2·${num(rs, 0)}) = ${num(muRequired, 2)} %; `
        + `предел μ ≤ 50·R/R_s = ${num(meshLimit, 2)} %`,
      result: `${num(muRequired, 2)} %`,
      clauseRef: 'СП 15.13330.2020 п. 7.31 (формулы 7.23, 7.31)',
    });

    let best: MasonryMeshSuggestion | null = null;
    for (const diameterMm of [3, 4, 5, 6]) {
      for (const cellMm of [50, 75, 100, 150]) {
        for (const layerStepMm of [100, 150, 200, 250, 300]) {
          const percentMu = masonryMeshPercent(diameterMm, cellMm, layerStepMm);
          if (percentMu > meshLimit + 1e-9) continue;
          const rSkMPa = Math.min(2 * args.resistanceMPa, args.resistanceMPa + (2 * percentMu * rs) / 100);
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
        formula: 'μ = 2·A_st·100/(C·S);  R_sk = R + p·R_s·μ/100 ≤ 2R',
        substitution: `Сетка Ø${meshSuggestion.diameterMm} мм, ячейка ${meshSuggestion.cellMm}×${meshSuggestion.cellMm} мм, `
          + `шаг по высоте ${meshSuggestion.layerStepMm} мм → μ = ${num(meshSuggestion.percentMu, 3)} %; `
          + `R_sk = ${num(args.resistanceMPa, 2)} + 2·${num(meshSuggestion.percentMu, 3)}·${num(rs, 0)}/100 = ${num(meshSuggestion.rSkMPa, 2)} МПа`,
        result: `${num(meshSuggestion.rSkMPa, 2)} МПа ≥ ${num(requiredRMPa, 2)} МПа`,
        clauseRef: 'СП 15.13330.2020 п. 7.31 (формулы 7.23, 7.31)',
      });
    } else {
      warnings.push(`Сетчатое армирование в принятом диапазоне (Ø3–6, ячейка 50–150 мм, шаг 100–300 мм) не перекрывает недобор с учётом предела μ ≤ 50·R/R_s = ${num(meshLimit, 2)} % — увеличьте сечение или R кладки.`);
    }
    if (muRequired > meshLimit) {
      warnings.push(`Требуемый процент армирования ${num(muRequired, 2)} % выше предела μ ≤ 50·R/R_s = ${num(meshLimit, 2)} % по п. 7.31 — сетчатое армирование недостаточно.`);
    }
  }

  return {
    check: 'pier',
    effectiveLengthM: l0M,
    slenderness,
    phi,
    phiC,
    phi1,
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

/** Смятие (местное сжатие) кладки под опорой плиты или балки: N ≤ ψ·d·R_c·A_c, d = 1,5 − 0,5·ψ. */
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
      clauseRef: 'СП 15.13330.2020 п. 7.16',
    },
    {
      stepTitle: 'Коэффициенты смятия ψ и d',
      formula: 'd = 1,5 − 0,5·ψ',
      substitution: `ψ = ${num(psi)} (${psi === 1 ? 'равномерная нагрузка' : 'сосредоточенная у края'}); d = 1,5 − 0,5·${num(psi)} = ${num(dCoefficient)}`,
      result: `ψ = ${num(psi)}; d = ${num(dCoefficient)}`,
      clauseRef: 'СП 15.13330.2020 п. 7.13',
    },
    {
      stepTitle: 'Несущая способность при смятии',
      formula: 'N_ult = ψ·d·R·A_c',
      substitution: `N_ult = ${num(psi)}·${num(dCoefficient)}·${num(args.resistanceMPa)}·${num(areaMm2, 0)} / 1000 = ${num(capacityKN, 1)} кН`,
      result: `${num(capacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330.2020 п. 7.13 (формула 7.8)',
    },
    {
      stepTitle: 'Проверка смятия кладки',
      formula: 'N ≤ ψ·d·R·A_c',
      substitution: `${num(args.loadKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330.2020 п. 7.13',
    },
  ];

  const warnings: string[] = [
    `Расчёт оценочный: ψ и d приняты по СП 15.13330.2020 для ${material.label.toLowerCase()}; R_c = ξ·R по п. 7.14 и расчётная площадь по п. 7.16 уточняются по схеме опирания.`,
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
      clauseRef: 'СП 15.13330.2020 п. 7.16',
    },
    {
      stepTitle: 'Несущая способность кладки под опорой',
      formula: 'N_ult = ψ·d·R·A_c;  ψ = 1;  d = 1',
      substitution: `N_ult = 1·1·${num(args.resistanceMPa)}·${num(areaMm2, 0)} / 1000 = ${num(capacityKN, 1)} кН`,
      result: `${num(capacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330.2020 п. 7.13',
    },
    {
      stepTitle: 'Проверка опирания перемычки',
      formula: 'N ≤ ψ·d·R·A_c',
      substitution: `${num(reactionKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330.2020 п. 7.13',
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

/**
 * Срез и скалывание кладки по СП 15.13330.2020 п. 7.20, формула (7.14):
 * Q ≤ (R_sq + 0,8·n·μ·σ₀)·A. По перевязанному сечению — без учёта обжатия,
 * R_sq по табл. 6.12; при e₀ > 0,17h в расчёт вводится только площадь сжатой части A_c.
 */
export function checkMasonryShear(args: {
  material: MasonryMaterialId;
  /** Длина сечения среза b, мм. */
  widthMm: number;
  /** Толщина сечения h, мм. */
  heightMm: number;
  shearForceKN: number;
  axialForceKN?: number;
  momentKNM?: number;
  section?: MasonryShearSection;
  /** Марка раствора (для табл. 6.11): 50, 25, 10, 4 или 0,2. */
  mortarGrade?: number;
  /** Марка кирпича или камня (для табл. 6.12): 200…10. */
  brickGrade?: number;
  /** Пустотелый кирпич или камень — n = 0,5. */
  hollow?: boolean;
  /** Влажное состояние поверхности — μ = 0,6 вместо 0,7. */
  wet?: boolean;
  /** Задать R_sq вручную, МПа (иначе по таблицам). */
  resistanceSqMPa?: number;
  /** Площадь нетто для перевязанного сечения (за вычетом вертикальных швов), мм². */
  netAreaMm2?: number;
}): MasonryShearResult {
  positive(args.widthMm, 'Длина сечения среза b, мм');
  positive(args.heightMm, 'Толщина сечения h, мм');
  positive(args.shearForceKN, 'Поперечная сила Q, кН');
  nonNeg(args.axialForceKN ?? 0, 'Продольная сила N, кН');
  nonNeg(args.momentKNM ?? 0, 'Момент M, кН·м');

  const section = args.section ?? 'unbonded';
  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const frictionCoefficient = args.wet ? 0.6 : 0.7; // табл. 6.18: кладка по кладке или бетону
  const hollowFactor = args.hollow ? 0.5 : 1;
  const resistanceSqMPa = args.resistanceSqMPa && args.resistanceSqMPa > 0
    ? args.resistanceSqMPa
    : masonrySqResistance({ section, mortarGrade: args.mortarGrade, brickGrade: args.brickGrade });

  const grossAreaMm2 = args.widthMm * args.heightMm;
  const axialForceKN = args.axialForceKN ?? 0;
  const momentKNM = args.momentKNM ?? 0;
  const eccentricityMm = axialForceKN > 0 && momentKNM > 0 ? (momentKNM * 1000) / axialForceKN : 0;
  const eccentricityRatio = eccentricityMm / args.heightMm;
  if (eccentricityRatio >= 0.5) {
    throw new RangeError('Эксцентриситет e₀ ≥ h/2 — сечение полностью растянуто; проверьте M и N или увеличьте сечение стены.');
  }
  const outOfCore = eccentricityRatio > 0.17;
  const compressedAreaMm2 = outOfCore ? grossAreaMm2 * (1 - 2 * eccentricityRatio) : grossAreaMm2;
  const areaMm2 = section === 'bonded'
    ? (args.netAreaMm2 && args.netAreaMm2 > 0 ? args.netAreaMm2 : compressedAreaMm2)
    : compressedAreaMm2;

  // σ₀ — среднее напряжение сжатия при наименьшей расчётной нагрузке (γ_f = 0,9).
  const averageCompressionMPa = axialForceKN > 0 ? (0.9 * axialForceKN * 1000) / areaMm2 : 0;
  const compressionTermMPa = section === 'bonded' ? 0 : 0.8 * hollowFactor * frictionCoefficient * averageCompressionMPa;
  const capacityKN = ((resistanceSqMPa + compressionTermMPa) * areaMm2) / 1000;
  const utilization = args.shearForceKN / capacityKN;
  const passes = utilization <= 1;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётное сопротивление кладки срезу R_sq',
      formula: section === 'bonded'
        ? 'R_sq — по табл. 6.12 (перевязанное сечение), по марке кирпича или камня'
        : 'R_sq — по табл. 6.11 п. 5 (неперевязанное сечение), по марке раствора',
      substitution: section === 'bonded'
        ? `марка ${num(args.brickGrade ?? 100, 0)} → R_sq = ${num(resistanceSqMPa, 3)} МПа (${material.label})`
        : `марка раствора ${num(args.mortarGrade ?? 50, 0)} → R_sq = ${num(resistanceSqMPa, 3)} МПа (${material.label})`,
      result: `R_sq = ${num(resistanceSqMPa, 3)} МПа`,
      clauseRef: section === 'bonded'
        ? 'СП 15.13330.2020 п. 7.20, табл. 6.12'
        : 'СП 15.13330.2020 п. 7.20, табл. 6.11',
    },
    {
      stepTitle: 'Площадь среза и напряжение обжатия σ₀',
      formula: 'A = b·h;  σ₀ = 0,9·N/A;  A_c = A·(1 − 2e₀/h) при e₀ > 0,17h',
      substitution: `A = ${num(args.widthMm, 0)}·${num(args.heightMm, 0)} = ${num(grossAreaMm2, 0)} мм²; `
        + `e₀ = ${num(eccentricityMm, 1)} мм (e₀/h = ${num(eccentricityRatio, 3)}); в расчёт введено A = ${num(areaMm2, 0)} мм²; `
        + `σ₀ = 0,9·${num(axialForceKN, 1)} кН·10³/${num(areaMm2, 0)} мм² = ${num(averageCompressionMPa, 5)} МПа`,
      result: `A = ${num(areaMm2, 0)} мм²; σ₀ = ${num(averageCompressionMPa, 5)} МПа`,
      clauseRef: 'СП 15.13330.2020 п. 7.20',
    },
    {
      stepTitle: 'Второй член формулы (7.14)',
      formula: section === 'bonded'
        ? 'по перевязанному сечению 0,8·n·μ·σ₀ не учитывается'
        : '0,8·n·μ·σ₀;  n = 1,0 (полнотелый) / 0,5 (пустотелый);  μ = 0,7 (сухо) / 0,6 (влажно)',
      substitution: section === 'bonded'
        ? 'второй член принят равным нулю'
        : `0,8·${num(hollowFactor)}·${num(frictionCoefficient)}·${num(averageCompressionMPa, 5)} = ${num(compressionTermMPa, 5)} МПа`,
      result: `${num(compressionTermMPa, 5)} МПа`,
      clauseRef: 'СП 15.13330.2020 п. 7.20, табл. 6.18',
    },
    {
      stepTitle: 'Несущая способность кладки на срез',
      formula: 'Q_ult = (R_sq + 0,8·n·μ·σ₀)·A',
      substitution: `Q_ult = (${num(resistanceSqMPa, 3)} + ${num(compressionTermMPa, 4)})·${num(areaMm2, 0)} / 1000 = ${num(capacityKN, 1)} кН`,
      result: `${num(capacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330.2020 п. 7.20 (формула 7.14)',
    },
    {
      stepTitle: 'Проверка кладки на срез',
      formula: 'Q ≤ (R_sq + 0,8·n·μ·σ₀)·A',
      substitution: `${num(args.shearForceKN, 1)} кН ${passes ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330.2020 п. 7.20',
    },
  ];

  const warnings: string[] = [
    'Расчёт оценочный: R_sq принято по таблицам СП 15.13330.2020 без коэффициентов примечаний к табл. 6.11 (вибрирование, силикатный кирпич, зимняя кладка); σ₀ — по расчётной силе N с γ_f = 0,9. Уточните по проекту и актам испытаний кладки.',
  ];
  if (section === 'bonded') {
    warnings.push('По перевязанному сечению R_sq отнесено к площади сечения кирпича нетто (за вычетом вертикальных швов) — задайте площадь нетто, если она отличается от полной площади среза.');
  } else if (hollowFactor === 0.5) {
    warnings.push('Для пустотелого кирпича и камней с вертикальными пустотами принято n = 0,5 (п. 7.20); то же значение — для кладки из рваного бутового камня.');
  }
  if (outOfCore) {
    warnings.push(`e₀ = ${num(eccentricityMm, 1)} мм > 0,17·h = ${num(0.17 * args.heightMm, 1)} мм — в расчёт введена только площадь сжатой части сечения A_c (п. 7.20).`);
  }
  if (axialForceKN <= 0 && section !== 'bonded') {
    warnings.push('Продольная сила N не задана — второй член 0,8·n·μ·σ₀ принят равным нулю, несущая способность определена только по касательному сцеплению (в запас).');
  }
  if (section !== 'bonded' && resistanceSqMPa < 0.03) {
    warnings.push('R_sq по касательному сцеплению ниже 0,03 МПа (раствор низкой марки) — срез по неперевязанному сечению, как правило, не обеспечивается: рассмотрите перевязанное сечение или армирование.');
  }

  return {
    check: 'shear',
    section,
    resistanceSqMPa,
    frictionCoefficient,
    hollowFactor,
    averageCompressionMPa,
    compressionTermMPa,
    areaMm2,
    eccentricityMm,
    capacityKN,
    utilization,
    passes,
    warnings,
    steps,
  };
}

/**
 * Устойчивость стены по СП 15.13330.2020: внецентренное сжатие в плоскости стены (7.4),
 * проверка из плоскости (7.1 с учётом эксцентриситета и случайного эксцентриситета по 7.9),
 * предельные отношения β = H/h по п. 9.20–9.24 (табл. 9.3–9.5).
 */
export function checkMasonryWallStability(args: {
  material: MasonryMaterialId;
  resistanceMPa: number;
  /** Толщина стены h, мм. */
  thicknessMm: number;
  /** Длина рассчитываемого участка стены в плане b, мм. */
  lengthMm: number;
  /** Высота этажа (расстояние между перекрытиями) H, м. */
  storeyHeightM: number;
  /** Свободная длина стены между поперечными стенами l, м (для β по 9.21, 9.23). */
  freeLengthM?: number;
  support?: MasonrySupportMode;
  /** Марка раствора для табл. 9.3 (по умолчанию 50). */
  mortarGrade?: number;
  /** Группа кладки по табл. 9.1 (по умолчанию — по материалу). */
  masonryGroup?: MasonryGroup;
  /** Отношение площади нетто к площади брутто при проёмах A_п/A_b (коэффициент табл. 9.4). */
  openingsRatio?: number;
  /** Конструктивное продольное армирование в швах (β увеличивается на 20 %, п. 9.23). */
  longitudinalReinforcement?: boolean;
  /** Верхнее сечение не закреплено (β уменьшается на 30 %, п. 9.24). */
  topUnbraced?: boolean;
  /** Ненесущая стена или перегородка (коэффициент k = 1,2…1,8 за малую толщину, табл. 9.4 п. 1). */
  nonLoadBearing?: boolean;
  axialForceKN: number;
  /** Момент в плоскости стены, кН·м (ветер, сейсмика, перекос). */
  momentInPlaneKNM?: number;
  /** Момент из плоскости стены, кН·м (внецентренная передача нагрузки с перекрытия). */
  momentOutOfPlaneKNM?: number;
  /** Доля длительной нагрузки N_g/N для коэффициента mg (по умолчанию 0,35). */
  longTermRatio?: number;
}): MasonryWallStabilityResult {
  positive(args.thicknessMm, 'Толщина стены h, мм');
  positive(args.lengthMm, 'Длина участка стены b, мм');
  positive(args.storeyHeightM, 'Высота этажа H, м');
  positive(args.resistanceMPa, 'Расчётное сопротивление кладки R, МПа');
  positive(args.axialForceKN, 'Продольная сила N, кН');
  nonNeg(args.momentInPlaneKNM ?? 0, 'Момент в плоскости стены M, кН·м');
  nonNeg(args.momentOutOfPlaneKNM ?? 0, 'Момент из плоскости стены M, кН·м');

  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const support = args.support ?? 'floor';
  const h = args.thicknessMm;
  const b = args.lengthMm;
  const areaMm2 = b * h;
  const l0M = args.storeyHeightM * MASONRY_SUPPORT_LENGTH_FACTOR[support];
  const l0Mm = l0M * 1000;
  const longTermRatio = args.longTermRatio ?? 0.35;
  const warnings: string[] = [];
  const steps: CalculationStep[] = [];

  // 1. В плоскости стены: сечение b × h, момент действует в плоскости стены.
  const mIn = args.momentInPlaneKNM ?? 0;
  const eInMm = mIn > 0 ? (mIn * 1000) / args.axialForceKN : 0;
  const eInRatio = eInMm / b;
  if (eInRatio >= 0.5) {
    throw new RangeError('Эксцентриситет в плоскости стены e₀ ≥ b/2 — сечение полностью растянуто; увеличьте длину участка стены или проверьте M и N.');
  }
  const phiIn = masonryPhi(material.alphaElastic, l0Mm / b);
  const hcInMm = Math.max(1, b - 2 * eInMm);
  const phiCIn = eInRatio > 0 ? masonryPhi(material.alphaElastic, (args.storeyHeightM * 1000) / hcInMm) : phiIn;
  const phi1In = (phiIn + phiCIn) / 2;
  const omegaIn = eInRatio > 0 ? 1 + Math.min(eInRatio, 0.45) : 1; // табл. 7.2
  const compressedAreaInMm2 = areaMm2 * Math.max(0.05, 1 - 2 * eInRatio);
  const mg = masonryLongTermFactor({ heightMm: h, longTermRatio, eccentricityRatio: eInRatio });
  const inPlaneCapacityKN = (mg * phi1In * args.resistanceMPa * compressedAreaInMm2 * omegaIn) / 1000;
  const inPlaneUtilization = args.axialForceKN / inPlaneCapacityKN;

  // 2. Из плоскости стены: сечение по толщине, момент из плоскости + случайный эксцентриситет (п. 7.9).
  const mOut = args.momentOutOfPlaneKNM ?? 0;
  const randomEccMm = h <= 250 ? 20 : 0;
  const eOutMm = (mOut > 0 ? (mOut * 1000) / args.axialForceKN : 0) + randomEccMm;
  const eOutRatio = eOutMm / h;
  if (eOutRatio >= 0.5) {
    throw new RangeError('Эксцентриситет из плоскости стены e₀ ≥ h/2 — сечение полностью растянуто; увеличьте толщину стены или проверьте M и N.');
  }
  const phiOut = masonryPhi(material.alphaElastic, l0Mm / h);
  const hcOutMm = Math.max(1, h - 2 * eOutMm);
  const phiCOut = eOutMm > 0 ? masonryPhi(material.alphaElastic, (args.storeyHeightM * 1000) / hcOutMm) : phiOut;
  const phi1Out = (phiOut + phiCOut) / 2;
  const omegaOut = 1 + Math.min(eOutRatio, 0.45);
  const areaOutMm2 = areaMm2 * Math.max(0.05, 1 - 2 * eOutRatio);
  const outOfPlaneCapacityKN = (mg * phi1Out * args.resistanceMPa * areaOutMm2 * omegaOut) / 1000;
  const outOfPlaneUtilization = args.axialForceKN / outOfPlaneCapacityKN;

  // 3. Предельное отношение β = H/h по п. 9.20–9.24.
  const group = args.masonryGroup ?? material.group;
  const mortarGrade = args.mortarGrade ?? 50;
  const baseLimit = baseBetaLimit(mortarGrade, group);
  const beta = (args.storeyHeightM * 1000) / h;
  let betaLimit = baseLimit ?? 0;
  if (baseLimit === null) {
    warnings.push(`Для группы кладки ${group} при марке раствора ${num(mortarGrade, 0)} предельное отношение β по табл. 9.3 не установлено — такая кладка для несущих стен не применяется; проверьте проект.`);
  } else {
    // Табл. 9.4: повышение за малую толщину (1,2 при ≥ 25 см, 1,8 при ≤ 10 см) — только для стен
    // без нагрузки от перекрытий (п. 1); для несущих стен оно не применяется.
    const thicknessK = args.nonLoadBearing
      ? (h >= 250 ? 1.2 : h <= 100 ? 1.8 : 1.8 - ((h - 100) / 150) * 0.6)
      : 1;
    const openingK = args.openingsRatio !== undefined && args.openingsRatio > 0 ? Math.min(1, args.openingsRatio) : 1;
    const freeLengthM = args.freeLengthM ?? 0;
    const freeLengthK = freeLengthM > 3.5 * args.storeyHeightM ? 0.8 : freeLengthM >= 2.5 * args.storeyHeightM ? 0.9 : 1;
    const kp = h >= 900 ? 0.75 : h >= 700 ? 0.7 : h >= 500 ? 0.65 : 0.6;
    const k = Math.max(kp, thicknessK * openingK * freeLengthK);
    betaLimit = baseLimit * k;
    if (args.longitudinalReinforcement) betaLimit *= 1.2;
    if (args.topUnbraced) betaLimit *= 0.7;
  }
  const freeLengthLimitRatio = 1.2 * betaLimit; // примечание к 9.21: l/h ≤ 1,2β
  const betaPasses = baseLimit !== null && beta <= betaLimit + 1e-9;
  const freeLengthM = args.freeLengthM ?? 0;
  const freeLengthPasses = freeLengthM <= 0 || (freeLengthM * 1000) / h <= freeLengthLimitRatio + 1e-9;
  const jointPasses = freeLengthM <= 0 || freeLengthM < args.storeyHeightM
    || args.storeyHeightM + freeLengthM <= (3 * betaLimit * h) / 1000 + 1e-9;
  const geometryPasses = betaPasses && freeLengthPasses && jointPasses;

  const capacityKN = Math.min(inPlaneCapacityKN, outOfPlaneCapacityKN);
  const utilization = Math.max(inPlaneUtilization, outOfPlaneUtilization);
  const passes = utilization <= 1 && geometryPasses;

  steps.push({
    stepTitle: 'Расчётная длина стены в пределах этажа',
    formula: 'l₀ = k·H (п. 7.3)',
    substitution: `l₀ = ${num(MASONRY_SUPPORT_LENGTH_FACTOR[support])}·${num(args.storeyHeightM)} = ${num(l0M)} м`,
    result: `l₀ = ${num(l0M)} м`,
    clauseRef: 'СП 15.13330.2020 п. 7.3',
  });
  steps.push({
    stepTitle: 'Устойчивость в плоскости стены (внецентренное сжатие)',
    formula: 'N ≤ mg·φ₁·R·A_c·ω;  A_c = A·(1 − 2e₀/b);  ω = 1 + e₀/b;  φ₁ = (φ + φ_c)/2',
    substitution: `e₀ = ${num(eInMm, 1)} мм (e₀/b = ${num(eInRatio, 3)}); λ = ${num(l0Mm / b, 1)}; φ = ${num(phiIn, 3)}; φ_c = ${num(phiCIn, 3)}; `
      + `φ₁ = ${num(phi1In, 3)}; ω = ${num(omegaIn, 3)}; A_c = ${num(compressedAreaInMm2, 0)} мм²; `
      + `m_g = ${num(mg, 3)}; R = ${num(args.resistanceMPa, 3)} МПа`,
    result: `N_ult = ${num(inPlaneCapacityKN, 1)} кН`,
    clauseRef: 'СП 15.13330.2020 п. 7.7 (7.4–7.6), табл. 7.2',
  });
  steps.push({
    stepTitle: 'Устойчивость из плоскости стены',
    formula: 'N ≤ mg·φ·R·A (п. 7.1, 7.11) или N ≤ mg·φ₁·R·A_c·ω при e₀ > 0',
    substitution: `λ_h = ${num(l0Mm / h, 1)}; φ = ${num(phiOut, 3)}; e₀ = ${num(eOutMm, 1)} мм`
      + `${randomEccMm > 0 ? ' (включая случайный эксцентриситет 20 мм по п. 7.9)' : ''}; `
      + `φ₁ = ${num(phi1Out, 3)}; ω = ${num(omegaOut, 3)}; A_c = ${num(areaOutMm2, 0)} мм²; `
      + `m_g = ${num(mg, 3)}; R = ${num(args.resistanceMPa, 3)} МПа`,
    result: `N_ult = ${num(outOfPlaneCapacityKN, 1)} кН`,
    clauseRef: 'СП 15.13330.2020 п. 7.1, 7.7, 7.9, 7.11',
  });
  steps.push({
    stepTitle: 'Предельное отношение высоты стены к толщине β = H/h',
    formula: 'β ≤ β_u;  β_u = β_табл.9.3·k_табл.9.4·1,2 (армирование)·0,7 (верх не закреплён)',
    substitution: `β = ${num(beta, 1)}; β по табл. 9.3 = ${baseLimit === null ? '—' : num(baseLimit, 1)}; β_u = ${num(betaLimit, 1)} `
      + `(группа кладки ${group}, раствор М${num(mortarGrade, 0)}${freeLengthM > 0 ? `, свободная длина l = ${num(freeLengthM)} м` : ''})`,
    result: `${num(beta, 1)} ${betaPasses ? '≤' : '>'} ${num(betaLimit, 1)}`,
    clauseRef: 'СП 15.13330.2020 п. 9.20–9.24, табл. 9.3–9.5',
  });
  if (freeLengthM > 0) {
    steps.push({
      stepTitle: 'Проверка свободной длины стены',
      formula: 'l/h ≤ 1,2β (примечание к 9.21);  H + l ≤ 3·β_u·h (9.23) при l ≥ H',
      substitution: `l/h = ${num((freeLengthM * 1000) / h, 1)} ≤ 1,2·β_u = ${num(freeLengthLimitRatio, 1)}; `
        + `H + l = ${num(args.storeyHeightM + freeLengthM)} м ${freeLengthM >= args.storeyHeightM ? `≤ 3·β_u·h = ${num((3 * betaLimit * h) / 1000)} м` : '(условие 9.23 не требуется, l < H)'}`,
      result: freeLengthPasses && jointPasses ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330.2020 п. 9.21, 9.23',
    });
  }
  steps.push({
    stepTitle: 'Проверка прочности и устойчивости стены',
    formula: 'N ≤ min(N_ult,в плоскости; N_ult,из плоскости)',
    substitution: `${num(args.axialForceKN, 1)} кН ${utilization <= 1 ? '≤' : '>'} ${num(capacityKN, 1)} кН `
      + `(использование ${num(utilization * 100, 0)} %${geometryPasses ? '' : '; предельное отношение β не выполнено'})`,
    result: passes ? 'выполняется' : 'не выполняется',
    clauseRef: 'СП 15.13330.2020 п. 7.1, 7.7, 9.20',
  });

  warnings.unshift('Расчёт оценочный: R кладки принято по введённому значению; φ — по табл. 7.1, mg — по п. 7.1 (7.7) при N_g/N = 0,35; предельные отношения β — по табл. 9.3–9.5. Совместная работа продольных и поперечных стен и усилия сдвига в примыканиях (п. 9.15–9.17) не учтены — уточните по проекту КМ.');
  if (randomEccMm > 0) {
    warnings.push('Толщина стены 250 мм и менее — учтён случайный эксцентриситет 20 мм для несущих стен (п. 7.9).');
  }
  if (eOutRatio > 0.17) {
    warnings.push('Эксцентриситет из плоскости выходит за пределы ядра сечения (e₀ > 0,17h) — в расчёт введена только сжатая часть площади A_c (п. 7.7); при e₀ > 0,7·y требуется расчёт по раскрытию трещин (п. 7.8, 8.3).');
  }
  if (!betaPasses && baseLimit !== null) {
    warnings.push(`Превышено предельное отношение β = H/h: ${num(beta, 1)} > ${num(betaLimit, 1)} (п. 9.20–9.24).`);
  }
  if (!freeLengthPasses || !jointPasses) {
    warnings.push('Не выполнено условие свободной длины стены (п. 9.21, 9.23).');
  }

  return {
    check: 'wall-stability',
    effectiveLengthM: l0M,
    inPlaneCapacityKN,
    inPlanePhi: phiIn,
    inPlanePhiC: phiCIn,
    inPlanePhi1: phi1In,
    inPlaneOmega: omegaIn,
    inPlaneCompressedAreaMm2: compressedAreaInMm2,
    inPlaneUtilization,
    outOfPlaneCapacityKN,
    outOfPlanePhi: phiOut,
    outOfPlaneUtilization,
    mg,
    slendernessLimit: betaLimit,
    slendernessRatio: beta,
    baseSlendernessLimit: baseLimit ?? 0,
    freeLengthLimitRatio,
    capacityKN,
    utilization,
    passes,
    warnings,
    steps,
  };
}

/**
 * Армированная сетками кладка как расчёт по СП 15.13330.2020 п. 7.31–7.32:
 * N ≤ mg·φ·R_sk·A (7.22), R_sk = R + p·R_s·μ/100 ≤ 2R (7.23), μ = 2·A_st·100/(C·S);
 * при внецентренном сжатии — R_skb по (7.27) при e₀ ≤ 0,17h и λ_h ≤ 15,
 * упругая характеристика α_sk = α·R_u/R_sku (6.4, 6.6).
 */
export function checkMasonryReinforcedCompression(args: {
  material: MasonryMaterialId;
  resistanceMPa: number;
  /** Диаметр стержня сетки, мм. */
  wireDiameterMm: number;
  /** Размер ячейки сетки C, мм. */
  cellMm: number;
  /** Шаг сеток по высоте S, мм. */
  layerStepMm: number;
  /** Расчётное сопротивление арматуры сетки R_s, МПа (по умолчанию 350). */
  steelRsMPa?: number;
  /** Нормативное сопротивление R_sn для α_sk (по умолчанию R_s). */
  steelRsnMPa?: number;
  /** Пустотность кирпича (камня), % — коэффициент p по п. 7.31. */
  voidRatioPercent?: number;
  /** Марка раствора — по п. 7.31 не ниже 50. */
  mortarGrade?: number;
  /** Высота ряда кладки, мм — по п. 7.31 не более 150. */
  courseHeightMm?: number;
  widthMm: number;
  heightMm: number;
  wallHeightM: number;
  support?: MasonrySupportMode;
  axialForceKN: number;
  momentKNM?: number;
  /** Коэффициент k для R_u = k·R (табл. 6.15, по умолчанию 2,0). */
  ultimateFactor?: number;
}): MasonryReinforcedResult {
  positive(args.widthMm, 'Ширина сечения b, мм');
  positive(args.heightMm, 'Высота сечения h, мм');
  positive(args.wallHeightM, 'Высота стены H, м');
  positive(args.resistanceMPa, 'Расчётное сопротивление кладки R, МПа');
  positive(args.axialForceKN, 'Продольная сила N, кН');
  positive(args.wireDiameterMm, 'Диаметр стержня сетки, мм');
  positive(args.cellMm, 'Размер ячейки сетки C, мм');
  positive(args.layerStepMm, 'Шаг сеток по высоте S, мм');
  nonNeg(args.momentKNM ?? 0, 'Момент M, кН·м');

  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const support = args.support ?? 'floor';
  const b = args.widthMm;
  const h = args.heightMm;
  const areaMm2 = b * h;
  const l0M = args.wallHeightM * MASONRY_SUPPORT_LENGTH_FACTOR[support];
  const slenderness = (l0M * 1000) / h;
  const rs = args.steelRsMPa ?? 350;
  const rsn = args.steelRsnMPa ?? rs;
  const voids = args.voidRatioPercent ?? 20;
  const voidsCoefficient = voids <= 20 ? 2 : voids <= 30 ? 1.5 : 1;
  const meshAreaMm2 = (Math.PI * args.wireDiameterMm * args.wireDiameterMm) / 4;
  const percentMu = masonryMeshPercent(args.wireDiameterMm, args.cellMm, args.layerStepMm);
  const meshLimitPercent = (50 * args.resistanceMPa) / rs;

  const momentKNM = args.momentKNM ?? 0;
  const eccentricityMm = momentKNM > 0 ? (momentKNM * 1000) / args.axialForceKN : 0;
  const eccentricityRatio = eccentricityMm / b;
  if (eccentricityRatio >= 0.5) {
    throw new RangeError('Эксцентриситет e₀ ≥ b/2 — сечение полностью растянуто; сетчатое армирование не применяется.');
  }
  const outOfCore = eccentricityRatio > 0.17;
  // (7.27): R_skb = R + p·R_s·μ/100·(1 − 2e₀/y), где y = b/2 для прямоугольного сечения.
  const eccentricTerm = Math.max(0.05, 1 - (eccentricityRatio > 0 ? (2 * eccentricityMm) / (b / 2) : 0));

  const resistanceSkCentral = Math.min(2 * args.resistanceMPa, args.resistanceMPa + (voidsCoefficient * rs * percentMu) / 100);
  const resistanceSkEccentric = eccentricityRatio > 0
    ? Math.min(2 * args.resistanceMPa, args.resistanceMPa + (voidsCoefficient * rs * percentMu * eccentricTerm) / 100)
    : resistanceSkCentral;
  const meshApplicable = !outOfCore && slenderness <= 15 && percentMu >= 0.1
    && (args.mortarGrade ?? 50) >= 50 && (args.courseHeightMm ?? 0) <= 150
    && percentMu <= meshLimitPercent / (eccentricityRatio > 0 ? eccentricTerm : 1) + 1e-9;
  // Если условия п. 7.31–7.32 не выполнены, сетка не учитывается: сечение считается как неармированное.
  const resistanceSkUsed = meshApplicable
    ? (eccentricityRatio > 0 ? resistanceSkEccentric : resistanceSkCentral)
    : args.resistanceMPa;

  // α_sk = α·R_u/R_sku по (6.4); R_u = k·R, R_sku = k·R + 2·R_sn·μ/100 по (6.6).
  const ultimateFactor = args.ultimateFactor ?? 2;
  const ruMPa = ultimateFactor * args.resistanceMPa;
  const rskuMPa = ruMPa + (2 * rsn * percentMu) / 100;
  const alphaElasticSk = Math.max(20, material.alphaElastic * (ruMPa / rskuMPa));
  const phi = masonryPhi(alphaElasticSk, slenderness);
  const mg = masonryLongTermFactor({ heightMm: h, eccentricityRatio });
  const compressedAreaMm2 = areaMm2 * Math.max(0.05, 1 - 2 * eccentricityRatio);
  const omega = eccentricityRatio > 0 ? 1 + Math.min(eccentricityRatio, 0.45) : 1;
  const compressedHeightMm = Math.max(1, b - 2 * eccentricityMm);
  const phiC = eccentricityRatio > 0 ? masonryPhi(alphaElasticSk, (args.wallHeightM * 1000) / compressedHeightMm) : phi;
  const phi1 = (phi + phiC) / 2;

  const capacityKN = (mg * phi1 * resistanceSkUsed * compressedAreaMm2 * omega) / 1000;
  const utilization = args.axialForceKN / capacityKN;
  const passes = utilization <= 1;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Процент сетчатого армирования',
      formula: 'A_st = π·d²/4;  μ = 2·A_st·100/(C·S)',
      substitution: `A_st = ${num(meshAreaMm2, 1)} мм²; μ = 2·${num(meshAreaMm2, 1)}·100/(${num(args.cellMm, 0)}·${num(args.layerStepMm, 0)}) = ${num(percentMu, 3)} %`,
      result: `μ = ${num(percentMu, 3)} %`,
      clauseRef: 'СП 15.13330.2020 п. 7.31',
    },
    {
      stepTitle: 'Предельный процент армирования',
      formula: 'μ ≤ 50·R/R_s;  при внецентренном сжатии — μ ≤ 50·R/(R_s·(1 − 2e₀/y)), не менее 0,1 %',
      substitution: `μ ≤ 50·${num(args.resistanceMPa, 2)}/${num(rs, 0)} = ${num(meshLimitPercent, 2)} %`
        + (eccentricityRatio > 0 ? `; с учётом эксцентриситета — ${num(meshLimitPercent / eccentricTerm, 2)} % (1 − 2e₀/y = ${num(eccentricTerm, 3)})` : ''),
      result: `${num(percentMu, 3)} % ${percentMu <= meshLimitPercent + 1e-9 ? '≤' : '>'} ${num(meshLimitPercent, 2)} %`,
      clauseRef: 'СП 15.13330.2020 п. 7.31, 7.32 (примечания)',
    },
    {
      stepTitle: 'Расчётное сопротивление армированной кладки',
      formula: 'R_sk = R + p·R_s·μ/100 ≤ 2R;  R_skb = R + p·R_s·μ/100·(1 − 2e₀/y)',
      substitution: `p = ${num(voidsCoefficient)} (пустотность ${num(voids, 0)} %); `
        + `R_sk = ${num(args.resistanceMPa, 2)} + ${num(voidsCoefficient)}·${num(rs, 0)}·${num(percentMu, 3)}/100 = ${num(resistanceSkCentral, 2)} МПа, `
        + `предел 2R = ${num(2 * args.resistanceMPa, 2)} МПа`
        + (eccentricityRatio > 0 ? `; R_skb = ${num(resistanceSkEccentric, 2)} МПа` : ''),
      result: `R_sk(b) = ${num(resistanceSkUsed, 2)} МПа${meshApplicable ? '' : ' (сетка не учтена — как неармированное)'}`,
      clauseRef: 'СП 15.13330.2020 п. 7.31 (7.23), п. 7.32 (7.27)',
    },
    {
      stepTitle: 'Упругая характеристика армированной кладки и коэффициент φ',
      formula: 'R_u = k·R;  R_sku = k·R + 2·R_sn·μ/100;  α_sk = α·R_u/R_sku;  φ = f(λ_h; α_sk) по табл. 7.1',
      substitution: `R_u = ${num(ultimateFactor)}·${num(args.resistanceMPa, 2)} = ${num(ruMPa, 2)} МПа; R_sku = ${num(rskuMPa, 2)} МПа; `
        + `α_sk = ${material.alphaElastic}·${num(ruMPa, 2)}/${num(rskuMPa, 2)} = ${num(alphaElasticSk, 0)}; λ_h = ${num(slenderness, 1)} → φ = ${num(phi, 3)}`,
      result: `α_sk = ${num(alphaElasticSk, 0)}; φ = ${num(phi, 3)}`,
      clauseRef: 'СП 15.13330.2020 п. 6.24 (6.4, 6.6), табл. 7.1',
    },
    {
      stepTitle: 'Несущая способность армированной кладки',
      formula: 'N_ult = mg·φ₁·R_sk(b)·A_c·ω',
      substitution: `N_ult = ${num(mg, 3)}·${num(phi1, 3)}·${num(resistanceSkUsed, 2)}·${num(compressedAreaMm2, 0)}·${num(omega, 3)} / 1000 = ${num(capacityKN, 1)} кН`,
      result: `${num(capacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330.2020 п. 7.31 (7.22), п. 7.32 (7.25)',
    },
    {
      stepTitle: 'Проверка армированной кладки',
      formula: 'N ≤ mg·φ₁·R_sk·A_c·ω',
      substitution: `${num(args.axialForceKN, 1)} кН ${utilization <= 1 ? '≤' : '>'} ${num(capacityKN, 1)} кН (использование ${num(utilization * 100, 0)} %)`
        + (meshApplicable ? '' : '; условия применения сетчатого армирования не выполнены'),
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330.2020 п. 7.31, 7.32',
    },
  ];

  const warnings: string[] = [
    'Расчёт по СП 15.13330.2020 п. 7.31–7.32: сетчатое армирование учитывается при растворе марки не ниже М50 и высоте ряда кладки не более 150 мм; R_sk ограничено 2R. R_s принято по введённому значению (с γ_cs = 0,75 для А240 по табл. 6.14), R_sn — равным R_s.',
  ];
  if ((args.mortarGrade ?? 50) < 50) {
    warnings.push('Марка раствора ниже М50 — по п. 7.31 сетчатое армирование в расчёте не учитывается; принимайте раствор не ниже М50.');
  }
  if ((args.courseHeightMm ?? 0) > 150) {
    warnings.push('Высота ряда кладки более 150 мм — прочностные характеристики кладки с сетчатым армированием принимаются по экспериментальным данным (п. 7.31).');
  }
  if (percentMu < 0.1) {
    warnings.push('Процент армирования менее 0,1 % — по п. 7.31 сечение рассчитывается как неармированное.');
  }
  if (outOfCore) {
    warnings.push('e₀ > 0,17h — по примечанию 1 к п. 7.32 сетчатое армирование при внецентренном сжатии не применяется: увеличьте сечение или перейдите на продольное армирование.');
  }
  if (slenderness > 15) {
    warnings.push('λ_h > 15 — по примечанию 1 к п. 7.32 сетчатое армирование при внецентренном сжатии не применяется.');
  }
  if (!meshApplicable) {
    warnings.push('Условия применения сетчатого армирования (п. 7.31–7.32) не выполнены — армирование в расчёте не учтено, сечение проверено как неармированное.');
  }
  if (percentMu > meshLimitPercent / (eccentricityRatio > 0 ? eccentricTerm : 1) + 1e-9) {
    warnings.push(`Процент армирования ${num(percentMu, 3)} % превышает допустимый предел ${num(meshLimitPercent / (eccentricityRatio > 0 ? eccentricTerm : 1), 2)} % (п. 7.31–7.32).`);
  }

  return {
    check: 'reinforced',
    meshAreaMm2,
    percentMu,
    meshLimitPercent,
    voidsCoefficient,
    resistanceSkMPa: resistanceSkUsed,
    resistanceSkLimitMPa: 2 * args.resistanceMPa,
    alphaElastic: material.alphaElastic,
    alphaElasticSk,
    slenderness,
    phi,
    phi1,
    mg,
    compressedAreaMm2,
    omega,
    capacityKN,
    utilization,
    meshApplicable,
    passes,
    warnings,
    steps,
  };
}
