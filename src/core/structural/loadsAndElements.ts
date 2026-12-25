import type { CalculationStep } from '../calculations/model';
import { REBAR_GRADE_PARAMS, type ConcreteClassId } from '../field/rebar';
import { CONCRETE_RB_MPA, calculateRcFlexuralRebar } from './beamBending';
import { checkRcServiceability } from './rcServiceability';
import {
  alphaDistributionByTable,
  calculateDesignResistanceR,
  type DesignResistanceRResult,
  type SoilKindSp22,
  type SoilResistanceAutoArgs,
  type StructureRigiditySp22,
} from './soilFoundationSp22';

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

// 1. Снег, ветер и сбор нагрузок по этажам (СП 20.13330)
export interface SnowWindFloorResult {
  snowDesignKPa: number;
  windDesignKPa: number;
  floorLoadPerM2KPa: number;
  totalColumnForceKN: number;
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateSnowWindAndFloorLoads(args: {
  snowSgKPa: number;
  snowMu: number;
  snowGammaF?: number;
  windW0KPa: number;
  windKHeight: number;
  windAeroC: number;
  windGammaF?: number;
  slabThicknessMm: number;
  floorFinishKPa: number;
  liveFloorKPa: number;
  floorCount: number;
  tributaryAreaM2: number;
}): SnowWindFloorResult {
  nonNeg(args.snowSgKPa, 'Нормативное значение Sg');
  nonNeg(args.snowMu, 'Коэффициент формы μ');
  nonNeg(args.windW0KPa, 'Нормативное ветровое давление w0');
  pos(args.windKHeight, 'Коэффициент высоты k(z)');
  nonNeg(args.windAeroC, 'Аэродинамический коэффициент c');
  pos(args.slabThicknessMm, 'Толщина плиты, мм');
  nonNeg(args.floorFinishKPa, 'Вес полов/перегородок, кПа');
  nonNeg(args.liveFloorKPa, 'Полезная нагрузка, кПа');
  pos(args.floorCount, 'Число этажей');
  pos(args.tributaryAreaM2, 'Грузовая площадь колонны, м²');

  const gSnow = args.snowGammaF ?? 1.4;
  const gWind = args.windGammaF ?? 1.4;
  const snowDesignKPa = args.snowSgKPa * args.snowMu * gSnow;
  const windDesignKPa = args.windW0KPa * args.windKHeight * args.windAeroC * gWind;

  const slabSelfKPa = (args.slabThicknessMm / 1000) * 25; // γ=25 кН/м3
  const floorPermDesignKPa = slabSelfKPa * 1.1 + args.floorFinishKPa * 1.2;
  const floorLiveDesignKPa = args.liveFloorKPa * (args.liveFloorKPa >= 2.0 ? 1.2 : 1.3);
  const floorLoadPerM2KPa = floorPermDesignKPa + floorLiveDesignKPa;

  const totalRoofKPa = floorPermDesignKPa + snowDesignKPa;
  const totalColumnForceKN =
    args.tributaryAreaM2 * (totalRoofKPa + Math.max(0, args.floorCount - 1) * floorLoadPerM2KPa);

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётная снеговая нагрузка',
      formula: 'S = S_g · μ · γ_f',
      substitution: `${args.snowSgKPa} · ${args.snowMu} · ${gSnow}`,
      result: `${snowDesignKPa.toFixed(2)} кПа`,
      clauseRef: 'СП 20.13330 разд. 10',
    },
    {
      stepTitle: 'Расчётная ветровая нагрузка',
      formula: 'w = w_0 · k(z) · c · γ_f',
      substitution: `${args.windW0KPa} · ${args.windKHeight} · ${args.windAeroC} · ${gWind}`,
      result: `${windDesignKPa.toFixed(2)} кПа`,
      clauseRef: 'СП 20.13330 разд. 11',
    },
    {
      stepTitle: 'Сбор нагрузок с этажей на колонну',
      formula: 'N = A_гр · [(g_покр + S) + (n − 1) · (g_пер + v_пол)]',
      substitution: `A_гр=${args.tributaryAreaM2} м², n=${args.floorCount}, q_пер=${floorLoadPerM2KPa.toFixed(2)} кПа`,
      result: `${totalColumnForceKN.toFixed(1)} кН`,
      clauseRef: 'СП 20.13330 п. 8.2',
    },
  ];

  return {
    snowDesignKPa,
    windDesignKPa,
    floorLoadPerM2KPa,
    totalColumnForceKN,
    steps,
    warnings: [
      'Коэффициенты района Sg, w0, k(z) и μ приняты по введённым значениям и требуют сверки с картой районирования СП 20.13330.',
    ],
  };
}

// 2. Расчёт ЖБ плиты (СП 63.13330)
export interface RcSlabResult {
  mxKNMPerM: number;
  myKNMPerM: number;
  asxMm2PerM: number;
  asyMm2PerM: number;
  deflectionMm: number;
  deflectionLimitMm: number;
  passesDeflection: boolean;
  /** Вторая группа: момент трещинообразования, ширина раскрытия трещин. */
  crackingMomentKNM: number;
  crackWidthMm: number;
  crackLimitMm: number;
  cracked: boolean;
  passesCrack: boolean;
  /** Общий вывод по II группе предельных состояний. */
  passesServiceability: boolean;
  steps: CalculationStep[];
  warnings: string[];
}

export function checkRcSlabTwoWay(args: {
  spanXM: number;
  spanYM: number;
  thicknessMm: number;
  coverMm: number;
  designLoadKPa: number;
  supportMode: 'four-sides' | 'one-way';
  concreteClass: ConcreteClassId;
  rebarGrade: 'A400' | 'A500C';
}): RcSlabResult {
  pos(args.spanXM, 'Меньший пролёт lx');
  pos(args.spanYM, 'Больший пролёт ly');
  pos(args.thicknessMm, 'Толщина плиты h');
  pos(args.coverMm, 'Привязка a');
  pos(args.designLoadKPa, 'Расчётная нагрузка q');

  const lx = Math.min(args.spanXM, args.spanYM);
  const ly = Math.max(args.spanXM, args.spanYM);
  const ratio = ly / lx;

  let mxKNMPerM = 0;
  let myKNMPerM = 0;
  if (args.supportMode === 'one-way' || ratio > 2.0) {
    mxKNMPerM = (args.designLoadKPa * lx * lx) / 8;
    myKNMPerM = mxKNMPerM * 0.2; // конструктивная распределительная
  } else {
    // Коэффициенты Маркуса для шарнирно опёртой по контуру плиты
    const r4 = ratio ** 4;
    const kx = r4 / (1 + r4);
    const ky = 1 / (1 + r4);
    mxKNMPerM = (kx * args.designLoadKPa * lx * lx) / 8;
    myKNMPerM = (ky * args.designLoadKPa * lx * lx) / 8;
  }

  const rcX = calculateRcFlexuralRebar({
    momentKNM: mxKNMPerM,
    widthMm: 1000,
    heightMm: args.thicknessMm,
    coverMm: args.coverMm,
    concreteClass: args.concreteClass,
    rebarGrade: args.rebarGrade,
  });
  const rcY = calculateRcFlexuralRebar({
    momentKNM: myKNMPerM,
    widthMm: 1000,
    heightMm: args.thicknessMm,
    coverMm: args.coverMm + 12,
    concreteClass: args.concreteClass,
    rebarGrade: args.rebarGrade,
  });

  // Вторая группа предельных состояний: кривизна по трещиноватому сечению и прогиб (СП 63.13330)
  const qServiceKPa = args.designLoadKPa / 1.2;
  const kxService = args.supportMode === 'one-way' || ratio > 2.0 ? 1 : ratio ** 4 / (1 + ratio ** 4);
  const serviceMomentKNMPerM = (kxService * qServiceKPa * lx * lx) / 8;
  // Шаг арматуры по ширине 1 м: по требуемой площади подбираем стержни из сортамента
  const barDiameterMm = rcX.adoptedAreaMm2 > 1600 ? 16 : rcX.adoptedAreaMm2 > 900 ? 14 : 12;
  const barAreaMm2 = (Math.PI * barDiameterMm ** 2) / 4;
  const barStepMm = Math.max(100, Math.min(300, Math.round((barAreaMm2 * 1000) / Math.max(1, rcX.adoptedAreaMm2) / 10) * 10));
  const providedAreaMm2 = (barAreaMm2 * 1000) / barStepMm;
  const service = checkRcServiceability({
    concreteClass: args.concreteClass,
    serviceMomentKNM: serviceMomentKNMPerM,
    widthMm: 1000,
    heightMm: args.thicknessMm,
    coverMm: args.coverMm,
    providedAreaMm2,
    barDiameterMm,
    spanM: lx,
    scheme: 'uniform-simple',
    deflectionLimitDenom: 200,
    crackLimitMm: 0.3,
  });

  const deflectionMm = service.deflectionMm;
  const deflectionLimitMm = service.deflectionLimitMm;

  return {
    mxKNMPerM,
    myKNMPerM,
    asxMm2PerM: rcX.adoptedAreaMm2,
    asyMm2PerM: rcY.adoptedAreaMm2,
    deflectionMm,
    deflectionLimitMm,
    passesDeflection: service.deflectionPasses,
    crackingMomentKNM: service.crackingMomentKNM,
    crackWidthMm: service.crackWidthMm,
    crackLimitMm: service.crackLimitMm,
    cracked: service.cracked,
    passesCrack: service.crackPasses,
    passesServiceability: service.passes,
    steps: [
      {
        stepTitle: 'Изгибающие моменты на 1 м полосы',
        formula: args.supportMode === 'one-way' ? 'Mx = q·lx² / 8' : 'Mx = kx·q·lx² / 8;  My = ky·q·lx² / 8',
        substitution: `lx=${lx.toFixed(2)} м, ly=${ly.toFixed(2)} м, q=${args.designLoadKPa} кПа`,
        result: `Mx=${mxKNMPerM.toFixed(2)}, My=${myKNMPerM.toFixed(2)} кН·м/м`,
        clauseRef: 'СП 63.13330 п. 8.1',
      },
      {
        stepTitle: 'Требуемая арматура (1 п.м.)',
        formula: 'As = max(Rb·b·x / Rs; As,min)',
        result: `Asx=${rcX.adoptedAreaMm2.toFixed(0)} мм²/м, Asy=${rcY.adoptedAreaMm2.toFixed(0)} мм²/м`,
        clauseRef: 'СП 63.13330 п. 8.1.8',
      },
      {
        stepTitle: 'Принятое армирование плиты (1 п.м.)',
        formula: 'A_s = A_стержня·1000/s',
        substitution: `Ø${barDiameterMm} мм с шагом ${barStepMm} мм → A_s = ${providedAreaMm2.toFixed(0)} мм²/м`,
        result: `Ø${barDiameterMm} шаг ${barStepMm} мм`,
        clauseRef: 'СП 63.13330 п. 10.3',
      },
      ...service.steps,
    ],
    warnings: [...rcX.warnings, ...service.warnings],
  };
}

