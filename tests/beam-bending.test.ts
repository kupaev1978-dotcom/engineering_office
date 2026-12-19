import { describe, expect, it } from 'vitest';
import {
  calculateRcFlexuralRebar,
  evaluateSteelIBeamCatalog,
  solveBeamBending,
} from '../src/core/structural/beamBending';
import { calculateSectionSecondMoments } from '../src/core/geometry/sections/operations';

describe('2D beam bending solver, steel catalog and RC flexure sizing', () => {
  it('matches exact textbook formulas for simply supported beam under UDL and midspan point load', () => {
    const E = 200000; // MPa
    const I = 1e-4;   // m4 -> EI = 20000 kN*m2
    const L = 6;      // m
    const q = 10;     // kN/m
    const resUdl = solveBeamBending({
      spanM: L, supportKind: 'pinned-pinned', uniformLoadKNM: q, elasticModulusMPa: E, inertiaM4: I,
    });
    // Mmax = qL^2/8 = 45 kN*m, wmax = 5qL^4/(384EI) = 5*10*1296/(384*20000) = 0.0084375 m = 8.4375 mm
    expect(resUdl.reactionLeftKN).toBeCloseTo(30, 8);
    expect(resUdl.reactionRightKN).toBeCloseTo(30, 8);
    expect(resUdl.maxMomentPosKNM).toBeCloseTo(45, 5);
    expect(resUdl.maxAbsDeflectionMm).toBeCloseTo(8.4375, 5);

    const resPoint = solveBeamBending({
      spanM: L, supportKind: 'pinned-pinned', uniformLoadKNM: 0, pointLoads: [{ id: 'p', positionM: 3, forceKN: 40 }], elasticModulusMPa: E, inertiaM4: I,
    });
    // Mmax = PL/4 = 60 kN*m, wmax = PL^3/(48EI) = 40*216/(48*20000) = 0.009 m = 9 mm
    expect(resPoint.maxMomentPosKNM).toBeCloseTo(60, 6);
    expect(resPoint.maxAbsDeflectionMm).toBeCloseTo(9.0, 5);
  });

  it('matches cantilever and fixed-fixed analytical solutions', () => {
    const E = 200000;
    const I = 1e-4;
    const L = 4;
    const q = 12;
    const cant = solveBeamBending({
      spanM: L, supportKind: 'cantilever', uniformLoadKNM: q, elasticModulusMPa: E, inertiaM4: I,
    });
    // Cantilever tip deflection = qL^4/(8EI) = 12*256/(8*20000) = 0.0192 m = 19.2 mm; M_root = -qL^2/2 = -96 kN*m
    expect(cant.momentLeftKNM).toBeCloseTo(-96, 6);
    expect(cant.maxAbsDeflectionMm).toBeCloseTo(19.2, 5);

    const fixed = solveBeamBending({
      spanM: 6, supportKind: 'fixed-fixed', uniformLoadKNM: 12, pointLoads: [{ id: 'p1', positionM: 2, forceKN: 30 }], elasticModulusMPa: E, inertiaM4: I,
    });
    // Fixed-end moments: UDL (-qL^2/12 = -36) + Point at a=2,b=4 (-P*a*b^2/L^2 = -30*2*16/36 = -26.6667) = -62.6667
    expect(fixed.momentLeftKNM).toBeCloseTo(-36 - (30 * 2 * 16) / 36, 5);
    expect(fixed.momentRightKNM).toBeCloseTo(-36 - (30 * 4 * 4) / 36, 5);
    expect(fixed.reactionLeftKN + fixed.reactionRightKN).toBeCloseTo(12 * 6 + 30, 5);
  });

  it('evaluates steel I-beam catalog checks and SP 63 RC flexural rebar sizing', () => {
    const checks = evaluateSteelIBeamCatalog({
      spanM: 6, supportKind: 'pinned-pinned', uniformLoadKNM: 15, ryMPa: 240, deflectionLimitDenom: 250,
    });
    expect(checks.some(c => c.passes)).toBe(true);
    expect(checks[0].passes).toBe(false); // 16B1 (Wx=87.8 cm3) cannot hold 67.5 kN*m at 240 MPa

    const rc = calculateRcFlexuralRebar({
      momentKNM: 120, widthMm: 250, heightMm: 500, coverMm: 40, concreteClass: 'B25', rebarGrade: 'A500C',
    });
    expect(rc.overReinforced).toBe(false);
    expect(rc.adoptedAreaMm2).toBeGreaterThan(500);
    expect(rc.suggestions.length).toBeGreaterThan(0);

    const over = calculateRcFlexuralRebar({
      momentKNM: 600, widthMm: 200, heightMm: 300, coverMm: 40, concreteClass: 'B15', rebarGrade: 'A500C',
    });
    expect(over.overReinforced).toBe(true);
    expect(over.warnings.some(w => w.includes('αR'))).toBe(true);
  });

  it('computes exact Ix, Iy, WxMin for custom polygon sections including hollow boxes', () => {
    // Outer 0.4 x 0.6 m, inner hole 0.2 x 0.4 m centered at (0.2, 0.3)
    const sec = calculateSectionSecondMoments({
      regions: [{
        outer: { points: [{ x: 0, y: 0 }, { x: 0.4, y: 0 }, { x: 0.4, y: 0.6 }, { x: 0, y: 0.6 }] },
        holes: [{ points: [{ x: 0.1, y: 0.1 }, { x: 0.3, y: 0.1 }, { x: 0.3, y: 0.5 }, { x: 0.1, y: 0.5 }] }],
      }],
    });
    // Ix = (0.4*0.6^3 - 0.2*0.4^3)/12 = (0.0864 - 0.0128)/12 = 0.0736/12 = 0.006133333 m4
    expect(sec.ixM4).toBeCloseTo(0.0736 / 12, 8);
    expect(sec.wxMinM3).toBeCloseTo((0.0736 / 12) / 0.3, 8);
  });
});
