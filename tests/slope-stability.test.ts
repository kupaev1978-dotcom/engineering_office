import { describe, expect, it } from 'vitest';
import { calculateSlopeStability } from '../src/core/field/siteEngineeringPro';

const stableArgs = {
  slopeHeightM: 3,
  slopeAngleDeg: 30,
  layers: [{ thicknessM: 5, frictionPhiDeg: 30, cohesionKPa: 15, unitWeightKNM3: 19 }],
  surchargeQKPa: 5,
  groundwaterLevelAboveBottomM: 0,
  sheetPileEmbedmentBelowBottomM: 2.5,
  normativeFactor: 1.2,
};

describe('slope stability and bottom heave', () => {
  it('finds the minimum factor of safety over the circle grid and builds the steps', () => {
    const res = calculateSlopeStability(stableArgs);
    expect(Number.isFinite(res.minStabilityFactor)).toBe(true);
    expect(res.minStabilityFactor).toBeGreaterThan(1.2);
    expect(res.circlesChecked).toBeGreaterThan(50);
    expect(res.criticalRadiusM).toBeGreaterThan(0);
    expect(res.passesStability).toBe(true);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);

    expect(res.steps).toHaveLength(4);
    expect(res.steps[0].clauseRef).toContain('СП 22.13330');
    expect(res.steps[0].formula).toContain('K = Σ');
    expect(res.steps[1].result).toBe('УСТОЙЧИВ');
    expect(res.steps[2].clauseRef).toContain('СП 45.13330');
    expect(res.steps[3].formula).toContain('K_вып = γ′·t');
    expect(res.steps[3].result).toBe('не требуется');
    expect(res.bottomHeaveFos).toBeNull();
    expect(res.bottomHeavePasses).toBe(true);
  });

  it('gives a lower factor for a steeper slope, weaker soil, surcharge and groundwater', () => {
    const gentle = calculateSlopeStability({ ...stableArgs, slopeAngleDeg: 35 });
    const steep = calculateSlopeStability({ ...stableArgs, slopeAngleDeg: 55 });
    expect(gentle.minStabilityFactor).toBeGreaterThan(steep.minStabilityFactor);

    const strong = calculateSlopeStability({
      ...stableArgs,
      layers: [{ thicknessM: 6, frictionPhiDeg: 32, cohesionKPa: 20, unitWeightKNM3: 19 }],
    });
    const weak = calculateSlopeStability({
      ...stableArgs,
      layers: [{ thicknessM: 6, frictionPhiDeg: 14, cohesionKPa: 4, unitWeightKNM3: 18 }],
    });
    expect(strong.minStabilityFactor).toBeGreaterThan(weak.minStabilityFactor);

    const unloaded = calculateSlopeStability({ ...stableArgs, surchargeQKPa: 0 });
    const loaded = calculateSlopeStability({ ...stableArgs, surchargeQKPa: 50 });
    expect(unloaded.minStabilityFactor).toBeGreaterThan(loaded.minStabilityFactor);

    const dry = calculateSlopeStability({ ...stableArgs, groundwaterLevelAboveBottomM: 0 });
    const wet = calculateSlopeStability({ ...stableArgs, groundwaterLevelAboveBottomM: 3 });
    expect(dry.minStabilityFactor).toBeGreaterThan(wet.minStabilityFactor);
  });

  it('warns about an unstable steep slope and compares with the normative factor', () => {
    const ok = calculateSlopeStability(stableArgs);
    const strict = calculateSlopeStability({ ...stableArgs, normativeFactor: ok.minStabilityFactor + 0.1 });
    expect(strict.passesStability).toBe(false);
    expect(strict.warnings.some(w => w.includes('ОТКОС НЕУСТОЙЧИВ'))).toBe(true);

    const steep = calculateSlopeStability({
      slopeHeightM: 5,
      slopeAngleDeg: 70,
      layers: [{ thicknessM: 8, frictionPhiDeg: 15, cohesionKPa: 5, unitWeightKNM3: 18 }],
      surchargeQKPa: 30,
      groundwaterLevelAboveBottomM: 0,
      normativeFactor: 1.3,
    });
    expect(steep.passesStability).toBe(false);
    expect(steep.criticalCenterYM).toBeGreaterThan(0);
    expect(steep.steps.some(s => s.result === 'НЕУСТОЙЧИВ')).toBe(true);
  });

  it('computes bottom heave for the sheet pile embedment and groundwater head', () => {
    const wet = calculateSlopeStability({
      ...stableArgs,
      groundwaterLevelAboveBottomM: 2,
      sheetPileEmbedmentBelowBottomM: 3,
    });
    // γ′ = 19 − 10 = 9; K_вып = 9·3 / (10·2) = 1.35 ≥ 1.2
    expect(wet.bottomHeaveFos).toBeCloseTo(1.35, 6);
    expect(wet.bottomHeavePasses).toBe(true);
    expect(wet.requiredEmbedmentBelowBottomM).toBeCloseTo((1.2 * 10 * 2) / 9, 6);
    expect(wet.steps[3].result).toContain('OK');

    const risky = calculateSlopeStability({
      ...stableArgs,
      groundwaterLevelAboveBottomM: 2,
      sheetPileEmbedmentBelowBottomM: 1.5,
    });
    // 9·1.5 / (10·2) = 0.675 < 1.2
    expect(risky.bottomHeaveFos).toBeCloseTo(0.675, 6);
    expect(risky.bottomHeavePasses).toBe(false);
    expect(risky.warnings.some(w => w.includes('ВЫПОР ДНА'))).toBe(true);
    expect(risky.steps[3].result).toContain('ВЫПОР ДНА');
  });

  it('uses the layer where the slip surface passes for layered soil', () => {
    const weakBase = calculateSlopeStability({
      ...stableArgs,
      layers: [
        { thicknessM: 0.5, frictionPhiDeg: 30, cohesionKPa: 15, unitWeightKNM3: 19 },
        { thicknessM: 10, frictionPhiDeg: 8, cohesionKPa: 2, unitWeightKNM3: 17.5 },
      ],
    });
    const strongBase = calculateSlopeStability({
      ...stableArgs,
      layers: [
        { thicknessM: 0.5, frictionPhiDeg: 30, cohesionKPa: 15, unitWeightKNM3: 19 },
        { thicknessM: 10, frictionPhiDeg: 35, cohesionKPa: 25, unitWeightKNM3: 19 },
      ],
    });
    expect(Number.isFinite(weakBase.minStabilityFactor)).toBe(true);
    expect(Number.isFinite(strongBase.minStabilityFactor)).toBe(true);
    expect(strongBase.minStabilityFactor).toBeGreaterThan(weakBase.minStabilityFactor);
  });

  it('reports the allowable slope angle for the given height and surcharge', () => {
    const res = calculateSlopeStability(stableArgs);
    expect(res.allowableAngleDeg).not.toBeNull();
    expect(res.allowableAngleDeg!).toBeGreaterThanOrEqual(stableArgs.slopeAngleDeg - 1.5);
    expect(res.allowableSlopeRatioM).not.toBeNull();
    expect(res.actualSlopeRatioM).toBeCloseTo(1 / Math.tan((stableArgs.slopeAngleDeg * Math.PI) / 180), 6);
    expect(res.steepnessPasses).toBe(true);
  });

  it('validates geometry, layers and loads', () => {
    expect(() => calculateSlopeStability({ ...stableArgs, layers: [] })).toThrow(/хотя бы один слой/);
    expect(() => calculateSlopeStability({ ...stableArgs, slopeHeightM: 0 })).toThrow(/больше нуля/);
    expect(() => calculateSlopeStability({ ...stableArgs, slopeAngleDeg: 90 })).toThrow(/10…80/);
    expect(() => calculateSlopeStability({
      ...stableArgs,
      layers: [{ thicknessM: 5, frictionPhiDeg: 50, cohesionKPa: 10, unitWeightKNM3: 18 }],
    })).toThrow(/0…45/);
    expect(() => calculateSlopeStability({
      ...stableArgs,
      layers: [{ thicknessM: 5, frictionPhiDeg: 20, cohesionKPa: -1, unitWeightKNM3: 18 }],
    })).toThrow(/отрицательным/);
    expect(() => calculateSlopeStability({ ...stableArgs, surchargeQKPa: -5 })).toThrow(/отрицательным/);
    expect(() => calculateSlopeStability({ ...stableArgs, groundwaterLevelAboveBottomM: -1 })).toThrow(/отрицательным/);
    expect(() => calculateSlopeStability({ ...stableArgs, normativeFactor: 0.5 })).toThrow(/не меньше 1,0/);
  });
});
