import type { CalculationStep } from '../calculations/model';

/** Степень огнестойкости здания по СП 2.13130 (табл. 21). */
export type BuildingFireDegree = 'I' | 'II' | 'III' | 'IV' | 'V';

export type FireMemberKind = 'rc-slab' | 'rc-column' | 'steel';

export const FIRE_MEMBER_KIND_LABELS: Record<FireMemberKind, string> = {
  'rc-slab': 'ЖБ плита перекрытия',
  'rc-column': 'ЖБ колонна',
  steel: 'Стальная конструкция (балка / колонна / связь)',
};

/** Требуемые пределы огнестойкости несущих конструкций и перекрытий по степени огнестойкости здания (справочно по СП 2.13130). */
export const BUILDING_FIRE_DEGREE_REQUIREMENTS: Record<BuildingFireDegree, { label: string; requiredMemberRMin: number; requiredFloorRMin: number }> = {
  I: { label: 'I', requiredMemberRMin: 120, requiredFloorRMin: 60 },
  II: { label: 'II', requiredMemberRMin: 90, requiredFloorRMin: 45 },
  III: { label: 'III', requiredMemberRMin: 45, requiredFloorRMin: 45 },
  IV: { label: 'IV', requiredMemberRMin: 15, requiredFloorRMin: 15 },
  V: { label: 'V (без нормирования)', requiredMemberRMin: 0, requiredFloorRMin: 0 },
};

/** Стандартный ряд пределов огнестойкости, мин. */
export const STANDARD_FIRE_RATINGS_MIN: readonly number[] = [15, 30, 45, 60, 90, 120, 150, 180, 240];

/** Минимальная приведённая толщина металла для незащищённой конструкции R15, мм. */
export const STEEL_R15_REDUCED_THICKNESS_MM = 5.8;

/** Плотность сухого огнезащитного покрытия для перевода расхода (кг/м²) в толщину (мм), кг/л. */
export const FIRE_PAINT_DENSITY_KG_PER_L = 1.5;

/** Ориентировочный расход вспучивающегося огнезащитного покрытия по пределу огнестойкости, кг/м². */
export const FIRE_PAINT_RATES_KG_PER_M2: readonly { ratingMin: number; rateKgPerM2: number }[] = [
  { ratingMin: 15, rateKgPerM2: 0.75 },
  { ratingMin: 30, rateKgPerM2: 1.15 },
  { ratingMin: 45, rateKgPerM2: 1.75 },
  { ratingMin: 60, rateKgPerM2: 2.65 },
  { ratingMin: 90, rateKgPerM2: 4.1 },
  { ratingMin: 120, rateKgPerM2: 5.8 },
  { ratingMin: 150, rateKgPerM2: 6.8 },
  { ratingMin: 180, rateKgPerM2: 7.8 },
  { ratingMin: 240, rateKgPerM2: 9.6 },
];

interface RcFireTableRow {
  ratingMin: number;
  axisDistanceMm: number;
  thicknessMm: number;
}

/** Минимальные расстояние до оси арматуры и толщина/размер сечения ЖБ плиты (справочная аппроксимация EN 1992-1-2 / СП 2.13130). */
const RC_SLAB_FIRE_TABLE: readonly RcFireTableRow[] = [
  { ratingMin: 30, axisDistanceMm: 10, thicknessMm: 60 },
  { ratingMin: 60, axisDistanceMm: 15, thicknessMm: 80 },
  { ratingMin: 90, axisDistanceMm: 20, thicknessMm: 100 },
  { ratingMin: 120, axisDistanceMm: 25, thicknessMm: 120 },
  { ratingMin: 180, axisDistanceMm: 35, thicknessMm: 150 },
  { ratingMin: 240, axisDistanceMm: 45, thicknessMm: 175 },
];

/** Минимальные расстояние до оси арматуры и размер сечения ЖБ колонны (справочная аппроксимация). */
const RC_COLUMN_FIRE_TABLE: readonly RcFireTableRow[] = [
  { ratingMin: 30, axisDistanceMm: 25, thicknessMm: 200 },
  { ratingMin: 60, axisDistanceMm: 30, thicknessMm: 250 },
  { ratingMin: 90, axisDistanceMm: 35, thicknessMm: 300 },
  { ratingMin: 120, axisDistanceMm: 40, thicknessMm: 350 },
  { ratingMin: 180, axisDistanceMm: 50, thicknessMm: 400 },
  { ratingMin: 240, axisDistanceMm: 55, thicknessMm: 450 },
];

