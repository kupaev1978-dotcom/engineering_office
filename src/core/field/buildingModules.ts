import type { CalculationStep } from '../calculations/model';

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

// 1. Кровля PRO
export function calculateRoofModule(args: {
  buildingWidthM: number;
  roofLengthM: number;
  pitchDeg: number;
  eaveOverhangM: number;
  rafterStepM: number;
  purlinStepM: number;
  wastePercent?: number;
}) {
  pos(args.buildingWidthM, 'Ширина здания');
  pos(args.roofLengthM, 'Длина кровли');
  nonNeg(args.pitchDeg, 'Угол наклона ската');
  if (args.pitchDeg >= 75) throw new RangeError('Угол наклона должен быть менее 75°.');
  nonNeg(args.eaveOverhangM, 'Свес карниза');
  pos(args.rafterStepM, 'Шаг стропил');
  pos(args.purlinStepM, 'Шаг обрешётки');

  const cosA = Math.cos((args.pitchDeg * Math.PI) / 180);
  const rafterLenM = (args.buildingWidthM / 2 + args.eaveOverhangM) / cosA;
  const twoSlopesAreaM2 = 2 * rafterLenM * args.roofLengthM;
  const waste = 1 + (args.wastePercent ?? 10) / 100;
  const materialOrderAreaM2 = twoSlopesAreaM2 * waste;
  const rafterCountPerSlope = Math.ceil(args.roofLengthM / args.rafterStepM - 1e-9) + 1;
  const totalRaftersCount = 2 * rafterCountPerSlope;
  const totalRafterLinearM = totalRaftersCount * rafterLenM;
  const purlinRowsPerSlope = Math.ceil(rafterLenM / args.purlinStepM - 1e-9) + 1;
  const totalPurlinLinearM = 2 * purlinRowsPerSlope * args.roofLengthM;

  return {
    rafterLenM,
    twoSlopesAreaM2,
    materialOrderAreaM2,
    totalRaftersCount,
    totalRafterLinearM,
    totalPurlinLinearM,
    steps: [
      { stepTitle: 'Длина стропильной ноги (2 ската)', formula: 'L_стр = (B/2 + свес) / cos(α)', result: `${rafterLenM.toFixed(2)} м` },
      { stepTitle: 'Площадь скатов и заказ покрытия', formula: 'S = 2 · L_стр · L_зд;  S_зак = S · (1 + отход)', result: `${twoSlopesAreaM2.toFixed(1)} м² (заказ ${materialOrderAreaM2.toFixed(1)} м²)` },
      { stepTitle: 'Стропила и обрешётка', formula: 'N_стр = 2·(⌈L_зд/шаг⌉ + 1)', result: `${totalRaftersCount} шт (${totalRafterLinearM.toFixed(1)} м), обрешётка ${totalPurlinLinearM.toFixed(1)} м` },
    ] satisfies CalculationStep[],
  };
}

// 2. Фасад PRO
export function calculateFacadeModule(args: {
  grossAreaM2: number;
  openingsM2: number;
  insulationThickMm: number;
  anchorsPerM2?: number;
  glueKgPerM2?: number;
}) {
  pos(args.grossAreaM2, 'Общая площадь фасада');
  nonNeg(args.openingsM2, 'Площадь проёмов');
  pos(args.insulationThickMm, 'Толщина утеплителя');
  const netAreaM2 = Math.max(0, args.grossAreaM2 - args.openingsM2);
  const insulationVolM3 = netAreaM2 * (args.insulationThickMm / 1000);
  const anchorsCount = Math.ceil(netAreaM2 * (args.anchorsPerM2 ?? 6));
  const glueKg = netAreaM2 * (args.glueKgPerM2 ?? 5.5);
  const meshAreaM2 = netAreaM2 * 1.12; // 12% на нахлёст
  return {
    netAreaM2,
    insulationVolM3,
    anchorsCount,
    glueKg,
    meshAreaM2,
    steps: [
      { stepTitle: 'Чистая площадь и объём утеплителя', formula: 'S_ч = S − S_пр;  V = S_ч · t', result: `${netAreaM2.toFixed(1)} м² / ${insulationVolM3.toFixed(2)} м³` },
      { stepTitle: 'Комплектующие СФТК (дюбели, клей, сетка)', formula: 'Дюбели = 6/м², сетка = 1.12·S_ч', result: `${anchorsCount} шт, клей ${glueKg.toFixed(0)} кг, сетка ${meshAreaM2.toFixed(1)} м²` },
    ] satisfies CalculationStep[],
  };
}

// 3. Отделка PRO
export function calculateFinishingModule(args: {
  areaM2: number;
  tileWidthMm: number;
  tileHeightMm: number;
  wastePercent: number;
  paintLitersPerM2?: number;
  paintCoats?: number;
}) {
  pos(args.areaM2, 'Площадь отделки');
  pos(args.tileWidthMm, 'Ширина плитки');
  pos(args.tileHeightMm, 'Высота плитки');
  nonNeg(args.wastePercent, 'Запас на подрезку');
  const oneTileM2 = (args.tileWidthMm / 1000) * (args.tileHeightMm / 1000);
  const tilesCount = Math.ceil((args.areaM2 * (1 + args.wastePercent / 100)) / oneTileM2 - 1e-9);
  const adhesiveKg = args.areaM2 * 4.5;
  const paintLiters = args.areaM2 * (args.paintLitersPerM2 ?? 0.14) * (args.paintCoats ?? 2);
  return {
    tilesCount,
    adhesiveKg,
    paintLiters,
    steps: [
      { stepTitle: 'Потребность в плитке с запасом', formula: 'N = ⌈S · (1 + k_зап) / (a · b)⌉', result: `${tilesCount} шт (клей ~${adhesiveKg.toFixed(0)} кг)` },
      { stepTitle: 'Краска / грунтовка в слоях', formula: 'V_кр = S · расход · слои', result: `${paintLiters.toFixed(1)} л` },
    ] satisfies CalculationStep[],
  };
}

// 4. Инженерные сети (водопровод / воздуховод)
export function calculatePipeDuctModule(args: {
  medium: 'water' | 'air';
  flowRateValue: number; // м³/ч
  diameterMm: number;
}) {
  pos(args.flowRateValue, 'Расход среды (м³/ч)');
  pos(args.diameterMm, 'Внутренний диаметр (мм)');
  const qM3PerS = args.flowRateValue / 3600;
  const dM = args.diameterMm / 1000;
  const areaM2 = (Math.PI * dM * dM) / 4;
  const velocityMS = qM3PerS / areaM2;
  const rho = args.medium === 'water' ? 1000 : 1.2;
  const lambda = args.medium === 'water' ? 0.025 : 0.02;
  const headLossPaPerM = lambda * (1 / dM) * ((rho * velocityMS * velocityMS) / 2);
  const recommendedMaxMS = args.medium === 'water' ? 1.5 : 6.0;
  const passesVelocity = velocityMS <= recommendedMaxMS;

  return {
    velocityMS,
    headLossPaPerM,
    passesVelocity,
    steps: [
      { stepTitle: 'Скорость потока в сечении', formula: 'v = Q / (π·d² / 4)', result: `${velocityMS.toFixed(2)} м/с (рек. ≤ ${recommendedMaxMS} м/с)` },
      { stepTitle: 'Удельные потери давления (Дарси–Вейсбах)', formula: 'Δp/l = λ · (1/d) · (ρ·v² / 2)', result: `${headLossPaPerM.toFixed(1)} Па/м` },
    ] satisfies CalculationStep[],
  };
}

// 5. Электрика (ток и падение напряжения)
export function calculateElectricalLineModule(args: {
  powerKW: number;
  phases: 1 | 3;
  lengthM: number;
  crossSectionMm2: number;
  conductor: 'copper' | 'aluminum';
  cosPhi?: number;
}) {
  pos(args.powerKW, 'Мощность P');
  pos(args.lengthM, 'Длина линии L');
  pos(args.crossSectionMm2, 'Сечение жилы S');
  const cosphi = args.cosPhi ?? 0.92;
  const uLine = args.phases === 3 ? 380 : 220;
  const currentA = args.phases === 3
    ? (args.powerKW * 1000) / (Math.sqrt(3) * uLine * cosphi)
    : (args.powerKW * 1000) / (uLine * cosphi);

  // Удельное сопротивление ρ при нагреве: медь ~0.0225 Ом·мм²/м, алюминий ~0.036
  const rho = args.conductor === 'copper' ? 0.0225 : 0.036;
  const deltaUVolts = args.phases === 3
    ? Math.sqrt(3) * currentA * ((rho * args.lengthM) / args.crossSectionMm2) * cosphi
    : 2 * currentA * ((rho * args.lengthM) / args.crossSectionMm2) * cosphi;
  const voltageDropPct = (deltaUVolts / uLine) * 100;
  const passesDrop = voltageDropPct <= 5.0;

  return {
    currentA,
    deltaUVolts,
    voltageDropPct,
    passesDrop,
    steps: [
      { stepTitle: 'Расчётный ток нагрузки', formula: args.phases === 3 ? 'I = P / (√3 · U · cosφ)' : 'I = P / (U · cosφ)', result: `${currentA.toFixed(1)} А` },
      { stepTitle: 'Потеря напряжения ΔU%', formula: 'ΔU% = (b · I · ρ · L / S) / U · 100%', result: `${voltageDropPct.toFixed(2)}% (допуск ≤ 5.0%)` },
    ] satisfies CalculationStep[],
  };
}

// 6. ТеплоРасчёт — Теплотехнический расчёт по СП 50.13330.2024 и СП 131.13330.2025
export type ThermalHumidityZone = 'dry' | 'normal' | 'wet';
export type ThermalEnclosureType = 'wall' | 'slab-basement' | 'slab-attic' | 'slab-passage' | 'roof';
export type ThermalBuildingCategory = 'cat1-residential' | 'cat1-social10' | 'cat2-public' | 'cat3-industrial';
export type MaterialHatchType = 'concrete' | 'brick' | 'aerated' | 'insulation' | 'wood' | 'plaster' | 'membrane' | 'air';

export interface CityClimateSp131_2025 {
  id: string;
  name: string;
  /** Регион / федеральный субъект для удобного поиска */
  region?: string;
  /** Температура наиболее холодной пятидневки обеспеченностью 0,92, °C (табл. 5.1 СП 131.13330.2025) */
  t5_092C: number;
  /** Продолжительность периода со среднесуточной t <= 8 °C, сут */
  zOt8Days: number;
  /** Средняя температура периода со среднесуточной t <= 8 °C, °C */
  tOt8C: number;
  /** Продолжительность периода со среднесуточной t <= 10 °C, сут */
  zOt10Days: number;
  /** Средняя температура периода со среднесуточной t <= 10 °C, °C */
  tOt10C: number;
  /** Средняя месячная относительная влажность воздуха наиболее холодного месяца, % */
  phiColdMonthPct: number;
  /** Зона влажности по карте Приложения А СП 50.13330.2024 (проверяется инженером по площадке) */
  humidityZone: ThermalHumidityZone;
  /** Средняя месячная температура воздуха I–XII, °C (табл. 7.1 СП 131.13330.2025) */
  monthlyTempC: readonly number[];
  /** Среднее месячное парциальное давление водяного пара I–XII, гПа (табл. 11.1 СП 131.13330.2025; 1 гПа = 100 Па) */
  monthlyVaporHPa: readonly number[];
  /** Среднее годовое парциальное давление водяного пара, гПа (графа «Год» табл. 11.1 СП 131.13330.2025) */
  annualVaporHPa: number;
  /** Примечание для пограничных по карте Приложения А пунктов */
  humidityZoneNote?: string;
}

