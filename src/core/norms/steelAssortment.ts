import { REBAR_DIAMETERS_MM, REBAR_GRADE_PARAMS, getRebarSectionSpec } from '../field/rebar';

/**
 * Сортамент стального проката и арматуры (справочные таблицы для подбора и проверки).
 * Двутавры — ГОСТ 35087-2024 (ранее ГОСТ Р 57837-2017); швеллеры — ГОСТ 8240-97;
 * уголки — ГОСТ 8509-93; профильные трубы — ГОСТ 30245-2012; арматура — ГОСТ 34028-2016.
 * Значения для позиций без прямого табличного источника (трубы, часть уголков) вычислены
 * по геометрии сечения без учёта скруглений — уточняйте по ГОСТ перед выпуском документации.
 */

export type SteelProfileFamily = 'i-beam' | 'channel' | 'tube' | 'angle';

export interface SteelIBeamProfile {
  id: string;
  family?: SteelProfileFamily;
  name: string;
  hMm: number;
  bMm: number;
  areaCm2: number;
  ixCm4: number;
  wxCm3: number;
  massKgPerM: number;
  /** Толщина стенки s по сортаменту, мм. */
  webThicknessMm?: number;
  /** Толщина полки t по сортаменту, мм. */
  flangeThicknessMm?: number;
  /** Момент инерции I_y (слабая ось) по сортаменту, см⁴. */
  iyCm4?: number;
  wyCm3?: number;
  /** Стандарт сортамента. */
  standard?: string;
}

export const STEEL_ASSORTMENT_SOURCE_NOTE =
  'Двутавры — ГОСТ 35087-2024 (Б/Ш/К), швеллеры — ГОСТ 8240-97 (серия П), уголки — ГОСТ 8509-93, профильные трубы — ГОСТ 30245-2012, арматура — ГОСТ 34028-2016. Часть характеристик труб и уголков вычислена по геометрии сечения без учёта скруглений; значения справочные — уточняйте по ГОСТ и сертификату металлопроката.';

const STEEL_DENSITY = 7850;

const round = (value: number, digits = 2) => Number(value.toFixed(digits));
const massFromAreaCm2 = (areaCm2: number) => round((areaCm2 * STEEL_DENSITY) / 1e4, 2);

function estimateIBeamIyCm4(hMm: number, bMm: number, sMm: number, tMm: number): number {
  const iyMm4 = (2 * (tMm * bMm ** 3)) / 12 + ((hMm - 2 * tMm) * sMm ** 3) / 12;
  return round(iyMm4 / 1e4, 1);
}

function ibeam(
  id: string,
  name: string,
  hMm: number,
  bMm: number,
  sMm: number,
  tMm: number,
  areaCm2: number,
  ixCm4: number,
  wxCm3: number,
  massKgPerM: number,
  standard = 'ГОСТ 35087-2024',
): SteelIBeamProfile {
  return {
    id, family: 'i-beam', name, hMm, bMm, areaCm2, ixCm4, wxCm3, massKgPerM,
    webThicknessMm: sMm, flangeThicknessMm: tMm,
    iyCm4: estimateIBeamIyCm4(hMm, bMm, sMm, tMm),
    standard,
  };
}

