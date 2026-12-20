import { describe, expect, it } from 'vitest';
import {
  PRECAST_LINTELS,
  calculateStaircaseAndRamp,
} from '../src/core/field/siteEngineeringPro';

const baseArgs = {
  floorHeightMm: 3000,
  targetRiserHeightMm: 150,
  treadWidthMm: 300,
  stairWidthM: 1.2,
  waistSlabThicknessMm: 160,
  rebarKgPerM3: 100,
  rampHeightMm: 500,
  rampSlopePercent: 5,
  rampWidthM: 1.2,
  flightLiveLoadKPa: 3,
  loadFactor: 1.2,
  coverMm: 25,
  rebarDiaMm: 14,
  rebarStepMm: 200,
  steelStrengthMPa: 435,
  stringerCount: 2,
  stringerWidthMm: 250,
  stringerHeightMm: 350,
  stringerRebarDiaMm: 16,
  stringerRebarCount: 2,
  openingWidthM: 1.5,
  lintelSupportDepthMm: 250,
  lintelLoadKNPerM: 12,
  masonryResistanceMPa: 2.0,
};

describe('stair flight, stringer and precast lintel', () => {
  it('checks the flight slab and stringer for bending, rebar and deflection', () => {
    const res = calculateStaircaseAndRamp(baseArgs);
    const s = res.structure;
    // L_гор = 19·0,3 = 5,7 м
    expect(res.horizontalRunM).toBeCloseTo(5.7, 6);

    // q_д = (3 + 0,16·25)·1,2 = 8,4 кН/м; M = 8,4·5,7²/8 = 34,11 кН·м
    expect(s.flightDesignLoadKNPerM).toBeCloseTo(8.4, 6);
    expect(s.flightMomentKNM).toBeCloseTo((8.4 * 5.7 * 5.7) / 8, 6);
    expect(s.flightEffectiveDepthMm).toBeCloseTo(160 - 25 - 7, 6);
    const flightAsReq = (s.flightMomentKNM * 1e6) / (0.9 * 435 * s.flightEffectiveDepthMm);
    expect(s.flightRequiredAsMm2PerM).toBeCloseTo(flightAsReq, 6);
    expect(s.flightProvidedAsMm2PerM).toBeCloseTo((Math.PI * 14 * 14 / 4) * (1000 / 200), 6);
    expect(s.flightRebarPasses).toBe(true);

    // f = 5·7·5700⁴/(384·30000·I) = 9,4 мм ≤ L/200 = 28,5 мм
    expect(s.flightDeflectionMm).toBeCloseTo(9.39, 1);
    expect(s.flightDeflectionLimitMm).toBeCloseTo(5700 / 200, 6);
    expect(s.flightDeflectionPasses).toBe(true);
    expect(s.flightPasses).toBe(true);

    // косоур: p = 8,4·1,2/2 + 0,25·0,35·25·1,2 = 7,665 кН/м
    expect(s.stringerLineLoadKNPerM).toBeCloseTo(8.4 * 1.2 / 2 + 0.25 * 0.35 * 25 * 1.2, 6);
    expect(s.stringerMomentKNM).toBeCloseTo((s.stringerLineLoadKNPerM * 5.7 * 5.7) / 8, 6);
    expect(s.stringerEffectiveDepthMm).toBeCloseTo(350 - 25 - 8, 6);
    expect(s.stringerRequiredAsMm2).toBeCloseTo(
      (s.stringerMomentKNM * 1e6) / (0.9 * 435 * s.stringerEffectiveDepthMm), 6);
    expect(s.stringerProvidedAsMm2).toBeCloseTo(2 * (Math.PI * 16 * 16 / 4), 6);
    expect(s.stringerRebarPasses).toBe(true);
    expect(s.stringerDeflectionPasses).toBe(true);
    expect(s.stringerPasses).toBe(true);
    expect(s.passes).toBe(true);

    expect(res.steps).toHaveLength(7);
    expect(res.steps.some(st => st.stepTitle === 'Прочность и прогиб плиты марша')).toBe(true);
    expect(res.steps.some(st => st.stepTitle === 'Прочность и прогиб косоура')).toBe(true);
    expect(res.steps.some(st => st.stepTitle === 'Подбор сборной перемычки и проверка опирания')).toBe(true);
    expect(res.steps.slice(0, 4).every(st => st.clauseRef === undefined)).toBe(true);
    expect(res.steps.slice(4).every(st => Boolean(st.clauseRef))).toBe(true);
    expect(res.steps.some(st => st.result.includes('НЕ ПРОХОДИТ'))).toBe(false);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('ПРЕВЫШЕНИЕ'))).toBe(false);
  });

  it('fails the flight when the rebar or deflection is not enough', () => {
    const rebarShort = calculateStaircaseAndRamp({ ...baseArgs, rebarDiaMm: 10 });
    expect(rebarShort.structure.flightProvidedAsMm2PerM).toBeCloseTo((Math.PI * 100 / 4) * 5, 6);
    expect(rebarShort.structure.flightRebarPasses).toBe(false);
    expect(rebarShort.structure.flightPasses).toBe(false);
    expect(rebarShort.structure.passes).toBe(false);
    expect(rebarShort.warnings.some(w => w.includes('ПРЕВЫШЕНИЕ: арматура плиты марша'))).toBe(true);
    expect(rebarShort.steps.some(st => st.stepTitle === 'Прочность и прогиб плиты марша' && st.result.includes('НЕ ПРОХОДИТ'))).toBe(true);

    // длинный марш 3,6 м: L_гор = 23·0,3 = 6,9 м, плита 120 мм, Ø20 шаг 100
    const longFlight = calculateStaircaseAndRamp({
      ...baseArgs,
      floorHeightMm: 3600,
      waistSlabThicknessMm: 120,
      rebarDiaMm: 20,
      rebarStepMm: 100,
    });
    expect(longFlight.horizontalRunM).toBeCloseTo(6.9, 6);
    expect(longFlight.structure.flightRebarPasses).toBe(true);
    // f ≈ 41 мм > L/200 = 34,5 мм
    expect(longFlight.structure.flightDeflectionLimitMm).toBeCloseTo(6900 / 200, 6);
    expect(longFlight.structure.flightDeflectionMm).toBeGreaterThan(longFlight.structure.flightDeflectionLimitMm);
    expect(longFlight.structure.flightDeflectionPasses).toBe(false);
    expect(longFlight.structure.flightPasses).toBe(false);
    expect(longFlight.warnings.some(w => w.includes('ПРОГИБ МАРША'))).toBe(true);
  });

  it('fails the stringer when its rebar is not enough', () => {
    const res = calculateStaircaseAndRamp({ ...baseArgs, stringerRebarCount: 1, stringerRebarDiaMm: 10 });
    expect(res.structure.stringerProvidedAsMm2).toBeCloseTo(Math.PI * 100 / 4, 6);
    expect(res.structure.stringerRebarPasses).toBe(false);
    expect(res.structure.stringerDeflectionPasses).toBe(true);
    expect(res.structure.stringerPasses).toBe(false);
    expect(res.structure.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('ПРЕВЫШЕНИЕ: арматура косоура'))).toBe(true);
    expect(res.steps.some(st => st.stepTitle === 'Прочность и прогиб косоура' && st.result.includes('НЕ ПРОХОДИТ'))).toBe(true);
  });

  it('selects a precast lintel and checks its bearing on masonry', () => {
    const res = calculateStaircaseAndRamp(baseArgs);
    const s = res.structure;
    // L_0 = 1,5 + 0,25 = 1,75 м; q_д = 14,4 кН/м; M = 5,51 кН·м; Q = 12,6 кН
    expect(s.lintelEffectiveSpanM).toBeCloseTo(1.75, 6);
    expect(s.lintelDesignLoadKNPerM).toBeCloseTo(14.4, 6);
    expect(s.lintelMomentKNM).toBeCloseTo((14.4 * 1.75 * 1.75) / 8, 6);
    expect(s.lintelShearKN).toBeCloseTo((14.4 * 1.75) / 2, 6);
    expect(s.lintel.code).toBe('2ПБ-16');
    expect(s.lintelMomentPasses).toBe(true);
    expect(s.lintelShearPasses).toBe(true);
    expect(s.lintelPasses).toBe(true);
    expect(s.lintelMomentUtilizationPct).toBeCloseTo((s.lintelMomentKNM / 16) * 100, 6);
    expect(s.lintelShearUtilizationPct).toBeCloseTo((s.lintelShearKN / 20) * 100, 6);

    // опирание: A_c = 120·250 = 30 000 мм²; N ≤ 2,0·30000/1000 = 60 кН
    expect(s.bearingReactionKN).toBeCloseTo(s.lintelShearKN, 6);
    expect(s.bearingAreaMm2).toBeCloseTo(120 * 250, 6);
    expect(s.bearingCapacityKN).toBeCloseTo((2.0 * 120 * 250) / 1000, 6);
    expect(s.bearingPasses).toBe(true);
    expect(s.passes).toBe(true);

    // большая нагрузка: перемычка с нужной г/п не находится по Q
    const heavy = calculateStaircaseAndRamp({ ...baseArgs, lintelLoadKNPerM: 50 });
    expect(heavy.structure.lintel.code).toBe('3ПБ-30');
    expect(heavy.structure.lintelSpanPasses).toBe(true);
    expect(heavy.structure.lintelMomentPasses).toBe(true);
    expect(heavy.structure.lintelShearPasses).toBe(false);
    expect(heavy.structure.lintelPasses).toBe(false);
    expect(heavy.structure.passes).toBe(false);
    expect(heavy.warnings.some(w => w.includes('ПЕРЕМЫЧКА 3ПБ-30 НЕ ПРОХОДИТ'))).toBe(true);

    // проём шире ряда
    const wide = calculateStaircaseAndRamp({ ...baseArgs, openingWidthM: 3.5 });
    expect(wide.structure.lintelSpanPasses).toBe(false);
    expect(wide.structure.lintelPasses).toBe(false);
    expect(wide.warnings.some(w => w.includes('ПЕРЕМЫЧКА НЕ ПОДОБРАНА'))).toBe(true);
    expect(PRECAST_LINTELS[PRECAST_LINTELS.length - 1].openingWidthM).toBe(3.0);

    // малое опирание 100 мм: L_0 = 1,5 + 0,1 = 1,6 м; Q = 27·1,2·1,6/2 = 25,92 кН > N_оп = 24 кН
    const weakBearing = calculateStaircaseAndRamp({
      ...baseArgs, lintelLoadKNPerM: 27, lintelSupportDepthMm: 100,
    });
    expect(weakBearing.structure.lintelEffectiveSpanM).toBeCloseTo(1.6, 6);
    expect(weakBearing.structure.lintel.code).toBe('2ПБ-22');
    expect(weakBearing.structure.lintelPasses).toBe(true);
    expect(weakBearing.structure.bearingCapacityKN).toBeCloseTo(24, 6);
    expect(weakBearing.structure.bearingReactionKN).toBeCloseTo(25.92, 6);
    expect(weakBearing.structure.bearingPasses).toBe(false);
    expect(weakBearing.structure.passes).toBe(false);
    expect(weakBearing.warnings.some(w => w.includes('ОПИРАНИЕ ПЕРЕМЫЧКИ'))).toBe(true);
  });

  it('keeps the geometry defaults working without the new optional fields', () => {
    const res = calculateStaircaseAndRamp({
      floorHeightMm: 3000,
      targetRiserHeightMm: 150,
      treadWidthMm: 300,
      stairWidthM: 1.2,
      waistSlabThicknessMm: 160,
      rebarKgPerM3: 100,
      rampHeightMm: 500,
      rampSlopePercent: 5,
      rampWidthM: 1.2,
    });
    expect(res.riserCount).toBe(20);
    expect(res.structure.passes).toBe(true);
    expect(res.structure.lintel.code).toBe('2ПБ-16');
  });

  it('validates the structural inputs', () => {
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, loadFactor: 0.9 })).toThrow(/не меньше 1,0/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, rebarDiaMm: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, rebarStepMm: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, steelStrengthMPa: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, stringerWidthMm: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, stringerHeightMm: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, stringerRebarDiaMm: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, openingWidthM: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, lintelSupportDepthMm: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, lintelLoadKNPerM: -1 })).toThrow(/отрицательным/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, masonryResistanceMPa: 0 })).toThrow(/больше нуля/);
    expect(() => calculateStaircaseAndRamp({ ...baseArgs, coverMm: 145 })).toThrow(/не помещаются в толщину плиты марша/);
    expect(() => calculateStaircaseAndRamp({
      ...baseArgs, stringerHeightMm: 20, stringerRebarDiaMm: 16,
    })).toThrow(/не помещаются в высоту косоура/);
  });
});