/** Справочник 80 городов по СП 131.13330.2025 (табл. 5.1, 7.1, 11.1) и карте зон влажности Прил. А СП 50.13330.2024. */
export const SP131_2025_CITIES: readonly CityClimateSp131_2025[] = [
  {
    id: 'msk', name: 'Москва', region: 'Москва и МО', t5_092C: -23, zOt8Days: 202, tOt8C: -1.7, zOt10Days: 220, tOt10C: -0.8, phiColdMonthPct: 82, humidityZone: 'normal',
    monthlyTempC: [-7.0, -6.4, -1.0, 6.5, 13.3, 17.2, 19.2, 17.2, 11.4, 5.4, -0.7, -4.8],
    monthlyVaporHPa: [3.5, 3.4, 4.3, 6.5, 10.0, 13.5, 15.9, 14.7, 11.0, 7.7, 5.3, 4.0],
    annualVaporHPa: 8.3,
  },
  {
    id: 'spb', name: 'Санкт-Петербург', region: 'Санкт-Петербург и ЛО', t5_092C: -23, zOt8Days: 208, tOt8C: -0.8, zOt10Days: 226, tOt10C: 0.0, phiColdMonthPct: 84, humidityZone: 'wet',
    monthlyTempC: [-5.6, -5.5, -1.2, 4.8, 11.4, 16.1, 18.8, 17.0, 11.7, 6.0, 0.6, -3.3],
    monthlyVaporHPa: [3.9, 3.8, 4.5, 5.9, 8.6, 12.2, 15.2, 14.5, 11.2, 8.1, 5.8, 4.5],
    annualVaporHPa: 8.2,
  },
  {
    id: 'aba', name: 'Абакан', region: 'Хакасия', t5_092C: -36, zOt8Days: 220, tOt8C: -7.4, zOt10Days: 237, tOt10C: -6.2, phiColdMonthPct: 79, humidityZone: 'dry',
    monthlyTempC: [-18.2, -15.9, -5.6, 4.3, 11.5, 17.8, 19.8, 17.0, 10.1, 2.1, -7.1, -14.8],
    monthlyVaporHPa: [1.4, 1.7, 3.0, 4.6, 7.0, 12.0, 15.2, 13.6, 8.9, 5.3, 3.0, 1.8],
    annualVaporHPa: 6.5,
  },
  {
    id: 'dyr', name: 'Анадырь', region: 'Чукотка', t5_092C: -38, zOt8Days: 293, tOt8C: -11.0, zOt10Days: 317, tOt10C: -9.5, phiColdMonthPct: 80, humidityZone: 'wet',
    monthlyTempC: [-21.4, -21.8, -19.3, -12.6, -1.8, 6.4, 11.5, 10.3, 4.8, -4.5, -13.0, -19.5],
    monthlyVaporHPa: [1.3, 1.3, 1.5, 2.3, 4.8, 7.6, 10.9, 10.1, 7.1, 4.1, 2.4, 1.6],
    annualVaporHPa: 4.6,
  },
  {
    id: 'arh', name: 'Архангельск', region: 'Архангельская обл.', t5_092C: -33, zOt8Days: 245, tOt8C: -4.1, zOt10Days: 267, tOt10C: -3.1, phiColdMonthPct: 84, humidityZone: 'wet',
    monthlyTempC: [-12.6, -11.2, -5.5, 0.4, 7.2, 13.1, 16.4, 13.4, 8.3, 2.1, -4.4, -9.0],
    monthlyVaporHPa: [2.6, 2.7, 3.5, 4.7, 6.9, 10.4, 13.8, 12.5, 9.6, 6.6, 4.4, 3.2],
    annualVaporHPa: 6.7,
  },
  {
    id: 'asf', name: 'Астрахань', region: 'Астраханская обл.', t5_092C: -19, zOt8Days: 161, tOt8C: -0.3, zOt10Days: 176, tOt10C: 0.5, phiColdMonthPct: 80, humidityZone: 'dry',
    monthlyTempC: [-4.2, -3.8, 2.3, 11.4, 18.3, 23.5, 25.8, 24.3, 17.8, 10.2, 3.3, -1.7],
    monthlyVaporHPa: [4.2, 4.1, 5.4, 8.1, 11.8, 15.4, 17.5, 16.3, 12.8, 9.2, 6.6, 4.9],
    annualVaporHPa: 9.7,
  },
  {
    id: 'bax', name: 'Барнаул', region: 'Алтайский край', t5_092C: -34, zOt8Days: 211, tOt8C: -7.0, zOt10Days: 227, tOt10C: -5.9, phiColdMonthPct: 77, humidityZone: 'dry',
    monthlyTempC: [-16.0, -14.2, -6.5, 4.4, 12.5, 18.0, 19.7, 17.2, 11.0, 3.5, -6.3, -13.0],
    monthlyVaporHPa: [1.7, 1.9, 3.1, 5.3, 7.7, 12.9, 15.9, 13.6, 8.9, 5.9, 3.5, 2.2],
    annualVaporHPa: 6.9,
  },
  {
    id: 'ego', name: 'Белгород', region: 'Белгородская обл.', t5_092C: -22, zOt8Days: 185, tOt8C: -1.3, zOt10Days: 201, tOt10C: -0.5, phiColdMonthPct: 87, humidityZone: 'dry',
    monthlyTempC: [-5.9, -5.3, -0.3, 8.5, 15.1, 18.8, 20.4, 19.6, 13.7, 7.2, 0.3, -3.9],
    monthlyVaporHPa: [3.9, 4.0, 4.9, 7.0, 10.3, 13.7, 15.7, 13.9, 10.7, 8.2, 5.9, 4.5],
    annualVaporHPa: 8.6,
  },
  {
    id: 'bbz', name: 'Биробиджан', region: 'Еврейская АО', t5_092C: -32, zOt8Days: 207, tOt8C: -9.8, zOt10Days: 222, tOt10C: -8.6, phiColdMonthPct: 73, humidityZone: 'normal',
    monthlyTempC: [-22.1, -16.9, -6.6, 4.3, 12.2, 17.8, 21.2, 19.3, 13.0, 3.8, -8.7, -19.9],
    monthlyVaporHPa: [0.9, 1.3, 2.6, 5.1, 9.1, 15.3, 20.3, 18.7, 11.9, 5.4, 2.5, 1.1],
    annualVaporHPa: 7.9,
  },
  {
    id: 'bqs', name: 'Благовещенск', region: 'Амурская обл.', t5_092C: -32, zOt8Days: 208, tOt8C: -10.0, zOt10Days: 222, tOt10C: -8.8, phiColdMonthPct: 71, humidityZone: 'normal',
    monthlyTempC: [-21.8, -16.7, -6.6, 4.5, 12.8, 19.2, 21.9, 19.5, 12.8, 3.0, -9.9, -19.9],
    monthlyVaporHPa: [0.8, 1.2, 2.3, 4.3, 7.8, 14.8, 19.8, 17.6, 10.6, 4.7, 2.1, 1.0],
    annualVaporHPa: 7.3,
  },
  {
    id: 'btk', name: 'Братск', region: 'Иркутская обл.', t5_092C: -38, zOt8Days: 245, tOt8C: -7.9, zOt10Days: 261, tOt10C: -6.8, phiColdMonthPct: 79, humidityZone: 'dry',
    monthlyTempC: [-19.8, -17.1, -8.5, 0.3, 7.2, 14.6, 18.1, 15.5, 8.5, 0.6, -8.7, -16.6],
    monthlyVaporHPa: [1.3, 1.5, 2.5, 3.9, 6.1, 11.3, 14.9, 13.5, 8.5, 5.0, 2.9, 1.7],
    annualVaporHPa: 6.1,
  },
  {
    id: 'bzk', name: 'Брянск', region: 'Брянская обл.', t5_092C: -22, zOt8Days: 196, tOt8C: -1.5, zOt10Days: 214, tOt10C: -0.6, phiColdMonthPct: 83, humidityZone: 'normal',
    monthlyTempC: [-6.6, -6.0, -0.8, 7.2, 13.8, 17.3, 18.7, 17.6, 12.0, 5.9, -0.2, -4.4],
    monthlyVaporHPa: [3.7, 3.7, 4.6, 6.8, 10.2, 13.4, 15.4, 14.2, 10.8, 7.8, 5.6, 4.3],
    annualVaporHPa: 8.4,
  },
  {
    id: 'vnv', name: 'Великий Новгород', region: 'Новгородская обл.', t5_092C: -27, zOt8Days: 208, tOt8C: -1.3, zOt10Days: 228, tOt10C: -0.4, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-6.5, -6.4, -1.7, 4.9, 11.9, 16.1, 18.3, 16.3, 10.9, 5.1, -0.3, -4.4],
    monthlyVaporHPa: [3.9, 3.7, 4.4, 6.3, 9.5, 13.1, 15.8, 14.6, 11.3, 7.9, 5.7, 4.5],
    annualVaporHPa: 8.4,
  },
  {
    id: 'vvo', name: 'Владивосток', region: 'Приморский край', t5_092C: -22, zOt8Days: 195, tOt8C: -3.9, zOt10Days: 217, tOt10C: -2.6, phiColdMonthPct: 59, humidityZone: 'wet',
    monthlyTempC: [-12.3, -8.8, -1.7, 5.0, 9.9, 13.6, 17.9, 19.9, 16.0, 8.9, -0.7, -9.2],
    monthlyVaporHPa: [1.5, 2.0, 3.4, 5.6, 9.0, 13.7, 18.9, 20.3, 14.4, 8.0, 4.0, 2.1],
    annualVaporHPa: 8.6,
  },
  {
    id: 'ogz', name: 'Владикавказ', region: 'Северная Осетия', t5_092C: -15, zOt8Days: 165, tOt8C: 1.1, zOt10Days: 185, tOt10C: 1.9, phiColdMonthPct: 79, humidityZone: 'normal',
    monthlyTempC: [-2.4, -1.5, 3.0, 9.7, 14.4, 18.3, 20.7, 20.3, 15.7, 9.8, 3.8, -0.5],
    monthlyVaporHPa: [4.2, 4.4, 5.8, 8.3, 11.9, 15.1, 17.5, 17.1, 13.6, 9.4, 6.3, 4.7],
    annualVaporHPa: 9.9,
  },
  {
    id: 'vld', name: 'Владимир', region: 'Владимирская обл.', t5_092C: -28, zOt8Days: 205, tOt8C: -2.9, zOt10Days: 223, tOt10C: -1.9, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-8.9, -8.0, -2.5, 5.6, 12.9, 16.7, 18.8, 16.8, 10.9, 4.6, -2.0, -6.6],
    monthlyVaporHPa: [3.3, 3.2, 4.1, 6.4, 10.0, 13.4, 16.1, 14.6, 10.8, 7.5, 5.0, 3.8],
    annualVaporHPa: 8.2,
  },
  {
    id: 'vog', name: 'Волгоград', region: 'Волгоградская обл.', t5_092C: -21, zOt8Days: 173, tOt8C: -1.8, zOt10Days: 187, tOt10C: -1.0, phiColdMonthPct: 83, humidityZone: 'dry',
    monthlyTempC: [-6.3, -6.0, 0.0, 10.1, 17.1, 22.0, 24.3, 23.2, 16.5, 8.6, 1.2, -3.9],
    monthlyVaporHPa: [3.7, 3.7, 4.8, 7.0, 9.8, 12.6, 14.0, 12.7, 10.4, 7.9, 5.7, 4.3],
    annualVaporHPa: 8.1,
  },
  {
    id: 'vgd', name: 'Вологда', region: 'Вологодская обл.', t5_092C: -32, zOt8Days: 224, tOt8C: -3.5, zOt10Days: 242, tOt10C: -2.6, phiColdMonthPct: 83, humidityZone: 'normal',
    monthlyTempC: [-10.7, -9.6, -4.1, 3.4, 10.7, 15.2, 17.5, 15.0, 9.4, 3.2, -3.1, -7.8],
    monthlyVaporHPa: [2.9, 2.9, 3.8, 5.5, 8.4, 12.3, 15.1, 13.5, 10.0, 7.0, 4.7, 3.4],
    annualVaporHPa: 7.5,
  },
  {
    id: 'vkt', name: 'Воркута', region: 'Коми', t5_092C: -40, zOt8Days: 294, tOt8C: -9.1, zOt10Days: 311, tOt10C: -8.1, phiColdMonthPct: 81, humidityZone: 'normal',
    monthlyTempC: [-20.0, -19.5, -14.1, -9.0, -1.6, 7.7, 13.2, 9.8, 4.5, -3.8, -12.7, -16.6],
    monthlyVaporHPa: [2.3, 2.5, 3.4, 4.9, 7.4, 11.4, 14.4, 12.8, 9.6, 6.3, 3.9, 2.9],
    annualVaporHPa: 6.8,
  },
  {
    id: 'voz', name: 'Воронеж', region: 'Воронежская обл.', t5_092C: -23, zOt8Days: 186, tOt8C: -2.0, zOt10Days: 202, tOt10C: -1.1, phiColdMonthPct: 81, humidityZone: 'dry',
    monthlyTempC: [-6.8, -6.4, -1.0, 8.4, 15.2, 18.9, 20.6, 19.5, 13.4, 6.8, 0.1, -4.4],
    monthlyVaporHPa: [3.6, 3.5, 4.6, 6.9, 10.2, 14.0, 15.8, 14.3, 10.9, 7.9, 5.5, 4.1],
    annualVaporHPa: 8.4,
  },
  {
    id: 'grv', name: 'Грозный', region: 'Чеченская Респ.', t5_092C: -17, zOt8Days: 155, tOt8C: 1.2, zOt10Days: 173, tOt10C: 2.0, phiColdMonthPct: 87, humidityZone: 'normal',
    monthlyTempC: [-2.2, -1.3, 4.1, 11.0, 16.8, 21.3, 24.1, 23.4, 18.5, 11.2, 4.7, -0.1],
    monthlyVaporHPa: [4.9, 5.1, 6.6, 9.3, 13.4, 16.9, 19.1, 18.7, 15.2, 10.9, 7.6, 5.6],
    annualVaporHPa: 11.1,
  },
  {
    id: 'dok', name: 'Донецк', region: 'ДНР', t5_092C: -22, zOt8Days: 182, tOt8C: -1.3, zOt10Days: 197, tOt10C: -0.5, phiColdMonthPct: 89, humidityZone: 'dry',
    monthlyTempC: [-5.8, -5.5, 0.0, 8.8, 15.3, 19.0, 21.1, 20.3, 14.4, 7.4, 0.9, -3.7],
    monthlyVaporHPa: [4.3, 4.3, 5.4, 7.7, 10.8, 14.3, 15.7, 14.1, 11.4, 9.0, 6.4, 4.8],
    annualVaporHPa: 9.0,
    humidityZoneNote: 'Зона влажности (сухая, по аналогии с Ростовской обл.) требует уточнения по местной привязке.',
  },
  {
    id: 'ekb', name: 'Екатеринбург', region: 'Свердловская обл.', t5_092C: -30, zOt8Days: 216, tOt8C: -5.1, zOt10Days: 235, tOt10C: -3.9, phiColdMonthPct: 77, humidityZone: 'dry',
    monthlyTempC: [-13.1, -11.2, -3.9, 4.5, 11.7, 16.8, 18.8, 16.1, 10.0, 2.9, -5.6, -10.6],
    monthlyVaporHPa: [2.1, 2.2, 3.2, 5.0, 7.4, 11.8, 14.2, 12.9, 9.1, 5.9, 3.5, 2.4],
    annualVaporHPa: 6.6,
  },
  {
    id: 'els', name: 'Элиста', region: 'Калмыкия', t5_092C: -21, zOt8Days: 167, tOt8C: -0.6, zOt10Days: 182, tOt10C: 0.2, phiColdMonthPct: 87, humidityZone: 'dry',
    monthlyTempC: [-4.6, -4.2, 1.5, 10.3, 16.9, 22.2, 25.0, 24.0, 17.4, 9.8, 2.6, -2.1],
    monthlyVaporHPa: [4.4, 4.3, 5.6, 8.2, 11.1, 13.5, 14.8, 13.8, 11.4, 8.9, 6.6, 5.1],
    annualVaporHPa: 9.0,
  },
  {
    id: 'zpr', name: 'Запорожье', region: 'Запорожская обл.', t5_092C: -18, zOt8Days: 168, tOt8C: 0.3, zOt10Days: 185, tOt10C: 1.1, phiColdMonthPct: 87, humidityZone: 'dry',
    monthlyTempC: [-3.4, -2.8, 2.3, 10.0, 16.6, 20.5, 22.3, 21.9, 16.2, 9.3, 2.6, -1.5],
    monthlyVaporHPa: [4.4, 4.5, 5.7, 8.2, 11.9, 15.5, 17.0, 15.4, 12.1, 9.1, 6.6, 5.1],
    annualVaporHPa: 9.6,
    humidityZoneNote: 'Зона влажности (сухая, степное Приазовье/Приднепровье) требует уточнения по местной привязке.',
  },
  {
    id: 'iwa', name: 'Иваново', region: 'Ивановская обл.', t5_092C: -28, zOt8Days: 210, tOt8C: -3.1, zOt10Days: 229, tOt10C: -2.1, phiColdMonthPct: 86, humidityZone: 'normal',
    monthlyTempC: [-9.5, -8.7, -3.1, 5.1, 12.3, 16.5, 18.7, 16.4, 10.5, 4.3, -2.3, -7.0],
    monthlyVaporHPa: [3.2, 3.2, 4.0, 6.1, 9.4, 12.9, 15.5, 14.0, 10.5, 7.3, 5.0, 3.8],
    annualVaporHPa: 7.9,
  },
  {
    id: 'ijk', name: 'Ижевск', region: 'Удмуртия', t5_092C: -30, zOt8Days: 216, tOt8C: -5.1, zOt10Days: 231, tOt10C: -4.2, phiColdMonthPct: 81, humidityZone: 'normal',
    monthlyTempC: [-12.8, -11.7, -5.0, 3.9, 12.2, 16.8, 18.8, 16.3, 10.3, 3.0, -4.6, -10.2],
    monthlyVaporHPa: [2.4, 2.4, 3.5, 5.6, 8.4, 12.8, 15.2, 13.4, 9.9, 6.6, 4.1, 2.8],
    annualVaporHPa: 7.3,
    humidityZoneNote: 'Пункт вблизи границы зон 2/3 на карте Прил. А: в запас принята нормальная (2) зона.',
  },
  {
    id: 'ikt', name: 'Иркутск', region: 'Иркутская обл.', t5_092C: -33, zOt8Days: 230, tOt8C: -7.1, zOt10Days: 247, tOt10C: -6.0, phiColdMonthPct: 80, humidityZone: 'dry',
    monthlyTempC: [-17.9, -15.0, -6.3, 2.8, 9.9, 15.9, 18.3, 15.9, 9.3, 1.7, -7.7, -15.3],
    monthlyVaporHPa: [1.4, 1.6, 2.6, 4.0, 6.4, 11.4, 15.1, 13.8, 8.8, 5.1, 3.0, 1.8],
    annualVaporHPa: 6.3,
  },
  {
    id: 'jok', name: 'Йошкар-Ола', region: 'Марий Эл', t5_092C: -30, zOt8Days: 211, tOt8C: -4.3, zOt10Days: 228, tOt10C: -3.3, phiColdMonthPct: 82, humidityZone: 'normal',
    monthlyTempC: [-11.1, -10.5, -4.3, 4.7, 12.6, 16.9, 19.1, 16.7, 10.6, 3.9, -3.3, -8.6],
    monthlyVaporHPa: [2.7, 2.7, 3.7, 6.0, 9.1, 13.3, 15.8, 14.1, 10.4, 7.0, 4.5, 3.2],
    annualVaporHPa: 7.7,
  },
  {
    id: 'kzn', name: 'Казань', region: 'Татарстан', t5_092C: -28, zOt8Days: 204, tOt8C: -4.2, zOt10Days: 219, tOt10C: -3.3, phiColdMonthPct: 81, humidityZone: 'normal',
    monthlyTempC: [-10.8, -10.2, -3.9, 5.5, 13.7, 18.1, 20.3, 18.1, 11.8, 4.6, -2.8, -8.2],
    monthlyVaporHPa: [2.7, 2.7, 3.7, 6.0, 8.9, 13.2, 15.6, 14.0, 10.4, 7.1, 4.5, 3.2],
    annualVaporHPa: 7.7,
    humidityZoneNote: 'Пункт вблизи границы зон 2/3 на карте Прил. А: в запас принята нормальная (2) зона.',
  },
  {
    id: 'knd', name: 'Кандалакша', region: 'Мурманская обл.', t5_092C: -30, zOt8Days: 261, tOt8C: -4.1, zOt10Days: 284, tOt10C: -3.0, phiColdMonthPct: 84, humidityZone: 'wet',
    monthlyTempC: [-12.2, -11.5, -6.4, -0.9, 5.1, 11.4, 14.9, 12.3, 7.3, 1.1, -5.2, -8.9],
    monthlyVaporHPa: [2.5, 2.6, 3.3, 4.4, 6.2, 9.3, 12.4, 11.4, 8.8, 6.2, 4.2, 3.2],
    annualVaporHPa: 6.2,
  },
  {
    id: 'goa', name: 'Кызыл-Озек (Горно-Алтайск)', region: 'Республика Алтай', t5_092C: -31, zOt8Days: 212, tOt8C: -5.9, zOt10Days: 231, tOt10C: -4.7, phiColdMonthPct: 78, humidityZone: 'dry',
    monthlyTempC: [-14.1, -12.5, -5.5, 4.5, 11.9, 16.9, 18.7, 16.5, 10.6, 3.7, -5.5, -11.5],
    monthlyVaporHPa: [1.9, 2.1, 3.2, 5.4, 8.4, 13.2, 15.9, 14.1, 9.5, 6.0, 3.5, 2.3],
    annualVaporHPa: 7.1,
  },
  {
    id: 'kgd', name: 'Калининград', region: 'Калининградская обл.', t5_092C: -18, zOt8Days: 184, tOt8C: 1.6, zOt10Days: 209, tOt10C: 2.5, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-1.7, -1.2, 2.0, 7.1, 12.4, 15.9, 18.0, 17.6, 13.1, 8.4, 3.7, 0.2],
    monthlyVaporHPa: [5.0, 5.0, 5.7, 7.3, 10.1, 13.2, 15.5, 15.3, 12.3, 9.5, 7.2, 5.7],
    annualVaporHPa: 9.3,
  },
  {
    id: 'klf', name: 'Калуга', region: 'Калужская обл.', t5_092C: -24, zOt8Days: 204, tOt8C: -2.0, zOt10Days: 223, tOt10C: -1.1, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-7.4, -7.1, -1.8, 6.1, 12.9, 16.5, 18.3, 16.7, 11.0, 5.2, -1.0, -5.3],
    monthlyVaporHPa: [3.6, 3.5, 4.3, 6.3, 9.9, 13.3, 15.7, 14.3, 10.8, 7.7, 5.4, 4.1],
    annualVaporHPa: 8.2,
  },
  {
    id: 'kej', name: 'Кемерово', region: 'Кемеровская обл.', t5_092C: -37, zOt8Days: 225, tOt8C: -7.3, zOt10Days: 242, tOt10C: -6.2, phiColdMonthPct: 76, humidityZone: 'dry',
    monthlyTempC: [-17.4, -15.4, -7.2, 2.6, 10.8, 16.7, 18.9, 16.1, 9.6, 2.2, -7.5, -14.4],
    monthlyVaporHPa: [1.6, 1.8, 3.0, 4.9, 7.4, 12.6, 15.6, 13.7, 9.0, 5.8, 3.3, 2.1],
    annualVaporHPa: 6.7,
  },
  {
    id: 'kvx', name: 'Киров', region: 'Кировская обл.', t5_092C: -31, zOt8Days: 219, tOt8C: -4.5, zOt10Days: 238, tOt10C: -3.5, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-12.2, -10.8, -4.2, 3.9, 11.5, 16.3, 18.7, 15.8, 9.7, 2.6, -4.5, -9.6],
    monthlyVaporHPa: [2.6, 2.6, 3.6, 5.5, 8.3, 12.5, 15.2, 13.6, 10.1, 6.7, 4.3, 3.0],
    annualVaporHPa: 7.3,
  },
  {
    id: 'kxj', name: 'Комсомольск-на-Амуре', region: 'Хабаровский край', t5_092C: -35, zOt8Days: 215, tOt8C: -10.9, zOt10Days: 230, tOt10C: -9.6, phiColdMonthPct: 77, humidityZone: 'normal',
    monthlyTempC: [-24.4, -19.5, -8.7, 2.6, 10.7, 17.2, 20.8, 18.9, 12.6, 3.2, -10.0, -21.6],
    monthlyVaporHPa: [0.9, 1.1, 2.4, 4.9, 8.6, 14.0, 18.5, 17.6, 11.9, 5.9, 2.6, 1.0],
    annualVaporHPa: 7.5,
  },
  {
    id: 'kme', name: 'Кострома', region: 'Костромская обл.', t5_092C: -29, zOt8Days: 213, tOt8C: -3.2, zOt10Days: 231, tOt10C: -2.2, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-9.7, -8.7, -3.0, 4.7, 12.1, 16.2, 18.5, 16.2, 10.4, 4.0, -2.6, -7.2],
    monthlyVaporHPa: [3.1, 3.1, 3.9, 5.8, 9.0, 13.1, 15.7, 14.2, 10.5, 7.3, 4.9, 3.5],
    annualVaporHPa: 7.8,
  },
  {
    id: 'krr', name: 'Краснодар', region: 'Краснодарский край', t5_092C: -15, zOt8Days: 142, tOt8C: 2.9, zOt10Days: 160, tOt10C: 3.5, phiColdMonthPct: 80, humidityZone: 'dry',
    monthlyTempC: [0.1, 1.5, 5.7, 12.3, 17.5, 21.7, 24.2, 23.8, 18.6, 12.2, 6.3, 2.4],
    monthlyVaporHPa: [5.4, 5.4, 6.6, 9.1, 12.9, 16.7, 18.2, 17.3, 14.0, 10.7, 7.9, 6.2],
    annualVaporHPa: 10.9,
    humidityZoneNote: 'Пункт вблизи границы зон 2/3 на карте Прил. А (в ряде источников зона 3 — сухая, либо 2 — нормальная): уточните по участку.',
  },
  {
    id: 'kja', name: 'Красноярск', region: 'Красноярский край', t5_092C: -37, zOt8Days: 230, tOt8C: -6.1, zOt10Days: 248, tOt10C: -5.0, phiColdMonthPct: 74, humidityZone: 'dry',
    monthlyTempC: [-15.7, -13.5, -5.6, 2.7, 9.9, 16.4, 18.6, 15.8, 9.1, 1.8, -7.1, -13.1],
    monthlyVaporHPa: [1.6, 1.8, 2.8, 4.3, 6.7, 11.9, 15.1, 13.5, 8.8, 5.2, 3.0, 1.9],
    annualVaporHPa: 6.4,
  },
  {
    id: 'kro', name: 'Курган', region: 'Курганская обл.', t5_092C: -33, zOt8Days: 209, tOt8C: -7.0, zOt10Days: 224, tOt10C: -5.9, phiColdMonthPct: 79, humidityZone: 'dry',
    monthlyTempC: [-16.0, -14.3, -6.4, 5.0, 12.9, 18.1, 19.6, 17.1, 11.0, 3.5, -6.3, -12.8],
    monthlyVaporHPa: [1.8, 2.0, 3.2, 5.6, 8.2, 12.6, 15.2, 13.6, 9.3, 6.1, 3.5, 2.2],
    annualVaporHPa: 6.9,
  },
  {
    id: 'urs', name: 'Курск', region: 'Курская обл.', t5_092C: -22, zOt8Days: 191, tOt8C: -1.8, zOt10Days: 208, tOt10C: -0.9, phiColdMonthPct: 83, humidityZone: 'normal',
    monthlyTempC: [-6.7, -6.2, -1.0, 7.7, 14.5, 18.0, 19.6, 18.8, 12.9, 6.3, -0.2, -4.5],
    monthlyVaporHPa: [3.7, 3.6, 4.6, 6.7, 9.9, 13.5, 15.3, 13.9, 10.7, 7.9, 5.6, 4.2],
    annualVaporHPa: 8.3,
    humidityZoneNote: 'Пункт вблизи границы зон 2/3 на карте Прил. А: в запас принята нормальная (2) зона.',
  },
  {
    id: 'kyz', name: 'Кызыл', region: 'Тыва', t5_092C: -40, zOt8Days: 213, tOt8C: -13.5, zOt10Days: 230, tOt10C: -11.8, phiColdMonthPct: 78, humidityZone: 'dry',
    monthlyTempC: [-28.9, -23.7, -10.0, 5.1, 12.4, 18.6, 20.4, 17.6, 10.6, 1.0, -12.9, -25.1],
    monthlyVaporHPa: [0.5, 0.8, 2.4, 4.1, 5.9, 10.1, 13.1, 11.9, 7.7, 4.4, 2.1, 0.8],
    annualVaporHPa: 5.3,
  },
  {
    id: 'lpk', name: 'Липецк', region: 'Липецкая обл.', t5_092C: -25, zOt8Days: 194, tOt8C: -2.6, zOt10Days: 210, tOt10C: -1.7, phiColdMonthPct: 86, humidityZone: 'dry',
    monthlyTempC: [-7.9, -7.7, -2.3, 7.3, 14.5, 18.1, 19.8, 18.5, 12.6, 5.9, -0.8, -5.5],
    monthlyVaporHPa: [3.5, 3.4, 4.4, 6.5, 9.8, 13.4, 15.4, 13.7, 10.4, 7.8, 5.4, 4.0],
    annualVaporHPa: 8.1,
  },
  {
    id: 'vsg', name: 'Луганск', region: 'ЛНР', t5_092C: -23, zOt8Days: 173, tOt8C: 0.1, zOt10Days: 191, tOt10C: 0.9, phiColdMonthPct: 84, humidityZone: 'dry',
    monthlyTempC: [-4.6, -4.0, 1.4, 9.9, 16.1, 20.3, 22.2, 21.3, 15.4, 8.5, 1.9, -2.3],
    monthlyVaporHPa: [3.9, 3.9, 5.2, 8.0, 11.4, 14.9, 16.7, 15.0, 11.7, 8.5, 6.0, 4.6],
    annualVaporHPa: 9.2,
    humidityZoneNote: 'Зона влажности (сухая, по аналогии с Ростовской обл.) требует уточнения по местной привязке.',
  },
  {
    id: 'gdx', name: 'Магадан', region: 'Магаданская обл.', t5_092C: -27, zOt8Days: 276, tOt8C: -7.0, zOt10Days: 299, tOt10C: -5.8, phiColdMonthPct: 61, humidityZone: 'wet',
    monthlyTempC: [-16.2, -15.2, -11.2, -4.5, 1.9, 7.8, 11.8, 12.1, 7.5, -1.0, -9.9, -14.7],
    monthlyVaporHPa: [1.3, 1.3, 1.8, 3.2, 5.4, 8.7, 11.9, 11.7, 8.2, 4.1, 2.2, 1.4],
    annualVaporHPa: 5.1,
  },
  {
    id: 'mag', name: 'Магас (Назрань)', region: 'Ингушетия', t5_092C: -14, zOt8Days: 163, tOt8C: 1.5, zOt10Days: 185, tOt10C: 2.4, phiColdMonthPct: 81, humidityZone: 'normal',
    monthlyTempC: [-1.9, -0.5, 3.7, 9.5, 14.7, 19.2, 21.6, 21.6, 16.3, 10.3, 4.1, -0.3],
    monthlyVaporHPa: [4.4, 4.6, 6.0, 8.3, 12.3, 16.0, 17.8, 17.5, 13.9, 9.9, 6.4, 4.9],
    annualVaporHPa: 10.2,
  },
  {
    id: 'mkp', name: 'Майкоп', region: 'Адыгея', t5_092C: -15, zOt8Days: 143, tOt8C: 2.7, zOt10Days: 164, tOt10C: 3.6, phiColdMonthPct: 77, humidityZone: 'normal',
    monthlyTempC: [0.0, 1.1, 5.6, 11.8, 16.5, 20.4, 23.0, 22.7, 17.9, 11.8, 6.2, 2.1],
    monthlyVaporHPa: [5.1, 5.1, 6.3, 8.9, 12.9, 16.5, 18.0, 17.4, 14.1, 10.5, 7.4, 5.7],
    annualVaporHPa: 10.7,
  },
  {
    id: 'mcx', name: 'Махачкала', region: 'Дагестан', t5_092C: -16, zOt8Days: 146, tOt8C: 2.4, zOt10Days: 165, tOt10C: 3.2, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [0.8, 1.2, 4.7, 10.4, 16.5, 22.0, 24.9, 24.6, 20.2, 13.8, 7.7, 3.1],
    monthlyVaporHPa: [5.7, 5.8, 7.1, 9.8, 14.0, 18.3, 21.4, 21.6, 17.4, 12.7, 8.8, 6.6],
    annualVaporHPa: 12.4,
    humidityZoneNote: 'Прикаспийский пункт на границе зон 2/3 на карте Прил. А: в запас принята нормальная (2) зона.',
  },
  {
    id: 'mjz', name: 'Мирный', region: 'Саха (Якутия)', t5_092C: -48, zOt8Days: 260, tOt8C: -15.1, zOt10Days: 272, tOt10C: -14.1, phiColdMonthPct: 77, humidityZone: 'dry',
    monthlyTempC: [-30.6, -26.5, -15.7, -5.0, 5.0, 14.4, 17.3, 13.6, 5.1, -6.6, -21.8, -29.4],
    monthlyVaporHPa: [0.5, 0.7, 1.5, 2.8, 5.1, 9.6, 12.4, 10.9, 6.4, 3.4, 1.2, 0.6],
    annualVaporHPa: 4.6,
  },
  {
    id: 'mmk', name: 'Мурманск', region: 'Мурманская обл.', t5_092C: -28, zOt8Days: 271, tOt8C: -3.0, zOt10Days: 298, tOt10C: -1.9, phiColdMonthPct: 84, humidityZone: 'wet',
    monthlyTempC: [-10.3, -9.7, -5.3, -0.6, 4.3, 9.5, 13.2, 11.3, 7.2, 1.3, -4.6, -7.6],
    monthlyVaporHPa: [2.7, 2.8, 3.4, 4.4, 5.8, 8.2, 11.0, 10.6, 8.4, 5.9, 4.1, 3.2],
    annualVaporHPa: 5.9,
  },
  {
    id: 'nal', name: 'Нальчик', region: 'Кабардино-Балкария', t5_092C: -17, zOt8Days: 160, tOt8C: 1.0, zOt10Days: 178, tOt10C: 1.8, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-2.5, -1.7, 3.3, 10.4, 15.6, 19.9, 22.5, 22.0, 17.1, 10.5, 4.1, -0.5],
    monthlyVaporHPa: [4.7, 4.8, 6.3, 8.7, 12.9, 16.1, 18.0, 17.6, 14.3, 10.4, 6.9, 5.2],
    annualVaporHPa: 10.5,
  },
  {
    id: 'nnm', name: 'Нарьян-Мар', region: 'НАО', t5_092C: -38, zOt8Days: 282, tOt8C: -7.0, zOt10Days: 305, tOt10C: -5.8, phiColdMonthPct: 80, humidityZone: 'wet',
    monthlyTempC: [-17.5, -16.4, -10.8, -5.9, 1.0, 8.7, 13.6, 10.8, 6.1, -1.1, -9.0, -13.1],
    monthlyVaporHPa: [1.8, 1.9, 2.6, 3.5, 5.2, 8.3, 11.6, 10.7, 8.2, 5.4, 3.3, 2.4],
    annualVaporHPa: 5.4,
  },
  {
    id: 'nnv', name: 'Нижний Новгород', region: 'Нижегородская обл.', t5_092C: -26, zOt8Days: 205, tOt8C: -3.2, zOt10Days: 221, tOt10C: -2.4, phiColdMonthPct: 83, humidityZone: 'normal',
    monthlyTempC: [-9.4, -8.5, -2.6, 5.8, 13.2, 17.2, 19.4, 17.2, 11.2, 4.4, -2.4, -7.0],
    monthlyVaporHPa: [3.1, 3.0, 3.9, 5.9, 9.1, 13.1, 15.6, 14.2, 10.5, 7.2, 4.8, 3.5],
    annualVaporHPa: 7.8,
  },
  {
    id: 'nsk', name: 'Новосибирск', region: 'Новосибирская обл.', t5_092C: -36, zOt8Days: 220, tOt8C: -7.4, zOt10Days: 236, tOt10C: -6.2, phiColdMonthPct: 77, humidityZone: 'dry',
    monthlyTempC: [-17.1, -15.3, -7.6, 3.0, 11.4, 17.3, 19.3, 16.5, 10.3, 2.8, -7.0, -14.0],
    monthlyVaporHPa: [1.6, 1.8, 3.0, 5.1, 7.4, 12.4, 15.6, 13.5, 9.0, 5.9, 3.4, 2.1],
    annualVaporHPa: 6.7,
  },
  {
    id: 'noo', name: 'Новороссийск', region: 'Краснодарский край', t5_092C: -10, zOt8Days: 117, tOt8C: 5.2, zOt10Days: 146, tOt10C: 5.9, phiColdMonthPct: 73, humidityZone: 'wet',
    monthlyTempC: [3.8, 4.2, 6.9, 11.9, 16.8, 21.6, 24.7, 25.0, 20.2, 14.5, 9.5, 6.0],
    monthlyVaporHPa: [6.4, 6.2, 7.2, 9.4, 13.7, 17.8, 19.6, 18.6, 15.2, 11.9, 8.8, 7.1],
    annualVaporHPa: 11.8,
    humidityZoneNote: 'Пункт на самой границе зон 1/2 на карте Прил. А: в запас принята влажная (1) зона.',
  },
  {
    id: 'nsr', name: 'Норильск', region: 'Красноярский край', t5_092C: -46, zOt8Days: 292, tOt8C: -13.0, zOt10Days: 309, tOt10C: -11.8, phiColdMonthPct: 78, humidityZone: 'dry',
    monthlyTempC: [-25.2, -24.3, -18.9, -11.8, -3.5, 7.2, 13.2, 10.7, 3.9, -7.4, -19.2, -22.5],
    monthlyVaporHPa: [1.0, 1.0, 1.3, 1.9, 3.4, 6.1, 8.3, 8.4, 6.7, 3.7, 1.8, 1.2],
    annualVaporHPa: 3.7,
    humidityZoneNote: 'Заполярный пункт вблизи петли границ 2/3 на карте Прил. А: уточните привязку по участку.',
  },
  {
    id: 'oms', name: 'Омск', region: 'Омская обл.', t5_092C: -34, zOt8Days: 212, tOt8C: -7.6, zOt10Days: 229, tOt10C: -6.4, phiColdMonthPct: 79, humidityZone: 'dry',
    monthlyTempC: [-16.9, -15.3, -7.2, 4.3, 12.4, 17.9, 19.5, 16.8, 10.6, 3.1, -7.2, -13.8],
    monthlyVaporHPa: [1.6, 1.8, 3.0, 5.4, 7.5, 12.1, 15.0, 13.2, 8.8, 5.9, 3.4, 2.1],
    annualVaporHPa: 6.7,
  },
  {
    id: 'ren', name: 'Оренбург', region: 'Оренбургская обл.', t5_092C: -29, zOt8Days: 192, tOt8C: -5.6, zOt10Days: 205, tOt10C: -4.7, phiColdMonthPct: 78, humidityZone: 'dry',
    monthlyTempC: [-12.5, -12.0, -5.1, 7.4, 15.8, 20.5, 22.5, 20.7, 14.1, 5.6, -2.9, -9.4],
    monthlyVaporHPa: [2.4, 2.4, 3.7, 6.4, 9.0, 12.5, 14.3, 12.5, 9.1, 6.5, 4.4, 2.9],
    annualVaporHPa: 7.2,
  },
  {
    id: 'oel', name: 'Орёл', region: 'Орловская обл.', t5_092C: -20, zOt8Days: 195, tOt8C: -1.8, zOt10Days: 213, tOt10C: -0.9, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-7.1, -6.6, -1.4, 7.1, 13.9, 17.6, 19.2, 18.0, 12.2, 6.0, -0.1, -4.7],
    monthlyVaporHPa: [3.7, 3.7, 4.5, 6.7, 10.4, 13.8, 16.2, 14.5, 11.0, 8.0, 5.7, 4.2],
    annualVaporHPa: 8.5,
  },
  {
    id: 'pez', name: 'Пенза', region: 'Пензенская обл.', t5_092C: -26, zOt8Days: 197, tOt8C: -3.6, zOt10Days: 211, tOt10C: -2.7, phiColdMonthPct: 82, humidityZone: 'dry',
    monthlyTempC: [-9.3, -9.3, -3.4, 6.8, 14.6, 18.4, 20.3, 18.6, 12.6, 5.4, -1.7, -6.9],
    monthlyVaporHPa: [3.1, 3.0, 4.0, 6.5, 9.7, 13.6, 15.7, 14.2, 10.4, 7.4, 5.0, 3.5],
    annualVaporHPa: 8.0,
  },
  {
    id: 'prm', name: 'Пермь', region: 'Пермский край', t5_092C: -32, zOt8Days: 221, tOt8C: -5.0, zOt10Days: 239, tOt10C: -4.0, phiColdMonthPct: 80, humidityZone: 'normal',
    monthlyTempC: [-13.0, -11.6, -4.4, 3.7, 11.1, 16.1, 18.4, 15.5, 9.6, 2.6, -5.4, -10.6],
    monthlyVaporHPa: [2.3, 2.4, 3.4, 5.2, 7.9, 12.3, 14.8, 13.3, 9.7, 6.3, 3.8, 2.7],
    annualVaporHPa: 7.0,
  },
  {
    id: 'pes', name: 'Петрозаводск', region: 'Карелия', t5_092C: -29, zOt8Days: 232, tOt8C: -2.6, zOt10Days: 252, tOt10C: -1.7, phiColdMonthPct: 86, humidityZone: 'wet',
    monthlyTempC: [-9.3, -8.7, -3.7, 2.1, 8.8, 14.0, 16.9, 14.6, 9.4, 3.5, -2.1, -6.4],
    monthlyVaporHPa: [3.2, 3.1, 3.9, 5.1, 7.5, 11.2, 14.4, 13.3, 10.1, 7.2, 5.0, 3.8],
    annualVaporHPa: 7.3,
  },
  {
    id: 'pkc', name: 'Петропавловск-Камчатский', region: 'Камчатский край', t5_092C: -16, zOt8Days: 250, tOt8C: -1.5, zOt10Days: 276, tOt10C: -0.5, phiColdMonthPct: 67, humidityZone: 'wet',
    monthlyTempC: [-6.7, -6.2, -3.7, 0.3, 4.6, 9.5, 13.0, 13.6, 10.5, 5.3, -0.6, -5.0],
    monthlyVaporHPa: [2.7, 2.7, 3.3, 4.4, 6.2, 9.2, 12.3, 12.7, 9.9, 6.5, 4.2, 3.1],
    annualVaporHPa: 6.4,
  },
  {
    id: 'pkv', name: 'Псков', region: 'Псковская обл.', t5_092C: -24, zOt8Days: 205, tOt8C: -0.8, zOt10Days: 225, tOt10C: 0.1, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-5.4, -5.4, -1.0, 5.7, 12.2, 16.2, 18.2, 16.5, 11.2, 5.7, 0.6, -3.4],
    monthlyVaporHPa: [4.1, 3.9, 4.7, 6.4, 9.3, 12.8, 15.2, 14.5, 11.1, 8.2, 6.0, 4.6],
    annualVaporHPa: 8.4,
  },
  {
    id: 'rov', name: 'Ростов-на-Дону', region: 'Ростовская обл.', t5_092C: -18, zOt8Days: 164, tOt8C: 0.3, zOt10Days: 180, tOt10C: 1.1, phiColdMonthPct: 82, humidityZone: 'dry',
    monthlyTempC: [-3.5, -2.8, 2.4, 10.9, 17.2, 21.4, 23.5, 22.8, 16.9, 9.6, 3.4, -0.8],
    monthlyVaporHPa: [4.6, 4.5, 5.6, 8.2, 11.8, 15.1, 16.6, 15.2, 12.0, 9.1, 6.8, 5.3],
    annualVaporHPa: 9.6,
  },
  {
    id: 'rya', name: 'Рязань', region: 'Рязанская обл.', t5_092C: -24, zOt8Days: 200, tOt8C: -2.6, zOt10Days: 217, tOt10C: -1.7, phiColdMonthPct: 82, humidityZone: 'normal',
    monthlyTempC: [-8.1, -7.7, -2.3, 6.5, 13.8, 17.3, 19.2, 17.6, 11.8, 5.2, -1.3, -5.8],
    monthlyVaporHPa: [3.3, 3.3, 4.2, 6.4, 9.6, 13.4, 15.6, 14.3, 10.6, 7.6, 5.2, 3.8],
    annualVaporHPa: 8.1,
  },
  {
    id: 'sly', name: 'Салехард', region: 'ЯНАО', t5_092C: -42, zOt8Days: 280, tOt8C: -11.0, zOt10Days: 297, tOt10C: -9.8, phiColdMonthPct: 80, humidityZone: 'normal',
    monthlyTempC: [-23.7, -22.5, -14.8, -8.2, -0.3, 9.5, 14.7, 11.5, 5.6, -3.2, -14.9, -20.0],
    monthlyVaporHPa: [1.1, 1.2, 2.0, 3.0, 4.9, 8.6, 12.1, 10.7, 7.6, 4.6, 2.1, 1.4],
    annualVaporHPa: 4.9,
  },
  {
    id: 'sam', name: 'Самара', region: 'Самарская обл.', t5_092C: -27, zOt8Days: 193, tOt8C: -4.2, zOt10Days: 206, tOt10C: -3.4, phiColdMonthPct: 84, humidityZone: 'dry',
    monthlyTempC: [-10.5, -9.9, -3.5, 7.2, 15.4, 19.5, 21.5, 19.6, 13.4, 5.7, -2.0, -7.9],
    monthlyVaporHPa: [2.9, 2.8, 4.0, 6.2, 9.2, 13.3, 15.5, 14.1, 10.3, 7.2, 4.9, 3.3],
    annualVaporHPa: 7.8,
  },
  {
    id: 'skx', name: 'Саранск', region: 'Мордовия', t5_092C: -27, zOt8Days: 202, tOt8C: -3.8, zOt10Days: 217, tOt10C: -2.9, phiColdMonthPct: 84, humidityZone: 'dry',
    monthlyTempC: [-9.6, -9.6, -4.0, 5.8, 13.7, 17.5, 19.6, 17.9, 11.8, 4.8, -2.3, -7.4],
    monthlyVaporHPa: [3.0, 3.0, 3.9, 6.4, 9.5, 13.5, 15.6, 14.1, 10.5, 7.4, 4.9, 3.5],
    annualVaporHPa: 7.9,
  },
  {
    id: 'rtw', name: 'Саратов', region: 'Саратовская обл.', t5_092C: -23, zOt8Days: 187, tOt8C: -3.5, zOt10Days: 202, tOt10C: -2.5, phiColdMonthPct: 80, humidityZone: 'dry',
    monthlyTempC: [-7.7, -7.6, -2.4, 8.4, 15.9, 20.3, 22.3, 20.7, 14.2, 7.1, -1.1, -6.0],
    monthlyVaporHPa: [3.3, 3.2, 4.1, 6.8, 9.3, 13.2, 14.9, 13.6, 10.2, 7.6, 5.0, 3.6],
    annualVaporHPa: 7.9,
  },
  {
    id: 'svs', name: 'Севастополь', region: 'Севастополь / Крым', t5_092C: -7, zOt8Days: 132, tOt8C: 4.9, zOt10Days: 160, tOt10C: 5.6, phiColdMonthPct: 78, humidityZone: 'normal',
    monthlyTempC: [3.8, 4.2, 7.1, 10.9, 16.3, 21.4, 24.4, 24.4, 19.4, 14.4, 9.6, 5.6],
    monthlyVaporHPa: [6.5, 6.4, 7.2, 9.3, 13.4, 17.9, 20.5, 20.1, 15.9, 12.4, 9.3, 7.4],
    annualVaporHPa: 12.2,
    humidityZoneNote: 'Зона влажности (нормальная / прибрежная влажная) требует уточнения по участку.',
  },
  {
    id: 'sip', name: 'Симферополь', region: 'Республика Крым', t5_092C: -13, zOt8Days: 153, tOt8C: 2.8, zOt10Days: 174, tOt10C: 3.5, phiColdMonthPct: 83, humidityZone: 'normal',
    monthlyTempC: [0.2, 0.8, 4.2, 10.2, 15.4, 19.8, 22.4, 22.1, 17.1, 11.3, 6.2, 2.4],
    monthlyVaporHPa: [5.6, 5.6, 6.3, 8.2, 11.7, 15.1, 16.6, 16.0, 13.1, 10.3, 8.0, 6.5],
    annualVaporHPa: 10.3,
    humidityZoneNote: 'Зона влажности (нормальная / сухая для степного Крыма) требует уточнения по участку.',
  },
  {
    id: 'lnx', name: 'Смоленск', region: 'Смоленская обл.', t5_092C: -23, zOt8Days: 206, tOt8C: -1.4, zOt10Days: 224, tOt10C: -0.6, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-6.7, -6.1, -1.4, 6.1, 12.6, 16.1, 17.7, 16.4, 10.9, 5.2, -0.4, -4.5],
    monthlyVaporHPa: [3.7, 3.7, 4.5, 6.5, 9.9, 13.4, 15.4, 14.4, 10.9, 7.8, 5.7, 4.3],
    annualVaporHPa: 8.4,
  },
  {
    id: 'aer', name: 'Сочи', region: 'Краснодарский край', t5_092C: -2, zOt8Days: 85, tOt8C: 6.6, zOt10Days: 124, tOt10C: 7.3, phiColdMonthPct: 74, humidityZone: 'wet',
    monthlyTempC: [6.1, 6.5, 8.3, 12.2, 16.3, 20.5, 23.3, 23.8, 20.1, 15.8, 11.3, 8.1],
    monthlyVaporHPa: [6.9, 6.8, 7.8, 10.2, 14.4, 19.1, 22.6, 22.9, 17.9, 13.6, 9.7, 7.7],
    annualVaporHPa: 13.3,
    humidityZoneNote: 'Черноморское побережье (узкая прибрежная полоса зоны 1 на карте Прил. А); при удалении в горы/предгорья зона может меняться.',
  },
  {
    id: 'stw', name: 'Ставрополь', region: 'Ставропольский край', t5_092C: -18, zOt8Days: 165, tOt8C: 0.8, zOt10Days: 183, tOt10C: 1.6, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-2.7, -1.9, 2.5, 9.8, 15.2, 19.6, 22.5, 22.0, 16.6, 10.0, 3.7, -0.4],
    monthlyVaporHPa: [4.5, 4.6, 5.7, 8.0, 11.4, 14.3, 15.4, 14.6, 12.1, 9.3, 6.7, 5.2],
    annualVaporHPa: 9.3,
    humidityZoneNote: 'Пункт вблизи границы зон 2/3 на карте Прил. А: в запас принята нормальная (2) зона (проверьте по участку).',
  },
  {
    id: 'sgc', name: 'Сургут', region: 'ХМАО — Югра', t5_092C: -42, zOt8Days: 250, tOt8C: -8.8, zOt10Days: 266, tOt10C: -7.8, phiColdMonthPct: 79, humidityZone: 'normal',
    monthlyTempC: [-20.6, -18.4, -9.4, -1.9, 6.0, 14.6, 18.1, 14.5, 7.8, -0.5, -11.4, -17.4],
    monthlyVaporHPa: [1.2, 1.3, 1.9, 3.9, 6.0, 10.5, 13.6, 12.7, 8.9, 5.0, 2.4, 1.4],
    annualVaporHPa: 5.7,
  },
  {
    id: 'scw', name: 'Сыктывкар', region: 'Коми', t5_092C: -35, zOt8Days: 239, tOt8C: -5.1, zOt10Days: 260, tOt10C: -4.0, phiColdMonthPct: 82, humidityZone: 'normal',
    monthlyTempC: [-14.3, -12.4, -5.3, 1.8, 8.8, 14.6, 17.5, 13.9, 8.1, 1.3, -6.3, -11.1],
    monthlyVaporHPa: [2.2, 2.4, 3.4, 4.8, 7.3, 11.4, 14.4, 12.7, 9.4, 6.2, 3.8, 2.7],
    annualVaporHPa: 6.7,
  },
  {
    id: 'tbw', name: 'Тамбов', region: 'Тамбовская обл.', t5_092C: -25, zOt8Days: 193, tOt8C: -2.8, zOt10Days: 209, tOt10C: -1.9, phiColdMonthPct: 82, humidityZone: 'dry',
    monthlyTempC: [-8.1, -7.8, -2.4, 7.5, 14.8, 18.5, 20.3, 18.8, 12.8, 5.9, -0.9, -5.8],
    monthlyVaporHPa: [3.3, 3.3, 4.3, 6.8, 9.9, 13.7, 15.6, 14.2, 10.7, 7.7, 5.3, 3.8],
    annualVaporHPa: 8.2,
  },
  {
    id: 'tvr', name: 'Тверь', region: 'Тверская обл.', t5_092C: -26, zOt8Days: 208, tOt8C: -2.2, zOt10Days: 228, tOt10C: -1.2, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-8.0, -7.4, -1.9, 5.5, 12.4, 16.5, 18.5, 16.5, 10.7, 4.8, -1.2, -5.6],
    monthlyVaporHPa: [3.6, 3.5, 4.2, 6.1, 9.4, 12.6, 15.3, 14.0, 10.7, 7.6, 5.3, 4.1],
    annualVaporHPa: 8.0,
  },
  {
    id: 'tof', name: 'Томск', region: 'Томская обл.', t5_092C: -37, zOt8Days: 230, tOt8C: -7.3, zOt10Days: 247, tOt10C: -6.2, phiColdMonthPct: 78, humidityZone: 'normal',
    monthlyTempC: [-17.6, -15.2, -7.0, 2.0, 9.9, 16.3, 18.6, 15.6, 9.2, 1.5, -8.3, -14.9],
    monthlyVaporHPa: [1.6, 1.8, 2.9, 4.6, 7.3, 12.6, 15.9, 13.8, 9.1, 5.7, 3.2, 2.0],
    annualVaporHPa: 6.7,
    humidityZoneNote: 'Пункт на границе зон 2/3 на карте Прил. А: в запас принята нормальная (2) зона.',
  },
  {
    id: 'tya', name: 'Тула', region: 'Тульская обл.', t5_092C: -24, zOt8Days: 201, tOt8C: -2.2, zOt10Days: 219, tOt10C: -1.2, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-7.6, -7.2, -1.9, 6.3, 13.4, 17.1, 18.9, 17.2, 11.4, 5.4, -1.0, -5.4],
    monthlyVaporHPa: [3.5, 3.4, 4.3, 6.4, 9.8, 13.3, 15.8, 14.2, 10.7, 7.7, 5.3, 4.0],
    annualVaporHPa: 8.2,
  },
  {
    id: 'tjm', name: 'Тюмень', region: 'Тюменская обл.', t5_092C: -33, zOt8Days: 218, tOt8C: -6.4, zOt10Days: 237, tOt10C: -5.2, phiColdMonthPct: 78, humidityZone: 'dry',
    monthlyTempC: [-15.6, -13.5, -5.3, 4.1, 11.4, 16.8, 18.6, 15.9, 9.7, 2.6, -6.8, -12.7],
    monthlyVaporHPa: [1.8, 2.0, 3.1, 5.1, 7.6, 12.3, 15.2, 13.7, 9.3, 5.9, 3.4, 2.2],
    annualVaporHPa: 6.8,
  },
  {
    id: 'uud', name: 'Улан-Удэ', region: 'Бурятия', t5_092C: -34, zOt8Days: 228, tOt8C: -9.6, zOt10Days: 243, tOt10C: -8.5, phiColdMonthPct: 76, humidityZone: 'dry',
    monthlyTempC: [-23.3, -18.4, -7.4, 2.7, 10.4, 17.3, 19.8, 17.2, 9.7, 0.4, -10.3, -19.3],
    monthlyVaporHPa: [0.8, 1.2, 2.4, 3.7, 5.8, 10.4, 14.0, 12.9, 7.9, 4.3, 2.3, 1.2],
    annualVaporHPa: 5.6,
  },
  {
    id: 'uly', name: 'Ульяновск', region: 'Ульяновская обл.', t5_092C: -29, zOt8Days: 201, tOt8C: -4.3, zOt10Days: 216, tOt10C: -3.4, phiColdMonthPct: 84, humidityZone: 'dry',
    monthlyTempC: [-10.5, -10.7, -4.3, 5.9, 14.1, 18.2, 20.1, 18.0, 12.1, 4.8, -2.5, -8.1],
    monthlyVaporHPa: [2.8, 2.7, 3.8, 6.2, 9.2, 13.5, 15.6, 14.0, 10.5, 7.2, 4.8, 3.3],
    annualVaporHPa: 7.8,
  },
  {
    id: 'ufa', name: 'Уфа', region: 'Башкортостан', t5_092C: -31, zOt8Days: 206, tOt8C: -5.4, zOt10Days: 220, tOt10C: -4.4, phiColdMonthPct: 79, humidityZone: 'dry',
    monthlyTempC: [-12.9, -12.0, -5.0, 5.5, 13.5, 17.8, 19.7, 17.4, 11.4, 4.2, -3.9, -10.3],
    monthlyVaporHPa: [2.3, 2.4, 3.5, 6.0, 8.9, 13.3, 15.7, 14.1, 10.1, 6.6, 4.1, 2.7],
    annualVaporHPa: 7.5,
  },
  {
    id: 'khv', name: 'Хабаровск', region: 'Хабаровский край', t5_092C: -29, zOt8Days: 203, tOt8C: -8.9, zOt10Days: 217, tOt10C: -7.7, phiColdMonthPct: 71, humidityZone: 'normal',
    monthlyTempC: [-19.9, -15.6, -6.2, 4.6, 12.5, 18.0, 21.5, 19.8, 13.8, 5.0, -7.0, -17.4],
    monthlyVaporHPa: [1.0, 1.3, 2.5, 4.8, 8.5, 14.6, 19.6, 18.5, 11.8, 5.6, 2.6, 1.2],
    annualVaporHPa: 7.7,
  },
  {
    id: 'hma', name: 'Ханты-Мансийск', region: 'ХМАО — Югра', t5_092C: -40, zOt8Days: 246, tOt8C: -8.1, zOt10Days: 262, tOt10C: -7.1, phiColdMonthPct: 80, humidityZone: 'normal',
    monthlyTempC: [-19.6, -17.4, -8.2, -0.6, 7.5, 15.0, 18.1, 14.5, 7.9, 0.1, -10.4, -16.3],
    monthlyVaporHPa: [1.5, 1.7, 2.9, 4.4, 6.9, 11.6, 14.7, 13.0, 8.8, 5.5, 2.9, 1.9],
    annualVaporHPa: 6.3,
  },
  {
    id: 'khe', name: 'Херсон', region: 'Херсонская обл.', t5_092C: -16, zOt8Days: 161, tOt8C: 1.5, zOt10Days: 180, tOt10C: 2.3, phiColdMonthPct: 87, humidityZone: 'dry',
    monthlyTempC: [-1.8, -0.9, 3.7, 10.2, 16.4, 20.7, 22.9, 22.5, 17.1, 10.5, 4.3, 0.3],
    monthlyVaporHPa: [4.8, 4.9, 6.1, 8.8, 12.8, 16.4, 17.8, 16.7, 13.5, 10.1, 7.3, 5.7],
    annualVaporHPa: 10.4,
    humidityZoneNote: 'Зона влажности (сухая, степное Причерноморье) требует уточнения по местной привязке.',
  },
  {
    id: 'csy', name: 'Чебоксары', region: 'Чувашия', t5_092C: -29, zOt8Days: 207, tOt8C: -4.1, zOt10Days: 224, tOt10C: -3.1, phiColdMonthPct: 84, humidityZone: 'normal',
    monthlyTempC: [-10.7, -9.9, -4.1, 4.8, 13.0, 17.3, 19.6, 17.4, 11.2, 4.3, -3.0, -8.2],
    monthlyVaporHPa: [2.8, 2.8, 3.7, 5.9, 8.9, 13.0, 15.4, 13.9, 10.4, 7.1, 4.6, 3.3],
    annualVaporHPa: 7.7,
  },
  {
    id: 'cek', name: 'Челябинск', region: 'Челябинская обл.', t5_092C: -31, zOt8Days: 209, tOt8C: -6.2, zOt10Days: 225, tOt10C: -5.1, phiColdMonthPct: 79, humidityZone: 'dry',
    monthlyTempC: [-14.6, -13.0, -5.6, 4.8, 12.7, 17.8, 19.5, 17.1, 11.1, 3.7, -5.4, -11.7],
    monthlyVaporHPa: [2.0, 2.1, 3.3, 5.6, 8.6, 12.8, 15.0, 13.9, 9.7, 6.4, 3.7, 2.4],
    annualVaporHPa: 7.1,
  },
  {
    id: 'chk', name: 'Черкесск', region: 'Карачаево-Черкесия', t5_092C: -17, zOt8Days: 164, tOt8C: 1.0, zOt10Days: 184, tOt10C: 1.8, phiColdMonthPct: 81, humidityZone: 'normal',
    monthlyTempC: [-2.7, -1.7, 2.8, 9.9, 14.8, 18.7, 21.3, 20.9, 16.2, 10.0, 3.8, -0.5],
    monthlyVaporHPa: [4.4, 4.5, 5.8, 8.0, 11.7, 15.0, 16.6, 16.0, 12.9, 9.5, 6.4, 4.9],
    annualVaporHPa: 9.6,
  },
  {
    id: 'hta', name: 'Чита', region: 'Забайкальский край', t5_092C: -36, zOt8Days: 235, tOt8C: -10.7, zOt10Days: 249, tOt10C: -9.6, phiColdMonthPct: 75, humidityZone: 'dry',
    monthlyTempC: [-25.1, -19.5, -9.0, 1.5, 9.6, 16.5, 18.8, 16.0, 8.8, -0.7, -12.6, -22.0],
    monthlyVaporHPa: [0.7, 1.1, 1.9, 3.0, 5.1, 10.2, 13.9, 12.8, 7.4, 3.6, 1.8, 0.9],
    annualVaporHPa: 5.2,
  },
  {
    id: 'uus', name: 'Южно-Сахалинск', region: 'Сахалинская обл.', t5_092C: -21, zOt8Days: 224, tOt8C: -4.0, zOt10Days: 246, tOt10C: -2.8, phiColdMonthPct: 81, humidityZone: 'wet',
    monthlyTempC: [-12.2, -11.6, -5.3, 1.8, 7.2, 11.7, 15.9, 17.2, 13.3, 6.4, -1.4, -8.5],
    monthlyVaporHPa: [2.1, 2.2, 3.3, 5.2, 7.6, 11.4, 15.6, 16.9, 12.8, 7.8, 4.7, 2.9],
    annualVaporHPa: 7.7,
  },
  {
    id: 'yks', name: 'Якутск', region: 'Саха (Якутия)', t5_092C: -51, zOt8Days: 249, tOt8C: -19.9, zOt10Days: 261, tOt10C: -18.6, phiColdMonthPct: 74, humidityZone: 'dry',
    monthlyTempC: [-38.6, -33.9, -19.8, -4.4, 7.8, 16.6, 19.5, 15.3, 6.1, -7.5, -27.0, -37.5],
    monthlyVaporHPa: [0.2, 0.3, 1.1, 2.8, 5.5, 10.3, 13.5, 11.6, 6.8, 3.0, 0.7, 0.2],
    annualVaporHPa: 4.7,
  },
  {
    id: 'ylt', name: 'Ялта', region: 'Республика Крым', t5_092C: -4, zOt8Days: 127, tOt8C: 5.3, zOt10Days: 154, tOt10C: 5.9, phiColdMonthPct: 75, humidityZone: 'normal',
    monthlyTempC: [4.8, 4.8, 7.4, 11.3, 16.7, 22.1, 25.6, 25.8, 20.4, 15.2, 10.2, 6.4],
    monthlyVaporHPa: [6.6, 6.4, 7.2, 9.3, 13.1, 16.9, 18.9, 18.7, 15.0, 12.2, 9.3, 7.5],
    annualVaporHPa: 11.8,
    humidityZoneNote: 'Зона влажности Южного берега Крыма (нормальная / прибрежная влажная) требует уточнения по участку.',
  },
  {
    id: 'iar', name: 'Ярославль', region: 'Ярославская обл.', t5_092C: -29, zOt8Days: 212, tOt8C: -2.9, zOt10Days: 230, tOt10C: -2.0, phiColdMonthPct: 85, humidityZone: 'normal',
    monthlyTempC: [-9.2, -8.5, -3.1, 4.8, 12.0, 16.4, 18.7, 16.4, 10.5, 4.4, -2.1, -6.9],
    monthlyVaporHPa: [3.3, 3.2, 4.0, 6.0, 9.3, 13.0, 15.8, 14.2, 10.7, 7.4, 5.0, 3.8],
    annualVaporHPa: 8.0,
  },
];

