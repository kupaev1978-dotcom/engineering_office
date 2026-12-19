export const REBAR_DIAMETERS_MM = [6, 8, 10, 12, 14, 16, 18, 20, 22, 25, 28, 32, 36, 40] as const;
export type RebarDiameterMm = (typeof REBAR_DIAMETERS_MM)[number];

export type ConcreteClassId = 'B15' | 'B20' | 'B25' | 'B30' | 'B35' | 'B40';
export type RebarGradeId = 'A240' | 'A400' | 'A500C';
export type RebarSpliceCondition = 'tension-50' | 'tension-100' | 'compression';

export interface RebarSectionSpec {
  diameterMm: number;
  areaMm2: number;
  massKgPerM: number;
}

export interface RebarSpacingSubstitutionResult {
  mode: 'spacing';
  requiredAreaMm2PerM: number;
  exactSpacingMm: number;
  selectedSpacingMm: number;
  actualAreaMm2PerM: number;
  deltaPercent: number;
  originalMassKgPerM2: number;
  replacedMassKgPerM2: number;
  warnings: string[];
}

export interface RebarCountSubstitutionResult {
  mode: 'count';
  requiredAreaMm2: number;
  exactCount: number;
  selectedCount: number;
  actualAreaMm2: number;
  deltaPercent: number;
  originalMassKgPerM: number;
  replacedMassKgPerM: number;
  warnings: string[];
}

export interface RebarAnchorageLapResult {
  diameterMm: number;
  concreteClass: ConcreteClassId;
  rebarGrade: RebarGradeId;
  rsMPa: number;
  rbtMPa: number;
  eta1: number;
  eta2: number;
  rBondMPa: number;
  baseAnchorageMm: number;
  anchorageLengthMm: number;
  anchorageMinMm: number;
  anchorageRoundedMm: number;
  lapLengthMm: number;
  lapMinMm: number;
  lapRoundedMm: number;
  warnings: string[];
}

const STEEL_DENSITY_KG_M3 = 7850;

/** Расчётные значения Rbt (МПа) по СП 63.13330.2018 (табл. 6.8), справочные для оценки. */
export const CONCRETE_RBT_MPA: Record<ConcreteClassId, number> = {
  B15: 0.75,
  B20: 0.90,
  B25: 1.05,
  B30: 1.15,
  B35: 1.30,
  B40: 1.40,
};

/** Расчётные сопротивления растяжению Rs (МПа) и коэффициент поверхности η1 (СП 63.13330, разд. 6, 10.3). */
export const REBAR_GRADE_PARAMS: Record<RebarGradeId, { rsMPa: number; eta1: number; smooth: boolean; label: string }> = {
  A240: { rsMPa: 210, eta1: 1.5, smooth: true, label: 'А240 (гладкая)' },
  A400: { rsMPa: 350, eta1: 2.5, smooth: false, label: 'А400 (период.)' },
  A500C: { rsMPa: 435, eta1: 2.5, smooth: false, label: 'А500С (период.)' },
};

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
  }
}

export function getRebarSectionSpec(diameterMm: number): RebarSectionSpec {
  positive(diameterMm, 'Диаметр арматуры');
  const areaMm2 = (Math.PI * diameterMm * diameterMm) / 4;
  const massKgPerM = areaMm2 * 1e-6 * STEEL_DENSITY_KG_M3;
  return { diameterMm, areaMm2, massKgPerM };
}

