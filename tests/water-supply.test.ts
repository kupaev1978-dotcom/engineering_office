import { describe, expect, it } from 'vitest';
import {
  WATER_INLET_MIN_DIAMETER_MM,
  WATER_MAX_VELOCITY_MS,
  WATER_METERS,
  WATER_PIPE_DIAMETERS_MM,
  calculateWaterSupplyAndInlet,
  waterDemandAlpha,
} from '../src/core/field/waterSupply';

const baseArgs = {
  fixtureCount: 36,
  consumerCount: 40,
  hourlyDemandLPerHour: 5.6,
  fixtureFlowLPerSec: 0.2,
  geometricHeadM: 12,
  freeHeadM: 3,
  inletLengthM: 25,
  networkLengthM: 30,
  otherWastewaterLPerSec: 0,
  guaranteedHeadM: 25,
};

describe('water supply and inlet selection', () => {
  it('computes probability, design flow, inlet diameter, meter and required head', () => {
    const res = calculateWaterSupplyAndInlet(baseArgs);

    // P = 5,6·40 / (0,2·36·3600) = 0,008642
    const expectedP = (5.6 * 40) / (0.2 * 36 * 3600);
    expect(res.probability).toBeCloseTo(expectedP, 9);
    expect(res.fixtureProbabilityProduct).toBeCloseTo(36 * expectedP, 9);

    // α при N·P = 0,3111 — интерполяция между 0,3 (0,66) и 0,5 (0,91)
    const expectedAlpha = 0.66 + (0.91 - 0.66) * ((36 * expectedP - 0.3) / 0.2);
    expect(res.demandAlpha).toBeCloseTo(expectedAlpha, 6);

    const expectedQ = 5 * 0.2 * expectedAlpha;
    expect(res.designFlowLPerSec).toBeCloseTo(expectedQ, 6);
    expect(res.designFlowM3PerHour).toBeCloseTo(expectedQ * 3.6, 6);
    expect(res.wastewaterFlowLPerSec).toBeCloseTo(expectedQ, 6);

    // d_тр ≈ 16,9 мм → ввод принимается не менее 50 мм
    expect(res.requiredDiameterMm).toBeCloseTo(16.91, 1);
    expect(WATER_INLET_MIN_DIAMETER_MM).toBe(50);
    expect(res.adoptedInletDiameterMm).toBe(50);
    expect(WATER_PIPE_DIAMETERS_MM).toContain(res.adoptedInletDiameterMm);
    const inletAreaM2 = (Math.PI * 0.05 * 0.05) / 4;
    expect(res.adoptedInletAreaM2).toBeCloseTo(inletAreaM2, 9);
    expect(res.actualVelocityMS).toBeCloseTo((expectedQ / 1000) / inletAreaM2, 6);
    expect(res.velocityPasses).toBe(true);
    expect(res.actualVelocityMS).toBeLessThanOrEqual(WATER_MAX_VELOCITY_MS + 1e-9);

    // q_час = 2,43 м³/ч → крыльчатый водомер Ду20 (q_ном 2,5 м³/ч)
    const meter = WATER_METERS.find(m => m.du === 20)!;
    expect(res.meter.du).toBe(20);
    expect(res.meter.kind).toBe('vane');
    expect(res.meterLossM).toBeCloseTo(meter.resistanceS * expectedQ * expectedQ, 6);
    expect(res.meterLossPasses).toBe(true);

    expect(res.inletHeadLossM).toBeGreaterThan(0);
    expect(res.requiredHeadM).toBeCloseTo(12 + 3 + res.inletHeadLossM + res.meterLossM, 6);
    expect(res.guaranteedHeadM).toBe(25);
    expect(res.headPasses).toBe(true);
    expect(res.pumpHeadDeficitM).toBe(0);

    expect(res.steps).toHaveLength(6);
    expect(res.steps.every(s => s.clauseRef === 'СП 30.13330')).toBe(true);
    expect(res.steps.some(s => s.formula.includes('P = q_hr,u · U'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('q = 5 · q_0 · α(N·P)'))).toBe(true);
    expect(res.steps.some(s => s.formula.includes('H_тр ≤ H_гар'))).toBe(true);
    expect(res.steps.some(s => s.result === 'НАПОР ОБЕСПЕЧЕН')).toBe(true);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('НЕ ХВАТАЕТ НАПОРА'))).toBe(false);
  });

  it('interpolates and extrapolates the demand coefficient alpha by N·P', () => {
    expect(waterDemandAlpha(0.001)).toBeCloseTo(0.2, 6);
    expect(waterDemandAlpha(0.3)).toBeCloseTo(0.66, 6);
    expect(waterDemandAlpha(1)).toBeCloseTo(1.37, 6);
    expect(waterDemandAlpha(100)).toBeCloseTo(11.9, 6);
    // свыше 100 — по корневой зависимости: α(400) = 11,9·√(400/100)
    expect(waterDemandAlpha(400)).toBeCloseTo(23.8, 6);
  });

  it('adds other wastewater flow and increases the inlet for a large flow', () => {
    const withWaste = calculateWaterSupplyAndInlet({ ...baseArgs, otherWastewaterLPerSec: 1.5 });
    const base = calculateWaterSupplyAndInlet(baseArgs);
    expect(withWaste.wastewaterFlowLPerSec).toBeCloseTo(withWaste.designFlowLPerSec + 1.5, 6);
    expect(withWaste.headPasses).toBe(base.headPasses);

    const big = calculateWaterSupplyAndInlet({
      ...baseArgs,
      fixtureCount: 2000,
      consumerCount: 2000,
      hourlyDemandLPerHour: 12.5,
    });
    // большой расход даёт требуемый диаметр больше минимальных 50 мм
    expect(big.requiredDiameterMm).toBeGreaterThan(50);
    expect(big.adoptedInletDiameterMm).toBeGreaterThan(WATER_INLET_MIN_DIAMETER_MM);
    expect(WATER_PIPE_DIAMETERS_MM).toContain(big.adoptedInletDiameterMm);
    expect(big.actualVelocityMS).toBeLessThanOrEqual(WATER_MAX_VELOCITY_MS + 1e-9);
    expect(big.meter.kind).toBe('turbine');
    expect(big.meter.du).toBeGreaterThanOrEqual(65);
  });

  it('warns about the missing head and reports the pump deficit', () => {
    const res = calculateWaterSupplyAndInlet({ ...baseArgs, guaranteedHeadM: 10 });
    expect(res.requiredHeadM).toBeGreaterThan(10);
    expect(res.headPasses).toBe(false);
    expect(res.pumpHeadDeficitM).toBeCloseTo(res.requiredHeadM - 10, 6);
    expect(res.warnings.some(w => w.includes('НЕ ХВАТАЕТ НАПОРА'))).toBe(true);
    expect(res.steps[res.steps.length - 1].result).toBe('НЕ ХВАТАЕТ НАПОРА');
  });

  it('validates fixtures, consumers, flows and heads', () => {
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, fixtureCount: 0 })).toThrow(/больше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, consumerCount: 0 })).toThrow(/больше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, hourlyDemandLPerHour: 0 })).toThrow(/больше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, fixtureFlowLPerSec: 0 })).toThrow(/больше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, geometricHeadM: -1 })).toThrow(/не меньше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, freeHeadM: -1 })).toThrow(/не меньше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, inletLengthM: -1 })).toThrow(/не меньше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, networkLengthM: -1 })).toThrow(/не меньше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, otherWastewaterLPerSec: -1 })).toThrow(/не меньше нуля/);
    expect(() => calculateWaterSupplyAndInlet({ ...baseArgs, guaranteedHeadM: -1 })).toThrow(/не меньше нуля/);
    expect(() => waterDemandAlpha(-0.1)).toThrow(/не меньше нуля/);
  });
});