export interface Sp50MoistureClimate {
  /** Продолжительность периода с отрицательными средними месячными температурами, сут */
  z0Days: number;
  /** Средняя температура периода месяцев с t_m < 0 °C, °C */
  tNegAvgC: number;
  /** Среднее парциальное давление водяного пара за период месяцев с t_m < 0 °C, Па */
  eNegAvgPa: number;
  /** Среднее годовое парциальное давление водяного пара наружного воздуха, Па */
  eYearAvgPa: number;
  /** Продолжительность зимнего периода (t_m < -5 °C), мес */
  z1Months: number;
  /** Средняя температура зимнего периода, °C */
  t1C: number;
  /** Продолжительность весенне-осеннего периода (-5 <= t_m <= 5 °C), мес */
  z2Months: number;
  /** Средняя температура весенне-осеннего периода, °C */
  t2C: number;
  /** Продолжительность летнего периода (t_m > 5 °C), мес */
  z3Months: number;
  /** Средняя температура летнего периода, °C */
  t3C: number;
  /** Среднее парциальное давление наружного пара в летний период, Па (прим. к п. 8.1) */
  e3OutsidePa: number;
}

const MONTH_DAYS_NO_LEAP = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** Вычисление климатических параметров раздела 8 СП 50.13330.2024 из таблиц 7.1 и 11.1 СП 131.13330.2025. */
export function deriveSp50MoistureClimateFromCity(city: CityClimateSp131_2025): Sp50MoistureClimate {
  let z0Days = 0;
  let negCount = 0;
  let negTempSum = 0;
  let negVaporHPaSum = 0;

  let z1Months = 0; let t1Sum = 0;
  let z2Months = 0; let t2Sum = 0;
  let z3Months = 0; let t3Sum = 0; let e3HPaSum = 0;

  for (let i = 0; i < 12; i += 1) {
    const t = city.monthlyTempC[i];
    const eHPa = city.monthlyVaporHPa[i];
    if (t < 0) {
      z0Days += MONTH_DAYS_NO_LEAP[i];
      negCount += 1;
      negTempSum += t;
      negVaporHPaSum += eHPa;
    }
    if (t < -5) {
      z1Months += 1; t1Sum += t;
    } else if (t <= 5) {
      z2Months += 1; t2Sum += t;
    } else {
      z3Months += 1; t3Sum += t; e3HPaSum += eHPa;
    }
  }

  return {
    z0Days,
    tNegAvgC: negCount > 0 ? negTempSum / negCount : city.monthlyTempC[0],
    eNegAvgPa: (negCount > 0 ? negVaporHPaSum / negCount : city.monthlyVaporHPa[0]) * 100,
    eYearAvgPa: city.annualVaporHPa * 100,
    z1Months,
    t1C: z1Months > 0 ? t1Sum / z1Months : 0,
    z2Months,
    t2C: z2Months > 0 ? t2Sum / z2Months : 0,
    z3Months,
    t3C: z3Months > 0 ? t3Sum / z3Months : 0,
    e3OutsidePa: (z3Months > 0 ? e3HPaSum / z3Months : city.annualVaporHPa) * 100,
  };
}

