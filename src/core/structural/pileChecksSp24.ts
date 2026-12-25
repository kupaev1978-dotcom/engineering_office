import type { CalculationStep } from '../calculations/model';

/**
 * Проверки свайного фундамента по СП 24.13330.2021 (актуализированная редакция):
 * - несущая способность сваи по грунту (п. 7.2) и максимальная нагрузка на крайнюю сваю (п. 7.1);
 * - осадка одиночной сваи и группы свай (п. 7.4, упругое решение + условный фундамент);
 * - горизонтальное перемещение головы сваи (п. 7.5);
 * - отрицательное трение (просадка грунта вокруг сваи, п. 7.2).
 * Расчёт оценочный: коэффициенты и модули деформации грунта принимаются по изысканиям и уточняются по СП 24.
 */

export interface PileFullSp24Args {
  /** Сечение квадратной сваи b, мм. */
  pileSideMm: number;
  /** Длина сваи l, м. */
  pileLengthM: number;
  /** Расчётное сопротивление грунта под остриём R, кПа. */
  tipResistanceR_KPa: number;
  /** Среднее сопротивление по боковой поверхности f, кПа. */
  avgShaftFrictionF_KPa: number;
  /** Коэффициент надёжности по грунту γ_k (по умолчанию 1,4). */
  gammaK?: number;
  /** Число свай в кусте / фундаменте. */
  pileCount: number;
  /** Число свай в ряду по X и по Y (для условного фундамента и площади). */
  pilesAlongX?: number;
  pilesAlongY?: number;
  /** Шаг свай по X и по Y, м. */
  pileSpacingXM?: number;
  pileSpacingYM?: number;
  /** Суммарная вертикальная нагрузка на куст N, кН. */
  verticalLoadKN: number;
  /** Момент в уровне подошвы ростверка M, кН·м. */
  momentXKNM: number;
  /** Максимальный отступ сваи x_max, м. */
  maxRowOffsetM: number;
  /** Сумма квадратов отступов Σx_i², м². */
  sumX2M2: number;
  /** Модуль деформации грунта в уровне сваи E, МПа. */
  soilModulusMPa: number;
  /** Коэффициент Пуассона грунта ν (по умолчанию 0,3). */
  poissonRatio?: number;
  /** Модуль упругости бетона сваи E, МПа (по умолчанию 30000). */
  concreteModulusMPa?: number;
  /** Предельная осадка s_u, мм (по умолчанию 100). */
  allowableSettlementMm?: number;
  /** Горизонтальная нагрузка на голову сваи H, кН. */
  horizontalForceKN: number;
  /** Коэффициент пропорциональности грунта k, кН/м⁴ (по умолчанию 8000). */
  proportionalCoefficientKNM4?: number;
  /** Предельное горизонтальное перемещение головы сваи, мм (по умолчанию 10). */
  horizontalAllowanceMm?: number;
  /** Длина участка отрицательного трения l_neg, м (0 — не учитывать). */
  negativeFrictionLengthM?: number;
  /** Удельное отрицательное трение по боковой поверхности f_neg, кПа. */
  negativeFrictionKPa?: number;
}

