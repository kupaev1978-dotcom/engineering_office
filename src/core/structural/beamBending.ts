import type { ConcreteClassId, RebarGradeId } from '../field/rebar';
import { REBAR_DIAMETERS_MM, REBAR_GRADE_PARAMS, getRebarSectionSpec } from '../field/rebar';
import type { CalculationStep } from '../calculations/model';
import { checkSteelBeamLateral } from './steelBeamLateral';

export type BeamSupportKind = 'pinned-pinned' | 'cantilever' | 'fixed-pinned' | 'fixed-fixed';

export interface BeamPointLoad {
  id: string;
  positionM: number;
  forceKN: number;
}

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
  /** Толщина стенки s по сортаменту, мм (ГОСТ Р 57837-2017 / ГОСТ 35087-2024). */
  webThicknessMm?: number;
  /** Толщина полки t по сортаменту, мм. */
  flangeThicknessMm?: number;
  /** Момент инерции I_y (слабая ось) по сортаменту, см⁴. */
  iyCm4?: number;
}

/** Справочный сортамент стальных двутавров (ГОСТ Р 57837-2017, заменён ГОСТ 35087-2024; СТО АСЧМ 20-93). */
export const STEEL_IBEAM_CATALOG: readonly SteelIBeamProfile[] = [
  { id: '16B1', family: 'i-beam', name: '16Б1', hMm: 157, bMm: 82, areaCm2: 16.2, ixCm4: 689, wxCm3: 87.8, massKgPerM: 12.7, webThicknessMm: 4.0, flangeThicknessMm: 5.9 },
  { id: '18B1', family: 'i-beam', name: '18Б1', hMm: 177, bMm: 91, areaCm2: 19.6, ixCm4: 1063, wxCm3: 120.1, massKgPerM: 15.4, webThicknessMm: 4.3, flangeThicknessMm: 6.5 },
  { id: '20B1', family: 'i-beam', name: '20Б1', hMm: 199, bMm: 99, areaCm2: 26.8, ixCm4: 1844, wxCm3: 185.3, massKgPerM: 21.0 },
  { id: '25B1', family: 'i-beam', name: '25Б1', hMm: 248, bMm: 124, areaCm2: 32.7, ixCm4: 3541, wxCm3: 285.5, massKgPerM: 25.7 },
  { id: '30B1', family: 'i-beam', name: '30Б1', hMm: 296, bMm: 149, areaCm2: 42.0, ixCm4: 6320, wxCm3: 427.0, massKgPerM: 32.9, webThicknessMm: 5.5, flangeThicknessMm: 8.0, iyCm4: 442.0 },
  { id: '35B1', family: 'i-beam', name: '35Б1', hMm: 346, bMm: 174, areaCm2: 53.3, ixCm4: 11120, wxCm3: 642.8, massKgPerM: 41.8 },
  { id: '40B1', family: 'i-beam', name: '40Б1', hMm: 396, bMm: 199, areaCm2: 72.1, ixCm4: 20030, wxCm3: 1011.6, massKgPerM: 56.6 },
  { id: '20SH1', family: 'i-beam', name: '20Ш1', hMm: 193, bMm: 150, areaCm2: 39.0, ixCm4: 2670, wxCm3: 276.7, massKgPerM: 30.6 },
  { id: '25SH1', family: 'i-beam', name: '25Ш1', hMm: 244, bMm: 175, areaCm2: 56.2, ixCm4: 6046, wxCm3: 495.6, massKgPerM: 44.1 },
  { id: '30SH1', family: 'i-beam', name: '30Ш1', hMm: 294, bMm: 200, areaCm2: 72.4, ixCm4: 11340, wxCm3: 771.4, massKgPerM: 56.8 },
  { id: '20K1', family: 'i-beam', name: '20К1', hMm: 195, bMm: 200, areaCm2: 52.8, ixCm4: 3686, wxCm3: 378.1, massKgPerM: 41.5 },
  { id: '25K1', family: 'i-beam', name: '25К1', hMm: 246, bMm: 249, areaCm2: 79.6, ixCm4: 8748, wxCm3: 711.2, massKgPerM: 62.5 },
  { id: '30K1', family: 'i-beam', name: '30К1', hMm: 296, bMm: 299, areaCm2: 107.6, ixCm4: 17110, wxCm3: 1156.0, massKgPerM: 84.5 },
];