export type ThermalMaterialCategory = 'insulation' | 'concrete' | 'masonry' | 'wood' | 'plaster' | 'membrane';

export const THERMAL_MATERIAL_CATEGORY_LABELS: Record<ThermalMaterialCategory, string> = {
  insulation: 'Утеплители и засыпки',
  concrete: 'Бетоны и ячеистый бетон',
  masonry: 'Кирпич, кладка и облицовка',
  plaster: 'Штукатурки, стяжки и листы',
  wood: 'Древесина и деревоплиты',
  membrane: 'Паро-/гидроизоляция и прослойки',
};

export interface ThermalMaterialPreset {
  id: string;
  name: string;
  category: ThermalMaterialCategory;
  densityKgM3: number;
  lambdaA: number;
  lambdaB: number;
  /** Паропроницаемость μ, мг/(м·ч·Па) */
  muMgMhPa: number;
  /** Предельно допустимое приращение влажности Δw, % по массе (табл. 11 СП 50.13330.2024) */
  deltaWMaxPct: number;
  /** Эквивалентное сопротивление паропроницанию для тонких плёнок/мембран по Прил. Ж, (м²·ч·Па)/мг */
  vaporResistanceRvp?: number;
  hatch: MaterialHatchType;
  defaultThicknessMm: number;
}