// 3. Внецентренно сжатая ЖБ колонна (СП 63.13330)
export interface RcColumnResult {
  e0Mm: number;
  eta: number;
  eDesignMm: number;
  requiredTotalAsMm2: number;
  minTotalAsMm2: number;
  adoptedTotalAsMm2: number;
  passes: boolean;
  steps: CalculationStep[];
  warnings: string[];
}

export function checkRcColumnEccentric(args: {
  axialForceKN: number;
  momentKNM: number;
  widthMm: number;
  heightMm: number;
  effectiveLengthM: number;
  coverMm: number;
  concreteClass: ConcreteClassId;
  rebarGrade: 'A400' | 'A500C';
  providedTotalAsMm2?: number;
}): RcColumnResult {
  pos(args.axialForceKN, 'Продольная сила N');
  nonNeg(Math.abs(args.momentKNM), 'Момент M');
  pos(args.widthMm, 'Ширина b');
  pos(args.heightMm, 'Высота сечения h');
  pos(args.effectiveLengthM, 'Расчётная длина l0');
  pos(args.coverMm, 'Привязка a');

  const h0 = args.heightMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Высота сечения h должна превышать привязку a.');

  const rb = CONCRETE_RB_MPA[args.concreteClass];
  const rs = REBAR_GRADE_PARAMS[args.rebarGrade].rsMPa;
  const eb = args.concreteClass === 'B20' ? 27500 : args.concreteClass === 'B25' ? 30000 : 32500;

  const eaMm = Math.max(args.heightMm / 30, (args.effectiveLengthM * 1000) / 600, 10);
  const eStatMm = (Math.abs(args.momentKNM) * 1000) / args.axialForceKN;
  const e0Mm = Math.max(eStatMm, eaMm);

  const iMm4 = (args.widthMm * args.heightMm ** 3) / 12;
  const l0Mm = args.effectiveLengthM * 1000;
  const deltaE = Math.max(0.15, Math.min(1.5, e0Mm / args.heightMm));
  const kb = 0.15 / (1.5 * (0.3 + deltaE));
  const nCrKN = ((Math.PI ** 2 * kb * eb * iMm4) / (l0Mm * l0Mm)) / 1000;
  const eta = nCrKN > args.axialForceKN * 1.05 ? 1 / (1 - args.axialForceKN / nCrKN) : 10;

  const eDesignMm = e0Mm * eta + 0.5 * args.heightMm - args.coverMm;
  // Упрощённый подбор симметричной арматуры As = A's (СП 63 п. 8.1.14)
  const nNewtons = args.axialForceKN * 1000;
  const xApprox = Math.min(h0, nNewtons / (rb * args.widthMm));
  const mBalance = nNewtons * eDesignMm - rb * args.widthMm * xApprox * (h0 - 0.5 * xApprox);
  const zS = Math.max(10, h0 - args.coverMm);
  const reqOneSide = Math.max(0, mBalance / (rs * zS));
  const requiredTotalAsMm2 = 2 * reqOneSide;
  const minTotalAsMm2 = 0.002 * args.widthMm * args.heightMm; // min 0.1% x 2 стороны
  const adoptedTotalAsMm2 = Math.max(requiredTotalAsMm2, minTotalAsMm2);
  const passes = args.providedTotalAsMm2 ? args.providedTotalAsMm2 >= adoptedTotalAsMm2 && nCrKN > args.axialForceKN : nCrKN > args.axialForceKN;

  return {
    e0Mm,
    eta,
    eDesignMm,
    requiredTotalAsMm2,
    minTotalAsMm2,
    adoptedTotalAsMm2,
    passes,
    steps: [
      {
        stepTitle: 'Эксцентриситет и гибкость колонны (η)',
        formula: 'e0 = max(M/N; ea);  η = 1 / (1 − N/N_cr)',
        substitution: `e0=${e0Mm.toFixed(1)} мм, N_cr=${nCrKN.toFixed(0)} кН`,
        result: `η = ${eta.toFixed(3)}, e = ${eDesignMm.toFixed(1)} мм`,
        clauseRef: 'СП 63.13330 п. 8.1.15',
      },
      {
        stepTitle: 'Требуемое симметричное армирование',
        formula: 'As,tot = 2 · (N·e − Rb·b·x·(h0 − 0.5x)) / (Rs · (h0 − a\'))',
        result: `${adoptedTotalAsMm2.toFixed(0)} мм² (min ${minTotalAsMm2.toFixed(0)} мм²)`,
        clauseRef: 'СП 63.13330 п. 8.1.14',
      },
    ],
    warnings: nCrKN <= args.axialForceKN ? ['Внимание: критическая сила N_cr меньше продольной силы N! Увеличьте сечение колонны.'] : [],
  };
}