/** Справочный сортамент швеллеров (ГОСТ 8240-97, серия П). */
export const STEEL_CHANNEL_CATALOG: readonly SteelIBeamProfile[] = [
  { id: '10P', family: 'channel', name: 'Швеллер 10П', hMm: 100, bMm: 46, areaCm2: 10.9, ixCm4: 174, wxCm3: 34.8, massKgPerM: 8.59 },
  { id: '12P', family: 'channel', name: 'Швеллер 12П', hMm: 120, bMm: 52, areaCm2: 13.3, ixCm4: 304, wxCm3: 50.6, massKgPerM: 10.4 },
  { id: '14P', family: 'channel', name: 'Швеллер 14П', hMm: 140, bMm: 58, areaCm2: 15.6, ixCm4: 491, wxCm3: 70.2, massKgPerM: 12.3 },
  { id: '16P', family: 'channel', name: 'Швеллер 16П', hMm: 160, bMm: 64, areaCm2: 18.1, ixCm4: 747, wxCm3: 93.4, massKgPerM: 14.2 },
  { id: '18P', family: 'channel', name: 'Швеллер 18П', hMm: 180, bMm: 70, areaCm2: 20.7, ixCm4: 1090, wxCm3: 121.0, massKgPerM: 16.3 },
  { id: '20P', family: 'channel', name: 'Швеллер 20П', hMm: 200, bMm: 76, areaCm2: 23.4, ixCm4: 1520, wxCm3: 152.0, massKgPerM: 18.4 },
  { id: '24P', family: 'channel', name: 'Швеллер 24П', hMm: 240, bMm: 90, areaCm2: 30.6, ixCm4: 2900, wxCm3: 242.0, massKgPerM: 24.0 },
  { id: '30P', family: 'channel', name: 'Швеллер 30П', hMm: 300, bMm: 100, areaCm2: 40.5, ixCm4: 5810, wxCm3: 387.0, massKgPerM: 31.8 },
];

/** Справочный сортамент гнутых замкнутых профильных труб (ГОСТ 30245). */
export const STEEL_TUBE_CATALOG: readonly SteelIBeamProfile[] = [
  { id: '80x80x4', family: 'tube', name: 'Труба 80×80×4', hMm: 80, bMm: 80, areaCm2: 11.9, ixCm4: 112, wxCm3: 28.1, massKgPerM: 9.31 },
  { id: '100x100x4', family: 'tube', name: 'Труба 100×100×4', hMm: 100, bMm: 100, areaCm2: 15.1, ixCm4: 226, wxCm3: 45.3, massKgPerM: 11.8 },
  { id: '120x120x5', family: 'tube', name: 'Труба 120×120×5', hMm: 120, bMm: 120, areaCm2: 22.4, ixCm4: 482, wxCm3: 80.3, massKgPerM: 17.6 },
  { id: '160x120x5', family: 'tube', name: 'Труба 160×120×5', hMm: 160, bMm: 120, areaCm2: 26.4, ixCm4: 954, wxCm3: 119.0, massKgPerM: 20.7 },
  { id: '200x160x6', family: 'tube', name: 'Труба 200×160×6', hMm: 200, bMm: 160, areaCm2: 40.3, ixCm4: 2305, wxCm3: 230.0, massKgPerM: 31.7 },
];

/** Справочный сортамент равнополочных уголков (ГОСТ 8509-93). */
export const STEEL_ANGLE_CATALOG: readonly SteelIBeamProfile[] = [
  { id: 'L50x5', family: 'angle', name: 'Уголок 50×50×5', hMm: 50, bMm: 50, areaCm2: 4.80, ixCm4: 11.2, wxCm3: 3.13, massKgPerM: 3.77 },
  { id: 'L63x5', family: 'angle', name: 'Уголок 63×63×5', hMm: 63, bMm: 63, areaCm2: 6.13, ixCm4: 23.1, wxCm3: 5.08, massKgPerM: 4.81 },
  { id: 'L75x6', family: 'angle', name: 'Уголок 75×75×6', hMm: 75, bMm: 75, areaCm2: 8.78, ixCm4: 46.6, wxCm3: 8.59, massKgPerM: 6.89 },
  { id: 'L90x7', family: 'angle', name: 'Уголок 90×90×7', hMm: 90, bMm: 90, areaCm2: 12.3, ixCm4: 94.3, wxCm3: 14.5, massKgPerM: 9.64 },
  { id: 'L100x8', family: 'angle', name: 'Уголок 100×100×8', hMm: 100, bMm: 100, areaCm2: 15.6, ixCm4: 147, wxCm3: 20.4, massKgPerM: 12.2 },
  { id: 'L125x9', family: 'angle', name: 'Уголок 125×125×9', hMm: 125, bMm: 125, areaCm2: 22.0, ixCm4: 327, wxCm3: 36.2, massKgPerM: 17.3 },
];

export const ALL_STEEL_PROFILES_CATALOG: readonly SteelIBeamProfile[] = [
  ...STEEL_IBEAM_CATALOG,
  ...STEEL_CHANNEL_CATALOG,
  ...STEEL_TUBE_CATALOG,
  ...STEEL_ANGLE_CATALOG,
];

export interface BeamSamplePoint {
  xM: number;
  shearKN: number;
  momentKNM: number;
  deflectionMm: number;
}

export interface BeamBendingResult {
  spanM: number;
  supportKind: BeamSupportKind;
  reactionLeftKN: number;
  momentLeftKNM: number;
  reactionRightKN: number;
  momentRightKNM: number;
  maxMomentPosKNM: number;
  maxMomentNegKNM: number;
  maxAbsMomentKNM: number;
  maxAbsShearKN: number;
  maxAbsDeflectionMm: number;
  deflectionRatio: number | null;
  maxStressMPa: number | null;
  samples: BeamSamplePoint[];
  warnings: string[];
}