/** Расширенный справочный каталог строительных материалов по Приложению М.1, Ж и Табл. 11 СП 50.13330.2024 (проверяется инженером вручную; для утеплителей допускается уточнение по протоколам / СП 345.1325800). */
export const SP50_THERMAL_MATERIALS: readonly ThermalMaterialPreset[] = [
  // Конструкционные бетоны и ячеистые бетоны
  { id: 'rc-concrete', category: 'concrete', name: 'Железобетон (Прил. М.1, поз. 216)', densityKgM3: 2500, lambdaA: 1.92, lambdaB: 2.04, muMgMhPa: 0.03, deltaWMaxPct: 2.0, hatch: 'concrete', defaultThicknessMm: 200 },
  { id: 'stone-concrete', category: 'concrete', name: 'Бетон тяжёлый на природном щебне (Прил. М.1, поз. 217)', densityKgM3: 2400, lambdaA: 1.74, lambdaB: 1.86, muMgMhPa: 0.03, deltaWMaxPct: 2.0, hatch: 'concrete', defaultThicknessMm: 200 },
  { id: 'keramzit-1600', category: 'concrete', name: 'Керамзитобетон ρ=1600 (Прил. М.1, поз. 115)', densityKgM3: 1600, lambdaA: 0.67, lambdaB: 0.79, muMgMhPa: 0.09, deltaWMaxPct: 5.0, hatch: 'concrete', defaultThicknessMm: 250 },
  { id: 'keramzit-1000', category: 'concrete', name: 'Керамзитобетон ρ=1000 (Прил. М.1, поз. 118)', densityKgM3: 1000, lambdaA: 0.33, lambdaB: 0.41, muMgMhPa: 0.14, deltaWMaxPct: 5.0, hatch: 'concrete', defaultThicknessMm: 300 },
  { id: 'keramzit-600', category: 'concrete', name: 'Керамзитобетон теплоизол. ρ=600 (Прил. М.1, поз. 120)', densityKgM3: 600, lambdaA: 0.20, lambdaB: 0.26, muMgMhPa: 0.26, deltaWMaxPct: 5.0, hatch: 'concrete', defaultThicknessMm: 200 },
  { id: 'polystyrene-concrete-400', category: 'concrete', name: 'Полистиролбетон ρ=400 (Прил. М.1, поз. 167)', densityKgM3: 400, lambdaA: 0.12, lambdaB: 0.135, muMgMhPa: 0.085, deltaWMaxPct: 5.0, hatch: 'aerated', defaultThicknessMm: 300 },
  { id: 'polystyrene-concrete-600', category: 'concrete', name: 'Полистиролбетон ρ=600 (Прил. М.1, поз. 165)', densityKgM3: 600, lambdaA: 0.175, lambdaB: 0.20, muMgMhPa: 0.068, deltaWMaxPct: 5.0, hatch: 'aerated', defaultThicknessMm: 250 },
  { id: 'aerated-d300', category: 'concrete', name: 'Газобетон автоклавный D300 (Прил. М.1, поз. 194)', densityKgM3: 300, lambdaA: 0.103, lambdaB: 0.110, muMgMhPa: 0.13, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 300 },
  { id: 'aerated-d400', category: 'concrete', name: 'Газобетон автоклавный D400 (Прил. М.1, поз. 193)', densityKgM3: 400, lambdaA: 0.128, lambdaB: 0.136, muMgMhPa: 0.12, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 300 },
  { id: 'aerated-d500', category: 'concrete', name: 'Газобетон автоклавный D500 (Прил. М.1, поз. 192)', densityKgM3: 500, lambdaA: 0.152, lambdaB: 0.162, muMgMhPa: 0.11, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 300 },
  { id: 'aerated-d600', category: 'concrete', name: 'Газобетон автоклавный D600 (Прил. М.1, поз. 191)', densityKgM3: 600, lambdaA: 0.176, lambdaB: 0.188, muMgMhPa: 0.10, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 250 },
  { id: 'foam-concrete-600', category: 'concrete', name: 'Пено-/газобетон неавтоклавный D600 (Прил. М.1, поз. 180)', densityKgM3: 600, lambdaA: 0.22, lambdaB: 0.26, muMgMhPa: 0.17, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 250 },
  { id: 'keramzit-800', category: 'concrete', name: 'Керамзитобетон ρ=800 (справочно, Прил. М.1)', densityKgM3: 800, lambdaA: 0.24, lambdaB: 0.31, muMgMhPa: 0.19, deltaWMaxPct: 5.0, hatch: 'concrete', defaultThicknessMm: 250 },
  { id: 'aerated-d200', category: 'concrete', name: 'Газобетон автоклавный D200 (справочно, Прил. М.1)', densityKgM3: 200, lambdaA: 0.080, lambdaB: 0.087, muMgMhPa: 0.14, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 300 },
  { id: 'polystyrene-concrete-300', category: 'concrete', name: 'Полистиролбетон ρ=300 (справочно, Прил. М.1)', densityKgM3: 300, lambdaA: 0.10, lambdaB: 0.115, muMgMhPa: 0.09, deltaWMaxPct: 5.0, hatch: 'aerated', defaultThicknessMm: 300 },
  { id: 'foam-concrete-400', category: 'concrete', name: 'Пено-/газобетон неавтоклавный D400 (справочно, Прил. М.1)', densityKgM3: 400, lambdaA: 0.15, lambdaB: 0.18, muMgMhPa: 0.17, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 250 },
  { id: 'foam-concrete-800', category: 'concrete', name: 'Пено-/газобетон неавтоклавный D800 (справочно, Прил. М.1)', densityKgM3: 800, lambdaA: 0.29, lambdaB: 0.33, muMgMhPa: 0.17, deltaWMaxPct: 6.0, hatch: 'aerated', defaultThicknessMm: 200 },

  // Кирпич, кладка и облицовка
  { id: 'brick-ceramic', category: 'masonry', name: 'Кирпич глиняный обыкн. на ЦПР (Прил. М.1, поз. 197)', densityKgM3: 1800, lambdaA: 0.70, lambdaB: 0.81, muMgMhPa: 0.11, deltaWMaxPct: 1.5, hatch: 'brick', defaultThicknessMm: 250 },
  { id: 'brick-ceramic-1400', category: 'masonry', name: 'Кирпич керамич. пустотный ρ=1400 на ЦПР (Прил. М.1, поз. 204)', densityKgM3: 1600, lambdaA: 0.58, lambdaB: 0.64, muMgMhPa: 0.14, deltaWMaxPct: 1.5, hatch: 'brick', defaultThicknessMm: 250 },
  { id: 'brick-ceramic-1000', category: 'masonry', name: 'Кирпич керамич. пустотный ρ=1000 на ЦПР (Прил. М.1, поз. 206)', densityKgM3: 1200, lambdaA: 0.47, lambdaB: 0.52, muMgMhPa: 0.17, deltaWMaxPct: 1.5, hatch: 'brick', defaultThicknessMm: 380 },
  { id: 'brick-silicate', category: 'masonry', name: 'Кирпич силикатный на ЦПР (Прил. М.1, поз. 200)', densityKgM3: 1800, lambdaA: 0.76, lambdaB: 0.87, muMgMhPa: 0.11, deltaWMaxPct: 2.0, hatch: 'brick', defaultThicknessMm: 250 },
  { id: 'brick-silicate-hollow', category: 'masonry', name: 'Кирпич силикатный 14-пустотный на ЦПР (Прил. М.1, поз. 208)', densityKgM3: 1400, lambdaA: 0.64, lambdaB: 0.76, muMgMhPa: 0.14, deltaWMaxPct: 2.0, hatch: 'brick', defaultThicknessMm: 250 },
  { id: 'granite-cladding', category: 'masonry', name: 'Облицовка природным камнем: гранит/базальт (Прил. М.1, поз. 221)', densityKgM3: 2800, lambdaA: 3.49, lambdaB: 3.49, muMgMhPa: 0.008, deltaWMaxPct: 1.5, hatch: 'concrete', defaultThicknessMm: 30 },
  { id: 'brick-ceramic-800', category: 'masonry', name: 'Кирпич керамич. пустотный ρ=800 на ЦПР (справочно, Прил. М.1)', densityKgM3: 1000, lambdaA: 0.38, lambdaB: 0.42, muMgMhPa: 0.19, deltaWMaxPct: 1.5, hatch: 'brick', defaultThicknessMm: 380 },
  { id: 'limestone-1800', category: 'masonry', name: 'Кладка из известняка/ракушечника ρ=1800 (справочно, Прил. М.1)', densityKgM3: 1800, lambdaA: 0.82, lambdaB: 0.93, muMgMhPa: 0.11, deltaWMaxPct: 2.0, hatch: 'concrete', defaultThicknessMm: 300 },
  { id: 'porcelain-tile', category: 'masonry', name: 'Керамогранит / керамическая плитка облицовочная (справочно)', densityKgM3: 2400, lambdaA: 2.10, lambdaB: 2.10, muMgMhPa: 0.01, deltaWMaxPct: 1.5, hatch: 'concrete', defaultThicknessMm: 12 },
  { id: 'basalt-cladding', category: 'masonry', name: 'Облицовка базальтом / диабазом (справочно, Прил. М.1)', densityKgM3: 2900, lambdaA: 3.49, lambdaB: 3.49, muMgMhPa: 0.008, deltaWMaxPct: 1.5, hatch: 'concrete', defaultThicknessMm: 25 },

  // Утеплители и засыпки
  { id: 'mineral-wool-facade', category: 'insulation', name: 'Минвата каменная фасадная ρ=80–125 (Прил. М.1, поз. 25)', densityKgM3: 100, lambdaA: 0.040, lambdaB: 0.044, muMgMhPa: 0.32, deltaWMaxPct: 3.0, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'mineral-wool-dense', category: 'insulation', name: 'Минвата каменная жёсткая ρ=125–160 (Прил. М.1, поз. 24)', densityKgM3: 140, lambdaA: 0.041, lambdaB: 0.046, muMgMhPa: 0.31, deltaWMaxPct: 3.0, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'mineral-wool-soft', category: 'insulation', name: 'Минвата каменная лёгкая ρ=40–60 (Прил. М.1, поз. 27)', densityKgM3: 50, lambdaA: 0.040, lambdaB: 0.044, muMgMhPa: 0.35, deltaWMaxPct: 3.0, hatch: 'insulation', defaultThicknessMm: 150 },
  { id: 'glass-wool-35', category: 'insulation', name: 'Стекловата / минвата стекловолокон. ρ=35–60 (Прил. М.1, поз. 31)', densityKgM3: 45, lambdaA: 0.041, lambdaB: 0.046, muMgMhPa: 0.40, deltaWMaxPct: 3.0, hatch: 'insulation', defaultThicknessMm: 150 },
  { id: 'eps-psb25', category: 'insulation', name: 'Пенополистирол ППС ρ=17–25 (Прил. М.1, поз. 2)', densityKgM3: 25, lambdaA: 0.041, lambdaB: 0.051, muMgMhPa: 0.05, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'eps-facade-17', category: 'insulation', name: 'Пенополистирол фасадный ППС-16Ф ρ=16–18,5 (Прил. М.1, поз. 6)', densityKgM3: 17, lambdaA: 0.039, lambdaB: 0.048, muMgMhPa: 0.05, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'eps-psb35', category: 'insulation', name: 'Пенополистирол ППС ρ=25–35 (Прил. М.1, поз. 1)', densityKgM3: 30, lambdaA: 0.040, lambdaB: 0.049, muMgMhPa: 0.05, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'xps', category: 'insulation', name: 'Экструдированный пенополистирол ЭППС ≤35 (Прил. М.1, поз. 7)', densityKgM3: 33, lambdaA: 0.034, lambdaB: 0.035, muMgMhPa: 0.005, deltaWMaxPct: 1.5, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'xps-dense', category: 'insulation', name: 'Экструдированный пенополистирол ЭППС 35–45 (Прил. М.1, поз. 8)', densityKgM3: 40, lambdaA: 0.035, lambdaB: 0.036, muMgMhPa: 0.005, deltaWMaxPct: 1.5, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'pir-foil', category: 'insulation', name: 'Плиты PIR кровельные с фольгой ρ=30–45 (Прил. М.1, поз. 13)', densityKgM3: 35, lambdaA: 0.026, lambdaB: 0.027, muMgMhPa: 0.004, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 80 },
  { id: 'pur-40', category: 'insulation', name: 'Пенополиуретан ППУ ρ=40 (Прил. М.1, поз. 11)', densityKgM3: 40, lambdaA: 0.031, lambdaB: 0.033, muMgMhPa: 0.05, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 80 },
  { id: 'foam-glass-120', category: 'insulation', name: 'Пеностекло плиты ρ=121–140 (Прил. М.1, поз. 252)', densityKgM3: 130, lambdaA: 0.051, lambdaB: 0.051, muMgMhPa: 0.005, deltaWMaxPct: 1.5, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'keramzit-gravel-400', category: 'insulation', name: 'Гравий керамзитовый засыпка ρ=400 (Прил. М.1, поз. 67)', densityKgM3: 400, lambdaA: 0.13, lambdaB: 0.145, muMgMhPa: 0.24, deltaWMaxPct: 3.0, hatch: 'insulation', defaultThicknessMm: 150 },
  { id: 'arbolit-500', category: 'insulation', name: 'Фибролит / арболит цементный ρ=500 (Прил. М.1, поз. 43)', densityKgM3: 500, lambdaA: 0.15, lambdaB: 0.19, muMgMhPa: 0.11, deltaWMaxPct: 7.5, hatch: 'wood', defaultThicknessMm: 200 },
  { id: 'eps-graphite', category: 'insulation', name: 'Пенополистирол графитизированный (Neopor) ρ=20 (справочно)', densityKgM3: 20, lambdaA: 0.032, lambdaB: 0.039, muMgMhPa: 0.05, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 100 },
  { id: 'pur-spray-35', category: 'insulation', name: 'Пенополиуретан напыляемый ППУ ρ=35 (справочно)', densityKgM3: 35, lambdaA: 0.028, lambdaB: 0.030, muMgMhPa: 0.05, deltaWMaxPct: 25.0, hatch: 'insulation', defaultThicknessMm: 80 },
  { id: 'foam-glass-gravel-200', category: 'insulation', name: 'Гравий пеностекольный засыпка ρ=200 (справочно, Прил. М.1)', densityKgM3: 200, lambdaA: 0.070, lambdaB: 0.080, muMgMhPa: 0.005, deltaWMaxPct: 1.5, hatch: 'insulation', defaultThicknessMm: 150 },
  { id: 'hemp-insulation', category: 'insulation', name: 'Утеплитель из конопли / льна ρ=40 (справочно)', densityKgM3: 40, lambdaA: 0.038, lambdaB: 0.040, muMgMhPa: 0.33, deltaWMaxPct: 3.0, hatch: 'insulation', defaultThicknessMm: 100 },

  // Древесина и листовые плиты
  { id: 'wood-pine', category: 'wood', name: 'Древесина сосна/ель поперёк волокон (Прил. М.1, поз. 209)', densityKgM3: 500, lambdaA: 0.14, lambdaB: 0.18, muMgMhPa: 0.06, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 150 },
  { id: 'wood-oak', category: 'wood', name: 'Древесина дуб поперёк волокон (Прил. М.1, поз. 211)', densityKgM3: 700, lambdaA: 0.18, lambdaB: 0.23, muMgMhPa: 0.05, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 150 },
  { id: 'plywood-600', category: 'wood', name: 'Фанера клееная ρ=600 (Прил. М.1, поз. 213)', densityKgM3: 600, lambdaA: 0.15, lambdaB: 0.18, muMgMhPa: 0.02, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 18 },
  { id: 'osb-dsp-600', category: 'wood', name: 'Плиты ДВП / ДСП / деревоплиты ρ=600 (Прил. М.1, поз. 40)', densityKgM3: 600, lambdaA: 0.13, lambdaB: 0.16, muMgMhPa: 0.13, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 16 },
  { id: 'cork-board-150', category: 'wood', name: 'Пробковая плита ρ=150 (справочно)', densityKgM3: 150, lambdaA: 0.043, lambdaB: 0.046, muMgMhPa: 0.06, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 50 },
  { id: 'wood-fiber-soft', category: 'wood', name: 'Мягкая ДВП / изоплат ρ=270 (справочно)', densityKgM3: 270, lambdaA: 0.070, lambdaB: 0.080, muMgMhPa: 0.12, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 25 },
  { id: 'osb-dsp-500', category: 'wood', name: 'OSB-3 / ДСП ρ=500 (справочно)', densityKgM3: 500, lambdaA: 0.110, lambdaB: 0.130, muMgMhPa: 0.13, deltaWMaxPct: 5.0, hatch: 'wood', defaultThicknessMm: 18 },
  { id: 'asbestos-cement', category: 'plaster', name: 'Листы хризотилцементные (ЦСП/плоск. шифер) (Прил. М.1, поз. 233)', densityKgM3: 1800, lambdaA: 0.47, lambdaB: 0.52, muMgMhPa: 0.03, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 10 },

  // Штукатурки, стяжки и гипсовые плиты
  { id: 'plaster-lime', category: 'plaster', name: 'Штукатурка известково-песчаная (Прил. М.1, поз. 220)', densityKgM3: 1600, lambdaA: 0.70, lambdaB: 0.81, muMgMhPa: 0.12, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 20 },
  { id: 'plaster-complex', category: 'plaster', name: 'Раствор сложный цементно-известковый (Прил. М.1, поз. 219)', densityKgM3: 1700, lambdaA: 0.70, lambdaB: 0.87, muMgMhPa: 0.098, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 20 },
  { id: 'screed-cement', category: 'plaster', name: 'Цементно-песчаный раствор / стяжка (Прил. М.1, поз. 218)', densityKgM3: 1800, lambdaA: 0.76, lambdaB: 0.93, muMgMhPa: 0.09, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 50 },
  { id: 'gypsum-board', category: 'plaster', name: 'Гипсокартон / гипсовые плиты ρ=800 (Прил. М.1, поз. 54)', densityKgM3: 800, lambdaA: 0.19, lambdaB: 0.21, muMgMhPa: 0.075, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 12.5 },
  { id: 'gypsum-block-1100', category: 'plaster', name: 'Плиты гипсовые пазогребневые ПГП ρ=1100 (Прил. М.1, поз. 52)', densityKgM3: 1100, lambdaA: 0.35, lambdaB: 0.41, muMgMhPa: 0.11, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 80 },
  { id: 'plaster-gypsum', category: 'plaster', name: 'Штукатурка гипсовая ρ=1000 (справочно)', densityKgM3: 1000, lambdaA: 0.23, lambdaB: 0.25, muMgMhPa: 0.11, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 15 },
  { id: 'screed-anhydrite', category: 'plaster', name: 'Стяжка ангидритная / наливной пол ρ=2100 (справочно)', densityKgM3: 2100, lambdaA: 0.60, lambdaB: 0.70, muMgMhPa: 0.09, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 40 },
  { id: 'gypsum-fiber-board', category: 'plaster', name: 'Гипсоволокнистые плиты ГВЛ ρ=1150 (справочно)', densityKgM3: 1150, lambdaA: 0.30, lambdaB: 0.33, muMgMhPa: 0.11, deltaWMaxPct: 2.0, hatch: 'plaster', defaultThicknessMm: 12.5 },

  // Паро-, гидроизоляция и воздушная прослойка
  { id: 'vapor-barrier', category: 'membrane', name: 'Пароизоляция плёнка ПЭ 0,16 мм (Прил. Ж, Rп=7,3)', densityKgM3: 900, lambdaA: 0.17, lambdaB: 0.17, muMgMhPa: 0.000022, deltaWMaxPct: 1.5, vaporResistanceRvp: 7.3, hatch: 'membrane', defaultThicknessMm: 0.16 },
  { id: 'ruberoid-15', category: 'membrane', name: 'Рубероид / рулонная гидроизоляция 1,5 мм (Прил. Ж, Rп=1,1)', densityKgM3: 600, lambdaA: 0.17, lambdaB: 0.17, muMgMhPa: 0.00136, deltaWMaxPct: 1.5, vaporResistanceRvp: 1.1, hatch: 'membrane', defaultThicknessMm: 1.5 },
  { id: 'pergamin-04', category: 'membrane', name: 'Пергамин кровельный 0,4 мм (Прил. Ж, Rп=0,33)', densityKgM3: 600, lambdaA: 0.17, lambdaB: 0.17, muMgMhPa: 0.00121, deltaWMaxPct: 1.5, vaporResistanceRvp: 0.33, hatch: 'membrane', defaultThicknessMm: 0.4 },
  { id: 'bitumen-mastic', category: 'membrane', name: 'Покрытие битумно-мастичное 2 мм (Прил. Ж, Rп=1,1)', densityKgM3: 1200, lambdaA: 0.22, lambdaB: 0.22, muMgMhPa: 0.0018, deltaWMaxPct: 1.5, vaporResistanceRvp: 1.1, hatch: 'membrane', defaultThicknessMm: 2 },
  { id: 'air-gap', category: 'membrane', name: 'Замкнутая воздушная прослойка 20 мм (табл. Г.1; Rп=0)', densityKgM3: 1.2, lambdaA: 0.143, lambdaB: 0.133, muMgMhPa: 1.0, deltaWMaxPct: 0.0, hatch: 'air', defaultThicknessMm: 20 },
  { id: 'diffusion-membrane', category: 'membrane', name: 'Диффузионная ветрозащитная мембрана (Rп=0,05)', densityKgM3: 400, lambdaA: 0.17, lambdaB: 0.17, muMgMhPa: 0.0000001, deltaWMaxPct: 1.5, vaporResistanceRvp: 0.05, hatch: 'membrane', defaultThicknessMm: 0.5 },
  { id: 'bitumen-roll-4', category: 'membrane', name: 'Наплавляемая битумная гидроизоляция 4 мм (Rп=2,2)', densityKgM3: 1100, lambdaA: 0.22, lambdaB: 0.22, muMgMhPa: 0.00024, deltaWMaxPct: 1.5, vaporResistanceRvp: 2.2, hatch: 'membrane', defaultThicknessMm: 4 },
  { id: 'air-gap-vent-40', category: 'membrane', name: 'Вентилируемая воздушная прослойка 40 мм (Rп=0)', densityKgM3: 1.2, lambdaA: 0.20, lambdaB: 0.19, muMgMhPa: 1.0, deltaWMaxPct: 0.0, hatch: 'air', defaultThicknessMm: 40 },
];

