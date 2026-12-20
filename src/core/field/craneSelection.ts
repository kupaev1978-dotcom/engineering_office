import type { CalculationStep } from '../calculations/model';

/** Строка таблицы грузовой характеристики крана: вылет — грузоподъёмность — высота подъёма. */
export interface CraneLoadChartRow {
  /** Вылет крюка от оси вращения крана, м. */
  reachM: number;
  /** Грузоподъёмность на этом вылете, т. */
  capacityTons: number;
  /** Максимальная высота подъёма крюка на этом вылете, м. */
  hookHeightM: number;
}

export interface CraneSelectionArgs {
  /** Масса монтируемого элемента Q_эл, т. */
  elementMassTons: number;
  /** Масса стропов и захватных устройств q_строп, т. */
  riggingMassTons: number;
  /** Высота монтажного горизонта (верх элемента над уровнем стоянки крана) h_монтажа, м. */
  mountingHeightM: number;
  /** Высота строповки (от верха элемента до крюка) h_строп, м. */
  riggingHeightM: number;
  /** Запас по высоте h_зап, м (по умолчанию 0,5 м). */
  heightMarginM?: number;
  /** Расстояние от оси вращения крана до здания a, м. */
  craneToBuildingM: number;
  /** Расстояние от здания до точки строповки элемента b, м. */
  buildingToElementM: number;
  /** Радиус (задний габарит) поворотной платформы крана r_пов, м. */
  craneTailRadiusM: number;
  /** Нормируемый минимальный зазор до здания b_мин, м (по умолчанию 0,5 м). */
  minBuildingGapM?: number;
  /** Наибольший габарит монтируемого элемента l_эл, м. */
  elementSizeM: number;
  /** Таблица грузовой характеристики выбранного крана. */
  loadChart: readonly CraneLoadChartRow[];
}

export interface CraneSelectionResult {
  requiredCapacityTons: number;
  requiredHeightM: number;
  requiredReachM: number;
  heightMarginM: number;
  chartCapacityTons: number | null;
  chartHookHeightM: number | null;
  capacityUtilizationPct: number | null;
  heightUtilizationPct: number | null;
  capacityReservePct: number | null;
  capacityPasses: boolean;
  heightPasses: boolean;
  withinChart: boolean;
  cranePasses: boolean;
  buildingGapM: number;
  minBuildingGapM: number;
  buildingGapPasses: boolean;
  maxChartReachM: number;
  minChartReachM: number;
  fallOffsetM: number;
  dangerZoneRadiusM: number;
  warnings: string[];
  steps: CalculationStep[];
}

/** Минимальный запас по высоте подъёма крюка над монтируемым элементом, м. */
export const CRANE_MIN_HEIGHT_MARGIN_M = 0.5;

/** Минимальный зазор от поворотной части крана до здания, м (справочно, уточняется ППР). */
export const CRANE_MIN_BUILDING_GAP_M = 0.5;

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
  }
}

