import { describe, expect, it } from 'vitest';
import { checkSteelEccentricCompression } from '../src/core/structural/steelEccentric';
import { lookupPhiE } from '../src/core/structural/steelEccentricTable';
import { checkSteelColumnBuckling } from '../src/core/structural/normChecks';

const base = {
  axialForceKN: 850,
  momentKNM: 90,
  effectiveLengthM: 4.2,
  areaCm2: 79.6, // 25К1
  inertiaCm4: 8748,
  sectionModulusCm3: 711.2,
  ryMPa: 240,
  gammaC: 1,
  shapeFactor: 1,
  curve: 'b' as const,
};

describe('СП 16.13330 · внецентренное сжатие стальной колонны (п. 9.2.2, формула 109)', () => {
  it('считает эксцентриситеты, φ_e и проверку N/(φ_e·A·Ry·γc) ≤ 1', () => {
    const res = checkSteelEccentricCompression(base);
    // e = M·1000/N = 90·1000/850 = 105,88 мм; m = e_cm·A/W = 10,588·79,6/711,2 = 1,185
    expect(res.eccentricityMm).toBeCloseTo((90 * 1000) / 850, 6);
    expect(res.relativeEccentricity).toBeCloseTo(((90 * 1000) / 850 / 10) * 79.6 / 711.2, 9);
    expect(res.reducedEccentricity).toBeCloseTo(res.relativeEccentricity, 9);
    expect(res.shapeFactor).toBe(1);
    // i = √(I/A); λ = l_ef/i; λ̄ = λ·√(Ry/E)
    const radius = Math.sqrt(8748 / 79.6);
    const lambda = 420 / radius;
    expect(res.radiusCm).toBeCloseTo(radius, 9);
    expect(res.slenderness).toBeCloseTo(lambda, 9);
    expect(res.reducedSlenderness).toBeCloseTo(lambda * Math.sqrt(240 / 206000), 9);
    // φ по кривой b, φ_e ниже φ
    expect(res.phi).toBeGreaterThan(0.4);
    expect(res.phi).toBeLessThan(0.95);
    expect(res.phiE).toBeGreaterThan(0.3);
    expect(res.phiE).toBeLessThan(res.phi);
    // N_ult = φ_e·A·Ry·γc/10; использование = N/N_ult
    expect(res.capacityKN).toBeCloseTo((res.phiE * 79.6 * 240 * 1) / 10, 9);
    expect(res.utilization).toBeCloseTo(850 / res.capacityKN, 9);
    expect(res.utilization).toBeLessThan(1);
    expect(res.passes).toBe(true);
    expect(res.modelAsBeam).toBe(false);
    expect(res.limitSlenderness).toBeCloseTo(180 - 60 * Math.min(1, res.utilization), 9);
    expect(res.slendernessPasses).toBe(true);
  });

  it('учитывает коэффициент формы сечения η (табл. Д.2) и m_ef > 20', () => {
    const eta = checkSteelEccentricCompression({ ...base, shapeFactor: 1.2 });
    expect(eta.reducedEccentricity).toBeCloseTo(1.2 * eta.relativeEccentricity, 9);
    expect(eta.phiE).toBeLessThan(checkSteelEccentricCompression(base).phiE);

    const heavy = checkSteelEccentricCompression({ ...base, axialForceKN: 100, momentKNM: 600 });
    expect(heavy.reducedEccentricity).toBeGreaterThan(20);
    expect(heavy.modelAsBeam).toBe(true);
    expect(heavy.warnings.some(w => w.includes('m_ef') && w.includes('> 20'))).toBe(true);
  });

  it('при M = 0 совпадает с центрально сжатой стойкой (φ_e → φ)', () => {
    const res = checkSteelEccentricCompression({ ...base, momentKNM: 0 });
    expect(res.eccentricityMm).toBe(0);
    expect(res.relativeEccentricity).toBe(0);
    expect(res.reducedEccentricity).toBe(0);
    expect(res.phiE).toBeCloseTo(res.phi, 9);
    const central = checkSteelColumnBuckling({
      axialForceKN: base.axialForceKN,
      effectiveLengthM: base.effectiveLengthM,
      areaCm2: base.areaCm2,
      inertiaMinCm4: base.inertiaCm4,
      ryMPa: base.ryMPa,
      curve: base.curve,
    });
    expect(res.phiE).toBeCloseTo(central.phi, 9);
    expect(res.utilization).toBeCloseTo(central.utilization, 9);
  });

  it('показывает невыполнение по устойчивости и по предельной гибкости', () => {
    const failed = checkSteelEccentricCompression({ ...base, axialForceKN: 1600, momentKNM: 160 });
    expect(failed.utilization).toBeGreaterThan(1);
    expect(failed.passes).toBe(false);
    expect(failed.warnings.some(w => w.includes('не обеспечена'))).toBe(true);

    const slender = checkSteelEccentricCompression({ ...base, effectiveLengthM: 42 });
    expect(slender.slenderness).toBeGreaterThan(slender.limitSlenderness);
    expect(slender.slendernessPasses).toBe(false);
    expect(slender.warnings.some(w => w.includes('превышает предельную'))).toBe(true);
  });

  it('выдаёт шаги формул со ссылками на СП 16.13330 и предупреждения об оценочности', () => {
    const res = checkSteelEccentricCompression(base);
    expect(res.steps).toHaveLength(8);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].clauseRef).toContain('СП 16.13330');
    expect(res.steps[2].clauseRef).toContain('табл. Д.2');
    expect(res.steps[5].clauseRef).toContain('табл. Д.3');
    expect(res.steps[6].clauseRef).toContain('п. 9.2.2');
    expect(res.steps[7].clauseRef).toContain('табл. 32');
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('φ_e') && w.includes('интерполяц'))).toBe(true);
    expect(res.warnings.some(w => w.includes('СП 16.13330.2017 (действующая редакция)'))).toBe(true);
    expect(res.warnings.some(w => w.includes('табл. Д.3') && w.includes('строки') && w.includes('столбцы'))).toBe(true);
    expect(res.steps.every(s => s.clauseRef?.includes('СП 16.13330.2017'))).toBe(true);
  });

  it('φ_e по табл. Д.3: узловые значения, двойная интерполяция и ограничения', () => {
    // Узловые значения таблицы (в СП указаны как 1000·φ_e)
    expect(lookupPhiE(0.5, 0.1).phiE).toBeCloseTo(0.967, 9);
    expect(lookupPhiE(0.5, 0.5).phiE).toBeCloseTo(0.85, 9);
    expect(lookupPhiE(1.0, 0.25).phiE).toBeCloseTo(0.854, 9);
    expect(lookupPhiE(3.0, 2.0).phiE).toBeCloseTo(0.32, 9);
    expect(lookupPhiE(5.0, 20).phiE).toBeCloseTo(0.053, 9);
    expect(lookupPhiE(9.0, 1.0).phiE).toBeCloseTo(0.103, 9);

    // Двойная линейная интерполяция: середина клетки λ̄ = 0,75; m_ef = 0,175
    const mid = lookupPhiE((0.5 + 1.0) / 2, (0.1 + 0.25) / 2);
    expect(mid.lambdaBrackets).toEqual([0.5, 1]);
    expect(mid.mefBrackets).toEqual([0.1, 0.25]);
    expect(mid.phiE).toBeCloseTo((0.967 + 0.922 + 0.925 + 0.854) / 4, 9);

    // λ̄ < 0,5 → 0,5; m_ef < 0,1 → 0,1
    const low = lookupPhiE(0.2, 0.05);
    expect(low.lambdaClampedLow).toBe(true);
    expect(low.mefClampedLow).toBe(true);
    expect(low.phiE).toBeCloseTo(0.967, 9);

    // m_ef > 20 → крайний столбец 20
    const big = lookupPhiE(0.5, 50);
    expect(big.mefClampedHigh).toBe(true);
    expect(big.phiE).toBeCloseTo(0.077, 9);

    // λ̄ = 6: строка таблицы заканчивается столбцом m_ef = 6,5 — принято крайнее значение строки
    const tail = lookupPhiE(6.0, 10);
    expect(tail.rowClamped).toBe(true);
    expect(tail.phiE).toBeCloseTo(0.1, 9);

    expect(() => lookupPhiE(Number.NaN, 1)).toThrow('Условная гибкость λ̄');
    expect(() => lookupPhiE(1, -1)).toThrow('Приведённый эксцентриситет m_ef');
  });

  it('φ_e в расчёте колонны берётся из табл. Д.3 и не превышает φ', () => {
    const res = checkSteelEccentricCompression(base);
    const table = lookupPhiE(res.reducedSlenderness, res.reducedEccentricity);
    expect(res.phiE).toBeCloseTo(Math.min(res.phi, table.phiE), 9);
    expect(res.phiE).toBeLessThanOrEqual(res.phi);
    expect(table.lambdaBrackets).toEqual([1, 1.5]);
    expect(table.mefBrackets).toEqual([1, 1.25]);
  });

  it('проверяет исходные данные', () => {
    expect(() => checkSteelEccentricCompression({ ...base, axialForceKN: 0 })).toThrow('Продольная сжимающая сила N, кН');
    expect(() => checkSteelEccentricCompression({ ...base, momentKNM: -1 })).toThrow('Изгибающий момент M, кН·м: значение не может быть отрицательным.');
    expect(() => checkSteelEccentricCompression({ ...base, effectiveLengthM: 0 })).toThrow('Расчётная длина l_ef, м');
    expect(() => checkSteelEccentricCompression({ ...base, areaCm2: 0 })).toThrow('Площадь сечения A, см²');
    expect(() => checkSteelEccentricCompression({ ...base, inertiaCm4: 0 })).toThrow('Момент инерции I_x, см⁴');
    expect(() => checkSteelEccentricCompression({ ...base, sectionModulusCm3: 0 })).toThrow('Момент сопротивления W_c, см³');
    expect(() => checkSteelEccentricCompression({ ...base, shapeFactor: 0 })).toThrow('Коэффициент влияния формы сечения η');
    expect(() => checkSteelEccentricCompression({ ...base, gammaC: 0 })).toThrow('Коэффициент условий работы γc');
  });
});