// 4. Узлы металлоконструкций (СП 16.13330): болты, сварка, база колонны
export function checkBoltedConnection(args: {
  shearForceKN: number;
  boltCount: number;
  boltDiameterMm: number;
  shearPlanes: number;
  sumPlateThicknessMm: number;
  rbsMPa: number;
  rbpMPa: number;
  gammaB?: number;
  /** Растягивающее усилие на соединение, кН (п. 14.2.13). */
  tensionForceKN?: number;
  /** Расчётное сопротивление растяжению одноболтового соединения R_bt, МПа (табл. 5 СП 16). */
  rbtMPa?: number;
}) {
  pos(args.shearForceKN, 'Сдвигающая сила N');
  pos(args.boltCount, 'Число болтов');
  pos(args.boltDiameterMm, 'Диаметр болта');
  pos(args.shearPlanes, 'Число плоскостей среза');
  pos(args.sumPlateThicknessMm, 'Толщина сминаемых листов');
  const tensionForceKN = args.tensionForceKN ?? 0;
  nonNeg(tensionForceKN, 'Растягивающая сила N_t');
  const rbtMPa = args.rbtMPa ?? 220;
  pos(rbtMPa, 'R_bt болта на растяжение');
  const gb = args.gammaB ?? 0.9;
  const abMm2 = (Math.PI * args.boltDiameterMm ** 2) / 4;
  // Площадь по резьбе A_bn приближённо 0,75·A_b (уточняйте по табл. Г.9 СП 16)
  const abnMm2 = 0.75 * abMm2;
  const oneBoltShearKN = (args.rbsMPa * abMm2 * args.shearPlanes * gb) / 1000;
  const oneBoltBearingKN = (args.rbpMPa * args.boltDiameterMm * args.sumPlateThicknessMm * gb) / 1000;
  const oneBoltTensionKN = (rbtMPa * abnMm2 * gb) / 1000;
  const totalCapacityKN = args.boltCount * Math.min(oneBoltShearKN, oneBoltBearingKN);
  const shearPerBoltKN = args.shearForceKN / args.boltCount;
  const tensionPerBoltKN = tensionForceKN / args.boltCount;
  const oneBoltShearDesignKN = Math.min(oneBoltShearKN, oneBoltBearingKN);
  const shearUtilization = shearPerBoltKN / oneBoltShearDesignKN;
  const tensionUtilization = tensionPerBoltKN / oneBoltTensionKN;
  // СП 16.13330 п. 14.2.13, формула (190): (N_s/N_bs)² + (N_t/N_bt)² ≤ 1
  const combinedUtilization = tensionForceKN > 0
    ? Math.sqrt(shearUtilization ** 2 + tensionUtilization ** 2)
    : shearUtilization;
  const utilization = combinedUtilization;
  const shearPasses = shearUtilization <= 1 + 1e-9;
  const tensionPasses = tensionForceKN <= 0 || tensionUtilization <= 1 + 1e-9;
  const combinedPasses = combinedUtilization <= 1 + 1e-9;
  const passes = shearPasses && tensionPasses && combinedPasses;

  const warnings: string[] = [
    'Площадь болта по резьбе принята A_bn ≈ 0,75·A_b; при ответственных соединениях принимайте A_bn и R_bs/R_bp/R_bt по табл. 5 и Г.5–Г.9 СП 16.13330.2017.',
  ];
  if (tensionForceKN > 0 && args.rbtMPa === undefined) {
    warnings.push('R_bt принято 220 МПа — уточните по классу прочности болта (табл. 5 СП 16.13330: 5.6 — 0,45·R_bun; 8.8 — 0,54·R_bun; 10.9 — 0,7·R_bun).');
  }
  if (!passes) {
    warnings.push('Болтовое соединение не проходит: увеличьте число/диаметр болтов или класс прочности.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Срез и смятие одного болта',
      formula: 'N_bs = R_bs · A_b · n_s · γ_b;  N_bp = R_bp · d · Σt · γ_b',
      substitution: `A_b = π·${args.boltDiameterMm}²/4 = ${abMm2.toFixed(1)} мм²; γ_b = ${gb}; N_bs = ${oneBoltShearKN.toFixed(1)} кН; N_bp = ${oneBoltBearingKN.toFixed(1)} кН`,
      result: `N_bs=${oneBoltShearKN.toFixed(1)} кН, N_bp=${oneBoltBearingKN.toFixed(1)} кН`,
      clauseRef: 'СП 16.13330.2017 п. 14.2.9, формулы (186), (187)',
    },
    ...(tensionForceKN > 0
      ? [{
          stepTitle: 'Растяжение одного болта',
          formula: 'N_bt = R_bt · A_bn · γ_b',
          substitution: `A_bn ≈ 0,75·A_b = ${abnMm2.toFixed(1)} мм²; N_bt = ${rbtMPa}·${abnMm2.toFixed(1)}·${gb}/1000 = ${oneBoltTensionKN.toFixed(1)} кН; N_t,болт = ${tensionForceKN}/${args.boltCount} = ${tensionPerBoltKN.toFixed(1)} кН`,
          result: `${tensionPerBoltKN.toFixed(1)} ≤ ${oneBoltTensionKN.toFixed(1)} кН (${(tensionUtilization * 100).toFixed(1)} %)`,
          clauseRef: 'СП 16.13330.2017 п. 14.2.9, формула (188)',
        }]
      : []),
    {
      stepTitle: 'Несущая способность группы болтов на срез',
      formula: 'N_cap = n · min(N_bs; N_bp)',
      substitution: `N_cap = ${args.boltCount}·min(${oneBoltShearKN.toFixed(1)}; ${oneBoltBearingKN.toFixed(1)}) = ${totalCapacityKN.toFixed(1)} кН; V/болт = ${shearPerBoltKN.toFixed(1)} кН`,
      result: `${totalCapacityKN.toFixed(1)} кН (исп. ${(shearUtilization * 100).toFixed(1)}%)`,
      clauseRef: 'СП 16.13330.2017 п. 14.2.10, формула (189)',
    },
    ...(tensionForceKN > 0
      ? [{
          stepTitle: 'Совместное действие среза и растяжения',
          formula: '(N_s/N_bs)² + (N_t/N_bt)² ≤ 1',
          substitution: `(${shearUtilization.toFixed(3)})² + (${tensionUtilization.toFixed(3)})² = ${(combinedUtilization ** 2).toFixed(3)}; √ = ${combinedUtilization.toFixed(3)}`,
          result: combinedPasses ? 'выполняется' : 'не выполняется',
          clauseRef: 'СП 16.13330.2017 п. 14.2.13, формула (190)',
        }]
      : []),
  ];

  return {
    oneBoltShearKN,
    oneBoltBearingKN,
    oneBoltTensionKN,
    totalCapacityKN,
    shearPerBoltKN,
    tensionPerBoltKN,
    shearUtilization,
    tensionUtilization,
    combinedUtilization,
    utilization,
    shearPasses,
    tensionPasses,
    combinedPasses,
    passes,
    warnings,
    steps,
  };
}

export type FrictionBoltClass = '8.8' | '10.9';
export type FrictionSurfaceKind = 'grit-blast' | 'flame' | 'wire-brush' | 'unprepared';

export const FRICTION_BOLT_CLASSES: Record<FrictionBoltClass, { label: string; rbunMPa: number; rbtDefaultMPa: number }> = {
  '8.8': { label: '8.8', rbunMPa: 800, rbtDefaultMPa: 432 },
  '10.9': { label: '10.9', rbunMPa: 1100, rbtDefaultMPa: 770 },
};

export const FRICTION_SURFACES: Record<FrictionSurfaceKind, {
  label: string;
  mu: number;
  gammaHStatic: number;
  gammaHDynamic: number;
}> = {
  'grit-blast': { label: 'Абразивоструйная очистка по регламенту', mu: 0.58, gammaHStatic: 1.12, gammaHDynamic: 1.35 },
  flame: { label: 'Газопламенная / абразивоструйная без консервации', mu: 0.42, gammaHStatic: 1.12, gammaHDynamic: 1.35 },
  'wire-brush': { label: 'Стальные щётки без шлифовки', mu: 0.35, gammaHStatic: 1.17, gammaHDynamic: 1.35 },
  unprepared: { label: 'Без специальной обработки (обезжиривание)', mu: 0.25, gammaHStatic: 1.30, gammaHDynamic: 1.70 },
};

/**
 * Расчёт фрикционного соединения на болтах с контролируемым натяжением (СП 16.13330.2017 п. 14.3.3—14.3.6):
 * Q_bh = R_bt · A_bn · μ / γ_h (на одну плоскость трения);
 * N_cap = n · n_s · Q_bh · γ_b · γ_c, γ_b = 0,8 / 0,9 / 1,0 при числе болтов <5 / 5…9 / ≥10;
 * при растяжении болтов γ_b умножается на (1 − N_t/P_b), P_b = R_bt·A_bn.
 */
