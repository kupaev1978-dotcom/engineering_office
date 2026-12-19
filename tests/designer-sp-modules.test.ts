import { describe, expect, it } from 'vitest';
import {
  calculateSnowWindAndFloorLoads,
  calculateSoilSettlement,
  checkBoltedConnection,
  checkFilletWeld,
  checkPileFoundation,
  checkRcColumnEccentric,
  checkRcSlabTwoWay,
  checkRetainingWall,
  checkSteelColumnBase,
} from '../src/core/structural/loadsAndElements';

describe('Designer SP 20 / 63 / 16 / 22 / 24 extended checks', () => {
  it('computes snow, wind, and cumulative floor loads on column', () => {
    const res = calculateSnowWindAndFloorLoads({
      snowSgKPa: 1.5, snowMu: 1.0, windW0KPa: 0.3, windKHeight: 1.0, windAeroC: 1.4,
      slabThicknessMm: 200, floorFinishKPa: 1.5, liveFloorKPa: 2.0, floorCount: 4, tributaryAreaM2: 36,
    });
    expect(res.snowDesignKPa).toBeCloseTo(2.1, 4);
    expect(res.windDesignKPa).toBeCloseTo(0.588, 4);
    expect(res.totalColumnForceKN).toBeGreaterThan(1000);
    expect(res.steps.length).toBeGreaterThanOrEqual(3);
  });

  it('designs two-way RC slab and eccentrically loaded RC column', () => {
    const slab = checkRcSlabTwoWay({
      spanXM: 4.5, spanYM: 6.0, thicknessMm: 200, coverMm: 30,
      designLoadKPa: 11, supportMode: 'four-sides', concreteClass: 'B25', rebarGrade: 'A500C',
    });
    expect(slab.mxKNMPerM).toBeGreaterThan(slab.myKNMPerM);
    expect(slab.asxMm2PerM).toBeGreaterThan(200);
    expect(slab.passesDeflection).toBe(true);

    const col = checkRcColumnEccentric({
      axialForceKN: 1200, momentKNM: 80, widthMm: 400, heightMm: 400,
      effectiveLengthM: 4.0, coverMm: 40, concreteClass: 'B25', rebarGrade: 'A500C', providedTotalAsMm2: 3000,
    });
    expect(col.eta).toBeGreaterThan(1);
    expect(col.passes).toBe(true);
  });

  it('verifies steel bolted, fillet weld, and column base plate joints', () => {
    const bolts = checkBoltedConnection({
      shearForceKN: 160, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
      sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400,
    });
    expect(bolts.passes).toBe(true);

    const weld = checkFilletWeld({ forceKN: 200, legKfMm: 8, weldLengthMm: 300, rwfMPa: 180, rwzMPa: 170 });
    expect(weld.passes).toBe(true);

    const basePass = checkSteelColumnBase({
      axialForceKN: 800, momentKNM: 40, plateWidthBMm: 400, plateLengthLMm: 450,
      plateThicknessMm: 32, cantileverMm: 100, concreteBearingRblocMPa: 14.5, steelRyMPa: 240,
    });
    expect(basePass.passes).toBe(true);

    const baseThin = checkSteelColumnBase({
      axialForceKN: 800, momentKNM: 40, plateWidthBMm: 400, plateLengthLMm: 450,
      plateThicknessMm: 24, cantileverMm: 100, concreteBearingRblocMPa: 14.5, steelRyMPa: 240,
    });
    expect(baseThin.platePasses).toBe(false);
  });

  it('evaluates layered soil settlement, pile group capacity, and retaining wall stability', () => {
    const set = calculateSoilSettlement({
      pressureKPa: 180, depthM: 1.5, widthBM: 2.0, lengthLM: 2.4,
      layers: [
        { name: 'Суглинок', thicknessM: 3.0, modulusMPa: 14, gammaKNM3: 18.5 },
        { name: 'Песок', thicknessM: 6.0, modulusMPa: 26, gammaKNM3: 19.5 },
      ],
    });
    expect(set.settlementMm).toBeGreaterThan(5);
    expect(set.settlementMm).toBeLessThan(80);

    const pile = checkPileFoundation({
      pileSideMm: 300, pileLengthM: 9, tipResistanceR_KPa: 3200, avgShaftFrictionF_KPa: 38,
      pileCount: 4, verticalLoadKN: 1400, momentXKNM: 100, maxRowOffsetM: 0.5, sumX2M2: 1.0,
    });
    expect(pile.fdKN).toBeCloseTo(288 + 410.4, 1);
    expect(pile.passes).toBe(true);

    const wall = checkRetainingWall({
      heightM: 3.0, baseWidthBM: 2.2, wallWeightKNPerM: 140,
      soilFrictionPhiDeg: 30, soilDensityKNM3: 18, surchargeQKPa: 5, baseFrictionMu: 0.5,
    });
    expect(wall.ka).toBeCloseTo(1 / 3, 2);
    expect(wall.passes).toBe(true);
  });
});