export const STEEL_PROFILE_FAMILY_LABELS: Record<SteelProfileFamily, string> = {
  'i-beam': 'Двутавр',
  channel: 'Швеллер',
  tube: 'Труба',
  angle: 'Уголок',
};

export interface SteelProfileCheck {
  profile: SteelIBeamProfile;
  stressMPa: number;
  stressRatio: number;
  deflectionMm: number;
  deflectionLimitMm: number;
  /** Коэффициент устойчивости при изгибе φ_b по прил. Ж СП 16.13330. */
  phiB: number;
  /** Напряжение с учётом φ_b: σ = M/(φ_b·W_x), МПа. */
  lateralStressMPa: number;
  /** Использование по общей устойчивости балки. */
  lateralRatio: number;
  /** Общая устойчивость плоской формы изгиба обеспечена. */
  lateralPasses: boolean;
  passes: boolean;
}

export interface RcFlexuralResult {
  effectiveDepthMm: number;
  rbMPa: number;
  rsMPa: number;
  alphaM: number;
  xi: number;
  xiR: number;
  overReinforced: boolean;
  requiredAreaMm2: number;
  minAreaMm2: number;
  adoptedAreaMm2: number;
  suggestions: Array<{ diameterMm: number; count: number; areaMm2: number }>;
  warnings: string[];
}

/** Расчётные сопротивления сжатию бетона Rb (МПа) по СП 63.13330.2018 (табл. 6.8). */
export const CONCRETE_RB_MPA: Record<ConcreteClassId, number> = {
  B15: 8.5,
  B20: 11.5,
  B25: 14.5,
  B30: 17.0,
  B35: 19.5,
  B40: 22.0,
};

function validatePositive(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) {
    throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
  }
}