export function checkFrictionConnection(args: {
  boltClass: FrictionBoltClass;
  boltDiameterMm: number;
  boltCount: number;
  frictionPlanes: number;
  shearForceKN: number;
  surface: FrictionSurfaceKind;
  /** Способ контроля натяжения: по моменту закручивания (по умолчанию) или по углу поворота гайки (×0,9 к γ_h). */
  tensionControl?: 'torque' | 'angle';
  loading?: 'static' | 'dynamic';
  /** R_bt одноболтового соединения, МПа (по умолчанию — табл. 5 СП 16 для класса болта). */
  rbtMPa?: number;
  /** Площадь болта по резьбе A_bn, мм² (по умолчанию 0,75·A_b). */
  boltStressAreaMm2?: number;
  /** Растягивающее усилие на один болт, кН (п. 14.3.6). */
  tensionPerBoltKN?: number;
  gammaC?: number;
}) {
  pos(args.boltDiameterMm, 'Диаметр болта');
  pos(args.boltCount, 'Число болтов');
  pos(args.frictionPlanes, 'Число плоскостей трения');
  pos(args.shearForceKN, 'Сдвигающая сила N');
  const surface = FRICTION_SURFACES[args.surface];
  if (!surface) throw new RangeError('Неизвестный способ обработки поверхностей фрикционного соединения.');
  const cls = FRICTION_BOLT_CLASSES[args.boltClass];
  if (!cls) throw new RangeError('Класс болтов фрикционного соединения: 8.8 или 10.9.');
  const gammaC = args.gammaC ?? 1;
  pos(gammaC, 'Коэффициент условий работы γc');
  const rbtMPa = args.rbtMPa ?? cls.rbtDefaultMPa;
  pos(rbtMPa, 'R_bt одноболтового соединения, МПа');
  const loading = args.loading ?? 'static';
  const gammaH = (loading === 'dynamic' ? surface.gammaHDynamic : surface.gammaHStatic)
    * (args.tensionControl === 'angle' ? 0.9 : 1);
  const abMm2 = (Math.PI * args.boltDiameterMm ** 2) / 4;
  const abnMm2 = args.boltStressAreaMm2 ?? 0.75 * abMm2;
  pos(abnMm2, 'Площадь болта по резьбе A_bn, мм²');
  const tensionPerBoltKN = args.tensionPerBoltKN ?? 0;
  nonNeg(tensionPerBoltKN, 'Растяжение на болт N_t');

  const qbhPerPlaneKN = (rbtMPa * abnMm2 * surface.mu) / gammaH / 1000;
  const pbKN = (rbtMPa * abnMm2) / 1000;
  const count = Math.round(args.boltCount);
  const gammaB = count < 5 ? 0.8 : count < 10 ? 0.9 : 1.0;
  const tensionFactor = tensionPerBoltKN > 0 ? Math.max(0, 1 - tensionPerBoltKN / Math.max(1e-9, pbKN)) : 1;
  const totalCapacityKN = count * args.frictionPlanes * qbhPerPlaneKN * gammaB * tensionFactor * gammaC;
  const utilization = args.shearForceKN / totalCapacityKN;
  const passes = utilization <= 1 + 1e-9;

  const warnings: string[] = [
    'Расчёт по СП 16.13330.2017 п. 14.3: μ и γ_h — по табл. 42; A_bn принята 0,75·A_b (уточняйте по табл. Г.9); коэффициент γ_b зависит от числа болтов и при растяжении умножается на (1 − N_t/P_b).',
  ];
  if (count < 5) {
    warnings.push('Число болтов менее 5: коэффициент условий работы фрикционного соединения γ_b = 0,8 (п. 14.3.4).');
  }
  if (tensionPerBoltKN > 0) {
    warnings.push(`Растяжение болтов снижает трение: (1 − N_t/P_b) = ${tensionFactor.toFixed(3)} (${tensionPerBoltKN} кН на болт при P_b = ${pbKN.toFixed(1)} кН).`);
  }
  if (!passes) {
    warnings.push('Фрикционное соединение не проходит: увеличьте число болтов/площадь трения или примените более качественную обработку поверхностей.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Площадь болта и расчётное сопротивление растяжению',
      formula: 'A_b = π·d²/4;  A_bn ≈ 0,75·A_b;  R_bt — табл. 5 СП 16',
      substitution: `A_b = ${abMm2.toFixed(1)} мм²; A_bn = ${abnMm2.toFixed(1)} мм²; R_bt = ${rbtMPa} МПа (класс ${cls.label})`,
      result: `A_bn = ${abnMm2.toFixed(1)} мм² · P_b = ${pbKN.toFixed(1)} кН`,
      clauseRef: 'СП 16.13330.2017 п. 6.5, табл. 5, 14.3.3',
    },
    {
      stepTitle: 'Усилие на одну плоскость трения',
      formula: 'Q_bh = R_bt · A_bn · μ / γ_h',
      substitution: `Q_bh = ${rbtMPa}·${abnMm2.toFixed(1)}·${surface.mu}/${gammaH.toFixed(2)} / 1000 = ${qbhPerPlaneKN.toFixed(2)} кН (${surface.label})`,
      result: `${qbhPerPlaneKN.toFixed(2)} кН`,
      clauseRef: 'СП 16.13330.2017 п. 14.3.3, формула (191), табл. 42',
    },
    {
      stepTitle: 'Несущая способность соединения',
      formula: 'N_cap = n · n_s · Q_bh · γ_b · γ_c;  γ_b = 0,8/0,9/1,0 (n < 5 / 5…9 / ≥ 10)',
      substitution: `N_cap = ${count}·${args.frictionPlanes}·${qbhPerPlaneKN.toFixed(2)}·${gammaB}${tensionFactor < 1 ? `·${tensionFactor.toFixed(3)}` : ''}·${gammaC} = ${totalCapacityKN.toFixed(1)} кН`,
      result: `${totalCapacityKN.toFixed(1)} кН (исп. ${(utilization * 100).toFixed(1)}%)`,
      clauseRef: 'СП 16.13330.2017 п. 14.3.4, формула (192)',
    },
    {
      stepTitle: 'Проверка фрикционного соединения',
      formula: 'N ≤ N_cap',
      substitution: `${args.shearForceKN} ${passes ? '≤' : '>'} ${totalCapacityKN.toFixed(1)} кН`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 16.13330.2017 п. 14.3.4',
    },
  ];

  return {
    rbtMPa,
    abnMm2,
    mu: surface.mu,
    gammaH,
    gammaB,
    tensionFactor,
    qbhPerPlaneKN,
    pbKN,
    totalCapacityKN,
    utilization,
    passes,
    warnings,
    steps,
  };
}


export function checkFilletWeld(args: {
  forceKN: number;
  legKfMm: number;
  weldLengthMm: number;
  rwfMPa: number;
  rwzMPa: number;
  betaF?: number;
  betaZ?: number;
}) {
  pos(args.forceKN, 'Сила на шов N');
  pos(args.legKfMm, 'Катет шва kf');
  pos(args.weldLengthMm, 'Расчётная длина шва lw');
  const bf = args.betaF ?? 0.7;
  const bz = args.betaZ ?? 1.0;
  const capWeldMetalKN = (bf * args.legKfMm * args.weldLengthMm * args.rwfMPa) / 1000;
  const capFusionKN = (bz * args.legKfMm * args.weldLengthMm * args.rwzMPa) / 1000;
  const capacityKN = Math.min(capWeldMetalKN, capFusionKN);
  const utilization = args.forceKN / capacityKN;
  const utilizationWeldMetal = args.forceKN / capWeldMetalKN;
  const utilizationFusion = args.forceKN / capFusionKN;
  const passes = utilization <= 1 + 1e-9;
  return {
    capWeldMetalKN,
    capFusionKN,
    capacityKN,
    utilization,
    utilizationWeldMetal,
    utilizationFusion,
    passes,
    warnings: capacityKN > 0 ? [] : ['Несущая способность шва нулевая — проверьте катет и длину шва.'],
    steps: [
      {
        stepTitle: 'Сварной шов по металлу шва (R_wf)',
        formula: 'N_wf = β_f·k_f·l_w·R_wf',
        substitution: `N_wf = ${bf}·${args.legKfMm}·${args.weldLengthMm}·${args.rwfMPa} / 1000 = ${capWeldMetalKN.toFixed(1)} кН`,
        result: `${capWeldMetalKN.toFixed(1)} кН`,
        clauseRef: 'СП 16.13330.2017 п. 14.1.16, формула (176)',
      },
      {
        stepTitle: 'Сварной шов по металлу границы сплавления (R_wz)',
        formula: 'N_wz = β_z·k_f·l_w·R_wz',
        substitution: `N_wz = ${bz}·${args.legKfMm}·${args.weldLengthMm}·${args.rwzMPa} / 1000 = ${capFusionKN.toFixed(1)} кН`,
        result: `${capFusionKN.toFixed(1)} кН`,
        clauseRef: 'СП 16.13330.2017 п. 14.1.16, формула (177)',
      },
      {
        stepTitle: 'Проверка сварного соединения',
        formula: 'N ≤ min(N_wf; N_wz)',
        substitution: `${args.forceKN} ${passes ? '≤' : '>'} min(${capWeldMetalKN.toFixed(1)}; ${capFusionKN.toFixed(1)}) = ${capacityKN.toFixed(1)} кН (исп. ${(utilization * 100).toFixed(1)}%)`,
        result: passes ? 'выполняется' : 'не выполняется',
        clauseRef: 'СП 16.13330.2017 п. 14.1.16',
      },
    ],
  };
}

