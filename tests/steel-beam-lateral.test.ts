import { describe, expect, it } from 'vitest';
import { checkSteelBeamLateral } from '../src/core/structural/steelBeamLateral';
import {
  ALL_STEEL_PROFILES_CATALOG,
  evaluateSteelIBeamCatalog,
  STEEL_IBEAM_CATALOG,
} from '../src/core/structural/beamBending';
import { checkSteelCorbel } from '../src/core/structural/steelCorbel';

const profile30 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '30B1')!;
const profile16 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '16B1')!;

const base = {
  profile: profile30,
  momentKNM: 45,
  effectiveLengthM: 6,
  ryMPa: 240,
  gammaC: 1,
  loadToTopFlange: true,
};

describe('СП 16.13330 · общая устойчивость стальной балки по φ_b (прил. Ж)', () => {
  it('условие п. 8.4.4 и характеристики сечения: λ̄_b, λ̄_ub, I_y, J_t', () => {
    const res = checkSteelBeamLateral(base);
    expect(res.lambdaBarB).toBeCloseTo((6000 / profile30.bMm) * Math.sqrt(240 / 206000), 6);
    expect(res.lambdaBarLimit).toBeGreaterThan(0.3);
    expect(res.checkNotRequired).toBe(false); // 6 м без раскрепления пояса
    expect(res.inertiaYCm4).toBeGreaterThan(10);
    expect(res.inertiaYCm4).toBeLessThan(profile30.ixCm4);
    expect(res.torsionCm4).toBeGreaterThan(0);
    expect(res.thicknessEstimated).toBe(true);
    expect(res.webThicknessMm).toBeGreaterThan(3);
    expect(res.flangeThicknessMm).toBeGreaterThan(res.webThicknessMm * 1.4);
  });

  it('α, ψ, φ₁ и φ_b по приложению Ж с ветвлением при φ₁ = 0,85', () => {
    const res = checkSteelBeamLateral(base);
    const E = 206000;
    // α = 1,54·(J_t/I_y)·(l_ef/h)²
    expect(res.alpha).toBeCloseTo(1.54 * (res.torsionCm4 / res.inertiaYCm4) * (6000 / profile30.hMm) ** 2, 6);
    // ψ: 2,25 + 0,07α при α ≤ 40
    if (res.alpha <= 40) expect(res.psi).toBeCloseTo(2.25 + 0.07 * res.alpha, 9);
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

  it('толщины по сортаменту отключают оценку, шаги содержат ссылки на СП 16', () => {
    const given = checkSteelBeamLateral({ ...base, webThicknessMm: 6, flangeThicknessMm: 10 });
    expect(given.thicknessEstimated).toBe(false);
    expect(given.webThicknessMm).toBe(6);
    expect(given.flangeThicknessMm).toBe(10);
    expect(given.warnings.some(w => w.includes('Толщины сечения оценены'))).toBe(false);

    const res = checkSteelBeamLateral(base);
    expect(res.steps).toHaveLength(7);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].clauseRef).toContain('п. 8.4.4');
    expect(res.steps[5].clauseRef).toContain('прил. Ж');
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('п. 8.4.4'))).toBe(true);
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
