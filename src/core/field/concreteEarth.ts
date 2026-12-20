import type { CalculationStep } from '../calculations/model';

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

const FORMWORK_SELF_WEIGHT_KPA = 0.5;
const FORMWORK_SHORE_E_MPA = 205000;
const FORMWORK_SHORE_MAX_SLENDERNESS = 180;
const FORMWORK_SHORE_STABILITY_SAFETY = 1.5;
const FORMWORK_DEFLECTION_LIMIT_RATIO = 400;

export interface FormworkSpeedAndTiesResult extends FormworkPressureResult {
  maxAllowedPourRateMPerHour: number;
  tieLoadKN: number;
  tieUtilizationPct: number;
  passesShield: boolean;
  passesTies: boolean;
  deckLoadKPa: number;
  shoreLoadKN: number;
  shoreCapacityKN: number;
  shoreUtilizationPct: number;
  passesShoreCapacity: boolean;
  maxShoreSpacingM: number;
  shoreSpacingPasses: boolean;
  shoreAreaMm2: number;
  shoreInertiaMm4: number;
  shoreSlenderness: number;
  shoreCriticalLoadKN: number;
  shoreStabilitySafety: number;
  passesShoreStability: boolean;
  ledgerLineLoadKNPerM: number;
  ledgerSectionModulusCm3: number;
  ledgerMomentKNM: number;
  ledgerBendingStressMPa: number;
  ledgerDeflectionMm: number;
  ledgerDeflectionLimitMm: number;
  maxLedgerSpanM: number;
  ledgerPasses: boolean;
  formworkTurnover: number;
  formworkSetsNeeded: number;
  steps: CalculationStep[];
}

