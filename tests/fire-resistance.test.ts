import { describe, expect, it } from 'vitest';
import {
  BUILDING_FIRE_DEGREE_REQUIREMENTS,
  FIRE_PAINT_DENSITY_KG_PER_L,
  FIRE_PAINT_RATES_KG_PER_M2,
  STEEL_R15_REDUCED_THICKNESS_MM,
  checkFireResistance,
  type BuildingFireDegree,
  type FireMemberKind,
} from '../src/core/structural/fireResistance';

const rcSlabBase = {
  memberKind: 'rc-slab' as const,
  buildingDegree: 'II' as const,
  loadUtilization: 0.7,
  thicknessMm: 120,
  axisDistanceMm: 30,
};

describe('fire resistance check (SP 2.13130)', () => {
  it('checks an RC slab by cover, section and load against the required rating', () => {
    const res = checkFireResistance(rcSlabBase);
    expect(BUILDING_FIRE_DEGREE_REQUIREMENTS.II.requiredFloorRMin).toBe(45);
    expect(res.requiredRatingMin).toBe(45);
    expect(res.requiredRatingLabel).toBe('REI45');
    expect(res.loadAdjustmentFactor).toBeCloseTo(1, 9);

    // R(a=30) = 120 + (180 − 120)·(30 − 25)/(35 − 25) = 150 мин; R(h=120) = 120 мин
    expect(res.actualResistanceMin).toBeCloseTo(120, 6);
    expect(res.actualRatingLabel).toBe('REI120');
    expect(res.passes).toBe(true);

    // требуемые a и h для REI45: между строками R30 (10 мм / 60 мм) и R60 (15 мм / 80 мм)
    expect(res.requiredAxisDistanceMm).toBeCloseTo(10 + 5 * (15 / 30), 6);
    expect(res.requiredSectionMm).toBeCloseTo(60 + 20 * (15 / 30), 6);
    expect(res.axisDistanceMm).toBe(30);
    expect(res.sectionMm).toBe(120);
    expect(res.reducedThicknessMm).toBeNull();
    expect(res.firePaintThicknessMm).toBeNull();

    expect(res.steps).toHaveLength(4);
    expect(res.steps[0].clauseRef).toBe('СП 2.13130');
    expect(res.steps.slice(1).every(s => s.clauseRef === 'СП 2.13130; СП 468.1325800.2019')).toBe(true);
    expect(res.steps[0].result).toBe('REI45');
    expect(res.steps[3].result).toBe('ПРОХОДИТ');
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('НЕ ПРОХОДИТ'))).toBe(false);
  });

  it('fails an RC column when the section is smaller than required by degree I', () => {
    const required = checkFireResistance({
      memberKind: 'rc-column', buildingDegree: 'I', loadUtilization: 0.7,
      thicknessMm: 350, axisDistanceMm: 40,
    });
    expect(required.requiredRatingLabel).toBe('R120');
    expect(required.actualResistanceMin).toBeCloseTo(120, 6);
    expect(required.passes).toBe(true);

    const thin = checkFireResistance({
      memberKind: 'rc-column', buildingDegree: 'I', loadUtilization: 0.7,
      thicknessMm: 300, axisDistanceMm: 40,
    });
    // R(b=300) = 90 мин → R_факт = min(120; 90) = 90 < 120
    expect(thin.actualResistanceMin).toBeCloseTo(90, 6);
    expect(thin.actualRatingLabel).toBe('R90');
    expect(thin.passes).toBe(false);
    expect(thin.steps.some(s => s.result === 'НЕ ПРОХОДИТ')).toBe(true);
    expect(thin.warnings.some(w => w.includes('НЕ ПРОХОДИТ'))).toBe(true);
  });

  it('reduces the fire resistance at a higher load level', () => {
    const normal = checkFireResistance(rcSlabBase);
    const loaded = checkFireResistance({ ...rcSlabBase, loadUtilization: 1.0 });
    const expectedFactor = Math.pow(0.7 / 1.0, 1.25);
    expect(loaded.loadAdjustmentFactor).toBeCloseTo(expectedFactor, 6);
    expect(loaded.actualResistanceMin).toBeCloseTo(120 * expectedFactor, 6);
    expect(loaded.actualResistanceMin).toBeLessThan(normal.actualResistanceMin);
    expect(loaded.requiredEffectiveRatingMin).toBeCloseTo(45 / expectedFactor, 6);
    expect(loaded.warnings.some(w => w.includes('выше табличной'))).toBe(true);

    const heavy = checkFireResistance({
      memberKind: 'rc-slab', buildingDegree: 'I', loadUtilization: 1.0,
      thicknessMm: 100, axisDistanceMm: 20,
    });
    // степень I для перекрытия: REI60; R_табл = 90 мин, k_н = 0,640 → 57,6 мин < 60
    expect(heavy.requiredRatingMin).toBe(60);
    expect(heavy.requiredRatingLabel).toBe('REI60');
    expect(heavy.actualResistanceMin).toBeCloseTo(90 * expectedFactor, 6);
    expect(heavy.passes).toBe(false);
    expect(heavy.warnings.some(w => w.includes('НЕ ПРОХОДИТ'))).toBe(true);
  });

  it('selects the fire protection thickness for a steel member', () => {
    const res = checkFireResistance({
      memberKind: 'steel', buildingDegree: 'II', loadUtilization: 0.7,
      areaCm2: 32.7, heatedPerimeterCm: 95,
    });
    const tPr = (10 * 32.7) / 95;
    expect(res.reducedThicknessMm).toBeCloseTo(tPr, 6);
    expect(res.axisDistanceMm).toBeNull();
    expect(res.requiredRatingMin).toBe(90);
    expect(res.requiredRatingLabel).toBe('R90');

    // R_нез = 15·(t_пр/5,8)^1,2 = 8,0 мин → требуется огнезащита
    const unprotected = 15 * Math.pow(tPr / STEEL_R15_REDUCED_THICKNESS_MM, 1.2);
    expect(res.unprotectedResistanceMin).toBeCloseTo(unprotected, 6);
    expect(res.protectionRequired).toBe(true);

    // k_ПТМ = 1,12 (3,4 ≤ t_пр < 5,0 мм); q_табл(R90) = 4,1 кг/м²
    const baseRate = FIRE_PAINT_RATES_KG_PER_M2.find(r => r.ratingMin === 90)!.rateKgPerM2;
    const rate = baseRate * 1.12;
    expect(res.firePaintRateKgPerM2).toBeCloseTo(rate, 6);
    expect(res.firePaintThicknessMm).toBeCloseTo(rate / FIRE_PAINT_DENSITY_KG_PER_L, 6);
    expect(res.actualResistanceMin).toBeCloseTo(90, 6);
    expect(res.actualRatingLabel).toBe('R90');
    expect(res.passes).toBe(true);

    expect(res.steps).toHaveLength(4);
    expect(res.steps[0].clauseRef).toBe('СП 2.13130');
    expect(res.steps.slice(1).every(s => s.clauseRef === 'СП 2.13130; СП 433.1325800.2019')).toBe(true);
    expect(res.steps[1].formula).toContain('t_пр = 10·A/P_обогр');
    expect(res.steps[2].stepTitle).toBe('Подбор огнезащитного покрытия');
    expect(res.steps[2].result).toContain('δ =');
    expect(res.warnings.some(w => w.includes('Огнезащита требуется'))).toBe(true);
  });

  it('does not require protection for a massive steel section and warns about thin ones', () => {
    const massive = checkFireResistance({
      memberKind: 'steel', buildingDegree: 'IV', loadUtilization: 0.7,
      areaCm2: 100, heatedPerimeterCm: 50,
    });
    // t_пр = 20 мм → 15·(20/5,8)^1,2 ≈ 66,3 мин ≥ R15
    expect(massive.reducedThicknessMm).toBeCloseTo(20, 6);
    expect(massive.unprotectedResistanceMin).toBeCloseTo(15 * Math.pow(20 / 5.8, 1.2), 6);
    expect(massive.protectionRequired).toBe(false);
    expect(massive.firePaintRateKgPerM2).toBeNull();
    expect(massive.firePaintThicknessMm).toBeNull();
    expect(massive.passes).toBe(true);
    expect(massive.steps[2].result).toBe('Огнезащита не требуется');
    expect(massive.warnings.some(w => w.includes('Огнезащита требуется'))).toBe(false);

    const thin = checkFireResistance({
      memberKind: 'steel', buildingDegree: 'IV', loadUtilization: 0.7,
      areaCm2: 10, heatedPerimeterCm: 100,
    });
    expect(thin.reducedThicknessMm).toBeCloseTo(1, 6);
    expect(thin.protectionRequired).toBe(true);
    // k_ПТМ = 1,45 при t_пр < 3,4 мм; q_табл(R15) = 0,75 кг/м²
    expect(thin.firePaintRateKgPerM2).toBeCloseTo(0.75 * 1.45, 6);
    expect(thin.firePaintThicknessMm).toBeCloseTo((0.75 * 1.45) / FIRE_PAINT_DENSITY_KG_PER_L, 6);
    expect(thin.passes).toBe(true);
    expect(thin.warnings.some(w => w.includes('меньше 3,4 мм') || w.includes('< 3,4 мм'))).toBe(true);
  });

  it('validates the member kind, degree, load and geometry', () => {
    expect(() => checkFireResistance({ ...rcSlabBase, buildingDegree: 'VI' as BuildingFireDegree })).toThrow(/степень огнестойкости/);
    expect(() => checkFireResistance({ ...rcSlabBase, memberKind: 'glass' as FireMemberKind })).toThrow(/вид конструкции/);
    expect(() => checkFireResistance({ ...rcSlabBase, loadUtilization: 0 })).toThrow(/0…1,2/);
    expect(() => checkFireResistance({ ...rcSlabBase, loadUtilization: 1.5 })).toThrow(/0…1,2/);
    expect(() => checkFireResistance({ ...rcSlabBase, thicknessMm: 0 })).toThrow(/больше нуля/);
    expect(() => checkFireResistance({ ...rcSlabBase, axisDistanceMm: 0 })).toThrow(/больше нуля/);
    expect(() => checkFireResistance({ ...rcSlabBase, thicknessMm: 120, axisDistanceMm: 60 })).toThrow(/меньше половины/);
    expect(() => checkFireResistance({
      memberKind: 'steel', buildingDegree: 'II', loadUtilization: 0.7, areaCm2: 0, heatedPerimeterCm: 95,
    })).toThrow(/больше нуля/);
    expect(() => checkFireResistance({
      memberKind: 'steel', buildingDegree: 'II', loadUtilization: 0.7, areaCm2: 32.7, heatedPerimeterCm: 0,
    })).toThrow(/больше нуля/);
  });
});