/** Аналитический расчёт однопролётной 2D-балки (M, Q, прогиб w) методом суперпозиции. */
export function solveBeamBending(args: {
  spanM: number;
  supportKind: BeamSupportKind;
  uniformLoadKNM: number;
  pointLoads?: readonly BeamPointLoad[];
  elasticModulusMPa: number;
  inertiaM4: number;
  sectionModulusM3?: number | null;
  sampleCount?: number;
}): BeamBendingResult {
  const L = args.spanM;
  validatePositive(L, 'Пролёт балки L, м');
  validatePositive(args.elasticModulusMPa, 'Модуль упругости E, МПа');
  validatePositive(args.inertiaM4, 'Момент инерции Ix, м⁴');
  if (!Number.isFinite(args.uniformLoadKNM)) {
    throw new RangeError('Распределённая нагрузка q должна быть конечным числом.');
  }
  const pointLoads = args.pointLoads ?? [];
  for (const pl of pointLoads) {
    if (!Number.isFinite(pl.positionM) || pl.positionM < 0 || pl.positionM > L) {
      throw new RangeError(`Координата сосредоточенной силы (${pl.positionM} м) выходит за пределы пролёта [0; ${L}].`);
    }
    if (!Number.isFinite(pl.forceKN)) {
      throw new RangeError('Сосредоточенная сила должна быть конечным числом.');
    }
  }

  // EI in kN*m^2: 1 MPa = 1000 kN/m^2
  const EI = args.elasticModulusMPa * 1000 * args.inertiaM4;
  const q = args.uniformLoadKNM;

  let reactionLeftKN = 0;
  let reactionRightKN = 0;
  let momentLeftKNM = 0;
  let momentRightKNM = 0;

  // Primary pinned-pinned reactions & end slopes (multiplied by EI)
  let raPin = (q * L) / 2;
  let rbPin = (q * L) / 2;
  let alphaA = (q * L ** 3) / 24;
  let alphaB = (q * L ** 3) / 24;

  for (const pl of pointLoads) {
    const a = pl.positionM;
    const b = L - a;
    const P = pl.forceKN;
    raPin += (P * b) / L;
    rbPin += (P * a) / L;
    alphaA += (P * b * (L * L - b * b)) / (6 * L);
    alphaB += (P * a * (L * L - a * a)) / (6 * L);
  }

  if (args.supportKind === 'cantilever') {
    reactionLeftKN = q * L + pointLoads.reduce((s, p) => s + p.forceKN, 0);
    reactionRightKN = 0;
    momentLeftKNM = -(q * L * L) / 2 - pointLoads.reduce((s, p) => s + p.forceKN * p.positionM, 0);
    momentRightKNM = 0;
  } else if (args.supportKind === 'pinned-pinned') {
    reactionLeftKN = raPin;
    reactionRightKN = rbPin;
    momentLeftKNM = 0;
    momentRightKNM = 0;
  } else if (args.supportKind === 'fixed-pinned') {
    momentLeftKNM = -(3 / L) * alphaA;
    momentRightKNM = 0;
    reactionLeftKN = raPin - momentLeftKNM / L;
    reactionRightKN = rbPin + momentLeftKNM / L;
  } else {
    momentLeftKNM = (2 / L) * (-2 * alphaA + alphaB);
    momentRightKNM = (2 / L) * (alphaA - 2 * alphaB);
    reactionLeftKN = raPin + (momentRightKNM - momentLeftKNM) / L;
    reactionRightKN = rbPin - (momentRightKNM - momentLeftKNM) / L;
  }

  const evalAt = (x: number): BeamSamplePoint => {
    if (args.supportKind === 'cantilever') {
      let shearKN = q * (L - x);
      let momentKNM = -(q * (L - x) ** 2) / 2;
      let wM = ((q * x * x) / (24 * EI)) * (6 * L * L - 4 * L * x + x * x);
      for (const pl of pointLoads) {
        const a = pl.positionM;
        const P = pl.forceKN;
        if (x < a - 1e-12) {
          shearKN += P;
          momentKNM -= P * (a - x);
          wM += ((P * x * x) / (6 * EI)) * (3 * a - x);
        } else {
          wM += ((P * a * a) / (6 * EI)) * (3 * x - a);
        }
      }
      return { xM: x, shearKN, momentKNM, deflectionMm: wM * 1000 };
    }

    // Pinned-pinned primary + redundant moments M_A, M_B (positive = sagging)
    let shearKN = raPin - q * x + (momentRightKNM - momentLeftKNM) / L;
    let momentKNM =
      raPin * x -
      (q * x * x) / 2 +
      momentLeftKNM * (1 - x / L) +
      momentRightKNM * (x / L);
    let wM =
      ((q * x) / (24 * EI)) * (L ** 3 - 2 * L * x * x + x ** 3) +
      (momentLeftKNM * x * (L - x) * (2 * L - x)) / (6 * L * EI) +
      (momentRightKNM * (L - x) * x * (L + x)) / (6 * L * EI);

    for (const pl of pointLoads) {
      const a = pl.positionM;
      const b = L - a;
      const P = pl.forceKN;
      if (x >= a - 1e-12) {
        shearKN -= P;
        momentKNM -= P * (x - a);
        wM += ((P * b * x) / (6 * L * EI)) * (L * L - b * b - x * x) + (P * (x - a) ** 3) / (6 * EI);
      } else {
        wM += ((P * b * x) / (6 * L * EI)) * (L * L - b * b - x * x);
      }
    }
    return { xM: x, shearKN, momentKNM, deflectionMm: wM * 1000 };
  };

  const steps = Math.max(40, args.sampleCount ?? 120);
  const sampleCoords = new Set<number>();
  for (let i = 0; i <= steps; i += 1) sampleCoords.add((L * i) / steps);
  for (const pl of pointLoads) {
    if (pl.positionM > 1e-9) sampleCoords.add(pl.positionM - 1e-7);
    sampleCoords.add(pl.positionM);
    if (pl.positionM < L - 1e-9) sampleCoords.add(pl.positionM + 1e-7);
  }
  const sortedX = [...sampleCoords].sort((a, b) => a - b);
  const samples = sortedX.map(evalAt);

  let maxMomentPosKNM = 0;
  let maxMomentNegKNM = 0;
  let maxAbsShearKN = 0;
  let maxAbsDeflectionMm = 0;
  for (const s of samples) {
    if (s.momentKNM > maxMomentPosKNM) maxMomentPosKNM = s.momentKNM;
    if (s.momentKNM < maxMomentNegKNM) maxMomentNegKNM = s.momentKNM;
    maxAbsShearKN = Math.max(maxAbsShearKN, Math.abs(s.shearKN));
    maxAbsDeflectionMm = Math.max(maxAbsDeflectionMm, Math.abs(s.deflectionMm));
  }
  const maxAbsMomentKNM = Math.max(Math.abs(maxMomentPosKNM), Math.abs(maxMomentNegKNM));
  const deflectionRatio = maxAbsDeflectionMm > 1e-9 ? (L * 1000) / maxAbsDeflectionMm : null;
  const maxStressMPa =
    args.sectionModulusM3 && args.sectionModulusM3 > 0
      ? (maxAbsMomentKNM / 1000) / args.sectionModulusM3
      : null;

  const warnings: string[] = [
    'Расчёт выполнен по линейно-упругой теории Эйлера-Бернулли без учёта собственного веса балки (если он не включён в q) и потери устойчивости плоской формы изгиба.',
  ];
  if (deflectionRatio !== null && deflectionRatio < 200) {
    warnings.push(`Относительный прогиб L/${Math.round(deflectionRatio)} превышает типичный предел L/200 (уточните предел по СП 20.13330, прил. Д).`);
  }

  return {
    spanM: L,
    supportKind: args.supportKind,
    reactionLeftKN,
    momentLeftKNM,
    reactionRightKN,
    momentRightKNM,
    maxMomentPosKNM,
    maxMomentNegKNM,
    maxAbsMomentKNM,
    maxAbsShearKN,
    maxAbsDeflectionMm,
    deflectionRatio,
    maxStressMPa,
    samples,
    warnings,
  };
}

