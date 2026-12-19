import { describe, expect, it } from 'vitest';
import {
  calculateRebarAnchorageAndLap,
  calculateRebarCountSubstitution,
  calculateRebarSpacingSubstitution,
  getRebarSectionSpec,
} from '../src/core/field/rebar';
import {
  calculateConcreteOrder,
  calculateExcavationVolume,
  calculateFormworkPressure,
} from '../src/core/field/concreteEarth';
import {
  calculateSlingTension,
  calculateSlopeConversion,
  checkGeodeticTolerance,
} from '../src/core/field/riggingSurvey';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { validateSnapshot } from '../src/core/calculations/operations';

describe('field engineering calculators', () => {
  it('computes rebar section properties and equivalent spacing/count substitutions', () => {
    const d12 = getRebarSectionSpec(12);
    expect(d12.areaMm2).toBeCloseTo(113.097, 2);
    expect(d12.massKgPerM).toBeCloseTo(0.888, 3);

    // Ø12 @ 200 mm -> Ø16: req = 565.49 mm2/m, exact spacing = 201.06*1000/565.49 = 355.56 mm
    const spacingSub = calculateRebarSpacingSubstitution({
      fromDiameterMm: 12, fromSpacingMm: 200, toDiameterMm: 16, customSpacingMm: 300,
    });
    expect(spacingSub.actualAreaMm2PerM).toBeGreaterThan(spacingSub.requiredAreaMm2PerM);
    expect(spacingSub.warnings.some(w => w.includes('200 мм'))).toBe(true);

    // 4Ø16 (804.25 mm2) -> Ø12 (113.10 mm2) => ceil(804.25 / 113.10) = 8 bars
    const countSub = calculateRebarCountSubstitution({
      fromDiameterMm: 16, fromCount: 4, toDiameterMm: 12,
    });
    expect(countSub.selectedCount).toBe(8);
    expect(countSub.actualAreaMm2).toBeGreaterThanOrEqual(countSub.requiredAreaMm2);
  });

  it('calculates SP 63 rebar anchorage and lap lengths accurately', () => {
    // B25 (Rbt=1.05), A500C (Rs=435, eta1=2.5), d=16 (eta2=1.0)
    // Rbond = 2.5 * 1.0 * 1.05 = 2.625 MPa
    // l0,an = (435 * 16) / (4 * 2.625) = 662.857 mm
    // tension-50: l_lap = 1.2 * 662.857 = 795.43 mm -> rounded up to 800 mm
    const res = calculateRebarAnchorageAndLap({
      diameterMm: 16, concreteClass: 'B25', rebarGrade: 'A500C', condition: 'tension-50',
    });
    expect(res.rBondMPa).toBeCloseTo(2.625, 6);
    expect(res.baseAnchorageMm).toBeCloseTo(662.857, 2);
    expect(res.anchorageRoundedMm).toBe(670);
    expect(res.lapRoundedMm).toBe(800);

    // Smooth A240 in tension triggers warning
    const smooth = calculateRebarAnchorageAndLap({
      diameterMm: 10, concreteClass: 'B20', rebarGrade: 'A240', condition: 'tension-50',
    });
    expect(smooth.warnings.some(w => w.includes('А240'))).toBe(true);
  });

  it('calculates concrete order volume with voids, waste, and mixer trips', () => {
    // 10 * 10 * 0.2 = 20 m3, void = 1 m3 -> net = 19 m3, +5% = 19.95 m3, mixers 8 m3 -> 3 trips (8+8+3.95)
    const order = calculateConcreteOrder({
      shape: 'slab', lengthM: 10, widthM: 10, heightM: 0.2, voidVolumeM3: 1, wastePercent: 5, mixerCapacityM3: 8,
    });
    expect(order.netVolumeM3).toBeCloseTo(19, 6);
    expect(order.orderVolumeM3).toBeCloseTo(19.95, 6);
    expect(order.fullMixers).toBe(2);
    expect(order.totalTrips).toBe(3);
    expect(order.lastMixerVolumeM3).toBeCloseTo(3.95, 6);
  });

  it('caps formwork lateral pressure at hydrostatic gamma*H and handles SCC', () => {
    const normal = calculateFormworkPressure({ pourHeightM: 3, pourRateMPerHour: 2, concreteTempC: 20 });
    expect(normal.hydrostaticKPa).toBeCloseTo(75, 6);
    expect(normal.estimatedMaxKPa).toBeLessThanOrEqual(normal.hydrostaticKPa);

    const scc = calculateFormworkPressure({ pourHeightM: 4, pourRateMPerHour: 1, concreteTempC: 20, selfCompacting: true });
    expect(scc.estimatedMaxKPa).toBeCloseTo(100, 6);
  });

  it('calculates prismatoid excavation volume, haulage trips, and backfill', () => {
    // Bottom 10x10, depth 2, slope 0 -> exact box 200 m3; with slope m=0.5:
    // V = 10*10*2 + 0.5*4*(10+10) + (4/3)*0.25*8 = 200 + 40 + 2.66667 = 242.66667 m3
    const exc = calculateExcavationVolume({
      bottomLengthM: 10, bottomWidthM: 10, depthM: 2, slopeRatioM: 0.5, looseningFactor: 1.2, truckCapacityM3: 15, substructureVolumeM3: 42.6666667, compactionFactor: 1.1,
    });
    expect(exc.topLengthM).toBeCloseTo(12, 6);
    expect(exc.denseVolumeM3).toBeCloseTo(242.6667, 3);
    expect(exc.looseVolumeM3).toBeCloseTo(242.6666667 * 1.2, 3);
    expect(exc.backfillDenseM3).toBeCloseTo(200, 2);
  });

  it('calculates sling branch tension using 3 effective branches for 4-leg slings and warns >45 deg', () => {
    // m = 3 t -> Q = 29.41995 kN, 4 legs -> 3 active legs, alpha=60 deg -> cos60=0.5 -> S = Q/(3*0.5) = 19.6133 kN
    const res = calculateSlingTension({ massTons: 3, branchCount: 4, angleFromVerticalDeg: 60 });
    expect(res.effectiveBranches).toBe(3);
    expect(res.overloadFactor).toBeCloseTo(2, 6);
    expect(res.tensionPerBranchKN).toBeCloseTo(19.6133, 3);
    expect(res.warnings.some(w => w.includes('45°'))).toBe(true);
  });

  it('converts geodetic slopes and evaluates tolerances', () => {
    const s = calculateSlopeConversion({ mode: 'percent', value: 2, runLengthM: 10 });
    expect(s.permille).toBeCloseTo(20, 6);
    expect(s.riseMm).toBeCloseTo(200, 6);
    expect(s.ratioDenominator).toBeCloseTo(50, 6);

    const tol = checkGeodeticTolerance(-18, 15);
    expect(tol.withinTolerance).toBe(false);
    expect(tol.excessMm).toBeCloseTo(3, 6);
  });

  it('creates valid CalculationTask snapshots from field calculations', async () => {
    const rec = await createFieldCalculationRecord({
      projectId: 'p1',
      moduleId: 'field-rebar-lap',
      title: 'Нахлёст Ø16',
      inputs: [{ key: 'd', label: 'Диаметр', value: 16, unitId: 'mm' }],
      results: [{ key: 'lap', label: 'Нахлёст', value: 800, unitId: 'mm', precision: 0 }],
      warnings: ['Тестовое допущение'],
    });
    expect(rec.task.status).toBe('calculated');
    expect(validateSnapshot(rec.revision.snapshot)).toEqual([]);
  });
});
