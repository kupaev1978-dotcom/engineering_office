import type { CalculationStep } from '../calculations/model';
import { solveLinearSystem } from './linearSystem';

/** Число участков разбиения ленты при расчёте на упругом основании (модель Винклера). */
const STRIP_SEGMENTS = 60;
const EDGE_PRESSURE_FACTOR = 1.2;
const DEFAULT_ALLOWABLE_SETTLEMENT_MM = 100;
const DEFAULT_ALLOWABLE_TILT = 0.004;

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение должно быть конечным и неотрицательным.`);
}

function finite(value: number, label: string) {
  if (!Number.isFinite(value)) throw new RangeError(`${label}: значение должно быть конечным.`);
}

// ---------------------------------------------------------------- лента на упругом основании

export interface StripStationSample {
  xM: number;
  settlementMm: number;
  reactionKNPerM: number;
  pressureKPa: number;
  momentKNM: number;
  shearKN: number;
}

export interface StripOnElasticFoundationResult {
  check: 'strip';
  lengthM: number;
  widthM: number;
  thicknessM: number;
  elasticModulusMPa: number;
  subgradeModulusKNM3: number;
  flexuralRigidityKNM2: number;
  bedStiffnessKNPerM2: number;
  characteristicLengthM: number;
  flexuralLengthRatio: number;
  uniformLoadKNPerM: number;
  pointLoadKN: number;
  pointLoadPositionM: number;
  averagePressureKPa: number;
  maxPressureKPa: number;
  minPressureKPa: number;
  maxReactionKNPerM: number;
  maxSettlementMm: number;
  minSettlementMm: number;
  maxMomentKNM: number;
  maxShearKN: number;
  maxBendingStressMPa: number;
  totalReactionKN: number;
  totalLoadKN: number;
  equilibriumErrorPct: number;
  edgeLimitKPa: number;
  allowableSettlementMm: number;
  passesAveragePressure: boolean;
  passesEdgePressure: boolean;
  passesSettlement: boolean;
  passes: boolean;
  stations: StripStationSample[];
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Лента (балка) на упругом основании Винклера: МКР-решение EI·w'''' + k·b·w = q + P·δ(x − a)
 * с эпюрами отпора грунта, изгибающего момента и осадки по длине (оценочно, СП 22.13330).
 */
export function analyzeStripOnElasticFoundation(args: {
  lengthM: number;
  widthM: number;
  thicknessM: number;
  elasticModulusMPa: number;
  subgradeModulusKNM3: number;
  uniformLoadKNPerM: number;
  pointLoadKN?: number;
  pointLoadPositionM?: number;
  soilResistanceKPa: number;
  allowableSettlementMm?: number;
}): StripOnElasticFoundationResult {
  positive(args.lengthM, 'Длина ленты L, м');
  positive(args.widthM, 'Ширина ленты b, м');
  positive(args.thicknessM, 'Толщина ленты h, м');
  positive(args.elasticModulusMPa, 'Модуль упругости бетона E, МПа');
  positive(args.subgradeModulusKNM3, 'Коэффициент постели k, кН/м³');
  nonNeg(args.uniformLoadKNPerM, 'Равномерная нагрузка на 1 м длины ленты q, кН/м');
  const pointLoadKN = args.pointLoadKN ?? 0;
  nonNeg(pointLoadKN, 'Сосредоточенная сила P, кН');
  if (args.uniformLoadKNPerM <= 0 && pointLoadKN <= 0) {
    throw new RangeError('Задайте равномерную нагрузку q или сосредоточенную силу P (хотя бы одну больше нуля).');
  }
  positive(args.soilResistanceKPa, 'Расчётное сопротивление грунта R, кПа');
  const allowableSettlementMm = args.allowableSettlementMm ?? DEFAULT_ALLOWABLE_SETTLEMENT_MM;
  positive(allowableSettlementMm, 'Предельная осадка s_u, мм');
  const rawPositionM = args.pointLoadPositionM ?? args.lengthM / 2;
  if (pointLoadKN > 0 && (!Number.isFinite(rawPositionM) || rawPositionM < 0 || rawPositionM > args.lengthM)) {
    throw new RangeError('Точка приложения сосредоточенной силы должна лежать в пределах длины ленты.');
  }
  const pointLoadPositionM = pointLoadKN > 0 ? rawPositionM : args.lengthM / 2;

  const lengthM = args.lengthM;
  const widthM = args.widthM;
  const thicknessM = args.thicknessM;
  const subgradeModulusKNM3 = args.subgradeModulusKNM3;
  const uniformLoadKNPerM = args.uniformLoadKNPerM;
  const soilResistanceKPa = args.soilResistanceKPa;

  const segments = STRIP_SEGMENTS;
  const dx = lengthM / segments;
  const inertiaM4 = (widthM * thicknessM ** 3) / 12;
  const flexuralRigidityKNM2 = args.elasticModulusMPa * 1000 * inertiaM4;
  const bedStiffnessKNPerM2 = subgradeModulusKNM3 * widthM;
  const betaPerM = (bedStiffnessKNPerM2 / (4 * flexuralRigidityKNM2)) ** 0.25;
  const characteristicLengthM = 1 / betaPerM;
  const flexuralLengthRatio = lengthM / characteristicLengthM;

  const nodes = segments + 1;
  const stiffnessScale = flexuralRigidityKNM2 / dx ** 3;
  const bedScale = bedStiffnessKNPerM2 * dx;
  const matrix: number[][] = Array.from({ length: nodes }, () => Array<number>(nodes).fill(0));
  const rhs: number[] = Array<number>(nodes).fill(uniformLoadKNPerM * dx);
  if (pointLoadKN > 0) {
    const nodeFloat = pointLoadPositionM / dx;
    const j = Math.min(segments - 1, Math.floor(nodeFloat));
    const t = Math.min(1, Math.max(0, nodeFloat - j));
    rhs[j] += pointLoadKN * (1 - t);
    rhs[j + 1] += pointLoadKN * t;
  }
  for (let i = 0; i < nodes; i += 1) {
    const row = matrix[i];
    if (i === 0) {
      row[0] = 2 * stiffnessScale + bedScale;
      row[1] = -4 * stiffnessScale;
      row[2] = 2 * stiffnessScale;
    } else if (i === 1) {
      row[0] = -2 * stiffnessScale;
      row[1] = 5 * stiffnessScale + bedScale;
      row[2] = -4 * stiffnessScale;
      row[3] = stiffnessScale;
    } else if (i === segments - 1) {
      row[segments - 3] = stiffnessScale;
      row[segments - 2] = -4 * stiffnessScale;
      row[segments - 1] = 5 * stiffnessScale + bedScale;
      row[segments] = -2 * stiffnessScale;
    } else if (i === segments) {
      row[segments] = 2 * stiffnessScale + bedScale;
      row[segments - 1] = -4 * stiffnessScale;
      row[segments - 2] = 2 * stiffnessScale;
    } else {
      row[i - 2] = stiffnessScale;
      row[i - 1] = -4 * stiffnessScale;
      row[i] = 6 * stiffnessScale + bedScale;
      row[i + 1] = -4 * stiffnessScale;
      row[i + 2] = stiffnessScale;
    }
  }

  const solved = solveLinearSystem(matrix, rhs);
  if (!solved.ok) {
    throw new Error(solved.errors[0] ?? 'Не удалось решить систему уравнений ленты на упругом основании.');
  }
  const w = solved.result.solution;

  const pressures = w.map(value => subgradeModulusKNM3 * value);
  const reactions = w.map(value => bedStiffnessKNPerM2 * value);
  const moments = w.map((value, i) => (
    i === 0 || i === segments ? 0 : -(flexuralRigidityKNM2 * (w[i - 1] - 2 * value + w[i + 1])) / dx ** 2
  ));
  const shears = moments.map((_, i) => (
    i === 0 || i === segments ? 0 : (moments[Math.min(segments, i + 1)] - moments[Math.max(0, i - 1)]) / (2 * dx)
  ));
  const stations: StripStationSample[] = w.map((_, i) => ({
    xM: i * dx,
    settlementMm: w[i] * 1000,
    reactionKNPerM: reactions[i],
    pressureKPa: pressures[i],
    momentKNM: moments[i],
    shearKN: shears[i],
  }));

  let totalReactionKN = 0;
  for (let i = 0; i < nodes; i += 1) {
    const weight = i === 0 || i === segments ? 0.5 : 1;
    totalReactionKN += reactions[i] * weight * dx;
  }
  const totalLoadKN = uniformLoadKNPerM * lengthM + pointLoadKN;
  const equilibriumErrorPct = totalLoadKN > 0 ? (Math.abs(totalReactionKN - totalLoadKN) / totalLoadKN) * 100 : 0;

  const maxPressureKPa = Math.max(...pressures);
  const minPressureKPa = Math.min(...pressures);
  const maxReactionKNPerM = Math.max(...reactions);
  const maxSettlementMm = Math.max(...w) * 1000;
  const minSettlementMm = Math.min(...w) * 1000;
  const maxMomentKNM = Math.max(...moments.map(Math.abs));
  const maxShearKN = Math.max(...shears.map(Math.abs));
  const sectionModulusM3 = (widthM * thicknessM ** 2) / 6;
  const maxBendingStressMPa = maxMomentKNM / sectionModulusM3 / 1000;
  const averagePressureKPa = totalLoadKN / (widthM * lengthM);
  const edgeLimitKPa = EDGE_PRESSURE_FACTOR * soilResistanceKPa;

  const passesAveragePressure = averagePressureKPa <= soilResistanceKPa + 1e-9;
  const passesEdgePressure = maxPressureKPa <= edgeLimitKPa + 1e-9;
  const passesSettlement = maxSettlementMm <= allowableSettlementMm + 1e-9;
  const passes = passesAveragePressure && passesEdgePressure && passesSettlement;

  const warnings: string[] = [
    `Расчёт оценочный: лента на упругом основании Винклера (линейные двусторонние пружины p = k·w), разбиение на ${segments} участков (шаг ${dx.toFixed(3)} м); сосредоточенная сила распределена на соседние узлы; коэффициент постели k — по изысканиям; осадка основания — послойным суммированием по СП 22.13330 п. 5.6.31; уточните по СП 22.13330 и СП 63.13330.`,
  ];
  if (minPressureKPa < -1e-6) {
    warnings.push(`Отрицательные реакции (p_min = ${minPressureKPa.toFixed(1)} кПа, s_min = ${minSettlementMm.toFixed(2)} мм): отрыв ленты от основания — линейные пружины Винклера работают на растяжение; для учёта отрыва нужен нелинейный расчёт (односторонние пружины) или увеличьте длину/жёсткость ленты.`);
  }
  if (flexuralLengthRatio < 1.5) {
    warnings.push(`Полоса короткая (βL = ${flexuralLengthRatio.toFixed(2)} < 1,5): распределение близко к жёсткой оценке p = N/A; если фактическая длина ленты больше — задайте её.`);
  }
  if (!passesAveragePressure || !passesEdgePressure) {
    warnings.push(`Давление под подошвой превышает R или 1,2·R: p_ср = ${averagePressureKPa.toFixed(1)} кПа (R = ${soilResistanceKPa} кПа), p_max = ${maxPressureKPa.toFixed(1)} кПа (1,2·R = ${edgeLimitKPa.toFixed(1)} кПа) — увеличьте ширину ленты b или длину.`);
  }
  if (!passesSettlement) {
    warnings.push(`Осадка ленты s_max = ${maxSettlementMm.toFixed(1)} мм превышает предельную s_u = ${allowableSettlementMm} мм — увеличьте жёсткость/ширину ленты или уточните коэффициент постели k.`);
  }
  if (equilibriumErrorPct > 0.5) {
    warnings.push(`Невязка равновесия Σr·Δx = ${totalReactionKN.toFixed(1)} кН и q·L + P = ${totalLoadKN.toFixed(1)} кН (${equilibriumErrorPct.toFixed(2)} %) — проверьте жёсткость EI, шаг сетки и нагрузки.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Жёсткость и характеристическая длина ленты',
      formula: 'I = b·h³/12;  EI = E·I;  β = (k·b/(4·EI))^¼;  L₀ = 1/β',
      substitution: `I = ${widthM}·${thicknessM}³/12 = ${inertiaM4.toFixed(5)} м⁴; EI = ${args.elasticModulusMPa}·1000·${inertiaM4.toFixed(5)} = ${flexuralRigidityKNM2.toFixed(0)} кН·м²; β = (${subgradeModulusKNM3}·${widthM}/(4·${flexuralRigidityKNM2.toFixed(0)}))^¼ = ${betaPerM.toFixed(3)} 1/м; L₀ = ${characteristicLengthM.toFixed(2)} м; βL = ${flexuralLengthRatio.toFixed(2)}`,
      result: `EI = ${flexuralRigidityKNM2.toFixed(0)} кН·м²; βL = ${flexuralLengthRatio.toFixed(2)}; L₀ = ${characteristicLengthM.toFixed(2)} м`,
      clauseRef: 'СП 22.13330 п. 5.6.31 / модель Винклера',
    },
    {
      stepTitle: 'Отпор грунта и осадка по длине ленты',
      formula: `EI·w'''' + k·b·w = q + P·δ(x − a);  p(x) = k·w(x);  r(x) = k·b·w(x);  Σr·Δx = q·L + P`,
      substitution: `сетка ${segments} участков, шаг ${dx.toFixed(3)} м; Σr·Δx = ${totalReactionKN.toFixed(1)} кН ≈ q·L + P = ${totalLoadKN.toFixed(1)} кН (невязка ${equilibriumErrorPct.toFixed(2)} %); p_ср = ${averagePressureKPa.toFixed(1)} кПа; p_max = ${maxPressureKPa.toFixed(1)} кПа; s_max = ${maxSettlementMm.toFixed(2)} мм; s_min = ${minSettlementMm.toFixed(2)} мм`,
      result: `p_max = ${maxPressureKPa.toFixed(1)} кПа; s_max = ${maxSettlementMm.toFixed(2)} мм`,
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
    {
      stepTitle: 'Момент, поперечная сила и напряжение ленты',
      formula: `M = −EI·w'';  Q = dM/dx;  W = b·h²/6;  σ = M/W`,
      substitution: `M_max = ${maxMomentKNM.toFixed(2)} кН·м; Q_max = ${maxShearKN.toFixed(2)} кН; W = ${widthM}·${thicknessM}²/6 = ${sectionModulusM3.toFixed(4)} м³; σ = ${maxMomentKNM.toFixed(2)}/${sectionModulusM3.toFixed(4)} = ${maxBendingStressMPa.toFixed(2)} МПа`,
      result: `M_max = ${maxMomentKNM.toFixed(2)} кН·м; σ = ${maxBendingStressMPa.toFixed(2)} МПа`,
      clauseRef: 'СП 63.13330 / СП 22.13330',
    },
    {
      stepTitle: 'Проверка давления и осадки ленты',
      formula: 'p_ср = (q·L + P)/(b·L) ≤ R;  p_max ≤ 1,2·R;  s_max ≤ s_u',
      substitution: `${averagePressureKPa.toFixed(1)} ≤ ${soilResistanceKPa} кПа — ${passesAveragePressure ? 'выполняется' : 'не выполняется'}; ${maxPressureKPa.toFixed(1)} ≤ ${edgeLimitKPa.toFixed(1)} кПа — ${passesEdgePressure ? 'выполняется' : 'не выполняется'}; ${maxSettlementMm.toFixed(2)} ≤ ${allowableSettlementMm} мм — ${passesSettlement ? 'выполняется' : 'не выполняется'}`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
  ];

  return {
    check: 'strip',
    lengthM,
    widthM,
    thicknessM,
    elasticModulusMPa: args.elasticModulusMPa,
    subgradeModulusKNM3,
    flexuralRigidityKNM2,
    bedStiffnessKNPerM2,
    characteristicLengthM,
    flexuralLengthRatio,
    uniformLoadKNPerM,
    pointLoadKN,
    pointLoadPositionM,
    averagePressureKPa,
    maxPressureKPa,
    minPressureKPa,
    maxReactionKNPerM,
    maxSettlementMm,
    minSettlementMm,
    maxMomentKNM,
    maxShearKN,
    maxBendingStressMPa,
    totalReactionKN,
    totalLoadKN,
    equilibriumErrorPct,
    edgeLimitKPa,
    allowableSettlementMm,
    passesAveragePressure,
    passesEdgePressure,
    passesSettlement,
    passes,
    stations,
    warnings,
    steps,
  };
}