/** Проверка балки по сортаменту стальных двутавров с заданным расчётным сопротивлением Ry и пределом прогиба L/k. */
export function evaluateSteelIBeamCatalog(args: {
  spanM: number;
  supportKind: BeamSupportKind;
  uniformLoadKNM: number;
  pointLoads?: readonly BeamPointLoad[];
  ryMPa: number;
  deflectionLimitDenom?: number;
  elasticModulusMPa?: number;
  profiles?: readonly SteelIBeamProfile[];
}): SteelProfileCheck[] {
  validatePositive(args.ryMPa, 'Расчётное сопротивление Ry, МПа');
  const denom = args.deflectionLimitDenom ?? 250;
  validatePositive(denom, 'Предел прогиба L/k');
  const E = args.elasticModulusMPa ?? 206000;
  const deflectionLimitMm = (args.spanM * 1000) / denom;
  const profiles = args.profiles ?? STEEL_IBEAM_CATALOG;

  return profiles.map(profile => {
    const inertiaM4 = profile.ixCm4 * 1e-8;
    const wxM3 = profile.wxCm3 * 1e-6;
    const res = solveBeamBending({
      spanM: args.spanM,
      supportKind: args.supportKind,
      uniformLoadKNM: args.uniformLoadKNM,
      pointLoads: args.pointLoads,
      elasticModulusMPa: E,
      inertiaM4,
      sectionModulusM3: wxM3,
      sampleCount: 80,
    });
    const stressMPa = res.maxStressMPa ?? 0;
    const stressRatio = stressMPa / args.ryMPa;
    const deflectionMm = res.maxAbsDeflectionMm;
    // Общая устойчивость плоской формы изгиба: п. 8.4.4 и расчёт по φ_b (прил. Ж СП 16.13330)
    const lateral = checkSteelBeamLateral({
      profile,
      momentKNM: res.maxAbsMomentKNM,
      effectiveLengthM: args.spanM,
      ryMPa: args.ryMPa,
      gammaC: 1,
      elasticModulusMPa: E,
      loadToTopFlange: true,
    });
    return {
      profile,
      stressMPa,
      stressRatio,
      deflectionMm,
      deflectionLimitMm,
      phiB: lateral.phiB,
      lateralStressMPa: lateral.stressMPa,
      lateralRatio: lateral.stressRatio,
      lateralPasses: lateral.passes,
      passes: stressRatio <= 1 && deflectionMm <= deflectionLimitMm && lateral.passes,
    };
  });
}

/** Оценочный подбор продольной растянутой арматуры прямоугольного ЖБ сечения по СП 63.13330. */
export function calculateRcFlexuralRebar(args: {
  momentKNM: number;
  widthMm: number;
  heightMm: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
  rebarGrade: Exclude<RebarGradeId, 'A240'>;
}): RcFlexuralResult {
  if (!Number.isFinite(args.momentKNM) || args.momentKNM < 0) {
    throw new RangeError('Расчётный момент M должен быть неотрицательным.');
  }
  validatePositive(args.widthMm, 'Ширина сечения b, мм');
  validatePositive(args.heightMm, 'Высота сечения h, мм');
  validatePositive(args.coverMm, 'Привязка ц.т. арматуры a, мм');
  const h0 = args.heightMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Высота сечения h должна превышать расстояние до центра тяжести арматуры a.');

  const rbMPa = CONCRETE_RB_MPA[args.concreteClass];
  const rsMPa = REBAR_GRADE_PARAMS[args.rebarGrade].rsMPa;
  // Граничная высота сжатой зоны по СП 63.13330.2018 п. 8.1.8 (Es = 200000 МПа, eps_b2 = 0.0035)
  const epsS = rsMPa / 200000;
  const xiR = 0.8 / (1 + epsS / 0.0035);
  const alphaR = xiR * (1 - 0.5 * xiR);

  // M in N*mm = momentKNM * 1e6; Rb in N/mm2 (=MPa)
  const momentNmm = args.momentKNM * 1e6;
  const alphaM = momentNmm / (rbMPa * args.widthMm * h0 * h0);
  const overReinforced = alphaM > alphaR;
  const xi = overReinforced ? xiR : 1 - Math.sqrt(Math.max(0, 1 - 2 * alphaM));
  const requiredAreaMm2 = (xi * args.widthMm * h0 * rbMPa) / rsMPa;
  const minAreaMm2 = 0.001 * args.widthMm * h0;
  const adoptedAreaMm2 = Math.max(requiredAreaMm2, minAreaMm2);

  const suggestions: RcFlexuralResult['suggestions'] = [];
  for (const d of REBAR_DIAMETERS_MM) {
    if (d < 10 || d > 32) continue;
    const spec = getRebarSectionSpec(d);
    const count = Math.max(2, Math.ceil(adoptedAreaMm2 / spec.areaMm2 - 1e-9));
    if (count <= 8) {
      suggestions.push({ diameterMm: d, count, areaMm2: spec.areaMm2 * count });
    }
  }

  const warnings: string[] = [
    'Подбор выполнен для одиночного прямоугольного сечения без сжатой арматуры; поперечная арматура (Qp) и трещиностойкость (II группа ПС) проверяются отдельно.',
  ];
  if (overReinforced) {
    warnings.push(`ВНИМАНИЕ: αm=${alphaM.toFixed(3)} > αR=${alphaR.toFixed(3)} (ξ > ξR). Требуется увеличить высоту сечения h, класс бетона или учитывать сжатую арматуру.`);
  } else if (requiredAreaMm2 < minAreaMm2) {
    warnings.push(`Расчётная площадь (${requiredAreaMm2.toFixed(0)} мм²) ниже конструктивного минимума μ=0.1% (${minAreaMm2.toFixed(0)} мм²); принято As,min.`);
  }

  return {
    effectiveDepthMm: h0,
    rbMPa,
    rsMPa,
    alphaM,
    xi,
    xiR,
    overReinforced,
    requiredAreaMm2,
    minAreaMm2,
    adoptedAreaMm2,
    suggestions,
    warnings,
  };
}