export interface FireResistanceResult {
  memberKind: FireMemberKind;
  buildingDegree: BuildingFireDegree;
  requiredRatingMin: number;
  requiredRatingLabel: string;
  actualResistanceMin: number;
  actualRatingLabel: string;
  passes: boolean;
  loadUtilization: number;
  loadAdjustmentFactor: number;
  requiredEffectiveRatingMin: number;
  // ЖБ:
  axisDistanceMm: number | null;
  requiredAxisDistanceMm: number | null;
  sectionMm: number | null;
  requiredSectionMm: number | null;
  // Сталь:
  reducedThicknessMm: number | null;
  unprotectedResistanceMin: number | null;
  protectionRequired: boolean;
  firePaintRateKgPerM2: number | null;
  firePaintThicknessMm: number | null;
  steps: CalculationStep[];
  warnings: string[];
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
}

function standardRatingLabel(minutes: number, prefix: 'R' | 'REI' = 'R'): string {
  let rating = 0;
  for (const r of STANDARD_FIRE_RATINGS_MIN) {
    if (minutes + 1e-9 >= r) rating = r;
  }
  return `${prefix}${rating}`;
}

function interpolateRatingByKey(rows: readonly RcFireTableRow[], key: 'axisDistanceMm' | 'thicknessMm', value: number): number {
  const first = rows[0];
  if (value <= 0) return 0;
  if (value < first[key]) return (first.ratingMin * value) / first[key];
  for (let i = 1; i < rows.length; i += 1) {
    const low = rows[i - 1];
    const high = rows[i];
    if (value <= high[key] + 1e-9) {
      const ratio = (value - low[key]) / (high[key] - low[key]);
      return low.ratingMin + (high.ratingMin - low.ratingMin) * ratio;
    }
  }
  return rows[rows.length - 1].ratingMin;
}

function requiredValueForRating(rows: readonly RcFireTableRow[], key: 'axisDistanceMm' | 'thicknessMm', ratingMin: number): number {
  const first = rows[0];
  if (ratingMin <= 0) return 0;
  if (ratingMin <= first.ratingMin) return (first[key] * ratingMin) / first.ratingMin;
  for (let i = 1; i < rows.length; i += 1) {
    const low = rows[i - 1];
    const high = rows[i];
    if (ratingMin <= high.ratingMin + 1e-9) {
      const ratio = (ratingMin - low.ratingMin) / (high.ratingMin - low.ratingMin);
      return low[key] + (high[key] - low[key]) * ratio;
    }
  }
  const last = rows[rows.length - 1];
  return last[key] * (ratingMin / last.ratingMin);
}

function firePaintRateForRating(ratingMin: number): number {
  const table = FIRE_PAINT_RATES_KG_PER_M2;
  const first = table[0];
  if (ratingMin <= first.ratingMin) return first.rateKgPerM2;
  for (let i = 1; i < table.length; i += 1) {
    const low = table[i - 1];
    const high = table[i];
    if (ratingMin <= high.ratingMin + 1e-9) {
      const ratio = (ratingMin - low.ratingMin) / (high.ratingMin - low.ratingMin);
      return low.rateKgPerM2 + (high.rateKgPerM2 - low.rateKgPerM2) * ratio;
    }
  }
  return table[table.length - 1].rateKgPerM2;
}

/**
 * Огнестойкость конструкции по СП 2.13130: требуемый предел по степени огнестойкости здания,
 * предел ЖБ плиты/колонны по защитному слою, сечению и нагрузке, предел стали по приведённой
 * толщине металла t_пр = 10·A/P_обогр и подбор толщины огнезащитного покрытия.
 */