function nonNegative(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label}: значение должно быть конечным и не меньше нуля.`);
  }
}

/**
 * Расстояние отлёта груза при его падении с высоты подъёма (оценочная таблица для ППР), м:
 * до 10 м — 4 м, до 20 м — 5 м, до 40 м — 7 м, до 100 м и выше — 10 м.
 */
export function craneFallOffsetM(heightM: number): number {
  nonNegative(heightM, 'Высота подъёма крюка, м');
  if (heightM <= 10) return 4;
  if (heightM <= 20) return 5;
  if (heightM <= 40) return 7;
  return 10;
}

interface ChartSample {
  capacityTons: number;
  hookHeightM: number;
  exact: boolean;
  belowMin: boolean;
  lower: CraneLoadChartRow;
  upper: CraneLoadChartRow;
}

function normalizeChart(chart: readonly CraneLoadChartRow[]): CraneLoadChartRow[] {
  if (chart.length === 0) {
    throw new RangeError('Добавьте хотя бы одну строку таблицы грузовой характеристики крана.');
  }
  const rows = chart.map((row, index) => {
    positive(row.reachM, `Строка ${index + 1}: вылет крюка, м`);
    positive(row.capacityTons, `Строка ${index + 1}: грузоподъёмность, т`);
    nonNegative(row.hookHeightM, `Строка ${index + 1}: высота подъёма крюка, м`);
    return { reachM: row.reachM, capacityTons: row.capacityTons, hookHeightM: row.hookHeightM };
  }).sort((a, b) => a.reachM - b.reachM);
  for (let i = 1; i < rows.length; i += 1) {
    if (Math.abs(rows[i].reachM - rows[i - 1].reachM) < 1e-9) {
      throw new RangeError(`Вылет ${num(rows[i].reachM)} м повторяется в таблице грузовой характеристики — оставьте одну строку на вылет.`);
    }
  }
  return rows;
}

/** Выборка из таблицы ГХ на требуемом вылете: точная строка или линейная интерполяция между соседними строками. */
function sampleChart(rows: readonly CraneLoadChartRow[], reachM: number): ChartSample | null {
  const first = rows[0];
  const last = rows[rows.length - 1];
  if (reachM > last.reachM + 1e-9) return null;
  if (reachM <= first.reachM + 1e-9) {
    return {
      capacityTons: first.capacityTons,
      hookHeightM: first.hookHeightM,
      exact: Math.abs(reachM - first.reachM) < 1e-9,
      belowMin: reachM < first.reachM - 1e-9,
      lower: first,
      upper: first,
    };
  }
  for (let i = 1; i < rows.length; i += 1) {
    const lower = rows[i - 1];
    const upper = rows[i];
    if (reachM < upper.reachM - 1e-9) {
      const ratio = (reachM - lower.reachM) / (upper.reachM - lower.reachM);
      return {
        capacityTons: lower.capacityTons + (upper.capacityTons - lower.capacityTons) * ratio,
        hookHeightM: lower.hookHeightM + (upper.hookHeightM - lower.hookHeightM) * ratio,
        exact: false,
        belowMin: false,
        lower,
        upper,
      };
    }
    if (Math.abs(reachM - upper.reachM) <= 1e-9) {
      return {
        capacityTons: upper.capacityTons,
        hookHeightM: upper.hookHeightM,
        exact: true,
        belowMin: false,
        lower,
        upper,
      };
    }
  }
  return null;
}

/**
 * Подбор монтажного крана по грузовой характеристике:
 * Q_тр = Q_эл + q_строп; H_тр = h_монтажа + h_строп + h_зап; L_тр = a + b;
 * проверка выбранного крана по таблице «вылет — грузоподъёмность — высота»,
 * зазор от поворотной платформы до здания и граница опасной зоны.
 */
export function selectCraneByLoadChart(args: CraneSelectionArgs): CraneSelectionResult {
  positive(args.elementMassTons, 'Масса монтируемого элемента Q_эл, т');
  nonNegative(args.riggingMassTons, 'Масса стропов и захватных устройств q_строп, т');
  nonNegative(args.mountingHeightM, 'Высота монтажного горизонта h_монтажа, м');
  nonNegative(args.riggingHeightM, 'Высота строповки h_строп, м');
  const heightMarginM = args.heightMarginM ?? CRANE_MIN_HEIGHT_MARGIN_M;
  nonNegative(heightMarginM, 'Запас по высоте h_зап, м');
  positive(args.craneToBuildingM, 'Расстояние от оси крана до здания a, м');
  nonNegative(args.buildingToElementM, 'Расстояние от здания до точки строповки b, м');
  nonNegative(args.craneTailRadiusM, 'Радиус поворотной платформы крана r_пов, м');
  const minBuildingGapM = args.minBuildingGapM ?? CRANE_MIN_BUILDING_GAP_M;
  nonNegative(minBuildingGapM, 'Минимальный зазор до здания b_мин, м');
  positive(args.elementSizeM, 'Габарит монтируемого элемента l_эл, м');

  const rows = normalizeChart(args.loadChart);
  const minChartReachM = rows[0].reachM;
  const maxChartReachM = rows[rows.length - 1].reachM;

  const requiredCapacityTons = args.elementMassTons + args.riggingMassTons;
  const requiredHeightM = args.mountingHeightM + args.riggingHeightM + heightMarginM;
  const requiredReachM = args.craneToBuildingM + args.buildingToElementM;

  const sample = sampleChart(rows, requiredReachM);
  const withinChart = sample !== null;
  const chartCapacityTons = sample ? sample.capacityTons : null;
  const chartHookHeightM = sample ? sample.hookHeightM : null;
  const capacityUtilizationPct = sample ? (requiredCapacityTons / sample.capacityTons) * 100 : null;
  const heightUtilizationPct = sample && sample.hookHeightM > 0 ? (requiredHeightM / sample.hookHeightM) * 100 : null;
  const capacityReservePct = sample ? ((sample.capacityTons - requiredCapacityTons) / sample.capacityTons) * 100 : null;
  const capacityPasses = sample ? requiredCapacityTons <= sample.capacityTons + 1e-9 : false;
  const heightPasses = sample ? sample.hookHeightM > 0 && requiredHeightM <= sample.hookHeightM + 1e-9 : false;
  const cranePasses = withinChart && capacityPasses && heightPasses;

  const buildingGapM = args.craneToBuildingM - args.craneTailRadiusM;
  const buildingGapPasses = buildingGapM >= minBuildingGapM - 1e-9;
  const fallOffsetM = craneFallOffsetM(requiredHeightM);
  const dangerZoneRadiusM = maxChartReachM + 0.5 * args.elementSizeM + fallOffsetM;

  const warnings: string[] = [];
  warnings.push('Расчёт оценочный: проверка выполнена по введённой таблице грузовой характеристики; сверьте таблицу с паспортом (инструкцией) крана и ППР.');

  if (sample && sample.belowMin) {
    warnings.push(`Требуемый вылет ${num(requiredReachM)} м меньше минимального в таблице ГХ (${num(minChartReachM)} м): принята первая строка таблицы.`);
  }
  if (!withinChart) {
    warnings.push(`ВЫЛЕТ ВНЕ ТАБЛИЦЫ: требуемый вылет ${num(requiredReachM)} м больше максимального в таблице ГХ (${num(maxChartReachM)} м) — уменьшите расстояние до здания или выберите кран с большим вылетом.`);
  } else {
    if (!capacityPasses) {
      warnings.push(`НЕ ПОДНИМАЕТ: на вылете ${num(requiredReachM)} м требуется Q = ${num(requiredCapacityTons)} т, грузоподъёмность крана по таблице ${num(chartCapacityTons ?? 0)} т — уменьшите вылет или выберите кран большей грузоподъёмности.`);
    } else if (capacityReservePct !== null && capacityReservePct < 10) {
      warnings.push(`Запас по грузоподъёмности ${num(capacityReservePct, 1)} % (менее 10 %) — проверьте пусковые и динамические нагрузки.`);
    }
    if (!heightPasses) {
      warnings.push(`НЕДОСТАТОЧНА ВЫСОТА: на вылете ${num(requiredReachM)} м требуется H = ${num(requiredHeightM)} м, высота крюка по таблице ${num(chartHookHeightM ?? 0)} м — увеличьте длину стрелы или выберите кран с большей высотой подъёма.`);
    } else if (heightUtilizationPct !== null && heightUtilizationPct > 95) {
      warnings.push(`Высота подъёма крюка на вылете ${num(requiredReachM)} м на пределе (использование ${num(heightUtilizationPct, 1)} %) — оставьте запас на строповку.`);
    }
  }
  if (heightMarginM < CRANE_MIN_HEIGHT_MARGIN_M - 1e-9) {
    warnings.push(`Запас по высоте ${num(heightMarginM)} м меньше ${num(CRANE_MIN_HEIGHT_MARGIN_M)} м — увеличьте запас над верхом монтируемого элемента.`);
  }
  if (!buildingGapPasses) {
    warnings.push(`МАЛО МЕСТА ДО ЗДАНИЯ: зазор от поворотной платформы ${num(buildingGapM)} м меньше ${num(minBuildingGapM)} м — отодвиньте кран от здания (увеличьте расстояние от оси крана до здания).`);
  }
  warnings.push(`Опасная зона работы крана R_оп = ${num(dangerZoneRadiusM)} м (максимальный вылет ${num(maxChartReachM)} + отлёт груза ${num(fallOffsetM)} + 0,5·${num(args.elementSizeM)} м): оградите и обозначьте зону, не допускайте людей и техники в её пределах (СП 48.13330 / ФНП № 461).`);

  const norm = 'СП 48.13330 / ФНП № 461';
  const chartNorm = 'Таблица грузовой характеристики крана (ППР)';
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Требуемая грузоподъёмность крана',
      formula: 'Q_тр = Q_эл + q_строп',
      substitution: `Q_тр = ${num(args.elementMassTons)} + ${num(args.riggingMassTons)} = ${num(requiredCapacityTons)} т`,
      result: `${num(requiredCapacityTons)} т`,
      clauseRef: norm,
    },
    {
      stepTitle: 'Требуемая высота подъёма крюка',
      formula: 'H_тр = h_монтажа + h_строп + h_зап',
      substitution: `H_тр = ${num(args.mountingHeightM)} + ${num(args.riggingHeightM)} + ${num(heightMarginM)} = ${num(requiredHeightM)} м`,
      result: `${num(requiredHeightM)} м`,
      clauseRef: norm,
    },
    {
      stepTitle: 'Требуемый вылет крюка по месту установки',
      formula: 'L_тр = a + b',
      substitution: `L_тр = ${num(args.craneToBuildingM)} + ${num(args.buildingToElementM)} = ${num(requiredReachM)} м`,
      result: `${num(requiredReachM)} м`,
      clauseRef: 'СП 48.13330',
    },
  ];

  if (sample) {
    const capacitySubstitution = sample.exact
      ? `Q_табл(${num(requiredReachM)} м) = ${num(sample.capacityTons)} т (строка таблицы)`
      : sample.belowMin
        ? `Принята первая строка: Q_табл = ${num(sample.capacityTons)} т на вылете ${num(sample.lower.reachM)} м`
        : `Q_табл(${num(requiredReachM)}) = ${num(sample.lower.capacityTons)} + (${num(sample.upper.capacityTons)} − ${num(sample.lower.capacityTons)})·(${num(requiredReachM)} − ${num(sample.lower.reachM)})/(${num(sample.upper.reachM)} − ${num(sample.lower.reachM)}) = ${num(sample.capacityTons)} т`;
    const heightSubstitution = sample.exact
      ? `H_табл(${num(requiredReachM)} м) = ${num(sample.hookHeightM)} м (строка таблицы)`
      : sample.belowMin
        ? `Принята первая строка: H_табл = ${num(sample.hookHeightM)} м на вылете ${num(sample.lower.reachM)} м`
        : `H_табл(${num(requiredReachM)}) = ${num(sample.lower.hookHeightM)} + (${num(sample.upper.hookHeightM)} − ${num(sample.lower.hookHeightM)})·(${num(requiredReachM)} − ${num(sample.lower.reachM)})/(${num(sample.upper.reachM)} − ${num(sample.lower.reachM)}) = ${num(sample.hookHeightM)} м`;
    steps.push(
      {
        stepTitle: 'Грузоподъёмность крана на требуемом вылете',
        formula: 'Q_табл(L_тр) — линейная интерполяция по таблице ГХ',
        substitution: capacitySubstitution,
        result: `${num(sample.capacityTons)} т`,
        clauseRef: chartNorm,
      },
      {
        stepTitle: 'Высота подъёма крюка на требуемом вылете',
        formula: 'H_табл(L_тр) — линейная интерполяция по таблице ГХ',
        substitution: heightSubstitution,
        result: `${num(sample.hookHeightM)} м`,
        clauseRef: chartNorm,
      },
    );
  } else {
    steps.push(
      {
        stepTitle: 'Грузоподъёмность крана на требуемом вылете',
        formula: 'Q_табл(L_тр) — по таблице ГХ',
        substitution: `L_тр = ${num(requiredReachM)} м вне таблицы (${num(minChartReachM)}…${num(maxChartReachM)} м)`,
        result: 'вне таблицы',
        clauseRef: chartNorm,
      },
      {
        stepTitle: 'Высота подъёма крюка на требуемом вылете',
        formula: 'H_табл(L_тр) — по таблице ГХ',
        substitution: `L_тр = ${num(requiredReachM)} м вне таблицы (${num(minChartReachM)}…${num(maxChartReachM)} м)`,
        result: 'вне таблицы',
        clauseRef: chartNorm,
      },
    );
  }

  steps.push(
    {
      stepTitle: 'Проверка грузоподъёмности и высоты на вылете',
      formula: 'Q_тр ≤ Q_табл(L_тр);  H_тр ≤ H_табл(L_тр)',
      substitution: sample
        ? `Q: ${num(requiredCapacityTons)} ≤ ${num(sample.capacityTons)} т (запас ${num(capacityReservePct ?? 0, 1)} %); H: ${num(requiredHeightM)} ≤ ${num(sample.hookHeightM)} м`
        : `Вылет ${num(requiredReachM)} м вне таблицы ГХ`,
      result: cranePasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ',
      clauseRef: norm,
    },
    {
      stepTitle: 'Минимальное расстояние от оси крана до здания',
      formula: 'b_заз = a − r_пов ≥ b_мин',
      substitution: `b_заз = ${num(args.craneToBuildingM)} − ${num(args.craneTailRadiusM)} = ${num(buildingGapM)} м ≥ ${num(minBuildingGapM)} м`,
      result: buildingGapPasses ? 'OK' : 'НЕДОСТАТОЧНО',
      clauseRef: norm,
    },
    {
      stepTitle: 'Граница опасной зоны работы крана',
      formula: 'R_оп = L_max + 0,5·l_эл + l_отл',
      substitution: `R_оп = ${num(maxChartReachM)} + 0,5·${num(args.elementSizeM)} + ${num(fallOffsetM)} = ${num(dangerZoneRadiusM)} м (отлёт груза при H = ${num(requiredHeightM)} м)`,
      result: `${num(dangerZoneRadiusM)} м`,
      clauseRef: norm,
    },
  );

  return {
    requiredCapacityTons,
    requiredHeightM,
    requiredReachM,
    heightMarginM,
    chartCapacityTons,
    chartHookHeightM,
    capacityUtilizationPct,
    heightUtilizationPct,
    capacityReservePct,
    capacityPasses,
    heightPasses,
    withinChart,
    cranePasses,
    buildingGapM,
    minBuildingGapM,
    buildingGapPasses,
    maxChartReachM,
    minChartReachM,
    fallOffsetM,
    dangerZoneRadiusM,
    warnings,
    steps,
  };
}
