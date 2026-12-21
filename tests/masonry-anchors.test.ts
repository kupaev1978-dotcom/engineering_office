import { describe, expect, it } from 'vitest';
import {
  MASONRY_ANCHOR_KINDS,
  MASONRY_ANCHOR_STEELS,
  checkMasonryAnchor,
} from '../src/core/structural/masonryAnchors';

const base = {
  material: 'brick-ceramic' as const,
  resistanceMPa: 1.5,
  anchorKind: 'chemical' as const,
  steel: '5.8' as const,
  diameterMm: 12,
  embedmentMm: 100,
  wallThicknessMm: 380,
  anchorCount: 2,
  spacingMm: 200,
  edgeDistanceMm: 250,
  tensionKN: 12,
  shearKN: 6,
  eccentricityMm: 50,
  washerDiameterMm: 40,
};

describe('СП 15.13330 · анкеровка в кирпичную и газобетонную кладку', () => {
  it('химический анкер Ø12 h_ef=100 в кирпичную кладку: расчёт вырыва, сдвига и геометрии', () => {
    const res = checkMasonryAnchor(base);
    // A_s ≈ 0,78·π·12²/4 = 88,2 мм²
    expect(res.steelAreaMm2).toBeCloseTo(0.78 * Math.PI * 144 / 4, 6);
    // R_t = 0,06·1,5 = 0,09 МПа; радиус конуса вырыва = 100·tg30° + 6 = 63,7 мм
    const coneR = 100 * Math.tan(Math.PI / 6) + 6;
    expect(res.pulloutCapacityKN).toBeCloseTo((0.09 * Math.PI * coneR * coneR * 2) / 1000, 6);
    expect(res.pulloutCapacityKN).toBeGreaterThan(2);
    expect(res.steelTensionCapacityKN).toBeCloseTo((225 * res.steelAreaMm2 * 2) / 1000, 6);
    // Сдвиг: выкол призмы кладки (R_sq = 0,135 МПа, радиус 1,5·h_ef = 150 мм) — меньше стали
    const pryArea = Math.PI * 150 * 150 * 2;
    expect(res.shearCapacityMasonryKN).toBeCloseTo((0.135 * pryArea) / 1000, 6);
    expect(res.shearCapacityKN).toBe(Math.min(res.shearCapacitySteelKN, res.shearCapacityMasonryKN));
    expect(res.maxTensionPerAnchorKN).toBeCloseTo(6 + 3, 6); // 12/2 + (12·50/1000)·1000/((2−1)·200)
    expect(res.maxShearPerAnchorKN).toBeCloseTo(3, 6);
    // Минимальные требования: h_ef ≥ 8d = 96 мм; c ≥ 1,5·100 = 150 мм; s ≥ 3d = 36, но не менее 50 мм
    expect(res.minEmbedmentMm).toBe(96);
    expect(res.minEdgeDistanceMm).toBe(150);
    expect(res.minSpacingMm).toBe(50);
    expect(res.embedmentPasses).toBe(true);
    expect(res.edgePasses).toBe(true);
    expect(res.spacingPasses).toBe(true);
    expect(res.steps).toHaveLength(9);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    // Без паспортных значений несущая способность по кладке занижена — есть предупреждение
    expect(res.warnings.some(w => w.includes('паспортная несущая способность'))).toBe(true);
  });

  it('паспортная способность анкера заменяет оценочную модель кладки', () => {
    const model = checkMasonryAnchor(base);
    const byPassport = checkMasonryAnchor({ ...base, ratedPulloutPerAnchorKN: 6, ratedShearPerAnchorKN: 5 });
    expect(byPassport.pulloutCapacityKN).toBe(12); // 6 кН × 2 анкера
    expect(byPassport.pulloutCapacityKN).toBeGreaterThan(model.pulloutCapacityKN);
    expect(byPassport.shearCapacityKN).toBe(Math.min(byPassport.shearCapacitySteelKN, byPassport.shearCapacityMasonryKN, 10));
    expect(byPassport.warnings.some(w => w.includes('паспортная несущая способность'))).toBe(false);
  });

  it('реальный узел с паспортными значениями проходит', () => {
    const res = checkMasonryAnchor({ ...base, tensionKN: 8, shearKN: 4, eccentricityMm: 30, ratedPulloutPerAnchorKN: 6, ratedShearPerAnchorKN: 5 });
    // N_max = 8/2 + (8·30/1000)·1000/(1·200) = 4 + 1,2 = 5,2 кН ≤ 6 кН/анкер
    expect(res.maxTensionPerAnchorKN).toBeCloseTo(5.2, 6);
    expect(res.tensionPasses).toBe(true);
    expect(res.shearPasses).toBe(true); // 2 кН/анкер при паспортных 5 кН
    expect(res.passes).toBe(true);
  });

  it('малая глубина анкеровки и близкий край не проходят', () => {
    const res = checkMasonryAnchor({ ...base, embedmentMm: 50, edgeDistanceMm: 60 });
    expect(res.embedmentPasses).toBe(false); // 50 < 96
    expect(res.edgePasses).toBe(false); // 60 < 75 (1,5·50)
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Глубина анкеровки'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Краевое расстояние'))).toBe(true);
  });

  it('слабая кладка и распорный анкер: вырыв ограничен, появляются предупреждения', () => {
    const chemical = checkMasonryAnchor(base);
    const expansion = checkMasonryAnchor({ ...base, anchorKind: 'mechanical-expansion' });
    // коэффициент условий работы распорного анкера 0,9 < 1,0 химического
    expect(expansion.pulloutCapacityKN).toBeCloseTo(chemical.pulloutCapacityKN * 0.9, 6);
    expect(expansion.warnings.some(w => w.includes('Распорные анкеры'))).toBe(true);

    const aerated = checkMasonryAnchor({ ...base, material: 'aerated', resistanceMPa: 1.0 });
    expect(aerated.pulloutCapacityKN).toBeLessThan(chemical.pulloutCapacityKN);
    expect(aerated.warnings.some(w => w.includes('Газобетон'))).toBe(true);
  });

  it('большое растяжение не проходит по несущей способности, а не по геометрии', () => {
    const res = checkMasonryAnchor({ ...base, tensionKN: 200, eccentricityMm: 0 });
    expect(res.embedmentPasses).toBe(true);
    expect(res.tensionPasses).toBe(false);
    expect(res.utilization).toBeGreaterThan(1);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Растяжение на крайний анкер'))).toBe(true);
  });

  it('сдвиг считается по минимуму из стали и кладки', () => {
    const res = checkMasonryAnchor({ ...base, shearKN: 500 });
    expect(res.shearCapacityKN).toBe(Math.min(res.shearCapacitySteelKN, res.shearCapacityMasonryKN));
    expect(res.shearPasses).toBe(false);
    expect(res.warnings.some(w => w.includes('Сдвиг'))).toBe(true);
  });

  it('глубина больше 0,8 толщины стены даёт предупреждение', () => {
    const res = checkMasonryAnchor({ ...base, embedmentMm: 320, wallThicknessMm: 380 });
    expect(res.warnings.some(w => w.includes('0,8 толщины стены'))).toBe(true);
  });

  it('проверяет исходные данные и подписи', () => {
    expect(() => checkMasonryAnchor({ ...base, diameterMm: 0 })).toThrow('Диаметр анкера d, мм: значение должно быть больше нуля.');
    expect(() => checkMasonryAnchor({ ...base, embedmentMm: -5 })).toThrow('Глубина анкеровки h_ef, мм: значение должно быть больше нуля.');
    expect(() => checkMasonryAnchor({ ...base, anchorCount: 0 })).toThrow('Число анкеров в группе должно быть целым и не менее 1.');
    expect(() => checkMasonryAnchor({ ...base, anchorCount: 2.5 })).toThrow('Число анкеров в группе должно быть целым и не менее 1.');
    expect(() => checkMasonryAnchor({ ...base, tensionKN: 0, shearKN: 0 })).toThrow('Задайте хотя бы одно усилие');
    expect(() => checkMasonryAnchor({ ...base, shearKN: -1 })).toThrow('Сдвигающее усилие V, кН: значение не может быть отрицательным.');
    expect(MASONRY_ANCHOR_KINDS.chemical.label).toContain('Химический');
    expect(MASONRY_ANCHOR_STEELS['8.8'].label).toContain('8.8');
  });
});