/** Действующий сортамент двутавров (ГОСТ 35087-2024): Б, Ш и К, базовые позиции сохранены. */
export const STEEL_IBEAM_CATALOG: readonly SteelIBeamProfile[] = [
  // Базовые позиции (используются расчётными модулями и тестами)
  { id: '16B1', family: 'i-beam', name: '16Б1', hMm: 157, bMm: 82, areaCm2: 16.2, ixCm4: 689, wxCm3: 87.8, massKgPerM: 12.7, webThicknessMm: 4.0, flangeThicknessMm: 5.9, standard: 'ГОСТ 35087-2024' },
  { id: '18B1', family: 'i-beam', name: '18Б1', hMm: 177, bMm: 91, areaCm2: 19.6, ixCm4: 1063, wxCm3: 120.1, massKgPerM: 15.4, webThicknessMm: 4.3, flangeThicknessMm: 6.5, standard: 'ГОСТ 35087-2024' },
  { id: '20B1', family: 'i-beam', name: '20Б1', hMm: 199, bMm: 99, areaCm2: 26.8, ixCm4: 1844, wxCm3: 185.3, massKgPerM: 21.0, standard: 'ГОСТ 35087-2024' },
  { id: '25B1', family: 'i-beam', name: '25Б1', hMm: 248, bMm: 124, areaCm2: 32.7, ixCm4: 3541, wxCm3: 285.5, massKgPerM: 25.7, standard: 'ГОСТ 35087-2024' },
  { id: '30B1', family: 'i-beam', name: '30Б1', hMm: 296, bMm: 149, areaCm2: 42.0, ixCm4: 6320, wxCm3: 427.0, massKgPerM: 32.9, webThicknessMm: 5.5, flangeThicknessMm: 8.0, iyCm4: 442.0, standard: 'ГОСТ 35087-2024' },
  { id: '35B1', family: 'i-beam', name: '35Б1', hMm: 346, bMm: 174, areaCm2: 53.3, ixCm4: 11120, wxCm3: 642.8, massKgPerM: 41.8, standard: 'ГОСТ 35087-2024' },
  { id: '40B1', family: 'i-beam', name: '40Б1', hMm: 396, bMm: 199, areaCm2: 72.1, ixCm4: 20030, wxCm3: 1011.6, massKgPerM: 56.6, standard: 'ГОСТ 35087-2024' },
  { id: '20SH1', family: 'i-beam', name: '20Ш1', hMm: 193, bMm: 150, areaCm2: 39.0, ixCm4: 2670, wxCm3: 276.7, massKgPerM: 30.6, standard: 'ГОСТ 35087-2024' },
  { id: '25SH1', family: 'i-beam', name: '25Ш1', hMm: 244, bMm: 175, areaCm2: 56.2, ixCm4: 6046, wxCm3: 495.6, massKgPerM: 44.1, standard: 'ГОСТ 35087-2024' },
  { id: '30SH1', family: 'i-beam', name: '30Ш1', hMm: 294, bMm: 200, areaCm2: 72.4, ixCm4: 11340, wxCm3: 771.4, massKgPerM: 56.8, standard: 'ГОСТ 35087-2024' },
  { id: '20K1', family: 'i-beam', name: '20К1', hMm: 195, bMm: 200, areaCm2: 52.8, ixCm4: 3686, wxCm3: 378.1, massKgPerM: 41.5, standard: 'ГОСТ 35087-2024' },
  { id: '25K1', family: 'i-beam', name: '25К1', hMm: 246, bMm: 249, areaCm2: 79.6, ixCm4: 8748, wxCm3: 711.2, massKgPerM: 62.5, standard: 'ГОСТ 35087-2024' },
  { id: '30K1', family: 'i-beam', name: '30К1', hMm: 296, bMm: 299, areaCm2: 107.6, ixCm4: 17110, wxCm3: 1156.0, massKgPerM: 84.5, standard: 'ГОСТ 35087-2024' },
  // Балочные (Б)
  ibeam('12B1', '12Б1', 117.6, 64, 3.8, 5.1, 11.03, 257, 43.8, 8.7),
  ibeam('12B2', '12Б2', 120, 64, 4.4, 6.3, 13.21, 318, 53, 10.4),
  ibeam('14B1', '14Б1', 137.4, 73, 3.8, 5.6, 13.39, 435, 63.3, 10.5),
  ibeam('14B2', '14Б2', 140, 73, 4.7, 6.9, 16.43, 541, 77.3, 12.9),
  ibeam('16B2', '16Б2', 160, 82, 5, 7.4, 20.09, 869, 108.7, 15.8),
  ibeam('18B2', '18Б2', 180, 91, 5.3, 8, 23.95, 1317, 146.3, 18.8),
  ibeam('25B2', '25Б2', 250, 125, 6, 9, 37.66, 4052, 324.2, 29.6),
  ibeam('30B2', '30Б2', 300, 150, 6.5, 9, 46.78, 7210, 480.6, 36.7),
  ibeam('35B2', '35Б2', 350, 175, 7, 11, 63.14, 13560, 774.8, 49.6),
  ibeam('40B2', '40Б2', 400, 200, 8, 13, 84.12, 23706, 1185.3, 66),
  ibeam('45B1', '45Б1', 446, 199, 8, 12, 84.3, 28699, 1287, 66.2),
  ibeam('45B2', '45Б2', 450, 200, 9, 14, 96.76, 33453, 1496.8, 76),
  ibeam('50B1', '50Б1', 492, 199, 8.8, 12, 92.38, 36845, 1497.9, 72.5),
  ibeam('50B2', '50Б2', 496, 199, 9, 14, 101.27, 41872, 1688.4, 79.5),
  ibeam('55B1', '55Б1', 543, 220, 9.5, 13.5, 113.36, 55682, 2050.9, 89),
  ibeam('55B2', '55Б2', 547, 220, 10, 15.5, 124.75, 62790, 2295.8, 97.9),
  ibeam('60B1', '60Б1', 596, 199, 10, 15, 120.45, 68721, 2306.1, 94.6),
  ibeam('60B2', '60Б2', 600, 200, 11, 17, 134.45, 77638, 2587.9, 105.5),
  // Широкополочные (Ш)
  ibeam('35SH1', '35Ш1', 334, 249, 8, 11, 83.17, 17108, 1024.4, 65.3),
  ibeam('35SH2', '35Ш2', 340, 250, 9, 14, 101.51, 21678, 1275.2, 79.7),
  ibeam('40SH1', '40Ш1', 383, 299, 9.5, 12.5, 112.91, 30556, 1595.6, 88.6),
  ibeam('40SH2', '40Ш2', 390, 300, 10, 16, 135.95, 38676, 1983.4, 106.7),
  ibeam('45SH1', '45Ш1', 440, 300, 11, 18, 157.38, 56072, 2548.7, 123.5),
  ibeam('45SH2', '45Ш2', 446, 302, 13, 21, 184.3, 66379, 2976.6, 144.7),
  ibeam('50SH1', '50Ш1', 482, 300, 11, 15, 145.52, 60371, 2505, 114.2),
  ibeam('50SH2', '50Ш2', 487, 300, 14.5, 17.5, 176.34, 71867, 2951.4, 138.4),
  ibeam('50SH3', '50Ш3', 493, 300, 15.5, 20.5, 198.86, 83441, 3395, 156.1),
  ibeam('50SH4', '50Ш4', 499, 300, 16.5, 23.5, 221.38, 95282, 3818.9, 173.8),
  ibeam('60SH1', '60Ш1', 582, 300, 12, 17, 174.49, 102717, 3529.8, 137),
  ibeam('60SH2', '60Ш2', 589, 300, 16, 20.5, 217.41, 126201, 4285.3, 170.7),
  ibeam('60SH4', '60Ш4', 605, 300, 20, 28.5, 287.33, 174458, 5767.2, 225.6),
  ibeam('70SH1', '70Ш1', 692, 300, 13, 20, 211.49, 172433, 4983.7, 166),
  ibeam('70SH2', '70Ш2', 698, 300, 15, 23, 242.53, 198791, 5696, 190.4),
  // Колонные (К)
  ibeam('20K2', '20К2', 200, 200, 8, 12, 63.53, 4716, 471.6, 49.9),
  ibeam('25K2', '25К2', 250, 250, 9, 14, 92.18, 10832.61, 866.6, 72.4),
  ibeam('30K2', '30К2', 300, 300, 10, 15, 119.78, 20410.21, 1360.7, 94),
  ibeam('35K1', '35К1', 342, 348, 10, 15, 139.03, 31247.91, 1827.4, 109.1),
  ibeam('35K2', '35К2', 350, 350, 12, 19, 173.87, 40295.09, 2302.6, 136.5),
  ibeam('40K1', '40К1', 394, 398, 11, 18, 186.81, 56145.31, 2850, 146.6),
  ibeam('40K2', '40К2', 400, 400, 13, 21, 218.69, 66621.41, 3331.1, 171.7),
  ibeam('40K3', '40К3', 406, 403, 16, 24, 254.87, 78039.22, 3844.3, 200.1),
  ibeam('40K5', '40К5', 429, 400, 23, 35.5, 370.49, 120290.27, 5607.9, 290.8),
];