export interface PileFullSp24Result {
  // Несущая способность
  tipAreaM2: number;
  perimeterM: number;
  fdKN: number;
  allowPileKN: number;
  maxPileLoadKN: number;
  capacityUtilization: number;
  capacityPasses: boolean;
  // Осадка
  singleSettlementMm: number;
  elasticCompressionMm: number;
  groupSettlementMm: number;
  conditionalWidthM: number;
  conditionalLengthM: number;
  allowableSettlementMm: number;
  settlementPasses: boolean;
  // Горизонтальная нагрузка
  horizontalAlphaPerM: number;
  horizontalDisplacementMm: number;
  horizontalAllowanceMm: number;
  horizontalPasses: boolean;
  // Отрицательное трение
  negativeFrictionKN: number;
  designPileLoadWithDowndragKN: number;
  downdragUtilization: number;
  downdragPasses: boolean;
  /** Итог по всем проверкам. */
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

export function checkPileFullSp24(args: PileFullSp24Args): PileFullSp24Result {
  positive(args.pileSideMm, 'Сечение сваи b, мм');
  positive(args.pileLengthM, 'Длина сваи l, м');
  positive(args.tipResistanceR_KPa, 'Сопротивление под остриём R, кПа');
  nonNeg(args.avgShaftFrictionF_KPa, 'Сопротивление по боковой поверхности f, кПа');
  positive(args.pileCount, 'Число свай');
  positive(args.verticalLoadKN, 'Вертикальная нагрузка N, кН');
  nonNeg(Math.abs(args.momentXKNM), 'Момент M, кН·м');
  positive(args.soilModulusMPa, 'Модуль деформации грунта E, МПа');
  nonNeg(args.horizontalForceKN, 'Горизонтальная нагрузка H, кН');
  const poisson = args.poissonRatio ?? 0.3;
  if (!Number.isFinite(poisson) || poisson < 0 || poisson >= 0.5) {
    throw new RangeError('Коэффициент Пуассона грунта должен быть в диапазоне [0; 0,5).');
  }
  const eConcrete = args.concreteModulusMPa ?? 30000;
  positive(eConcrete, 'Модуль упругости бетона сваи, МПа');
  const gammaK = args.gammaK ?? 1.4;
  positive(gammaK, 'Коэффициент надёжности γ_k');
  const allowableSettlementMm = args.allowableSettlementMm ?? 100;
  positive(allowableSettlementMm, 'Предельная осадка s_u, мм');
  const horizontalAllowanceMm = args.horizontalAllowanceMm ?? 10;
  positive(horizontalAllowanceMm, 'Предельное горизонтальное перемещение, мм');
  const kProportional = args.proportionalCoefficientKNM4 ?? 8000;
  positive(kProportional, 'Коэффициент пропорциональности k, кН/м⁴');
  const negLength = args.negativeFrictionLengthM ?? 0;
  nonNeg(negLength, 'Длина участка отрицательного трения l_neg, м');
  const negFriction = args.negativeFrictionKPa ?? 0;
  nonNeg(negFriction, 'Отрицательное трение f_neg, кПа');

  const sideM = args.pileSideMm / 1000;
  const tipAreaM2 = sideM * sideM;
  const perimeterM = 4 * sideM;
  const pileAreaMm2 = args.pileSideMm * args.pileSideMm;
  const pileIxM4 = sideM ** 4 / 12;
  const dEqM = Math.sqrt((4 * tipAreaM2) / Math.PI);

  // 1. Несущая способность по грунту (СП 24.13330 п. 7.2) и крайняя свая (п. 7.1)
  const fdKN = tipAreaM2 * args.tipResistanceR_KPa + perimeterM * args.pileLengthM * args.avgShaftFrictionF_KPa;
  const allowPileKN = fdKN / gammaK;
  const momentShare = args.sumX2M2 > 0 ? (Math.abs(args.momentXKNM) * args.maxRowOffsetM) / args.sumX2M2 : 0;
  const maxPileLoadKN = args.verticalLoadKN / args.pileCount + momentShare;
  const capacityUtilization = maxPileLoadKN / allowPileKN;
  const capacityPasses = capacityUtilization <= 1 + 1e-9;

  // 2. Осадка одиночной сваи (упругое решение для заглублённого штампа, СП 24 п. 7.4) + сжатие ствола
  const kLength = 1 / (1 + 0.4 * (args.pileLengthM / dEqM));
  const singleElasticM = (maxPileLoadKN / (args.soilModulusMPa * 1000 * dEqM)) * (1 - poisson * poisson) * kLength;
  const elasticCompressionMm = (maxPileLoadKN * 1000 * (args.pileLengthM * 1000)) / (pileAreaMm2 * eConcrete);
  const singleSettlementMm = singleElasticM * 1000 + elasticCompressionMm;

  // Группа свай: условный фундамент по периметру куста (СП 24 п. 7.4.10), осадка как жёсткого штампа
  const count = Math.max(1, Math.round(args.pileCount));
  const nx = Math.max(1, Math.round(args.pilesAlongX ?? Math.ceil(Math.sqrt(count))));
  const ny = Math.max(1, Math.round(args.pilesAlongY ?? Math.ceil(count / nx)));
  const spacingX = args.pileSpacingXM && args.pileSpacingXM > 0 ? args.pileSpacingXM : 3 * sideM;
  const spacingY = args.pileSpacingYM && args.pileSpacingYM > 0 ? args.pileSpacingYM : 3 * sideM;
  const conditionalWidthM = sideM + (nx - 1) * spacingX;
  const conditionalLengthM = sideM + (ny - 1) * spacingY;
  const totalGroupLoadKN = maxPileLoadKN * Math.max(nx * ny, count);
  const groupPressureKPa = totalGroupLoadKN / (conditionalWidthM * conditionalLengthM);
  const groupSettlementMm = ((groupPressureKPa * conditionalWidthM * (1 - poisson * poisson) * 0.88) / (args.soilModulusMPa * 1000)) * 1000 + elasticCompressionMm;
  const settlementPasses = groupSettlementMm <= allowableSettlementMm + 1e-9;

  // 3. Горизонтальная нагрузка на сваю (СП 24 п. 7.5, схема с защемлением в упругой среде)
  const eConcreteKPa = eConcrete * 1000;
  const eiKNM2 = eConcreteKPa * pileIxM4;
  const alpha = Math.pow((kProportional * sideM) / eiKNM2, 0.2);
  const horizontalDisplacementM = args.horizontalForceKN > 0 ? args.horizontalForceKN / (alpha ** 3 * eiKNM2) : 0;
  const horizontalDisplacementMm = horizontalDisplacementM * 1000;
  const horizontalPasses = horizontalDisplacementMm <= horizontalAllowanceMm + 1e-9;

  // 4. Отрицательное трение (СП 24 п. 7.2, доп. нагрузка на сваю)
  const negativeFrictionKN = perimeterM * negLength * negFriction;
  const designPileLoadWithDowndragKN = maxPileLoadKN + negativeFrictionKN;
  const downdragUtilization = designPileLoadWithDowndragKN / allowPileKN;
  const downdragPasses = downdragUtilization <= 1 + 1e-9;

  const passes = capacityPasses && settlementPasses && horizontalPasses && downdragPasses;
  const utilization = Math.max(
    capacityUtilization,
    settlementPasses ? groupSettlementMm / allowableSettlementMm : 999,
    horizontalPasses ? horizontalDisplacementMm / horizontalAllowanceMm : 999,
    downdragUtilization,
  );

  const warnings: string[] = [
    'Расчёт оценочный по СП 24.13330.2021: несущая способность — по п. 7.2 (R и f по изысканиям/таблице 7.2), осадка одиночной сваи — упругое решение для заглублённого штампа с поправкой на длину и сжатие ствола, осадка группы — по условному фундаменту (п. 7.4.10), горизонтальное перемещение — по п. 7.5 с коэффициентом пропорциональности k, отрицательное трение — по п. 7.2. Уточните коэффициенты, модули деформации и несущую способность по результатам испытаний свай и геологии.',
  ];
  if (!capacityPasses) {
    warnings.push(`Несущая способность сваи не обеспечена: N_max = ${maxPileLoadKN.toFixed(1)} кН > N_доп = ${allowPileKN.toFixed(1)} кН — увеличьте длину/сечение свай или их число.`);
  }
  if (!settlementPasses) {
    warnings.push(`Осадка группы свай s = ${groupSettlementMm.toFixed(1)} мм превышает предел s_u = ${allowableSettlementMm.toFixed(1)} мм — увеличьте число/длину свай или уменьшите нагрузку.`);
  }
  if (!horizontalPasses) {
    warnings.push(`Горизонтальное перемещение головы сваи u = ${horizontalDisplacementMm.toFixed(2)} мм превышает предел ${horizontalAllowanceMm.toFixed(1)} мм — увеличьте сечение сваи или замените грунт/увеличьте количество свай.`);
  }
  if (alpha * args.pileLengthM < 2.5) {
    warnings.push(`α·l = ${(alpha * args.pileLengthM).toFixed(2)} < 2,5 — свая относится к «коротким» (жёстким); формула п. 7.5 для бесконечной сваи даёт оценочное значение, уточните по СП 24 прил.`);
  }
  if (negativeFrictionKN > 0 && !downdragPasses) {
    warnings.push(`С учётом отрицательного трения F_neg = ${negativeFrictionKN.toFixed(1)} кН нагрузка на сваю ${designPileLoadWithDowndragKN.toFixed(1)} кН превышает N_доп = ${allowPileKN.toFixed(1)} кН — предусмотрите осадку грунта, обработку боковой поверхности или увеличьте сваю.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Несущая способность сваи по грунту и крайняя свая',
      formula: 'F_d = R·A + u·f·l;  N_доп = F_d/γ_k;  N_max = N/n + M·x_max/Σx_i²',
      substitution: `A = ${tipAreaM2.toFixed(3)} м², u = ${perimeterM.toFixed(2)} м → F_d = ${tipAreaM2.toFixed(3)}·${args.tipResistanceR_KPa} + ${perimeterM.toFixed(2)}·${args.avgShaftFrictionF_KPa}·${args.pileLengthM} = ${fdKN.toFixed(1)} кН; N_доп = ${fdKN.toFixed(1)}/${gammaK} = ${allowPileKN.toFixed(1)} кН; N_max = ${args.verticalLoadKN}/${count} + ${momentShare.toFixed(1)} = ${maxPileLoadKN.toFixed(1)} кН`,
      result: `${maxPileLoadKN.toFixed(1)} ${capacityPasses ? '≤' : '>'} ${allowPileKN.toFixed(1)} кН (${(capacityUtilization * 100).toFixed(0)} %)`,
      clauseRef: 'СП 24.13330 п. 7.1—7.2',
    },
    {
      stepTitle: 'Осадка одиночной сваи и сжатие ствола',
      formula: 's = (N·(1−ν²)/(E·d_экв))·k_l + N·l/(A·E_b);  d_экв = √(4A/π);  k_l = 1/(1+0,4·l/d_экв)',
      substitution: `d_экв = ${dEqM.toFixed(3)} м; k_l = ${kLength.toFixed(3)}; s_упр = ${(singleElasticM * 1000).toFixed(2)} мм; сжатие ствола = ${elasticCompressionMm.toFixed(2)} мм → s = ${singleSettlementMm.toFixed(2)} мм`,
      result: `s = ${singleSettlementMm.toFixed(2)} мм`,
      clauseRef: 'СП 24.13330 п. 7.4',
    },
    {
      stepTitle: 'Осадка группы свай по условному фундаменту',
      formula: 'B_c = b + (n_x − 1)·s_x;  L_c = b + (n_y − 1)·s_y;  p = N_гр/(B_c·L_c);  s_гр = p·B_c·(1−ν²)·0,88/E + Δl',
      substitution: `B_c = ${sideM} + (${nx}−1)·${spacingX} = ${conditionalWidthM.toFixed(2)} м; L_c = ${conditionalLengthM.toFixed(2)} м; p = ${totalGroupLoadKN.toFixed(1)}/${(conditionalWidthM * conditionalLengthM).toFixed(2)} = ${groupPressureKPa.toFixed(1)} кПа → s_гр = ${groupSettlementMm.toFixed(1)} мм (предел ${allowableSettlementMm.toFixed(0)} мм)`,
      result: `${groupSettlementMm.toFixed(1)} ${settlementPasses ? '≤' : '>'} ${allowableSettlementMm.toFixed(0)} мм`,
      clauseRef: 'СП 24.13330 п. 7.4.10',
    },
    {
      stepTitle: 'Горизонтальное перемещение головы сваи',
      formula: 'α = (k·b/(E_b·I))^0,2;  I = b⁴/12;  u = H/(α³·E_b·I)',
      substitution: `I = ${pileIxM4.toExponential(3)} м⁴; α = (${kProportional}·${sideM}/${(eiKNM2).toFixed(0)})^0,2 = ${alpha.toFixed(3)} 1/м; u = ${args.horizontalForceKN}/(${alpha.toFixed(3)}³·${eiKNM2.toFixed(0)}) = ${horizontalDisplacementMm.toFixed(2)} мм ${horizontalPasses ? '≤' : '>'} ${horizontalAllowanceMm.toFixed(1)} мм`,
      result: `u = ${horizontalDisplacementMm.toFixed(2)} мм (α·l = ${(alpha * args.pileLengthM).toFixed(2)})`,
      clauseRef: 'СП 24.13330 п. 7.5',
    },
    {
      stepTitle: 'Отрицательное трение грунта по боковой поверхности',
      formula: 'F_neg = u·l_neg·f_neg;  N_расч = N_max + F_neg ≤ N_доп',
      substitution: `F_neg = ${perimeterM.toFixed(2)}·${negLength}·${negFriction} = ${negativeFrictionKN.toFixed(1)} кН; N_расч = ${maxPileLoadKN.toFixed(1)} + ${negativeFrictionKN.toFixed(1)} = ${designPileLoadWithDowndragKN.toFixed(1)} кН ${downdragPasses ? '≤' : '>'} ${allowPileKN.toFixed(1)} кН`,
      result: `${designPileLoadWithDowndragKN.toFixed(1)} кН (${(downdragUtilization * 100).toFixed(0)} %)`,
      clauseRef: 'СП 24.13330 п. 7.2',
    },
    {
      stepTitle: 'Итог по свайному фундаменту',
      formula: 'max(K_нес; s_гр/s_u; u/u_доп; K_тр) ≤ 1',
      substitution: `K_нес = ${(capacityUtilization * 100).toFixed(0)} %; s_гр/s_u = ${((groupSettlementMm / allowableSettlementMm) * 100).toFixed(0)} %; u/u_доп = ${((horizontalDisplacementMm / horizontalAllowanceMm) * 100).toFixed(0)} %; K_тр = ${(downdragUtilization * 100).toFixed(0)} %`,
      result: passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ',
      clauseRef: 'СП 24.13330 / СП 22.13330',
    },
  ];

  return {
    tipAreaM2,
    perimeterM,
    fdKN,
    allowPileKN,
    maxPileLoadKN,
    capacityUtilization,
    capacityPasses,
    singleSettlementMm,
    elasticCompressionMm,
    groupSettlementMm,
    conditionalWidthM,
    conditionalLengthM,
    allowableSettlementMm,
    settlementPasses,
    horizontalAlphaPerM: alpha,
    horizontalDisplacementMm,
    horizontalAllowanceMm,
    horizontalPasses,
    negativeFrictionKN,
    designPileLoadWithDowndragKN,
    downdragUtilization,
    downdragPasses,
    utilization,
    passes,
    warnings,
    steps,
  };
}