/** Эквивалентный пересчёт арматурной сетки по шагу (на 1 м ширины). */
export function calculateRebarSpacingSubstitution(args: {
  fromDiameterMm: number;
  fromSpacingMm: number;
  toDiameterMm: number;
  customSpacingMm?: number | null;
}): RebarSpacingSubstitutionResult {
  positive(args.fromDiameterMm, 'Исходный диаметр');
  positive(args.fromSpacingMm, 'Исходный шаг');
  positive(args.toDiameterMm, 'Новый диаметр');
  const fromSpec = getRebarSectionSpec(args.fromDiameterMm);
  const toSpec = getRebarSectionSpec(args.toDiameterMm);
  const requiredAreaMm2PerM = (fromSpec.areaMm2 * 1000) / args.fromSpacingMm;
  const exactSpacingMm = (toSpec.areaMm2 * 1000) / requiredAreaMm2PerM;
  const selectedSpacingMm =
    args.customSpacingMm !== undefined && args.customSpacingMm !== null
      ? args.customSpacingMm
      : Math.max(50, Math.floor(exactSpacingMm / 10) * 10);
  positive(selectedSpacingMm, 'Принятый шаг');
  const actualAreaMm2PerM = (toSpec.areaMm2 * 1000) / selectedSpacingMm;
  const deltaPercent = ((actualAreaMm2PerM - requiredAreaMm2PerM) / requiredAreaMm2PerM) * 100;
  const originalMassKgPerM2 = (fromSpec.massKgPerM * 1000) / args.fromSpacingMm;
  const replacedMassKgPerM2 = (toSpec.massKgPerM * 1000) / selectedSpacingMm;

  const warnings: string[] = [];
  if (deltaPercent < -0.5) {
    warnings.push('Фактическая площадь сечения меньше требуемой. Уменьшите шаг или выберите больший диаметр.');
  }
  if (selectedSpacingMm > 200) {
    warnings.push('Шаг превышает 200 мм: проверьте конструктивные ограничения плиты/стены и ширину раскрытия трещин по СП 63.');
  }
  if (selectedSpacingMm < 70) {
    warnings.push('Шаг менее 70 мм может затруднять укладку и вибрирование бетонной смеси (крупность заполнителя).');
  }
  if (args.toDiameterMm > args.fromDiameterMm) {
    warnings.push('Увеличение диаметра при сохранении площади повышает шаг и может ухудшать трещиностойкость.');
  }

  return {
    mode: 'spacing',
    requiredAreaMm2PerM,
    exactSpacingMm,
    selectedSpacingMm,
    actualAreaMm2PerM,
    deltaPercent,
    originalMassKgPerM2,
    replacedMassKgPerM2,
    warnings,
  };
}

/** Эквивалентный пересчёт количества стержней в сечении (балка, колонна, пояс). */
export function calculateRebarCountSubstitution(args: {
  fromDiameterMm: number;
  fromCount: number;
  toDiameterMm: number;
  customCount?: number | null;
}): RebarCountSubstitutionResult {
  positive(args.fromDiameterMm, 'Исходный диаметр');
  positive(args.fromCount, 'Количество стержней');
  if (!Number.isInteger(args.fromCount)) throw new RangeError('Исходное количество стержней должно быть целым.');
  positive(args.toDiameterMm, 'Новый диаметр');

  const fromSpec = getRebarSectionSpec(args.fromDiameterMm);
  const toSpec = getRebarSectionSpec(args.toDiameterMm);
  const requiredAreaMm2 = fromSpec.areaMm2 * args.fromCount;
  const exactCount = requiredAreaMm2 / toSpec.areaMm2;
  const selectedCount =
    args.customCount !== undefined && args.customCount !== null
      ? args.customCount
      : Math.max(1, Math.ceil(exactCount - 1e-9));
  if (!Number.isInteger(selectedCount) || selectedCount < 1) {
    throw new RangeError('Принятое количество стержней должно быть целым положительным числом.');
  }
  const actualAreaMm2 = toSpec.areaMm2 * selectedCount;
  const deltaPercent = ((actualAreaMm2 - requiredAreaMm2) / requiredAreaMm2) * 100;
  const warnings: string[] = [];
  if (deltaPercent < -0.5) {
    warnings.push('Фактическая площадь меньше исходной; замена без согласования с проектировщиком не допускается.');
  }
  warnings.push('Проверьте минимальные расстояния в свету между стержнями для прохождения бетона и вибратора.');

  return {
    mode: 'count',
    requiredAreaMm2,
    exactCount,
    selectedCount,
    actualAreaMm2,
    deltaPercent,
    originalMassKgPerM: fromSpec.massKgPerM * args.fromCount,
    replacedMassKgPerM: toSpec.massKgPerM * selectedCount,
    warnings,
  };
}

