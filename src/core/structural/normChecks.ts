import type { CalculationStep } from '../calculations/model';
import type { ConcreteClassId } from '../field/rebar';
import { CONCRETE_RBT_MPA } from '../field/rebar';
import { CONCRETE_RB_MPA } from './beamBending';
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
  totalShearCapacityKN: number;
  shearPasses: boolean;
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

export interface PunchingShearResult {
  effectiveDepthMm: number;
  perimeterMm: number;
  concreteCapacityKN: number;
  loadRatio: number;
  momentAmplificationRatio: number;
  totalUtilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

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

/** Оценочная проверка ЖБ балки на поперечную силу Q (хомуты) и ширину раскрытия трещин по СП 63.13330. */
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

  // Срез по СП 63.13330 п. 8.1.32-8.1.35 (Rsw = 280..300 МПа, принимаем консервативно 280 МПа для A400/A500 поперечной)
  const rswMPa = 280;
  const maxConcreteStrutKN = (0.3 * rb * args.widthMm * h0) / 1000;
  const stirrupAreaMm2 = args.stirrupLegs * ((Math.PI * args.stirrupDiaMm ** 2) / 4);
  const qswFactNPerMm = (rswMPa * stirrupAreaMm2) / args.stirrupSpacingMm;
  const qswFactKNPerM = qswFactNPerMm; // 1 N/mm = 1 kN/m
  const qswMinKNPerM = 0.25 * rbt * args.widthMm; // 0.25*Rbt*b in N/mm

  // Минимизация по длине проекции наклонной трещины c в пределах [h0; 2*h0]
  let bestTotalN = Infinity;
  let bestQbN = 0;
  let bestQswN = 0;
  for (let i = 0; i <= 40; i += 1) {
    const c = h0 + (h0 * i) / 40;
    const qbRaw = (1.5 * rbt * args.widthMm * h0 * h0) / c;
    const qb = Math.min(2.5 * rbt * args.widthMm * h0, Math.max(0.5 * rbt * args.widthMm * h0, qbRaw));
    const qswTerm = 0.75 * qswFactNPerMm * c;
    if (qb + qswTerm < bestTotalN) {
      bestTotalN = qb + qswTerm;
      bestQbN = qb;
      bestQswN = qswTerm;
    }
  }
  const concreteCapacityKN = bestQbN / 1000;
  const stirrupCapacityKN = bestQswN / 1000;
  const totalShearCapacityKN = Math.min(maxConcreteStrutKN, concreteCapacityKN + stirrupCapacityKN);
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