function channel(
  id: string,
  name: string,
  hMm: number,
  bMm: number,
  areaCm2: number,
  ixCm4: number,
  wxCm3: number,
  massKgPerM: number,
  standard = 'ГОСТ 8240-97',
): SteelIBeamProfile {
  return { id, family: 'channel', name, hMm, bMm, areaCm2, ixCm4, wxCm3, massKgPerM, standard };
}

/** Сортамент швеллеров ГОСТ 8240-97 (серия П с параллельными гранями полок). */
export const STEEL_CHANNEL_CATALOG: readonly SteelIBeamProfile[] = [
  channel('10P', 'Швеллер 10П', 100, 46, 10.9, 174, 34.8, 8.59),
  channel('12P', 'Швеллер 12П', 120, 52, 13.3, 304, 50.6, 10.4),
  channel('14P', 'Швеллер 14П', 140, 58, 15.6, 491, 70.2, 12.3),
  channel('16P', 'Швеллер 16П', 160, 64, 18.1, 747, 93.4, 14.2),
  channel('18P', 'Швеллер 18П', 180, 70, 20.7, 1090, 121.0, 16.3),
  channel('20P', 'Швеллер 20П', 200, 76, 23.4, 1520, 152.0, 18.4),
  channel('24P', 'Швеллер 24П', 240, 90, 30.6, 2900, 242.0, 24.0),
  channel('30P', 'Швеллер 30П', 300, 100, 40.5, 5810, 387.0, 31.8),
  channel('8P', 'Швеллер 8П', 80, 40, 8.98, 89.4, 22.4, 7.05),
  channel('22P', 'Швеллер 22П', 220, 82, 26.7, 2110, 192.0, 21.0),
  channel('27P', 'Швеллер 27П', 270, 95, 35.0, 4160, 308.0, 27.7),
  channel('33P', 'Швеллер 33П', 330, 105, 46.5, 7980, 484.0, 36.5),
  channel('36P', 'Швеллер 36П', 360, 110, 53.4, 10820, 601.0, 41.9),
  channel('40P', 'Швеллер 40П', 400, 115, 61.5, 15220, 761.0, 48.3),
];

