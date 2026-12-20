import { describe, expect, it } from 'vitest';
import {
  HEATER_PRESETS,
  calculateRoomHeatLossAndRadiators,
} from '../src/core/field/heatLossRadiators';

const baseRoom = {
  id: 'r1',
  name: '101 · Кабинет',
  indoorTempC: 20,
  volumeM3: 48,
  wallAreaM2: 14,
  windowAreaM2: 3.2,
  roofAreaM2: 24,
  infiltrationAch: 0.3,
  ventilationAch: 1,
};

const baseArgs = {
  outdoorTempC: -25,
  wallResistanceM2KPerW: 3.2,
  windowResistanceM2KPerW: 0.56,
  roofResistanceM2KPerW: 4.6,
  supplyTempC: 95,
  returnTempC: 85,
  heaterKind: 'bi-metal' as const,
  reservePercent: 15,
  rooms: [baseRoom],
};

describe('room heat loss and radiator selection', () => {
  it('computes envelope, infiltration and ventilation losses and selects radiators', () => {
    const res = calculateRoomHeatLossAndRadiators(baseArgs);
    const room = res.rooms[0];

    // Δt = 20 − (−25) = 45 °C
    expect(room.deltaTC).toBeCloseTo(45, 6);
    // стены 14·45/3,2 = 196,875 Вт; окна 3,2·45/0,56 = 257,143 Вт; покрытие 24·45/4,6 = 234,783 Вт
    expect(room.wallsW).toBeCloseTo(196.875, 3);
    expect(room.windowsW).toBeCloseTo(257.142857, 3);
    expect(room.roofW).toBeCloseTo(234.782609, 3);
    expect(room.envelopeW).toBeCloseTo(688.800466, 3);

    // ρ_н = 353/(273 − 25) = 1,423387 кг/м³
    expect(res.outdoorAirDensityKgM3).toBeCloseTo(353 / 248, 6);
    // инфильтрация 0,28·0,3·48·ρ_н·45 ≈ 258,26 Вт
    expect(room.infiltrationW).toBeCloseTo(0.28 * 0.3 * 48 * (353 / 248) * 45, 6);
    // вентиляция 0,28·1·48·ρ_н·45 ≈ 860,86 Вт
    expect(room.ventilationW).toBeCloseTo(0.28 * 48 * (353 / 248) * 45, 6);
    expect(room.totalLossW).toBeCloseTo(room.envelopeW + room.infiltrationW + room.ventilationW, 6);

    // с запасом 15 %
    expect(room.requiredOutputW).toBeCloseTo(room.totalLossW * 1.15, 6);
    // при t_п/t_о = 95/85 средняя 90 °C, Δt_прибора = 70 °C → поправка 1
    expect(room.heaterCorrection).toBeCloseTo(1, 6);
    // Φ = 190 Вт → N = ceil(≈2079,1 / 190) = 11 секций
    expect(room.deviceCount).toBe(11);
    expect(room.installedOutputW).toBeCloseTo(11 * 190, 6);
    expect(room.installedReservePct).toBeCloseTo(((11 * 190 - room.totalLossW) / room.totalLossW) * 100, 6);
    // расход G = 3,6·Q_тр/(4,187·10) ≈ 178,8 кг/ч
    expect(room.flowKgPerHour).toBeCloseTo((room.requiredOutputW * 3.6) / (4.187 * 10), 6);
    expect(room.flowM3PerHour).toBeCloseTo(room.flowKgPerHour / 1000, 6);

    expect(res.totalLossW).toBeCloseTo(room.totalLossW, 6);
    expect(res.totalRequiredW).toBeCloseTo(room.requiredOutputW, 6);
    expect(res.totalDevices).toBe(11);
    expect(res.totalInstalledOutputW).toBeCloseTo(2090, 6);
    expect(res.steps).toHaveLength(5);
    expect(res.steps[0].clauseRef).toBe('СП 50.13330');
    expect(res.steps[1].clauseRef).toBe('СП 60.13330');
    expect(res.steps.some(s => s.formula.includes('Q_огр = Σ A_i'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('G = 3,6 · Q_тр'))).toBe(true);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
  });

  it('sums several rooms and applies reserve to each room', () => {
    const res = calculateRoomHeatLossAndRadiators({
      ...baseArgs,
      rooms: [
        baseRoom,
        { ...baseRoom, id: 'r2', name: '102 · Коридор', indoorTempC: 18, volumeM3: 30, wallAreaM2: 8, windowAreaM2: 1.5, roofAreaM2: 12, ventilationAch: 0.5 },
      ],
    });
    expect(res.rooms).toHaveLength(2);
    expect(res.totalLossW).toBeCloseTo(res.rooms[0].totalLossW + res.rooms[1].totalLossW, 6);
    expect(res.totalDevices).toBe(res.rooms[0].deviceCount + res.rooms[1].deviceCount);
    expect(res.totalFlowKgPerHour).toBeCloseTo(res.rooms[0].flowKgPerHour + res.rooms[1].flowKgPerHour, 6);
    expect(res.rooms[0].deltaTC - res.rooms[1].deltaTC).toBeCloseTo(2, 6);
    expect(res.rooms[1].totalLossW).toBeLessThan(res.rooms[0].totalLossW);
  });

  it('reduces radiator output when the coolant temperature is lower', () => {
    const high = calculateRoomHeatLossAndRadiators(baseArgs);
    const low = calculateRoomHeatLossAndRadiators({ ...baseArgs, supplyTempC: 75, returnTempC: 65 });
    // Δt_ср = 70 °C − 20 °C = 50 °C → поправка (50/70)^1,3
    expect(low.rooms[0].heaterCorrection).toBeCloseTo(Math.pow(50 / 70, 1.3), 6);
    expect(low.rooms[0].deviceCount).toBeGreaterThan(high.rooms[0].deviceCount);
    // секции округляются вверх, поэтому установленная мощность не ниже требуемой
    expect(low.rooms[0].installedOutputW).toBeGreaterThanOrEqual(low.rooms[0].requiredOutputW - 1e-6);
    expect(low.rooms[0].installedReservePct).toBeGreaterThanOrEqual(0);
    // требуемая мощность не зависит от температуры теплоносителя; расход тот же при t_п − t_о = 10 °C
    expect(low.totalRequiredW).toBeCloseTo(high.totalRequiredW, 6);
    expect(low.rooms[0].flowKgPerHour).toBeCloseTo(high.rooms[0].flowKgPerHour, 6);
  });

  it('supports different heater presets and scales by rated output', () => {
    const biMetal = calculateRoomHeatLossAndRadiators(baseArgs);
    const panel = calculateRoomHeatLossAndRadiators({ ...baseArgs, heaterKind: 'panel' });
    expect(HEATER_PRESETS.panel.ratedOutputW).toBe(1700);
    // Q_тр ≈ 2079 Вт → 2 панели по 1700 Вт
    expect(panel.rooms[0].deviceCount).toBe(2);
    expect(panel.rooms[0].installedOutputW).toBeCloseTo(3400, 6);
    expect(panel.rooms[0].deviceCount).toBeLessThan(biMetal.rooms[0].deviceCount);
    expect(panel.totalRequiredW).toBeCloseTo(biMetal.totalRequiredW, 6);
    expect(panel.heaterUnitLabel).toBe('шт.');
  });

  it('warns when return temperature is not above room temperature', () => {
    const res = calculateRoomHeatLossAndRadiators({ ...baseArgs, supplyTempC: 50, returnTempC: 18 });
    expect(res.steps).toHaveLength(5);
    // Δt_прибора = (50 + 18)/2 − 20 = 14 °C
    expect(res.rooms[0].heaterCorrection).toBeCloseTo(Math.pow(14 / 70, 1.3), 6);
    expect(res.warnings.some(w => w.includes('обратки'))).toBe(true);
    expect(res.warnings.some(w => w.includes('двойного учёта'))).toBe(true);
  });

  it('validates rooms, resistances and temperature schedule', () => {
    expect(() => calculateRoomHeatLossAndRadiators({ ...baseArgs, rooms: [] })).toThrow(/хотя бы одно помещение/);
    expect(() => calculateRoomHeatLossAndRadiators({ ...baseArgs, wallResistanceM2KPerW: 0 })).toThrow(/больше нуля/);
    expect(() => calculateRoomHeatLossAndRadiators({ ...baseArgs, windowResistanceM2KPerW: -1 })).toThrow(/больше нуля/);
    expect(() => calculateRoomHeatLossAndRadiators({ ...baseArgs, outdoorTempC: -70 })).toThrow(/диапазоне/);
    expect(() => calculateRoomHeatLossAndRadiators({ ...baseArgs, supplyTempC: 86, returnTempC: 85 })).toThrow(/не менее 4/);
    expect(() => calculateRoomHeatLossAndRadiators({ ...baseArgs, reservePercent: 150 })).toThrow(/0…100/);
    expect(() => calculateRoomHeatLossAndRadiators({
      ...baseArgs,
      rooms: [{ ...baseRoom, indoorTempC: -30 }],
    })).toThrow(/выше температуры наружного воздуха/);
    expect(() => calculateRoomHeatLossAndRadiators({
      ...baseArgs,
      rooms: [{ ...baseRoom, wallAreaM2: 0, windowAreaM2: 0, roofAreaM2: 0, infiltrationAch: 0, ventilationAch: 0 }],
    })).toThrow(/нулевыми/);
    expect(() => calculateRoomHeatLossAndRadiators({
      ...baseArgs,
      rooms: [{ ...baseRoom, wallAreaM2: -1 }],
    })).toThrow(/не меньше нуля/);
  });
});
