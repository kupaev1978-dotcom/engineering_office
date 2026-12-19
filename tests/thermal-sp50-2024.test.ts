import { describe, expect, it } from 'vitest';
import {
  calculateSp50MoistureSection8,
  calculateSp50_2024RequiredR,
  calculateWallThermalSp50,
  deriveSp50MoistureClimateFromCity,
  determineThermalOperatingMode,
  SP131_2025_CITIES,
  SP50_THERMAL_MATERIALS,
} from '../src/core/field/buildingModules';

describe('Thermal calculation upgrade (SP 50.13330.2024 & SP 131.13330.2025)', () => {
  it('provides expanded SP 131.13330.2025 catalog (97 cities, 12-month temp & vapor) and 69 materials', () => {
    expect(SP131_2025_CITIES.length).toBeGreaterThanOrEqual(95);
    expect(SP50_THERMAL_MATERIALS.length).toBeGreaterThanOrEqual(65);

    const uniqueIds = new Set(SP131_2025_CITIES.map(c => c.id));
    expect(uniqueIds.size).toBe(SP131_2025_CITIES.length);

    const uniqueMaterialIds = new Set(SP50_THERMAL_MATERIALS.map(m => m.id));
    expect(uniqueMaterialIds.size).toBe(SP50_THERMAL_MATERIALS.length);
    for (const m of SP50_THERMAL_MATERIALS) {
      expect(m.densityKgM3).toBeGreaterThan(0);
      expect(m.lambdaA).toBeGreaterThan(0);
      expect(m.lambdaB).toBeGreaterThan(0);
      expect(m.muMgMhPa).toBeGreaterThan(0);
      expect(m.defaultThicknessMm).toBeGreaterThan(0);
    }
    // Проверка новых материалов каталога (графитизированный ППС, пробка, гипсовая штукатурка, диффузионная мембрана)
    expect(SP50_THERMAL_MATERIALS.find(m => m.id === 'eps-graphite')?.lambdaA).toBe(0.032);
    expect(SP50_THERMAL_MATERIALS.find(m => m.id === 'cork-board-150')?.lambdaB).toBe(0.046);
    expect(SP50_THERMAL_MATERIALS.find(m => m.id === 'plaster-gypsum')?.lambdaB).toBe(0.25);
    expect(SP50_THERMAL_MATERIALS.find(m => m.id === 'diffusion-membrane')?.vaporResistanceRvp).toBe(0.05);

    for (const c of SP131_2025_CITIES) {
      expect(c.monthlyTempC.length).toBe(12);
      expect(c.monthlyVaporHPa.length).toBe(12);
      expect(c.annualVaporHPa).toBeGreaterThan(0);
    }

    const msk = SP131_2025_CITIES.find(c => c.id === 'msk')!;
    const ekb = SP131_2025_CITIES.find(c => c.id === 'ekb')!;
    const arh = SP131_2025_CITIES.find(c => c.id === 'arh')!;
    const aer = SP131_2025_CITIES.find(c => c.id === 'aer')!;
    const krr = SP131_2025_CITIES.find(c => c.id === 'krr')!;
    const kgd = SP131_2025_CITIES.find(c => c.id === 'kgd')!;

    expect(msk.t5_092C).toBe(-23);
    expect(msk.zOt8Days).toBe(202);
    expect(msk.tOt8C).toBe(-1.7);
    expect(ekb.t5_092C).toBe(-30);
    expect(arh.t5_092C).toBe(-33);
    expect(arh.zOt8Days).toBe(245);
    expect(arh.tOt8C).toBe(-4.1);
    expect(arh.humidityZone).toBe('wet');
    expect(aer.humidityZone).toBe('wet');
    expect(kgd.humidityZone).toBe('normal');
    expect(krr.humidityZoneNote).toBeDefined();

    const xps = SP50_THERMAL_MATERIALS.find(m => m.id === 'xps')!;
    expect(xps.lambdaA).toBe(0.034);
    expect(xps.lambdaB).toBe(0.035);
    expect(xps.muMgMhPa).toBe(0.005);
  });

  it('computes GSOP, Table 3 formulas & node interpolation for cat2/cat3 roofs/slabs, and mode A/B', () => {
    const msk = SP131_2025_CITIES.find(c => c.id === 'msk')!;
    const reqWallCat1 = calculateSp50_2024RequiredR({
      buildingCategory: 'cat1-residential',
      enclosureType: 'wall',
      tempInsideC: 20,
      tOtC: msk.tOt8C,
      zOtDays: msk.zOt8Days,
      mpFactor: 1.0,
    });
    expect(reqWallCat1.calculationMethod).toBe('formula');
    expect(reqWallCat1.gsop).toBe(Math.round((20 - (-1.7)) * 202)); // 4383
    expect(reqWallCat1.rBaseRequired).toBeCloseTo(0.00035 * 4383.4 + 1.4, 2); // ~2.93

    // Table 3 cat2/cat3 roofs & slabs use linear interpolation between GSOP nodes [1000..12000]
    const reqRoofCat2 = calculateSp50_2024RequiredR({
      buildingCategory: 'cat2-public',
      enclosureType: 'roof',
      tempInsideC: 20,
      tOtC: msk.tOt8C,
      zOtDays: msk.zOt8Days,
      mpFactor: 0.8, // clamped to 1.0 per SP 50.13330.2024 s.5.2
    });
    expect(reqRoofCat2.calculationMethod).toBe('table-interpolation');
    expect(reqRoofCat2.outOfTableRange).toBe(false);
    expect(reqRoofCat2.mpMinAllowed).toBe(1.0);
    expect(reqRoofCat2.mpFactorApplied).toBe(1.0);
    // At GSOP=4383.4 between 4000 (2.8) and 6000 (3.4) => 2.8 + (383.4/2000)*0.6 = 2.915 => 2.92
    expect(reqRoofCat2.rBaseRequired).toBeCloseTo(2.92, 2);

    const reqHighGsop = calculateSp50_2024RequiredR({
      buildingCategory: 'cat3-industrial',
      enclosureType: 'slab-basement',
      tempInsideC: 20,
      tOtC: -20,
      zOtDays: 320, // GSOP = 12800 > 12000
    });
    expect(reqHighGsop.calculationMethod).toBe('table-interpolation');
    expect(reqHighGsop.outOfTableRange).toBe(true);
    expect(reqHighGsop.rBaseRequired).toBe(3.8);

    const opNorm = determineThermalOperatingMode(20, 55, 'normal');
    expect(opNorm.roomRegime).toBe('normal');
    expect(opNorm.operatingCondition).toBe('B');

    const opDry = determineThermalOperatingMode(20, 40, 'normal');
    expect(opDry.roomRegime).toBe('dry');
    expect(opDry.operatingCondition).toBe('A');
  });

  it('tracks temperature profile t(x), dew point coordinate inside wall, and detects vapor condensation trap', () => {
    const rc = SP50_THERMAL_MATERIALS.find(m => m.id === 'rc-concrete')!;
    const gazo = SP50_THERMAL_MATERIALS.find(m => m.id === 'aerated-d500')!;
    const wool = SP50_THERMAL_MATERIALS.find(m => m.id === 'mineral-wool-facade')!;
    const barrier = SP50_THERMAL_MATERIALS.find(m => m.id === 'vapor-barrier')!;

    // Reinforced concrete 200 mm + mineral wool 150 mm using B-condition lambdas
    const rcWall = calculateWallThermalSp50({
      layers: [
        { name: rc.name, thicknessMm: 200, lambdaWMK: rc.lambdaB, muMgMhPa: rc.muMgMhPa, hatch: rc.hatch },
        { name: wool.name, thicknessMm: 150, lambdaWMK: wool.lambdaB, muMgMhPa: wool.muMgMhPa, hatch: wool.hatch },
      ],
      tempInsideC: 20,
      tempOutsideC: -23,
      relHumidityInsidePct: 55,
      relHumidityOutsidePct: 82,
      requiredRM2KW: 2.93,
    });
    expect(rcWall.passesR).toBe(true);
    expect(rcWall.dewPointPositionMm).not.toBeNull();
    expect(rcWall.dewPointLayerName).toBe(wool.name);
    expect(rcWall.condensationZoneMm).toBeNull();

    // Gas-concrete 300 mm + mineral wool 100 mm
    const gazoWall = calculateWallThermalSp50({
      layers: [
        { name: gazo.name, thicknessMm: 300, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, hatch: gazo.hatch },
        { name: wool.name, thicknessMm: 100, lambdaWMK: wool.lambdaB, muMgMhPa: wool.muMgMhPa, hatch: wool.hatch },
      ],
      tempInsideC: 20,
      tempOutsideC: -23,
      relHumidityInsidePct: 55,
      relHumidityOutsidePct: 82,
      requiredRM2KW: 2.93,
    });
    expect(gazoWall.passesR).toBe(true);
    expect(gazoWall.dewPointLayerName).toBe(gazo.name);
    expect(gazoWall.condensationZoneMm).toBeNull();

    // Improper assembly: outer vapor barrier traps moisture inside mineral wool at cold temperatures
    const badWall = calculateWallThermalSp50({
      layers: [
        { name: gazo.name, thicknessMm: 200, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa },
        { name: wool.name, thicknessMm: 150, lambdaWMK: wool.lambdaB, muMgMhPa: wool.muMgMhPa },
        { name: barrier.name, thicknessMm: 2, lambdaWMK: barrier.lambdaB, muMgMhPa: barrier.muMgMhPa },
      ],
      tempInsideC: 20,
      tempOutsideC: -23,
      relHumidityInsidePct: 55,
      relHumidityOutsidePct: 82,
      requiredRM2KW: 2.93,
    });
    expect(badWall.condensationZoneMm).not.toBeNull();
  });

  it('evaluates Section 8 annual moisture balance (R_p1, R_p2, attic R_p, z0=0 cities)', () => {
    const msk = SP131_2025_CITIES.find(c => c.id === 'msk')!;
    const aer = SP131_2025_CITIES.find(c => c.id === 'aer')!;
    const mskClimate = deriveSp50MoistureClimateFromCity(msk);
    const aerClimate = deriveSp50MoistureClimateFromCity(aer);

    expect(mskClimate.z0Days).toBe(151); // I, II, III, XI, XII < 0 °C => 31+28+31+30+31 = 151
    expect(mskClimate.eYearAvgPa).toBeCloseTo(830, 0);
    expect(aerClimate.z0Days).toBe(0); // Sochi has no month < 0 °C

    const plaster = SP50_THERMAL_MATERIALS.find(m => m.id === 'plaster-lime')!;
    const gazo = SP50_THERMAL_MATERIALS.find(m => m.id === 'aerated-d500')!;
    const wool = SP50_THERMAL_MATERIALS.find(m => m.id === 'mineral-wool-facade')!;
    const xps = SP50_THERMAL_MATERIALS.find(m => m.id === 'xps')!;
    const barrier = SP50_THERMAL_MATERIALS.find(m => m.id === 'vapor-barrier')!;

    // Well-vapor-permeable outer mineral wool passes Section 8 moisture balance
    const okWall = calculateWallThermalSp50({
      layers: [
        { name: plaster.name, thicknessMm: 20, lambdaWMK: plaster.lambdaB, muMgMhPa: plaster.muMgMhPa, densityKgM3: plaster.densityKgM3, deltaWMaxPct: plaster.deltaWMaxPct, hatch: plaster.hatch, materialId: plaster.id },
        { name: gazo.name, thicknessMm: 300, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, densityKgM3: gazo.densityKgM3, deltaWMaxPct: gazo.deltaWMaxPct, hatch: gazo.hatch, materialId: gazo.id },
        { name: wool.name, thicknessMm: 100, lambdaWMK: wool.lambdaB, muMgMhPa: wool.muMgMhPa, densityKgM3: wool.densityKgM3, deltaWMaxPct: wool.deltaWMaxPct, hatch: wool.hatch, materialId: wool.id },
      ],
      tempInsideC: 20,
      tempOutsideC: msk.t5_092C,
      relHumidityInsidePct: 55,
      relHumidityOutsidePct: msk.phiColdMonthPct,
      requiredRM2KW: 2.93,
      moistureClimate: mskClimate,
    });
    expect(okWall.moistureSection8?.applicable).toBe(true);
    expect(okWall.moistureSection8?.passesMoistureProtection).toBe(true);

    // Outer vapor barrier over mineral wool in Moscow fails Section 8 (R_p = 3.04 < R_p^req = 16.36)
    const outerBarrierFail = calculateSp50MoistureSection8({
      layers: [
        { name: gazo.name, thicknessMm: 300, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, densityKgM3: gazo.densityKgM3, deltaWMaxPct: gazo.deltaWMaxPct, hatch: gazo.hatch, materialId: gazo.id },
        { name: wool.name, thicknessMm: 100, lambdaWMK: wool.lambdaB, muMgMhPa: wool.muMgMhPa, densityKgM3: wool.densityKgM3, deltaWMaxPct: wool.deltaWMaxPct, hatch: wool.hatch, materialId: wool.id },
        { name: barrier.name, thicknessMm: barrier.defaultThicknessMm, lambdaWMK: barrier.lambdaB, muMgMhPa: barrier.muMgMhPa, densityKgM3: barrier.densityKgM3, deltaWMaxPct: barrier.deltaWMaxPct, vaporResistanceRvp: barrier.vaporResistanceRvp, hatch: barrier.hatch, materialId: barrier.id },
      ],
      tempInsideC: 20,
      relHumidityInsidePct: 55,
      climate: mskClimate,
    });
    expect(outerBarrierFail.applicable).toBe(true);
    expect(outerBarrierFail.passesMoistureProtection).toBe(false);

    // Cold Yakutsk climate with thin 50 mm outer XPS over D500 triggers moisture accumulation unless inner vapor barrier is present
    const yks = SP131_2025_CITIES.find(c => c.id === 'yks')!;
    const yksClimate = deriveSp50MoistureClimateFromCity(yks);
    const xpsNoBarrier = calculateSp50MoistureSection8({
      layers: [
        { name: gazo.name, thicknessMm: 300, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, densityKgM3: gazo.densityKgM3, deltaWMaxPct: gazo.deltaWMaxPct, hatch: gazo.hatch, materialId: gazo.id },
        { name: xps.name, thicknessMm: 50, lambdaWMK: xps.lambdaB, muMgMhPa: xps.muMgMhPa, densityKgM3: xps.densityKgM3, deltaWMaxPct: xps.deltaWMaxPct, hatch: xps.hatch, materialId: xps.id },
      ],
      tempInsideC: 20,
      relHumidityInsidePct: 55,
      climate: yksClimate,
    });
    expect(xpsNoBarrier.applicable).toBe(true);
    expect(xpsNoBarrier.passesMoistureProtection).toBe(false);

    // Adding inner PE vapor barrier satisfies R_p >= R_p^req
    const xpsWithBarrier = calculateSp50MoistureSection8({
      layers: [
        { name: barrier.name, thicknessMm: barrier.defaultThicknessMm, lambdaWMK: barrier.lambdaB, muMgMhPa: barrier.muMgMhPa, densityKgM3: barrier.densityKgM3, deltaWMaxPct: barrier.deltaWMaxPct, vaporResistanceRvp: barrier.vaporResistanceRvp, hatch: barrier.hatch, materialId: barrier.id },
        { name: gazo.name, thicknessMm: 300, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, densityKgM3: gazo.densityKgM3, deltaWMaxPct: gazo.deltaWMaxPct, hatch: gazo.hatch, materialId: gazo.id },
        { name: xps.name, thicknessMm: 50, lambdaWMK: xps.lambdaB, muMgMhPa: xps.muMgMhPa, densityKgM3: xps.densityKgM3, deltaWMaxPct: xps.deltaWMaxPct, hatch: xps.hatch, materialId: xps.id },
      ],
      tempInsideC: 20,
      relHumidityInsidePct: 55,
      climate: yksClimate,
    });
    expect(xpsWithBarrier.applicable).toBe(true);
    expect(xpsWithBarrier.rVaporToPlane).toBeGreaterThanOrEqual(7.3);
    expect(xpsWithBarrier.passesMoistureProtection).toBe(true);

    // Attic slab computes formula (8.6) R_atticRequired = 0.0012 * (e_in - e_neg)
    const atticRes = calculateSp50MoistureSection8({
      layers: [
        { name: gazo.name, thicknessMm: 200, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, densityKgM3: gazo.densityKgM3, deltaWMaxPct: gazo.deltaWMaxPct, hatch: gazo.hatch, materialId: gazo.id },
        { name: wool.name, thicknessMm: 150, lambdaWMK: wool.lambdaB, muMgMhPa: wool.muMgMhPa, densityKgM3: wool.densityKgM3, deltaWMaxPct: wool.deltaWMaxPct, hatch: wool.hatch, materialId: wool.id },
      ],
      tempInsideC: 20,
      relHumidityInsidePct: 55,
      alphaOutside: 12,
      enclosureType: 'slab-attic',
      climate: mskClimate,
    });
    expect(atticRes.rAtticRequired).not.toBeNull();
    expect(atticRes.rAtticRequired!).toBeCloseTo(0.0012 * (atticRes.eInPa - mskClimate.eNegAvgPa), 3);

    // z0=0 city (Sochi) does not fail Section 8
    const sochiRes = calculateSp50MoistureSection8({
      layers: [{ name: gazo.name, thicknessMm: 300, lambdaWMK: gazo.lambdaB, muMgMhPa: gazo.muMgMhPa, densityKgM3: gazo.densityKgM3, deltaWMaxPct: gazo.deltaWMaxPct }],
      tempInsideC: 20,
      relHumidityInsidePct: 55,
      climate: aerClimate,
    });
    expect(sochiRes.applicable).toBe(false);
    expect(sochiRes.passesMoistureProtection).toBe(true);
  });
});