function tube(hMm: number, bMm: number, wallMm: number): SteelIBeamProfile {
  const outerBig = Math.max(hMm, bMm);
  const outerSmall = Math.min(hMm, bMm);
  const h = outerBig;
  const b = outerSmall;
  const t = wallMm;
  const areaMm2 = 2 * t * (h + b - 2 * t);
  const ixMm4 = (b * h ** 3 - (b - 2 * t) * (h - 2 * t) ** 3) / 12;
  const iyMm4 = (h * b ** 3 - (h - 2 * t) * (b - 2 * t) ** 3) / 12;
  const areaCm2 = round(areaMm2 / 100, 2);
  return {
    id: `${h}x${b}x${t}`,
    family: 'tube',
    name: `Труба ${h}×${b}×${t}`,
    hMm: h,
    bMm: b,
    areaCm2,
    ixCm4: round(ixMm4 / 1e4, 1),
    wxCm3: round(ixMm4 / (h / 2) / 1000, 1),
    iyCm4: round(iyMm4 / 1e4, 1),
    wyCm3: round(iyMm4 / (b / 2) / 1000, 1),
    massKgPerM: massFromAreaCm2(areaCm2),
    webThicknessMm: t,
    flangeThicknessMm: t,
    standard: 'ГОСТ 30245-2012 (по геометрии)',
  };
}

const EXTRA_TUBES: ReadonlyArray<[number, number, number]> = [
  [40, 40, 3], [50, 50, 3], [50, 50, 4], [60, 60, 3], [60, 60, 4],
  [80, 80, 3], [80, 80, 5], [100, 100, 3], [100, 100, 5],
  [120, 120, 4], [120, 120, 6], [140, 140, 5], [140, 140, 6],
  [150, 150, 6], [160, 160, 6], [160, 160, 8], [180, 180, 8],
  [200, 200, 6], [200, 200, 8], [250, 250, 8], [300, 300, 10],
  [60, 40, 3], [80, 40, 3], [80, 60, 4], [100, 50, 3], [100, 60, 4],
  [120, 80, 4], [120, 80, 6], [140, 100, 5], [150, 100, 5], [160, 100, 5],
  [180, 120, 6], [200, 100, 5], [200, 120, 6], [250, 150, 8], [300, 200, 10], [400, 200, 12],
];