const stepNum = (value: number, digits = 2) => {
  if (!Number.isFinite(value)) return '—';
  const safe = Math.abs(value) < 1e-9 ? 0 : value;
  return safe.toLocaleString('ru-RU', { maximumFractionDigits: digits });
};

/** Формулы шагов отчёта для каждой схемы опирания. */
const BEAM_STEP_SCHEMES: Record<BeamSupportKind, {
  reactions: string;
  moment: string;
  momentWhere: string;
  momentDenom: number;
  deflection: string;
}> = {
  'pinned-pinned': {
    reactions: 'R_A = q·L/2 + Σ P_i·b_i/L;  R_B = q·L/2 + Σ P_i·a_i/L',
    moment: 'M_q = q·L²/8',
    momentWhere: 'в середине пролёта',
    momentDenom: 8,
    deflection: 'w_q = 5·q·L⁴/(384·E·I)',
  },
  cantilever: {
    reactions: 'R_A = q·L + Σ P_i;  M_A = −q·L²/2 − Σ P_i·a_i;  R_B = 0',
    moment: 'M_q = q·L²/2',
    momentWhere: 'в заделке',
    momentDenom: 2,
    deflection: 'w_q = q·L⁴/(8·E·I)',
  },
  'fixed-pinned': {
    reactions: 'M_A = −(3/L)·α_A;  R_A = R_A(q) − M_A/L;  R_B = R_B(q) + M_A/L',
    moment: 'M_q = q·L²/8',
    momentWhere: 'опорный момент у заделки',
    momentDenom: 8,
    deflection: 'w_q ≈ q·L⁴/(185·E·I)',
  },
  'fixed-fixed': {
    reactions: 'M_A = (2/L)·(−2·α_A + α_B);  M_B = (2/L)·(α_A − 2·α_B);  R_A = R_A(q) + (M_B − M_A)/L',
    moment: 'M_q = q·L²/12',
    momentWhere: 'на опоре',
    momentDenom: 12,
    deflection: 'w_q = q·L⁴/(384·E·I)',
  },
};

/** Угловая податливость шарнирной схемы α_A, α_B (множитель EI·θ при q и P_i). */
function beamPrimarySlopes(args: { spanM: number; uniformLoadKNM: number; pointLoads: readonly BeamPointLoad[] }) {
  const { spanM: L, uniformLoadKNM: q, pointLoads } = args;
  let alphaA = (q * L ** 3) / 24;
  let alphaB = (q * L ** 3) / 24;
  for (const pl of pointLoads) {
    const a = pl.positionM;
    const b = L - a;
    alphaA += (pl.forceKN * b * (L * L - b * b)) / (6 * L);
    alphaB += (pl.forceKN * a * (L * L - a * a)) / (6 * L);
  }
  return { alphaA, alphaB };
}

/**
 * Шаги расчёта балки для отчётной записки: полная нагрузка, реакции, эпюры M/Q,
 * нормальное напряжение σ = M/W, прогиб и подбор рабочей арматуры ЖБ по СП 63.13330.
 */
