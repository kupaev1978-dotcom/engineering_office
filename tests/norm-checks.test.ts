import { describe, expect, it } from 'vitest';
import {
  checkFootingBearing,
  checkRcShearAndCracking,
  checkSlabPunchingShear,
  checkSteelColumnBuckling,
} from '../src/core/structural/normChecks';
import {
  applyCalculationSnapshot,
  captureCalculationSnapshot,
  compareCalculationRevisions,
  createCalculationTask,
} from '../src/core/calculations/operations';

describe('SP 63 / SP 16 / SP 22 structural checks', () => {
  it('verifies RC shear stirrups and normal crack width against service moment', () => {
    const pass = checkRcShearAndCracking({
      shearForceKN: 110,
      serviceMomentKNM: 80,
      widthMm: 250,
      heightMm: 500,
      coverMm: 40,
      concreteClass: 'B25',
      stirrupDiaMm: 8,
      stirrupLegs: 2,
      stirrupSpacingMm: 150,
      mainRebarAreaMm2: 1256, // 4d20
      mainBarDiaMm: 20,
      crackLimitMm: 0.3,
    });
    expect(pass.shearPasses).toBe(true);
    expect(pass.crackPasses).toBe(true);
    expect(pass.crackWidthMm).toBeLessThanOrEqual(0.3);

    const failShear = checkRcShearAndCracking({
      shearForceKN: 450,
      serviceMomentKNM: 120,
      widthMm: 200,
      heightMm: 400,
      coverMm: 40,
      concreteClass: 'B20',
      stirrupDiaMm: 6,
      stirrupLegs: 2,
      stirrupSpacingMm: 250,
      mainRebarAreaMm2: 804,
      mainBarDiaMm: 16,
    });
    expect(failShear.shearPasses).toBe(false);
  });

  it('evaluates slab punching shear capacity with moment transfer cap', () => {
    // 400x400 column, slab h=220, cover=35 => h0=185, B25 (Rbt=1.05 MPa)
    // u = 2*(585+585) = 2340 mm => Fb,ult = 1.05 * 2340 * 185 / 1000 = 454.545 kN
    const res = checkSlabPunchingShear({
      forceKN: 320,
      momentXKNM: 25,
      momentYKNM: 0,
      columnAMm: 400,
      columnBMm: 400,
      slabThicknessMm: 220,
      coverMm: 35,
      concreteClass: 'B25',
    });
    expect(res.concreteCapacityKN).toBeCloseTo(454.545, 2);
    expect(res.passes).toBe(true);
  });

  it('computes steel column buckling coefficient phi and slenderness warning', () => {
    // Column L_ef=4m, 25K1: A=79.6 cm2, Imin=Iy~2920 cm4 -> i_min=6.05 cm, lambda=66.1
    const ok = checkSteelColumnBuckling({
      axialForceKN: 900,
      effectiveLengthM: 4,
      areaCm2: 79.6,
      inertiaMinCm4: 2920,
      ryMPa: 240,
      curve: 'b',
    });
    expect(ok.slenderness).toBeCloseTo(66.06, 1);
    expect(ok.phi).toBeGreaterThan(0.6);
    expect(ok.phi).toBeLessThan(0.9);
    expect(ok.passes).toBe(true);
  });

  it('checks shallow footing soil bearing pressure and detects uplift', () => {
    const ok = checkFootingBearing({
      verticalLoadKN: 600,
      momentXKNM: 50,
      momentYKNM: 0,
      widthBM: 2.0,
      lengthLM: 2.0,
      depthM: 1.5,
      soilResistanceKPa: 220,
    });
    // N_tot = 600 + 20*4*1.5 = 720 kN -> p_avg = 180 kPa <= 220, Wx = 2*4/6 = 1.333 -> dp = 37.5 -> pmax=217.5 <= 264
    expect(ok.pAvgKPa).toBeCloseTo(180, 4);
    expect(ok.pMaxKPa).toBeCloseTo(217.5, 4);
    expect(ok.upliftDetected).toBe(false);
    expect(ok.passes).toBe(true);

    const uplift = checkFootingBearing({
      verticalLoadKN: 200,
      momentXKNM: 250,
      momentYKNM: 0,
      widthBM: 2.0,
      lengthLM: 2.0,
      depthM: 1.0,
      soilResistanceKPa: 250,
    });
    expect(uplift.upliftDetected).toBe(true);
    expect(uplift.passes).toBe(false);
  });

  it('diffs calculation revisions across inputs, results and inputHash', async () => {
    const task = createCalculationTask({
      projectId: 'p1', workspace: 'constructor', moduleId: 'norm-footing', title: 'Фундамент',
      engineId: 'test', engineVersion: '1.0.0',
    });
    const s1 = await captureCalculationSnapshot({
      task,
      inputs: [{ key: 'N', label: 'Нагрузка', value: 500, unitId: 'kN' }],
      results: [{ key: 'pAvg', label: 'Давление', value: 150, unitId: 'kPa' }],
    });
    const r1 = applyCalculationSnapshot(task, s1);
    const s2 = await captureCalculationSnapshot({
      task: r1.task,
      inputs: [{ key: 'N', label: 'Нагрузка', value: 650, unitId: 'kN' }],
      results: [{ key: 'pAvg', label: 'Давление', value: 195, unitId: 'kPa' }],
    });
    const r2 = applyCalculationSnapshot(r1.task, s2);
    const diff = compareCalculationRevisions(r1.revision, r2.revision);
    expect(diff.inputHashChanged).toBe(true);
    expect(diff.inputDiffs[0].deltaNumeric).toBe(150);
    expect(diff.resultDiffs[0].deltaNumeric).toBe(45);
  });
});
