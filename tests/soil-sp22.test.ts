import { describe, expect, it } from 'vitest';
import {
  alphaDistributionByTable,
  bearingCapacityFactors,
  calculateDesignResistanceR,
  soilWorkingConditions,
} from '../src/core/structural/soilFoundationSp22';
import { calculateSoilSettlement, checkStripFooting } from '../src/core/structural/loadsAndElements';
import { checkFootingBearing } from '../src/core/structural/normChecks';

const layersFull = [
  { name: 'Суглинок', thicknessM: 3, modulusMPa: 14, gammaKNM3: 18.5, phiDeg: 22, cohesionKPa: 12 },
  { name: 'Песок', thicknessM: 6, modulusMPa: 26, gammaKNM3: 19.5, phiDeg: 30, cohesionKPa: 2 },
];

describe('СП 22.13330 · коэффициент рассеивания α, осадка и расчётное сопротивление R', () => {
  it('α по таблице СП 22: узловые значения, интерполяция и монотонность', () => {
    expect(alphaDistributionByTable(0, 1)).toBeCloseTo(1, 9);
    expect(alphaDistributionByTable(0.8, 1)).toBeCloseTo(0.8, 3);
    expect(alphaDistributionByTable(1.2, 1)).toBeCloseTo(0.606, 3);
    expect(alphaDistributionByTable(2.0, 1)).toBeCloseTo(0.336, 3);
    expect(alphaDistributionByTable(0.4, 1.4)).toBeCloseTo(0.972, 3);
    expect(alphaDistributionByTable(1.2, 1.4)).toBeCloseTo(0.682, 3);
    expect(alphaDistributionByTable(0.4, 10)).toBeCloseTo(0.977, 3);
    expect(alphaDistributionByTable(0.8, 10)).toBeCloseTo(0.881, 3);
    expect(alphaDistributionByTable(4.8, 1)).toBeCloseTo(0.077, 3);
    // линейная интерполяция между узлами ξ = 0,4 (0,960) и 0,8 (0,800) при η = 1
    expect(alphaDistributionByTable(0.6, 1)).toBeCloseTo((0.96 + 0.8) / 2, 9);
    // монотонно убывает с глубиной
    let prev = 1;
    for (const xi of [0.2, 0.6, 1.0, 1.6, 2.4, 3.2, 4.4]) {
      const a = alphaDistributionByTable(xi, 1);
      expect(a).toBeLessThan(prev);
      prev = a;
    }
    // вытянутая подошва рассеивает напряжение медленнее, чем квадратная
    expect(alphaDistributionByTable(1.2, 10)).toBeGreaterThan(alphaDistributionByTable(1.2, 1));
    expect(() => alphaDistributionByTable(-0.1, 1)).toThrow('ξ = 2z/b');
    expect(() => alphaDistributionByTable(0.5, 0)).toThrow('η = l/b');
  });

  it('Mγ, Mq, Mc по приложению В и γc1/γc2 по табл. 5.4', () => {
    const zero = bearingCapacityFactors(0);
    expect(zero.mGamma).toBe(0);
    expect(zero.mQ).toBe(1);
    expect(zero.mC).toBeCloseTo(Math.PI, 9);

    const f24 = bearingCapacityFactors(24.333);
    expect(f24.mGamma).toBeCloseTo(0.74, 2);
    expect(f24.mQ).toBeCloseTo(3.95, 2);
    expect(f24.mC).toBeCloseTo(6.52, 2);

    const f30 = bearingCapacityFactors(30);
    expect(f30.mGamma).toBeCloseTo(1.15, 2);
    expect(f30.mQ).toBeCloseTo(5.59, 2);
    expect(f30.mC).toBeCloseTo(7.95, 2);

    const f45 = bearingCapacityFactors(45);
    expect(f45.mGamma).toBeCloseTo(3.66, 2);
    expect(f45.mQ).toBeCloseTo(15.64, 2);
    expect(f45.mC).toBeCloseTo(14.64, 2);

    const clamped = bearingCapacityFactors(60);
    expect(clamped.phiClampedHigh).toBe(true);
    expect(clamped.mQ).toBeCloseTo(15.64, 2);
    expect(() => bearingCapacityFactors(-1)).toThrow('φ_II');

    expect(soilWorkingConditions('silty-sand', 'rigid-lh4', 0.3)).toMatchObject({ gammaC1: 1.25, gammaC2: 1.0 });
    expect(soilWorkingConditions('coarse-sand', 'rigid-lh4', 0)).toMatchObject({ gammaC1: 1.4, gammaC2: 1.2 });
    expect(soilWorkingConditions('coarse-sand', 'rigid-lh1_5', 0)).toMatchObject({ gammaC2: 1.1 });
    expect(soilWorkingConditions('coarse-sand', 'flexible', 0)).toMatchObject({ gammaC2: 1.0 });
    expect(soilWorkingConditions('fine-sand', 'rigid-lh4', 0)).toMatchObject({ gammaC1: 1.3, gammaC2: 1.1 });
    expect(soilWorkingConditions('clay', 'flexible', 0.25)).toMatchObject({ gammaC1: 1.25 });
    expect(soilWorkingConditions('clay', 'flexible', 0.4)).toMatchObject({ gammaC1: 1.2 });
    expect(soilWorkingConditions('clay', 'flexible', 0.6)).toMatchObject({ gammaC1: 1.1 });
  });

  it('R по формуле (5.7): пример СП 22 (b = 20 м, осреднение по Z_R = 6 м)', () => {
    const r = calculateDesignResistanceR({
      widthBM: 20,
      depthM: 2,
      aboveBaseGammaKNM3: 17.425,
      soilKind: 'silty-sand',
      structureRigidity: 'flexible',
      strengthByTables: true,
      layers: [
        { name: 'ИГЭ-2', thicknessM: 2, gammaKNM3: 17.2, phiDeg: 31, cohesionKPa: 1 },
        { name: 'ИГЭ-3', thicknessM: 3, gammaKNM3: 17.85, phiDeg: 22, cohesionKPa: 8 },
        { name: 'ИГЭ-4', thicknessM: 1, gammaKNM3: 18.35, phiDeg: 18, cohesionKPa: 20 },
      ],
    });
    expect(r.zrM).toBeCloseTo(6, 9);
    expect(r.kz).toBeCloseTo(0.6, 9);
    expect(r.k).toBe(1.1);
    expect(r.gammaC1).toBe(1.25);
    expect(r.gammaC2).toBe(1);
    expect(r.averagedThicknessM).toBeCloseTo(6, 9);
    expect(r.averagedPhiDeg).toBeCloseTo(146 / 6, 6);
    expect(r.averagedCohesionKPa).toBeCloseTo(46 / 6, 6);
    expect(r.averagedGammaKNM3).toBeCloseTo(106.3 / 6, 6);
    expect(r.factors.mQ).toBeCloseTo(3.95, 2);
    expect(r.R).toBeCloseTo(
      (1.25 / 1.1) * (r.termGammaKPa + r.termDepthKPa + r.termBasementKPa + r.termCohesionKPa),
      9,
    );
    // Пример из базы знаний ЛИРА-САПР: ручной расчёт 392,0 кПа (с округлёнными Mγ, Mq, Mc — 392,015)
    expect(r.R).toBeGreaterThan(385);
    expect(r.R).toBeLessThan(395);
    expect(r.steps).toHaveLength(3);
    expect(r.warnings[0]).toContain('СП 22.13330.2016');
  });

  it('R: kz при b < 10 м, подвал, ширина подошвы и проверка исходных данных', () => {
    const layer = [{ name: 'Песок', thicknessM: 8, gammaKNM3: 18.5, phiDeg: 26, cohesionKPa: 3 }];
    const small = calculateDesignResistanceR({
      widthBM: 3, depthM: 1.5, aboveBaseGammaKNM3: 17.5, layers: layer, soilKind: 'fine-sand', strengthByTables: false,
    });
    expect(small.zrM).toBeCloseTo(1.5, 9);
    expect(small.kz).toBe(1);
    expect(small.k).toBe(1);
    expect(small.averagedThicknessM).toBeCloseTo(1.5, 9);

    const withBasement = calculateDesignResistanceR({
      widthBM: 3, depthM: 1.5, aboveBaseGammaKNM3: 17.5, layers: layer, soilKind: 'fine-sand', strengthByTables: false,
      basementWidthM: 10, basementDepthM: 3,
    });
    expect(withBasement.dbM).toBe(2);
    expect(withBasement.termBasementKPa).toBeGreaterThan(0);

    const wideBasement = calculateDesignResistanceR({
      widthBM: 3, depthM: 1.5, aboveBaseGammaKNM3: 17.5, layers: layer, soilKind: 'fine-sand', strengthByTables: false,
      basementWidthM: 25, basementDepthM: 3,
    });
    expect(wideBasement.dbM).toBe(0);
    expect(wideBasement.warnings.some(w => w.includes('Ширина подвала более 20 м'))).toBe(true);

    const noKind = calculateDesignResistanceR({
      widthBM: 3, depthM: 1.5, aboveBaseGammaKNM3: 17.5, layers: layer, strengthByTables: false,
    });
    expect(noKind.gammaC1).toBe(1);
    expect(noKind.gammaC2).toBe(1);
    expect(noKind.warnings.some(w => w.includes('Вид грунта под подошвой не задан'))).toBe(true);

    expect(() => calculateDesignResistanceR({
      widthBM: 3, depthM: 1.5, aboveBaseGammaKNM3: 17.5,
      layers: [{ name: 'Песок', thicknessM: 1, gammaKNM3: 18.5 }],
    })).toThrow('φ_II и c_II');

    const short = calculateDesignResistanceR({
      widthBM: 10, depthM: 1.5, aboveBaseGammaKNM3: 17.5,
      layers: [{ name: 'Песок', thicknessM: 2, gammaKNM3: 18.5, phiDeg: 26, cohesionKPa: 3 }],
    });
    expect(short.averagedThicknessM).toBeCloseTo(2, 9);
    expect(short.warnings.some(w => w.includes('осреднение выполнено по имеющимся слоям'))).toBe(true);
  });

  it('осадка: σ_zg,0 по γ′ выше подошвы и по слоям, R и сравнение с пределами', () => {
    const res = calculateSoilSettlement({
      pressureKPa: 180, depthM: 1.5, widthBM: 2.0, lengthLM: 2.4, layers: layersFull,
      aboveBaseGammaKNM3: 16.0, allowableSettlementMm: 100,
      soilKind: 'silty-sand', liquidityIndex: 0.3, structureRigidity: 'rigid-lh1_5', strengthByTables: true,
    });
    // σ_zg,0 = γ′·d = 16·1,5 = 24 кПа (без зашитых 18 кН/м³)
    expect(res.sigmaZg0KPa).toBeCloseTo(24, 9);
    expect(res.pNetKPa).toBeCloseTo(156, 9);
    expect(res.settlementMm).toBeGreaterThan(5);
    expect(res.settlementMm).toBeLessThan(80);
    expect(res.settlementPasses).toBe(true);
    expect(res.designResistanceR).not.toBeNull();
    expect((res.designResistanceR ?? 0)).toBeGreaterThan(0);
    expect(res.resistancePasses).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.steps.some(s => s.stepTitle.includes('Природное давление'))).toBe(true);
    expect(res.steps.some(s => s.stepTitle.includes('Коэффициент рассеивания α'))).toBe(true);
    expect(res.steps.some(s => s.stepTitle.includes('Расчётное сопротивление грунта основания R'))).toBe(true);
    expect(res.steps.some(s => s.stepTitle.includes('Сравнение осадки и давления'))).toBe(true);
    expect(res.warnings.some(w => w.includes('СП 22.13330.2016'))).toBe(true);
  });

  it('осадка: предельная осадка, отсутствие φ/c и учёт γ слоёв', () => {
    const light = calculateSoilSettlement({
      pressureKPa: 180, depthM: 1.5, widthBM: 2.0, lengthLM: 2.4,
      layers: layersFull.map(l => ({ ...l, gammaKNM3: 12 })),
      aboveBaseGammaKNM3: 12, allowableSettlementMm: 100,
    });
    const heavy = calculateSoilSettlement({
      pressureKPa: 180, depthM: 1.5, widthBM: 2.0, lengthLM: 2.4, layers: layersFull,
      aboveBaseGammaKNM3: 16.0, allowableSettlementMm: 100,
    });
    // меньший удельный вес → меньше σ_zg,0 и p_0 больше → осадка больше
    expect(light.sigmaZg0KPa).toBeCloseTo(18, 9);
    expect(light.settlementMm).toBeGreaterThan(heavy.settlementMm);

    const strict = calculateSoilSettlement({
      pressureKPa: 180, depthM: 1.5, widthBM: 2.0, lengthLM: 2.4, layers: layersFull,
      aboveBaseGammaKNM3: 16.0, allowableSettlementMm: 5,
      soilKind: 'silty-sand', strengthByTables: true,
    });
    expect(strict.settlementPasses).toBe(false);
    expect(strict.passes).toBe(false);
    expect(strict.warnings.some(w => w.includes('Осадка превышает предел'))).toBe(true);

    const noStrength = calculateSoilSettlement({
      pressureKPa: 180, depthM: 1.5, widthBM: 2.0, lengthLM: 2.4,
      layers: [
        { name: 'Суглинок', thicknessM: 3, modulusMPa: 14, gammaKNM3: 18.5 },
        { name: 'Песок', thicknessM: 6, modulusMPa: 26, gammaKNM3: 19.5 },
      ],
    });
    expect(noStrength.designResistanceR).toBeNull();
    expect(noStrength.resistancePasses).toBeNull();
    expect(noStrength.passes).toBe(noStrength.settlementPasses);
    expect(noStrength.warnings.some(w => w.includes('R не рассчитано'))).toBe(true);
    // по умолчанию γ′ выше подошвы берётся по первому слою
    expect(noStrength.sigmaZg0KPa).toBeCloseTo(18.5 * 1.5, 9);
  });

  it('подошва и лента: R по формуле (5.7) как альтернатива ручному вводу', () => {
    const layers = [{ name: 'Суглинок', thicknessM: 6, gammaKNM3: 18.5, phiDeg: 22, cohesionKPa: 12 }];
    const auto = checkFootingBearing({
      verticalLoadKN: 600, momentXKNM: 50, momentYKNM: 0, widthBM: 2.0, lengthLM: 2.0, depthM: 1.5,
      autoResistance: { layers, aboveBaseGammaKNM3: 17.5, soilKind: 'silty-sand', strengthByTables: false },
    });
    expect(auto.resistanceSource).toBe('sp22');
    expect(auto.soilResistanceKPa).toBeGreaterThan(0);
    expect(auto.edgeLimitKPa).toBeCloseTo(1.2 * auto.soilResistanceKPa, 9);
    expect(auto.steps.some(s => s.stepTitle.includes('Расчётное сопротивление грунта основания R'))).toBe(true);
    expect(auto.warnings.some(w => w.includes('принято вручную'))).toBe(false);

    const manual = checkFootingBearing({
      verticalLoadKN: 600, momentXKNM: 50, momentYKNM: 0, widthBM: 2.0, lengthLM: 2.0, depthM: 1.5,
      soilResistanceKPa: 220,
    });
    expect(manual.resistanceSource).toBe('manual');
    expect(manual.soilResistanceKPa).toBe(220);
    expect(manual.warnings.some(w => w.includes('принято вручную'))).toBe(true);

    const stripAuto = checkStripFooting({
      linearLoadKNPerM: 220, momentKNMPerM: 8, wallThicknessM: 0.3, footingWidthBM: 1.4,
      footingHeightMm: 400, embedmentDepthM: 1.5,
      autoResistance: { layers, aboveBaseGammaKNM3: 17.5, soilKind: 'silty-sand', strengthByTables: false },
    });
    expect(stripAuto.resistanceSource).toBe('sp22');
    expect(stripAuto.soilResistanceKPa).toBeGreaterThan(0);
    expect(stripAuto.steps.some(s => s.stepTitle.includes('Расчётное сопротивление грунта основания R'))).toBe(true);

    expect(() => checkFootingBearing({
      verticalLoadKN: 600, momentXKNM: 50, momentYKNM: 0, widthBM: 2.0, lengthLM: 2.0, depthM: 1.5,
    })).toThrow('Расчётное сопротивление грунта R, кПа');
  });
});