  const warnings: string[] = [
    'Поперечное расчётное сопротивление принято консервативно Rsw = 280 МПа; для точного расчёта сверьтесь с рабочей арматурой и СП 63.13330.',
  ];
  const maxAllowedSpacing = Math.min(0.5 * h0, 300);
  if (args.stirrupSpacingMm > maxAllowedSpacing) {
    warnings.push(`Шаг хомутов (${args.stirrupSpacingMm} мм) превышает конструктивный максимум min(0.5h0; 300) = ${Math.round(maxAllowedSpacing)} мм.`);
  }
  if (qswFactKNPerM < qswMinKNPerM) {
    warnings.push(`Интенсивность хомутов (${qswFactKNPerM.toFixed(1)} кН/м) меньше конструктивного минимума 0.25·Rbt·b = ${qswMinKNPerM.toFixed(1)} кН/м.`);
  }
  if (!shearPasses) {
    warnings.push('Поперечная сила превышает несущую способность сечения: уменьшите шаг хомутов или увеличьте диаметр/число срезов.');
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
      substitution: `A_sw = ${args.stirrupLegs}·π·${args.stirrupDiaMm}²/4 = ${stirrupAreaMm2.toFixed(1)} мм²; q_sw = 280·${stirrupAreaMm2.toFixed(1)}/${args.stirrupSpacingMm} = ${qswFactKNPerM.toFixed(1)} кН/м (минимум ${qswMinKNPerM.toFixed(1)})`,
      result: `${qswFactKNPerM.toFixed(1)} кН/м`,
      clauseRef: 'СП 63.13330 п. 8.1.32—8.1.35',
    },
    {
      stepTitle: 'Поперечная сила, воспринимаемая бетоном и хомутами',
      formula: 'Q_b = 1,5·Rbt·b·h₀²/c;  Q_sw = 0,75·q_sw·c;  Q_ult = min(Q_max; Q_b + Q_sw)',
      substitution: `Q_b = ${concreteCapacityKN.toFixed(1)} кН; Q_sw = ${stirrupCapacityKN.toFixed(1)} кН; Q_ult = ${totalShearCapacityKN.toFixed(1)} кН`,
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
    totalShearCapacityKN,
    shearPasses,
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

/** Проверка ЖБ плиты на продавливание колонной без поперечного армирования (СП 63.13330 п. 8.1.46). */
export function checkSlabPunchingShear(args: {
  forceKN: number;
  momentXKNM: number;
  momentYKNM: number;
  columnAMm: number;
  columnBMm: number;
  slabThicknessMm: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
}): PunchingShearResult {
  positive(args.forceKN, 'Усилие продавливания F, кН');
  nonNeg(Math.abs(args.momentXKNM), 'Момент Mx');
  nonNeg(Math.abs(args.momentYKNM), 'Момент My');
  positive(args.columnAMm, 'Размер колонны a, мм');
  positive(args.columnBMm, 'Размер колонны b, мм');
  positive(args.slabThicknessMm, 'Толщина плиты h, мм');
  positive(args.coverMm, 'Защитный слой / привязка, мм');
  const h0 = args.slabThicknessMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Толщина плиты должна превышать привязку арматуры.');

  const rbt = CONCRETE_RBT_MPA[args.concreteClass];
  const a1 = args.columnAMm + h0;
  const b1 = args.columnBMm + h0;
  const perimeterMm = 2 * (a1 + b1);
  const concreteCapacityKN = (rbt * perimeterMm * h0) / 1000;
  const loadRatio = args.forceKN / concreteCapacityKN;

  // Моменты сопротивления контура (СП 63 п. 8.1.48, k=0.5 для учёта половины момента)
  const wbxMm2 = (a1 * a1) / 3 + a1 * b1;
  const wbyMm2 = (b1 * b1) / 3 + a1 * b1;
  const fbUltX = (rbt * wbxMm2 * h0) / 1e6; // kN*m
  const fbUltY = (rbt * wbyMm2 * h0) / 1e6; // kN*m
  const rawMomentRatio = 0.5 * (Math.abs(args.momentXKNM) / fbUltX + Math.abs(args.momentYKNM) / fbUltY);
  // По СП 63 п. 8.1.46 вклад моментов принимается не более 0.5 * (F / Fb,ult)
  const momentAmplificationRatio = Math.min(rawMomentRatio, 0.5 * loadRatio);
  const totalUtilization = loadRatio + momentAmplificationRatio;
  const passes = totalUtilization <= 1.0;

  const warnings: string[] = [
    'Проверка выполнена для зоны без поперечного армирования и без отверстий вблизи колонны.',
  ];
  if (!passes) {
    warnings.push('Условие продавливания без поперечной арматуры не выполняется: требуется установка каркасов/шпилек продавливания или увеличение толщины плиты/капители.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Рабочая высота плиты h₀',
      formula: 'h₀ = h − a',
      substitution: `h₀ = ${args.slabThicknessMm} − ${args.coverMm} = ${h0.toFixed(1)} мм`,
      result: `${h0.toFixed(1)} мм`,
    },
    {
      stepTitle: 'Критический контур продавливания',
      formula: 'a₁ = a + h₀;  b₁ = b + h₀;  u = 2·(a₁ + b₁)',
      substitution: `a₁ = ${a1.toFixed(1)} мм; b₁ = ${b1.toFixed(1)} мм; u = 2·(${a1.toFixed(1)} + ${b1.toFixed(1)}) = ${perimeterMm.toFixed(0)} мм`,
      result: `${perimeterMm.toFixed(0)} мм`,
      clauseRef: 'СП 63.13330 п. 8.1.46',
    },
    {
      stepTitle: 'Несущая способность бетона на продавливание',
      formula: 'F_b,ult = Rbt·u·h₀',
      substitution: `F_b,ult = ${rbt}·${perimeterMm.toFixed(0)}·${h0.toFixed(1)} / 1000 = ${concreteCapacityKN.toFixed(1)} кН`,
      result: `${concreteCapacityKN.toFixed(1)} кН`,
      clauseRef: 'СП 63.13330 п. 8.1.46',
    },
    {
      stepTitle: 'Моменты сопротивления контура продавливания',
      formula: 'W_bx = a₁²/3 + a₁·b₁;  W_by = b₁²/3 + a₁·b₁',
      substitution: `W_bx = ${wbxMm2.toExponential(2)} мм²; W_by = ${wbyMm2.toExponential(2)} мм²`,
      result: `F_b,ult,x = ${fbUltX.toFixed(1)} кН·м; F_b,ult,y = ${fbUltY.toFixed(1)} кН·м`,
      clauseRef: 'СП 63.13330 п. 8.1.48',
    },
    {
      stepTitle: 'Проверка условия продавливания с моментами',
      formula: 'F/F_b,ult + M_x/M_bx + M_y/M_by ≤ 1,0',
      substitution: `${loadRatio.toFixed(2)} + ${momentAmplificationRatio.toFixed(2)} = ${totalUtilization.toFixed(2)}`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 63.13330 п. 8.1.46',
    },
  ];

  return {
    effectiveDepthMm: h0,
    perimeterMm,
    concreteCapacityKN,
    loadRatio,
    momentAmplificationRatio,
    totalUtilization,
    passes,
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