export function buildBeamBendingSteps(args: {
  beam: BeamBendingResult;
  uniformLoadKNM: number;
  pointLoads?: readonly BeamPointLoad[];
  elasticModulusMPa: number;
  inertiaCm4: number;
  sectionModulusCm3?: number;
  ryMPa?: number;
  rc?: RcFlexuralResult;
  rcSection?: { widthMm: number; heightMm: number; coverMm: number };
  rebarGrade?: RebarGradeId;
}): CalculationStep[] {
  const { beam } = args;
  const L = beam.spanM;
  const q = args.uniformLoadKNM;
  const pointLoads = args.pointLoads ?? [];
  const totalPointKN = pointLoads.reduce((sum, pl) => sum + pl.forceKN, 0);
  const totalLoadKN = q * L + totalPointKN;
  const scheme = BEAM_STEP_SCHEMES[beam.supportKind];
  const steps: CalculationStep[] = [];

  steps.push({
    stepTitle: 'Полная нагрузка на балку',
    formula: 'Q_Σ = q·L + Σ P_i',
    substitution: `Q_Σ = ${stepNum(q)}·${stepNum(L)} + ${stepNum(totalPointKN)} = ${stepNum(totalLoadKN)} кН`,
    result: `${stepNum(totalLoadKN)} кН`,
  });

  steps.push({
    stepTitle: 'Опорные реакции',
    formula: scheme.reactions,
    substitution: `R_A = ${stepNum(beam.reactionLeftKN)} кН; R_B = ${stepNum(beam.reactionRightKN)} кН; `
      + `M_A = ${stepNum(beam.momentLeftKNM)} кН·м; ΣR = ${stepNum(beam.reactionLeftKN + beam.reactionRightKN)} кН = Q_Σ`,
    result: `R_A = ${stepNum(beam.reactionLeftKN)} кН; R_B = ${stepNum(beam.reactionRightKN)} кН`,
  });

  if (beam.supportKind === 'fixed-pinned' || beam.supportKind === 'fixed-fixed') {
    const { alphaA, alphaB } = beamPrimarySlopes({ spanM: L, uniformLoadKNM: q, pointLoads });
    steps.push({
      stepTitle: 'Угловые податливости основной шарнирной схемы',
      formula: 'α_A = q·L³/24 + Σ P_i·b_i·(L² − b_i²)/(6L);  α_B = q·L³/24 + Σ P_i·a_i·(L² − a_i²)/(6L)',
      substitution: `α_A = ${stepNum(alphaA, 1)} кН·м²; α_B = ${stepNum(alphaB, 1)} кН·м²`,
      result: `α_A = ${stepNum(alphaA, 1)}; α_B = ${stepNum(alphaB, 1)}`,
    });
  }

  if (q > 0) {
    const uniformMoment = (q * L * L) / scheme.momentDenom;
    steps.push({
      stepTitle: 'Изгибающий момент от равномерной нагрузки',
      formula: scheme.moment,
      substitution: `${scheme.moment} = ${stepNum(q)}·${stepNum(L)}²/${scheme.momentDenom} = ${stepNum(uniformMoment)} кН·м (${scheme.momentWhere})`,
      result: `${stepNum(uniformMoment)} кН·м`,
    });
  }

  steps.push({
    stepTitle: 'Максимальный изгибающий момент по эпюре M(x)',
    formula: 'M(x) = R_A·x + M_A − q·x²/2 − Σ P_i·(x − a_i)',
    substitution: `max|M(x)| при R_A = ${stepNum(beam.reactionLeftKN)} кН; M_A = ${stepNum(beam.momentLeftKNM)} кН·м; `
      + `q = ${stepNum(q)} кН/м; L = ${stepNum(L)} м${totalPointKN !== 0 ? `; ΣP = ${stepNum(totalPointKN)} кН` : ''}`,
    result: `${stepNum(beam.maxAbsMomentKNM)} кН·м`,
  });

  steps.push({
    stepTitle: 'Максимальная поперечная сила по эпюре Q(x)',
    formula: 'Q(x) = R_A − q·x − Σ P_i (при x > a_i)',
    substitution: `max|Q(x)| при R_A = ${stepNum(beam.reactionLeftKN)} кН; q = ${stepNum(q)} кН/м; L = ${stepNum(L)} м`,
    result: `${stepNum(beam.maxAbsShearKN)} кН`,
  });

  if (beam.maxStressMPa !== null && args.sectionModulusCm3 && args.sectionModulusCm3 > 0) {
    steps.push({
      stepTitle: 'Нормальное напряжение в сечении',
      formula: 'σ = M_max / W_x',
      substitution: `σ = ${stepNum(beam.maxAbsMomentKNM)} кН·м / ${stepNum(args.sectionModulusCm3)} см³ = ${stepNum(beam.maxStressMPa)} МПа`,
      result: `${stepNum(beam.maxStressMPa)} МПа`,
    });
    if (args.ryMPa && args.ryMPa > 0) {
      const ratio = beam.maxStressMPa / args.ryMPa;
      steps.push({
        stepTitle: 'Проверка прочности по нормальным напряжениям',
        formula: 'σ = M_max / W_x ≤ R_y',
        substitution: `${stepNum(beam.maxStressMPa)} МПа ${ratio <= 1 ? '≤' : '>'} ${stepNum(args.ryMPa)} МПа (использование ${stepNum(ratio * 100, 0)} %)`,
        result: ratio <= 1 ? 'выполняется' : 'не выполняется',
      });
    }
  }

  steps.push({
    stepTitle: 'Максимальный прогиб балки',
    formula: totalPointKN !== 0 ? `${scheme.deflection};  w = w_q + Σ w_P` : scheme.deflection,
    substitution: `q = ${stepNum(q)} кН/м; L = ${stepNum(L)} м; E = ${stepNum(args.elasticModulusMPa, 0)} МПа; I = ${stepNum(args.inertiaCm4)} см⁴`,
    result: `${stepNum(beam.maxAbsDeflectionMm)} мм${beam.deflectionRatio ? ` (L/${Math.round(beam.deflectionRatio)})` : ''}`,
  });

  if (args.rc && args.rcSection) {
    steps.push(...buildRcFlexuralSteps({
      rc: args.rc,
      momentKNM: beam.maxAbsMomentKNM,
      ...args.rcSection,
      rebarGrade: args.rebarGrade,
    }));
  }

  return steps;
}