/** Оценочный расчёт базовой, расчётной длины анкеровки и нахлёста по СП 63.13330 (разд. 10.3). */
export function calculateRebarAnchorageAndLap(args: {
  diameterMm: number;
  concreteClass: ConcreteClassId;
  rebarGrade: RebarGradeId;
  condition: RebarSpliceCondition;
  areaRatio?: number;
  customRsMPa?: number;
  customRbtMPa?: number;
}): RebarAnchorageLapResult {
  positive(args.diameterMm, 'Диаметр арматуры');
  const areaRatio = args.areaRatio ?? 1;
  if (!Number.isFinite(areaRatio) || areaRatio <= 0 || areaRatio > 1) {
    throw new RangeError('Отношение As,cal / As,ef должно находиться в диапазоне (0; 1].');
  }

  const grade = REBAR_GRADE_PARAMS[args.rebarGrade];
  const rsMPa = args.customRsMPa ?? grade.rsMPa;
  const rbtMPa = args.customRbtMPa ?? CONCRETE_RBT_MPA[args.concreteClass];
  positive(rsMPa, 'Rs');
  positive(rbtMPa, 'Rbt');

  const eta1 = grade.eta1;
  const eta2 = args.diameterMm > 32 ? 0.9 : 1.0;
  const rBondMPa = eta1 * eta2 * rbtMPa;

  // Базовая длина анкеровки: l0,an = (Rs * As) / (Rbond * us) = (Rs * d) / (4 * Rbond)
  const baseAnchorageMm = (rsMPa * args.diameterMm) / (4 * rBondMPa);

  const isCompression = args.condition === 'compression';
  const alphaAn = isCompression ? 0.75 : 1.0;
  const anchorageMinMm = Math.max(0.3 * baseAnchorageMm, 15 * args.diameterMm, 200);
  const anchorageLengthMm = Math.max(alphaAn * baseAnchorageMm * areaRatio, anchorageMinMm);

  const alphaLap = isCompression ? 0.9 : args.condition === 'tension-100' ? 2.0 : 1.2;
  const lapMinMm = Math.max(0.4 * alphaLap * baseAnchorageMm, 20 * args.diameterMm, 250);
  const lapLengthMm = Math.max(alphaLap * baseAnchorageMm * areaRatio, lapMinMm);

  const roundUp10 = (v: number) => Math.ceil(v / 10) * 10;
  const warnings: string[] = [
    'Значения Rs и Rbt взяты из встроенных ориентировочных таблиц СП 63.13330.2018 без подтверждения проектной марки бетона и сертификата арматуры.',
  ];
  if (grade.smooth && !isCompression) {
    warnings.push('Гладкая арматура А240 на растяжение внахлёст без крюков/лапок/петель не стыкуется (СП 63, п. 10.3.26, 10.3.30).');
  }
  if (args.condition === 'tension-100') {
    warnings.push('Стыковка 100% растянутых стержней в одном сечении требует повышенного α=2.0 и конструктивного поперечного армирования.');
  }
  if (args.diameterMm >= 32) {
    warnings.push('Для диаметров ≥32 мм уточните ограничения нахлёста по проекту КЖ (часто требуется механическая или ванная стыковка).');
  }

  return {
    diameterMm: args.diameterMm,
    concreteClass: args.concreteClass,
    rebarGrade: args.rebarGrade,
    rsMPa,
    rbtMPa,
    eta1,
    eta2,
    rBondMPa,
    baseAnchorageMm,
    anchorageLengthMm,
    anchorageMinMm,
    anchorageRoundedMm: roundUp10(anchorageLengthMm),
    lapLengthMm,
    lapMinMm,
    lapRoundedMm: roundUp10(lapLengthMm),
    warnings,
  };
}