export function checkSteelColumnBase(args: {
  axialForceKN: number;
  momentKNM: number;
  plateWidthBMm: number;
  plateLengthLMm: number;
  plateThicknessMm: number;
  cantileverMm: number;
  concreteBearingRblocMPa: number;
  steelRyMPa: number;
}) {
  pos(args.axialForceKN, 'Сила N');
  pos(args.plateWidthBMm, 'Ширина плиты B');
  pos(args.plateLengthLMm, 'Длина плиты L');
  pos(args.plateThicknessMm, 'Толщина плиты t');
  pos(args.cantileverMm, 'Консольный свес c');

  const areaMm2 = args.plateWidthBMm * args.plateLengthLMm;
  const wxMm3 = (args.plateWidthBMm * args.plateLengthLMm ** 2) / 6;
  const pMaxMPa = (args.axialForceKN * 1000) / areaMm2 + (Math.abs(args.momentKNM) * 1e6) / wxMm3;
  const pMinMPa = (args.axialForceKN * 1000) / areaMm2 - (Math.abs(args.momentKNM) * 1e6) / wxMm3;
  const bearingPasses = pMaxMPa <= args.concreteBearingRblocMPa;

  // Изгибающий момент на 1 мм ширины консольного участка: M = 0.5 * pMax * c^2
  const mPlateNmmPerMm = 0.5 * pMaxMPa * args.cantileverMm ** 2;
  const requiredThicknessMm = Math.sqrt((6 * mPlateNmmPerMm) / args.steelRyMPa);
  const platePasses = args.plateThicknessMm >= requiredThicknessMm;
  const anchorTensionKN = pMinMPa < 0 ? Math.abs(pMinMPa) * (args.plateWidthBMm * args.plateLengthLMm * 0.25) / 1000 : 0;

  return {
    pMaxMPa,
    pMinMPa,
    requiredThicknessMm,
    anchorTensionKN,
    bearingPasses,
    platePasses,
    passes: bearingPasses && platePasses,
    steps: [
      {
        stepTitle: 'Смятие бетона под опорной плитой',
        formula: 'σ_max = N/(B·L) + 6·M/(B·L²)',
        result: `${pMaxMPa.toFixed(2)} МПа (предел ${args.concreteBearingRblocMPa} МПа)`,
        clauseRef: 'СП 16 / СП 63',
      },
      {
        stepTitle: 'Требуемая толщина опорной плиты',
        formula: 't_req = √(3 · σ_max · c² / Ry)',
        result: `${requiredThicknessMm.toFixed(1)} мм (принято ${args.plateThicknessMm} мм)`,
        clauseRef: 'Пособие по проектированию КМ',
      },
    ],
  };
}

// 5. Геотехника: осадка послойным суммированием, сваи, подпорная стена (СП 22 / СП 24)
export interface SoilLayerInput {
  name: string;
  thicknessM: number;
  modulusMPa: number;
  gammaKNM3: number;
  /** Угол внутреннего трения φ_II, град (для R по формуле (5.7) СП 22.13330). */
  phiDeg?: number;
  /** Удельное сцепление c_II, кПа. */
  cohesionKPa?: number;
  /** Вид грунта слоя по табл. 5.4 СП 22.13330. */
  soilKind?: SoilKindSp22;
  /** Показатель текучести I_L (для глинистых грунтов). */
  liquidityIndex?: number;
}

export function calculateSoilSettlement(args: {
  pressureKPa: number;
  depthM: number;
  widthBM: number;
  lengthLM: number;
  layers: readonly SoilLayerInput[];
  /** Осреднённый удельный вес грунтов выше подошвы γ′_II, кН/м³ (по умолчанию — γ первого слоя). */
  aboveBaseGammaKNM3?: number;
  /** Предельная осадка S_u, мм (по умолчанию 100 мм; уточните по СП 22.13330). */
  allowableSettlementMm?: number;
  /** Вид грунта под подошвой по табл. 5.4 (для γc1/γc2). */
  soilKind?: SoilKindSp22;
  /** Показатель текучести I_L для глинистых грунтов. */
  liquidityIndex?: number;
  /** Тип конструктивной схемы здания (жёсткость) для γc2. */
  structureRigidity?: StructureRigiditySp22;
  /** true — характеристики по таблицам (k = 1,1); false — по испытаниям (k = 1,0). */
  strengthByTables?: boolean;
  /** Приведённая глубина заложения d1, м (по умолчанию d). */
  reducedDepthD1M?: number;
  /** Глубина подвала, м. */
  basementDepthM?: number;
  /** Ширина подвала, м. */
  basementWidthM?: number;
}) {
  pos(args.pressureKPa, 'Среднее давление под подошвой p');
  pos(args.widthBM, 'Ширина подошвы B');
  pos(args.lengthLM, 'Длина подошвы L');
  nonNeg(args.depthM, 'Глубина заложения d, м');
  if (!args.layers.length) throw new RangeError('Задайте хотя бы один слой грунта.');

  const beta = 0.8;
  // b — меньшая сторона подошвы, l — большая (η = l/b ≥ 1; η ≥ 10 — ленточный фундамент)
  const bSmall = Math.min(args.widthBM, args.lengthLM);
  const lLarge = Math.max(args.widthBM, args.lengthLM);
  const eta = lLarge / bSmall;
  // Коэффициент рассеивания α — по таблице СП 22.13330: ξ = 2z/b, η = l/b
  const alphaAtZ = (zM: number) => alphaDistributionByTable((2 * zM) / bSmall, eta);

  const aboveGamma = args.aboveBaseGammaKNM3 ?? args.layers[0].gammaKNM3;
  pos(aboveGamma, 'Удельный вес грунта выше подошвы γ′_II, кН/м³');
  const allowableSettlementMm = args.allowableSettlementMm ?? 100;
  pos(allowableSettlementMm, 'Предельная осадка S_u, мм');

  // Природное давление на уровне подошвы — по γ′_II выше подошвы (без зашитых 18 кН/м³)
  const sigmaZg0KPa = aboveGamma * args.depthM;
  const pNet = Math.max(0, args.pressureKPa - sigmaZg0KPa);

  let zCurr = 0;
  let sigmaZg = sigmaZg0KPa;
  let settlementM = 0;
  let compressibleDepthM = 0;
  let alphaAtHc = 0;
  let boundaryFound = false;

  for (const layer of args.layers) {
    pos(layer.thicknessM, 'Толщина слоя грунта, м');
    pos(layer.modulusMPa, 'Модуль деформации слоя E, МПа');
    pos(layer.gammaKNM3, 'Удельный вес слоя γ, кН/м³');
    const stepM = Math.min(0.4, layer.thicknessM);
    const stepCount = Math.max(1, Math.ceil(layer.thicknessM / stepM));
    const dz = layer.thicknessM / stepCount;
    const eKPa = layer.modulusMPa * 1000;

    for (let i = 0; i < stepCount; i += 1) {
      const zMid = zCurr + dz / 2;
      const alpha = alphaAtZ(zMid);
      const sigmaZp = alpha * pNet;
      // σ_zg послойно: γ каждого слоя
      sigmaZg += layer.gammaKNM3 * (dz / 2);
      if (sigmaZp <= 0.5 * sigmaZg && zMid > 0.5 * bSmall) {
        boundaryFound = true;
        zCurr += dz;
        sigmaZg += layer.gammaKNM3 * (dz / 2);
        continue;
      }
      compressibleDepthM = Math.max(compressibleDepthM, zCurr + dz);
      alphaAtHc = alpha;
      settlementM += (beta * sigmaZp * dz) / eKPa;
      zCurr += dz;
      sigmaZg += layer.gammaKNM3 * (dz / 2);
    }
    if (boundaryFound) break;
  }

  // R по формуле (5.7) СП 22.13330 — если для всех слоёв заданы φ_II и c_II
  const layersHaveStrength = args.layers.every(l => l.phiDeg !== undefined && l.cohesionKPa !== undefined);
  let rResult: DesignResistanceRResult | null = null;
  if (layersHaveStrength) {
    rResult = calculateDesignResistanceR({
      widthBM: bSmall,
      depthM: args.depthM,
      layers: args.layers,
      aboveBaseGammaKNM3: aboveGamma,
      soilKind: args.soilKind ?? args.layers[0].soilKind,
      liquidityIndex: args.liquidityIndex ?? args.layers[0].liquidityIndex,
      structureRigidity: args.structureRigidity,
      strengthByTables: args.strengthByTables,
      reducedDepthD1M: args.reducedDepthD1M,
      basementDepthM: args.basementDepthM,
      basementWidthM: args.basementWidthM,
    });
  }

  const settlementMm = settlementM * 1000;
  const designResistanceR = rResult ? rResult.R : null;
  const settlementPasses = settlementMm <= allowableSettlementMm + 1e-9;
  const resistancePasses = rResult ? args.pressureKPa <= rResult.R + 1e-9 : null;
  const passes = settlementPasses && (resistancePasses === null || resistancePasses);

  const fmt = (v: number, d = 2) => v.toFixed(d);
  const warnings: string[] = [
    'Расчёт оценочный: осадка — по СП 22.13330.2016 (действующая редакция), п. 5.6.31 (послойное суммирование, β = 0,8); α — по таблице коэффициентов рассеивания СП 22.13330 (двойная интерполяция по ξ = 2z/b и η = l/b); σ_zg — послойно по γ_i слоёв. Уточните по геологии (ИГЭ) и рабочей документации.',
  ];
  if (!boundaryFound) {
    warnings.push('Нижняя граница сжимаемой толщи не найдена в пределах заданных слоёв (σ_zp > 0,5·σ_zg) — добавьте слои грунта.');
  }
  if (!layersHaveStrength) {
    warnings.push('R не рассчитано: задайте φ_II и c_II для всех слоёв (или введите R вручную в проверке подошвы).');
  }
  if (!settlementPasses) {
    warnings.push(`Осадка превышает предел: S = ${fmt(settlementMm, 1)} мм > S_u = ${fmt(allowableSettlementMm, 1)} мм — увеличьте размеры подошвы или замените грунт основания.`);
  }
  if (rResult && resistancePasses === false) {
    warnings.push(`Давление под подошвой p = ${fmt(args.pressureKPa, 1)} кПа > R = ${fmt(rResult.R, 1)} кПа — увеличьте размеры подошвы B × L.`);
  }
  if (rResult) warnings.push(...rResult.warnings);

  const xiAtHc = (2 * Math.max(compressibleDepthM, 1e-6)) / bSmall;
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Природное давление на уровне подошвы и дополнительное давление',
      formula: 'σ_zg,0 = γ′_II·d;  p_0 = p − σ_zg,0',
      substitution: `σ_zg,0 = ${fmt(aboveGamma, 1)}·${fmt(args.depthM, 2)} = ${fmt(sigmaZg0KPa, 1)} кПа; p_0 = ${fmt(args.pressureKPa, 1)} − ${fmt(sigmaZg0KPa, 1)} = ${fmt(pNet, 1)} кПа`,
      result: `σ_zg,0 = ${fmt(sigmaZg0KPa, 1)} кПа; p_0 = ${fmt(pNet, 1)} кПа`,
      clauseRef: 'СП 22.13330.2016 п. 5.6.31',
    },
    {
      stepTitle: 'Коэффициент рассеивания α по таблице и глубина сжимаемой толщи',
      formula: 'α = f(ξ = 2z/b; η = l/b) — по таблице СП 22.13330; σ_zp = α·p_0; σ_zg(z) = σ_zg,0 + Σγ_i·h_i; H_c при σ_zp ≤ 0,5·σ_zg',
      substitution: `b = ${fmt(bSmall, 2)} м, l = ${fmt(lLarge, 2)} м (η = ${fmt(eta, 2)}); H_c = ${fmt(compressibleDepthM, 2)} м: ξ = ${fmt(xiAtHc, 2)}, α = ${fmt(alphaAtHc, 3)}`,
      result: `H_c = ${fmt(compressibleDepthM, 2)} м`,
      clauseRef: 'СП 22.13330.2016 п. 5.6.31 (таблица коэффициентов α)',
    },
    {
      stepTitle: 'Осадка методом послойного суммирования',
      formula: 'S = β·Σ(σ_zp,i·h_i/E_i), β = 0,8',
      substitution: `S = 0,8·Σ(σ_zp,i·h_i/E_i) = ${fmt(settlementMm, 1)} мм; предел S_u = ${fmt(allowableSettlementMm, 1)} мм`,
      result: settlementPasses ? 'осадка в пределах S_u' : 'осадка превышает S_u',
      clauseRef: 'СП 22.13330.2016 п. 5.6.31',
    },
  ];
  if (rResult) steps.push(...rResult.steps);
  steps.push({
    stepTitle: 'Сравнение осадки и давления с пределами',
    formula: 'S ≤ S_u;  p ≤ R (краевое p_max ≤ 1,2·R — в проверке подошвы)',
    substitution: `S = ${fmt(settlementMm, 1)} мм ${settlementPasses ? '≤' : '>'} S_u = ${fmt(allowableSettlementMm, 1)} мм`
      + (designResistanceR !== null
        ? `; p = ${fmt(args.pressureKPa, 1)} ${resistancePasses ? '≤' : '>'} R = ${fmt(designResistanceR, 1)} кПа`
        : '; R не рассчитано'),
    result: passes ? 'выполняется' : 'не выполняется',
    clauseRef: 'СП 22.13330.2016 п. 5.6.7, 5.6.31',
  });

  return {
    pNetKPa: pNet,
    sigmaZg0KPa,
    compressibleDepthM,
    settlementMm,
    allowableSettlementMm,
    settlementPasses,
    designResistanceR,
    resistancePasses,
    passes,
    warnings,
    steps,
  };
}

