import { describe, expect, it } from 'vitest';
import {
  MASONRY_BRICK_GRADES,
  MASONRY_GROUP_LABELS,
  MASONRY_MATERIALS,
  MASONRY_MORTAR_GRADES,
  MASONRY_SHEAR_SECTION_LABELS,
  checkMasonryLintel,
  checkMasonryLocalCompression,
  checkMasonryPier,
  checkMasonryReinforcedCompression,
  checkMasonryShear,
  checkMasonryWallStability,
  masonryLongTermFactor,
  masonryMeshPercent,
  masonryPhi,
  masonrySqResistance,
  type MasonryGroup,
} from '../src/core/structural/masonryChecks';
import { runBatchCheck, summarizeBatchOutcomes, type BatchCheckInput } from '../src/core/structural/batchChecks';

describe('masonry checks SP 15', () => {
  it('computes slenderness, phi and compression capacity of a pier', () => {
    // Простенок 1200×380 мм из кирпича (α=1000), H=3.3 м с перекрытиями (l0=0.9H), M=0
    const res = checkMasonryPier({
      material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
      wallHeightM: 3.3, support: 'floor', axialForceKN: 420, momentKNM: 0,
    });
    expect(res.effectiveLengthM).toBeCloseTo(2.97, 3);
    expect(res.slenderness).toBeCloseTo(2970 / 380, 2);
    // φ по табл. 7.1 СП 15.13330.2020: α = 1000, λ_h = 7,816 → между 0,96 (λ=6) и 0,92 (λ=8)
    expect(res.phi).toBeCloseTo(0.9237, 3);
    expect(res.mg).toBeCloseTo(1, 3); // h = 380 мм ≥ 300 мм
    expect(res.capacityKN).toBeCloseTo(0.9237 * 1.5 * 1200 * 380 / 1000, 0); // ≈ 631,8 кН
    expect(res.utilization).toBeLessThan(1);
    expect(res.passes).toBe(true);
    expect(res.meshSuggestion).toBeNull();
    expect(res.steps.length).toBeGreaterThanOrEqual(4);
    expect(res.steps.every(s => Boolean(s.formula) && Boolean(s.result))).toBe(true);
    expect(res.steps.some(s => (s.clauseRef ?? '').includes('СП 15.13330.2020'))).toBe(true);
  });

  it('reduces capacity for eccentric compression and picks mesh reinforcement on failure', () => {
    const central = checkMasonryPier({
      material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
      wallHeightM: 3.3, support: 'floor', axialForceKN: 420, momentKNM: 0,
    });
    const eccentric = checkMasonryPier({
      material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
      wallHeightM: 3.3, support: 'floor', axialForceKN: 420, momentKNM: 25,
    });
    expect(eccentric.eccentricityMm).toBeCloseTo(25 * 1000 / 420, 3);
    expect(eccentric.eccentricityRatio).toBeCloseTo((25 * 1000 / 420) / 1200, 6);
    expect(eccentric.compressedAreaMm2).toBeLessThan(eccentric.areaMm2);
    expect(eccentric.omega).toBeGreaterThan(1);
    expect(eccentric.phi1).toBeGreaterThan(eccentric.phi); // φ₁ = (φ + φ_c)/2 при φ_c = 1
    expect(eccentric.capacityKN).toBeLessThan(central.capacityKN);
    expect(eccentric.steps.some(s => s.stepTitle.includes('Эксцентриситет'))).toBe(true);

    const failing = checkMasonryPier({
      material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
      wallHeightM: 3.3, support: 'floor', axialForceKN: 900, momentKNM: 25,
    });
    expect(failing.passes).toBe(false);
    expect(failing.utilization).toBeGreaterThan(1);
    expect(failing.requiredRMPa).not.toBeNull();
    expect(failing.requiredRMPa!).toBeGreaterThan(1.5);
    expect(failing.meshSuggestion).not.toBeNull();
    expect(failing.meshSuggestion!.rSkMPa + 1e-9).toBeGreaterThanOrEqual(failing.requiredRMPa!);
    expect(failing.meshSuggestion!.percentMu).toBeLessThanOrEqual((50 * 1.5) / 350 + 1e-9);
    expect(failing.steps.some(s => s.stepTitle === 'Подбор сетчатого армирования')).toBe(true);
  });

  it('applies mg = 0.85 for thin sections and throws on full tension', () => {
    const thin = checkMasonryPier({
      material: 'aerated', resistanceMPa: 1.0, widthMm: 1000, heightMm: 200,
      wallHeightM: 3.0, support: 'pinned', axialForceKN: 100, momentKNM: 0,
    });
    expect(thin.mg).toBeCloseTo(0.85, 3);
    expect(thin.warnings.some(w => w.includes('mg'))).toBe(true);
    expect(() => checkMasonryPier({
      material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
      wallHeightM: 3.3, support: 'floor', axialForceKN: 100, momentKNM: 80,
    })).toThrow(/Эксцентриситет/);
  });

  it('checks local compression under a support with psi and d coefficients', () => {
    const uniform = checkMasonryLocalCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5, loadKN: 50,
      bearingWidthMm: 250, bearingLengthMm: 190, loadPattern: 'uniform',
    });
    expect(uniform.psi).toBeCloseTo(1, 3);
    expect(uniform.dCoefficient).toBeCloseTo(1, 3);
    expect(uniform.areaMm2).toBeCloseTo(47500, 0);
    expect(uniform.capacityKN).toBeCloseTo(1.5 * 47500 / 1000, 1); // 71.25 кН
    expect(uniform.passes).toBe(true);

    const concentrated = checkMasonryLocalCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5, loadKN: 50,
      bearingWidthMm: 250, bearingLengthMm: 190, loadPattern: 'concentrated',
    });
    expect(concentrated.psi).toBeCloseTo(0.5, 3);
    expect(concentrated.dCoefficient).toBeCloseTo(1.25, 3);
    expect(concentrated.capacityKN).toBeCloseTo(0.5 * 1.25 * 1.5 * 47500 / 1000, 1); // 44.53 кН
    expect(concentrated.passes).toBe(false);
    expect(concentrated.steps.length).toBeGreaterThanOrEqual(4);
  });

  it('checks lintel bearing on masonry and warns about shallow support', () => {
    const ok = checkMasonryLintel({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      uniformLoadKNM: 14, spanM: 1.5, supportDepthMm: 150, wallThicknessMm: 250,
    });
    expect(ok.reactionKN).toBeCloseTo(14 * 1.5 / 2, 3); // 10.5 кН
    expect(ok.areaMm2).toBeCloseTo(37500, 0);
    expect(ok.capacityKN).toBeCloseTo(1.5 * 37500 / 1000, 1); // 56.25 кН
    expect(ok.passes).toBe(true);
    expect(ok.warnings.some(w => w.includes('120'))).toBe(false);

    const shallow = checkMasonryLintel({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      uniformLoadKNM: 14, spanM: 1.5, supportDepthMm: 100, wallThicknessMm: 250,
    });
    expect(shallow.warnings.some(w => w.includes('120'))).toBe(true);
    expect(shallow.passes).toBe(true);
  });

  it('interpolates phi and mesh percent, and keeps material catalog', () => {
    expect(Object.keys(MASONRY_MATERIALS).length).toBeGreaterThanOrEqual(4);
    expect(masonryPhi(1000, 0)).toBeCloseTo(1, 3);
    // табл. 7.1: α = 1000, λ = 4 и 6 → 1 и 0,96; λ = 20 — между 0,7 (18) и 0,61 (22)
    expect(masonryPhi(1000, 4)).toBeCloseTo(1, 3);
    expect(masonryPhi(1000, 6)).toBeCloseTo(0.96, 3);
    expect(masonryPhi(1000, 20)).toBeCloseTo(0.655, 3);
    expect(masonryPhi(500, 44)).toBeCloseTo(0.15, 3);
    const between = masonryPhi(1000, 11); // между λ = 10 (0,88) и 12 (0,84)
    expect(between).toBeLessThan(0.88);
    expect(between).toBeGreaterThan(0.84);
    // μ = 2·A_st·100/(C·S) по п. 7.31: Ø4, ячейка 100 мм, шаг 200 мм
    expect(masonryMeshPercent(4, 100, 200)).toBeCloseTo((2 * Math.PI * 16 / 4 * 100) / (100 * 200), 6);
    expect(masonryMeshPercent(4, 100, 200)).toBeCloseTo(0.1257, 4);
    expect(masonryLongTermFactor({ heightMm: 380 })).toBeCloseTo(1, 3);
    expect(masonryLongTermFactor({ heightMm: 200 })).toBeCloseTo(0.85, 3);
  });

  it('runs masonry batch check over elements with individual loads', () => {
    const base: BatchCheckInput = {
      kind: 'masonry',
      args: {
        material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
        wallHeightM: 3.3, support: 'floor', axialForceKN: 420, momentKNM: 0,
      },
    };
    const walls = [
      { id: 'w1', code: 'Ст-1', name: 'Стена 1', elementType: 'wall' },
      { id: 'w2', code: 'Ст-2', name: 'Стена 2', elementType: 'wall' },
    ];
    const outcomes = runBatchCheck(base, walls, { w1: 300, w2: 1200 });
    expect(outcomes).toHaveLength(2);
    expect(outcomes[0].passes).toBe(true);
    expect(outcomes[1].passes).toBe(false);
    expect(outcomes[0].steps.length).toBeGreaterThanOrEqual(4);
    expect(outcomes[0].headline).toContain('N_ult');
    const summary = summarizeBatchOutcomes(outcomes);
    expect(summary.failed.map(f => f.elementId)).toEqual(['w2']);
  });
});

