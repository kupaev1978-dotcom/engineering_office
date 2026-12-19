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
    warnings,
    steps: [
      { stepTitle: 'Разбивка ступеней и формула шага (Блонделя)', formula: 'n = ΔH / h;  2h + b ∈ [600; 640] мм', result: `${riserCount} подъёмов (${treadCount} прост.) · ${actualRiserHeightMm.toFixed(1)}×${actualTreadWidthMm} мм · 2h+b = ${blondelSumMm.toFixed(0)} мм` },
      { stepTitle: 'Габариты и наклон марша', formula: 'L_гор = (n−1)·b;  L_накл = √(L_гор² + ΔH_прост²)', result: `Гориз. ${horizontalRunM.toFixed(2)} м · Накл. ${inclinedLengthM.toFixed(2)} м · Угол ${slopeDegrees.toFixed(1)}°` },
      { stepTitle: 'Объём бетона и арматура марша', formula: 'V = B · (L_накл·δ + n · 0.5·h·b)', result: `Бетон ${concreteVolumeM3.toFixed(2)} м³ · Арматура ~${estimatedRebarKg.toFixed(0)} кг` },
      { stepTitle: 'Пандус / съезд (СП 59.13330)', formula: 'L_п = ΔH / (i% / 100)', result: `Длина ${rampLengthM.toFixed(2)} м при ${rSlopePct}% (${rampPassesSlope ? 'норма ≤8%' : 'круто!'}) · Бетон ${rampConcreteVolumeM3.toFixed(2)} м³` },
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

export type VorTransferUnit = WorkUnitLabel;
