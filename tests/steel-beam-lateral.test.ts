import { describe, expect, it } from 'vitest';
import { checkSteelBeamLateral } from '../src/core/structural/steelBeamLateral';
import {
  ALL_STEEL_PROFILES_CATALOG,
  evaluateSteelIBeamCatalog,
  STEEL_IBEAM_CATALOG,
} from '../src/core/structural/beamBending';
import { checkSteelCorbel } from '../src/core/structural/steelCorbel';

const profile30 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '30B1')!;
const profile20 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '20B1')!;
const profile16 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '16B1')!;

const base = {
  profile: profile30,
  momentKNM: 45,
  effectiveLengthM: 6,
  ryMPa: 240,
  gammaC: 1,
  loadToTopFlange: true,
};

describe('СП 16.13330.2017 · общая устойчивость стальной балки по φ_b (прил. Ж)', () => {
  it('сортамент 30Б1: толщины s = 5,5 и t = 8,0 мм, I_y = 442 см⁴; условие п. 8.4.4', () => {
    const res = checkSteelBeamLateral(base);
    expect(res.lambdaBarB).toBeCloseTo((6000 / profile30.bMm) * Math.sqrt(240 / 206000), 6);
    expect(res.lambdaBarLimit).toBeGreaterThan(0.3);
    expect(res.checkNotRequired).toBe(false); // 6 м без раскрепления пояса
    // Толщины и I_y взяты из сортамента 30Б1 (ГОСТ Р 57837-2017), а не оценены
    expect(res.thicknessEstimated).toBe(false);
    expect(res.webThicknessMm).toBeCloseTo(5.5, 9);
    expect(res.flangeThicknessMm).toBeCloseTo(8.0, 9);
    expect(res.inertiaYCm4).toBeCloseTo(442.0, 9);
    expect(res.torsionCm4).toBeGreaterThan(0);
    // J_t — по Сен-Венану для прямоугольников (без галтелей): стенка (h − 2t_f)×t_w и две полки b×t_f
    const rect = (a: number, b: number) => {
      const k = Math.min(a, b) / Math.max(a, b);
      return ((Math.max(a, b) * Math.min(a, b) ** 3) / 3) * (1 - 0.63 * k + 0.052 * k ** 5);
    };
    expect(res.torsionCm4).toBeCloseTo((rect(296 - 16, 5.5) + 2 * rect(149, 8)) / 1e4, 9);
    expect(res.torsionCm4).toBeCloseTo(6.45, 1);
    expect(res.warnings.some(w => w.includes('Толщины стенки и полки в сортаменте не заданы'))).toBe(false);
  });

  it('оценка толщин для профилей без данных сортамента (20Б1) и ввод по сортаменту', () => {
    const estimated = checkSteelBeamLateral({ ...base, profile: profile20, effectiveLengthM: 3 });
    expect(estimated.thicknessEstimated).toBe(true);
    expect(estimated.webThicknessMm).toBeGreaterThan(3);
    expect(estimated.flangeThicknessMm).toBeGreaterThan(estimated.webThicknessMm * 1.4);
    expect(estimated.warnings.some(w => w.includes('оценены по площади'))).toBe(true);
    expect(estimated.warnings.some(w => w.includes('t_f/t_w = 1,47'))).toBe(true);

    const given = checkSteelBeamLateral({ ...base, profile: profile20, webThicknessMm: 6, flangeThicknessMm: 10 });
    expect(given.thicknessEstimated).toBe(false);
    expect(given.webThicknessMm).toBe(6);
    expect(given.flangeThicknessMm).toBe(10);
    expect(given.warnings.some(w => w.includes('Толщины стенки и полки в сортаменте не заданы'))).toBe(false);
  });

  it('α, ψ, φ₁ и φ_b по приложению Ж с ветвлением при φ₁ = 0,85', () => {
    const res = checkSteelBeamLateral(base);
    const E = 206000;
    // α = 1,54·(J_t/I_y)·(l_ef/h)²
    expect(res.alpha).toBeCloseTo(1.54 * (res.torsionCm4 / res.inertiaYCm4) * (6000 / profile30.hMm) ** 2, 6);
    // ψ: 2,25 + 0,07α при α ≤ 40; 3,6 + 0,04α − 3,5·10⁻⁵α² при 40 < α ≤ 400
    if (res.alpha <= 40) expect(res.psi).toBeCloseTo(2.25 + 0.07 * res.alpha, 9);
    else expect(res.psi).toBeCloseTo(3.6 + 0.04 * res.alpha - 3.5e-5 * res.alpha * res.alpha, 9);
    expect(res.psi).toBeGreaterThanOrEqual(2.25);
    // φ₁ = ψ·(I_y/I_x)·(h/l_ef)²·(E/Ry)
    expect(res.phi1).toBeCloseTo(
      res.psi * (res.inertiaYCm4 / profile30.ixCm4) * (profile30.hMm / 6000) ** 2 * (E / 240),
      6,
    );
    // φ_b = φ₁ при φ₁ ≤ 0,85; φ_b = 0,68 + 0,21·φ₁ ≤ 1 при φ₁ > 0,85
    const expectedPhiB = res.phi1 <= 0.85 ? res.phi1 : Math.min(1, 0.68 + 0.21 * res.phi1);
    expect(res.phiB).toBeCloseTo(expectedPhiB, 9);
    expect(res.phiB).toBeGreaterThan(0);
    expect(res.phiB).toBeLessThanOrEqual(1);

    // Короткая балка с раскреплением: φ₁ > 0,85 → ветвь (0,68 + 0,21φ₁), φ_b → 1
    const short = checkSteelBeamLateral({ ...base, effectiveLengthM: 0.5, momentKNM: 10 });
    expect(short.phi1).toBeGreaterThan(0.85);
    expect(short.phiB).toBeCloseTo(Math.min(1, 0.68 + 0.21 * short.phi1), 9);
    expect(short.phiB).toBe(1);
    expect(short.checkNotRequired).toBe(true);
    expect(short.passes).toBe(true);
  });

  it('проверка σ = M/(φ_b·W_c) ≤ Ry·γc и вердикт по общей устойчивости', () => {
    const res = checkSteelBeamLateral(base);
    expect(res.stressWithoutPhiBMPa).toBeCloseTo((45 * 1000) / profile30.wxCm3, 6);
    expect(res.stressMPa).toBeCloseTo((45 * 1000) / (res.phiB * profile30.wxCm3), 6);
    expect(res.stressMPa).toBeGreaterThanOrEqual(res.stressWithoutPhiBMPa);
    expect(res.stressRatio).toBeCloseTo(res.stressMPa / 240, 9);
    expect(res.passes).toBe(res.stressRatio <= 1);

    const failed = checkSteelBeamLateral({ ...base, profile: profile16, momentKNM: 45 });
    expect(failed.stressRatio).toBeGreaterThan(1);
    expect(failed.passes).toBe(false);
    expect(failed.warnings.some(w => w.includes('Общая устойчивость не обеспечена'))).toBe(true);
  });

  it('шаги и предупреждения ссылаются на действующую редакцию СП 16.13330.2017', () => {
    const res = checkSteelBeamLateral(base);
    expect(res.steps).toHaveLength(7);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].clauseRef).toContain('СП 16.13330.2017 п. 8.4.4');
    expect(res.steps[1].clauseRef).toContain('СП 16.13330.2017 прил. Ж');
    expect(res.steps[5].clauseRef).toContain('СП 16.13330.2017 прил. Ж');
    expect(res.warnings.some(w => w.includes('СП 16.13330.2017 (действующая редакция)'))).toBe(true);
    expect(res.warnings.some(w => w.includes('ГОСТ Р 57837-2017'))).toBe(true);
  });

  it('проверяет исходные данные', () => {
    expect(() => checkSteelBeamLateral({ ...base, momentKNM: -1 })).toThrow('Изгибающий момент M, кН·м: значение не может быть отрицательным.');
    expect(() => checkSteelBeamLateral({ ...base, effectiveLengthM: 0 })).toThrow('Расчётная длина сжатого пояса l_ef, м');
    expect(() => checkSteelBeamLateral({ ...base, ryMPa: 0 })).toThrow('Расчётное сопротивление стали Ry, МПа');
    expect(() => checkSteelBeamLateral({ ...base, gammaC: 0 })).toThrow('Коэффициент условий работы γc');
    expect(() => checkSteelBeamLateral({ ...base, webThicknessMm: 0, flangeThicknessMm: 10 })).toThrow('Толщина стенки t_w, мм');
  });

  it('встроена в подбор балки по сортаменту и в консоль', () => {
    const checks = evaluateSteelIBeamCatalog({
      spanM: 6, supportKind: 'pinned-pinned', uniformLoadKNM: 15, ryMPa: 240, profiles: STEEL_IBEAM_CATALOG,
    });
    const heavy = checks.find(c => c.profile.id === '40B1')!;
    const light = checks.find(c => c.profile.id === '16B1')!;
    expect(heavy.lateralPasses).toBe(true);
    expect(heavy.passes).toBe(true);
    expect(heavy.phiB).toBeGreaterThan(0);
    expect(light.passes).toBe(false);
    expect(checks.every(c => c.lateralRatio >= 0 && c.phiB <= 1)).toBe(true);

    const corbel = checkSteelCorbel({
      profileId: '16B1', lengthM: 3, loadKind: 'point', pointLoadKN: 5, uniformLoadKNM: 0,
      includeSelfWeight: false, ryMPa: 240, gammaC: 1, deflectionLimitDenom: 200,
      weldLegMm: 6, rwfMPa: 180,
    });
    expect(corbel.lateralCheckRequired).toBe(true);
    expect(corbel.lateralPhiB).toBeGreaterThan(0);
    expect(corbel.lateralStressMPa).toBeGreaterThan(0);
    expect(corbel.lateralPasses).toBe(false);
  });
});