describe('СП 15.13330.2020 · срез кладки и устойчивость стены', () => {
  it('даёт Rsq по табл. 6.11 и 6.12 и считает срез по формуле (7.14)', () => {
    // Марка раствора 50 → Rsq = 0,16 МПа; 25 → 0,11; 10 → 0,05
    expect(masonrySqResistance({ section: 'unbonded', mortarGrade: 50 })).toBeCloseTo(0.16, 6);
    expect(masonrySqResistance({ section: 'unbonded', mortarGrade: 25 })).toBeCloseTo(0.11, 6);
    expect(masonrySqResistance({ section: 'unbonded', mortarGrade: 10 })).toBeCloseTo(0.05, 6);
    // Перевязанное сечение по марке кирпича: 100 → 0,65; 75 → 0,55; 150 → 0,8
    expect(masonrySqResistance({ section: 'bonded', brickGrade: 100 })).toBeCloseTo(0.65, 6);
    expect(masonrySqResistance({ section: 'bonded', brickGrade: 75 })).toBeCloseTo(0.55, 6);
    expect(masonrySqResistance({ section: 'bonded', brickGrade: 150 })).toBeCloseTo(0.8, 6);

    const res = checkMasonryShear({
      material: 'brick-ceramic', widthMm: 1200, heightMm: 380,
      shearForceKN: 45, axialForceKN: 180, section: 'unbonded', mortarGrade: 50, hollow: true,
    });
    expect(res.resistanceSqMPa).toBeCloseTo(0.16, 6);
    expect(res.areaMm2).toBeCloseTo(456000, 0);
    // σ₀ = 0,9·N/A (N в кН → Н: 0,9·180·10³/456 000 = 0,355 МПа)
    expect(res.averageCompressionMPa).toBeCloseTo((0.9 * 180 * 1000) / 456000, 9);
    expect(res.compressionTermMPa).toBeCloseTo(0.8 * 0.5 * 0.7 * res.averageCompressionMPa, 9);
    expect(res.capacityKN).toBeCloseTo((0.16 + res.compressionTermMPa) * 456000 / 1000, 4); // ≈ 118,3 кН
    expect(res.utilization).toBeCloseTo(45 / res.capacityKN, 6);
    expect(res.passes).toBe(true);
    expect(res.steps).toHaveLength(5);
    expect(res.steps.some(s => (s.clauseRef ?? '').includes('табл. 6.11'))).toBe(true);
  });

  it('по перевязанному сечению не учитывает обжатие и берёт Rsq по табл. 6.12', () => {
    const bonded = checkMasonryShear({
      material: 'brick-ceramic', widthMm: 1000, heightMm: 380,
      shearForceKN: 120, axialForceKN: 300, section: 'bonded', brickGrade: 100,
    });
    expect(bonded.resistanceSqMPa).toBeCloseTo(0.65, 6);
    expect(bonded.compressionTermMPa).toBe(0);
    expect(bonded.capacityKN).toBeCloseTo(0.65 * 380000 / 1000, 4); // 247 кН
    expect(bonded.warnings.some(w => w.includes('нетто'))).toBe(true);

    const fail = checkMasonryShear({
      material: 'brick-ceramic', widthMm: 1000, heightMm: 380,
      shearForceKN: 260, section: 'bonded', brickGrade: 100,
    });
    expect(fail.passes).toBe(false);
    expect(fail.utilization).toBeGreaterThan(1);
  });

  it('при e₀ > 0,17h вводит в расчёт только сжатую часть сечения', () => {
    const outOfCore = checkMasonryShear({
      material: 'brick-ceramic', widthMm: 1200, heightMm: 380,
      shearForceKN: 20, axialForceKN: 200, momentKNM: 20, section: 'unbonded', mortarGrade: 25,
    });
    // e₀ = 100 мм > 0,17·380 = 64,6 мм
    expect(outOfCore.eccentricityMm).toBeCloseTo(100, 6);
    expect(outOfCore.areaMm2).toBeCloseTo(1200 * 380 * (1 - 2 * (100 / 380)), 3);
    expect(outOfCore.warnings.some(w => w.includes('0,17'))).toBe(true);
    expect(() => checkMasonryShear({
      material: 'brick-ceramic', widthMm: 1200, heightMm: 380,
      shearForceKN: 10, axialForceKN: 100, momentKNM: 30,
    })).toThrow(/Эксцентриситет/);
  });

  it('проверяет устойчивость стены в плоскости и из плоскости', () => {
    const res = checkMasonryWallStability({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      thicknessMm: 380, lengthMm: 1200, storeyHeightM: 3.3, freeLengthM: 4.5,
      support: 'floor', mortarGrade: 50, masonryGroup: 'I', openingsRatio: 0.8,
      axialForceKN: 420, momentInPlaneKNM: 18, momentOutOfPlaneKNM: 12,
    });
    expect(res.effectiveLengthM).toBeCloseTo(2.97, 3);
    expect(res.mg).toBeCloseTo(1, 3); // h = 380 мм
    // В плоскости: φ = 1 при λ = 2,48, φ_c = 1 → φ₁ = 1; ω = 1 + 42,86/1200
    expect(res.inPlanePhi).toBeCloseTo(1, 3);
    expect(res.inPlanePhi1).toBeCloseTo(1, 3);
    expect(res.inPlaneOmega).toBeCloseTo(1 + (18 * 1000 / 420) / 1200, 6);
    // Из плоскости: λ_h = 2970/380 = 7,82 → φ = 0,9237 при α = 1000
    expect(res.outOfPlanePhi).toBeCloseTo(0.9237, 3);
    // β = H/h = 8,68; для несущей стены k = A_п/A_b = 0,8 (табл. 9.4 п. 2), β_u = 25·0,8 = 20
    expect(res.slendernessRatio).toBeCloseTo(3300 / 380, 3);
    expect(res.baseSlendernessLimit).toBeCloseTo(25, 6);
    expect(res.slendernessLimit).toBeCloseTo(20, 6);
    expect(res.freeLengthLimitRatio).toBeCloseTo(24, 6);
    expect(res.outOfPlaneCapacityKN).toBeLessThan(res.inPlaneCapacityKN);
    expect(res.capacityKN).toBeCloseTo(res.outOfPlaneCapacityKN, 6);
    expect(res.passes).toBe(true);
    expect(res.steps.length).toBeGreaterThanOrEqual(5);
    expect(res.steps.some(s => (s.clauseRef ?? '').includes('9.20–9.24'))).toBe(true);
  });

  it('ловит превышение β = H/h и учитывает случайный эксцентриситет тонкой стены', () => {
    const slender = checkMasonryWallStability({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      thicknessMm: 120, lengthMm: 1000, storeyHeightM: 3.6, support: 'pinned',
      mortarGrade: 50, masonryGroup: 'I', axialForceKN: 80, momentOutOfPlaneKNM: 0,
    });
    // Несущая стена без проёмов и свободной длины: k = 1 (повышение за малую толщину — только для ненесущих)
    expect(slender.slendernessRatio).toBeCloseTo(30, 6);
    expect(slender.slendernessLimit).toBeCloseTo(25, 6);
    expect(slender.warnings.some(w => w.includes('случайный эксцентриситет'))).toBe(true);

    const tooSlender = checkMasonryWallStability({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      thicknessMm: 120, lengthMm: 1000, storeyHeightM: 6.0, support: 'pinned',
      mortarGrade: 10, masonryGroup: 'III', axialForceKN: 50,
    });
    // β = 50 при пределе 15 → геометрия не проходит
    expect(tooSlender.slendernessRatio).toBeCloseTo(50, 6);
    expect(tooSlender.slendernessLimit).toBeCloseTo(15, 6);
    expect(tooSlender.passes).toBe(false);
    expect(tooSlender.warnings.some(w => w.includes('предельное отношение β'))).toBe(true);

    // Ненесущая стена той же толщины получает k = 1,8 − (120 − 100)/150·0,6 = 1,72 (табл. 9.4 п. 1)
    const partition = checkMasonryWallStability({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      thicknessMm: 120, lengthMm: 1000, storeyHeightM: 3.6, support: 'pinned',
      mortarGrade: 50, masonryGroup: 'I', axialForceKN: 30, nonLoadBearing: true,
    });
    expect(partition.slendernessLimit).toBeCloseTo(25 * 1.72, 6);
  });

  it('считает армированную сетками кладку как несущую по п. 7.31–7.32', () => {
    const res = checkMasonryReinforcedCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      wireDiameterMm: 4, cellMm: 100, layerStepMm: 200, steelRsMPa: 263,
      voidRatioPercent: 8, mortarGrade: 50,
      widthMm: 1200, heightMm: 380, wallHeightM: 3.3, support: 'floor',
      axialForceKN: 420, momentKNM: 25,
    });
    const expectedMu = (2 * (Math.PI * 16 / 4) * 100) / (100 * 200);
    expect(res.percentMu).toBeCloseTo(expectedMu, 6);
    expect(res.meshLimitPercent).toBeCloseTo((50 * 1.5) / 263, 6);
    expect(res.voidsCoefficient).toBeCloseTo(2, 6);
    // R_skb = R + p·R_s·μ/100·(1 − 2e₀/y) ≤ 2R
    const e0 = (25 * 1000) / 420;
    const eccTerm = 1 - (2 * e0) / (1200 / 2);
    const rSkb = Math.min(3, 1.5 + (2 * 263 * expectedMu * eccTerm) / 100);
    expect(res.resistanceSkMPa).toBeCloseTo(rSkb, 6);
    expect(res.resistanceSkLimitMPa).toBeCloseTo(3, 6);
    // α_sk = α·R_u/R_sku
    expect(res.alphaElasticSk).toBeCloseTo(1000 * 3 / (3 + (2 * 263 * expectedMu) / 100), 3);
    expect(res.phi).toBeLessThan(masonryPhi(1000, 3300 * 0.9 / 380)); // α_sk < α
    expect(res.meshApplicable).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.steps.some(s => s.stepTitle === 'Процент сетчатого армирования')).toBe(true);
    expect(res.steps.some(s => (s.clauseRef ?? '').includes('7.31'))).toBe(true);
  });

  it('не применяет сетчатое армирование при больших эксцентриситетах и λ_h > 15', () => {
    const ecc = checkMasonryReinforcedCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      wireDiameterMm: 4, cellMm: 100, layerStepMm: 200, steelRsMPa: 263,
      widthMm: 1200, heightMm: 380, wallHeightM: 3.3, support: 'floor',
      axialForceKN: 200, momentKNM: 30, // e₀ = 150 мм < 0,17·1200 = 204 мм
    });
    expect(ecc.meshApplicable).toBe(true);

    const outOfCore = checkMasonryReinforcedCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      wireDiameterMm: 4, cellMm: 100, layerStepMm: 200, steelRsMPa: 263,
      widthMm: 1200, heightMm: 380, wallHeightM: 3.3, support: 'floor',
      axialForceKN: 200, momentKNM: 60, // e₀ = 300 мм > 0,17h
    });
    expect(outOfCore.meshApplicable).toBe(false);
    // Сетка не учитывается — сечение проверено как неармированное (R = 1,5 МПа)
    expect(outOfCore.resistanceSkMPa).toBeCloseTo(1.5, 6);
    expect(outOfCore.capacityKN).toBeGreaterThan(200);
    expect(outOfCore.passes).toBe(true);
    expect(outOfCore.warnings.some(w => w.includes('не применяется'))).toBe(true);
    expect(outOfCore.warnings.some(w => w.includes('не учтено'))).toBe(true);

    const slender = checkMasonryReinforcedCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      wireDiameterMm: 4, cellMm: 100, layerStepMm: 200, steelRsMPa: 263,
      widthMm: 1000, heightMm: 200, wallHeightM: 3.4, support: 'floor', // λ_h = 15,3
      axialForceKN: 120,
    });
    expect(slender.slenderness).toBeGreaterThan(15);
    expect(slender.meshApplicable).toBe(false);
    expect(slender.warnings.some(w => w.includes('λ_h > 15'))).toBe(true);

    const thin = checkMasonryReinforcedCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      wireDiameterMm: 3, cellMm: 150, layerStepMm: 300, steelRsMPa: 263,
      widthMm: 1200, heightMm: 380, wallHeightM: 3.3, support: 'floor',
      axialForceKN: 200,
    });
    expect(thin.percentMu).toBeLessThan(0.1);
    expect(thin.warnings.some(w => w.includes('менее 0,1 %'))).toBe(true);

    // Раствор ниже М50: по п. 7.31 сетка не учитывается — сечение проверяется как неармированное,
    // вердикт определяется несущей способностью, а не самим фактом неприменимости сетки.
    const lowMortar = checkMasonryReinforcedCompression({
      material: 'brick-ceramic', resistanceMPa: 1.5,
      wireDiameterMm: 4, cellMm: 100, layerStepMm: 200, steelRsMPa: 263,
      mortarGrade: 25,
      widthMm: 1200, heightMm: 380, wallHeightM: 3.3, support: 'floor',
      axialForceKN: 420, momentKNM: 25,
    });
    expect(lowMortar.meshApplicable).toBe(false);
    expect(lowMortar.resistanceSkMPa).toBeCloseTo(1.5, 6);
    expect(lowMortar.warnings.some(w => w.includes('М50'))).toBe(true);
    expect(lowMortar.warnings.some(w => w.includes('не учтено'))).toBe(true);
    expect(lowMortar.passes).toBe(lowMortar.utilization <= 1);
  });

  it('держит каталоги марок и групп кладки для выпадающих списков', () => {
    expect(MASONRY_MORTAR_GRADES).toEqual([50, 25, 10, 4, 0.2]);
    expect(MASONRY_BRICK_GRADES).toEqual([200, 150, 100, 75, 50, 35, 25, 15, 10]);
    expect(Object.keys(MASONRY_SHEAR_SECTION_LABELS)).toEqual(['unbonded', 'bonded']);
    expect(Object.keys(MASONRY_GROUP_LABELS)).toHaveLength(4);
    expect((Object.keys(MASONRY_GROUP_LABELS) as MasonryGroup[]).every(g => MASONRY_GROUP_LABELS[g].length > 10)).toBe(true);
  });
});
