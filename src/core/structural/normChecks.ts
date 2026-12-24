import type { CalculationStep } from '../calculations/model';
import type { ConcreteClassId, RebarGradeId } from '../field/rebar';
import { CONCRETE_RBT_MPA, REBAR_GRADE_PARAMS } from '../field/rebar';
import { CONCRETE_RB_MPA } from './beamBending';
import { checkSlabPunchingSp63, type PunchingColumnPosition, type SlabPunchingResult } from './anchorsAndPunching';
import {
  calculateDesignResistanceR,
  type DesignResistanceRResult,
  type SoilResistanceAutoArgs,
} from './soilFoundationSp22';

export type SteelBucklingCurve = 'a' | 'b' | 'c';

export interface RcShearCrackResult {
  effectiveDepthMm: number;
  maxConcreteStrutKN: number;
  concreteCapacityKN: number;
  stirrupCapacityKN: number;
  bentBarsCapacityKN: number;
  totalShearCapacityKN: number;
  shearPasses: boolean;
  rswMPaUsed: number;
  stirrupAreaMm2: number;
  qswFactKNPerM: number;
  qswMinKNPerM: number;
  crackingMomentKNM: number;
  crackWidthMm: number;
  crackLimitMm: number;
  crackPasses: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/** Результат единой проверки продавливания (реэкспорт из anchorsAndPunching). */
export type PunchingShearResult = SlabPunchingResult;

export interface SteelColumnBucklingResult {
  slenderness: number;
  reducedSlenderness: number;
  phi: number;
  criticalStressMPa: number;
  actualStressMPa: number;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

export interface FootingBearingResult {
  areaM2: number;
  totalLoadWithBackfillKN: number;
  pAvgKPa: number;
  pMaxKPa: number;
  pMinKPa: number;
  /** Расчётное сопротивление грунта основания R, кПа (ручное или по формуле (5.7) СП 22.13330). */
  soilResistanceKPa: number;
  /** Источник R: ручной ввод или расчёт по СП 22. */
  resistanceSource: 'manual' | 'sp22';
  edgeLimitKPa: number;
  upliftDetected: boolean;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

export const CONCRETE_EB_MPA: Record<ConcreteClassId, number> = {
  B15: 24000,
  B20: 27500,
  B25: 30000,
  B30: 32500,
  B35: 34500,
  B40: 36000,
};

export const CONCRETE_RBT_SER_MPA: Record<ConcreteClassId, number> = {
  B15: 1.10,
  B20: 1.35,
  B25: 1.55,
  B30: 1.75,
  B35: 1.95,
  B40: 2.10,
};

function positive(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/** Оценочная проверка ЖБ балки на поперечную силу Q (хомуты и отгибы) и ширину раскрытия трещин по СП 63.13330. */
export function checkRcShearAndCracking(args: {
  shearForceKN: number;
  serviceMomentKNM: number;
  widthMm: number;
  heightMm: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
  stirrupDiaMm: number;
  stirrupLegs: number;
  stirrupSpacingMm: number;
  mainRebarAreaMm2: number;
  mainBarDiaMm: number;
  crackLimitMm?: number;
  /** Расчётное сопротивление поперечной арматуры R_sw, МПа (по умолчанию 280 — консервативно для A400/A500). */
  rswMPa?: number;
  /** Суммарная площадь отгибов A_s,inc, пересекающих наклонное сечение, мм². */
  bentBarAreaMm2?: number;
  /** Угол наклона отгибов к продольной оси, град (по умолчанию 45°). */
  bentBarAngleDeg?: number;
}): RcShearCrackResult {
  nonNeg(args.shearForceKN, 'Поперечная сила Q, кН');
  nonNeg(args.serviceMomentKNM, 'Нормативный момент Mser, кН·м');
  positive(args.widthMm, 'Ширина b, мм');
  positive(args.heightMm, 'Высота h, мм');
  positive(args.coverMm, 'Привязка ц.т. арматуры a, мм');
  positive(args.stirrupDiaMm, 'Диаметр хомутов, мм');
  positive(args.stirrupLegs, 'Число ветвей хомутов');
  positive(args.stirrupSpacingMm, 'Шаг хомутов, мм');
  positive(args.mainRebarAreaMm2, 'Площадь растянутой арматуры As, мм²');
  positive(args.mainBarDiaMm, 'Диаметр продольной арматуры, мм');
  const h0 = args.heightMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Высота h должна быть больше привязки арматуры a.');

  const rb = CONCRETE_RB_MPA[args.concreteClass];
  const rbt = CONCRETE_RBT_MPA[args.concreteClass];
  const rbtSer = CONCRETE_RBT_SER_MPA[args.concreteClass];
  const eb = CONCRETE_EB_MPA[args.concreteClass];

  // Срез по СП 63.13330 п. 8.1.32-8.1.35: Rsw задаётся расчётом (по умолчанию консервативно 280 МПа)
  const rswMPa = args.rswMPa ?? 280;
  positive(rswMPa, 'R_sw поперечной арматуры, МПа');
  const bentBarAreaMm2 = args.bentBarAreaMm2 ?? 0;
  nonNeg(bentBarAreaMm2, 'Площадь отгибов A_s,inc, мм²');
  const bentBarAngleDeg = args.bentBarAngleDeg ?? 45;
  if (!Number.isFinite(bentBarAngleDeg) || bentBarAngleDeg <= 0 || bentBarAngleDeg > 90) {
    throw new RangeError('Угол наклона отгибов должен быть в диапазоне (0°; 90°].');
  }
  const bentBarsCapacityKN = (rswMPa * bentBarAreaMm2 * Math.sin((bentBarAngleDeg * Math.PI) / 180)) / 1000;
  const maxConcreteStrutKN = (0.3 * rb * args.widthMm * h0) / 1000;
  const stirrupAreaMm2 = args.stirrupLegs * ((Math.PI * args.stirrupDiaMm ** 2) / 4);
  const qswFactNPerMm = (rswMPa * stirrupAreaMm2) / args.stirrupSpacingMm;
  const qswFactKNPerM = qswFactNPerMm; // 1 N/mm = 1 kN/m
  const qswMinKNPerM = 0.25 * rbt * args.widthMm; // 0.25*Rbt*b in N/mm

  // Минимизация по длине проекции наклонной трещины c в пределах [h0; 2*h0]
  // Q_ult = Q_b + Q_sw + Q_s,inc (отгибы воспринимают R_sw·A_s,inc·sin α)
  const bentBarsCapacityN = bentBarsCapacityKN * 1000;
  let bestTotalN = Infinity;
  let bestQbN = 0;
  let bestQswN = 0;
  for (let i = 0; i <= 40; i += 1) {
    const c = h0 + (h0 * i) / 40;
    const qbRaw = (1.5 * rbt * args.widthMm * h0 * h0) / c;
    const qb = Math.min(2.5 * rbt * args.widthMm * h0, Math.max(0.5 * rbt * args.widthMm * h0, qbRaw));
    const qswTerm = 0.75 * qswFactNPerMm * c;
    if (qb + qswTerm + bentBarsCapacityN < bestTotalN) {
      bestTotalN = qb + qswTerm + bentBarsCapacityN;
      bestQbN = qb;
      bestQswN = qswTerm;
    }
  }
  const concreteCapacityKN = bestQbN / 1000;
  const stirrupCapacityKN = bestQswN / 1000;
  const totalShearCapacityKN = Math.min(maxConcreteStrutKN, concreteCapacityKN + stirrupCapacityKN + bentBarsCapacityKN);
  const shearPasses = args.shearForceKN <= totalShearCapacityKN;

  // Оценочное раскрытие трещин (СП 63 п. 8.2.15-8.2.17)
  const wPlMm3 = (1.3 * args.widthMm * args.heightMm ** 2) / 6;
  const crackingMomentKNM = (rbtSer * wPlMm3) / 1e6;
  const crackLimitMm = args.crackLimitMm ?? 0.3;

  let crackWidthMm = 0;
  if (args.serviceMomentKNM > crackingMomentKNM) {
    const es = 200000;
    const alphaS = es / eb;
    const mu = args.mainRebarAreaMm2 / (args.widthMm * h0);
    const xm = h0 * (Math.sqrt((mu * alphaS) ** 2 + 2 * mu * alphaS) - mu * alphaS);
    const zs = Math.max(0.5 * h0, h0 - xm / 3);
    const sigmaSMPa = (args.serviceMomentKNM * 1e6) / (zs * args.mainRebarAreaMm2);
    const psiS = Math.max(0.2, 1 - 0.8 * (crackingMomentKNM / args.serviceMomentKNM));
    const abt = args.widthMm * Math.min(2 * args.coverMm, 0.5 * args.heightMm);
    const lsRaw = 0.5 * (abt / args.mainRebarAreaMm2) * args.mainBarDiaMm;
    const lsMm = Math.min(400, Math.min(40 * args.mainBarDiaMm, Math.max(100, 10 * args.mainBarDiaMm, lsRaw)));
    // phi1 = 1.4 (длительное), phi2 = 0.5 (период.), phi3 = 1.0 (изгиб)
    crackWidthMm = 1.4 * 0.5 * 1.0 * psiS * (sigmaSMPa / es) * lsMm;
  }
  const crackPasses = crackWidthMm <= crackLimitMm;

  const warnings: string[] = [];
  if (args.rswMPa === undefined) {
    warnings.push('Поперечное расчётное сопротивление принято консервативно Rsw = 280 МПа; задайте R_sw по классу арматуры (A240 — 170, A400 — 280, A500 — 300 МПа) и сверьтесь с СП 63.13330.');
  }
  const maxAllowedSpacing = Math.min(0.5 * h0, 300);
  if (args.stirrupSpacingMm > maxAllowedSpacing) {
    warnings.push(`Шаг хомутов (${args.stirrupSpacingMm} мм) превышает конструктивный максимум min(0.5h0; 300) = ${Math.round(maxAllowedSpacing)} мм.`);
  }
  if (qswFactKNPerM < qswMinKNPerM) {
    warnings.push(`Интенсивность хомутов (${qswFactKNPerM.toFixed(1)} кН/м) меньше конструктивного минимума 0.25·Rbt·b = ${qswMinKNPerM.toFixed(1)} кН/м.`);
  }
  if (bentBarAreaMm2 > 0) {
    warnings.push(`Отгибы учтены как суммарная площадь A_s,inc = ${bentBarAreaMm2} мм² под углом ${bentBarAngleDeg}° к оси; проверьте размещение отгибов в пределах проекции наклонного сечения (СП 63.13330 п. 8.1.32).`);
  }
  if (!shearPasses) {
    warnings.push('Поперечная сила превышает несущую способность сечения: уменьшите шаг хомутов, увеличьте диаметр/число срезов или поставьте отгибы.');
  }
  if (!crackPasses) {
    warnings.push(`Расчётная ширина трещин (${crackWidthMm.toFixed(3)} мм) превышает предел ${crackLimitMm} мм.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Рабочая высота сечения h₀',
      formula: 'h₀ = h − a',
      substitution: `h₀ = ${args.heightMm} − ${args.coverMm} = ${h0.toFixed(1)} мм`,
      result: `${h0.toFixed(1)} мм`,
      clauseRef: 'СП 63.13330 п. 8.1.32',
    },
    {
      stepTitle: 'Предельная поперечная сила по бетонной полосе',
      formula: 'Q_max = 0,3·Rb·b·h₀',
      substitution: `Q_max = 0,3·${rb}·${args.widthMm}·${h0.toFixed(1)} / 1000 = ${maxConcreteStrutKN.toFixed(1)} кН`,
      result: `${maxConcreteStrutKN.toFixed(1)} кН`,
      clauseRef: 'СП 63.13330 п. 8.1.35',
    },
    {
      stepTitle: 'Хомуты: площадь и интенсивность поперечного армирования',
      formula: 'A_sw = n·π·d_sw²/4;  q_sw = R_sw·A_sw/s',
      substitution: `A_sw = ${args.stirrupLegs}·π·${args.stirrupDiaMm}²/4 = ${stirrupAreaMm2.toFixed(1)} мм²; q_sw = ${rswMPa}·${stirrupAreaMm2.toFixed(1)}/${args.stirrupSpacingMm} = ${qswFactKNPerM.toFixed(1)} кН/м (минимум ${qswMinKNPerM.toFixed(1)})`,
      result: `${qswFactKNPerM.toFixed(1)} кН/м`,
      clauseRef: 'СП 63.13330 п. 8.1.32—8.1.35',
    },
    {
      stepTitle: 'Отгибы: поперечное усилие по наклонному сечению',
      formula: 'Q_s,inc = R_sw·A_s,inc·sin α',
      substitution: bentBarAreaMm2 > 0
        ? `Q_s,inc = ${rswMPa}·${bentBarAreaMm2}·sin ${bentBarAngleDeg}° / 1000 = ${bentBarsCapacityKN.toFixed(1)} кН`
        : 'отгибы не заданы (A_s,inc = 0)',
      result: `${bentBarsCapacityKN.toFixed(1)} кН`,
      clauseRef: 'СП 63.13330 п. 8.1.32',
    },
    {
      stepTitle: 'Поперечная сила, воспринимаемая бетоном, хомутами и отгибами',
      formula: 'Q_b = 1,5·Rbt·b·h₀²/c;  Q_sw = 0,75·q_sw·c;  Q_ult = min(Q_max; Q_b + Q_sw + Q_s,inc)',
      substitution: `Q_b = ${concreteCapacityKN.toFixed(1)} кН; Q_sw = ${stirrupCapacityKN.toFixed(1)} кН; Q_s,inc = ${bentBarsCapacityKN.toFixed(1)} кН; Q_ult = ${totalShearCapacityKN.toFixed(1)} кН`,
      result: `${totalShearCapacityKN.toFixed(1)} кН`,
      clauseRef: 'СП 63.13330 п. 8.1.32—8.1.35',
    },
    {
      stepTitle: 'Проверка прочности по поперечной силе',
      formula: 'Q ≤ Q_ult',
      substitution: `${args.shearForceKN} ≤ ${totalShearCapacityKN.toFixed(1)} кН`,
      result: shearPasses ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 63.13330 п. 8.1.32',
    },
    {
      stepTitle: 'Момент образования трещин',
      formula: 'M_crc = Rbt,ser·W_pl;  W_pl = 1,3·b·h²/6',
      substitution: `W_pl = 1,3·${args.widthMm}·${args.heightMm}²/6 = ${wPlMm3.toFixed(0)} мм³; M_crc = ${rbtSer}·${wPlMm3.toFixed(0)} / 10⁶ = ${crackingMomentKNM.toFixed(2)} кН·м`,
      result: `${crackingMomentKNM.toFixed(2)} кН·м`,
      clauseRef: 'СП 63.13330 п. 8.2.8',
    },
    {
      stepTitle: 'Ширина раскрытия трещин',
      formula: 'a_crc = φ₁·φ₂·φ₃·ψ_s·(σ_s/E_s)·l_s',
      substitution: `a_crc = ${crackWidthMm.toFixed(3)} мм при M_ser = ${args.serviceMomentKNM} кН·м`,
      result: `${crackWidthMm.toFixed(3)} мм ≤ ${crackLimitMm} мм`,
      clauseRef: 'СП 63.13330 п. 8.2.15—8.2.17',
    },
  ];

  return {
    effectiveDepthMm: h0,
    maxConcreteStrutKN,
    concreteCapacityKN,
    stirrupCapacityKN,
    bentBarsCapacityKN,
    totalShearCapacityKN,
    shearPasses,
    rswMPaUsed: rswMPa,
    stirrupAreaMm2,
    qswFactKNPerM,
    qswMinKNPerM,
    crackingMomentKNM,
    crackWidthMm,
    crackLimitMm,
    crackPasses,
    warnings,
    steps,
  };
}

/**
 * Продавливание плиты (совместимая обёртка над единым модулем checkSlabPunchingSp63, СП 63.13330 п. 8.1.46–8.1.52).
 * Расчёт ведётся по одной методике: внутренняя/краевая/угловая колонна, вычет проёма, моменты, поперечная арматура.
 */
export function checkSlabPunchingShear(args: {
  forceKN: number;
  momentXKNM: number;
  momentYKNM: number;
  columnAMm: number;
  columnBMm: number;
  slabThicknessMm: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
  columnPosition?: PunchingColumnPosition;
  openingDeductionMm?: number;
  stirrupAreaPerPerimeterStepMm2?: number;
  rebarRswMPa?: number;
}): PunchingShearResult {
  return checkSlabPunchingSp63({
    columnPosition: args.columnPosition ?? 'interior',
    colWidthXMm: args.columnAMm,
    colDepthYMm: args.columnBMm,
    slabThicknessMm: args.slabThicknessMm,
    coverMm: args.coverMm,
    concreteClass: args.concreteClass,
    punchingForceKN: args.forceKN,
    momentXKNM: args.momentXKNM,
    momentYKNM: args.momentYKNM,
    openingDeductionMm: args.openingDeductionMm,
    stirrupAreaPerPerimeterStepMm2: args.stirrupAreaPerPerimeterStepMm2,
    rebarRswMPa: args.rebarRswMPa,
  });
}

// =========================================================================
// ПРОВЕРКА ПРИНЯТОГО АРМИРОВАНИЯ ПО ПРОЧНОСТИ (СП 63.13330)
// =========================================================================

export interface RcAdoptedReinforcementResult {
  /** Вид работы сечения: изгиб или внецентренное сжатие. */
  sectionKind: 'bending' | 'column';
  effectiveDepthMm: number;
  rbMPa: number;
  rsMPa: number;
  xiR: number;
  xi: number;
  compressionZoneHeightMm: number;
  overReinforced: boolean;
  /** Предельный момент по принятому армированию, кН·м. */
  ultimateMomentKNM: number;
  designMomentKNM: number;
  utilization: number;
  passes: boolean;
  providedAreaMm2: number;
  providedCompressionAreaMm2: number;
  rebarPercent: number;
  minRebarPercent: number;
  minRebarPasses: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Проверка принятого армирования прямоугольного ЖБ сечения по прочности (СП 63.13330 п. 8.1.8, 8.1.14):
 * - изгиб (балка, плита): x = (Rs·As − Rsc·As')/(Rb·b); M_ult = Rb·b·x·(h₀ − 0,5x) + Rsc·As'·(h₀ − a');
 * - внецентренное сжатие (колонна): то же уравнение равновесия при заданной N, проверка N·e ≤ M_ult.
 * Учитывает фактическую (принятую) площадь арматуры, ξ ≤ ξR и минимальный процент армирования (п. 10.3.7).
 */
export function checkRcAdoptedReinforcement(args: {
  sectionKind?: 'beam' | 'slab' | 'column';
  widthMm: number;
  heightMm: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
  rebarGrade: RebarGradeId;
  /** Принятая площадь растянутой (для симметричной колонны — одной стороны) арматуры As, мм². */
  providedAreaMm2: number;
  /** Принятая площадь сжатой арматуры As', мм² (для колонны по умолчанию = As). */
  providedCompressionAreaMm2?: number;
  /** Привязка сжатой арматуры a', мм (по умолчанию = a). */
  compressionCoverMm?: number;
  designMomentKNM: number;
  /** Продольная сила для колонны, кН (сжатие — положительная). */
  designAxialForceKN?: number;
  /** Расчётная длина колонны l0, м (для эксцентриситета ea и η). */
  effectiveLengthM?: number;
}): RcAdoptedReinforcementResult {
  positive(args.widthMm, 'Ширина сечения b, мм');
  positive(args.heightMm, 'Высота сечения h, мм');
  positive(args.coverMm, 'Привязка рабочей арматуры a, мм');
  positive(args.providedAreaMm2, 'Принятая площадь арматуры As, мм²');
  nonNeg(Math.abs(args.designMomentKNM), 'Расчётный момент M, кН·м');
  const axialKN = args.designAxialForceKN ?? 0;
  if (!Number.isFinite(axialKN) || axialKN < 0) throw new RangeError('Продольная сила колонны: сжатие задаётся положительным числом.');
  const isColumn = (args.sectionKind ?? 'beam') === 'column' || axialKN > 0;
  const h0 = args.heightMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Высота сечения h должна превышать привязку арматуры a.');
  const aComp = args.compressionCoverMm ?? args.coverMm;
  positive(aComp, 'Привязка сжатой арматуры a\', мм');
  if (aComp >= h0) throw new RangeError('Привязка сжатой арматуры a\' должна быть меньше рабочей высоты h₀.');
  const asComp = args.providedCompressionAreaMm2 ?? (isColumn ? args.providedAreaMm2 : 0);
  nonNeg(asComp, 'Принятая площадь сжатой арматуры As\', мм²');

  const rb = CONCRETE_RB_MPA[args.concreteClass];
  const rs = REBAR_GRADE_PARAMS[args.rebarGrade].rsMPa;
  const rsc = rs;
  const epsS = rs / 200000;
  const xiR = 0.8 / (1 + epsS / 0.0035);
  const alphaR = xiR * (1 - 0.5 * xiR);

  const b = args.widthMm;
  const as = args.providedAreaMm2;
  let xRaw: number;
  let designMomentKNM = Math.abs(args.designMomentKNM);
  let eta = 1;
  let e0Mm = 0;
  let eDesignMm = 0;
  let nCrKN = Number.POSITIVE_INFINITY;

  if (isColumn) {
    const nKN = Math.max(axialKN, 1e-6);
    const l0M = args.effectiveLengthM ?? 0;
    const eaMm = Math.max(args.heightMm / 30, l0M > 0 ? (l0M * 1000) / 600 : 0, 10);
    const eStatMm = (Math.abs(args.designMomentKNM) * 1000) / nKN;
    e0Mm = Math.max(eStatMm, eaMm);
    if (l0M > 0) {
      const eb = CONCRETE_EB_MPA[args.concreteClass];
      const iMm4 = (b * args.heightMm ** 3) / 12;
      const l0Mm = l0M * 1000;
      const deltaE = Math.max(0.15, Math.min(1.5, e0Mm / args.heightMm));
      const kb = 0.15 / (1.5 * (0.3 + deltaE));
      nCrKN = ((Math.PI ** 2 * kb * eb * iMm4) / (l0Mm * l0Mm)) / 1000;
      eta = nCrKN > nKN * 1.05 ? 1 / (1 - nKN / nCrKN) : 10;
    }
    eDesignMm = e0Mm * eta + 0.5 * args.heightMm - args.coverMm;
    designMomentKNM = (nKN * eDesignMm) / 1000;
    xRaw = (nKN * 1000 + rs * as - rsc * asComp) / (rb * b);
  } else {
    xRaw = (rs * as - rsc * asComp) / (rb * b);
  }

  const overReinforced = xRaw > xiR * h0 + 1e-9;
  const x = Math.max(0, Math.min(xRaw, xiR * h0));
  const xi = h0 > 0 ? x / h0 : 0;
  const ultimateMomentKNM = (rb * b * x * (h0 - 0.5 * x) + rsc * asComp * (h0 - aComp)) / 1e6;
  const utilization = ultimateMomentKNM > 0 ? designMomentKNM / ultimateMomentKNM : Number.POSITIVE_INFINITY;
  const passes = utilization <= 1 + 1e-9 && !overReinforced;

  const rebarPercent = isColumn
    ? ((as + asComp) / (b * args.heightMm)) * 100
    : (as / (b * h0)) * 100;
  const minRebarPercent = 0.1;
  const minRebarPasses = rebarPercent + 1e-9 >= minRebarPercent;

  const warnings: string[] = [
    'Проверка по принятому армированию выполнена для прямоугольного сечения без учёта работы бетона растянутой зоны и предварительного напряжения; для сложных сечений и косого изгиба уточняйте по ПК ЛИРА/SCAD.',
  ];
  if (overReinforced) {
    warnings.push(`Сечение переармировано: ξ = ${(xRaw / h0).toFixed(3)} > ξ_R = ${xiR.toFixed(3)} (СП 63.13330 п. 8.1.8) — разрушение хрупкое по бетону, увеличьте сечение или класс бетона.`);
  }
  if (!minRebarPasses) {
    warnings.push(`Процент армирования μ = ${rebarPercent.toFixed(3)} % ниже конструктивного минимума ${minRebarPercent} % (СП 63.13330 п. 10.3.7).`);
  }
  if (!passes) {
    warnings.push(`Прочность по принятому армированию не обеспечена: M = ${designMomentKNM.toFixed(1)} кН·м > M_ult = ${ultimateMomentKNM.toFixed(1)} кН·м — увеличьте As или сечение.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Рабочая высота и граничная высота сжатой зоны',
      formula: 'h₀ = h − a;  ξ_R = 0,8 / (1 + (R_s/E_s)/0,0035);  α_R = ξ_R·(1 − 0,5·ξ_R)',
      substitution: `h₀ = ${args.heightMm} − ${args.coverMm} = ${h0.toFixed(1)} мм; R_b = ${rb} МПа; R_s = ${rs} МПа; ξ_R = ${xiR.toFixed(3)}; α_R = ${alphaR.toFixed(3)}`,
      result: `h₀ = ${h0.toFixed(1)} мм · ξ_R = ${xiR.toFixed(3)}`,
      clauseRef: 'СП 63.13330 п. 8.1.8',
    },
    ...(isColumn
      ? [{
          stepTitle: 'Эксцентриситет и продольный изгиб колонны',
          formula: 'e₀ = max(M/N; e_a);  η = 1/(1 − N/N_cr);  e = e₀·η + h/2 − a',
          substitution: `e₀ = ${e0Mm.toFixed(1)} мм; η = ${eta.toFixed(3)}; N_cr = ${Number.isFinite(nCrKN) ? nCrKN.toFixed(0) : '—'} кН; e = ${eDesignMm.toFixed(1)} мм`,
          result: `e = ${eDesignMm.toFixed(1)} мм · N·e = ${designMomentKNM.toFixed(1)} кН·м`,
          clauseRef: 'СП 63.13330 п. 8.1.15',
        }]
      : []),
    {
      stepTitle: 'Высота сжатой зоны из равновесия продольных сил',
      formula: 'x = (N + R_s·A_s − R_sc·A_s\') / (R_b·b)',
      substitution: isColumn
        ? `x = (${axialKN.toFixed(1)}·10³ + ${rs}·${as} − ${rsc}·${asComp}) / (${rb}·${b}) = ${xRaw.toFixed(1)} мм`
        : `x = (${rs}·${as} − ${rsc}·${asComp}) / (${rb}·${b}) = ${xRaw.toFixed(1)} мм`,
      result: `x = ${x.toFixed(1)} мм · ξ = ${xi.toFixed(3)} ${overReinforced ? '> ξ_R — переармировано' : '≤ ξ_R'}`,
      clauseRef: 'СП 63.13330 п. 8.1.8, 8.1.14',
    },
    {
      stepTitle: 'Предельный момент по принятому армированию',
      formula: 'M_ult = R_b·b·x·(h₀ − 0,5x) + R_sc·A_s\'·(h₀ − a\')',
      substitution: `M_ult = ${rb}·${b}·${x.toFixed(1)}·(${h0.toFixed(1)} − 0,5·${x.toFixed(1)}) + ${rsc}·${asComp}·(${h0.toFixed(1)} − ${aComp}) = ${ultimateMomentKNM.toFixed(2)} кН·м`,
      result: `${ultimateMomentKNM.toFixed(2)} кН·м`,
      clauseRef: 'СП 63.13330 п. 8.1.8, 8.1.14',
    },
    {
      stepTitle: 'Проверка прочности по принятому армированию',
      formula: isColumn ? 'N·e ≤ M_ult' : 'M ≤ M_ult',
      substitution: `${designMomentKNM.toFixed(2)} ${passes ? '≤' : '>'} ${ultimateMomentKNM.toFixed(2)} кН·м (использование ${(utilization * 100).toFixed(0)} %)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 63.13330 п. 8.1.8, 8.1.14',
    },
    {
      stepTitle: 'Минимальный процент армирования',
      formula: 'μ = 100·A_s/(b·h₀) ≥ 0,1 %',
      substitution: `μ = ${rebarPercent.toFixed(3)} % ${minRebarPasses ? '≥' : '<'} ${minRebarPercent.toFixed(1)} %`,
      result: minRebarPasses ? 'в норме' : 'ниже минимума',
      clauseRef: 'СП 63.13330 п. 10.3.7',
    },
  ];

  return {
    sectionKind: isColumn ? 'column' : 'bending',
    effectiveDepthMm: h0,
    rbMPa: rb,
    rsMPa: rs,
    xiR,
    xi,
    compressionZoneHeightMm: x,
    overReinforced,
    ultimateMomentKNM,
    designMomentKNM,
    utilization,
    passes,
    providedAreaMm2: as,
    providedCompressionAreaMm2: asComp,
    rebarPercent,
    minRebarPercent,
    minRebarPasses,
    warnings,
    steps,
  };
}

// =========================================================================
// ПОПЕРЕЧНАЯ АРМАТУРА ПЛИТЫ (СРЕЗ ПЛИТЫ, СП 63.13330 п. 8.1.32–8.1.35)
// =========================================================================

export interface RcSlabShearResult {
  effectiveDepthMm: number;
  widthMm: number;
  maxConcreteStrutKNPerM: number;
  /** Несущая способность бетона без поперечной арматуры, кН/м. */
  concreteCapacityKNPerM: number;
  stirrupCapacityKNPerM: number;
  totalShearCapacityKNPerM: number;
  shearPasses: boolean;
  /** Бетона недостаточно — требуется поперечная арматура (хомуты/шпильки). */
  transverseRequired: boolean;
  qswFactKNPerM: number;
  qswMinKNPerM: number;
  requiredQswKNPerM: number;
  recommendedStirrupSpacingMm: number | null;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Проверка монолитной плиты на поперечную силу (срез по наклонному сечению) и потребность в поперечной арматуре плиты:
 * Q ≤ min(0,3·Rb·b·h₀; Q_b + Q_sw), Q_b = min/max(1,5·Rbt·b·h₀²/c; 0,5…2,5·Rbt·b·h₀), c ∈ [h₀; 2h₀].
 * Ширина полосы по умолчанию b = 1000 мм (расчёт на 1 м плиты).
 */
export function checkRcSlabShear(args: {
  shearForceKNPerM: number;
  slabThicknessMm: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
  widthMm?: number;
  stirrupDiaMm?: number;
  stirrupLegs?: number;
  stirrupSpacingMm?: number;
  rswMPa?: number;
}): RcSlabShearResult {
  nonNeg(args.shearForceKNPerM, 'Поперечная сила Q, кН/м');
  positive(args.slabThicknessMm, 'Толщина плиты h, мм');
  positive(args.coverMm, 'Привязка арматуры a, мм');
  const h0 = args.slabThicknessMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Толщина плиты h должна превышать привязку арматуры a.');
  const b = args.widthMm ?? 1000;
  positive(b, 'Ширина полосы плиты b, мм');

  const rb = CONCRETE_RB_MPA[args.concreteClass];
  const rbt = CONCRETE_RBT_MPA[args.concreteClass];
  const rsw = args.rswMPa ?? 280;
  positive(rsw, 'R_sw поперечной арматуры, МПа');

  const hasStirrups = typeof args.stirrupDiaMm === 'number' && typeof args.stirrupSpacingMm === 'number'
    && args.stirrupDiaMm > 0 && args.stirrupSpacingMm > 0;
  const stirrupLegs = args.stirrupLegs ?? 2;
  let stirrupAreaMm2 = 0;
  if (hasStirrups) {
    positive(args.stirrupDiaMm as number, 'Диаметр поперечной арматуры, мм');
    positive(args.stirrupSpacingMm as number, 'Шаг поперечной арматуры, мм');
    positive(stirrupLegs, 'Число ветвей поперечной арматуры');
    stirrupAreaMm2 = stirrupLegs * (Math.PI * (args.stirrupDiaMm as number) ** 2) / 4;
  }
  const qswFactKNPerM = hasStirrups ? (rsw * stirrupAreaMm2) / (args.stirrupSpacingMm as number) : 0;
  const qswMinKNPerM = 0.25 * rbt * b;
  const maxConcreteStrutKNPerM = (0.3 * rb * b * h0) / 1000;

  const minQbAt = (qswNPerMm: number) => {
    let best = Number.POSITIVE_INFINITY;
    let bestQb = 0;
    let bestQsw = 0;
    for (let i = 0; i <= 40; i += 1) {
      const c = h0 + (h0 * i) / 40;
      const qbRaw = (1.5 * rbt * b * h0 * h0) / c;
      const qb = Math.min(2.5 * rbt * b * h0, Math.max(0.5 * rbt * b * h0, qbRaw));
      const qswTerm = 0.75 * qswNPerMm * c;
      if (qb + qswTerm < best) {
        best = qb + qswTerm;
        bestQb = qb;
        bestQsw = qswTerm;
      }
    }
    return { bestN: best, bestQbN: bestQb, bestQswN: bestQsw };
  };

  const concreteOnly = minQbAt(0);
  const concreteCapacityKNPerM = concreteOnly.bestQbN / 1000;
  const withStirrups = minQbAt(qswFactKNPerM);
  const stirrupCapacityKNPerM = withStirrups.bestQswN / 1000;
  const totalShearCapacityKNPerM = Math.min(maxConcreteStrutKNPerM, concreteCapacityKNPerM + stirrupCapacityKNPerM);
  const shearPasses = args.shearForceKNPerM <= totalShearCapacityKNPerM + 1e-9;
  const transverseRequired = args.shearForceKNPerM > concreteCapacityKNPerM + 1e-9;

  let requiredQswKNPerM = 0;
  let recommendedStirrupSpacingMm: number | null = null;
  if (transverseRequired) {
    // Минимальная интенсивность хомутов, при которой Q_b(c) + 0,75·q_sw·c ≥ Q для всех c ∈ [h₀; 2h₀]
    for (let i = 0; i <= 40; i += 1) {
      const c = h0 + (h0 * i) / 40;
      const qbRaw = (1.5 * rbt * b * h0 * h0) / c;
      const qb = Math.min(2.5 * rbt * b * h0, Math.max(0.5 * rbt * b * h0, qbRaw));
      const needed = Math.max(0, (args.shearForceKNPerM - qb / 1000) / (0.75 * (c / 1000)));
      if (needed > requiredQswKNPerM) requiredQswKNPerM = needed;
    }
    requiredQswKNPerM = Math.max(requiredQswKNPerM, qswMinKNPerM);
    const dia = hasStirrups ? (args.stirrupDiaMm as number) : 8;
    const legs = hasStirrups ? stirrupLegs : 2;
    const area = legs * (Math.PI * dia ** 2) / 4;
    const rawSpacing = Math.floor((rsw * area) / Math.max(1e-9, requiredQswKNPerM));
    recommendedStirrupSpacingMm = Math.min(Math.floor(h0 / 2), 300, Math.max(50, rawSpacing));
  }

  const warnings: string[] = [
    'Поперечная арматура в монолитных плитах обычно не ставится: при Q ≤ Q_b,min = 0,5·Rbt·b·h₀ она не требуется; при недоборе предусматривают хомуты/шпильки или увеличивают толщину плиты.',
  ];
  if (args.rswMPa === undefined && transverseRequired) {
    warnings.push('R_sw поперечной арматуры принято 280 МПа; уточните по классу арматуры (СП 63.13330 п. 8.1.32).');
  }
  if (hasStirrups && (args.stirrupSpacingMm as number) > Math.min(0.5 * h0, 300)) {
    warnings.push(`Шаг поперечной арматуры (${args.stirrupSpacingMm} мм) превышает конструктивный максимум min(0,5h₀; 300) = ${Math.round(Math.min(0.5 * h0, 300))} мм.`);
  }
  if (hasStirrups && qswFactKNPerM < qswMinKNPerM) {
    warnings.push(`Интенсивность хомутов q_sw = ${qswFactKNPerM.toFixed(1)} кН/м ниже минимума 0,25·Rbt·b = ${qswMinKNPerM.toFixed(1)} кН/м.`);
  }
  if (transverseRequired && !shearPasses) {
    warnings.push(`Поперечная сила Q = ${args.shearForceKNPerM} кН/м превышает Q_ult = ${totalShearCapacityKNPerM.toFixed(1)} кН/м: увеличьте толщину плиты, класс бетона или поставьте поперечную арматуру с шагом ≤ ${recommendedStirrupSpacingMm} мм.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Рабочая высота плиты h₀',
      formula: 'h₀ = h − a',
      substitution: `h₀ = ${args.slabThicknessMm} − ${args.coverMm} = ${h0.toFixed(1)} мм; b = ${b} мм`,
      result: `${h0.toFixed(1)} мм`,
      clauseRef: 'СП 63.13330 п. 8.1.32',
    },
    {
      stepTitle: 'Предельная поперечная сила по бетонной полосе',
      formula: 'Q_max = 0,3·R_b·b·h₀',
      substitution: `Q_max = 0,3·${rb}·${b}·${h0.toFixed(1)} / 1000 = ${maxConcreteStrutKNPerM.toFixed(1)} кН/м`,
      result: `${maxConcreteStrutKNPerM.toFixed(1)} кН/м`,
      clauseRef: 'СП 63.13330 п. 8.1.35',
    },
    {
      stepTitle: 'Несущая способность бетона по наклонному сечению',
      formula: 'Q_b = max(0,5·R_bt·b·h₀; min(1,5·R_bt·b·h₀²/c; 2,5·R_bt·b·h₀)), c ∈ [h₀; 2h₀]',
      substitution: `Q_b = ${concreteCapacityKNPerM.toFixed(1)} кН/м (минимум 0,5·R_bt·b·h₀ = ${(0.5 * rbt * b * h0 / 1000).toFixed(1)} кН/м)`,
      result: `${concreteCapacityKNPerM.toFixed(1)} кН/м`,
      clauseRef: 'СП 63.13330 п. 8.1.32',
    },
    {
      stepTitle: 'Поперечная арматура плиты',
      formula: 'q_sw = R_sw·A_sw/s;  A_sw = n·π·d_sw²/4;  Q_ult = min(Q_max; Q_b + 0,75·q_sw·c)',
      substitution: hasStirrups
        ? `A_sw = ${stirrupAreaMm2.toFixed(1)} мм²; q_sw = ${rsw}·${stirrupAreaMm2.toFixed(1)}/${args.stirrupSpacingMm} = ${qswFactKNPerM.toFixed(1)} кН/м (минимум ${qswMinKNPerM.toFixed(1)})`
        : `хомуты не заданы; при необходимости q_sw,тр = ${requiredQswKNPerM.toFixed(1)} кН/м`,
      result: `Q_ult = ${totalShearCapacityKNPerM.toFixed(1)} кН/м`,
      clauseRef: 'СП 63.13330 п. 8.1.32—8.1.34',
    },
    {
      stepTitle: 'Проверка плиты по поперечной силе',
      formula: 'Q ≤ Q_ult;  при Q ≤ Q_b поперечная арматура не требуется',
      substitution: `${args.shearForceKNPerM} ${shearPasses ? '≤' : '>'} ${totalShearCapacityKNPerM.toFixed(1)} кН/м`,
      result: shearPasses
        ? (transverseRequired ? `требуется поперечная арматура q_sw = ${requiredQswKNPerM.toFixed(1)} кН/м` : 'поперечная арматура не требуется')
        : 'не выполняется',
      clauseRef: 'СП 63.13330 п. 8.1.32',
    },
  ];

  return {
    effectiveDepthMm: h0,
    widthMm: b,
    maxConcreteStrutKNPerM,
    concreteCapacityKNPerM,
    stirrupCapacityKNPerM,
    totalShearCapacityKNPerM,
    shearPasses,
    transverseRequired,
    qswFactKNPerM,
    qswMinKNPerM,
    requiredQswKNPerM,
    recommendedStirrupSpacingMm,
    warnings,
    steps,
  };
}

/** Проверка устойчивости центрально сжатой стальной стойки по СП 16.13330 п. 7.1.3. */
export function checkSteelColumnBuckling(args: {
  axialForceKN: number;
  effectiveLengthM: number;
  areaCm2: number;
  inertiaMinCm4: number;
  ryMPa: number;
  curve?: SteelBucklingCurve;
  gammaC?: number;
  elasticModulusMPa?: number;
}): SteelColumnBucklingResult {
  positive(args.axialForceKN, 'Продольная сжимающая сила N, кН');
  positive(args.effectiveLengthM, 'Расчётная длина lef, м');
  positive(args.areaCm2, 'Площадь сечения A, см²');
  positive(args.inertiaMinCm4, 'Минимальный момент инерции Imin, см⁴');
  positive(args.ryMPa, 'Расчётное сопротивление Ry, МПа');
  const gammaC = args.gammaC ?? 1.0;
  positive(gammaC, 'Коэффициент условий работы γc');
  const E = args.elasticModulusMPa ?? 206000;
  const curve = args.curve ?? 'b';

  const iMinCm = Math.sqrt(args.inertiaMinCm4 / args.areaCm2);
  const slenderness = (args.effectiveLengthM * 100) / iMinCm;
  const reducedSlenderness = slenderness * Math.sqrt(args.ryMPa / E);

  // Параметры кривых устойчивости СП 16.13330 табл. 7
  const curveParams: Record<SteelBucklingCurve, { alpha: number; beta: number }> = {
    a: { alpha: 0.03, beta: 0.09 },
    b: { alpha: 0.04, beta: 0.14 },
    c: { alpha: 0.04, beta: 0.25 },
  };
  const { alpha, beta } = curveParams[curve];

  let phi = 1.0;
  if (reducedSlenderness > 0.4) {
    const lBar = reducedSlenderness;
    const delta = 9.87 * (1 - alpha + beta * lBar) + lBar * lBar;
    const disc = Math.max(0, delta * delta - 39.48 * lBar * lBar);
    phi = Math.min(1.0, (0.5 * (delta - Math.sqrt(disc))) / (lBar * lBar));
  }

  const actualStressMPa = (args.axialForceKN * 10) / args.areaCm2; // kN / cm2 * 10 = MPa
  const criticalStressMPa = phi * args.ryMPa * gammaC;
  const utilization = actualStressMPa / criticalStressMPa;
  const passes = utilization <= 1.0;

  const warnings: string[] = [];
  const limitSlenderness = 180 - 60 * Math.min(1, utilization);
  if (slenderness > limitSlenderness) {
    warnings.push(`Гибкость λ = ${slenderness.toFixed(1)} превышает предельную (180 − 60α = ${limitSlenderness.toFixed(1)}) по табл. 32 СП 16.`);
  }
  if (!passes) {
    warnings.push('Устойчивость сжатой стойки не обеспечена: уменьшите расчётную длину или выберите профиль с большим радиусом инерции.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Радиус инерции сечения',
      formula: 'i_min = √(I_min / A)',
      substitution: `i_min = √(${args.inertiaMinCm4} / ${args.areaCm2}) = ${iMinCm.toFixed(2)} см`,
      result: `${iMinCm.toFixed(2)} см`,
    },
    {
      stepTitle: 'Гибкость стойки',
      formula: 'λ = l_ef / i_min',
      substitution: `λ = ${(args.effectiveLengthM * 100).toFixed(0)} / ${iMinCm.toFixed(2)} = ${slenderness.toFixed(1)}`,
      result: `${slenderness.toFixed(1)}`,
      clauseRef: 'СП 16.13330 п. 7.1.3',
    },
    {
      stepTitle: 'Приведённая гибкость',
      formula: 'λ̄ = λ·√(Ry / E)',
      substitution: `λ̄ = ${slenderness.toFixed(1)}·√(${args.ryMPa} / ${E}) = ${reducedSlenderness.toFixed(3)}`,
      result: `${reducedSlenderness.toFixed(3)}`,
      clauseRef: 'СП 16.13330 п. 7.1.3',
    },
    {
      stepTitle: 'Коэффициент устойчивости φ по кривой',
      formula: `φ — по кривой устойчивости «${curve}» (табл. 7 СП 16.13330), α = ${alpha}, β = ${beta}`,
      substitution: `λ̄ = ${reducedSlenderness.toFixed(3)} → φ = ${phi.toFixed(3)}`,
      result: `φ = ${phi.toFixed(3)}`,
      clauseRef: 'СП 16.13330 п. 7.1.3',
    },
    {
      stepTitle: 'Проверка устойчивости сжатой стойки',
      formula: 'σ = N/A ≤ φ·Ry·γc',
      substitution: `σ = ${actualStressMPa.toFixed(1)} МПа ≤ ${criticalStressMPa.toFixed(1)} МПа (использование ${(utilization * 100).toFixed(0)}%)`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 16.13330 п. 7.1.3',
    },
  ];

  return {
    slenderness,
    reducedSlenderness,
    phi,
    criticalStressMPa,
    actualStressMPa,
    utilization,
    passes,
    warnings,
    steps,
  };
}

/** Проверка давления под подошвой столбчатого фундамента (СП 22.13330). */
export function checkFootingBearing(args: {
  verticalLoadKN: number;
  momentXKNM: number;
  momentYKNM: number;
  widthBM: number;
  lengthLM: number;
  depthM: number;
  /** Ручное значение R, кПа (если не задан autoResistance). */
  soilResistanceKPa?: number;
  /** Расчёт R по формуле (5.7) СП 22.13330 — альтернатива ручному вводу. */
  autoResistance?: SoilResistanceAutoArgs;
  averageUnitWeightKNM3?: number;
}): FootingBearingResult {
  positive(args.verticalLoadKN, 'Вертикальная нагрузка N, кН');
  nonNeg(Math.abs(args.momentXKNM), 'Момент Mx');
  nonNeg(Math.abs(args.momentYKNM), 'Момент My');
  positive(args.widthBM, 'Ширина подошвы B, м');
  positive(args.lengthLM, 'Длина подошвы L, м');
  nonNeg(args.depthM, 'Глубина заложения d, м');
  const gammaMean = args.averageUnitWeightKNM3 ?? 20;

  let rResult: DesignResistanceRResult | null = null;
  let soilR: number;
  if (args.autoResistance) {
    rResult = calculateDesignResistanceR({
      ...args.autoResistance,
      widthBM: Math.min(args.widthBM, args.lengthLM),
      depthM: args.depthM,
    });
    soilR = rResult.R;
  } else {
    if (args.soilResistanceKPa === undefined) {
      throw new RangeError('Расчётное сопротивление грунта R, кПа: задайте значение или включите расчёт по формуле СП 22.');
    }
    positive(args.soilResistanceKPa, 'Расчётное сопротивление грунта R, кПа');
    soilR = args.soilResistanceKPa;
  }

  const areaM2 = args.widthBM * args.lengthLM;
  const totalLoadWithBackfillKN = args.verticalLoadKN + gammaMean * areaM2 * args.depthM;
  const wx = (args.lengthLM * args.widthBM ** 2) / 6;
  const wy = (args.widthBM * args.lengthLM ** 2) / 6;
  const pAvgKPa = totalLoadWithBackfillKN / areaM2;
  const deltaP = Math.abs(args.momentXKNM) / wx + Math.abs(args.momentYKNM) / wy;
  const pMaxKPa = pAvgKPa + deltaP;
  const pMinKPa = pAvgKPa - deltaP;
  const edgeLimitKPa = 1.2 * soilR;
  const upliftDetected = pMinKPa < 0;
  const passes = pAvgKPa <= soilR && pMaxKPa <= edgeLimitKPa && !upliftDetected;

  const warnings: string[] = [
    'Вес фундамента и грунта на уступах принят по среднему удельному весу 20 кН/м³; расчёт осадки выполняется отдельно.',
  ];
  if (!rResult) {
    warnings.push(`R = ${soilR.toFixed(1)} кПа принято вручную (при наличии φ_II, c_II, γ и I_L переключите расчёт R по формуле (5.7) СП 22.13330).`);
  } else {
    warnings.push(...rResult.warnings);
  }
  if (upliftDetected) {
    warnings.push(`Обнаружен отрыв подошвы (pmin = ${pMinKPa.toFixed(1)} кПа < 0): перераспределение сжимающих напряжений повышает фактическое pmax.`);
  }
  if (pAvgKPa > soilR || pMaxKPa > edgeLimitKPa) {
    warnings.push('Давление под подошвой превышает R или 1.2R: увеличьте размеры подошвы B × L.');
  }

  const steps: CalculationStep[] = [
    ...(rResult ? rResult.steps : []),
    {
      stepTitle: 'Площадь подошвы фундамента',
      formula: 'A = B·L',
      substitution: `A = ${args.widthBM}·${args.lengthLM} = ${areaM2.toFixed(2)} м²`,
      result: `${areaM2.toFixed(2)} м²`,
    },
    {
      stepTitle: 'Полная нагрузка с учётом веса фундамента и грунта',
      formula: 'N_tot = N + γ·A·d',
      substitution: `N_tot = ${args.verticalLoadKN} + ${gammaMean}·${areaM2.toFixed(2)}·${args.depthM} = ${totalLoadWithBackfillKN.toFixed(1)} кН`,
      result: `${totalLoadWithBackfillKN.toFixed(1)} кН`,
    },
    {
      stepTitle: 'Моменты сопротивления подошвы',
      formula: 'W_x = L·B²/6;  W_y = B·L²/6',
      substitution: `W_x = ${wx.toFixed(3)} м³; W_y = ${wy.toFixed(3)} м³`,
      result: `W_x = ${wx.toFixed(3)} м³; W_y = ${wy.toFixed(3)} м³`,
    },
    {
      stepTitle: 'Среднее и краевое давление под подошвой',
      formula: 'p = N_tot / A;  p_max,min = p ± (M_x/W_x + M_y/W_y)',
      substitution: `p = ${totalLoadWithBackfillKN.toFixed(1)} / ${areaM2.toFixed(2)} = ${pAvgKPa.toFixed(1)} кПа; Δp = ${deltaP.toFixed(1)} кПа`,
      result: `p_max = ${pMaxKPa.toFixed(1)} кПа; p_min = ${pMinKPa.toFixed(1)} кПа`,
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
    {
      stepTitle: 'Проверка давления под подошвой',
      formula: 'p ≤ R;  p_max ≤ 1,2·R;  p_min ≥ 0',
      substitution: `${pAvgKPa.toFixed(1)} ≤ ${soilR.toFixed(1)} кПа; ${pMaxKPa.toFixed(1)} ≤ ${edgeLimitKPa.toFixed(1)} кПа; ${pMinKPa.toFixed(1)} ≥ 0`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
  ];

  return {
    areaM2,
    totalLoadWithBackfillKN,
    pAvgKPa,
    pMaxKPa,
    pMinKPa,
    soilResistanceKPa: soilR,
    resistanceSource: rResult ? 'sp22' : 'manual',
    edgeLimitKPa,
    upliftDetected,
    passes,
    warnings,
    steps,
  };
}
