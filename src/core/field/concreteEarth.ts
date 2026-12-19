export type ConcreteElementShape = 'slab' | 'beam-column' | 'cylinder-pile' | 'custom-volume';

export interface ConcreteOrderResult {
  netVolumeM3: number;
  orderVolumeM3: number;
  massTons: number;
  fullMixers: number;
  lastMixerVolumeM3: number;
  totalTrips: number;
  warnings: string[];
}

export interface FormworkPressureResult {
  hydrostaticKPa: number;
  estimatedMaxKPa: number;
  effectiveHeadM: number;
  warnings: string[];
}

export interface ExcavationVolumeResult {
  topLengthM: number;
  topWidthM: number;
  denseVolumeM3: number;
  looseVolumeM3: number;
  dumpTruckTrips: number;
  backfillDenseM3: number;
  backfillCompactedInputM3: number;
  warnings: string[];
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
  }
}

function nonNegative(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label}: значение должно быть конечным и неотрицательным.`);
  }
}

/** Расчёт объёма бетона с учётом вычетов, потерь при укладке и количества миксеров. */
export function calculateConcreteOrder(args: {
  shape: ConcreteElementShape;
  lengthM: number;
  widthM: number;
  heightM: number;
  diameterM?: number;
  count?: number;
  voidVolumeM3?: number;
  wastePercent?: number;
  densityKgM3?: number;
  mixerCapacityM3?: number;
}): ConcreteOrderResult {
  const count = args.count ?? 1;
  const voidVolumeM3 = args.voidVolumeM3 ?? 0;
  const wastePercent = args.wastePercent ?? 2;
  const densityKgM3 = args.densityKgM3 ?? 2500;
  const mixerCapacityM3 = args.mixerCapacityM3 ?? 8;

  if (!Number.isInteger(count) || count < 1) throw new RangeError('Количество элементов должно быть целым положительным.');
  nonNegative(voidVolumeM3, 'Вычет проёмов/пустот');
  nonNegative(wastePercent, 'Запас/потери, %');
  positive(densityKgM3, 'Плотность бетона');
  positive(mixerCapacityM3, 'Объём миксера');

  let grossM3: number;
  if (args.shape === 'custom-volume') {
    positive(args.lengthM, 'Заданный объём');
    grossM3 = args.lengthM * count;
  } else if (args.shape === 'cylinder-pile') {
    const d = args.diameterM ?? args.widthM;
    positive(d, 'Диаметр');
    positive(args.heightM, 'Высота / глубина');
    grossM3 = Math.PI * (d / 2) ** 2 * args.heightM * count;
  } else {
    positive(args.lengthM, 'Длина');
    positive(args.widthM, 'Ширина');
    positive(args.heightM, 'Высота / толщина');
    grossM3 = args.lengthM * args.widthM * args.heightM * count;
  }

  const netVolumeM3 = grossM3 - voidVolumeM3;
  if (netVolumeM3 <= 0) {
    throw new RangeError('Вычет пустот превышает или равен расчётному объёму бетона.');
  }

  const orderVolumeM3 = netVolumeM3 * (1 + wastePercent / 100);
  const massTons = (orderVolumeM3 * densityKgM3) / 1000;
  const fullMixers = Math.floor(orderVolumeM3 / mixerCapacityM3);
  const remainder = orderVolumeM3 - fullMixers * mixerCapacityM3;
  const hasRemainder = remainder > 1e-6;
  const totalTrips = fullMixers + (hasRemainder ? 1 : 0);
  const lastMixerVolumeM3 = hasRemainder ? remainder : totalTrips > 0 ? mixerCapacityM3 : 0;

  const warnings: string[] = [];
  if (wastePercent < 1) warnings.push('Запас менее 1% может привести к нехватке смеси при потере в бетононасосе или просадке опалубки.');
  if (hasRemainder && remainder < 1) warnings.push(`Последний миксер загружен менее чем на 1 м³ (${remainder.toFixed(2)} м³) — уточните минимальную норму доставки у РБУ.`);

  return {
    netVolumeM3,
    orderVolumeM3,
    massTons,
    fullMixers,
    lastMixerVolumeM3,
    totalTrips,
    warnings,
  };
}

/** Оценочный расчёт максимального бокового давления свежеуложенного бетона на вертикальную опалубку. */
export function calculateFormworkPressure(args: {
  pourHeightM: number;
  pourRateMPerHour: number;
  concreteTempC: number;
  unitWeightKNM3?: number;
  selfCompacting?: boolean;
}): FormworkPressureResult {
  positive(args.pourHeightM, 'Высота заливки');
  positive(args.pourRateMPerHour, 'Скорость бетонирования');
  if (!Number.isFinite(args.concreteTempC) || args.concreteTempC < -5 || args.concreteTempC > 45) {
    throw new RangeError('Температура смеси должна находиться в диапазоне от −5 до +45 °C.');
  }
  const gamma = args.unitWeightKNM3 ?? 25;
  positive(gamma, 'Удельный вес смеси');

  const hydrostaticKPa = gamma * args.pourHeightM;
  const warnings: string[] = [];

  if (args.selfCompacting) {
    warnings.push('Для самоуплотняющегося бетона (СУБ) принято полное гидростатическое давление по всей высоте заливки.');
    return {
      hydrostaticKPa,
      estimatedMaxKPa: hydrostaticKPa,
      effectiveHeadM: args.pourHeightM,
      warnings,
    };
  }

  // Ориентировочная технологическая оценка с учётом схватывания по температуре и скорости подъёма (кПа = кН/м²)
  const tempFactor = args.concreteTempC <= 5 ? 1.35 : args.concreteTempC <= 15 ? 1.15 : 1.0;
  const techPressureKPa = gamma * (0.27 * args.pourRateMPerHour + 0.78) * tempFactor;
  const estimatedMaxKPa = Math.min(hydrostaticKPa, Math.max(techPressureKPa, Math.min(hydrostaticKPa, gamma * 1.0)));
  const effectiveHeadM = estimatedMaxKPa / gamma;

  warnings.push('Оценка технологического давления зависит от замедлителей схватывания, подвижности (П3–П5) и глубины вибрирования; сверьтесь с паспортом опалубки и ППР.');
  if (args.concreteTempC < 10) {
    warnings.push('При температуре ниже +10 °C схватывание замедляется — давление на нижние пояса опалубки возрастает.');
  }

  return {
    hydrostaticKPa,
    estimatedMaxKPa,
    effectiveHeadM,
    warnings,
  };
}

/** Объём котлована или траншеи с откосами по формуле призматоида + вывоз и обратная засыпка. */
export function calculateExcavationVolume(args: {
  bottomLengthM: number;
  bottomWidthM: number;
  depthM: number;
  slopeRatioM: number;
  looseningFactor?: number;
  truckCapacityM3?: number;
  substructureVolumeM3?: number;
  compactionFactor?: number;
}): ExcavationVolumeResult {
  positive(args.bottomLengthM, 'Длина по дну');
  positive(args.bottomWidthM, 'Ширина по дну');
  positive(args.depthM, 'Глубина');
  nonNegative(args.slopeRatioM, 'Заложение откоса m');
  const looseningFactor = args.looseningFactor ?? 1.2;
  const truckCapacityM3 = args.truckCapacityM3 ?? 15;
  const substructureVolumeM3 = args.substructureVolumeM3 ?? 0;
  const compactionFactor = args.compactionFactor ?? 1.1;

  if (!Number.isFinite(looseningFactor) || looseningFactor < 1) {
    throw new RangeError('Коэффициент остаточного разрыхления должен быть ≥ 1.');
  }
  positive(truckCapacityM3, 'Объём кузова самосвала');
  nonNegative(substructureVolumeM3, 'Объём подземной конструкции');
  if (!Number.isFinite(compactionFactor) || compactionFactor < 1) {
    throw new RangeError('Коэффициент уплотнения обратной засыпки должен быть ≥ 1.');
  }

  const topLengthM = args.bottomLengthM + 2 * args.slopeRatioM * args.depthM;
  const topWidthM = args.bottomWidthM + 2 * args.slopeRatioM * args.depthM;
  const denseVolumeM3 =
    args.bottomLengthM * args.bottomWidthM * args.depthM +
    args.slopeRatioM * args.depthM ** 2 * (args.bottomLengthM + args.bottomWidthM) +
    (4 / 3) * args.slopeRatioM ** 2 * args.depthM ** 3;

  const looseVolumeM3 = denseVolumeM3 * looseningFactor;
  const dumpTruckTrips = Math.ceil(looseVolumeM3 / truckCapacityM3);
  const backfillDenseM3 = Math.max(0, denseVolumeM3 - substructureVolumeM3);
  const backfillCompactedInputM3 = backfillDenseM3 * compactionFactor;

  const warnings: string[] = [];
  if (args.slopeRatioM === 0 && args.depthM > 1.5) {
    warnings.push('Вертикальные стенки без откоса (m=0) при глубине >1.5 м требуют расчёта крепления стен котлована по СП 45.13330.');
  }
  if (substructureVolumeM3 > denseVolumeM3) {
    warnings.push('Объём подземной конструкции превышает объём выемки — обратная засыпка обнулена.');
  }

  return {
    topLengthM,
    topWidthM,
    denseVolumeM3,
    looseVolumeM3,
    dumpTruckTrips,
    backfillDenseM3,
    backfillCompactedInputM3,
    warnings,
  };
}

export interface FormworkSpeedAndTiesResult extends FormworkPressureResult {
  maxAllowedPourRateMPerHour: number;
  tieLoadKN: number;
  tieUtilizationPct: number;
  passesShield: boolean;
  passesTies: boolean;
}

/** Расчёт макс. допустимой скорости бетонирования под щит опалубки и усилия на стяжной винт. */
export function evaluateFormworkPourSpeedAndTies(args: {
  pourHeightM: number;
  pourRateMPerHour: number;
  concreteTempC: number;
  unitWeightKNM3?: number;
  selfCompacting?: boolean;
  shieldMaxPressureKPa: number;
  tieSpacingHorizontalM: number;
  tieSpacingVerticalM: number;
  tieCapacityKN?: number;
}): FormworkSpeedAndTiesResult {
  positive(args.shieldMaxPressureKPa, 'Допустимое давление на щит опалубки, кПа');
  positive(args.tieSpacingHorizontalM, 'Шаг стяжных винтов по горизонтали, м');
  positive(args.tieSpacingVerticalM, 'Шаг стяжных винтов по вертикали, м');

  const base = calculateFormworkPressure(args);
  const gamma = args.unitWeightKNM3 ?? 25;
  const tempFactor = args.concreteTempC <= 5 ? 1.35 : args.concreteTempC <= 15 ? 1.15 : 1.0;

  const rawVMax = ((args.shieldMaxPressureKPa / (gamma * tempFactor)) - 0.78) / 0.27;
  const maxAllowedPourRateMPerHour = args.selfCompacting
    ? (gamma * args.pourHeightM <= args.shieldMaxPressureKPa ? 10 : 0)
    : Math.max(0.2, rawVMax);

  const tributaryM2 = args.tieSpacingHorizontalM * args.tieSpacingVerticalM;
  const tieLoadKN = base.estimatedMaxKPa * tributaryM2;
  const tieCap = args.tieCapacityKN ?? 90;
  const tieUtilizationPct = (tieLoadKN / tieCap) * 100;
  const passesShield = base.estimatedMaxKPa <= args.shieldMaxPressureKPa;
  const passesTies = tieUtilizationPct <= 100;

  const warnings = [...base.warnings];
  if (!passesShield) {
    warnings.push(`ОПАСНОСТЬ ДЛЯ ЩИТОВ: давление ${base.estimatedMaxKPa.toFixed(1)} кПа > ${args.shieldMaxPressureKPa} кПа. Снизьте скорость бетонирования до ≤ ${maxAllowedPourRateMPerHour.toFixed(2)} м/ч!`);
  }
  if (!passesTies) {
    warnings.push(`ОПАСНОСТЬ РАЗРЫВА СТЯЖНЫХ ВИНТОВ: усилие ${tieLoadKN.toFixed(1)} кН > ${tieCap} кН (${tieUtilizationPct.toFixed(0)}%). Уменьшите шаг винтов.`);
  }

  return {
    ...base,
    maxAllowedPourRateMPerHour,
    tieLoadKN,
    tieUtilizationPct,
    passesShield,
    passesTies,
    warnings,
  };
}
