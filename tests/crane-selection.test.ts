import { describe, expect, it } from 'vitest';
import {
  CRANE_MIN_BUILDING_GAP_M,
  CRANE_MIN_HEIGHT_MARGIN_M,
  craneFallOffsetM,
  selectCraneByLoadChart,
} from '../src/core/field/craneSelection';

const chart = [
  { reachM: 6, capacityTons: 18, hookHeightM: 20 },
  { reachM: 8, capacityTons: 13, hookHeightM: 20 },
  { reachM: 10, capacityTons: 10, hookHeightM: 19.5 },
  { reachM: 12, capacityTons: 8, hookHeightM: 19 },
  { reachM: 14, capacityTons: 6.5, hookHeightM: 18 },
  { reachM: 16, capacityTons: 5.2, hookHeightM: 17 },
  { reachM: 18, capacityTons: 4.2, hookHeightM: 15.5 },
  { reachM: 20, capacityTons: 3.4, hookHeightM: 14 },
];

const base = {
  elementMassTons: 3.2,
  riggingMassTons: 0.15,
  mountingHeightM: 9.6,
  riggingHeightM: 4.2,
  heightMarginM: 0.5,
  craneToBuildingM: 4,
  buildingToElementM: 8.5,
  craneTailRadiusM: 3,
  minBuildingGapM: 0.5,
  elementSizeM: 3,
  loadChart: chart,
};