/**
 * Расчёт макс. допустимой скорости бетонирования под щит, стяжных винтов, стоек и прогонов опалубки,
 * а также числа комплектов и оборачиваемости по графику бетонирования (СП 20 / СП 16 / ГОСТ Р 52085).
 */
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
  /** Толщина бетонируемого перекрытия (плиты) h_пл, м (по умолчанию 0,25 м). */
  slabThicknessM?: number;
  /** Нагрузка на настил от рабочих, оборудования и транспорта q_раб, кПа (по умолчанию 2,5 кПа). */
  deckLiveLoadKPa?: number;
  /** Шаг стоек вдоль прогона, м (по умолчанию 1,2 м). */
  shoreSpacingXM?: number;
  /** Шаг рядов стоек, м (по умолчанию 1,2 м). */
  shoreSpacingYM?: number;
  /** Несущая способность стойки по паспорту, кН (по умолчанию 25 кН). */
  shoreCapacityKN?: number;
  /** Высота стойки, м (по умолчанию 3,0 м). */
  shoreHeightM?: number;
  /** Наружный диаметр трубы стойки, мм (по умолчанию 60 мм). */
  shoreOuterDiaMm?: number;
  /** Толщина стенки трубы стойки, мм (по умолчанию 3,0 мм). */
  shoreWallMm?: number;
  /** Ширина прогона (брус), мм (по умолчанию 100 мм). */
  ledgerWidthMm?: number;
  /** Высота прогона (брус), мм (по умолчанию 150 мм). */
  ledgerHeightMm?: number;
  /** Расчётное сопротивление древесины изгибу R_и, МПа (по умолчанию 13 МПа — 2 сорт). */
  ledgerStrengthMPa?: number;
  /** Модуль упругости древесины прогона E, МПа (по умолчанию 10 000 МПа). */
  ledgerEMPa?: number;
  /** Продолжительность бетонирования по графику, сут (по умолчанию 30 сут). */
  pouringDurationDays?: number;
  /** Цикл оборота комплекта опалубки (монтаж + бетонирование + выдержка + демонтаж), сут (по умолчанию 7 сут). */
  turnoverCycleDays?: number;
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

  // Стойки и прогоны опалубки перекрытия, оборачиваемость комплектов
  const slabThicknessM = args.slabThicknessM ?? 0.25;
  positive(slabThicknessM, 'Толщина перекрытия h_пл, м');
  const deckLiveLoadKPa = args.deckLiveLoadKPa ?? 2.5;
  nonNegative(deckLiveLoadKPa, 'Нагрузка на настил от рабочих и оборудования, кПа');
  const shoreSpacingXM = args.shoreSpacingXM ?? 1.2;
  positive(shoreSpacingXM, 'Шаг стоек вдоль прогона, м');
  const shoreSpacingYM = args.shoreSpacingYM ?? 1.2;
  positive(shoreSpacingYM, 'Шаг рядов стоек, м');
  const shoreCapacityKN = args.shoreCapacityKN ?? 25;
  positive(shoreCapacityKN, 'Несущая способность стойки, кН');
  const shoreHeightM = args.shoreHeightM ?? 3.0;
  positive(shoreHeightM, 'Высота стойки, м');
  const shoreOuterDiaMm = args.shoreOuterDiaMm ?? 60;
  positive(shoreOuterDiaMm, 'Наружный диаметр стойки, мм');
  const shoreWallMm = args.shoreWallMm ?? 3.0;
  positive(shoreWallMm, 'Толщина стенки стойки, мм');
  if (shoreWallMm * 2 >= shoreOuterDiaMm) {
    throw new RangeError('Толщина стенки стойки должна быть меньше половины наружного диаметра.');
  }
  const ledgerWidthMm = args.ledgerWidthMm ?? 100;
  positive(ledgerWidthMm, 'Ширина прогона b, мм');
  const ledgerHeightMm = args.ledgerHeightMm ?? 150;
  positive(ledgerHeightMm, 'Высота прогона h, мм');
  const ledgerStrengthMPa = args.ledgerStrengthMPa ?? 13;
  positive(ledgerStrengthMPa, 'Расчётное сопротивление изгибу R_и, МПа');
  const ledgerEMPa = args.ledgerEMPa ?? 10000;
  positive(ledgerEMPa, 'Модуль упругости прогона E, МПа');
  const pouringDurationDays = args.pouringDurationDays ?? 30;
  positive(pouringDurationDays, 'Продолжительность бетонирования по графику, сут');
  const turnoverCycleDays = args.turnoverCycleDays ?? 7;
  positive(turnoverCycleDays, 'Цикл оборота комплекта опалубки, сут');

  const deckLoadKPa = slabThicknessM * gamma + deckLiveLoadKPa + FORMWORK_SELF_WEIGHT_KPA;
  const shoreLoadKN = deckLoadKPa * shoreSpacingXM * shoreSpacingYM;
  const shoreUtilizationPct = (shoreLoadKN / shoreCapacityKN) * 100;
  const passesShoreCapacity = shoreUtilizationPct <= 100 + 1e-9;
  const maxShoreSpacingM = Math.sqrt(shoreCapacityKN / deckLoadKPa);
  const shoreSpacingPasses = shoreSpacingXM * shoreSpacingYM <= shoreCapacityKN / deckLoadKPa + 1e-9;

  const shoreInnerDiaMm = shoreOuterDiaMm - 2 * shoreWallMm;
  const shoreAreaMm2 = (Math.PI / 4) * (shoreOuterDiaMm ** 2 - shoreInnerDiaMm ** 2);
  const shoreInertiaMm4 = (Math.PI / 64) * (shoreOuterDiaMm ** 4 - shoreInnerDiaMm ** 4);
  const shoreRadiusGyrationMm = Math.sqrt(shoreInertiaMm4 / shoreAreaMm2);
  const shoreSlenderness = (shoreHeightM * 1000) / shoreRadiusGyrationMm;
  const shoreCriticalLoadKN = (Math.PI * Math.PI * FORMWORK_SHORE_E_MPA * shoreInertiaMm4)
    / Math.pow(shoreHeightM * 1000, 2) / 1000;
  const shoreStabilitySafety = shoreCriticalLoadKN / Math.max(shoreLoadKN, 1e-9);
  const passesShoreStability = shoreStabilitySafety >= FORMWORK_SHORE_STABILITY_SAFETY - 1e-9
    && shoreSlenderness <= FORMWORK_SHORE_MAX_SLENDERNESS + 1e-9;

  const ledgerLineLoadKNPerM = deckLoadKPa * shoreSpacingYM;
  const ledgerMomentKNM = (ledgerLineLoadKNPerM * shoreSpacingXM * shoreSpacingXM) / 8;
  const ledgerSectionModulusCm3 = (ledgerWidthMm * ledgerHeightMm * ledgerHeightMm) / 6000;
  const ledgerBendingStressMPa = (ledgerMomentKNM * 1e6) / (ledgerSectionModulusCm3 * 1000);
  const ledgerInertiaMm4 = (ledgerWidthMm * Math.pow(ledgerHeightMm, 3)) / 12;
  const ledgerSpanMm = shoreSpacingXM * 1000;
  const ledgerDeflectionMm = (5 * ledgerLineLoadKNPerM * Math.pow(ledgerSpanMm, 4))
    / (384 * ledgerEMPa * ledgerInertiaMm4);
  const ledgerDeflectionLimitMm = ledgerSpanMm / FORMWORK_DEFLECTION_LIMIT_RATIO;
  const ledgerMomentAllowedKNM = (ledgerSectionModulusCm3 * 1000 * ledgerStrengthMPa) / 1e6;
  const maxLedgerSpanStrengthM = Math.sqrt((8 * ledgerMomentAllowedKNM) / ledgerLineLoadKNPerM);
  const maxLedgerSpanDeflectionM = Math.cbrt(
    (384 * ledgerEMPa * ledgerInertiaMm4) / (2000 * ledgerLineLoadKNPerM),
  ) / 1000;
  const maxLedgerSpanM = Math.min(maxLedgerSpanStrengthM, maxLedgerSpanDeflectionM);
  const ledgerPasses = ledgerBendingStressMPa <= ledgerStrengthMPa + 1e-9
    && ledgerDeflectionMm <= ledgerDeflectionLimitMm + 1e-9;

  const formworkTurnover = pouringDurationDays / turnoverCycleDays;
  const formworkSetsNeeded = Math.max(1, Math.ceil(formworkTurnover - 1e-9));

  const warnings = [...base.warnings];
  if (!passesShield) {
    warnings.push(`ОПАСНОСТЬ ДЛЯ ЩИТОВ: давление ${base.estimatedMaxKPa.toFixed(1)} кПа > ${args.shieldMaxPressureKPa} кПа. Снизьте скорость бетонирования до ≤ ${maxAllowedPourRateMPerHour.toFixed(2)} м/ч!`);
  }
  if (!passesTies) {
    warnings.push(`ОПАСНОСТЬ РАЗРЫВА СТЯЖНЫХ ВИНТОВ: усилие ${tieLoadKN.toFixed(1)} кН > ${tieCap} кН (${tieUtilizationPct.toFixed(0)}%). Уменьшите шаг винтов.`);
  }
  warnings.push('Расчёт стоек и прогонов оценочный: нагрузка на настил — вес бетона, рабочих и оборудования; устойчивость стоек — по Эйлеру с запасом 1,5 и гибкостью λ ≤ 180; прогиб прогона — L/400 при E = 10 000 МПа (древесина); число комплектов — по сроку и циклу бетонирования из ППР; уточните по СП 20.13330, ГОСТ Р 52085 и ППР.');
  if (!passesShoreCapacity) {
    warnings.push(`ПЕРЕГРУЗ СТОЙКИ: нагрузка ${shoreLoadKN.toFixed(1)} кН > ${shoreCapacityKN} кН (${shoreUtilizationPct.toFixed(0)} %) при шаге стоек ${shoreSpacingXM}×${shoreSpacingYM} м — уменьшите шаг (макс. ${maxShoreSpacingM.toFixed(2)} м) или примените более мощные стойки.`);
  }
  if (!passesShoreStability) {
    warnings.push(`УСТОЙЧИВОСТЬ СТОЕК: запас по Эйлеру n = ${shoreStabilitySafety.toFixed(2)} ${shoreStabilitySafety >= FORMWORK_SHORE_STABILITY_SAFETY ? '(OK)' : `< ${FORMWORK_SHORE_STABILITY_SAFETY}`}; λ = ${shoreSlenderness.toFixed(0)} ${shoreSlenderness <= FORMWORK_SHORE_MAX_SLENDERNESS ? '(OK)' : `> ${FORMWORK_SHORE_MAX_SLENDERNESS}`}; N_кр = ${shoreCriticalLoadKN.toFixed(1)} кН при высоте ${shoreHeightM} м — уменьшите высоту/шаг или увеличьте диаметр стойки.`);
  }
  if (!ledgerPasses) {
    warnings.push(`ПРОГОН НЕ ПРОХОДИТ: σ = ${ledgerBendingStressMPa.toFixed(1)} МПа (R_и = ${ledgerStrengthMPa} МПа), f = ${ledgerDeflectionMm.toFixed(2)} мм (предел L/400 = ${ledgerDeflectionLimitMm.toFixed(1)} мм) при пролёте ${shoreSpacingXM} м — увеличьте сечение прогона (${ledgerWidthMm}×${ledgerHeightMm} мм) или уменьшите шаг стоек (макс. пролёт ${maxLedgerSpanM.toFixed(2)} м).`);
  }
  if (formworkTurnover < 1) {
    warnings.push(`ЦИКЛ ОБОРОТА: цикл ${turnoverCycleDays} сут превышает срок бетонирования ${pouringDurationDays} сут — за период комплект не обернётся ни разу; проверьте график бетонирования.`);
  }
  if (formworkTurnover > 30) {
    warnings.push(`Оборачиваемость ${formworkTurnover.toFixed(1)} раз превышает 30 — учтите износ щитов и нормы амортизации.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Нагрузка на стойку опалубки',
      formula: 'q = γ·h_пл + q_раб + q_оп;  N_ст = q·a·b',
      substitution: `q = ${gamma}·${slabThicknessM} + ${deckLiveLoadKPa} + ${FORMWORK_SELF_WEIGHT_KPA} = ${deckLoadKPa.toFixed(2)} кПа; N_ст = ${deckLoadKPa.toFixed(2)}·${shoreSpacingXM}·${shoreSpacingYM} = ${shoreLoadKN.toFixed(2)} кН ≤ ${shoreCapacityKN} кН (${shoreUtilizationPct.toFixed(0)} %) — ${passesShoreCapacity ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'}`,
      result: `${shoreLoadKN.toFixed(2)} кН · ${shoreUtilizationPct.toFixed(0)} % от ${shoreCapacityKN} кН`,
      clauseRef: 'СП 20.13330 / ГОСТ Р 52085',
    },
    {
      stepTitle: 'Проверка устойчивости стойки',
      formula: 'A = π/4·(D² − d²);  I = π/64·(D⁴ − d⁴);  λ = H/i;  N_кр = π²·E·I/H²;  n = N_кр/N_ст ≥ 1,5',
      substitution: `A = ${shoreAreaMm2.toFixed(0)} мм²; I = ${shoreInertiaMm4.toFixed(0)} мм⁴; i = ${shoreRadiusGyrationMm.toFixed(1)} мм; λ = ${shoreSlenderness.toFixed(0)}; N_кр = ${shoreCriticalLoadKN.toFixed(1)} кН; n = ${shoreStabilitySafety.toFixed(2)} — ${passesShoreStability ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}`,
      result: `n = ${shoreStabilitySafety.toFixed(2)} · λ = ${shoreSlenderness.toFixed(0)}`,
      clauseRef: 'СП 16.13330 / ГОСТ Р 52085',
    },
    {
      stepTitle: 'Шаг и сечение прогона',
      formula: 'q_пр = q·b;  M = q_пр·L²/8;  σ = M/W ≤ R_и;  f = 5·q_пр·L⁴/(384·E·I) ≤ L/400',
      substitution: `q_пр = ${deckLoadKPa.toFixed(2)}·${shoreSpacingYM} = ${ledgerLineLoadKNPerM.toFixed(2)} кН/м; M = ${ledgerMomentKNM.toFixed(2)} кН·м; W = ${ledgerSectionModulusCm3.toFixed(1)} см³; σ = ${ledgerBendingStressMPa.toFixed(1)} МПа ≤ ${ledgerStrengthMPa} МПа; f = ${ledgerDeflectionMm.toFixed(2)} ≤ ${ledgerDeflectionLimitMm.toFixed(1)} мм (макс. пролёт ${maxLedgerSpanM.toFixed(2)} м) — ${ledgerPasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}`,
      result: `σ = ${ledgerBendingStressMPa.toFixed(1)} МПа · f = ${ledgerDeflectionMm.toFixed(2)} мм — ${ledgerPasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}`,
      clauseRef: 'СП 20.13330 / ГОСТ Р 52085',
    },
    {
      stepTitle: 'Комплекты и оборачиваемость опалубки',
      formula: 'n_об = T_бет / T_цикла;  N_компл = ceil(n_об)',
      substitution: `n_об = ${pouringDurationDays} / ${turnoverCycleDays} = ${formworkTurnover.toFixed(2)} раз → комплектов опалубки: ${formworkSetsNeeded} шт`,
      result: `${formworkSetsNeeded} компл. · оборачиваемость ${formworkTurnover.toFixed(1)} раз`,
      clauseRef: 'СП 70.13330 / ППР',
    },
  ];

  return {
    ...base,
    maxAllowedPourRateMPerHour,
    tieLoadKN,
    tieUtilizationPct,
    passesShield,
    passesTies,
    deckLoadKPa,
    shoreLoadKN,
    shoreCapacityKN,
    shoreUtilizationPct,
    passesShoreCapacity,
    maxShoreSpacingM,
    shoreSpacingPasses,
    shoreAreaMm2,
    shoreInertiaMm4,
    shoreSlenderness,
    shoreCriticalLoadKN,
    shoreStabilitySafety,
    passesShoreStability,
    ledgerLineLoadKNPerM,
    ledgerSectionModulusCm3,
    ledgerMomentKNM,
    ledgerBendingStressMPa,
    ledgerDeflectionMm,
    ledgerDeflectionLimitMm,
    maxLedgerSpanM,
    ledgerPasses,
    formworkTurnover,
    formworkSetsNeeded,
    steps,
    warnings,
  };
}