export function determineThermalOperatingMode(
  tempInsideC: number,
  relHumidityInsidePct: number,
  humidityZone: ThermalHumidityZone,
): {
  roomRegime: 'dry' | 'normal' | 'humid' | 'wet';
  roomRegimeLabel: string;
  operatingCondition: 'A' | 'B';
} {
  let roomRegime: 'dry' | 'normal' | 'humid' | 'wet';
  if (tempInsideC <= 12) {
    roomRegime = relHumidityInsidePct <= 60 ? 'dry' : relHumidityInsidePct <= 75 ? 'normal' : 'humid';
  } else if (tempInsideC <= 24) {
    roomRegime = relHumidityInsidePct <= 50 ? 'dry' : relHumidityInsidePct <= 60 ? 'normal' : relHumidityInsidePct <= 75 ? 'humid' : 'wet';
  } else {
    roomRegime = relHumidityInsidePct <= 40 ? 'dry' : relHumidityInsidePct <= 50 ? 'normal' : relHumidityInsidePct <= 60 ? 'humid' : 'wet';
  }
  const labels = { dry: 'Сухой', normal: 'Нормальный', humid: 'Влажный', wet: 'Мокрый' } as const;
  let operatingCondition: 'A' | 'B' = 'B';
  if (roomRegime === 'dry' && (humidityZone === 'dry' || humidityZone === 'normal')) operatingCondition = 'A';
  else if (roomRegime === 'normal' && humidityZone === 'dry') operatingCondition = 'A';
  return { roomRegime, roomRegimeLabel: labels[roomRegime], operatingCondition };
}

const SP50_TABLE3_GSOP_NODES = [1000, 2000, 4000, 6000, 8000, 10000, 12000] as const;
const SP50_TABLE3_CAT23_ROOF = [1.5, 2.0, 2.8, 3.4, 3.9, 4.4, 4.8] as const;
const SP50_TABLE3_CAT23_SLAB = [1.2, 1.6, 2.2, 2.7, 3.1, 3.5, 3.8] as const;

function interpolateSp50Table3Nodes(gsopRaw: number, values: readonly number[]): { value: number; outOfRange: boolean } {
  if (gsopRaw <= SP50_TABLE3_GSOP_NODES[0]) {
    return { value: values[0], outOfRange: gsopRaw < SP50_TABLE3_GSOP_NODES[0] };
  }
  const lastIdx = SP50_TABLE3_GSOP_NODES.length - 1;
  if (gsopRaw >= SP50_TABLE3_GSOP_NODES[lastIdx]) {
    return { value: values[lastIdx], outOfRange: gsopRaw > SP50_TABLE3_GSOP_NODES[lastIdx] };
  }
  for (let i = 1; i < SP50_TABLE3_GSOP_NODES.length; i += 1) {
    const x0 = SP50_TABLE3_GSOP_NODES[i - 1];
    const x1 = SP50_TABLE3_GSOP_NODES[i];
    if (gsopRaw <= x1) {
      const frac = (gsopRaw - x0) / (x1 - x0);
      return { value: values[i - 1] + frac * (values[i] - values[i - 1]), outOfRange: false };
    }
  }
  return { value: values[lastIdx], outOfRange: false };
}

/** Базовое требуемое сопротивление R_о^тр и нормируемое R_о^норм = R_о^тр * m_p по Таблице 3 СП 50.13330.2024. */
export function calculateSp50_2024RequiredR(args: {
  buildingCategory: ThermalBuildingCategory;
  enclosureType: ThermalEnclosureType;
  tempInsideC: number;
  tOtC: number;
  zOtDays: number;
  mpFactor?: number;
}): {
  gsop: number;
  aCoef: number | null;
  bCoef: number | null;
  calculationMethod: 'formula' | 'table-interpolation';
  outOfTableRange: boolean;
  rBaseRequired: number;
  mpFactorApplied: number;
  mpMinAllowed: number;
  rNormRequired: number;
  defaultAlphaInside: number;
  defaultAlphaOutside: number;
} {
  const gsopRaw = (args.tempInsideC - args.tOtC) * args.zOtDays;

  let aCoef: number | null = null;
  let bCoef: number | null = null;
  let mpMinAllowed = 0.63;
  let calculationMethod: 'formula' | 'table-interpolation' = 'formula';
  let outOfTableRange = false;
  let rBaseExact = 0;

  if (args.buildingCategory === 'cat1-residential' || args.buildingCategory === 'cat1-social10') {
    if (args.enclosureType === 'wall') {
      aCoef = 0.00035; bCoef = 1.4; mpMinAllowed = 0.63;
    } else if (args.enclosureType === 'slab-basement' || args.enclosureType === 'slab-attic') {
      aCoef = 0.00045; bCoef = 1.9; mpMinAllowed = 0.8;
    } else {
      aCoef = 0.0005; bCoef = 2.2; mpMinAllowed = 0.8;
    }
    rBaseExact = aCoef * Math.max(0, gsopRaw) + bCoef;
  } else if (args.buildingCategory === 'cat2-public') {
    if (args.enclosureType === 'wall') {
      aCoef = 0.0003; bCoef = 1.2; mpMinAllowed = 0.63;
      rBaseExact = aCoef * Math.max(0, gsopRaw) + bCoef;
    } else if (args.enclosureType === 'slab-basement' || args.enclosureType === 'slab-attic') {
      calculationMethod = 'table-interpolation';
      mpMinAllowed = 1.0; // п. 5.2, табл. 3 прим.: для покрытий и перекрытий 2 и 3 кат. m_p = 1.0
      const interp = interpolateSp50Table3Nodes(gsopRaw, SP50_TABLE3_CAT23_SLAB);
      rBaseExact = interp.value;
      outOfTableRange = interp.outOfRange;
    } else {
      calculationMethod = 'table-interpolation';
      mpMinAllowed = 1.0;
      const interp = interpolateSp50Table3Nodes(gsopRaw, SP50_TABLE3_CAT23_ROOF);
      rBaseExact = interp.value;
      outOfTableRange = interp.outOfRange;
    }
  } else {
    if (args.enclosureType === 'wall') {
      aCoef = 0.0002; bCoef = 1.0; mpMinAllowed = 0.63;
      rBaseExact = aCoef * Math.max(0, gsopRaw) + bCoef;
    } else if (args.enclosureType === 'slab-basement' || args.enclosureType === 'slab-attic') {
      calculationMethod = 'table-interpolation';
      mpMinAllowed = 1.0;
      const interp = interpolateSp50Table3Nodes(gsopRaw, SP50_TABLE3_CAT23_SLAB);
      rBaseExact = interp.value;
      outOfTableRange = interp.outOfRange;
    } else {
      calculationMethod = 'table-interpolation';
      mpMinAllowed = 1.0;
      const interp = interpolateSp50Table3Nodes(gsopRaw, SP50_TABLE3_CAT23_ROOF);
      rBaseExact = interp.value;
      outOfTableRange = interp.outOfRange;
    }
  }

  const rBaseRequired = Number(rBaseExact.toFixed(2));
  const mpFactorApplied = Math.max(mpMinAllowed, Math.min(1.0, args.mpFactor ?? 1.0));
  const rNormRequired = Number((rBaseRequired * mpFactorApplied).toFixed(2));

  let defaultAlphaOutside = 23.0;
  if (args.enclosureType === 'slab-basement') defaultAlphaOutside = 6.0; // табл. 6, поз. 4 (над неотапл. подвалами/техподпольями без проёмов)
  else if (args.enclosureType === 'slab-attic') defaultAlphaOutside = 12.0; // табл. 6, поз. 3 (чердачные перекрытия)

  return {
    gsop: Math.round(gsopRaw),
    aCoef,
    bCoef,
    calculationMethod,
    outOfTableRange,
    rBaseRequired,
    mpFactorApplied,
    mpMinAllowed,
    rNormRequired,
    defaultAlphaInside: 8.7,
    defaultAlphaOutside,
  };
}

export interface WallThermalLayer {
  name: string;
  thicknessMm: number;
  lambdaWMK: number;
  muMgMhPa?: number;
  densityKgM3?: number;
  deltaWMaxPct?: number;
  /** Опциональное прямое сопротивление паропроницанию слоя, (м²·ч·Па)/мг (например, по Прил. Ж для плёнок) */
  vaporResistanceRvp?: number;
  hatch?: MaterialHatchType;
  materialId?: string;
}

export interface ThermalLayerBoundary {
  label: string;
  xMm: number;
  tempC: number;
  rCumulative: number;
  vaporPressurePa: number;
  satPressurePa: number;
}

export interface ThermalProfilePoint {
  xMm: number;
  tempC: number;
  dewPointC: number;
  vaporPressurePa: number;
  satPressurePa: number;
  isCondensing: boolean;
}

/** Давление насыщенного водяного пара E(t), Па, по формуле Магнуса-Тетенса (для профиля при t5,0.92 и комнатной точки росы). */
export function saturationVaporPressurePa(tempC: number): number {
  const a = tempC >= 0 ? 17.27 : 21.875;
  const b = tempC >= 0 ? 237.7 : 265.5;
  return 610.78 * Math.exp((a * tempC) / (b + tempC));
}

/** Давление насыщенного водяного пара E(t), Па, строго по формуле (8.9) СП 50.13330.2024 (разд. 8). */
export function sp50SaturationVaporPressurePa(tempC: number): number {
  return 1.84e11 * Math.exp(-5330 / (273 + tempC));
}

export function dewPointFromVaporPressureC(vaporPa: number): number {
  const safePa = Math.max(10, vaporPa);
  const k = Math.log(safePa / 610.78);
  const b = 237.7;
  const a = 17.27;
  return (b * k) / (a - k);
}

/** Таблица 12 СП 50.13330.2024: зависимость комплекса f(t_м.у), К²/Па, от температуры t_м.у ∈ [-40..+27] °C. */
export const SP50_TABLE12_F_TMU: readonly { tC: number; f: number }[] = [
  { tC: -40, f: 2539 }, { tC: -39, f: 2322 }, { tC: -38, f: 2126 }, { tC: -37, f: 1947 },
  { tC: -36, f: 1785 }, { tC: -35, f: 1638 }, { tC: -34, f: 1504 }, { tC: -33, f: 1382 },
  { tC: -32, f: 1271 }, { tC: -31, f: 1170 }, { tC: -30, f: 1077 }, { tC: -29, f: 992.7 },
  { tC: -28, f: 915.5 }, { tC: -27, f: 844.8 }, { tC: -26, f: 780.2 }, { tC: -25, f: 721.0 },
  { tC: -24, f: 666.7 }, { tC: -23, f: 616.9 }, { tC: -22, f: 571.2 }, { tC: -21, f: 529.2 },
  { tC: -20, f: 490.7 }, { tC: -19, f: 455.2 }, { tC: -18, f: 422.5 }, { tC: -17, f: 392.5 },
  { tC: -16, f: 364.8 }, { tC: -15, f: 339.2 }, { tC: -14, f: 315.6 }, { tC: -13, f: 293.9 },
  { tC: -12, f: 273.8 }, { tC: -11, f: 255.2 }, { tC: -10, f: 238.0 }, { tC: -9, f: 222.1 },
  { tC: -8, f: 207.4 }, { tC: -7, f: 193.7 }, { tC: -6, f: 181.1 }, { tC: -5, f: 169.3 },
  { tC: -4, f: 158.4 }, { tC: -3, f: 148.3 }, { tC: -2, f: 138.9 }, { tC: -1, f: 130.2 },
  { tC: 0, f: 122.1 }, { tC: 1, f: 114.5 }, { tC: 2, f: 107.5 }, { tC: 3, f: 100.9 },
  { tC: 4, f: 94.8 }, { tC: 5, f: 89.1 }, { tC: 6, f: 83.8 }, { tC: 7, f: 78.8 },
  { tC: 8, f: 74.2 }, { tC: 9, f: 69.9 }, { tC: 10, f: 65.8 }, { tC: 11, f: 62.0 },
  { tC: 12, f: 58.5 }, { tC: 13, f: 55.2 }, { tC: 14, f: 52.1 }, { tC: 15, f: 49.1 },
  { tC: 16, f: 46.4 }, { tC: 17, f: 43.9 }, { tC: 18, f: 41.5 }, { tC: 19, f: 39.2 },
  { tC: 20, f: 37.1 }, { tC: 21, f: 35.1 }, { tC: 22, f: 33.2 }, { tC: 23, f: 31.5 },
  { tC: 24, f: 29.8 }, { tC: 25, f: 28.3 }, { tC: 26, f: 26.8 }, { tC: 27, f: 25.4 },
];