/** Сортамент гнутых замкнутых профильных труб (ГОСТ 30245-2012). */
export const STEEL_TUBE_CATALOG: readonly SteelIBeamProfile[] = [
  { id: '80x80x4', family: 'tube', name: 'Труба 80×80×4', hMm: 80, bMm: 80, areaCm2: 11.9, ixCm4: 112, wxCm3: 28.1, iyCm4: 112, massKgPerM: 9.31, webThicknessMm: 4, flangeThicknessMm: 4, standard: 'ГОСТ 30245-2012' },
  { id: '100x100x4', family: 'tube', name: 'Труба 100×100×4', hMm: 100, bMm: 100, areaCm2: 15.1, ixCm4: 226, wxCm3: 45.3, iyCm4: 226, massKgPerM: 11.8, webThicknessMm: 4, flangeThicknessMm: 4, standard: 'ГОСТ 30245-2012' },
  { id: '120x120x5', family: 'tube', name: 'Труба 120×120×5', hMm: 120, bMm: 120, areaCm2: 22.4, ixCm4: 482, wxCm3: 80.3, iyCm4: 482, massKgPerM: 17.6, webThicknessMm: 5, flangeThicknessMm: 5, standard: 'ГОСТ 30245-2012' },
  { id: '160x120x5', family: 'tube', name: 'Труба 160×120×5', hMm: 160, bMm: 120, areaCm2: 26.4, ixCm4: 954, wxCm3: 119.0, massKgPerM: 20.7, webThicknessMm: 5, flangeThicknessMm: 5, standard: 'ГОСТ 30245-2012' },
  { id: '200x160x6', family: 'tube', name: 'Труба 200×160×6', hMm: 200, bMm: 160, areaCm2: 40.3, ixCm4: 2305, wxCm3: 230.0, massKgPerM: 31.7, webThicknessMm: 6, flangeThicknessMm: 6, standard: 'ГОСТ 30245-2012' },
  ...EXTRA_TUBES.map(([h, b, t]) => tube(h, b, t)),
];

function angle(bMm: number, tMm: number): SteelIBeamProfile {
  const b = bMm;
  const t = tMm;
  const rectH = b * t;
  const rectV = (b - t) * t;
  const areaMm2 = rectH + rectV;
  const yH = t / 2;
  const yV = t + (b - t) / 2;
  const yBar = (rectH * yH + rectV * yV) / areaMm2;
  const ixMm4 =
    (b * t ** 3) / 12 + rectH * (yBar - yH) ** 2 +
    (t * (b - t) ** 3) / 12 + rectV * (yBar - yV) ** 2;
  const areaCm2 = round(areaMm2 / 100, 2);
  const ixCm4 = round(ixMm4 / 1e4, 2);
  const wxCm3 = round(ixMm4 / (b - yBar) / 1000, 2);
  return {
    id: `L${b}x${t}`,
    family: 'angle',
    name: `Уголок ${b}×${b}×${t}`,
    hMm: b,
    bMm: b,
    areaCm2,
    ixCm4,
    wxCm3,
    iyCm4: ixCm4,
    wyCm3: wxCm3,
    massKgPerM: massFromAreaCm2(areaCm2),
    webThicknessMm: t,
    flangeThicknessMm: t,
    standard: 'ГОСТ 8509-93 (по геометрии)',
  };
}

const EXTRA_ANGLES: ReadonlyArray<[number, number]> = [
  [20, 3], [25, 3], [30, 3], [35, 4], [40, 4], [45, 5], [56, 5],
  [63, 6], [70, 6], [75, 8], [80, 7], [90, 8], [100, 10], [110, 8],
  [125, 10], [140, 10], [160, 12], [180, 12], [200, 16],
];