// ---------------------------------------------------------------- плита при внецентренной нагрузке

interface Point2 {
  x: number;
  y: number;
}

interface PolygonMoments {
  area: number;
  sx: number;
  sy: number;
  sxx: number;
  syy: number;
  sxy: number;
}

/** Площадь и начальные моменты многоугольника контакта (формулы Гаусса по вершинам). */
function polygonMoments(polygon: Point2[]): PolygonMoments {
  let area2 = 0;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    sx += (a.x + b.x) * cross;
    sy += (a.y + b.y) * cross;
    sxx += (a.x * a.x + a.x * b.x + b.x * b.x) * cross;
    syy += (a.y * a.y + a.y * b.y + b.y * b.y) * cross;
    sxy += (2 * a.x * a.y + a.x * b.y + b.x * a.y + 2 * b.x * b.y) * cross;
  }
  return { area: area2 / 2, sx: sx / 6, sy: sy / 6, sxx: sxx / 12, syy: syy / 12, sxy: sxy / 24 };
}

/** Отсечение многоугольника подошвы полуплоскостью контакта p = c₀ + c_x·x + c_y·y ≥ 0. */
function clipByContact(
  polygon: Point2[],
  intercept: number,
  gradientX: number,
  gradientY: number,
  tolerance: number,
): Point2[] {
  const result: Point2[] = [];
  const pressureAt = (point: Point2) => intercept + gradientX * point.x + gradientY * point.y;
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const pa = pressureAt(a);
    const pb = pressureAt(b);
    if (pa >= -tolerance) result.push(a);
    if ((pa > tolerance && pb < -tolerance) || (pa < -tolerance && pb > tolerance)) {
      const t = pa / (pa - pb);
      result.push({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
    }
  }
  return result;
}

export interface FoundationSlabEccentricResult {
  check: 'slab';
  widthM: number;
  lengthM: number;
  areaM2: number;
  averagePressureKPa: number;
  maxPressureKPa: number;
  minPressureKPa: number;
  edgeLimitKPa: number;
  eccentricityXM: number;
  eccentricityYM: number;
  kernXM: number;
  kernYM: number;
  withinKernX: boolean;
  withinKernY: boolean;
  contactFraction: number;
  upliftDetected: boolean;
  /** Краевые давления в углах [−x−y; +x−y; +x+y; −x+y], кПа (отрицательные — условный отрыв). */
  cornerPressuresKPa: [number, number, number, number];
  maxSettlementMm: number;
  minSettlementMm: number;
  tiltAlongX: number;
  tiltAlongY: number;
  maxTilt: number;
  tiltLimit: number;
  settlementLimitMm: number;
  passesAveragePressure: boolean;
  passesEdgePressure: boolean;
  passesTilt: boolean;
  passesSettlement: boolean;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Жёсткая фундаментная плита на упругом основании Винклера при внецентренной нагрузке:
 * краевые давления, контакт подошвы (с выключением растянутой зоны), крен и осадка (СП 22.13330).
 */
export function checkFoundationSlabEccentric(args: {
  widthBM: number;
  lengthLM: number;
  verticalLoadKN: number;
  momentXKNM: number;
  momentYKNM: number;
  subgradeModulusKNM3: number;
  soilResistanceKPa: number;
  allowableTilt?: number;
  allowableSettlementMm?: number;
}): FoundationSlabEccentricResult {
  positive(args.widthBM, 'Ширина плиты B, м');
  positive(args.lengthLM, 'Длина плиты L, м');
  positive(args.verticalLoadKN, 'Вертикальная нагрузка N, кН');
  finite(args.momentXKNM, 'Момент Mx, кН·м');
  finite(args.momentYKNM, 'Момент My, кН·м');
  positive(args.subgradeModulusKNM3, 'Коэффициент постели k, кН/м³');
  positive(args.soilResistanceKPa, 'Расчётное сопротивление грунта R, кПа');
  const tiltLimit = args.allowableTilt ?? DEFAULT_ALLOWABLE_TILT;
  positive(tiltLimit, 'Предельный крен i_u');
  const settlementLimitMm = args.allowableSettlementMm ?? DEFAULT_ALLOWABLE_SETTLEMENT_MM;
  positive(settlementLimitMm, 'Предельная осадка s_u, мм');

  const widthB = args.widthBM;
  const lengthL = args.lengthLM;
  const verticalN = args.verticalLoadKN;
  const subgradeK = args.subgradeModulusKNM3;
  const soilR = args.soilResistanceKPa;
  const momentXAbs = Math.abs(args.momentXKNM);
  const momentYAbs = Math.abs(args.momentYKNM);

  const areaM2 = widthB * lengthL;
  const wxM3 = (lengthL * widthB * widthB) / 6;
  const wyM3 = (widthB * lengthL * lengthL) / 6;
  const averagePressureKPa = verticalN / areaM2;
  const edgeLimitKPa = EDGE_PRESSURE_FACTOR * soilR;
  const linearPmax = averagePressureKPa + momentXAbs / wxM3 + momentYAbs / wyM3;
  const linearPmin = averagePressureKPa - momentXAbs / wxM3 - momentYAbs / wyM3;
  const eccentricityXM = momentXAbs / verticalN;
  const eccentricityYM = momentYAbs / verticalN;
  const kernXM = widthB / 6;
  const kernYM = lengthL / 6;
  const withinKernX = eccentricityXM <= kernXM + 1e-12;
  const withinKernY = eccentricityYM <= kernYM + 1e-12;

  const base: Point2[] = [
    { x: -widthB / 2, y: -lengthL / 2 },
    { x: widthB / 2, y: -lengthL / 2 },
    { x: widthB / 2, y: lengthL / 2 },
    { x: -widthB / 2, y: lengthL / 2 },
  ];
  let contactPolygon = base;
  let interceptKPa = averagePressureKPa;
  let gradientXKPaPerM = 0;
  let gradientYKPaPerM = 0;
  let converged = false;
  const pressureTolerance = 1e-9 * Math.max(averagePressureKPa, 1);
  for (let iteration = 0; iteration < 80; iteration += 1) {
    const moments = polygonMoments(contactPolygon);
    if (moments.area < 1e-6 * areaM2) {
      throw new RangeError('Контакт подошвы отсутствует: моменты слишком велики для заданной нагрузки и размеров плиты.');
    }
    const solved = solveLinearSystem(
      [
        [moments.area, moments.sx, moments.sy],
        [moments.sx, moments.sxx, moments.sxy],
        [moments.sy, moments.sxy, moments.syy],
      ],
      [verticalN, momentXAbs, momentYAbs],
    );
    if (!solved.ok) {
      throw new Error(solved.errors[0] ?? 'Не удалось решить систему уравнений контакта плиты.');
    }
    [interceptKPa, gradientXKPaPerM, gradientYKPaPerM] = solved.result.solution;
    const nextPolygon = clipByContact(base, interceptKPa, gradientXKPaPerM, gradientYKPaPerM, pressureTolerance);
    if (nextPolygon.length < 3) break;
    const nextMoments = polygonMoments(nextPolygon);
    const areaUnchanged = Math.abs(nextMoments.area - moments.area) <= 1e-9 * areaM2;
    contactPolygon = nextPolygon;
    if (areaUnchanged) {
      converged = true;
      break;
    }
  }

  const finalMoments = polygonMoments(contactPolygon);
  const contactFraction = Math.min(1, Math.max(0, finalMoments.area / areaM2));
  const pressureAt = (x: number, y: number) => interceptKPa + gradientXKPaPerM * x + gradientYKPaPerM * y;
  const cornerPressuresKPa: [number, number, number, number] = [
    pressureAt(-widthB / 2, -lengthL / 2),
    pressureAt(widthB / 2, -lengthL / 2),
    pressureAt(widthB / 2, lengthL / 2),
    pressureAt(-widthB / 2, lengthL / 2),
  ];
  const polygonPressures = contactPolygon.map(point => pressureAt(point.x, point.y));
  const maxPressureKPa = Math.max(0, ...polygonPressures);
  const minPressureKPa = Math.max(0, Math.min(...polygonPressures));
  const upliftDetected = contactFraction < 1 - 1e-6;
  const tiltAlongX = Math.abs(gradientXKPaPerM) / subgradeK;
  const tiltAlongY = Math.abs(gradientYKPaPerM) / subgradeK;
  const maxTilt = Math.hypot(tiltAlongX, tiltAlongY);
  const maxSettlementMm = (maxPressureKPa / subgradeK) * 1000;
  const minSettlementMm = (minPressureKPa / subgradeK) * 1000;

  const passesAveragePressure = averagePressureKPa <= soilR + 1e-9;
  const passesEdgePressure = maxPressureKPa <= edgeLimitKPa + 1e-9;
  const passesTilt = maxTilt <= tiltLimit + 1e-9;
  const passesSettlement = maxSettlementMm <= settlementLimitMm + 1e-9;
  const passes = passesAveragePressure && passesEdgePressure && passesTilt && passesSettlement;

  const warnings: string[] = [
    'Расчёт оценочный: плита принята жёсткой, основание — модель Винклера (p = k·w); коэффициент постели k и R примите по изысканиям; предельные осадку и крен — по заданию на проектирование и СП 22.13330; для гибкой плиты и полной осадки уточните расчёт МКЭ и послойным суммированием (СП 22.13330 п. 5.6.31).',
  ];
  if (upliftDetected) {
    warnings.push(`Отрыв подошвы: контакт ${(contactFraction * 100).toFixed(0)} % площади (среднее давление по контакту ${(verticalN / Math.max(finalMoments.area, 1e-9)).toFixed(1)} кПа); краевые давления и крен определены по модели Винклера с выключением растянутой зоны — уточните по СП 22.13330 / МКЭ.`);
  }
  if (!withinKernX || !withinKernY) {
    warnings.push(`Эксцентриситет вне ядра сечения: e_x = ${eccentricityXM.toFixed(2)} м (B/6 = ${kernXM.toFixed(2)} м), e_y = ${eccentricityYM.toFixed(2)} м (L/6 = ${kernYM.toFixed(2)} м) — эпюра давлений с отрывом; проверьте крен и армирование плиты.`);
  }
  if (!passesAveragePressure || !passesEdgePressure) {
    warnings.push(`Давление под подошвой превышает R или 1,2·R: p_ср = ${averagePressureKPa.toFixed(1)} кПа (R = ${soilR} кПа), p_max = ${maxPressureKPa.toFixed(1)} кПа (1,2·R = ${edgeLimitKPa.toFixed(1)} кПа) — увеличьте размеры плиты B × L.`);
  }
  if (!passesTilt) {
    warnings.push(`Крен плиты i = ${maxTilt.toFixed(4)} превышает предельный i_u = ${tiltLimit}: увеличьте размеры/жёсткость плиты или уменьшите моменты.`);
  }
  if (!passesSettlement) {
    warnings.push(`Осадка плиты s_max = ${maxSettlementMm.toFixed(1)} мм превышает предельную s_u = ${settlementLimitMm} мм — уточните коэффициент постели k и размеры плиты.`);
  }
  if (!converged) {
    warnings.push('Итерации по контактной зоне не сошлись за 80 шагов — результат приближённый, проверьте моменты и размеры плиты.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Площадь и моменты сопротивления подошвы плиты',
      formula: 'A = B·L;  W_x = L·B²/6;  W_y = B·L²/6',
      substitution: `A = ${widthB}·${lengthL} = ${areaM2.toFixed(2)} м²; W_x = ${wxM3.toFixed(2)} м³; W_y = ${wyM3.toFixed(2)} м³`,
      result: `A = ${areaM2.toFixed(2)} м²; W_x = ${wxM3.toFixed(2)} м³; W_y = ${wyM3.toFixed(2)} м³`,
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
    {
      stepTitle: 'Эксцентриситеты и ядро сечения',
      formula: 'e_x = |M_x|/N;  e_y = |M_y|/N;  ядро: B/6, L/6',
      substitution: `e_x = ${momentXAbs.toFixed(1)}/${verticalN} = ${eccentricityXM.toFixed(3)} м ≤ B/6 = ${kernXM.toFixed(3)} м — ${withinKernX ? 'в ядре' : 'вне ядра'}; e_y = ${momentYAbs.toFixed(1)}/${verticalN} = ${eccentricityYM.toFixed(3)} м ≤ L/6 = ${kernYM.toFixed(3)} м — ${withinKernY ? 'в ядре' : 'вне ядра'}`,
      result: `e_x = ${eccentricityXM.toFixed(2)} м; e_y = ${eccentricityYM.toFixed(2)} м`,
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
    {
      stepTitle: 'Краевые давления и контакт подошвы плиты',
      formula: 'p = N/A ± M_x/W_x ± M_y/W_y;  p_ср ≤ R;  p_max ≤ 1,2·R (при отрыве — модель Винклера)',
      substitution: `p_ср = ${verticalN}/${areaM2.toFixed(2)} = ${averagePressureKPa.toFixed(1)} кПа; Δp = ${momentXAbs.toFixed(1)}/${wxM3.toFixed(2)} + ${momentYAbs.toFixed(1)}/${wyM3.toFixed(2)} = ${(momentXAbs / wxM3 + momentYAbs / wyM3).toFixed(1)} кПа (линейно p_max = ${linearPmax.toFixed(1)}, p_min = ${linearPmin.toFixed(1)} кПа); контакт ${(contactFraction * 100).toFixed(0)} %; p_max = ${maxPressureKPa.toFixed(1)} ≤ ${edgeLimitKPa.toFixed(1)} кПа; p_ср = ${averagePressureKPa.toFixed(1)} ≤ ${soilR} кПа`,
      result: `p_max = ${maxPressureKPa.toFixed(1)} кПа; p_min = ${minPressureKPa.toFixed(1)} кПа; контакт ${(contactFraction * 100).toFixed(0)} %`,
      clauseRef: 'СП 22.13330 п. 5.6.26',
    },
    {
      stepTitle: 'Крен и осадка плиты по модели Винклера',
      formula: 'w = p/k;  i_x = Δp_x/(k·B);  i_y = Δp_y/(k·L);  i = √(i_x² + i_y²) ≤ i_u;  s_max ≤ s_u',
      substitution: `i_x = ${tiltAlongX.toFixed(4)}; i_y = ${tiltAlongY.toFixed(4)}; i = ${maxTilt.toFixed(4)} ${passesTilt ? '≤' : '>'} ${tiltLimit}; s_max = ${maxPressureKPa.toFixed(1)}/${subgradeK}·1000 = ${maxSettlementMm.toFixed(2)} мм ${passesSettlement ? '≤' : '>'} ${settlementLimitMm} мм; s_min = ${minSettlementMm.toFixed(2)} мм`,
      result: `i = ${maxTilt.toFixed(4)}; s_max = ${maxSettlementMm.toFixed(2)} мм`,
      clauseRef: 'СП 22.13330 п. 5.6.31',
    },
  ];

  return {
    check: 'slab',
    widthM: widthB,
    lengthM: lengthL,
    areaM2,
    averagePressureKPa,
    maxPressureKPa,
    minPressureKPa,
    edgeLimitKPa,
    eccentricityXM,
    eccentricityYM,
    kernXM,
    kernYM,
    withinKernX,
    withinKernY,
    contactFraction,
    upliftDetected,
    cornerPressuresKPa,
    maxSettlementMm,
    minSettlementMm,
    tiltAlongX,
    tiltAlongY,
    maxTilt,
    tiltLimit,
    settlementLimitMm,
    passesAveragePressure,
    passesEdgePressure,
    passesTilt,
    passesSettlement,
    passes,
    warnings,
    steps,
  };
}