/** Определение температуры t_м.у по значению комплекса f(t_м.у) по Таблице 12 СП 50.13330.2024 (вне пределов — по зависимости (273+t)^2/E(t)). */
export function solveTmuFromComplexF(fVal: number): number {
  if (!Number.isFinite(fVal) || fVal <= 0) return 60;
  const tbl = SP50_TABLE12_F_TMU;
  // В таблице f убывает с ростом t от 2539 (-40 °C) до 25.4 (+27 °C)
  if (fVal <= tbl[0].f && fVal >= tbl[tbl.length - 1].f) {
    for (let i = 1; i < tbl.length; i += 1) {
      if (fVal >= tbl[i].f) {
        const frac = (tbl[i - 1].f - fVal) / (tbl[i - 1].f - tbl[i].f);
        return tbl[i - 1].tC + frac * (tbl[i].tC - tbl[i - 1].tC);
      }
    }
    return tbl[tbl.length - 1].tC;
  }
  // Вне табличного диапазона [-40..+27]: численное решение монотонной функции f(t) = (273 + t)^2 / E(t)
  let lo = -80;
  let hi = 70;
  for (let iter = 0; iter < 48; iter += 1) {
    const mid = 0.5 * (lo + hi);
    const fMid = ((273 + mid) ** 2) / sp50SaturationVaporPressurePa(mid);
    if (fMid > fVal) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

export interface Sp50MoistureLayerDiag {
  name: string;
  fComplex: number;
  tMuC: number;
  tLeftC: number;
  tRightC: number;
  inLayer: boolean;
}

export interface Sp50MoistureSection8Result {
  applicable: boolean;
  reasonIfNotApplicable?: string;
  climateUsed: Sp50MoistureClimate;
  rPlainCondM2CW: number;
  rVaporTotal: number;
  eInPa: number;
  planeLocationKind: 'inside-layer' | 'layer-boundary' | 'outer-surface';
  planePositionMm: number;
  planeDescription: string;
  rVaporToPlane: number;
  rVaporOutsidePlane: number;
  tMuNegC: number;
  e0Pa: number;
  e1Pa: number;
  e2Pa: number;
  e3Pa: number;
  eYearSatPa: number;
  etaCoef: number;
  rP1Required: number;
  rP2Required: number;
  rAtticRequired: number | null;
  rPRequired: number;
  /** true, если плоскость оказалась на наружной границе (либо Rп >= Rп.тр и E > e_н) */
  passesMoistureProtection: boolean;
  layerDiagnostics: Sp50MoistureLayerDiag[];
}

interface PreparedThermalLayer {
  name: string;
  thicknessMm: number;
  lambdaWMK: number;
  mu: number;
  densityKgM3: number;
  deltaWMaxPct: number;
  rLayer: number;
  rVapor: number;
  hatch: MaterialHatchType;
  isAirGap: boolean;
  xStartMm: number;
  xEndMm: number;
  rCumStart: number;
  rCumEnd: number;
  rVaporCumStart: number;
  rVaporCumEnd: number;
}

function resolveMaterialSpec(layer: WallThermalLayer): { densityKgM3: number; deltaWMaxPct: number; vaporResistanceRvp?: number } {
  const mat = layer.materialId ? SP50_THERMAL_MATERIALS.find(m => m.id === layer.materialId) : undefined;
  return {
    densityKgM3: layer.densityKgM3 ?? mat?.densityKgM3 ?? (layer.hatch === 'insulation' ? 100 : layer.hatch === 'air' ? 1.2 : 1600),
    deltaWMaxPct: layer.deltaWMaxPct ?? mat?.deltaWMaxPct ?? (layer.hatch === 'insulation' ? 3.0 : layer.hatch === 'aerated' ? 6.0 : layer.hatch === 'air' ? 0 : 2.0),
    vaporResistanceRvp: layer.vaporResistanceRvp ?? mat?.vaporResistanceRvp,
  };
}

function computePlaneTemperatureAtOutC(
  tInC: number,
  tOutC: number,
  rPlain: number,
  rAtPlane: number,
): number {
  return tInC - ((tInC - tOutC) * rAtPlane) / rPlain;
}

/** Нормативная проверка защиты от переувлажнения по Разделу 8 СП 50.13330.2024 (п. 8.1–8.8, табл. 11–12). */
export function calculateSp50MoistureSection8(args: {
  layers: readonly WallThermalLayer[];
  tempInsideC: number;
  relHumidityInsidePct: number;
  alphaInside?: number;
  alphaOutside?: number;
  enclosureType?: ThermalEnclosureType;
  climate: Sp50MoistureClimate;
}): Sp50MoistureSection8Result {
  const aIn = args.alphaInside ?? 8.7;
  const aOut = args.alphaOutside ?? 23.0;
  const rSi = 1 / aIn;
  const rSe = 1 / aOut;
  const rhIn = Math.max(1, Math.min(100, args.relHumidityInsidePct));

  let xAcc = 0;
  let rAcc = rSi;
  let rVAcc = 0;
  const prepared: PreparedThermalLayer[] = args.layers.map(l => {
    const hatch = l.hatch ?? 'plaster';
    const isAirGap = hatch === 'air';
    const mu = Math.max(1e-7, l.muMgMhPa ?? 0.12);
    const spec = resolveMaterialSpec(l);
    const rLayer = (l.thicknessMm / 1000) / l.lambdaWMK;
    // П. 8.7 примечание 1: Rп замкнутой воздушной прослойки = 0
    const rVapor = isAirGap
      ? 0
      : (spec.vaporResistanceRvp && spec.vaporResistanceRvp > 0 && Math.abs(l.thicknessMm - (SP50_THERMAL_MATERIALS.find(m => m.id === l.materialId)?.defaultThicknessMm ?? l.thicknessMm)) < 1e-6)
        ? spec.vaporResistanceRvp
        : (l.thicknessMm / 1000) / mu;
    const item: PreparedThermalLayer = {
      name: l.name,
      thicknessMm: l.thicknessMm,
      lambdaWMK: l.lambdaWMK,
      mu,
      densityKgM3: spec.densityKgM3,
      deltaWMaxPct: spec.deltaWMaxPct,
      rLayer,
      rVapor,
      hatch,
      isAirGap,
      xStartMm: xAcc,
      xEndMm: xAcc + l.thicknessMm,
      rCumStart: rAcc,
      rCumEnd: rAcc + rLayer,
      rVaporCumStart: rVAcc,
      rVaporCumEnd: rVAcc + rVapor,
    };
    xAcc += l.thicknessMm;
    rAcc += rLayer;
    rVAcc += rVapor;
    return item;
  });

  const rPlain = rAcc + rSe;
  const rVaporTotal = rVAcc;
  const eInPa = sp50SaturationVaporPressurePa(args.tempInsideC) * (rhIn / 100);
  const { climate } = args;

  const emptyResult = (reason: string): Sp50MoistureSection8Result => ({
    applicable: false,
    reasonIfNotApplicable: reason,
    climateUsed: climate,
    rPlainCondM2CW: rPlain,
    rVaporTotal,
    eInPa,
    planeLocationKind: 'outer-surface',
    planePositionMm: xAcc,
    planeDescription: reason,
    rVaporToPlane: rVaporTotal,
    rVaporOutsidePlane: 0,
    tMuNegC: climate.tNegAvgC,
    e0Pa: 0,
    e1Pa: 0,
    e2Pa: 0,
    e3Pa: 0,
    eYearSatPa: 0,
    etaCoef: 0,
    rP1Required: 0,
    rP2Required: 0,
    rAtticRequired: null,
    rPRequired: 0,
    passesMoistureProtection: true,
    layerDiagnostics: [],
  });

  if (climate.z0Days <= 0) {
    return emptyResult('В пункте строительства нет месяцев со средней температурой ниже 0 °C (z0 = 0 сут): влагонакопление в отрицательный период не возникает.');
  }
  const deltaE = eInPa - climate.eNegAvgPa;
  const deltaT = args.tempInsideC - climate.tNegAvgC;
  if (deltaE <= 0 || deltaT <= 0) {
    return emptyResult('Парциальное давление пара или температура внутри не превышают наружные в период влагонакопления (Δe ≤ 0).');
  }

  // П. 8.5.1–8.5.3: вычисляем f_i(t_м.у) и t_м.у для каждого материального слоя
  const layerDiagnostics: Sp50MoistureLayerDiag[] = [];
  const tMuPerLayer: (number | null)[] = [];

  for (const l of prepared) {
    const tLeftC = computePlaneTemperatureAtOutC(args.tempInsideC, climate.tNegAvgC, rPlain, l.rCumStart);
    const tRightC = computePlaneTemperatureAtOutC(args.tempInsideC, climate.tNegAvgC, rPlain, l.rCumEnd);
    if (l.isAirGap) {
      tMuPerLayer.push(null);
      layerDiagnostics.push({ name: l.name, fComplex: 0, tMuC: tLeftC, tLeftC, tRightC, inLayer: false });
      continue;
    }
    const fComplex = (5330 * rVaporTotal * deltaT * l.mu) / (rPlain * deltaE * l.lambdaWMK);
    const tMuC = solveTmuFromComplexF(fComplex);
    const inLayer = tMuC <= tLeftC + 1e-6 && tMuC >= tRightC - 1e-6;
    tMuPerLayer.push(tMuC);
    layerDiagnostics.push({ name: l.name, fComplex, tMuC, tLeftC, tRightC, inLayer });
  }

  // П. 8.5.4–8.5.5: поиск плоскости максимального увлажнения
  const insideCandidates: number[] = [];
  for (let i = 0; i < prepared.length; i += 1) {
    if (layerDiagnostics[i].inLayer) insideCandidates.push(i);
  }

  let planeLocationKind: 'inside-layer' | 'layer-boundary' | 'outer-surface' = 'outer-surface';
  let chosenLayerIdx = -1;
  let chosenBoundaryAfterIdx = -1;
  let planePositionMm = xAcc;
  let rAtPlane = rAcc;
  let rVaporToPlane = rVaporTotal;
  let planeDescription = 'На наружной поверхности конструкции (внутри толщины плоскость не образуется)';

  if (insideCandidates.length > 0) {
    // П. 8.5.5: если обнаружены две плоскости — приоритет у слоя утеплителя
    chosenLayerIdx = insideCandidates.find(idx => prepared[idx].hatch === 'insulation') ?? insideCandidates[0];
    const l = prepared[chosenLayerIdx];
    const d = layerDiagnostics[chosenLayerIdx];
    const spanT = Math.max(1e-6, d.tLeftC - d.tRightC);
    const frac = Math.max(0, Math.min(1, (d.tLeftC - d.tMuC) / spanT));
    planeLocationKind = 'inside-layer';
    planePositionMm = l.xStartMm + frac * l.thicknessMm;
    rAtPlane = l.rCumStart + frac * l.rLayer;
    rVaporToPlane = l.rVaporCumStart + frac * l.rVapor;
    planeDescription = `Внутри слоя «${l.name}» на отм. ${planePositionMm.toFixed(0)} мм (п. 8.5.4)`;
  } else {
    // П. 8.5.5: стык двух соседних слоёв (у более холодного t_м.у выше t_гран, у более тёплого t_м.у ниже t_гран)
    const boundaryCandidates: number[] = [];
    for (let i = 0; i < prepared.length - 1; i += 1) {
      let jNext = i + 1;
      if (prepared[jNext].isAirGap && jNext + 1 < prepared.length) jNext += 1;
      if (prepared[i].isAirGap || prepared[jNext].isAirGap) continue;
      const tWarmMu = tMuPerLayer[i];
      const tColdMu = tMuPerLayer[jNext];
      if (tWarmMu === null || tColdMu === null) continue;
      const tBoundary = layerDiagnostics[i].tRightC;
      if (tWarmMu < tBoundary && tColdMu > tBoundary) {
        boundaryCandidates.push(i);
      }
    }
    if (boundaryCandidates.length > 0) {
      chosenBoundaryAfterIdx = boundaryCandidates.find(idx => prepared[idx].hatch === 'insulation') ?? boundaryCandidates[0];
      const lWarm = prepared[chosenBoundaryAfterIdx];
      let nextIdx = chosenBoundaryAfterIdx + 1;
      if (prepared[nextIdx]?.isAirGap && nextIdx + 1 < prepared.length) nextIdx += 1;
      const lCold = prepared[nextIdx];
      planeLocationKind = 'layer-boundary';
      planePositionMm = lWarm.xEndMm;
      rAtPlane = lWarm.rCumEnd;
      rVaporToPlane = lWarm.rVaporCumEnd;
      planeDescription = `На стыке слоёв «${lWarm.name}» / «${lCold.name}» на отм. ${planePositionMm.toFixed(0)} мм (п. 8.5.5)`;
    }
  }

  const rVaporOutsidePlane = Math.max(0, rVaporTotal - rVaporToPlane);

  // Температуры в плоскости максимального увлажнения по п. 8.1 и 8.8
  const tMuNegC = computePlaneTemperatureAtOutC(args.tempInsideC, climate.tNegAvgC, rPlain, rAtPlane);
  const t1PlaneC = computePlaneTemperatureAtOutC(args.tempInsideC, climate.t1C, rPlain, rAtPlane);
  const t2PlaneC = computePlaneTemperatureAtOutC(args.tempInsideC, climate.t2C, rPlain, rAtPlane);
  // Примечание к п. 8.1: для летнего периода theta_3 >= t_3
  const t3PlaneC = Math.max(computePlaneTemperatureAtOutC(args.tempInsideC, climate.t3C, rPlain, rAtPlane), climate.t3C);
  const eInSummerPa = Math.max(eInPa, climate.e3OutsidePa);

  const e0Pa = sp50SaturationVaporPressurePa(tMuNegC);
  const e1Pa = climate.z1Months > 0 ? sp50SaturationVaporPressurePa(t1PlaneC) : 0;
  const e2Pa = climate.z2Months > 0 ? sp50SaturationVaporPressurePa(t2PlaneC) : 0;
  const e3Pa = climate.z3Months > 0 ? sp50SaturationVaporPressurePa(t3PlaneC) : 0;
  // Формула (8.4)
  const eYearSatPa = (e1Pa * climate.z1Months + e2Pa * climate.z2Months + e3Pa * climate.z3Months) / 12;

  const materialLayersCount = prepared.filter(l => !l.isAirGap).length;

  let rP1Required = 0;
  let rP2Required = 0;
  let etaCoef = 0;

  if (rVaporOutsidePlane > 1e-6 && planeLocationKind !== 'outer-surface') {
    // Формула (8.1): Rп1^тр = (e_в - E) * R_п.н / (E - e_н)
    const eForYear = climate.z3Months > 0 ? (eInPa * (12 - climate.z3Months) + eInSummerPa * climate.z3Months) / 12 : eInPa;
    if (eForYear > eYearSatPa) {
      if (eYearSatPa <= climate.eYearAvgPa) {
        rP1Required = Number.POSITIVE_INFINITY;
      } else {
        rP1Required = ((eForYear - eYearSatPa) * rVaporOutsidePlane) / (eYearSatPa - climate.eYearAvgPa);
      }
    }

    // Формула (8.5): eta = 0.0024 * (E0 - e_н,отр) * z0 / R_п.н
    etaCoef = (0.0024 * (e0Pa - climate.eNegAvgPa) * climate.z0Days) / rVaporOutsidePlane;

    // Формула (8.2): rho_w * delta_w * deltaW
    let capacityTerm = 0;
    if (planeLocationKind === 'inside-layer' && chosenLayerIdx >= 0) {
      const l = prepared[chosenLayerIdx];
      // П. 8.1: 2/3 толщины для однородной (однослойной) конструкции или полная толщина слоя многослойной
      const deltaWM = materialLayersCount === 1 ? (2 / 3) * (l.thicknessMm / 1000) : l.thicknessMm / 1000;
      capacityTerm = l.densityKgM3 * deltaWM * l.deltaWMaxPct;
    } else if (planeLocationKind === 'layer-boundary' && chosenBoundaryAfterIdx >= 0) {
      const l1 = prepared[chosenBoundaryAfterIdx];
      let nextIdx = chosenBoundaryAfterIdx + 1;
      if (prepared[nextIdx]?.isAirGap && nextIdx + 1 < prepared.length) nextIdx += 1;
      const l2 = prepared[nextIdx];
      capacityTerm =
        l1.densityKgM3 * (0.5 * (l1.thicknessMm / 1000)) * l1.deltaWMaxPct +
        (l2 ? l2.densityKgM3 * (0.5 * (l2.thicknessMm / 1000)) * l2.deltaWMaxPct : 0);
    }

    const numP2 = 0.0024 * climate.z0Days * (eInPa - e0Pa);
    const denP2 = capacityTerm + etaCoef;
    if (numP2 > 0) {
      rP2Required = denP2 > 1e-9 ? numP2 / denP2 : Number.POSITIVE_INFINITY;
    }
  }

  // П. 8.2, формула (8.6): дополнительное условие для чердачных перекрытий
  const rAtticRequired = args.enclosureType === 'slab-attic'
    ? 0.0012 * Math.max(0, eInPa - climate.eNegAvgPa)
    : null;

  const rPRequired = Math.max(rP1Required, rP2Required, rAtticRequired ?? 0);
  const passesMoistureProtection = Number.isFinite(rPRequired)
    ? rVaporToPlane >= rPRequired - 1e-6
    : false;

  return {
    applicable: true,
    climateUsed: climate,
    rPlainCondM2CW: rPlain,
    rVaporTotal,
    eInPa,
    planeLocationKind,
    planePositionMm,
    planeDescription,
    rVaporToPlane,
    rVaporOutsidePlane,
    tMuNegC,
    e0Pa,
    e1Pa,
    e2Pa,
    e3Pa,
    eYearSatPa,
    etaCoef,
    rP1Required,
    rP2Required,
    rAtticRequired,
    rPRequired,
    passesMoistureProtection,
    layerDiagnostics,
  };
}

export function calculateWallThermalSp50(args: {
  layers: readonly WallThermalLayer[];
  tempInsideC: number;
  tempOutsideC: number;
  relHumidityInsidePct: number;
  relHumidityOutsidePct?: number;
  requiredRM2KW: number;
  alphaInside?: number;
  alphaOutside?: number;
  homogeneityFactorR?: number;
  enclosureType?: ThermalEnclosureType;
  moistureClimate?: Sp50MoistureClimate;
}) {
  if (!args.layers.length) throw new RangeError('Добавьте хотя бы один слой ограждения.');
  for (const l of args.layers) {
    pos(l.thicknessMm, `Толщина слоя «${l.name}»`);
    pos(l.lambdaWMK, `Теплопроводность λ «${l.name}»`);
  }
  pos(args.requiredRM2KW, 'Требуемое сопротивление R_тр');

  const aIn = args.alphaInside ?? 8.7;
  const aOut = args.alphaOutside ?? 23.0;
  const rHomog = Math.max(0.2, Math.min(1.0, args.homogeneityFactorR ?? 1.0));
  const rSi = 1 / aIn;
  const rSe = 1 / aOut;
  const layerRs = args.layers.map(l => {
    const hatch = l.hatch ?? 'plaster';
    const isAirGap = hatch === 'air';
    const mu = Math.max(1e-7, l.muMgMhPa ?? 0.12);
    const matDefaultThick = l.materialId ? SP50_THERMAL_MATERIALS.find(m => m.id === l.materialId)?.defaultThicknessMm : undefined;
    const matRvp = l.materialId ? SP50_THERMAL_MATERIALS.find(m => m.id === l.materialId)?.vaporResistanceRvp : undefined;
    const directRvp = l.vaporResistanceRvp ?? (matDefaultThick !== undefined && Math.abs(l.thicknessMm - matDefaultThick) < 1e-6 ? matRvp : undefined);
    return {
      ...l,
      hatch,
      mu,
      rLayer: (l.thicknessMm / 1000) / l.lambdaWMK,
      // П. 8.7 прим. 1: сопротивление паропроницанию замкнутой воздушной прослойки равно 0
      rVapor: isAirGap ? 0 : (directRvp && directRvp > 0 ? directRvp : (l.thicknessMm / 1000) / mu),
    };
  });
  const rPlain = rSi + layerRs.reduce((s, l) => s + l.rLayer, 0) + rSe;
  const rTotal = rPlain * rHomog;

  const deltaT = args.tempInsideC - args.tempOutsideC;
  const qHeatFluxWM2 = deltaT / rPlain;

  const rhIn = Math.max(1, Math.min(100, args.relHumidityInsidePct));
  const rhOut = Math.max(1, Math.min(100, args.relHumidityOutsidePct ?? 80));
  const eInPa = saturationVaporPressurePa(args.tempInsideC) * (rhIn / 100);
  const eOutPa = saturationVaporPressurePa(args.tempOutsideC) * (rhOut / 100);
  const rVaporTotal = layerRs.reduce((s, l) => s + l.rVapor, 0);

  const totalThicknessMm = layerRs.reduce((s, l) => s + l.thicknessMm, 0);
  const boundaries: ThermalLayerBoundary[] = [];
  let rAcc = rSi;
  let rVAcc = 0;
  let xAccMm = 0;

  const tempInnerSurfaceC = args.tempInsideC - qHeatFluxWM2 * rSi;
  boundaries.push({
    label: 'Внутренняя поверхность',
    xMm: 0,
    tempC: tempInnerSurfaceC,
    rCumulative: rAcc,
    vaporPressurePa: eInPa,
    satPressurePa: saturationVaporPressurePa(tempInnerSurfaceC),
  });

  for (const l of layerRs) {
    rAcc += l.rLayer;
    rVAcc += l.rVapor;
    xAccMm += l.thicknessMm;
    const tBound = args.tempInsideC - qHeatFluxWM2 * rAcc;
    const eBound = rVaporTotal > 0 ? eInPa - (eInPa - eOutPa) * (rVAcc / rVaporTotal) : eInPa;
    boundaries.push({
      label: `После «${l.name}»`,
      xMm: xAccMm,
      tempC: tBound,
      rCumulative: rAcc,
      vaporPressurePa: eBound,
      satPressurePa: saturationVaporPressurePa(tBound),
    });
  }

  // Точка росы воздуха помещения по формуле Магнуса
  const aM = 17.27;
  const bM = 237.7;
  const gamma = (aM * args.tempInsideC) / (bM + args.tempInsideC) + Math.log(rhIn / 100);
  const dewPointC = (bM * gamma) / (aM - gamma);

  // Непрерывный профиль температуры t(x) и оценочной точки росы при t5,0.92 (визуальный индикатор, не заменяет разд. 8!)
  const profilePoints: ThermalProfilePoint[] = [];
  let xStartMm = 0;
  let rPrev = rSi;
  let rVPrev = 0;
  for (const l of layerRs) {
    const subSteps = Math.max(4, Math.min(25, Math.ceil(l.thicknessMm / 10)));
    for (let s = 0; s <= subSteps; s += 1) {
      if (xStartMm > 0 && s === 0) continue;
      const frac = s / subSteps;
      const xMm = xStartMm + frac * l.thicknessMm;
      const rHere = rPrev + frac * l.rLayer;
      const rVHere = rVPrev + frac * l.rVapor;
      const tHere = args.tempInsideC - qHeatFluxWM2 * rHere;
      const eHere = rVaporTotal > 0 ? eInPa - (eInPa - eOutPa) * (rVHere / rVaporTotal) : eInPa;
      const eSatHere = saturationVaporPressurePa(tHere);
      profilePoints.push({
        xMm,
        tempC: tHere,
        dewPointC: dewPointFromVaporPressureC(eHere),
        vaporPressurePa: eHere,
        satPressurePa: eSatHere,
        isCondensing: eHere >= eSatHere,
      });
    }
    xStartMm += l.thicknessMm;
    rPrev += l.rLayer;
    rVPrev += l.rVapor;
  }

  // Нахождение отметки пересечения t(x) = t_р (комнатная точка росы при t5,0.92) внутри толщи
  let dewPointPositionMm: number | null = null;
  let dewPointLayerName: string | null = null;
  for (let i = 1; i < profilePoints.length; i += 1) {
    const p0 = profilePoints[i - 1];
    const p1 = profilePoints[i];
    if ((p0.tempC >= dewPointC && p1.tempC <= dewPointC) || (p0.tempC <= dewPointC && p1.tempC >= dewPointC)) {
      const denom = p0.tempC - p1.tempC;
      const frac = Math.abs(denom) > 1e-6 ? (p0.tempC - dewPointC) / denom : 0;
      dewPointPositionMm = p0.xMm + frac * (p1.xMm - p0.xMm);
      break;
    }
  }
  if (dewPointPositionMm !== null) {
    let acc = 0;
    for (const l of layerRs) {
      acc += l.thicknessMm;
      if (dewPointPositionMm <= acc + 1e-6) { dewPointLayerName = l.name; break; }
    }
  }

  // Ориентировочная зона пересечения e(x) >= E(t(x)) в холодной пятидневке t5,0.92 (справочно!)
  const condPts = profilePoints.filter(p => p.isCondensing);
  const condensationZoneMm = condPts.length > 0
    ? { startMm: condPts[0].xMm, endMm: condPts[condPts.length - 1].xMm }
    : null;

  const moistureSection8 = args.moistureClimate
    ? calculateSp50MoistureSection8({
      layers: args.layers,
      tempInsideC: args.tempInsideC,
      relHumidityInsidePct: rhIn,
      alphaInside: aIn,
      alphaOutside: aOut,
      enclosureType: args.enclosureType,
      climate: args.moistureClimate,
    })
    : undefined;

  const passesR = rTotal >= args.requiredRM2KW;
  const noSurfaceCondensation = tempInnerSurfaceC > dewPointC;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Приведённое сопротивление теплопередаче R0',
      formula: 'R0 = (1/α_в + Σ(δ_i / λ_i) + 1/α_н) · r',
      substitution: `(${layerRs.map(l => `${(l.thicknessMm / 1000).toFixed(3)}/${l.lambdaWMK}`).join(' + ')}) · ${rHomog.toFixed(2)}`,
      result: `${rTotal.toFixed(2)} м²·°C/Вт (норм. ${args.requiredRM2KW})`,
      clauseRef: 'СП 50.13330.2024 п. 5.1, 5.4',
    },
    {
      stepTitle: 'Температура внутренней поверхности (п. 5.7) и профиль при t5,0.92 (справочно)',
      formula: 'τ_в = t_в − (t_в − t_н) / (R_усл · α_в);  t(x) = t_р при t5,0.92',
      result: `τ_в=${tempInnerSurfaceC.toFixed(1)} °C, t_р=${dewPointC.toFixed(1)} °C` +
        (condensationZoneMm ? ` · ориентировочная зона пересечения при t5,0.92: ${condensationZoneMm.startMm.toFixed(0)}–${condensationZoneMm.endMm.toFixed(0)} мм` : ' · при t5,0.92 пересечения e(x)≥E(t) нет'),
      clauseRef: 'СП 50.13330.2024 п. 5.7 (график при t5,0.92 — справочно)',
    },
  ];
  if (moistureSection8) {
    steps.push({
      stepTitle: 'Защита от переувлажнения по годовому балансу влаги (Разд. 8)',
      formula: 'R_п ≥ max(R_п1^тр, R_п2^тр) по ф. (8.1)–(8.13), табл. 11–12',
      result: moistureSection8.applicable
        ? `R_п = ${moistureSection8.rVaporToPlane.toFixed(2)} ${moistureSection8.passesMoistureProtection ? '≥' : '<'} R_п^тр = ${Number.isFinite(moistureSection8.rPRequired) ? moistureSection8.rPRequired.toFixed(2) : '∞'} (${moistureSection8.planeDescription})`
        : (moistureSection8.reasonIfNotApplicable ?? 'Не применимо (z0 = 0)'),
      clauseRef: 'СП 50.13330.2024 разд. 8 (п. 8.1–8.8)',
    });
  }

  return {
    rTotal,
    rPlain,
    totalThicknessMm,
    requiredRM2KW: args.requiredRM2KW,
    tempInnerSurfaceC,
    dewPointC,
    dewPointPositionMm,
    dewPointLayerName,
    condensationZoneMm,
    moistureSection8,
    passesR,
    noSurfaceCondensation,
    boundaries,
    profilePoints,
    layerBreakdown: layerRs.map(l => ({ name: l.name, thicknessMm: l.thicknessMm, lambdaWMK: l.lambdaWMK, mu: l.mu, rLayer: l.rLayer, rVapor: l.rVapor, hatch: l.hatch })),
    steps,
  };
}