describe('crane selection by load chart', () => {
  it('computes required capacity, height and reach and passes the default chart', () => {
    const res = selectCraneByLoadChart(base);
    // Q = 3.2 + 0.15 = 3.35 т; H = 9.6 + 4.2 + 0.5 = 14.3 м; L = 4 + 8.5 = 12.5 м
    expect(res.requiredCapacityTons).toBeCloseTo(3.35, 6);
    expect(res.requiredHeightM).toBeCloseTo(14.3, 6);
    expect(res.requiredReachM).toBeCloseTo(12.5, 6);

    // интерполяция между строками 12 м (8 т; 19 м) и 14 м (6.5 т; 18 м): доля 0,25
    expect(res.chartCapacityTons).toBeCloseTo(7.625, 6);
    expect(res.chartHookHeightM).toBeCloseTo(18.75, 6);
    expect(res.capacityUtilizationPct).toBeCloseTo((3.35 / 7.625) * 100, 6);
    expect(res.capacityReservePct).toBeCloseTo(((7.625 - 3.35) / 7.625) * 100, 6);
    expect(res.heightUtilizationPct).toBeCloseTo((14.3 / 18.75) * 100, 6);

    expect(res.withinChart).toBe(true);
    expect(res.capacityPasses).toBe(true);
    expect(res.heightPasses).toBe(true);
    expect(res.cranePasses).toBe(true);

    expect(res.buildingGapM).toBeCloseTo(1, 6);
    expect(res.buildingGapPasses).toBe(true);

    // опасная зона: L_max 20 + 0,5·3 + отлёт 5 (H = 14,3 м ≤ 20 м) = 26,5 м
    expect(res.fallOffsetM).toBe(5);
    expect(res.dangerZoneRadiusM).toBeCloseTo(26.5, 6);
    expect(res.minChartReachM).toBe(6);
    expect(res.maxChartReachM).toBe(20);

    expect(res.steps).toHaveLength(8);
    expect(res.steps.some(s => s.formula.includes('Q_тр = Q_эл + q_строп'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('H_тр = h_монтажа + h_строп + h_зап'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('L_тр = a + b'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('R_оп = L_max'))).toBe(true);
    expect(res.steps.some(s => s.result === 'ПРОХОДИТ')).toBe(true);
    expect(res.steps.every(s => Boolean(s.clauseRef))).toBe(true);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Опасная зона'))).toBe(true);
    expect(res.warnings.some(w => w.includes('НЕ ПОДНИМАЕТ'))).toBe(false);
  });

  it('warns when the element cannot be lifted at the required reach', () => {
    const res = selectCraneByLoadChart({ ...base, elementMassTons: 8 });
    // Q = 8.15 т > Q_табл(12.5) = 7.625 т
    expect(res.capacityPasses).toBe(false);
    expect(res.heightPasses).toBe(true);
    expect(res.cranePasses).toBe(false);
    expect(res.capacityReservePct).toBeLessThan(0);
    expect(res.warnings.some(w => w.includes('НЕ ПОДНИМАЕТ'))).toBe(true);
    expect(res.steps.some(s => s.result === 'НЕ ПРОХОДИТ')).toBe(true);
  });

  it('warns when hook height is not enough on the required reach', () => {
    const res = selectCraneByLoadChart({ ...base, mountingHeightM: 15 });
    // H = 15 + 4.2 + 0.5 = 19.7 м > 18.75 м
    expect(res.requiredHeightM).toBeCloseTo(19.7, 6);
    expect(res.capacityPasses).toBe(true);
    expect(res.heightPasses).toBe(false);
    expect(res.cranePasses).toBe(false);
    expect(res.warnings.some(w => w.includes('НЕДОСТАТОЧНА ВЫСОТА'))).toBe(true);
  });

  it('warns when the required reach is outside the chart and clamps below the first row', () => {
    const far = selectCraneByLoadChart({ ...base, buildingToElementM: 16.5 });
    // L = 20.5 м > 20 м
    expect(far.withinChart).toBe(false);
    expect(far.chartCapacityTons).toBeNull();
    expect(far.chartHookHeightM).toBeNull();
    expect(far.capacityPasses).toBe(false);
    expect(far.heightPasses).toBe(false);
    expect(far.cranePasses).toBe(false);
    expect(far.capacityReservePct).toBeNull();
    expect(far.warnings.some(w => w.includes('ВЫЛЕТ ВНЕ ТАБЛИЦЫ'))).toBe(true);
    expect(far.steps.filter(s => s.result === 'вне таблицы')).toHaveLength(2);

    const near = selectCraneByLoadChart({ ...base, craneToBuildingM: 1.5, buildingToElementM: 0 });
    // L = 1.5 м < 6 м — принята первая строка таблицы
    expect(near.withinChart).toBe(true);
    expect(near.chartCapacityTons).toBe(18);
    expect(near.chartHookHeightM).toBe(20);
    expect(near.capacityPasses).toBe(true);
    expect(near.warnings.some(w => w.includes('меньше минимального'))).toBe(true);
  });

  it('warns about low capacity reserve and thin height margin', () => {
    const res = selectCraneByLoadChart({ ...base, elementMassTons: 7.35, buildingToElementM: 8 });
    // L = 12 м — табличное значение 8 т; Q = 7.5 т → запас 6,25 %
    expect(res.requiredReachM).toBeCloseTo(12, 6);
    expect(res.chartCapacityTons).toBe(8);
    expect(res.capacityPasses).toBe(true);
    expect(res.capacityReservePct).toBeCloseTo(6.25, 6);
    expect(res.warnings.some(w => w.includes('Запас по грузоподъёмности'))).toBe(true);

    const thin = selectCraneByLoadChart({ ...base, heightMarginM: 0.3 });
    expect(thin.requiredHeightM).toBeCloseTo(14.1, 6);
    expect(thin.warnings.some(w => w.includes('Запас по высоте'))).toBe(true);
  });

  it('checks the clearance to the building from the slewing part', () => {
    const res = selectCraneByLoadChart({ ...base, craneTailRadiusM: 3.8 });
    expect(res.buildingGapM).toBeCloseTo(0.2, 6);
    expect(res.buildingGapPasses).toBe(false);
    expect(res.cranePasses).toBe(true);
    expect(res.warnings.some(w => w.includes('МАЛО МЕСТА ДО ЗДАНИЯ'))).toBe(true);
    expect(CRANE_MIN_BUILDING_GAP_M).toBe(0.5);
    expect(CRANE_MIN_HEIGHT_MARGIN_M).toBe(0.5);
  });

  it('sorts chart rows and samples exact rows', () => {
    const reversed = selectCraneByLoadChart({ ...base, loadChart: [...chart].reverse() });
    const normal = selectCraneByLoadChart(base);
    expect(reversed.chartCapacityTons).toBeCloseTo(normal.chartCapacityTons ?? 0, 6);
    expect(reversed.chartHookHeightM).toBeCloseTo(normal.chartHookHeightM ?? 0, 6);

    const exact = selectCraneByLoadChart({
      ...base,
      craneToBuildingM: 4,
      buildingToElementM: 6,
      loadChart: [{ reachM: 10, capacityTons: 10, hookHeightM: 19.5 }],
    });
    expect(exact.requiredReachM).toBeCloseTo(10, 6);
    expect(exact.chartCapacityTons).toBe(10);
    expect(exact.chartHookHeightM).toBe(19.5);
    expect(exact.cranePasses).toBe(true);
  });

  it('validates inputs and chart rows', () => {
    expect(() => selectCraneByLoadChart({ ...base, loadChart: [] })).toThrow(/хотя бы одну строку/);
    expect(() => selectCraneByLoadChart({
      ...base,
      loadChart: [
        { reachM: 10, capacityTons: 10, hookHeightM: 19 },
        { reachM: 10, capacityTons: 9, hookHeightM: 18 },
      ],
    })).toThrow(/повторяется/);
    expect(() => selectCraneByLoadChart({ ...base, elementMassTons: 0 })).toThrow(/больше нуля/);
    expect(() => selectCraneByLoadChart({ ...base, riggingMassTons: -0.1 })).toThrow(/не меньше нуля/);
    expect(() => selectCraneByLoadChart({ ...base, loadChart: [{ reachM: 10, capacityTons: 0, hookHeightM: 19 }] })).toThrow(/грузоподъёмность/);
  });

  it('maps the fall offset table by lift height', () => {
    expect(craneFallOffsetM(5)).toBe(4);
    expect(craneFallOffsetM(10)).toBe(4);
    expect(craneFallOffsetM(10.5)).toBe(5);
    expect(craneFallOffsetM(20)).toBe(5);
    expect(craneFallOffsetM(20.5)).toBe(7);
    expect(craneFallOffsetM(40)).toBe(7);
    expect(craneFallOffsetM(40.5)).toBe(10);
    expect(craneFallOffsetM(100)).toBe(10);
    expect(() => craneFallOffsetM(-1)).toThrow(RangeError);
  });
});