export function checkPileFoundation(args: {
  pileSideMm: number;
  pileLengthM: number;
  tipResistanceR_KPa: number;
  avgShaftFrictionF_KPa: number;
  gammaK?: number;
  pileCount: number;
  verticalLoadKN: number;
  momentXKNM: number;
  maxRowOffsetM: number;
  sumX2M2: number;
}) {
  pos(args.pileSideMm, 'Сечение сваи');
  pos(args.pileLengthM, 'Длина сваи');
  pos(args.pileCount, 'Количество свай');
  const sideM = args.pileSideMm / 1000;
  const tipAreaM2 = sideM * sideM;
  const perimeterM = 4 * sideM;
  const fdKN = tipAreaM2 * args.tipResistanceR_KPa + perimeterM * args.pileLengthM * args.avgShaftFrictionF_KPa;
  const gk = args.gammaK ?? 1.4;
  const allowPileKN = fdKN / gk;
  const momentShare = args.sumX2M2 > 0 ? (Math.abs(args.momentXKNM) * args.maxRowOffsetM) / args.sumX2M2 : 0;
  const maxPileLoadKN = args.verticalLoadKN / args.pileCount + momentShare;
  const utilization = maxPileLoadKN / allowPileKN;

  return {
    fdKN,
    allowPileKN,
    maxPileLoadKN,
    utilization,
    passes: utilization <= 1.0,
    steps: [
      {
        stepTitle: 'Несущая способность сваи и расчётная нагрузка',
        formula: 'F_d = R·A + u·f·L;  N_доп = F_d / γ_k',
        result: `F_d=${fdKN.toFixed(1)} кН, N_доп=${allowPileKN.toFixed(1)} кН`,
        clauseRef: 'СП 24.13330 п. 7.2',
      },
      {
        stepTitle: 'Максимальная нагрузка на крайнюю сваю',
        formula: 'N_max = N/n + M·x_max / Σx_i²',
        result: `${maxPileLoadKN.toFixed(1)} кН (исп. ${(utilization * 100).toFixed(1)}%)`,
        clauseRef: 'СП 24.13330 п. 7.1',
      },
    ],
  };
}

export function checkRetainingWall(args: {
  heightM: number;
  baseWidthBM: number;
  wallWeightKNPerM: number;
  soilFrictionPhiDeg: number;
  soilDensityKNM3: number;
  surchargeQKPa: number;
  baseFrictionMu: number;
}) {
  pos(args.heightM, 'Высота стены H');
  pos(args.baseWidthBM, 'Ширина подошвы B');
  pos(args.wallWeightKNPerM, 'Вес стены с грунтом на уступе');
  const phiRad = (args.soilFrictionPhiDeg * Math.PI) / 180;
  const ka = Math.tan(Math.PI / 4 - phiRad / 2) ** 2;
  const eaSoil = 0.5 * args.soilDensityKNM3 * args.heightM ** 2 * ka;
  const eaSurcharge = args.surchargeQKPa * args.heightM * ka;
  const totalHorizontalKN = eaSoil + eaSurcharge;

  const slidingResistance = args.wallWeightKNPerM * args.baseFrictionMu;
  const slidingSafety = slidingResistance / Math.max(1e-6, totalHorizontalKN);

  const stabilizingMoment = args.wallWeightKNPerM * (args.baseWidthBM * 0.5);
  const overturningMoment = eaSoil * (args.heightM / 3) + eaSurcharge * (args.heightM / 2);
  const overturningSafety = stabilizingMoment / Math.max(1e-6, overturningMoment);

  return {
    ka,
    totalHorizontalKN,
    slidingSafety,
    overturningSafety,
    passes: slidingSafety >= 1.2 && overturningSafety >= 1.5,
    steps: [
      {
        stepTitle: 'Коэффициент активного давления грунта Ренкина',
        formula: 'K_a = tg²(45° − φ/2);  E_a = (0.5·γ·H² + q·H)·K_a',
        result: `K_a=${ka.toFixed(3)}, E_a=${totalHorizontalKN.toFixed(1)} кН/м`,
        clauseRef: 'СП 22.13330 п. 9',
      },
      {
        stepTitle: 'Коэффициенты запаса на сдвиг и опрокидывание',
        formula: 'k_сдв = (G·μ)/E_a ≥ 1.2;  k_опр = M_уд/M_опр ≥ 1.5',
        result: `k_сдв=${slidingSafety.toFixed(2)}, k_опр=${overturningSafety.toFixed(2)}`,
        clauseRef: 'СП 22.13330 п. 9',
      },
    ],
  };
}