// 6б. Узлы опирания, термовкладыши и спецификация ВОР/ПТО по приведённому R0^пр (СП 50.13330.2024 разд. 5.2, Прил. Е)
export type SlabJointThermoOption = 'none-solid' | 'perforated-thermo' | 'facade-slab-cover' | 'custom';

export interface ThermalVorDraftItem {
  code: string;
  name: string;
  unitLabel: 'м³' | 'м²' | 'м' | 'шт';
  plannedQuantity: number;
  normativeMaterialQty: number;
  note: string;
}

export interface ThermalBridgesAndVorResult {
  rConditionalM2KW: number;
  rReducedM2KW: number;
  homogeneityFactorR: number;
  heatLossSharePct: number;
  slabPsiWPerMK: number;
  deltaUBridgesWPerM2K: number;
  estimatedNodeTempC: number;
  nodeAboveDewPoint: boolean;
  passesReducedR: boolean;
  thermoBreakLengthM: number;
  thermoBreakVolumeM3: number;
  vorItems: ThermalVorDraftItem[];
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateThermalBridgesAndVor(args: {
  rConditionalM2KW: number;
  requiredRM2KW: number;
  tempInsideC: number;
  tempOutsideC: number;
  dewPointC: number;
  facadeAreaM2: number;
  slabJointLengthM: number;
  slabJointOption: SlabJointThermoOption;
  /** Доля ж/б перемычки по длине узла с термовкладышами (0.1..0.8), по умолч. 0.25 */
  concreteBridgeShare?: number;
  /** Толщина (глубина) термовкладыша в шве, мм (по умолч. 100) */
  thermoBreakDepthMm?: number;
  /** Толщина (высота) ж/б плиты перекрытия в узле, мм (по умолч. 200) */
  slabThicknessMm?: number;
  customSlabPsiWPerMK?: number;
  windowRevealLengthM?: number;
  windowRevealPsiWPerMK?: number;
  pointFastenersCount?: number;
  pointChiWPerK?: number;
  layers: readonly WallThermalLayer[];
}): ThermalBridgesAndVorResult {
  pos(args.rConditionalM2KW, 'Условное сопротивление R_усл');
  pos(args.facadeAreaM2, 'Площадь фрагмента ограждения A, м²');
  nonNeg(args.slabJointLengthM, 'Протяжённость узлов опирания L_пл, м');
  const concreteShare = Math.min(0.9, Math.max(0.05, args.concreteBridgeShare ?? 0.25));
  const tbDepthMm = Math.max(20, args.thermoBreakDepthMm ?? 100);
  const slabThkMm = Math.max(80, args.slabThicknessMm ?? 200);
  const winLen = Math.max(0, args.windowRevealLengthM ?? 0);
  const winPsi = Math.max(0, args.windowRevealPsiWPerMK ?? 0.06);
  const pointCount = Math.max(0, Math.round(args.pointFastenersCount ?? Math.ceil(args.facadeAreaM2 * 6)));
  const pointChi = Math.max(0, args.pointChiWPerK ?? 0.004);

  let slabPsiWPerMK = 0.65;
  let fRsi = 0.68;
  if (args.slabJointOption === 'perforated-thermo') {
    slabPsiWPerMK = 0.08 + 0.55 * concreteShare;
    fRsi = Math.max(0.65, 0.91 - 0.32 * concreteShare);
  } else if (args.slabJointOption === 'facade-slab-cover') {
    slabPsiWPerMK = 0.07;
    fRsi = 0.91;
  } else if (args.slabJointOption === 'custom') {
    slabPsiWPerMK = Math.max(0, args.customSlabPsiWPerMK ?? 0.20);
    fRsi = slabPsiWPerMK > 0.4 ? 0.70 : slabPsiWPerMK > 0.2 ? 0.80 : 0.88;
  }

  const uCond = 1 / args.rConditionalM2KW;
  const deltaUBridgesWPerM2K =
    (slabPsiWPerMK * args.slabJointLengthM + winPsi * winLen + pointChi * pointCount) / args.facadeAreaM2;
  const uReduced = uCond + deltaUBridgesWPerM2K;
  const rReducedM2KW = 1 / uReduced;
  const homogeneityFactorR = rReducedM2KW / args.rConditionalM2KW;
  const heatLossSharePct = (deltaUBridgesWPerM2K / uReduced) * 100;
  const estimatedNodeTempC = args.tempOutsideC + fRsi * (args.tempInsideC - args.tempOutsideC);
  const nodeAboveDewPoint = estimatedNodeTempC > args.dewPointC;
  const passesReducedR = rReducedM2KW >= args.requiredRM2KW;

  const thermoBreakLengthM =
    args.slabJointOption === 'perforated-thermo' ? args.slabJointLengthM * (1 - concreteShare) : 0;
  const thermoBreakVolumeM3 = thermoBreakLengthM * (tbDepthMm / 1000) * (slabThkMm / 1000);

  const vorItems: ThermalVorDraftItem[] = [];
  args.layers.forEach((l, idx) => {
    const isRoll = l.hatch === 'membrane' || l.thicknessMm < 5;
    if (isRoll) {
      const areaOrder = Number((args.facadeAreaM2 * 1.10).toFixed(2));
      vorItems.push({
        code: `ТР-${idx + 1}`,
        name: `Устройство слоя: ${l.name}`,
        unitLabel: 'м²',
        plannedQuantity: areaOrder,
        normativeMaterialQty: areaOrder,
        note: `Толщина ${l.thicknessMm} мм, запас +10% на нахлёст (площадь ${args.facadeAreaM2} м²)`,
      });
    } else {
      const wasteFactor = l.hatch === 'insulation' ? 1.03 : l.hatch === 'plaster' ? 1.05 : 1.02;
      const volOrder = Number((args.facadeAreaM2 * (l.thicknessMm / 1000) * wasteFactor).toFixed(3));
      vorItems.push({
        code: `ТР-${idx + 1}`,
        name: `${l.name} (δ=${l.thicknessMm} мм)`,
        unitLabel: 'м³',
        plannedQuantity: volOrder,
        normativeMaterialQty: volOrder,
        note: `Площадь ${args.facadeAreaM2} м², запас ${((wasteFactor - 1) * 100).toFixed(0)}%, λ=${l.lambdaWMK}`,
      });
    }
  });

  if (thermoBreakLengthM > 0) {
    vorItems.push({
      code: 'ТР-ТВ',
      name: `Термовкладыши узла перекрытия (${tbDepthMm}×${slabThkMm} мм)`,
      unitLabel: 'м',
      plannedQuantity: Number(thermoBreakLengthM.toFixed(2)),
      normativeMaterialQty: Number(thermoBreakLengthM.toFixed(2)),
      note: `Перфорация ж/б ${(concreteShare * 100).toFixed(0)}%, чистый объём ЭППС ${thermoBreakVolumeM3.toFixed(3)} м³`,
    });
  }
  if (pointCount > 0 && args.layers.some(l => l.hatch === 'insulation')) {
    vorItems.push({
      code: 'ТР-КР',
      name: 'Тарельчатые дюбели / фасадный крепёж утеплителя',
      unitLabel: 'шт',
      plannedQuantity: pointCount,
      normativeMaterialQty: pointCount,
      note: `Точечные связи χ=${pointChi} Вт/°C (${(pointCount / args.facadeAreaM2).toFixed(1)} шт/м²)`,
    });
  }

  const warnings: string[] = [
    'Справочные коэффициенты ψ, χ и температурный фактор f_Rsi носят оценочный характер (Прил. Е СП 50.13330.2024); ответственные узлы проверяйте 2D расчётом температурного поля.',
  ];
  if (!passesReducedR && args.rConditionalM2KW >= args.requiredRM2KW) {
    warnings.push(`ВНИМАНИЕ: гладь стены проходит (${args.rConditionalM2KW.toFixed(2)} ≥ ${args.requiredRM2KW.toFixed(2)}), но из-за тепловых мостов R0^пр = ${rReducedM2KW.toFixed(2)} ниже нормы!`);
  }
  if (!nodeAboveDewPoint) {
    warnings.push(`Ожидаемая температура в узле опирания (${estimatedNodeTempC.toFixed(1)} °C) ниже точки росы помещения (${args.dewPointC.toFixed(1)} °C): применяйте термовкладыш или внешнее утепление торца.`);
  }

  return {
    rConditionalM2KW: args.rConditionalM2KW,
    rReducedM2KW,
    homogeneityFactorR,
    heatLossSharePct,
    slabPsiWPerMK,
    deltaUBridgesWPerM2K,
    estimatedNodeTempC,
    nodeAboveDewPoint,
    passesReducedR,
    thermoBreakLengthM,
    thermoBreakVolumeM3,
    vorItems,
    warnings,
    steps: [
      {
        stepTitle: 'Удельные потери через линейные и точечные узлы',
        formula: 'ΔU_узл = (ψ_пл·L_пл + ψ_отк·L_отк + χ·n) / A',
        substitution: `(${slabPsiWPerMK.toFixed(3)}·${args.slabJointLengthM} + ${winPsi}·${winLen} + ${pointChi}·${pointCount}) / ${args.facadeAreaM2}`,
        result: `${deltaUBridgesWPerM2K.toFixed(4)} Вт/(м²·°C) (${heatLossSharePct.toFixed(1)}% потерь)`,
        clauseRef: 'СП 50.13330.2024 п. 5.2, Прил. Е',
      },
      {
        stepTitle: 'Приведённое сопротивление R0^пр и однородность r',
        formula: 'R0^пр = 1 / (1/R_усл + ΔU_узл);  r = R0^пр / R_усл',
        result: `R0^пр = ${rReducedM2KW.toFixed(2)} м²·°C/Вт; r = ${homogeneityFactorR.toFixed(3)}`,
        clauseRef: 'СП 50.13330.2024 ф. (5.2)',
      },
      {
        stepTitle: 'Оценочная температура узла опирания τ_узел',
        formula: 'τ_узел = t_н + f_Rsi · (t_в − t_н)',
        result: `${estimatedNodeTempC.toFixed(1)} °C (t_р = ${args.dewPointC.toFixed(1)} °C)`,
        clauseRef: 'Оценка примыкания',
      },
    ],
  };
}

// 7. Чек-листы приёмки (Этап 6.9)
export interface QualityChecklistTemplate {
  id: string;
  title: string;
  normRef: string;
  items: readonly string[];
}

export const QUALITY_CHECKLISTS: readonly QualityChecklistTemplate[] = [
  {
    id: 'rebar-pre-pour',
    title: 'Приёмка арматуры перед бетонированием',
    normRef: 'СП 63.13330, СП 70.13330',
    items: [
      'Диаметры, класс и шаг стержней соответствуют рабочим чертежам КЖ',
      'Обеспечены длины нахлёста и анкеровки в расчётных сечениях',
      'Установлены пластиковые фиксаторы защитного слоя бетона',
      'Очищена опалубка от мусора, снега и ржавчины',
      'Оформлен АОСР и приложены сертификаты на арматуру',
    ],
  },
  {
    id: 'roof-hydro',
    title: 'Контроль устройства кровли и гидроизоляции',
    normRef: 'СП 17.13330, СП 71.13330',
    items: [
      'Проверен уклон основания и сухость/огрунтовка поверхности',
      'Соблюдены величины нахлёстов рулонных слоёв (≥ 80–100 мм)',
      'Выполнены примыкания к парапетам, воронкам и вентшахтам',
      'Проведены испытания на герметичность / визуальный контроль швов',
    ],
  },
];
