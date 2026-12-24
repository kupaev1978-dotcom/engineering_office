import type { CalculationStep } from '../calculations/model';

/**
 * Монтажные петли ЖБ изделий и траверсы для подъёма.
 *
 * Петли: N_п = k_д·G / (n_раб·cos α), подбор диаметра арматуры по A_s,тр = N_п·γ_n / R_s
 *       (СП 63.13330, серия 1.141-1, ГОСТ 14098 — петли из стали А240/А300, анкеровка ≥ 30d и ≥ 250 мм).
 * Траверса: усилия в ветвях, горизонтальный распор H = V·tg β, изгиб M = H·h_проушины,
 *       сжатие N = H, проверка трубы σ = N/A + M/W ≤ Ry·γc, срез стенки и сварного шва проушины.
 *
 * Расчёт оценочный: коэффициенты динамичности, классы стали и запасы уточняются по СП 63.13330,
 * рабочей документации КМ/КЖ и паспорту грузозахватного приспособления.
 */

const GRAVITY = 9.80665;

/** Классы арматуры для петель: расчётное сопротивление растяжению R_s, МПа. */
export type LoopSteelGrade = 'A240' | 'A300' | 'A400';

export const LOOP_STEEL_GRADES: Record<LoopSteelGrade, { label: string; rsMPa: number; minDiameterMm: number }> = {
  A240: { label: 'А240 (А-I), гладкая', rsMPa: 215, minDiameterMm: 8 },
  A300: { label: 'А300 (А-II)', rsMPa: 270, minDiameterMm: 10 },
  A400: { label: 'А400 (А-III)', rsMPa: 355, minDiameterMm: 10 },
};

export const LOOP_DIAMETERS_MM = [8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32] as const;

/** Стандартный сортамент труб для траверс: наружный диаметр × толщина стенки, мм. */
export interface TraverseTubeSpec {
  id: string;
  outerMm: number;
  wallMm: number;
}

export const TRAVERSE_TUBES: readonly TraverseTubeSpec[] = [
  { id: '57x3.5', outerMm: 57, wallMm: 3.5 },
  { id: '76x4', outerMm: 76, wallMm: 4 },
  { id: '89x4', outerMm: 89, wallMm: 4 },
  { id: '89x5', outerMm: 89, wallMm: 5 },
  { id: '108x5', outerMm: 108, wallMm: 5 },
  { id: '133x6', outerMm: 133, wallMm: 6 },
  { id: '159x6', outerMm: 159, wallMm: 6 },
  { id: '219x8', outerMm: 219, wallMm: 8 },
];

export function traverseTubeProperties(spec: TraverseTubeSpec): { areaMm2: number; inertiaMm4: number; sectionModulusMm3: number } {
  const inner = spec.outerMm - 2 * spec.wallMm;
  const areaMm2 = (Math.PI * (spec.outerMm ** 2 - inner ** 2)) / 4;
  const inertiaMm4 = (Math.PI * (spec.outerMm ** 4 - inner ** 4)) / 64;
  const sectionModulusMm3 = inertiaMm4 / (spec.outerMm / 2);
  return { areaMm2, inertiaMm4, sectionModulusMm3 };
}

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

export interface MountingLoopArgs {
  /** Масса изделия G, т. */
  elementMassTons: number;
  /** Число петель в изделии (по проекту). */
  loopCount: number;
  /** Рабочих петель в расчёте (для 4 петель обычно 3). */
  workingLoops?: number;
  /** Угол ветви стропа от вертикали α, °. */
  slingAngleDeg?: number;
  /** Коэффициент динамичности при подъёме. */
  dynamicFactor?: number;
  steelGrade: LoopSteelGrade;
  /** Диаметр петли по проекту, мм. */
  providedDiameterMm: number;
  /** Длина анкеровки петли в бетоне по проекту, мм. */
  anchorageLengthMm: number;
}

