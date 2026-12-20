import type { CalculationStep } from '../calculations/model';
import type { WorkUnitLabel } from '../pto/model';
import { getRebarSectionSpec } from './rebar';
import { ALL_STEEL_PROFILES_CATALOG } from '../structural/beamBending';

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

// =========================================================================
// 1. ШПУНТОВОЕ ОГРАЖДЕНИЕ КОТЛОВАНА И ВОДООТЛИВ
// =========================================================================

export type SheetPileSupportScheme = 'cantilever' | 'single-strut';

export interface SheetPileAndDewateringResult {
  ka: number;
  kp: number;
  minEmbedmentDepthM: number;
  recommendedPileLengthM: number;
  strutReactionKNPerM: number;
  maxBendingMomentKNMPerM: number;
  requiredSectionModulusCm3: number;
  actualProfileWxCm3: number;
  profileUtilizationPct: number;
  passesProfile: boolean;
  totalWaterInflowM3PerHour: number;
  requiredPumpCapacityM3PerHour: number;
  pumpsNeededCount: number;
  recommendedSumpVolumeM3: number;
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Оценочный расчёт шпунтового ограждения котлована (консоль / 1 ярус распорок) по предельному равновесию (Ренкин)
 * + подбор дренажных насосов водоотлива.
 */
export function calculateSheetPileAndDewatering(args: {
  scheme: SheetPileSupportScheme;
  excavationDepthM: number; // H
  strutDepthM?: number; // глубина установки распорки от верха (для single-strut)
  soilFrictionPhiDeg: number; // угол внутр. трения φ
  soilUnitWeightKNM3: number; // γ
  surchargeQKPa: number; // нагрузка на бровке (техника, q)
  pileSpacingM: number; // шаг труб / двутавров забирки (или 1.0 м для сплошного шпунта)
  profileWxCm3: number; // Wx одной стойки/шпунтины
  steelRyMPa: number;
  /** Параметры водоотлива */
  pitAreaM2: number;
  pitPerimeterM: number;
  groundwaterHeadAboveBottomM: number; // напор грунтовых вод над дном, м (0 = сухой котлован)
  soilPermeabilityMPerDay: number; // k_ф, м/сут (песок 2..15, суглинок 0.05..0.5)
  rainIntensityMmPerHour?: number; // расчётный ливень (напр., 15–30 мм/ч)
  singlePumpCapacityM3PerHour: number;
}): SheetPileAndDewateringResult {
  pos(args.excavationDepthM, 'Глубина котлована H, м');
  if (!Number.isFinite(args.soilFrictionPhiDeg) || args.soilFrictionPhiDeg < 5 || args.soilFrictionPhiDeg > 45) {
    throw new RangeError('Угол внутреннего трения грунта φ должен быть в диапазоне 5…45°.');
  }
  pos(args.soilUnitWeightKNM3, 'Удельный вес грунта γ, кН/м³');
  nonNeg(args.surchargeQKPa, 'Пригрузка на бровке q, кПа');
  pos(args.pileSpacingM, 'Шаг свай шпунта s, м');
  pos(args.profileWxCm3, 'Момент сопротивления профиля Wx, см³');
  pos(args.steelRyMPa, 'Расчётное сопротивление стали Ry, МПа');
  pos(args.pitAreaM2, 'Площадь котлована, м²');
  pos(args.pitPerimeterM, 'Периметр котлована, м');
  nonNeg(args.groundwaterHeadAboveBottomM, 'Напор воды над дном, м');
  nonNeg(args.soilPermeabilityMPerDay, 'Коэффициент фильтрации k_ф, м/сут');
  pos(args.singlePumpCapacityM3PerHour, 'Производительность 1 насоса, м³/ч');

  const H = args.excavationDepthM;
  const phiRad = (args.soilFrictionPhiDeg * Math.PI) / 180;
  const ka = Math.pow(Math.tan(Math.PI / 4 - phiRad / 2), 2);
  const kp = Math.pow(Math.tan(Math.PI / 4 + phiRad / 2), 2);
  const gamma = args.soilUnitWeightKNM3;
  const q = args.surchargeQKPa;

  // Активная равнодействующая на 1 п.м. выше дна котлована
  const eTop = q * ka;
  const eBot = (q + gamma * H) * ka;
  const activeForceAbove = 0.5 * (eTop + eBot) * H;
  // Плечо до дна котлована (трапеция)
  const leverAboveFromBottom = (H * (2 * eTop + eBot)) / (3 * Math.max(1e-6, eTop + eBot));

  let minEmbedmentDepthM = 1.0;
  let strutReactionKNPerM = 0;
  let maxBendingMomentKNMPerM = 0;

  if (args.scheme === 'cantilever') {
    // Метод свободной заделки с коэффициентом запаса по пассивному отпору 1.2:
    // Суммарный момент относительно дна с учётом линейного давления ниже дна
    // Подбор t_min численно на сетке 1 см: M_pas(t) / (1.25) >= M_act(H + t)
    for (let t = 0.2; t <= H * 3.5; t += 0.02) {
      const mAct =
        activeForceAbove * (leverAboveFromBottom + 0.65 * t) +
        (0.5 * gamma * ka * t * t + eBot * t) * (0.35 * t);
      const mPas = (0.5 * gamma * (kp - ka) * t * t) * (t / 3) * 1.0;
      if (mPas / 1.25 >= mAct) {
        minEmbedmentDepthM = t;
        break;
      }
      minEmbedmentDepthM = t;
    }
    // Макс. момент примерно на 0.4*t ниже дна
    const tEff = minEmbedmentDepthM * 0.55;
    maxBendingMomentKNMPerM = activeForceAbove * (leverAboveFromBottom + tEff) + eBot * tEff * (tEff / 2);
  } else {
    const hs = Math.min(H * 0.6, Math.max(0.3, args.strutDepthM ?? 1.0));
    // Момент относительно уровня распорки hs:
    // Численный поиск заделки t: пассивный отпор * плечо (H - hs + 2/3*t) / 1.2 >= активное давление * плечо относительно hs
    for (let t = 0.2; t <= H * 2.5; t += 0.02) {
      const mActS =
        activeForceAbove * (H - hs - leverAboveFromBottom) +
        (eBot * t + 0.5 * gamma * ka * t * t) * (H - hs + 0.5 * t);
      const pasForce = 0.5 * gamma * (kp - ka) * t * t;
      const mPasS = pasForce * (H - hs + (2 / 3) * t);
      if (mPasS / 1.2 >= mActS) {
        minEmbedmentDepthM = t;
        strutReactionKNPerM = Math.max(0, activeForceAbove + eBot * t + 0.5 * gamma * ka * t * t - pasForce / 1.2);
        break;
      }
      minEmbedmentDepthM = t;
    }
    // Позиция нулевой поперечной силы (приближение макс. пролётного момента)
    const spanL = H - hs + 0.4 * minEmbedmentDepthM;
    const pMid = (eTop + gamma * ka * (hs + spanL * 0.5) + eTop) * 0.5;
    maxBendingMomentKNMPerM = Math.max(
      (strutReactionKNPerM * hs) * 0.45,
      (pMid * spanL * spanL) / 8.5,
    );
  }

  // Добавляем 20% запас длины заделки (по типовому правилу)
  const recommendedPileLengthM = Number((H + minEmbedmentDepthM * 1.15).toFixed(2));
  const momentPerPileKNM = maxBendingMomentKNMPerM * args.pileSpacingM;
  const requiredSectionModulusCm3 = (momentPerPileKNM * 1000) / args.steelRyMPa;
  const profileUtilizationPct = (requiredSectionModulusCm3 / args.profileWxCm3) * 100;
  const passesProfile = profileUtilizationPct <= 100;

  // Водоотлив: грунтовый приток (оценка Дюпюи/призмы по периметру) + ливневый сток
  const kfH = args.soilPermeabilityMPerDay / 24; // м/ч
  const hw = args.groundwaterHeadAboveBottomM;
  const groundwaterInflowM3H = hw > 0 ? Math.max(0, kfH * args.pitPerimeterM * hw * 1.65) : 0;
  const rainMmH = Math.max(0, args.rainIntensityMmPerHour ?? 15);
  const rainInflowM3H = args.pitAreaM2 * (rainMmH / 1000);
  const totalWaterInflowM3PerHour = groundwaterInflowM3H + rainInflowM3H;
  const requiredPumpCapacityM3PerHour = Math.max(1.5, totalWaterInflowM3PerHour * 1.75);
  const pumpsNeededCount = Math.max(1, Math.ceil(requiredPumpCapacityM3PerHour / args.singlePumpCapacityM3PerHour));
  const recommendedSumpVolumeM3 = Math.max(1.0, totalWaterInflowM3PerHour * 0.25); // 15-минутный буфер

  const warnings: string[] = [
    'Ограждение котлованов глубже 3–5 м вблизи существующей застройки или в водонасыщенных глинах подлежит обязательному расчёту методом КЭ/упругих оснований (СП 22 / СП 45).',
  ];
  if (!passesProfile) {
    warnings.push(`ПРЕВЫШЕНИЕ: выбранный профиль с Wx=${args.profileWxCm3} см³ загружен на ${profileUtilizationPct.toFixed(0)}% (> 100%). Уменьшите шаг свай s или возьмите большее сечение (требуется ≥ ${requiredSectionModulusCm3.toFixed(0)} см³).`);
  }
  if (pumpsNeededCount >= 1) {
    warnings.push(`Рекомендуется иметь на площадке +1 резервный дренажный насос сверх расчётных ${pumpsNeededCount} шт. (итого ${pumpsNeededCount + 1} шт.).`);
  }

  return {
    ka,
    kp,
    minEmbedmentDepthM,
    recommendedPileLengthM,
    strutReactionKNPerM,
    maxBendingMomentKNMPerM,
    requiredSectionModulusCm3,
    actualProfileWxCm3: args.profileWxCm3,
    profileUtilizationPct,
    passesProfile,
    totalWaterInflowM3PerHour,
    requiredPumpCapacityM3PerHour,
    pumpsNeededCount,
    recommendedSumpVolumeM3,
    warnings,
    steps: [
      { stepTitle: 'Коэффициенты бокового давления грунта (Ренкин)', formula: 'Ka = tg²(45°−φ/2);  Kp = tg²(45°+φ/2)', result: `Ka = ${ka.toFixed(3)} · Kp = ${kp.toFixed(3)}` },
      { stepTitle: `Заделка шпунта (${args.scheme === 'cantilever' ? 'консоль' : '1 ярус распорок'})`, formula: 'Предельное равновесие M_пасс / k_зап ≥ M_акт', result: `t_min = ${minEmbedmentDepthM.toFixed(2)} м → полная длина L ≥ ${recommendedPileLengthM.toFixed(2)} м` },
      { stepTitle: 'Изгибающий момент и подбор профиля стойки', formula: 'W_тр = (M_1м · s) / Ry', result: `M = ${maxBendingMomentKNMPerM.toFixed(1)} кН·м/м · W_тр = ${requiredSectionModulusCm3.toFixed(0)} см³ (${profileUtilizationPct.toFixed(0)}%)` },
      { stepTitle: 'Водоотлив и подбор насосов котлована', formula: 'Q_насос = 1.75 · (Q_грунт + Q_ливень)', result: `Приток ${totalWaterInflowM3PerHour.toFixed(1)} м³/ч → насосов: ${pumpsNeededCount} шт (зумпф ${recommendedSumpVolumeM3.toFixed(1)} м³)` },
    ],
  };
}

// =========================================================================
// 2. МОНОЛИТНЫЕ / СТАЛЬНЫЕ ЛЕСТНИЧНЫЕ МАРШИ И ПАНДУСЫ
// =========================================================================

/** Сборная железобетонная перемычка (оценочный ряд по серии 1.038.1-1 / ГОСТ 948). */
export interface PrecastLintelSpec {
  code: string;
  /** Максимальная ширина проёма в свету, м. */
  openingWidthM: number;
  /** Несущая способность по изгибающему моменту, кН·м. */
  capacityMomentKNM: number;
  /** Несущая способность по поперечной силе, кН. */
  capacityShearKN: number;
  /** Ширина сечения перемычки (для опирания на кладку), мм. */
  widthMm: number;
  /** Высота сечения перемычки, мм. */
  heightMm: number;
}

export const PRECAST_LINTELS: readonly PrecastLintelSpec[] = [
  { code: '2ПБ-10', openingWidthM: 1.0, capacityMomentKNM: 8, capacityShearKN: 12, widthMm: 120, heightMm: 140 },
  { code: '2ПБ-13', openingWidthM: 1.3, capacityMomentKNM: 12, capacityShearKN: 16, widthMm: 120, heightMm: 140 },
  { code: '2ПБ-16', openingWidthM: 1.6, capacityMomentKNM: 16, capacityShearKN: 20, widthMm: 120, heightMm: 140 },
  { code: '2ПБ-19', openingWidthM: 1.9, capacityMomentKNM: 20, capacityShearKN: 24, widthMm: 120, heightMm: 140 },
  { code: '2ПБ-22', openingWidthM: 2.2, capacityMomentKNM: 24, capacityShearKN: 28, widthMm: 120, heightMm: 140 },
  { code: '2ПБ-25', openingWidthM: 2.5, capacityMomentKNM: 28, capacityShearKN: 32, widthMm: 120, heightMm: 140 },
  { code: '3ПБ-27', openingWidthM: 2.7, capacityMomentKNM: 36, capacityShearKN: 40, widthMm: 120, heightMm: 220 },
  { code: '3ПБ-30', openingWidthM: 3.0, capacityMomentKNM: 44, capacityShearKN: 48, widthMm: 120, heightMm: 220 },
];

const STAIR_E_B_MPA = 30000;
const STAIR_DEFLECTION_LIMIT_RATIO = 200;

export interface StairStructureResult {
  flightLiveLoadKPa: number;
  flightDesignLoadKNPerM: number;
  flightMomentKNM: number;
  flightEffectiveDepthMm: number;
  flightRequiredAsMm2PerM: number;
  flightProvidedAsMm2PerM: number;
  flightRebarPasses: boolean;
  flightDeflectionMm: number;
  flightDeflectionLimitMm: number;
  flightDeflectionPasses: boolean;
  flightPasses: boolean;
  stringerLineLoadKNPerM: number;
  stringerMomentKNM: number;
  stringerEffectiveDepthMm: number;
  stringerRequiredAsMm2: number;
  stringerProvidedAsMm2: number;
  stringerRebarPasses: boolean;
  stringerDeflectionMm: number;
  stringerDeflectionLimitMm: number;
  stringerDeflectionPasses: boolean;
  stringerPasses: boolean;
  lintelSpanM: number;
  lintelEffectiveSpanM: number;
  lintelDesignLoadKNPerM: number;
  lintelMomentKNM: number;
  lintelShearKN: number;
  lintel: PrecastLintelSpec;
  lintelMomentUtilizationPct: number;
  lintelShearUtilizationPct: number;
  lintelSpanPasses: boolean;
  lintelMomentPasses: boolean;
  lintelShearPasses: boolean;
  lintelPasses: boolean;
  bearingReactionKN: number;
  bearingAreaMm2: number;
  bearingCapacityKN: number;
  bearingUtilizationPct: number;
  bearingPasses: boolean;
  passes: boolean;
}

export interface StairAndRampResult {
  riserCount: number;
  treadCount: number;
  actualRiserHeightMm: number;
  actualTreadWidthMm: number;
  blondelSumMm: number; // 2h + b
  blondelComfortable: boolean;
  slopeDegrees: number;
  horizontalRunM: number;
  inclinedLengthM: number;
  concreteVolumeM3: number;
  estimatedRebarKg: number;
  rampLengthM: number;
  rampPassesSlope: boolean;
  rampConcreteVolumeM3: number;
  structure: StairStructureResult;
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateStaircaseAndRamp(args: {
  floorHeightMm: number; // высота этажа / марша ΔH
  targetRiserHeightMm?: number; // желаемая высота ступени ~150..170
  treadWidthMm: number; // проступь b ~280..300
  stairWidthM: number; // ширина марша B
  waistSlabThicknessMm: number; // толщина несущей наклонной плиты δ (обычно 140–180 мм)
  rebarKgPerM3?: number; // ориентировочный расход арматуры кг/м³ (обычно 90–120)
  rampHeightMm?: number; // высота перепада пандуса (опц.)
  rampSlopePercent?: number; // уклон пандуса, % (по СП 59 <= 5..8%)
  rampWidthM?: number;
  rampSlabThicknessMm?: number;
  /** Полезная нагрузка на марш q, кПа (по умолчанию 3 кПа). */
  flightLiveLoadKPa?: number;
  /** Коэффициент надёжности по нагрузке γ_f (по умолчанию 1,2). */
  loadFactor?: number;
  /** Защитный слой рабочей арматуры марша и косоура a, мм (по умолчанию 25 мм). */
  coverMm?: number;
  /** Диаметр рабочей арматуры плиты марша, мм (по умолчанию 14 мм). */
  rebarDiaMm?: number;
  /** Шаг рабочей арматуры плиты марша, мм (по умолчанию 200 мм). */
  rebarStepMm?: number;
  /** Расчётное сопротивление арматуры Rs, МПа (по умолчанию 435 МПа — А500С). */
  steelStrengthMPa?: number;
  /** Количество косоуров (по умолчанию 2). */
  stringerCount?: number;
  /** Ширина косоура b, мм (по умолчанию 250 мм). */
  stringerWidthMm?: number;
  /** Высота косоура h, мм (по умолчанию 350 мм). */
  stringerHeightMm?: number;
  /** Диаметр арматуры косоура, мм (по умолчанию 16 мм). */
  stringerRebarDiaMm?: number;
  /** Число стержней арматуры косоура (по умолчанию 2). */
  stringerRebarCount?: number;
  /** Ширина проёма под перемычку l, м (по умолчанию 1,5 м). */
  openingWidthM?: number;
  /** Глубина опирания перемычки на кладку a, мм (по умолчанию 250 мм). */
  lintelSupportDepthMm?: number;
  /** Нагрузка на перемычку q, кН/м (по умолчанию 12 кН/м). */
  lintelLoadKNPerM?: number;
  /** Расчётное сопротивление кладки R, МПа (по умолчанию 2,0 МПа). */
  masonryResistanceMPa?: number;
}): StairAndRampResult {
  pos(args.floorHeightMm, 'Высота подъёма марша ΔH, мм');
  pos(args.treadWidthMm, 'Ширина проступи b, мм');
  pos(args.stairWidthM, 'Ширина марша B, м');
  pos(args.waistSlabThicknessMm, 'Толщина плиты марша δ, мм');

  const targetH = Math.max(120, Math.min(200, args.targetRiserHeightMm ?? 150));
  const riserCount = Math.max(2, Math.round(args.floorHeightMm / targetH));
  const treadCount = riserCount - 1;
  const actualRiserHeightMm = args.floorHeightMm / riserCount;
  const actualTreadWidthMm = args.treadWidthMm;
  const blondelSumMm = 2 * actualRiserHeightMm + actualTreadWidthMm;
  const blondelComfortable = blondelSumMm >= 600 && blondelSumMm <= 640;

  const horizontalRunM = (treadCount * actualTreadWidthMm) / 1000;
  const riseTotalWithoutLastRiserM = (treadCount * actualRiserHeightMm) / 1000;
  const inclinedLengthM = Math.hypot(horizontalRunM, riseTotalWithoutLastRiserM);
  const slopeDegrees = (Math.atan2(actualRiserHeightMm, actualTreadWidthMm) * 180) / Math.PI;

  const slabAreaM2 = inclinedLengthM * (args.waistSlabThicknessMm / 1000);
  const stepsAreaM2 = riserCount * (0.5 * (actualRiserHeightMm / 1000) * (actualTreadWidthMm / 1000));
  const concreteVolumeM3 = (slabAreaM2 + stepsAreaM2) * args.stairWidthM;
  const estimatedRebarKg = concreteVolumeM3 * (args.rebarKgPerM3 ?? 105);

  // Пандус
  const rHeightM = Math.max(0.1, (args.rampHeightMm ?? 600) / 1000);
  const rSlopePct = Math.max(1, args.rampSlopePercent ?? 5);
  const rampLengthM = rHeightM / (rSlopePct / 100);
  const rampPassesSlope = rSlopePct <= 8.01;
  const rWidthM = Math.max(0.9, args.rampWidthM ?? 1.2);
  const rThickM = Math.max(0.1, (args.rampSlabThicknessMm ?? 150) / 1000);
  const rampConcreteVolumeM3 = rampLengthM * rWidthM * rThickM;

  // Прочность и прогиб плиты марша, косоура и подбор сборной перемычки (СП 63 / СП 15)
  const flightLiveLoadKPa = args.flightLiveLoadKPa ?? 3;
  nonNeg(flightLiveLoadKPa, 'Полезная нагрузка на марш q, кПа');
  const loadFactor = args.loadFactor ?? 1.2;
  if (!Number.isFinite(loadFactor) || loadFactor < 1) {
    throw new RangeError('Коэффициент надёжности по нагрузке γ_f должен быть не меньше 1,0.');
  }
  const coverMm = args.coverMm ?? 25;
  nonNeg(coverMm, 'Защитный слой арматуры a, мм');
  const rebarDiaMm = args.rebarDiaMm ?? 14;
  pos(rebarDiaMm, 'Диаметр рабочей арматуры марша, мм');
  const rebarStepMm = args.rebarStepMm ?? 200;
  pos(rebarStepMm, 'Шаг рабочей арматуры марша, мм');
  const steelStrengthMPa = args.steelStrengthMPa ?? 435;
  pos(steelStrengthMPa, 'Расчётное сопротивление арматуры Rs, МПа');
  const stringerCount = Math.max(1, Math.round(args.stringerCount ?? 2));
  const stringerWidthMm = args.stringerWidthMm ?? 250;
  pos(stringerWidthMm, 'Ширина косоура b, мм');
  const stringerHeightMm = args.stringerHeightMm ?? 350;
  pos(stringerHeightMm, 'Высота косоура h, мм');
  const stringerRebarDiaMm = args.stringerRebarDiaMm ?? 16;
  pos(stringerRebarDiaMm, 'Диаметр арматуры косоура, мм');
  const stringerRebarCount = Math.max(1, Math.round(args.stringerRebarCount ?? 2));
  const openingWidthM = args.openingWidthM ?? 1.5;
  pos(openingWidthM, 'Ширина проёма l, м');
  const lintelSupportDepthMm = args.lintelSupportDepthMm ?? 250;
  pos(lintelSupportDepthMm, 'Глубина опирания перемычки a, мм');
  const lintelLoadKNPerM = args.lintelLoadKNPerM ?? 12;
  nonNeg(lintelLoadKNPerM, 'Нагрузка на перемычку q, кН/м');
  const masonryResistanceMPa = args.masonryResistanceMPa ?? 2.0;
  pos(masonryResistanceMPa, 'Расчётное сопротивление кладки R, МПа');

  const slabThicknessM = args.waistSlabThicknessMm / 1000;
  const selfWeightKPa = slabThicknessM * 25;
  const flightDesignLoadKNPerM = (flightLiveLoadKPa + selfWeightKPa) * loadFactor;
  const flightMomentKNM = (flightDesignLoadKNPerM * horizontalRunM * horizontalRunM) / 8;
  const flightEffectiveDepthMm = args.waistSlabThicknessMm - coverMm - rebarDiaMm / 2;
  if (flightEffectiveDepthMm <= 20) {
    throw new RangeError('Защитный слой и диаметр арматуры не помещаются в толщину плиты марша — уменьшите a или диаметр.');
  }
  const flightRequiredAsMm2PerM = (flightMomentKNM * 1e6) / (0.9 * steelStrengthMPa * flightEffectiveDepthMm);
  const rebarAreaMm2 = (Math.PI * rebarDiaMm * rebarDiaMm) / 4;
  const flightProvidedAsMm2PerM = rebarAreaMm2 * (1000 / rebarStepMm);
  const flightRebarPasses = flightProvidedAsMm2PerM >= flightRequiredAsMm2PerM - 1e-9;
  const flightNormLoadKNPerM = flightLiveLoadKPa + selfWeightKPa;
  const flightInertiaMm4 = (1000 * Math.pow(args.waistSlabThicknessMm, 3)) / 12;
  const flightSpanMm = horizontalRunM * 1000;
  const flightDeflectionMm = (5 * flightNormLoadKNPerM * Math.pow(flightSpanMm, 4)) / (384 * STAIR_E_B_MPA * flightInertiaMm4);
  const flightDeflectionLimitMm = flightSpanMm / STAIR_DEFLECTION_LIMIT_RATIO;
  const flightDeflectionPasses = flightDeflectionMm <= flightDeflectionLimitMm + 1e-9;
  const flightPasses = flightRebarPasses && flightDeflectionPasses;

  const stringerSelfWeightKNPerM = (stringerWidthMm / 1000) * (stringerHeightMm / 1000) * 25;
  const stringerLineLoadKNPerM = (flightDesignLoadKNPerM * args.stairWidthM) / stringerCount + stringerSelfWeightKNPerM * loadFactor;
  const stringerMomentKNM = (stringerLineLoadKNPerM * horizontalRunM * horizontalRunM) / 8;
  const stringerEffectiveDepthMm = stringerHeightMm - coverMm - stringerRebarDiaMm / 2;
  if (stringerEffectiveDepthMm <= 20) {
    throw new RangeError('Защитный слой и диаметр арматуры не помещаются в высоту косоура — увеличьте высоту косоура.');
  }
  const stringerRequiredAsMm2 = (stringerMomentKNM * 1e6) / (0.9 * steelStrengthMPa * stringerEffectiveDepthMm);
  const stringerProvidedAsMm2 = stringerRebarCount * ((Math.PI * stringerRebarDiaMm * stringerRebarDiaMm) / 4);
  const stringerRebarPasses = stringerProvidedAsMm2 >= stringerRequiredAsMm2 - 1e-9;
  const stringerNormLoadKNPerM = (flightNormLoadKNPerM * args.stairWidthM) / stringerCount + stringerSelfWeightKNPerM;
  const stringerInertiaMm4 = (stringerWidthMm * Math.pow(stringerHeightMm, 3)) / 12;
  const stringerDeflectionMm = (5 * stringerNormLoadKNPerM * Math.pow(flightSpanMm, 4)) / (384 * STAIR_E_B_MPA * stringerInertiaMm4);
  const stringerDeflectionLimitMm = flightSpanMm / STAIR_DEFLECTION_LIMIT_RATIO;
  const stringerDeflectionPasses = stringerDeflectionMm <= stringerDeflectionLimitMm + 1e-9;
  const stringerPasses = stringerRebarPasses && stringerDeflectionPasses;

  const lintelEffectiveSpanM = openingWidthM + lintelSupportDepthMm / 1000;
  const lintelDesignLoadKNPerM = lintelLoadKNPerM * loadFactor;
  const lintelMomentKNM = (lintelDesignLoadKNPerM * lintelEffectiveSpanM * lintelEffectiveSpanM) / 8;
  const lintelShearKN = (lintelDesignLoadKNPerM * lintelEffectiveSpanM) / 2;
  const lintel = PRECAST_LINTELS.find(l =>
    l.openingWidthM >= openingWidthM - 1e-9
    && l.capacityMomentKNM >= lintelMomentKNM - 1e-9
    && l.capacityShearKN >= lintelShearKN - 1e-9,
  ) ?? PRECAST_LINTELS[PRECAST_LINTELS.length - 1];
  const lintelSpanPasses = lintel.openingWidthM >= openingWidthM - 1e-9;
  const lintelMomentPasses = lintel.capacityMomentKNM >= lintelMomentKNM - 1e-9;
  const lintelShearPasses = lintel.capacityShearKN >= lintelShearKN - 1e-9;
  const lintelPasses = lintelSpanPasses && lintelMomentPasses && lintelShearPasses;
  const lintelMomentUtilizationPct = (lintelMomentKNM / lintel.capacityMomentKNM) * 100;
  const lintelShearUtilizationPct = (lintelShearKN / lintel.capacityShearKN) * 100;
  const bearingReactionKN = lintelShearKN;
  const bearingAreaMm2 = lintel.widthMm * lintelSupportDepthMm;
  // Кладка на смятие: N ≤ ψ·d·R·A_c, ψ = 1 (равномерная), d = 1,5 − 0,5ψ = 1
  const bearingCapacityKN = (masonryResistanceMPa * bearingAreaMm2) / 1000;
  const bearingUtilizationPct = (bearingReactionKN / bearingCapacityKN) * 100;
  const bearingPasses = bearingReactionKN <= bearingCapacityKN + 1e-9;
  const structurePasses = flightPasses && stringerPasses && lintelPasses && bearingPasses;

  const structure: StairStructureResult = {
    flightLiveLoadKPa,
    flightDesignLoadKNPerM,
    flightMomentKNM,
    flightEffectiveDepthMm,
    flightRequiredAsMm2PerM,
    flightProvidedAsMm2PerM,
    flightRebarPasses,
    flightDeflectionMm,
    flightDeflectionLimitMm,
    flightDeflectionPasses,
    flightPasses,
    stringerLineLoadKNPerM,
    stringerMomentKNM,
    stringerEffectiveDepthMm,
    stringerRequiredAsMm2,
    stringerProvidedAsMm2,
    stringerRebarPasses,
    stringerDeflectionMm,
    stringerDeflectionLimitMm,
    stringerDeflectionPasses,
    stringerPasses,
    lintelSpanM: openingWidthM,
    lintelEffectiveSpanM,
    lintelDesignLoadKNPerM,
    lintelMomentKNM,
    lintelShearKN,
    lintel,
    lintelMomentUtilizationPct,
    lintelShearUtilizationPct,
    lintelSpanPasses,
    lintelMomentPasses,
    lintelShearPasses,
    lintelPasses,
    bearingReactionKN,
    bearingAreaMm2,
    bearingCapacityKN,
    bearingUtilizationPct,
    bearingPasses,
    passes: structurePasses,
  };

  const warnings: string[] = [];
  if (!blondelComfortable) {
    warnings.push(`Формула шага 2h + b = ${blondelSumMm.toFixed(0)} мм выходит за комфортный коридор 600–640 мм.`);
  }
  if (actualRiserHeightMm > 180 || slopeDegrees > 38) {
    warnings.push(`Уклон марша ${slopeDegrees.toFixed(1)}° (высота ступени ${actualRiserHeightMm.toFixed(0)} мм) круче типовых норм для жилых/общественных эвакуационных лестниц (СП 1.13130).`);
  }
  if (!rampPassesSlope) {
    warnings.push(`Уклон пандуса ${rSlopePct}% превышает нормативный максимум 5–8% для МГН (СП 59.13330).`);
  }
  warnings.push('Расчёт оценочный: изгиб плиты марша и косоура принят по балочной схеме на горизонтальной проекции, арматура — по СП 63.13330, прогиб — по упругой стадии (E_b = 30 000 МПа) с пределом L/200; перемычка — по оценочному ряду серии 1.038.1-1 (ГОСТ 948), опирание — по СП 15.13330; уточните по проекту и сертификатам.');
  if (!flightRebarPasses) {
    warnings.push(`ПРЕВЫШЕНИЕ: арматура плиты марша Ø${rebarDiaMm} шаг ${rebarStepMm} мм даёт As = ${flightProvidedAsMm2PerM.toFixed(0)} мм²/м < требуемых ${flightRequiredAsMm2PerM.toFixed(0)} мм²/м (M = ${flightMomentKNM.toFixed(1)} кН·м) — уменьшите шаг или увеличьте диаметр.`);
  }
  if (!flightDeflectionPasses) {
    warnings.push(`ПРОГИБ МАРША: f = ${flightDeflectionMm.toFixed(2)} мм > предела L/200 = ${flightDeflectionLimitMm.toFixed(1)} мм — увеличьте толщину плиты марша или уменьшите пролёт.`);
  }
  if (!stringerRebarPasses) {
    warnings.push(`ПРЕВЫШЕНИЕ: арматура косоура ${stringerRebarCount}×Ø${stringerRebarDiaMm} мм даёт As = ${stringerProvidedAsMm2.toFixed(0)} мм² < требуемых ${stringerRequiredAsMm2.toFixed(0)} мм² (M = ${stringerMomentKNM.toFixed(1)} кН·м) — увеличьте сечение или арматуру косоура.`);
  }
  if (!stringerDeflectionPasses) {
    warnings.push(`ПРОГИБ КОСОУРА: f = ${stringerDeflectionMm.toFixed(2)} мм > предела L/200 = ${stringerDeflectionLimitMm.toFixed(1)} мм — увеличьте высоту или ширину косоура.`);
  }
  if (!lintelSpanPasses) {
    warnings.push(`ПЕРЕМЫЧКА НЕ ПОДОБРАНА: проём ${openingWidthM.toFixed(2)} м больше максимального в ряду (${PRECAST_LINTELS[PRECAST_LINTELS.length - 1].openingWidthM} м) — уточните по серии 1.038.1-1 (ГОСТ 948).`);
  } else if (!lintelMomentPasses || !lintelShearPasses) {
    warnings.push(`ПЕРЕМЫЧКА ${lintel.code} НЕ ПРОХОДИТ: M = ${lintelMomentKNM.toFixed(1)} / ${lintel.capacityMomentKNM} кН·м, Q = ${lintelShearKN.toFixed(1)} / ${lintel.capacityShearKN} кН — выберите перемычку с большей несущей способностью.`);
  }
  if (!bearingPasses) {
    warnings.push(`ОПИРАНИЕ ПЕРЕМЫЧКИ: реакция ${bearingReactionKN.toFixed(1)} кН > несущей способности кладки на смятие ${bearingCapacityKN.toFixed(1)} кН (R = ${masonryResistanceMPa} МПа, площадь ${bearingAreaMm2.toFixed(0)} мм²) — увеличьте глубину опирания или марку кладки.`);
  }

  return {
    riserCount,
    treadCount,
    actualRiserHeightMm,
    actualTreadWidthMm,
    blondelSumMm,
    blondelComfortable,
    slopeDegrees,
    horizontalRunM,
    inclinedLengthM,
    concreteVolumeM3,
    estimatedRebarKg,
    rampLengthM,
    rampPassesSlope,
    rampConcreteVolumeM3,
    structure,
    warnings,
    steps: [
      { stepTitle: 'Разбивка ступеней и формула шага (Блонделя)', formula: 'n = ΔH / h;  2h + b ∈ [600; 640] мм', result: `${riserCount} подъёмов (${treadCount} прост.) · ${actualRiserHeightMm.toFixed(1)}×${actualTreadWidthMm} мм · 2h+b = ${blondelSumMm.toFixed(0)} мм` },
      { stepTitle: 'Габариты и наклон марша', formula: 'L_гор = (n−1)·b;  L_накл = √(L_гор² + ΔH_прост²)', result: `Гориз. ${horizontalRunM.toFixed(2)} м · Накл. ${inclinedLengthM.toFixed(2)} м · Угол ${slopeDegrees.toFixed(1)}°` },
      { stepTitle: 'Объём бетона и арматура марша', formula: 'V = B · (L_накл·δ + n · 0.5·h·b)', result: `Бетон ${concreteVolumeM3.toFixed(2)} м³ · Арматура ~${estimatedRebarKg.toFixed(0)} кг` },
      { stepTitle: 'Пандус / съезд (СП 59.13330)', formula: 'L_п = ΔH / (i% / 100)', result: `Длина ${rampLengthM.toFixed(2)} м при ${rSlopePct}% (${rampPassesSlope ? 'норма ≤8%' : 'круто!'}) · Бетон ${rampConcreteVolumeM3.toFixed(2)} м³` },
      {
        stepTitle: 'Прочность и прогиб плиты марша',
        formula: 'M = q_д·L²/8;  As = M/(0,9·Rs·h0);  f = 5·q_н·L⁴/(384·E·I)',
        result: `q_д = ${flightDesignLoadKNPerM.toFixed(2)} кН/м · M = ${flightMomentKNM.toFixed(1)} кН·м · h0 = ${flightEffectiveDepthMm.toFixed(0)} мм · As_тр = ${flightRequiredAsMm2PerM.toFixed(0)} ≤ As = ${flightProvidedAsMm2PerM.toFixed(0)} мм²/м (Ø${rebarDiaMm} шаг ${rebarStepMm}) · f = ${flightDeflectionMm.toFixed(2)} ≤ ${flightDeflectionLimitMm.toFixed(1)} мм — ${flightPasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}`,
        clauseRef: 'СП 63.13330',
      },
      {
        stepTitle: 'Прочность и прогиб косоура',
        formula: 'p = q_д·B/n + b·h·25·γ_f;  M = p·L²/8;  As = M/(0,9·Rs·h0);  f = 5·q_н·L⁴/(384·E·I)',
        result: `p = ${stringerLineLoadKNPerM.toFixed(2)} кН/м · M = ${stringerMomentKNM.toFixed(1)} кН·м · h0 = ${stringerEffectiveDepthMm.toFixed(0)} мм · As_тр = ${stringerRequiredAsMm2.toFixed(0)} ≤ As = ${stringerProvidedAsMm2.toFixed(0)} мм² (${stringerRebarCount}×Ø${stringerRebarDiaMm}) · f = ${stringerDeflectionMm.toFixed(2)} ≤ ${stringerDeflectionLimitMm.toFixed(1)} мм — ${stringerPasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}`,
        clauseRef: 'СП 63.13330',
      },
      {
        stepTitle: 'Подбор сборной перемычки и проверка опирания',
        formula: 'L_0 = l + a;  M = q_д·L_0²/8;  Q = q_д·L_0/2;  N_оп = Q ≤ ψ·d·R·A_c',
        result: `L_0 = ${lintelEffectiveSpanM.toFixed(2)} м · M = ${lintelMomentKNM.toFixed(1)} кН·м · Q = ${lintelShearKN.toFixed(1)} кН → ${lintel.code} (M_н = ${lintel.capacityMomentKNM} кН·м, Q_н = ${lintel.capacityShearKN} кН); опирание: A_c = ${bearingAreaMm2.toFixed(0)} мм², N_оп = ${bearingCapacityKN.toFixed(1)} кН (R = ${masonryResistanceMPa} МПа), запас ${(100 - bearingUtilizationPct).toFixed(0)} % — ${structurePasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}`,
        clauseRef: 'СП 63.13330 / СП 15.13330',
      },
    ],
  };
}

// =========================================================================
// 3. ТРУБНАЯ ИЗОЛЯЦИЯ ОТ КОНДЕНСАТА (ТОЧКА РОСЫ) И ФИТИНГИ ОВ/ВК
// =========================================================================

export interface PipeInsulationResult {
  dewPointC: number;
  minInsulationThicknessMm: number;
  recommendedStandardThicknessMm: number;
  surfaceTempAtRecommendedC: number;
  heatGainOrLossWPerM: number;
  insulationOrderM: number;
  tapeRollsCount: number;
  hangersCount: number;
  estimatedElbowsAndTeesCount: number;
  steps: CalculationStep[];
  warnings: string[];
}

const STANDARD_INSULATION_THICKNESSES_MM = [6, 9, 13, 19, 25, 32, 40, 50, 60, 80, 100];

export function calculatePipeInsulationAndFittings(args: {
  pipeOuterDiameterMm: number;
  mediumTempC: number; // температура теплоносителя / холодной воды (напр., +5 °C)
  ambientTempC: number; // температура воздуха в шахте/помещении (напр., +25 °C)
  ambientRelHumidityPct: number; // влажность воздуха (напр., 65%)
  insulationLambdaWMK: number; // теплопроводность материала (K-Flex ~0.036, минвата ~0.040)
  pipeLengthM: number;
  elbows90Count?: number;
  teesCount?: number;
  hangerSpacingM?: number;
}): PipeInsulationResult {
  pos(args.pipeOuterDiameterMm, 'Наружный диаметр трубы D_н, мм');
  pos(args.insulationLambdaWMK, 'Теплопроводность изоляции λ, Вт/(м·К)');
  pos(args.pipeLengthM, 'Длина трассы, м');
  if (!Number.isFinite(args.ambientRelHumidityPct) || args.ambientRelHumidityPct < 5 || args.ambientRelHumidityPct > 99) {
    throw new RangeError('Влажность воздуха должна быть в пределах 5…99%.');
  }

  // Точка росы (приближение Магнуса-Тетенса)
  const a = 17.27;
  const b = 237.7;
  const alpha = (a * args.ambientTempC) / (b + args.ambientTempC) + Math.log(args.ambientRelHumidityPct / 100);
  const dewPointC = (b * alpha) / (a - alpha);

  const rInM = args.pipeOuterDiameterMm / 2000;
  const hOut = 8.1; // Вт/(м²·К) внутри помещения (спокойный воздух)
  const targetSurfaceC = args.mediumTempC < args.ambientTempC ? dewPointC + 0.8 : args.ambientTempC + 10;

  let minThicknessMm = 6;

  const evalThickness = (thkMm: number) => {
    const rOutM = rInM + thkMm / 1000;
    const rCond = Math.log(rOutM / rInM) / (2 * Math.PI * args.insulationLambdaWMK);
    const rConv = 1 / (2 * Math.PI * rOutM * hOut);
    const qPerM = (args.ambientTempC - args.mediumTempC) / (rCond + rConv); // >0 при холодной трубе (приток тепла)
    const tSurf = args.ambientTempC - qPerM * rConv;
    return { tSurf, qPerM: Math.abs(qPerM) };
  };

  if (args.mediumTempC < args.ambientTempC && args.mediumTempC <= targetSurfaceC) {
    for (let thk = 3; thk <= 120; thk += 1) {
      const ev = evalThickness(thk);
      minThicknessMm = thk;
      if (ev.tSurf >= targetSurfaceC) break;
    }
  } else {
    // Горячая труба — проверка стандартной 25 мм для теплоизоляции
    minThicknessMm = 25;
  }

  const recommendedStandardThicknessMm =
    STANDARD_INSULATION_THICKNESSES_MM.find(s => s >= minThicknessMm) ?? Math.ceil(minThicknessMm / 10) * 10;
  const recEval = evalThickness(recommendedStandardThicknessMm);

  const elbows = Math.max(0, args.elbows90Count ?? Math.ceil(args.pipeLengthM / 8));
  const tees = Math.max(0, args.teesCount ?? Math.ceil(args.pipeLengthM / 15));
  const insulationOrderM = Number(((args.pipeLengthM * 1.08) + elbows * 0.4 + tees * 0.5).toFixed(1));
  const tapeRollsCount = Math.max(1, Math.ceil((args.pipeLengthM * 1.4 + (elbows + tees) * 1.2) / 15));
  const hangersCount = Math.max(2, Math.ceil(args.pipeLengthM / Math.max(0.5, args.hangerSpacingM ?? 2.0)) + 1);

  const warnings: string[] = [];
  if (args.mediumTempC < dewPointC) {
    warnings.push(`Температура среды (${args.mediumTempC} °C) ниже точки росы (${dewPointC.toFixed(1)} °C) — без герметичной проклейки швов скорлуп/трубок K-Flex на трубе выпадет конденсат!`);
  }

  return {
    dewPointC,
    minInsulationThicknessMm: minThicknessMm,
    recommendedStandardThicknessMm,
    surfaceTempAtRecommendedC: recEval.tSurf,
    heatGainOrLossWPerM: recEval.qPerM,
    insulationOrderM,
    tapeRollsCount,
    hangersCount,
    estimatedElbowsAndTeesCount: elbows + tees,
    warnings,
    steps: [
      { stepTitle: 'Точка росы окружающего воздуха', formula: 'T_росы (Магнус при T_возд, φ%)', result: `${dewPointC.toFixed(1)} °C` },
      { stepTitle: 'Минимальная толщина от конденсата (цилиндр. стенка)', formula: 'ln(r₂/r₁)/(2πλ) + 1/(2πr₂α_н) · условие T_пов > T_росы', result: `δ_min = ${minThicknessMm} мм → ближайший стандарт ${recommendedStandardThicknessMm} мм (T_пов = ${recEval.tSurf.toFixed(1)} °C)` },
      { stepTitle: 'Теплопоток и спецификация трассы', formula: 'q_L = ΔT / R_L;  L_зак = 1.08·L + фасонина', result: `${recEval.qPerM.toFixed(1)} Вт/м · Изоляция ${insulationOrderM} м · Опор ${hangersCount} шт · Лента ${tapeRollsCount} рул.` },
    ],
  };
}

// =========================================================================
// 4. СПРАВОЧНИК-КАЛЬКУЛЯТОР МАСС МЕТАЛЛОПРОКАТА И АРМАТУРЫ
// =========================================================================

export type MetalRollItemKind = 'profile' | 'rebar' | 'sheet' | 'round-pipe' | 'rect-tube' | 'round-bar' | 'mesh';

export interface MetalRollSpecItem {
  id: string;
  kind: MetalRollItemKind;
  name: string;
  unitWeightKgPerUnit: number; // кг на 1 п.м. или на 1 м² (для листа/сетки)
  surfaceM2PerUnit: number; // площадь окраски на 1 п.м. или на 1 м²
  quantityOrLength: number; // суммарно м (для профиля/арматуры/трубы) или м² (для листа/сетки)
  barLengthM?: number; // стандартная длина хлыста (6, 11.7, 12 м) для линейного проката
}

export interface MetalRollSummary {
  items: Array<MetalRollSpecItem & {
    totalMassKg: number;
    totalPaintAreaM2: number;
    stockBarsCount: number;
    scrapLengthM: number;
  }>;
  totalMassKg: number;
  totalMassTons: number;
  totalPaintAreaM2: number;
  truck20tUtilizationPct: number;
  estimatedMetalCostRub: number;
  estimatedPaintCostRub: number;
  totalCostRub: number;
}

export function calculateMetalSheetMassPerM2(thicknessMm: number): number {
  pos(thicknessMm, 'Толщина листа, мм');
  return thicknessMm * 7.85;
}

export function calculateRoundPipeMassPerM(outerDiameterMm: number, wallThicknessMm: number): number {
  pos(outerDiameterMm, 'Наружный диаметр трубы, мм');
  pos(wallThicknessMm, 'Толщина стенки, мм');
  if (wallThicknessMm * 2 >= outerDiameterMm) throw new RangeError('Удвоенная толщина стенки должна быть меньше наружного диаметра.');
  // M = 0.02466 * t * (D - t) кг/м
  return 0.0246615 * wallThicknessMm * (outerDiameterMm - wallThicknessMm);
}

export function calculateRectangularTubeMassPerM(widthMm: number, heightMm: number, wallMm: number): { massKgPerM: number; perimeterM2PerM: number } {
  pos(widthMm, 'Ширина профтрубы A, мм');
  pos(heightMm, 'Высота профтрубы B, мм');
  pos(wallMm, 'Толщина стенки t, мм');
  if (wallMm * 2 >= Math.min(widthMm, heightMm)) throw new RangeError('Удвоенная толщина стенки должна быть меньше стороны трубы.');
  // ГОСТ 30245 / 8639 с учётом радиусов гиба (~0.97 от прямоугольника)
  const areaMm2 = (2 * (widthMm + heightMm) - 4 * wallMm) * wallMm * 0.975;
  return {
    massKgPerM: areaMm2 * 1e-6 * 7850,
    perimeterM2PerM: (2 * (widthMm + heightMm)) / 1000,
  };
}

export function calculateSolidRoundBarMassPerM(diameterMm: number): number {
  pos(diameterMm, 'Диаметр круга/прутка, мм');
  return ((Math.PI * diameterMm * diameterMm) / 4) * 1e-6 * 7850;
}

export function calculateWeldedMeshMassPerM2(wireDiaMm: number, cellMm: number): number {
  pos(wireDiaMm, 'Диаметр проволоки Вр-1, мм');
  pos(cellMm, 'Размер ячейки сетки, мм');
  const kgPerM = calculateSolidRoundBarMassPerM(wireDiaMm);
  const metersPerM2 = (2 * 1000) / cellMm;
  return kgPerM * metersPerM2 * 1.03; // +3% на сварку/выпуски
}

export function buildMetalRollSpecification(
  rawItems: readonly MetalRollSpecItem[],
  pricing?: { pricePerTonRub?: number; paintPricePerM2Rub?: number },
): MetalRollSummary {
  const items = rawItems.map(item => {
    const isLinear = item.kind !== 'sheet' && item.kind !== 'mesh';
    const barL = isLinear ? Math.max(1, item.barLengthM ?? (item.kind === 'rebar' ? 11.7 : 12)) : 0;
    const stockBarsCount = isLinear ? Math.ceil(item.quantityOrLength / barL) : 0;
    const scrapLengthM = isLinear ? Math.max(0, stockBarsCount * barL - item.quantityOrLength) : 0;
    return {
      ...item,
      totalMassKg: item.unitWeightKgPerUnit * item.quantityOrLength,
      totalPaintAreaM2: item.surfaceM2PerUnit * item.quantityOrLength,
      stockBarsCount,
      scrapLengthM,
    };
  });
  const totalMassKg = items.reduce((s, i) => s + i.totalMassKg, 0);
  const totalPaintAreaM2 = items.reduce((s, i) => s + i.totalPaintAreaM2, 0);
  const totalMassTons = totalMassKg / 1000;
  const priceTon = Math.max(0, pricing?.pricePerTonRub ?? 0);
  const pricePaint = Math.max(0, pricing?.paintPricePerM2Rub ?? 0);
  const estimatedMetalCostRub = totalMassTons * priceTon;
  const estimatedPaintCostRub = totalPaintAreaM2 * pricePaint;
  return {
    items,
    totalMassKg,
    totalMassTons,
    totalPaintAreaM2,
    truck20tUtilizationPct: (totalMassTons / 20) * 100,
    estimatedMetalCostRub,
    estimatedPaintCostRub,
    totalCostRub: estimatedMetalCostRub + estimatedPaintCostRub,
  };
}

export function lookupSteelProfileSpec(profileId: string): { name: string; massKgPerM: number; approxPaintM2PerM: number } | null {
  const p = ALL_STEEL_PROFILES_CATALOG.find(item => item.id === profileId);
  if (!p) return null;
  const approxPaintM2PerM = ((2 * p.hMm + 3.6 * p.bMm) / 1000);
  return { name: p.name, massKgPerM: p.massKgPerM, approxPaintM2PerM };
}

export function lookupRebarMassSpec(diameterMm: number): { name: string; massKgPerM: number; approxPaintM2PerM: number } {
  const s = getRebarSectionSpec(diameterMm);
  return {
    name: `Арматура Ø${diameterMm} мм`,
    massKgPerM: s.massKgPerM,
    approxPaintM2PerM: (Math.PI * diameterMm) / 1000,
  };
}

// =========================================================================
// 5. УСТОЙЧИВОСТЬ ОТКОСА И ДНА КОТЛОВАНА (КРУГЛОЦИЛИНДРИЧЕСКИЕ ПОВЕРХНОСТИ)
// =========================================================================

export interface SlopeStabilityLayer {
  /** Мощность слоя от поверхности, м (последний слой продолжается вниз). */
  thicknessM: number;
  /** Угол внутреннего трения φ, °. */
  frictionPhiDeg: number;
  /** Удельное сцепление c, кПа. */
  cohesionKPa: number;
  /** Удельный вес грунта γ, кН/м³. */
  unitWeightKNM3: number;
}

export interface SlopeStabilityResult {
  minStabilityFactor: number;
  normativeFactor: number;
  passesStability: boolean;
  criticalCenterXM: number;
  criticalCenterYM: number;
  criticalRadiusM: number;
  circlesChecked: number;
  actualSlopeRatioM: number;
  allowableAngleDeg: number | null;
  allowableSlopeRatioM: number | null;
  steepnessPasses: boolean;
  bottomHeaveFos: number | null;
  bottomHeavePasses: boolean;
  requiredEmbedmentBelowBottomM: number | null;
  groundwaterLevelAboveBottomM: number;
  steps: CalculationStep[];
  warnings: string[];
}

const SLOPE_WATER_UNIT_WEIGHT_KNM3 = 10;

interface SlopeLayerProfile {
  top: number;
  bottom: number;
  phiRad: number;
  cohesionKPa: number;
  unitWeightKNM3: number;
}

interface SlopeSearchOptions {
  gridN: number;
  radiusFactors: readonly number[];
  scanSamples: number;
  slices: number;
}

interface SlopeSearchResult {
  fos: number;
  centerX: number;
  centerY: number;
  radiusM: number;
  circles: number;
}

function buildSlopeProfile(heightM: number, layers: readonly SlopeStabilityLayer[]): SlopeLayerProfile[] {
  const profile: SlopeLayerProfile[] = [];
  let top = heightM;
  layers.forEach((layer, index) => {
    const bottom = index === layers.length - 1 ? -1e9 : top - layer.thicknessM;
    profile.push({
      top,
      bottom,
      phiRad: (layer.frictionPhiDeg * Math.PI) / 180,
      cohesionKPa: layer.cohesionKPa,
      unitWeightKNM3: layer.unitWeightKNM3,
    });
    top = bottom;
  });
  return profile;
}

/** Перебор круглоцилиндрических поверхностей по сетке центров (метод горизонтальных сил, слоистый грунт). */
function searchCircularSlip(args: {
  heightM: number;
  angleDeg: number;
  profile: readonly SlopeLayerProfile[];
  surchargeKPa: number;
  groundwaterLevelM: number;
}, opts: SlopeSearchOptions): SlopeSearchResult | null {
  const tanBeta = Math.tan((args.angleDeg * Math.PI) / 180);
  const slopeRunM = args.heightM / tanBeta;
  const surfaceY = (x: number) => {
    if (x <= 0) return args.heightM;
    if (x >= slopeRunM) return 0;
    return args.heightM * (1 - x / slopeRunM);
  };
  const grid = Math.max(2, opts.gridN);
  const xStart = slopeRunM * 0.2;
  const xEnd = slopeRunM + args.heightM;
  const yStart = args.heightM * 0.6;
  const yEnd = args.heightM * 2.6;

  let best: SlopeSearchResult | null = null;
  let circles = 0;

  for (let ix = 0; ix < grid; ix += 1) {
    const cx = xStart + ((xEnd - xStart) * ix) / (grid - 1);
    for (let iy = 0; iy < grid; iy += 1) {
      const cy = yStart + ((yEnd - yStart) * iy) / (grid - 1);
      const toeRadius = Math.hypot(slopeRunM - cx, cy);
      for (const factor of opts.radiusFactors) {
        const radius = toeRadius * factor;
        if (!(radius > 0.2)) continue;
        circles += 1;

        const xMin = cx - radius + 1e-5;
        const xMax = cx + radius - 1e-5;
        const step = (xMax - xMin) / opts.scanSamples;
        let bestStart = -1;
        let bestEnd = -1;
        let bestCount = 0;
        let curStart = -1;
        for (let i = 0; i <= opts.scanSamples; i += 1) {
          const x = xMin + i * step;
          const dx = x - cx;
          const arcY = cy - Math.sqrt(Math.max(0, radius * radius - dx * dx));
          const inside = arcY < surfaceY(x) - 1e-4;
          if (inside) {
            if (curStart < 0) curStart = i;
          } else if (curStart >= 0) {
            if (i - curStart > bestCount) {
              bestCount = i - curStart;
              bestStart = curStart;
              bestEnd = i - 1;
            }
            curStart = -1;
          }
        }
        if (curStart >= 0 && opts.scanSamples + 1 - curStart > bestCount) {
          bestCount = opts.scanSamples + 1 - curStart;
          bestStart = curStart;
          bestEnd = opts.scanSamples;
        }
        if (bestCount < 5) continue;

        const xLeft = xMin + bestStart * step;
        const xRight = xMin + bestEnd * step;
        if (xRight - xLeft < Math.min(0.5, 0.25 * args.heightM)) continue;
        const overlap = Math.min(xRight, slopeRunM) - Math.max(xLeft, 0);
        if (overlap < 0.25 * slopeRunM) continue;

        const sliceWidth = (xRight - xLeft) / opts.slices;
        let numerator = 0;
        let denominator = 0;
        for (let i = 0; i < opts.slices; i += 1) {
          const xm = xLeft + (i + 0.5) * sliceWidth;
          const dx = xm - cx;
          const arcY = cy - Math.sqrt(Math.max(0, radius * radius - dx * dx));
          const groundY = surfaceY(xm);
          if (groundY - arcY <= 1e-5) continue;

          let sliceWeight = 0;
          for (const layer of args.profile) {
            const segTop = Math.min(groundY, layer.top);
            const segBottom = Math.max(arcY, layer.bottom);
            if (segTop > segBottom) sliceWeight += (segTop - segBottom) * layer.unitWeightKNM3 * sliceWidth;
          }
          if (xm <= 0) sliceWeight += args.surchargeKPa * sliceWidth;

          const sinAlpha = -dx / radius;
          const cosAlpha = Math.sqrt(Math.max(0.01, 1 - sinAlpha * sinAlpha));
          const sliceLength = sliceWidth / cosAlpha;
          const baseLayer = args.profile.find(layer => arcY <= layer.top + 1e-9 && arcY > layer.bottom)
            ?? args.profile[args.profile.length - 1];
          const porePressure = args.groundwaterLevelM > arcY
            ? SLOPE_WATER_UNIT_WEIGHT_KNM3 * (args.groundwaterLevelM - arcY)
            : 0;
          const effectiveNormal = Math.max(0, sliceWeight * cosAlpha - porePressure * sliceLength);
          numerator += baseLayer.cohesionKPa * sliceLength + effectiveNormal * Math.tan(baseLayer.phiRad);
          denominator += sliceWeight * sinAlpha;
        }
        if (denominator <= 1e-6) continue;
        const fos = numerator / denominator;
        if (best === null || fos < best.fos) {
          best = { fos, centerX: cx, centerY: cy, radiusM: radius, circles };
        }
      }
    }
  }

  if (best) best.circles = circles;
  return best;
}

/**
 * Устойчивость откоса и дна котлована: минимум коэффициента устойчивости по круглоцилиндрическим
 * поверхностям скольжения (сетка центров, слоистый грунт, нагрузка на бровке и УГВ), допустимая
 * крутизна откоса по глубине и нагрузке, выпор дна при шпунтовом ограждении и высоком УГВ.
 */
export function calculateSlopeStability(args: {
  slopeHeightM: number;
  slopeAngleDeg: number;
  layers: readonly SlopeStabilityLayer[];
  surchargeQKPa: number;
  groundwaterLevelAboveBottomM: number;
  sheetPileEmbedmentBelowBottomM?: number;
  normativeFactor?: number;
}): SlopeStabilityResult {
  pos(args.slopeHeightM, 'Высота откоса H, м');
  if (!Number.isFinite(args.slopeAngleDeg) || args.slopeAngleDeg < 10 || args.slopeAngleDeg > 80) {
    throw new RangeError('Угол откоса к горизонту β должен быть в диапазоне 10…80°.');
  }
  if (args.layers.length === 0) {
    throw new RangeError('Добавьте хотя бы один слой грунта (φ, c, γ).');
  }
  args.layers.forEach((layer, index) => {
    pos(layer.thicknessM, `Слой ${index + 1}: мощность, м`);
    if (!Number.isFinite(layer.frictionPhiDeg) || layer.frictionPhiDeg < 0 || layer.frictionPhiDeg > 45) {
      throw new RangeError(`Слой ${index + 1}: угол внутреннего трения φ должен быть в диапазоне 0…45°.`);
    }
    nonNeg(layer.cohesionKPa, `Слой ${index + 1}: сцепление c, кПа`);
    pos(layer.unitWeightKNM3, `Слой ${index + 1}: удельный вес γ, кН/м³`);
  });
  nonNeg(args.surchargeQKPa, 'Нагрузка на бровке q, кПа');
  nonNeg(args.groundwaterLevelAboveBottomM, 'Уровень грунтовых вод над дном, м');
  const embedmentM = args.sheetPileEmbedmentBelowBottomM ?? 2.5;
  pos(embedmentM, 'Заделка шпунта ниже дна t, м');
  const normative = args.normativeFactor ?? 1.3;
  if (!Number.isFinite(normative) || normative < 1) {
    throw new RangeError('Нормативный коэффициент устойчивости должен быть не меньше 1,0.');
  }

  const H = args.slopeHeightM;
  const betaRad = (args.slopeAngleDeg * Math.PI) / 180;
  const slopeRunM = H / Math.tan(betaRad);
  const profile = buildSlopeProfile(H, args.layers);
  const groundwaterLevelM = args.groundwaterLevelAboveBottomM;

  const searchOptions: SlopeSearchOptions = { gridN: 6, radiusFactors: [0.9, 1.0, 1.15, 1.3], scanSamples: 110, slices: 24 };
  const main = searchCircularSlip({
    heightM: H,
    angleDeg: args.slopeAngleDeg,
    profile,
    surchargeKPa: args.surchargeQKPa,
    groundwaterLevelM,
  }, searchOptions);
  if (!main) {
    throw new RangeError('Не удалось построить поверхность скольжения для заданной геометрии откоса — проверьте высоту и угол.');
  }

  let allowableAngleDeg: number | null = null;
  for (let angle = 5; angle <= 80; angle += 1) {
    const probe = searchCircularSlip({
      heightM: H,
      angleDeg: angle,
      profile,
      surchargeKPa: args.surchargeQKPa,
      groundwaterLevelM,
    }, searchOptions);
    if (probe && probe.fos >= normative - 1e-9) allowableAngleDeg = angle;
  }
  const allowableSlopeRatioM = allowableAngleDeg !== null
    ? 1 / Math.tan((allowableAngleDeg * Math.PI) / 180)
    : null;
  const steepnessPasses = allowableAngleDeg !== null && args.slopeAngleDeg <= allowableAngleDeg + 1.0;
  const actualSlopeRatioM = slopeRunM / H;

  const bottomSampleY = -Math.min(0.1, embedmentM * 0.5);
  const bottomLayer = profile.find(layer => bottomSampleY <= layer.top + 1e-9 && bottomSampleY > layer.bottom)
    ?? profile[profile.length - 1];
  const gammaPrime = Math.max(0.5, bottomLayer.unitWeightKNM3 - SLOPE_WATER_UNIT_WEIGHT_KNM3);
  let bottomHeaveFos: number | null = null;
  let bottomHeavePasses = true;
  let requiredEmbedmentBelowBottomM: number | null = null;
  if (groundwaterLevelM > 1e-9) {
    bottomHeaveFos = (gammaPrime * embedmentM) / (SLOPE_WATER_UNIT_WEIGHT_KNM3 * groundwaterLevelM);
    bottomHeavePasses = bottomHeaveFos >= normative - 1e-9;
    requiredEmbedmentBelowBottomM = (normative * SLOPE_WATER_UNIT_WEIGHT_KNM3 * groundwaterLevelM) / gammaPrime;
  }

  const passesStability = main.fos >= normative - 1e-9;
  const warnings: string[] = [
    'Расчёт оценочный: устойчивость проверена упрощённым методом круглоцилиндрических поверхностей (сетка центров, метод горизонтальных сил); нагрузка на бровке принята равномерно распределённой по поверхности за бровкой в пределах призмы скольжения. Для ответственных откосов уточните расчёт по СП 22.13330 и СП 45.13330 с учётом изысканий.',
  ];
  if (!passesStability) {
    warnings.push(`ОТКОС НЕУСТОЙЧИВ: K_min = ${main.fos.toFixed(2)} < K_н = ${normative.toFixed(2)} при β = ${args.slopeAngleDeg}° и H = ${H.toFixed(1)} м. ${allowableAngleDeg !== null ? `Выположите откос до β ≤ ${allowableAngleDeg}° (заложение m ≥ ${allowableSlopeRatioM!.toFixed(2)}) ` : 'Увеличьте заложение откоса '}или предусмотрите подпорные конструкции.`);
  } else if (main.fos < normative * 1.1) {
    warnings.push(`Запас устойчивости менее 10 % (K_min = ${main.fos.toFixed(2)} при нормативе ${normative.toFixed(2)}) — проверьте водонасыщение грунта и фактические нагрузки на бровке.`);
  }
  if (!steepnessPasses && passesStability) {
    if (allowableAngleDeg !== null && allowableSlopeRatioM !== null) {
      warnings.push(`КРУТИЗНА: угол откоса ${args.slopeAngleDeg}° больше допустимого ${allowableAngleDeg}° при H = ${H.toFixed(1)} м и q = ${args.surchargeQKPa.toFixed(1)} кПа — увеличьте заложение m до ≥ ${allowableSlopeRatioM.toFixed(2)}.`);
    } else {
      warnings.push('КРУТИЗНА: при заданных H, q и грунтах откос неустойчив даже при β = 5° — уменьшите нагрузку на бровке или выположите откос.');
    }
  }
  if (groundwaterLevelM > 1e-9) {
    if (!bottomHeavePasses) {
      warnings.push(`ВЫПОР ДНА: K_вып = γ′·t/(γ_w·h) = ${bottomHeaveFos!.toFixed(2)} < ${normative.toFixed(2)} при УГВ ${groundwaterLevelM.toFixed(1)} м над дном и заделке шпунта ${embedmentM.toFixed(1)} м — увеличьте заделку ниже дна до ≥ ${requiredEmbedmentBelowBottomM!.toFixed(2)} м или понизьте УГВ.`);
    } else {
      warnings.push(`УГВ учтён поровым давлением u = γ_w·(h_гв − y) в основании среза; выпор дна при заделке шпунта t = ${embedmentM.toFixed(1)} м обеспечен (K_вып = ${bottomHeaveFos!.toFixed(2)}).`);
    }
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Коэффициент устойчивости по круглоцилиндрическим поверхностям',
      formula: 'K = Σ [c_i·l_i + (W_i·cosα_i − u_i·l_i)·tgφ_i] / Σ W_i·sinα_i',
      substitution: `Сетка центров: ${main.circles} поверхностей; минимум K_min = ${main.fos.toFixed(2)} при R = ${main.radiusM.toFixed(2)} м, центре (x = ${main.centerX.toFixed(2)}; y = ${main.centerY.toFixed(2)} м), β = ${args.slopeAngleDeg}°`,
      result: `K_min = ${main.fos.toFixed(2)}`,
      clauseRef: 'СП 22.13330',
    },
    {
      stepTitle: 'Проверка устойчивости откоса',
      formula: 'K_min ≥ K_н',
      substitution: `K_min = ${main.fos.toFixed(2)} ≥ K_н = ${normative.toFixed(2)} при H = ${H.toFixed(1)} м и q = ${args.surchargeQKPa.toFixed(1)} кПа`,
      result: passesStability ? 'УСТОЙЧИВ' : 'НЕУСТОЙЧИВ',
      clauseRef: 'СП 22.13330 / СП 45.13330',
    },
    {
      stepTitle: 'Допустимая крутизна откоса по глубине и нагрузке на бровке',
      formula: 'β_доп = max β при K_min(β, H, q) ≥ K_н;  m_доп = ctg β_доп',
      substitution: allowableAngleDeg !== null && allowableSlopeRatioM !== null
        ? `H = ${H.toFixed(1)} м, q = ${args.surchargeQKPa.toFixed(1)} кПа: β_доп = ${allowableAngleDeg}°, m_доп = ${allowableSlopeRatioM.toFixed(2)}; фактически β = ${args.slopeAngleDeg}° (m = ${actualSlopeRatioM.toFixed(2)})`
        : `H = ${H.toFixed(1)} м, q = ${args.surchargeQKPa.toFixed(1)} кПа: устойчивого откоса не найдено при β ≤ 80°`,
      result: allowableAngleDeg !== null
        ? `β ≤ ${allowableAngleDeg}° · ${steepnessPasses ? 'OK' : 'КРУЧЕ'}`
        : 'НЕТ РЕШЕНИЯ',
      clauseRef: 'СП 22.13330 / СП 45.13330',
    },
    bottomHeaveFos !== null
      ? {
        stepTitle: 'Выпор дна котлована при шпунтовом ограждении и УГВ',
        formula: 'K_вып = γ′·t / (γ_w·h_гв)',
        substitution: `K_вып = ${gammaPrime.toFixed(1)}·${embedmentM.toFixed(2)} / (${SLOPE_WATER_UNIT_WEIGHT_KNM3}·${groundwaterLevelM.toFixed(2)}) = ${bottomHeaveFos.toFixed(2)}`,
        result: `${bottomHeaveFos.toFixed(2)} — ${bottomHeavePasses ? 'OK' : 'ВЫПОР ДНА'}`,
        clauseRef: 'СП 22.13330 / СП 45.13330',
      }
      : {
        stepTitle: 'Выпор дна котлована при шпунтовом ограждении и УГВ',
        formula: 'K_вып = γ′·t / (γ_w·h_гв)',
        substitution: 'УГВ на уровне дна (h_гв = 0) — выпор дна не проверяется',
        result: 'не требуется',
        clauseRef: 'СП 45.13330',
      },
  ];

  return {
    minStabilityFactor: main.fos,
    normativeFactor: normative,
    passesStability,
    criticalCenterXM: main.centerX,
    criticalCenterYM: main.centerY,
    criticalRadiusM: main.radiusM,
    circlesChecked: main.circles,
    actualSlopeRatioM,
    allowableAngleDeg,
    allowableSlopeRatioM,
    steepnessPasses,
    bottomHeaveFos,
    bottomHeavePasses,
    requiredEmbedmentBelowBottomM,
    groundwaterLevelAboveBottomM: groundwaterLevelM,
    steps,
    warnings,
  };
}

export type VorTransferUnit = WorkUnitLabel;