/** Сортамент равнополочных уголков (ГОСТ 8509-93). */
export const STEEL_ANGLE_CATALOG: readonly SteelIBeamProfile[] = [
  { id: 'L50x5', family: 'angle', name: 'Уголок 50×50×5', hMm: 50, bMm: 50, areaCm2: 4.80, ixCm4: 11.2, wxCm3: 3.13, massKgPerM: 3.77, webThicknessMm: 5, flangeThicknessMm: 5, standard: 'ГОСТ 8509-93' },
  { id: 'L63x5', family: 'angle', name: 'Уголок 63×63×5', hMm: 63, bMm: 63, areaCm2: 6.13, ixCm4: 23.1, wxCm3: 5.08, massKgPerM: 4.81, webThicknessMm: 5, flangeThicknessMm: 5, standard: 'ГОСТ 8509-93' },
  { id: 'L75x6', family: 'angle', name: 'Уголок 75×75×6', hMm: 75, bMm: 75, areaCm2: 8.78, ixCm4: 46.6, wxCm3: 8.59, massKgPerM: 6.89, webThicknessMm: 6, flangeThicknessMm: 6, standard: 'ГОСТ 8509-93' },
  { id: 'L90x7', family: 'angle', name: 'Уголок 90×90×7', hMm: 90, bMm: 90, areaCm2: 12.3, ixCm4: 94.3, wxCm3: 14.5, massKgPerM: 9.64, webThicknessMm: 7, flangeThicknessMm: 7, standard: 'ГОСТ 8509-93' },
  { id: 'L100x8', family: 'angle', name: 'Уголок 100×100×8', hMm: 100, bMm: 100, areaCm2: 15.6, ixCm4: 147, wxCm3: 20.4, massKgPerM: 12.2, webThicknessMm: 8, flangeThicknessMm: 8, standard: 'ГОСТ 8509-93' },
  { id: 'L125x9', family: 'angle', name: 'Уголок 125×125×9', hMm: 125, bMm: 125, areaCm2: 22.0, ixCm4: 327, wxCm3: 36.2, massKgPerM: 17.3, webThicknessMm: 9, flangeThicknessMm: 9, standard: 'ГОСТ 8509-93' },
  ...EXTRA_ANGLES.map(([b, t]) => angle(b, t)),
];

export const ALL_STEEL_PROFILES_CATALOG: readonly SteelIBeamProfile[] = [
  ...STEEL_IBEAM_CATALOG,
  ...STEEL_CHANNEL_CATALOG,
  ...STEEL_TUBE_CATALOG,
  ...STEEL_ANGLE_CATALOG,
];

export const STEEL_PROFILE_FAMILY_LABELS: Record<SteelProfileFamily, string> = {
  'i-beam': 'Двутавр',
  channel: 'Швеллер',
  tube: 'Труба',
  angle: 'Уголок',
};

const compactSearch = (value: string) => value.toLowerCase().replace(/[\s.\-–—×*]/g, '');

/** Поиск профилей по марке, семейству и стандарту. */
export function filterSteelProfiles(
  profiles: readonly SteelIBeamProfile[],
  query: string,
): SteelIBeamProfile[] {
  const q = compactSearch(query.trim());
  if (!q) return [...profiles];
  return profiles.filter(profile => {
    const family = profile.family ?? 'i-beam';
    const haystack = compactSearch(`${profile.name} ${profile.id} ${profile.standard ?? ''} ${STEEL_PROFILE_FAMILY_LABELS[family]}`);
    return haystack.includes(q);
  });
}

export function findSteelProfile(id: string): SteelIBeamProfile | null {
  return ALL_STEEL_PROFILES_CATALOG.find(profile => profile.id === id) ?? null;
}