/** Шаги подбора рабочей арматуры ЖБ балки по СП 63.13330 п. 8.1.8. */
export function buildRcFlexuralSteps(args: {
  rc: RcFlexuralResult;
  momentKNM: number;
  widthMm: number;
  heightMm: number;
  coverMm: number;
  rebarGrade?: RebarGradeId;
}): CalculationStep[] {
  const { rc } = args;
  const h0 = rc.effectiveDepthMm;
  const epsS = rc.rsMPa / 200000;
  const alphaR = rc.xiR * (1 - 0.5 * rc.xiR);
  const steps: CalculationStep[] = [];

  steps.push({
    stepTitle: 'Рабочая высота сечения h₀',
    formula: 'h₀ = h − a',
    substitution: `h₀ = ${stepNum(args.heightMm, 0)} − ${stepNum(args.coverMm, 0)} = ${stepNum(h0, 1)} мм`,
    result: `${stepNum(h0, 1)} мм`,
  });

  steps.push({
    stepTitle: 'Граничная высота сжатой зоны ξ_R',
    formula: 'ξ_R = 0,8 / (1 + ε_s / ε_b2);  ε_s = R_s / E_s;  ε_b2 = 0,0035',
    substitution: `ε_s = ${stepNum(rc.rsMPa, 0)} / 200000 = ${stepNum(epsS, 5)}; `
      + `ξ_R = 0,8 / (1 + ${stepNum(epsS, 5)} / 0,0035) = ${stepNum(rc.xiR, 3)}`,
    result: `ξ_R = ${stepNum(rc.xiR, 3)}`,
    clauseRef: 'СП 63.13330 п. 8.1.8',
  });

  steps.push({
    stepTitle: 'Относительный момент α_m',
    formula: 'α_m = M / (R_b·b·h₀²)',
    substitution: `α_m = ${stepNum(args.momentKNM)}·10⁶ / (${stepNum(rc.rbMPa, 1)}·${stepNum(args.widthMm, 0)}·${stepNum(h0, 1)}²) = ${stepNum(rc.alphaM, 3)}`,
    result: `α_m = ${stepNum(rc.alphaM, 3)}`,
    clauseRef: 'СП 63.13330 п. 8.1.8',
  });

  steps.push({
    stepTitle: 'Относительная высота сжатой зоны ξ',
    formula: 'ξ = 1 − √(1 − 2·α_m);  при α_m > α_R принимается ξ = ξ_R',
    substitution: rc.overReinforced
      ? `α_m = ${stepNum(rc.alphaM, 3)} > α_R = ${stepNum(alphaR, 3)} → ξ = ξ_R = ${stepNum(rc.xiR, 3)}`
      : `ξ = 1 − √(1 − 2·${stepNum(rc.alphaM, 3)}) = ${stepNum(rc.xi, 3)}`,
    result: `ξ = ${stepNum(rc.xi, 3)}`,
    clauseRef: 'СП 63.13330 п. 8.1.8',
  });

  steps.push({
    stepTitle: 'Требуемая площадь растянутой арматуры',
    formula: 'A_s = ξ·b·h₀·R_b / R_s',
    substitution: `A_s = ${stepNum(rc.xi, 3)}·${stepNum(args.widthMm, 0)}·${stepNum(h0, 1)}·${stepNum(rc.rbMPa, 1)} / ${stepNum(rc.rsMPa, 0)} = ${stepNum(rc.requiredAreaMm2, 0)} мм²`,
    result: `${stepNum(rc.requiredAreaMm2, 0)} мм²`,
    clauseRef: 'СП 63.13330 п. 8.1.8',
  });

  steps.push({
    stepTitle: 'Конструктивный минимум армирования',
    formula: 'A_s,min = μ_min·b·h₀;  μ_min = 0,1 %',
    substitution: `A_s,min = 0,001·${stepNum(args.widthMm, 0)}·${stepNum(h0, 1)} = ${stepNum(rc.minAreaMm2, 0)} мм²`,
    result: `${stepNum(rc.minAreaMm2, 0)} мм²`,
  });

  steps.push({
    stepTitle: 'Принятая площадь арматуры',
    formula: 'A_s = max(A_s,треб; A_s,min)',
    substitution: `max(${stepNum(rc.requiredAreaMm2, 0)}; ${stepNum(rc.minAreaMm2, 0)}) = ${stepNum(rc.adoptedAreaMm2, 0)} мм²`,
    result: `${stepNum(rc.adoptedAreaMm2, 0)} мм²`,
  });

  const pick = rc.suggestions[0];
  if (pick) {
    steps.push({
      stepTitle: 'Подбор по сортаменту',
      formula: 'n = A_s / A_1(d), округление вверх',
      substitution: `${pick.count}Ø${pick.diameterMm} → ${stepNum(pick.areaMm2, 0)} мм² ≥ ${stepNum(rc.adoptedAreaMm2, 0)} мм²`,
      result: `${pick.count}Ø${pick.diameterMm}${args.rebarGrade ? ` ${args.rebarGrade}` : ''} (${stepNum(pick.areaMm2, 0)} мм²)`,
    });
  }

  return steps;
}