// 6. Ленточный фундамент (СП 22 / СП 63) и Деревянные конструкции (СП 64.13330)
export function checkStripFooting(args: {
  linearLoadKNPerM: number;
  momentKNMPerM: number;
  wallThicknessM: number;
  footingWidthBM: number;
  footingHeightMm: number;
  embedmentDepthM: number;
  /** Ручное значение R, кПа (если не задан autoResistance). */
  soilRKPa?: number;
  /** Расчёт R по формуле (5.7) СП 22.13330 — альтернатива ручному вводу. */
  autoResistance?: SoilResistanceAutoArgs;
  concreteClass?: ConcreteClassId;
}) {
  pos(args.linearLoadKNPerM, 'Нагрузка на 1 п.м. стены');
  pos(args.wallThicknessM, 'Толщина стены');
  pos(args.footingWidthBM, 'Ширина подошвы ленты b');
  pos(args.footingHeightMm, 'Высота подошвы h');
  nonNeg(args.embedmentDepthM, 'Глубина заложения d, м');

  let rResult: DesignResistanceRResult | null = null;
  let soilR: number;
  if (args.autoResistance) {
    rResult = calculateDesignResistanceR({
      ...args.autoResistance,
      widthBM: args.footingWidthBM,
      depthM: args.embedmentDepthM,
    });
    soilR = rResult.R;
  } else {
    if (args.soilRKPa === undefined) {
      throw new RangeError('Расчётное сопротивление грунта R, кПа: задайте значение или включите расчёт по формуле СП 22.');
    }
    pos(args.soilRKPa, 'Расчётное сопротивление грунта R');
    soilR = args.soilRKPa;
  }

  const nTot = args.linearLoadKNPerM + 20 * args.footingWidthBM * args.embedmentDepthM;
  const areaPerM = args.footingWidthBM;
  const wPerM = (args.footingWidthBM ** 2) / 6;
  const pAvgKPa = nTot / areaPerM;
  const pMaxKPa = pAvgKPa + Math.abs(args.momentKNMPerM) / wPerM;
  const pMinKPa = pAvgKPa - Math.abs(args.momentKNMPerM) / wPerM;
  const soilPasses = pAvgKPa <= soilR && pMaxKPa <= 1.2 * soilR && pMinKPa >= 0;

  const cantileverM = Math.max(0, (args.footingWidthBM - args.wallThicknessM) / 2);
  const mCantileverKNMPerM = 0.5 * pMaxKPa * cantileverM ** 2 * 1.15; // расчётный отпор
  const rc = calculateRcFlexuralRebar({
    momentKNM: Math.max(0.1, mCantileverKNMPerM),
    widthMm: 1000,
    heightMm: args.footingHeightMm,
    coverMm: 50,
    concreteClass: args.concreteClass ?? 'B20',
    rebarGrade: 'A500C',
  });

  const warnings: string[] = [];
  if (!rResult) {
    warnings.push(`R = ${soilR.toFixed(1)} кПа принято вручную (при наличии φ_II, c_II, γ и I_L переключите расчёт R по формуле (5.7) СП 22.13330).`);
  } else {
    warnings.push(...rResult.warnings);
  }
  if (!soilPasses) {
    warnings.push(`Давление под подошвой превышает R или 1,2·R (p = ${pAvgKPa.toFixed(1)} кПа, p_max = ${pMaxKPa.toFixed(1)} кПа, R = ${soilR.toFixed(1)} кПа) — увеличьте ширину подошвы ленты.`);
  }

  const steps: CalculationStep[] = [
    ...(rResult ? rResult.steps : []),
    {
      stepTitle: 'Давление под подошвой ленты (1 п.м.)',
      formula: 'p_max,min = (N + γ_cp·b·d)/b ± 6·M / b²',
      result: `avg=${pAvgKPa.toFixed(1)}, max=${pMaxKPa.toFixed(1)} кПа (R=${soilR.toFixed(1)} кПа)`,
      clauseRef: 'СП 22.13330.2016 п. 5.6',
    },
    {
      stepTitle: 'Поперечная арматура консоли подошвы',
      formula: 'M_к = 0.5·p_max·l_к²·γ_f;  As по СП 63',
      result: `M=${mCantileverKNMPerM.toFixed(2)} кН·м/м, As=${rc.adoptedAreaMm2.toFixed(0)} мм²/м`,
      clauseRef: 'СП 63.13330 п. 8.1',
    },
  ] satisfies CalculationStep[];

  return {
    pAvgKPa,
    pMaxKPa,
    pMinKPa,
    mCantileverKNMPerM,
    requiredAsMm2PerM: rc.adoptedAreaMm2,
    soilResistanceKPa: soilR,
    resistanceSource: rResult ? 'sp22' as const : 'manual' as const,
    soilPasses,
    passes: soilPasses,
    warnings,
    steps,
  };
}

export type TimberGradeId = 'grade-1' | 'grade-2' | 'grade-3' | 'glulam-1' | 'glulam-2';

export const TIMBER_GRADE_PARAMS: Record<TimberGradeId, {
  label: string;
  ruMPa: number;
  rcMPa: number;
  rskMPa: number;
  rcm90MPa: number;
  eMPa: number;
  kind: 'solid' | 'glulam';
}> = {
  'grade-1': { label: 'Хвойные 1 сорт (СП 64)', ruMPa: 14.0, rcMPa: 14.0, rskMPa: 1.5, rcm90MPa: 3.0, eMPa: 10000, kind: 'solid' },
  'grade-2': { label: 'Хвойные 2 сорт (СП 64)', ruMPa: 13.0, rcMPa: 13.0, rskMPa: 1.5, rcm90MPa: 3.0, eMPa: 10000, kind: 'solid' },
  'grade-3': { label: 'Хвойные 3 сорт (СП 64)', ruMPa: 8.5, rcMPa: 10.5, rskMPa: 1.2, rcm90MPa: 2.4, eMPa: 10000, kind: 'solid' },
  'glulam-1': { label: 'Клееный брус хвойный 1 сорт (СП 64)', ruMPa: 15.0, rcMPa: 15.0, rskMPa: 1.6, rcm90MPa: 3.0, eMPa: 12500, kind: 'glulam' },
  'glulam-2': { label: 'Клееный брус хвойный 2 сорт (СП 64)', ruMPa: 13.0, rcMPa: 13.0, rskMPa: 1.5, rcm90MPa: 3.0, eMPa: 10500, kind: 'glulam' },
};