/** Оценка минимального момента инерции для проверки центрально сжатой стойки. */
export function profileMinInertiaCm4(profile: SteelIBeamProfile): number {
  if (profile.iyCm4 && profile.iyCm4 > 0) return Math.min(profile.ixCm4, profile.iyCm4);
  const family = profile.family ?? 'i-beam';
  if (family === 'tube' || family === 'angle') return profile.ixCm4;
  if (family === 'channel') return round(profile.ixCm4 * 0.07, 1);
  const ratio = 1.47;
  const areaMm2 = profile.areaCm2 * 100 * 0.93;
  const b = profile.bMm;
  const h = profile.hMm;
  const a = 2 * ratio;
  const bCoef = 2 * ratio * b + h;
  const disc = Math.max(0, bCoef * bCoef - 4 * a * areaMm2);
  const tw = profile.webThicknessMm ?? Math.max(0.5, (bCoef - Math.sqrt(disc)) / (2 * a));
  const tf = profile.flangeThicknessMm ?? Math.max(0.5, ratio * tw);
  return estimateIBeamIyCm4(h, b, tw, tf);
}

/** Использование профиля по нормальному напряжению при изгибе: M/(W_x·Ry·γc). */
export function steelBendingUtilization(profile: SteelIBeamProfile, momentKNM: number, ryMPa: number, gammaC = 1): number {
  if (!Number.isFinite(momentKNM) || momentKNM <= 0 || !Number.isFinite(ryMPa) || ryMPa <= 0 || !Number.isFinite(gammaC) || gammaC <= 0) return Number.NaN;
  return (momentKNM * 1000) / (profile.wxCm3 * ryMPa * gammaC);
}

// =========================================================================
// АРМАТУРА
// =========================================================================

export interface RebarAssortmentItem {
  id: string;
  diameterMm: number;
  areaMm2: number;
  massKgPerM: number;
  /** Расчётное сопротивление растяжению Rs, МПа по классам. */
  rsA240MPa: number;
  rsA400MPa: number;
  rsA500CMPa: number;
  standard: string;
}

export const REBAR_ASSORTMENT: readonly RebarAssortmentItem[] = REBAR_DIAMETERS_MM.map(diameterMm => {
  const spec = getRebarSectionSpec(diameterMm);
  return {
    id: `rebar-${diameterMm}`,
    diameterMm,
    areaMm2: round(spec.areaMm2, 2),
    massKgPerM: round(spec.massKgPerM, 3),
    rsA240MPa: REBAR_GRADE_PARAMS.A240.rsMPa,
    rsA400MPa: REBAR_GRADE_PARAMS.A400.rsMPa,
    rsA500CMPa: REBAR_GRADE_PARAMS.A500C.rsMPa,
    standard: 'ГОСТ 34028-2016',
  };
});

export function filterRebarAssortment(query: string): RebarAssortmentItem[] {
  const q = compactSearch(query.trim());
  if (!q) return [...REBAR_ASSORTMENT];
  return REBAR_ASSORTMENT.filter(item => compactSearch(`Ø${item.diameterMm} ${item.diameterMm}мм`).includes(q));
}

export function findRebarAssortmentItem(diameterMm: number): RebarAssortmentItem | null {
  return REBAR_ASSORTMENT.find(item => item.diameterMm === diameterMm) ?? null;
}

// =========================================================================
// СТАЛИ: РАСЧЁТНЫЕ СОПРОТИВЛЕНИЯ (СПРАВОЧНО)
// =========================================================================

export interface SteelGradeAssortmentItem {
  id: string;
  label: string;
  standard: string;
  ryMPa: number;
  rsMPa: number;
  note: string;
}

/** Базовые марки стали для расчётов по СП 16.13330 (толщины до 20 мм, справочно). */
export const STEEL_GRADE_ASSORTMENT: readonly SteelGradeAssortmentItem[] = [
  { id: 'C245', label: 'С245', standard: 'ГОСТ 27772-2015', ryMPa: 240, rsMPa: 139, note: 'Ry по пределу текучести для t ≤ 20 мм; уточняйте по табл. В.5 СП 16.13330' },
  { id: 'C255', label: 'С255', standard: 'ГОСТ 27772-2015', ryMPa: 245, rsMPa: 144, note: 'справочно для t ≤ 20 мм' },
  { id: 'C345', label: 'С345', standard: 'ГОСТ 27772-2015', ryMPa: 335, rsMPa: 195, note: 'справочно для t ≤ 20 мм' },
];
