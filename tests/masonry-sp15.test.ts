import { describe, expect, it } from 'vitest';
import {
  MASONRY_MATERIALS,
  checkMasonryLintel,
  checkMasonryLocalCompression,
  checkMasonryPier,
  masonryMeshPercent,
  masonryPhi,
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
    expect(res.phi).toBeCloseTo(1, 3);
    expect(res.capacityKN).toBeCloseTo(1.5 * 1200 * 380 / 1000, 1); // 684 кН
    expect(res.utilization).toBeLessThan(1);
    expect(res.passes).toBe(true);
    expect(res.meshSuggestion).toBeNull();
    expect(res.steps.length).toBeGreaterThanOrEqual(4);
    expect(res.steps.every(s => Boolean(s.formula) && Boolean(s.result))).toBe(true);
    expect(res.steps.some(s => s.clauseRef === 'СП 15.13330')).toBe(true);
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
    expect(eccentric.compressedAreaMm2).toBeLessThan(eccentric.areaMm2);
    expect(eccentric.omega).toBeGreaterThan(1);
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
    expect(masonryPhi(1000, 20)).toBeCloseTo(0.85, 3);
    expect(masonryPhi(500, 44)).toBeCloseTo(0.27, 3);
    const between = masonryPhi(1000, 11);
    expect(between).toBeLessThan(0.98);
    expect(between).toBeGreaterThan(0.96);
    expect(masonryMeshPercent(4, 100, 200, 380)).toBeCloseTo(0.3307, 3);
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