export function checkFireResistance(args: {
  memberKind: FireMemberKind;
  buildingDegree: BuildingFireDegree;
  /** Уровень нагрузки при пожаре η_fi (0…1,2, табличный — 0,7). */
  loadUtilization: number;
  /** Толщина плиты / размер сечения колонны, мм (для ЖБ). */
  thicknessMm?: number;
  /** Расстояние от обогреваемой грани до оси арматуры a, мм (для ЖБ). */
  axisDistanceMm?: number;
  /** Площадь сечения металла A, см² (для стали). */
  areaCm2?: number;
  /** Периметр обогрева сечения P_обогр, см (для стали). */
  heatedPerimeterCm?: number;
}): FireResistanceResult {
  const requirement = BUILDING_FIRE_DEGREE_REQUIREMENTS[args.buildingDegree];
  if (!requirement) throw new RangeError('Выберите степень огнестойкости здания (I…V).');
  const memberLabel = FIRE_MEMBER_KIND_LABELS[args.memberKind];
  if (!memberLabel) throw new RangeError('Выберите вид конструкции.');
  if (!Number.isFinite(args.loadUtilization) || args.loadUtilization <= 0 || args.loadUtilization > 1.2) {
    throw new RangeError('Уровень нагрузки при пожаре η_fi должен быть в пределах 0…1,2.');
  }

  const eta = args.loadUtilization;
  const loadAdjustmentFactor = eta > 0.7 ? Math.pow(0.7 / eta, 1.25) : 1;
  const isSlab = args.memberKind === 'rc-slab';
  const isRc = isSlab || args.memberKind === 'rc-column';
  const requiredRatingMin = isSlab ? requirement.requiredFloorRMin : requirement.requiredMemberRMin;
  const prefix = isSlab ? 'REI' : 'R';
  const requiredRatingLabel = `${prefix}${requiredRatingMin}`;
  const requiredEffectiveRatingMin = loadAdjustmentFactor > 0 ? requiredRatingMin / loadAdjustmentFactor : requiredRatingMin;

  const warnings: string[] = [
    'Расчёт оценочный: требуемые пределы приняты по степени огнестойкости здания (СП 2.13130, табл. 21); минимальные размеры ЖБ сечения и расстояние до оси арматуры — по табличным требованиям СП 468.1325800.2019 (стандартный температурный режим, приведённые значения при η_fi = 0,7); незащищённая сталь — по приведённой толщине металла t_пр (СП 2.13130), подбор огнезащитного покрытия — ориентировочно по СП 433.1325800.2016 и сертификату ССПБ. Уточните по проектной документации и сертификату состава.',
  ];
  if (eta > 0.7) {
    warnings.push(`Нагрузка при пожаре η_fi = ${eta.toFixed(2)} выше табличной 0,7 — предел снижен коэффициентом k_н = ${loadAdjustmentFactor.toFixed(3)}; уточните расчёт при фактической нагрузке.`);
  }

  const rcNormRef = 'СП 2.13130; СП 468.1325800.2019';
  const steelNormRef = 'СП 2.13130; СП 433.1325800.2016';
  const memberNormRef = args.memberKind === 'steel' ? steelNormRef : rcNormRef;
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Требуемый предел огнестойкости по степени здания',
      formula: `${prefix}_тр = f(степень огнестойкости здания, вид конструкции)`,
      substitution: `Здание степени ${requirement.label}: ${memberLabel} → ${prefix}_тр = ${requiredRatingMin} мин`,
      result: `${prefix}${requiredRatingMin}`,
      clauseRef: 'СП 2.13130',
    },
  ];

  let axisDistanceMm: number | null = null;
  let requiredAxisDistanceMm: number | null = null;
  let sectionMm: number | null = null;
  let requiredSectionMm: number | null = null;
  let reducedThicknessMm: number | null = null;
  let unprotectedResistanceMin: number | null = null;
  let protectionRequired = false;
  let firePaintRateKgPerM2: number | null = null;
  let firePaintThicknessMm: number | null = null;
  let actualResistanceMin: number;
  let sectionLetter = 'h';

  if (isRc) {
    positive(args.thicknessMm ?? NaN, isSlab ? 'Толщина плиты h, мм' : 'Размер сечения колонны b, мм');
    positive(args.axisDistanceMm ?? NaN, 'Расстояние до оси арматуры a, мм');
    const h = args.thicknessMm as number;
    const a = args.axisDistanceMm as number;
    if (a * 2 >= h) {
      throw new RangeError('Расстояние до оси арматуры a должно быть меньше половины толщины (размера) сечения.');
    }
    const table = isSlab ? RC_SLAB_FIRE_TABLE : RC_COLUMN_FIRE_TABLE;
    const ratingByAxis = interpolateRatingByKey(table, 'axisDistanceMm', a);
    const ratingBySection = interpolateRatingByKey(table, 'thicknessMm', h);
    const tableRatingMin = Math.min(ratingByAxis, ratingBySection);
    actualResistanceMin = tableRatingMin * loadAdjustmentFactor;
    axisDistanceMm = a;
    sectionMm = h;
    sectionLetter = isSlab ? 'h' : 'b';
    requiredAxisDistanceMm = requiredValueForRating(table, 'axisDistanceMm', requiredEffectiveRatingMin);
    requiredSectionMm = requiredValueForRating(table, 'thicknessMm', requiredEffectiveRatingMin);

    steps.push(
      {
        stepTitle: 'Предел по защитному слою, сечению и нагрузке',
        formula: 'R_табл = min(R(a); R(h));  R_факт = R_табл · k_н(η_fi)',
        substitution: `a = ${a.toFixed(0)} мм → R(a) = ${ratingByAxis.toFixed(1)} мин; ${sectionLetter} = ${h.toFixed(0)} мм → R(${sectionLetter}) = ${ratingBySection.toFixed(1)} мин; R_табл = ${tableRatingMin.toFixed(1)} мин; k_н = ${loadAdjustmentFactor.toFixed(3)} → R_факт = ${actualResistanceMin.toFixed(1)} мин`,
        result: `${actualResistanceMin.toFixed(1)} мин`,
        clauseRef: rcNormRef,
      },
      {
        stepTitle: `Проверка ${isSlab ? 'плиты' : 'колонны'} по требуемому пределу`,
        formula: `a ≥ a_тр;  ${sectionLetter} ≥ ${sectionLetter}_тр при ${prefix}_тр^расч = ${prefix}_тр / k_н`,
        substitution: `${prefix}_тр^расч = ${requiredRatingMin} / ${loadAdjustmentFactor.toFixed(3)} = ${requiredEffectiveRatingMin.toFixed(1)} мин → a_тр = ${requiredAxisDistanceMm.toFixed(1)} мм; ${sectionLetter}_тр = ${requiredSectionMm.toFixed(1)} мм; факт a = ${a.toFixed(0)} мм, ${sectionLetter} = ${h.toFixed(0)} мм (запас по a ${(a - requiredAxisDistanceMm).toFixed(1)} мм)`,
        result: actualResistanceMin >= requiredRatingMin - 1e-9 && a >= requiredAxisDistanceMm - 1e-9 && h >= requiredSectionMm - 1e-9 ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ',
        clauseRef: rcNormRef,
      },
    );
  } else {
    positive(args.areaCm2 ?? NaN, 'Площадь сечения металла A, см²');
    positive(args.heatedPerimeterCm ?? NaN, 'Периметр обогрева P_обогр, см');
    const areaCm2 = args.areaCm2 as number;
    const perimeterCm = args.heatedPerimeterCm as number;
    const tPr = (10 * areaCm2) / perimeterCm;
    reducedThicknessMm = tPr;
    const baseUnprotectedMin = 15 * Math.pow(tPr / STEEL_R15_REDUCED_THICKNESS_MM, 1.2);
    unprotectedResistanceMin = baseUnprotectedMin * loadAdjustmentFactor;
    sectionLetter = 't_пр';
    protectionRequired = requiredRatingMin > unprotectedResistanceMin + 1e-9;

    steps.push({
      stepTitle: 'Приведённая толщина металла и предел незащищённой конструкции',
      formula: 't_пр = 10·A/P_обогр;  R_нез = 15·(t_пр/5,8)^1,2 · k_н(η_fi)',
      substitution: `t_пр = 10·${areaCm2.toFixed(1)}/${perimeterCm.toFixed(1)} = ${tPr.toFixed(2)} мм; R_нез = 15·(${tPr.toFixed(2)}/5,8)^1,2 · ${loadAdjustmentFactor.toFixed(3)} = ${(unprotectedResistanceMin).toFixed(1)} мин (${standardRatingLabel(unprotectedResistanceMin)})`,
      result: `${(unprotectedResistanceMin).toFixed(1)} мин`,
      clauseRef: steelNormRef,
    });

    if (protectionRequired) {
      const ptmFactor = tPr < 3.4 ? 1.45 : tPr < 5.0 ? 1.12 : tPr < 8.0 ? 0.9 : 0.72;
      const baseRate = firePaintRateForRating(requiredRatingMin);
      firePaintRateKgPerM2 = baseRate * ptmFactor;
      firePaintThicknessMm = firePaintRateKgPerM2 / FIRE_PAINT_DENSITY_KG_PER_L;
      actualResistanceMin = Math.max(unprotectedResistanceMin, requiredRatingMin);
      steps.push({
        stepTitle: 'Подбор огнезащитного покрытия',
        formula: 'q_огн = q_табл(R_тр)·k_ПТМ;  δ_покр = q_огн/ρ_покр',
        substitution: `R_тр = ${prefix}${requiredRatingMin}: q_табл = ${baseRate.toFixed(2)} кг/м²; k_ПТМ(t_пр = ${tPr.toFixed(2)} мм) = ${ptmFactor.toFixed(2)} → q_огн = ${firePaintRateKgPerM2.toFixed(2)} кг/м²; δ_покр = ${firePaintRateKgPerM2.toFixed(2)}/${FIRE_PAINT_DENSITY_KG_PER_L.toFixed(1)} = ${firePaintThicknessMm.toFixed(2)} мм`,
        result: `δ = ${firePaintThicknessMm.toFixed(2)} мм (${firePaintRateKgPerM2.toFixed(2)} кг/м²)`,
        clauseRef: steelNormRef,
      });
      warnings.push(`Огнезащита требуется: незащищённая конструкция даёт ${unprotectedResistanceMin.toFixed(1)} мин (${standardRatingLabel(unprotectedResistanceMin)}) при требуемом ${prefix}${requiredRatingMin} — предусмотрите покрытие толщиной ${firePaintThicknessMm.toFixed(2)} мм (расход ${firePaintRateKgPerM2.toFixed(2)} кг/м²), уточните по сертификату ССПБ для t_пр = ${tPr.toFixed(2)} мм.`);
    } else {
      actualResistanceMin = unprotectedResistanceMin;
      steps.push({
        stepTitle: 'Подбор огнезащитного покрытия',
        formula: 'q_огн = q_табл(R_тр)·k_ПТМ;  δ_покр = q_огн/ρ_покр',
        substitution: `R_нез = ${unprotectedResistanceMin.toFixed(1)} мин ≥ ${prefix}${requiredRatingMin} → огнезащитное покрытие не требуется`,
        result: 'Огнезащита не требуется',
        clauseRef: steelNormRef,
      });
    }
    if (tPr < 3.4) {
      warnings.push(`Приведённая толщина металла t_пр = ${tPr.toFixed(2)} мм < 3,4 мм — многие тонкослойные вспучивающиеся составы не сертифицированы для ${prefix}${requiredRatingMin}; рассмотрите конструктивную огнезащиту по СП 2.13130.`);
    }
  }

  const passes = actualResistanceMin >= requiredRatingMin - 1e-9;
  const actualRatingLabel = standardRatingLabel(actualResistanceMin, prefix);

  steps.push({
    stepTitle: 'Сравнение с требуемым пределом огнестойкости',
    formula: 'R_факт ≥ R_тр',
    substitution: `R_факт = ${actualResistanceMin.toFixed(1)} мин (${actualRatingLabel}) ${passes ? '≥' : '<'} ${requiredRatingLabel} = ${requiredRatingMin} мин`,
    result: passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ',
    clauseRef: memberNormRef,
  });

  if (!passes) {
    warnings.push(isRc
      ? `НЕ ПРОХОДИТ: R_факт = ${actualResistanceMin.toFixed(1)} мин (${actualRatingLabel}) меньше требуемого ${requiredRatingLabel} (${requiredRatingMin} мин) — увеличьте защитный слой до a ≥ ${(requiredAxisDistanceMm ?? 0).toFixed(0)} мм и ${sectionLetter} ≥ ${(requiredSectionMm ?? 0).toFixed(0)} мм либо примените огнезащиту.`
      : `НЕ ПРОХОДИТ: R_факт = ${actualResistanceMin.toFixed(1)} мин (${actualRatingLabel}) меньше требуемого ${requiredRatingLabel} (${requiredRatingMin} мин) — увеличьте сечение металла (t_пр ≥ ${(STEEL_R15_REDUCED_THICKNESS_MM * Math.pow(requiredEffectiveRatingMin / 15, 1 / 1.2)).toFixed(1)} мм) или примените огнезащитное покрытие.`);
  }

  return {
    memberKind: args.memberKind,
    buildingDegree: args.buildingDegree,
    requiredRatingMin,
    requiredRatingLabel,
    actualResistanceMin,
    actualRatingLabel,
    passes,
    loadUtilization: eta,
    loadAdjustmentFactor,
    requiredEffectiveRatingMin,
    axisDistanceMm,
    requiredAxisDistanceMm,
    sectionMm,
    requiredSectionMm,
    reducedThicknessMm,
    unprotectedResistanceMin,
    protectionRequired,
    firePaintRateKgPerM2,
    firePaintThicknessMm,
    steps,
    warnings,
  };
}
