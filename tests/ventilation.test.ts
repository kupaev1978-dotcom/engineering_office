import { describe, expect, it } from 'vitest';
import {
  ROUND_DUCT_DIAMETERS_MM,
  VENTILATION_IMBALANCE_LIMIT_PCT,
  calculateVentilationAirExchange,
} from '../src/core/field/ventilation';

const baseRoom = {
  id: 'r1',
  name: '101 · Кабинет',
  volumeM3: 48,
  supplyAch: 3,
  exhaustAch: 3,
  heatGainW: 300,
  ductLengthM: 12,
};

const baseArgs = {
  supplyTempC: 18,
  extractTempC: 26,
  maxVelocityMS: 4,
  localLossCoeff: 2,
  rooms: [baseRoom],
};

describe('ventilation air exchange and duct selection', () => {
  it('computes airflow by air changes and heat gains, selects a duct and pressure loss', () => {
    const res = calculateVentilationAirExchange(baseArgs);
    const room = res.rooms[0];

    expect(room.achSupplyFlowM3PerHour).toBeCloseTo(144, 6);
    expect(room.achExhaustFlowM3PerHour).toBeCloseTo(144, 6);
    // L_теп = 3,6·300 / (1,2·1,005·8) = 111,94 м³/ч
    expect(room.heatGainFlowM3PerHour).toBeCloseTo((3.6 * 300) / (1.2 * 1.005 * 8), 6);
    // расход по кратностям больше, чем по теплоизбыткам
    expect(room.supplyFlowM3PerHour).toBeCloseTo(144, 6);
    expect(room.exhaustFlowM3PerHour).toBeCloseTo(144, 6);
    expect(room.controlFlow).toBe('ach');

    // A = 144/(3600·4) = 0,01 м² → d_тр = 112,8 мм → стандартный Ø125 мм
    expect(room.designDiameterMm).toBe(125);
    expect(ROUND_DUCT_DIAMETERS_MM).toContain(room.designDiameterMm);
    const areaM2 = (Math.PI * 0.125 * 0.125) / 4;
    expect(room.actualVelocityMS).toBeCloseTo(144 / (3600 * areaM2), 6);
    expect(room.actualVelocityMS).toBeLessThanOrEqual(4 + 1e-9);

    const velocity = room.actualVelocityMS;
    const reynolds = (velocity * 0.125) / 1.5e-5;
    const lambda = 0.11 * Math.pow(0.00015 / 0.125 + 68 / reynolds, 0.25);
    const dynamicPa = (1.2 * velocity * velocity) / 2;
    expect(room.specificLossPaPerM).toBeCloseTo((lambda / 0.125) * dynamicPa, 6);
    expect(room.pressureLossPa).toBeCloseTo(room.specificLossPaPerM * 12 + 2 * dynamicPa, 6);

    expect(res.totalSupplyM3PerHour).toBeCloseTo(144, 6);
    expect(res.totalExhaustM3PerHour).toBeCloseTo(144, 6);
    expect(res.imbalanceM3PerHour).toBeCloseTo(0, 6);
    expect(res.imbalancePct).toBeCloseTo(0, 6);
    expect(res.imbalancePasses).toBe(true);
    expect(res.imbalanceLimitPct).toBe(VENTILATION_IMBALANCE_LIMIT_PCT);
    expect(VENTILATION_IMBALANCE_LIMIT_PCT).toBe(10);

    expect(res.networkPressureLossPa).toBeCloseTo(room.pressureLossPa, 6);
    expect(res.fanFlowM3PerHour).toBeCloseTo(144, 6);
    expect(res.fanPressurePa).toBeCloseTo(room.pressureLossPa * 1.15, 6);

    expect(res.steps).toHaveLength(5);
    expect(res.steps.every(s => s.clauseRef === 'СП 60.13330')).toBe(true);
    expect(res.steps.some(s => s.formula.includes('L_кр = n · V'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('L_теп = 3,6'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('A = L/(3600·v)'))).toBe(true);
    expect(res.steps.some(s => s.result.includes('БАЛАНС OK'))).toBe(true);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('ДИСБАЛАНС'))).toBe(false);
  });

  it('lets heat gains drive the airflow when they exceed the air-change flow', () => {
    const res = calculateVentilationAirExchange({
      ...baseArgs,
      rooms: [{ ...baseRoom, volumeM3: 30, supplyAch: 1, exhaustAch: 1, heatGainW: 2000, ductLengthM: 10 }],
    });
    const room = res.rooms[0];
    const heatFlow = (3.6 * 2000) / (1.2 * 1.005 * 8);
    expect(room.heatGainFlowM3PerHour).toBeCloseTo(heatFlow, 6);
    expect(room.supplyFlowM3PerHour).toBeCloseTo(heatFlow, 6);
    expect(room.exhaustFlowM3PerHour).toBeCloseTo(heatFlow, 6);
    expect(room.controlFlow).toBe('heat');
    // d_тр ≈ 256,9 мм → стандартный Ø315 мм
    expect(room.designDiameterMm).toBe(315);
    expect(room.actualVelocityMS).toBeLessThanOrEqual(4 + 1e-9);
    expect(res.warnings.some(w => w.includes('по теплоизбыткам'))).toBe(true);
  });

  it('checks supply and exhaust imbalance', () => {
    const balanced = calculateVentilationAirExchange({
      ...baseArgs,
      rooms: [
        { ...baseRoom, id: 'a', volumeM3: 36, supplyAch: 5, exhaustAch: 1, heatGainW: 0, ductLengthM: 10 },
        { ...baseRoom, id: 'b', volumeM3: 36, supplyAch: 1, exhaustAch: 5, heatGainW: 0, ductLengthM: 10 },
      ],
    });
    expect(balanced.totalSupplyM3PerHour).toBeCloseTo(216, 6);
    expect(balanced.totalExhaustM3PerHour).toBeCloseTo(216, 6);
    expect(balanced.imbalancePasses).toBe(true);

    const skewed = calculateVentilationAirExchange({
      ...baseArgs,
      rooms: [
        { ...baseRoom, id: 'a', volumeM3: 36, supplyAch: 5, exhaustAch: 1, heatGainW: 0, ductLengthM: 10 },
        { ...baseRoom, id: 'b', volumeM3: 36, supplyAch: 1, exhaustAch: 1, heatGainW: 0, ductLengthM: 10 },
      ],
    });
    // приток 180 + 36 = 216, вытяжка 36 + 36 = 72 → 144 м³/ч (66,7 %)
    expect(skewed.totalSupplyM3PerHour).toBeCloseTo(216, 6);
    expect(skewed.totalExhaustM3PerHour).toBeCloseTo(72, 6);
    expect(skewed.imbalanceM3PerHour).toBeCloseTo(144, 6);
    expect(skewed.imbalancePct).toBeCloseTo(144 / 216 * 100, 6);
    expect(skewed.imbalancePasses).toBe(false);
    expect(skewed.warnings.some(w => w.includes('ДИСБАЛАНС'))).toBe(true);
    expect(skewed.steps.some(s => s.result.includes('ДИСБАЛАНС'))).toBe(true);
    expect(skewed.rooms.every(r => r.actualVelocityMS <= 4 + 1e-9)).toBe(true);
  });

  it('reduces the duct diameter and increases pressure loss at a higher allowed velocity', () => {
    const slow = calculateVentilationAirExchange(baseArgs);
    const fast = calculateVentilationAirExchange({ ...baseArgs, maxVelocityMS: 6 });
    expect(fast.rooms[0].designDiameterMm).toBe(100);
    expect(fast.rooms[0].designDiameterMm).toBeLessThan(slow.rooms[0].designDiameterMm);
    expect(fast.rooms[0].actualVelocityMS).toBeLessThanOrEqual(6 + 1e-9);
    expect(fast.rooms[0].actualVelocityMS).toBeGreaterThan(slow.rooms[0].actualVelocityMS);
    expect(fast.networkPressureLossPa).toBeGreaterThan(slow.networkPressureLossPa);
  });

  it('warns about a small temperature difference and high velocity', () => {
    const res = calculateVentilationAirExchange({ ...baseArgs, extractTempC: 21, maxVelocityMS: 7 });
    expect(res.warnings.some(w => w.includes('Температурный перепад'))).toBe(true);
    expect(res.warnings.some(w => w.includes('выше типовой'))).toBe(true);
    expect(res.rooms[0].actualVelocityMS).toBeLessThanOrEqual(7 + 1e-9);
  });

  it('validates rooms, temperatures, velocities and flows', () => {
    expect(() => calculateVentilationAirExchange({ ...baseArgs, rooms: [] })).toThrow(/хотя бы одно помещение/);
    expect(() => calculateVentilationAirExchange({ ...baseArgs, extractTempC: 19 })).toThrow(/не менее чем на 2/);
    expect(() => calculateVentilationAirExchange({ ...baseArgs, maxVelocityMS: 0 })).toThrow(/больше нуля/);
    expect(() => calculateVentilationAirExchange({ ...baseArgs, maxVelocityMS: 12 })).toThrow(/не более 10/);
    expect(() => calculateVentilationAirExchange({ ...baseArgs, localLossCoeff: -1 })).toThrow(/не меньше нуля/);
    expect(() => calculateVentilationAirExchange({ ...baseArgs, rooms: [{ ...baseRoom, volumeM3: -1 }] })).toThrow(/не меньше нуля/);
    expect(() => calculateVentilationAirExchange({ ...baseArgs, rooms: [{ ...baseRoom, ductLengthM: -2 }] })).toThrow(/не меньше нуля/);
    expect(() => calculateVentilationAirExchange({
      ...baseArgs,
      rooms: [{ ...baseRoom, supplyAch: 0, exhaustAch: 0, heatGainW: 0 }],
    })).toThrow(/нулевым/);
  });
});