export interface MountingLoopResult {
  loadWeightKN: number;
  effectiveLoops: number;
  /** Растяжение в одной петле с учётом динамики и угла, кН. */
  tensionPerLoopKN: number;
  /** Требуемая площадь петли, мм². */
  requiredAreaMm2: number;
  /** Требуемый диаметр петли, мм (до сортамента). */
  requiredDiameterMm: number;
  /** Принятый по сортаменту диаметр, мм. */
  selectedDiameterMm: number;
  /** Площадь принятой петли, мм². */
  providedAreaMm2: number;
  /** Минимальная длина анкеровки 30d, но не менее 250 мм. */
  minAnchorageMm: number;
  areaPasses: boolean;
  anchoragePasses: boolean;
  diameterPasses: boolean;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Подбор монтажной петли: N_п = k_д·G/(n_раб·cos α); A_s,тр = N_п / R_s;
 * проверка длины анкеровки l_an ≥ max(30d; 250 мм) и минимального диаметра по классу стали.
 */
export function checkMountingLoop(args: MountingLoopArgs): MountingLoopResult {
  positive(args.elementMassTons, 'Масса изделия G, т');
  if (!Number.isInteger(args.loopCount) || args.loopCount < 2) {
    throw new RangeError('Число монтажных петель должно быть целым и не менее 2.');
  }
  const workingLoops = args.workingLoops ?? (args.loopCount >= 4 ? 3 : args.loopCount);
  if (!Number.isInteger(workingLoops) || workingLoops < 1 || workingLoops > args.loopCount) {
    throw new RangeError('Число рабочих петель должно быть целым от 1 до общего числа петель.');
  }
  const angleDeg = args.slingAngleDeg ?? 0;
  if (!Number.isFinite(angleDeg) || angleDeg < 0 || angleDeg >= 85) {
    throw new RangeError('Угол ветви стропа от вертикали должен быть в диапазоне [0°; 85°).');
  }
  const dynamicFactor = args.dynamicFactor ?? 1.4;
  if (!Number.isFinite(dynamicFactor) || dynamicFactor < 1) {
    throw new RangeError('Коэффициент динамичности должен быть не менее 1,0.');
  }
  positive(args.providedDiameterMm, 'Диаметр петли по проекту, мм');
  positive(args.anchorageLengthMm, 'Длина анкеровки петли, мм');

  const grade = LOOP_STEEL_GRADES[args.steelGrade];
  const angleRad = (angleDeg * Math.PI) / 180;
  const loadWeightKN = args.elementMassTons * GRAVITY;
  const overloadFactor = angleDeg > 0 ? 1 / Math.cos(angleRad) : 1;
  const tensionPerLoopKN = (loadWeightKN * dynamicFactor * overloadFactor) / workingLoops;

  // A_s,тр = N / R_s  (кН·10³ / МПа = мм²)
  const requiredAreaMm2 = (tensionPerLoopKN * 1000) / grade.rsMPa;
  const requiredDiameterMm = Math.sqrt((4 * requiredAreaMm2) / Math.PI);
  const selectedDiameterMm = LOOP_DIAMETERS_MM.find(d => d >= requiredDiameterMm - 1e-9) ?? LOOP_DIAMETERS_MM[LOOP_DIAMETERS_MM.length - 1];
  const providedAreaMm2 = (Math.PI * args.providedDiameterMm ** 2) / 4;
  const minAnchorageMm = Math.max(30 * args.providedDiameterMm, 250);

  const areaPasses = providedAreaMm2 >= requiredAreaMm2 - 1e-9;
  const anchoragePasses = args.anchorageLengthMm >= minAnchorageMm - 1e-9;
  const diameterPasses = args.providedDiameterMm >= grade.minDiameterMm - 1e-9;
  const utilization = Math.max(
    requiredAreaMm2 / providedAreaMm2,
    minAnchorageMm / args.anchorageLengthMm,
  );
  const passes = areaPasses && anchoragePasses && diameterPasses;

  const warnings: string[] = [
    `Расчёт оценочный: коэффициент динамичности принят ${num(dynamicFactor, 2)}; класс стали, число рабочих петель и длина анкеровки — по рабочей документации КЖ (серия 1.141-1, ГОСТ 14098). Петли из гладкой арматуры А240 в растянутой зоне применяются только по указанию проекта.`,
  ];
  if (args.loopCount >= 4 && (args.workingLoops ?? 3) === 3) {
    warnings.push('Для 4 петель принято 3 рабочих (жесткое изделие, возможен отрыв одной ветви) — так же считают стропы общего назначения.');
  }
  if (!areaPasses) {
    warnings.push(`Сечение петли недостаточно: A_s = ${num(providedAreaMm2, 1)} мм² < ${num(requiredAreaMm2, 1)} мм². Примите Ø${selectedDiameterMm} мм или уменьшите массу изделия/угол стропа.`);
  }
  if (!anchoragePasses) {
    warnings.push(`Длина анкеровки ${num(args.anchorageLengthMm, 0)} мм меньше минимальной ${num(minAnchorageMm, 0)} мм (30d, но не менее 250 мм) — петля не заанкерена в бетоне.`);
  }
  if (!diameterPasses) {
    warnings.push(`Диаметр петли ${num(args.providedDiameterMm, 0)} мм меньше минимального ${grade.minDiameterMm} мм для стали ${grade.label}.`);
  }
  if (angleDeg > 45) {
    warnings.push('Угол ветви от вертикали более 45° (между ветвями более 90°) — стандартными стропами не допускается, примените траверсу.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Нагрузка на петлю',
      formula: 'N_п = k_д·G/(n_раб·cos α)',
      substitution: `N_п = ${num(dynamicFactor, 2)}·${num(args.elementMassTons, 2)}·9,807/(${workingLoops}·${num(Math.cos(angleRad), 3)}) = ${num(tensionPerLoopKN, 2)} кН`,
      result: `${num(tensionPerLoopKN, 2)} кН`,
      clauseRef: 'СП 63.13330 / серия 1.141-1',
    },
    {
      stepTitle: 'Требуемая площадь петли',
      formula: 'A_s,тр = N_п·10³/R_s',
      substitution: `A_s,тр = ${num(tensionPerLoopKN, 2)}·10³/${grade.rsMPa} = ${num(requiredAreaMm2, 1)} мм²`,
      result: `${num(requiredAreaMm2, 1)} мм²`,
      clauseRef: 'СП 63.13330',
    },
    {
      stepTitle: 'Требуемый и принятый диаметр',
      formula: 'd = √(4·A_s,тр/π) → по сортаменту',
      substitution: `d_тр = √(4·${num(requiredAreaMm2, 1)}/π) = ${num(requiredDiameterMm, 2)} мм → Ø${selectedDiameterMm} мм; по проекту Ø${num(args.providedDiameterMm, 1)} мм (A_s = ${num(providedAreaMm2, 1)} мм²)`,
      result: areaPasses ? 'сечение обеспечено' : 'сечение недостаточно',
      clauseRef: 'ГОСТ 5781 / ГОСТ 34028',
    },
    {
      stepTitle: 'Длина анкеровки петли',
      formula: 'l_an ≥ max(30d; 250 мм)',
      substitution: `l_an,мин = max(30·${num(args.providedDiameterMm, 1)}; 250) = ${num(minAnchorageMm, 0)} мм при фактической ${num(args.anchorageLengthMm, 0)} мм`,
      result: anchoragePasses ? 'анкеровка обеспечена' : 'анкеровка недостаточна',
      clauseRef: 'СП 63.13330 п. 10.3',
    },
    {
      stepTitle: 'Проверка петли',
      formula: 'A_s,факт ≥ A_s,тр; d ≥ d_мин',
      substitution: `${num(providedAreaMm2, 1)} ≥ ${num(requiredAreaMm2, 1)} мм²; Ø${num(args.providedDiameterMm, 1)} ≥ ${grade.minDiameterMm} мм; использование ${num(utilization * 100, 0)} %`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 63.13330',
    },
  ];

  return {
    loadWeightKN,
    effectiveLoops: workingLoops,
    tensionPerLoopKN,
    requiredAreaMm2,
    requiredDiameterMm,
    selectedDiameterMm,
    providedAreaMm2,
    minAnchorageMm,
    areaPasses,
    anchoragePasses,
    diameterPasses,
    utilization,
    passes,
    warnings,
    steps,
  };
}

/** Марка стали траверсы: расчётные сопротивления проката, МПа. */
export type TraverseSteel = 'C245' | 'C255' | 'C345';

export const TRAVERSE_STEELS: Record<TraverseSteel, { label: string; ryMPa: number; rsMPa: number; rwfMPa: number }> = {
  C245: { label: 'С245', ryMPa: 240, rsMPa: 139, rwfMPa: 180 },
  C255: { label: 'С255', ryMPa: 245, rsMPa: 144, rwfMPa: 180 },
  C345: { label: 'С345', ryMPa: 335, rsMPa: 195, rwfMPa: 200 },
};

export interface TraverseArgs {
  /** Масса груза G, т. */
  loadMassTons: number;
  /** Коэффициент динамичности. */
  dynamicFactor?: number;
  /** Расстояние между точками крепления ветвей (длина траверсы), м. */
  spanM: number;
  /** Угол ветви от вертикали β, °. */
  branchAngleDeg: number;
  tube: TraverseTubeSpec;
  steel: TraverseSteel;
  /** Высота проушины над осью трубы h, мм (плечо распора). */
  eyeHeightMm: number;
  /** Катет сварного шва проушины k_f, мм. */
  weldLegMm: number;
  /** Суммарная длина сварных швов проушины, мм. */
  weldLengthMm: number;
  /** Расчётное сопротивление шва по металлу границы сплавления R_wz, МПа (по умолчанию 170). */
  rwzMPa?: number;
}

export interface TraverseResult {
  loadWeightKN: number;
  /** Вертикальная нагрузка на одну ветвь, кН. */
  branchVerticalKN: number;
  /** Усилие в ветви, кН. */
  branchTensionKN: number;
  /** Горизонтальный распор в трубе, кН. */
  horizontalThrustKN: number;
  /** Изгибающий момент в трубе от распора, кН·м. */
  momentKNM: number;
  axialForceKN: number;
  areaMm2: number;
  sectionModulusMm3: number;
  bendingStressMPa: number;
  axialStressMPa: number;
  totalStressMPa: number;
  reserveRatio: number;
  shearStressMPa: number;
  weldStressMPa: number;
  weldStressZMPa: number;
  rwzMPa: number;
  strengthPasses: boolean;
  shearPasses: boolean;
  weldPassesMetal: boolean;
  weldPassesFusion: boolean;
  weldPasses: boolean;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Траверса: ветви под углом β к вертикали, вертикальная составляющая V = k_д·G/2,
 * распор H = V·tg β, момент в трубе M = H·h (проушина выше оси), сжатие N = H.
 * Проверки: σ = N/A + M/W ≤ Ry·γc; τ = 1,5·V/A_стенки ≤ Rs; шов проушины τ_w = N_шва/(0,7·k_f·l_w).
 */
export function checkLiftingTraverse(args: TraverseArgs): TraverseResult {
  positive(args.loadMassTons, 'Масса груза G, т');
  positive(args.spanM, 'Длина траверсы (расстояние между ветвями), м');
  if (!Number.isFinite(args.branchAngleDeg) || args.branchAngleDeg < 0 || args.branchAngleDeg >= 85) {
    throw new RangeError('Угол ветви от вертикали должен быть в диапазоне [0°; 85°).');
  }
  const dynamicFactor = args.dynamicFactor ?? 1.1;
  if (!Number.isFinite(dynamicFactor) || dynamicFactor < 1) {
    throw new RangeError('Коэффициент динамичности должен быть не менее 1,0.');
  }
  positive(args.eyeHeightMm, 'Высота проушины над осью трубы, мм');
  positive(args.weldLegMm, 'Катет сварного шва k_f, мм');
  positive(args.weldLengthMm, 'Суммарная длина сварных швов, мм');
  const rwzMPa = args.rwzMPa ?? 170;
  positive(rwzMPa, 'Расчётное сопротивление шва по границе сплавления R_wz, МПа');

  const props = traverseTubeProperties(args.tube);
  const steel = TRAVERSE_STEELS[args.steel];
  const betaRad = (args.branchAngleDeg * Math.PI) / 180;

  const loadWeightKN = args.loadMassTons * GRAVITY * dynamicFactor;
  const branchVerticalKN = loadWeightKN / 2;
  const branchTensionKN = branchVerticalKN / Math.cos(betaRad);
  const horizontalThrustKN = branchVerticalKN * Math.tan(betaRad);
  const momentKNM = (horizontalThrustKN * args.eyeHeightMm) / 1000;
  const axialForceKN = horizontalThrustKN;

  const bendingStressMPa = (momentKNM * 1e6) / props.sectionModulusMm3;
  const axialStressMPa = (axialForceKN * 1000) / props.areaMm2;
  const totalStressMPa = bendingStressMPa + axialStressMPa;
  const reserveRatio = (steel.ryMPa * 1) / totalStressMPa;

  // Срез: поперечная сила в трубе ≈ V/2 на каждую ветвь, стенка — 2·t·D
  const wallAreaMm2 = 2 * args.tube.wallMm * args.tube.outerMm * 0.5;
  const shearStressMPa = (branchVerticalKN * 1000) / Math.max(1e-6, wallAreaMm2);
  // Сварной шов проушины: N_шва = полная нагрузка, τ = N/(0.7·k_f·l_w) по металлу шва; τ_z = N/(1.0·k_f·l_w) по границе сплавления
  const weldStressMPa = (loadWeightKN * 1000) / (0.7 * args.weldLegMm * args.weldLengthMm);
  const weldStressZMPa = (loadWeightKN * 1000) / (1.0 * args.weldLegMm * args.weldLengthMm);

  const strengthPasses = totalStressMPa <= steel.ryMPa + 1e-9;
  const shearPasses = shearStressMPa <= steel.rsMPa + 1e-9;
  const weldPassesMetal = weldStressMPa <= steel.rwfMPa + 1e-9;
  const weldPassesFusion = weldStressZMPa <= rwzMPa + 1e-9;
  const weldPasses = weldPassesMetal && weldPassesFusion;
  const utilization = Math.max(
    totalStressMPa / steel.ryMPa,
    shearStressMPa / steel.rsMPa,
    weldStressMPa / steel.rwfMPa,
    weldStressZMPa / rwzMPa,
  );
  const passes = strengthPasses && shearPasses && weldPasses;

  const warnings: string[] = [
    `Расчёт оценочный: траверса принята из трубы ${args.tube.outerMm}×${args.tube.wallMm} мм, сталь ${steel.label}. Проушины, шарниры и местная устойчивость трубы уточняются по СП 16.13330 и рабочей документации КМ; общая устойчивость траверсы вне расчёта (короткая балка).`,
  ];
  if (!strengthPasses) {
    warnings.push(`Прочность траверсы не обеспечена: σ = ${num(totalStressMPa, 1)} МПа > Ry = ${steel.ryMPa} МПа — увеличьте трубу или уменьшите угол ветвей (меньше распор) и высоту проушины.`);
  }
  if (!shearPasses) {
    warnings.push(`Срез стенки трубы: τ = ${num(shearStressMPa, 1)} МПа > Rs = ${steel.rsMPa} МПа.`);
  }
  if (!weldPasses) {
    warnings.push(`Сварной шов проушины: τ_w = ${num(weldStressMPa, 1)} МПа (Rwf = ${steel.rwfMPa} МПа) или τ_w,z = ${num(weldStressZMPa, 1)} МПа (Rwz = ${rwzMPa} МПа) — увеличьте катет или длину шва.`);
  }
  if (args.branchAngleDeg > 60) {
    warnings.push('Угол ветви более 60° даёт большой распор в траверсе — проверьте, что проушины и шарниры рассчитаны на горизонтальную силу.');
  }
  if (branchTensionKN > 0) {
    warnings.push(`Усилие в ветви ${num(branchTensionKN, 1)} кН — строп или канат подбирается на ${num(branchTensionKN / GRAVITY, 2)} тс на ветвь.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Вертикальная нагрузка на ветвь',
      formula: 'V = k_д·G/2',
      substitution: `V = ${num(dynamicFactor, 2)}·${num(args.loadMassTons, 2)}·9,807/2 = ${num(branchVerticalKN, 2)} кН`,
      result: `${num(branchVerticalKN, 2)} кН`,
      clauseRef: 'СП 63.13330',
    },
    {
      stepTitle: 'Усилие в ветви и распор',
      formula: 'N_в = V/cos β; H = V·tg β',
      substitution: `N_в = ${num(branchVerticalKN, 2)}/cos ${num(args.branchAngleDeg, 1)}° = ${num(branchTensionKN, 2)} кН; `
        + `H = ${num(branchVerticalKN, 2)}·tg ${num(args.branchAngleDeg, 1)}° = ${num(horizontalThrustKN, 2)} кН`,
      result: `N_в = ${num(branchTensionKN, 2)} кН; H = ${num(horizontalThrustKN, 2)} кН`,
      clauseRef: 'СП 16.13330',
    },
    {
      stepTitle: 'Момент и сжатие в траверсе',
      formula: 'M = H·h; N = H',
      substitution: `M = ${num(horizontalThrustKN, 2)}·${num(args.eyeHeightMm, 0)}/1000 = ${num(momentKNM, 3)} кН·м; N = ${num(axialForceKN, 2)} кН`,
      result: `M = ${num(momentKNM, 3)} кН·м; N = ${num(axialForceKN, 2)} кН`,
      clauseRef: 'СП 16.13330',
    },
    {
      stepTitle: 'Характеристики трубы',
      formula: 'A = π(D²−d²)/4; W = π(D⁴−d⁴)/(32D)',
      substitution: `A = ${num(props.areaMm2, 0)} мм²; W = ${num(props.sectionModulusMm3 / 1000, 2)} см³`,
      result: `A = ${num(props.areaMm2, 0)} мм²; W = ${num(props.sectionModulusMm3 / 1000, 2)} см³`,
      clauseRef: 'СП 16.13330',
    },
    {
      stepTitle: 'Напряжение в траверсе',
      formula: 'σ = N/A + M/W ≤ Ry·γc',
      substitution: `σ = ${num(axialForceKN, 2)}·10³/${num(props.areaMm2, 0)} + ${num(momentKNM, 3)}·10⁶/${num(props.sectionModulusMm3, 0)} = `
        + `${num(axialStressMPa, 1)} + ${num(bendingStressMPa, 1)} = ${num(totalStressMPa, 1)} МПа ≤ ${steel.ryMPa} МПа (запас ${num(reserveRatio, 2)})`,
      result: strengthPasses ? 'прочность обеспечена' : 'прочность не обеспечена',
      clauseRef: 'СП 16.13330 п. 8.1',
    },
    {
      stepTitle: 'Срез стенки трубы',
      formula: 'τ = V/(2·t·D/2) ≤ Rs',
      substitution: `τ = ${num(branchVerticalKN, 2)}·10³/${num(wallAreaMm2, 0)} = ${num(shearStressMPa, 1)} МПа ≤ ${steel.rsMPa} МПа`,
      result: shearPasses ? 'срез обеспечен' : 'срез не обеспечен',
      clauseRef: 'СП 16.13330',
    },
    {
      stepTitle: 'Сварной шов крепления проушины: по металлу шва и границе сплавления',
      formula: 'τ_w = N/(0,7·k_f·l_w) ≤ Rwf;  τ_w,z = N/(1,0·k_f·l_w) ≤ Rwz',
      substitution: `τ_w = ${num(loadWeightKN, 1)}·10³/(0,7·${num(args.weldLegMm, 1)}·${num(args.weldLengthMm, 0)}) = ${num(weldStressMPa, 1)} МПа ≤ ${steel.rwfMPa} МПа; `
        + `τ_w,z = ${num(loadWeightKN, 1)}·10³/(1,0·${num(args.weldLegMm, 1)}·${num(args.weldLengthMm, 0)}) = ${num(weldStressZMPa, 1)} МПа ≤ ${rwzMPa} МПа`,
      result: weldPasses ? 'шов проходит' : 'шов не проходит',
      clauseRef: 'СП 16.13330 п. 14.1.16, формулы (176), (177)',
    },
  ];

  return {
    loadWeightKN,
    branchVerticalKN,
    branchTensionKN,
    horizontalThrustKN,
    momentKNM,
    axialForceKN,
    areaMm2: props.areaMm2,
    sectionModulusMm3: props.sectionModulusMm3,
    bendingStressMPa,
    axialStressMPa,
    totalStressMPa,
    reserveRatio,
    shearStressMPa,
    weldStressMPa,
    weldStressZMPa,
    rwzMPa,
    strengthPasses,
    shearPasses,
    weldPassesMetal,
    weldPassesFusion,
    weldPasses,
    utilization,
    passes,
    warnings,
    steps,
  };
}