export function checkTimberElementSp64(args: {
  grade: TimberGradeId;
  widthMm: number;
  heightMm: number;
  spanM: number;
  uniformLoadKNM: number;
  axialCompressionKN: number;
  effectiveLengthM: number;
  serviceFactorM?: number;
  /** Расстояние между раскреплениями сжатого пояса балки l_p, м (по умолчанию — пролёт). */
  lateralBracingM?: number;
  /** Длина площадки опирания (смятие поперёк волокон), мм (по умолчанию 150). */
  supportLengthMm?: number;
}) {
  pos(args.widthMm, 'Ширина бруса b');
  pos(args.heightMm, 'Высота бруса h');
  pos(args.spanM, 'Пролёт L');
  nonNeg(args.uniformLoadKNM, 'Нагрузка q');
  nonNeg(args.axialCompressionKN, 'Сжимающая сила N');
  pos(args.effectiveLengthM, 'Расчётная длина l0');
  const lateralBracingM = args.lateralBracingM ?? args.spanM;
  pos(lateralBracingM, 'Расстояние между раскреплениями l_p, м');
  const supportLengthMm = args.supportLengthMm ?? 150;
  pos(supportLengthMm, 'Длина площадки опирания, мм');

  const mat = TIMBER_GRADE_PARAMS[args.grade];
  if (!mat) throw new RangeError('Выберите сорт древесины или клееный элемент из списка.');
  const mFactor = args.serviceFactorM ?? 1.0;
  const ru = mat.ruMPa * mFactor;
  const rc = mat.rcMPa * mFactor;
  const rsk = mat.rskMPa * mFactor;
  const rcm90 = mat.rcm90MPa * mFactor;

  const wMm3 = (args.widthMm * args.heightMm ** 2) / 6;
  const iMm4 = (args.widthMm * args.heightMm ** 3) / 12;
  const mMaxKNM = (args.uniformLoadKNM * args.spanM ** 2) / 8;
  const bendingStressMPa = (mMaxKNM * 1e6) / wMm3;
  const bendingRatio = bendingStressMPa / ru;

  // Прогиб балки f = 5*q_ser*L^4 / (384*E*I)
  const qSerKNM = args.uniformLoadKNM / 1.15;
  const eKPa = mat.eMPa * 1000;
  const iM4 = iMm4 * 1e-12;
  const deflectionMm = ((5 * qSerKNM * args.spanM ** 4) / (384 * eKPa * iM4)) * 1000;
  const deflectionLimitMm = (args.spanM * 1000) / 250;

  // Устойчивость сжатой стойки (СП 64.13330 п. 7.8)
  const minSideMm = Math.min(args.widthMm, args.heightMm);
  const iminMm = 0.289 * minSideMm;
  const lambda = (args.effectiveLengthM * 1000) / iminMm;
  const phi = lambda <= 70
    ? Math.max(0.1, 1 - 0.8 * (lambda / 100) ** 2)
    : 3000 / (lambda * lambda);
  const areaMm2 = args.widthMm * args.heightMm;
  const compStressMPa = args.axialCompressionKN > 0 ? (args.axialCompressionKN * 1000) / (phi * areaMm2) : 0;
  const compRatio = compStressMPa / rc;

  // Скалывание при изгибе (СП 64.13330 п. 7.6): τ = 1,5·Q/(b·h) ≤ R_ск
  const maxShearKN = (args.uniformLoadKNM * args.spanM) / 2;
  const shearStressMPa = (1.5 * maxShearKN * 1000) / (args.widthMm * args.heightMm);
  const shearRatio = shearStressMPa / rsk;

  // Смятие поперёк волокон на опоре (СП 64.13330 п. 7.4): σ = Q/(b·l_оп) ≤ R_cm,90
  const bearingStressMPa = (maxShearKN * 1000) / (args.widthMm * supportLengthMm);
  const bearingRatio = bearingStressMPa / rcm90;

  // Устойчивость плоской формы изгиба (СП 64.13330 п. 7.9): φ_м = 140·b²/(l_p·h)·K_ф (K_ф = 1)
  const lateralPhiRaw = (140 * args.widthMm ** 2) / (lateralBracingM * 1000 * args.heightMm);
  const lateralPhi = Math.min(1, Math.max(0.05, lateralPhiRaw));
  const lateralStressMPa = bendingStressMPa / lateralPhi;
  const lateralRatio = lateralStressMPa / ru;

  const passes = bendingRatio <= 1 && deflectionMm <= deflectionLimitMm && compRatio <= 1
    && shearRatio <= 1 && bearingRatio <= 1 && lateralRatio <= 1;

  const warnings: string[] = [
    'Расчёт оценочный по СП 64.13330.2017: прочность на изгиб и скалывание, смятие поперёк волокон на опоре, устойчивость плоской формы изгиба (φ_м = 140·b²/(l_p·h)) и сжатой стойки. Условия эксплуатации, пороки древесины, клеевые швы клееных элементов и огнестойкость уточняйте по СП 64 и рабочей документации.',
  ];
  if (mat.kind === 'glulam') {
    warnings.push('Клееный элемент: приняты расчётные сопротивления и модуль упругости клееного бруса; проверьте клеевые швы на скалывание, защиту от увлажнения и соответствие СП 64 для КДК.');
  }
  if (shearRatio > 1 + 1e-9) {
    warnings.push(`Скалывание по нейтральной оси не обеспечено: τ = ${shearStressMPa.toFixed(2)} МПа > R_ск = ${rsk.toFixed(2)} МПа — увеличьте сечение или уменьшите нагрузку.`);
  }
  if (bearingRatio > 1 + 1e-9) {
    warnings.push(`Смятие поперёк волокон на опоре не обеспечено: σ = ${bearingStressMPa.toFixed(2)} МПа > R_cm,90 = ${rcm90.toFixed(2)} МПа — увеличьте площадку опирания или ширину балки.`);
  }
  if (lateralRatio > 1 + 1e-9) {
    warnings.push(`Устойчивость плоской формы изгиба не обеспечена: φ_м = ${lateralPhi.toFixed(3)} при l_p = ${lateralBracingM} м; σ = ${lateralStressMPa.toFixed(1)} МПа > Ru = ${ru.toFixed(1)} МПа — раскрепите сжатый пояс или увеличьте b/h.`);
  }
  if (mat.kind === 'solid' && lateralPhiRaw < 1) {
    warnings.push(`Сжатый пояс не раскреплён на участке l_p = ${lateralBracingM} м: коэффициент φ_м = ${lateralPhi.toFixed(3)} снижает несущую способность по изгибу.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Изгиб и прогиб деревянной балки',
      formula: 'σ = M / W ≤ Ru;  f = 5·q_n·L⁴ / (384·E·I)',
      substitution: `σ = ${bendingStressMPa.toFixed(1)}/${ru.toFixed(1)} МПа; f = ${deflectionMm.toFixed(1)}/${deflectionLimitMm.toFixed(1)} мм`,
      result: `σ=${bendingStressMPa.toFixed(1)}/${ru.toFixed(1)} МПа, f=${deflectionMm.toFixed(1)}/${deflectionLimitMm.toFixed(1)} мм`,
      clauseRef: 'СП 64.13330 п. 7.1, 7.11',
    },
    {
      stepTitle: 'Скалывание при изгибе по нейтральной оси',
      formula: 'Q = q·L/2;  τ = 1,5·Q/(b·h) ≤ R_ск',
      substitution: `Q = ${maxShearKN.toFixed(2)} кН; τ = 1,5·${(maxShearKN * 1000).toFixed(0)}/(${args.widthMm}·${args.heightMm}) = ${shearStressMPa.toFixed(3)} МПа ${shearRatio <= 1 ? '≤' : '>'} R_ск = ${rsk.toFixed(2)} МПа`,
      result: `${shearStressMPa.toFixed(3)} МПа (${(shearRatio * 100).toFixed(0)} %)`,
      clauseRef: 'СП 64.13330 п. 7.6',
    },
    {
      stepTitle: 'Смятие поперёк волокон на опоре',
      formula: 'σ_cm,90 = Q/(b·l_оп) ≤ R_cm,90',
      substitution: `σ = ${(maxShearKN * 1000).toFixed(0)}/(${args.widthMm}·${supportLengthMm}) = ${bearingStressMPa.toFixed(3)} МПа ${bearingRatio <= 1 ? '≤' : '>'} R_cm,90 = ${rcm90.toFixed(2)} МПа`,
      result: `${bearingStressMPa.toFixed(3)} МПа (${(bearingRatio * 100).toFixed(0)} %)`,
      clauseRef: 'СП 64.13330 п. 7.4',
    },
    {
      stepTitle: 'Устойчивость плоской формы изгиба',
      formula: 'φ_м = 140·b²/(l_p·h)·K_ф ≤ 1;  σ = M/(φ_м·W) ≤ Ru',
      substitution: `l_p = ${lateralBracingM} м; φ_м = 140·${args.widthMm}²/(${(lateralBracingM * 1000).toFixed(0)}·${args.heightMm}) = ${lateralPhiRaw.toFixed(3)} → φ_м = ${lateralPhi.toFixed(3)}; σ = ${lateralStressMPa.toFixed(1)} МПа ${lateralRatio <= 1 ? '≤' : '>'} ${ru.toFixed(1)} МПа`,
      result: `φ_м = ${lateralPhi.toFixed(3)} · ${(lateralRatio * 100).toFixed(0)} %`,
      clauseRef: 'СП 64.13330 п. 7.9',
    },
    {
      stepTitle: 'Устойчивость сжатой стойки (при N > 0)',
      formula: 'λ = l0 / (0.289·b);  σ_c = N / (φ·A) ≤ Rc',
      substitution: `λ = ${lambda.toFixed(1)}; φ = ${phi.toFixed(3)}; σ_c = ${compStressMPa.toFixed(1)}/${rc.toFixed(1)} МПа`,
      result: `λ=${lambda.toFixed(1)}, φ=${phi.toFixed(3)}, исп. ${(compRatio * 100).toFixed(1)}%`,
      clauseRef: 'СП 64.13330 п. 7.8',
    },
  ] satisfies CalculationStep[];

  return {
    bendingStressMPa,
    bendingRatio,
    deflectionMm,
    deflectionLimitMm,
    lambda,
    phi,
    compRatio,
    shearStressMPa,
    shearRatio,
    bearingStressMPa,
    bearingRatio,
    lateralPhi,
    lateralStressMPa,
    lateralRatio,
    materialKind: mat.kind,
    passes,
    warnings,
    steps,
  };
}

