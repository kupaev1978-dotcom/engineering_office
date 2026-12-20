import { describe, expect, it } from 'vitest';
import {
  GENERATOR_RATINGS_KVA,
  TRANSFORMER_RATINGS_KVA,
  calculateSitePowerLoads,
  calculateSiteWaterDemand,
} from '../src/core/field/sitePlan';

describe('site plan: temporary power supply', () => {
  const consumers = [
    { id: 'c1', name: 'Башенный кран', kind: 'power' as const, ratedPowerKW: 45, demandFactor: 0.3, cosPhi: 0.65 },
    { id: 'c2', name: 'Сварочный трансформатор', kind: 'technological' as const, ratedPowerKW: 25, demandFactor: 0.4, cosPhi: 0.7 },
    { id: 'c3', name: 'Прожекторы', kind: 'lighting' as const, ratedPowerKW: 8, demandFactor: 0.85, cosPhi: 0.9 },
  ];

  it('computes active, reactive and full power and picks a transformer', () => {
    const res = calculateSitePowerLoads({ consumers, sourceKind: 'transformer', reserveFactor: 1.1 });
    // P = 45·0.3 + 25·0.4 + 8·0.85 = 13.5 + 10 + 6.8 = 30.3 кВт
    expect(res.totalActiveKW).toBeCloseTo(30.3, 2);
    expect(res.totalRatedKW).toBeCloseTo(78, 3);
    // Q: 15.783 + 10.202 + 3.293 ≈ 29.278 квар
    expect(res.totalReactiveKvar).toBeCloseTo(29.278, 2);
    expect(res.totalFullKVA).toBeCloseTo(42.13, 1);
    expect(res.averageCosPhi).toBeCloseTo(0.719, 2);
    expect(res.requiredKVA).toBeCloseTo(res.totalFullKVA * 1.1, 3);
    expect(TRANSFORMER_RATINGS_KVA).toContain(res.selectedKVA);
    expect(res.selectedKVA).toBe(63);
    expect(res.selectedKVA).toBeGreaterThanOrEqual(res.requiredKVA);
    expect(res.steps.length).toBeGreaterThanOrEqual(5);
    expect(res.steps.some(s => s.clauseRef?.includes('ПУЭ') || s.clauseRef?.includes('76.13330'))).toBe(true);
    expect(res.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('uses the generator series when a generator is selected', () => {
    const res = calculateSitePowerLoads({ consumers, sourceKind: 'generator' });
    expect(GENERATOR_RATINGS_KVA).toContain(res.selectedKVA);
    expect(res.selectedKVA).toBe(60);
    expect(res.steps.some(s => s.stepTitle.includes('дизель-генератор'))).toBe(true);
  });

  it('rejects empty and invalid consumer rows', () => {
    expect(() => calculateSitePowerLoads({ consumers: [], sourceKind: 'transformer' })).toThrow(/хотя бы одного потребителя/);
    expect(() => calculateSitePowerLoads({
      consumers: [{ id: 'x', name: 'Кран', kind: 'power', ratedPowerKW: 10, demandFactor: 0.3, cosPhi: 1.2 }],
      sourceKind: 'transformer',
    })).toThrow(/cosφ/);
    expect(() => calculateSitePowerLoads({
      consumers: [{ id: 'x', name: 'Кран', kind: 'power', ratedPowerKW: 10, demandFactor: 0.3, cosPhi: 0.7 }],
      sourceKind: 'transformer',
      reserveFactor: 0.9,
    })).toThrow(/запаса/);
  });
});

describe('site plan: temporary water supply', () => {
  it('computes production, household and fire flows, pipe diameter and velocity', () => {
    const res = calculateSiteWaterDemand({
      production: [
        { id: 'w1', name: 'Полив бетона', shiftLiters: 2500 },
        { id: 'w2', name: 'Промывка техники', shiftLiters: 800 },
      ],
      workers: 30,
      householdNormLPerPerson: 25,
      demandFactor: 1.5,
      fireFlowLPerSec: 10,
      shiftHours: 8,
      velocityMS: 1.5,
    });
    // Q_пр = 3300·1.5/(8·3600) = 0.171875 л/с
    expect(res.productionFlowLPerSec).toBeCloseTo(0.171875, 6);
    // Q_хоз = 30·25·1.5/(8·3600) = 0.0390625 л/с
    expect(res.householdFlowLPerSec).toBeCloseTo(0.0390625, 6);
    expect(res.fireFlowLPerSec).toBe(10);
    expect(res.totalFlowLPerSec).toBeCloseTo(10.2109375, 5);
    // d = √(4·Q/(π·v)) ≈ 93.1 мм → принят Ø100 мм
    expect(res.designDiameterMm).toBeCloseTo(93.1, 1);
    expect(res.adoptedDiameterMm).toBe(100);
    expect(res.adoptedVelocityMS).toBeLessThan(2);
    expect(res.adoptedVelocityMS).toBeCloseTo(1.3, 1);
    expect(res.velocityPasses).toBe(true);
    expect(res.steps.length).toBeGreaterThanOrEqual(6);
    expect(res.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('flags velocity above 2 m/s for the adopted standard diameter', () => {
    const res = calculateSiteWaterDemand({
      production: [],
      workers: 0,
      householdNormLPerPerson: 0,
      demandFactor: 1,
      fireFlowLPerSec: 19.6,
      shiftHours: 8,
      velocityMS: 2.5,
    });
    expect(res.totalFlowLPerSec).toBeCloseTo(19.6, 5);
    expect(res.adoptedDiameterMm).toBe(100);
    expect(res.adoptedVelocityMS).toBeGreaterThan(2);
    expect(res.velocityPasses).toBe(false);
    expect(res.warnings.some(w => w.includes('выше 2,0'))).toBe(true);
  });

  it('rejects negative values', () => {
    expect(() => calculateSiteWaterDemand({ production: [], workers: -1 })).toThrow(/Численность/);
    expect(() => calculateSiteWaterDemand({ production: [{ id: 'w', name: 'Полив', shiftLiters: -5 }], workers: 10 })).toThrow(/расход в смену/);
    expect(() => calculateSiteWaterDemand({ production: [], workers: 10, shiftHours: 0 })).toThrow(/смены/);
  });
});
