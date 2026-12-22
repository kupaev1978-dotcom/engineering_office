import { describe, expect, it } from 'vitest';
import { CORBEL_LOAD_KIND_LABELS, checkSteelCorbel } from '../src/core/structural/steelCorbel';
import { ALL_STEEL_PROFILES_CATALOG } from '../src/core/structural/beamBending';

const profile = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '20B1')!;

const base = {
  profileId: '20B1',
  lengthM: 1.2,
  loadKind: 'point' as const,
  pointLoadKN: 45,
  uniformLoadKNM: 0,
  ryMPa: 240,
  gammaC: 1,
  deflectionLimitDenom: 200,
  weldLegMm: 8,
  rwfMPa: 180,
};

describe('СП 16.13330 · стальная консоль и кронштейн', () => {
  it('консоль 20Б1, вылет 1,2 м, сила 45 кН: изгиб, срез, прогиб, шов', () => {
    const res = checkSteelCorbel(base);
    // M = 45·1,2 = 54 кН·м; Q = 45 кН
    expect(res.momentKNM).toBeCloseTo(54, 6);
    expect(res.shearKN).toBeCloseTo(45, 6);
    // σ = 54·10⁶ / (185,3·10³) = 291,4 МПа
    expect(res.bendingStressMPa).toBeCloseTo((54 * 1e6) / (profile.wxCm3 * 1000), 6);
    expect(res.bendingStressMPa).toBeGreaterThan(240);
    expect(res.stressPasses).toBe(false);
    // τ = 1,5·45·10³/(26,8·100) = 25,2 МПа ≤ 0,58·240 = 139,2 МПа
    expect(res.shearStressMPa).toBeCloseTo((1.5 * 45 * 1000) / (profile.areaCm2 * 100), 6);
    expect(res.shearPasses).toBe(true);
    // f = 45·10³·(1200)³/(3·206000·I)
    const inertia = profile.ixCm4 * 1e4;
    expect(res.deflectionMm).toBeCloseTo((45 * 1000 * 1200 ** 3) / (3 * 206000 * inertia), 6);
    expect(res.deflectionLimitMm).toBeCloseTo(6, 6);
    expect(res.deflectionPasses).toBe(false);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Прочность по изгибу не обеспечена'))).toBe(true);
    expect(res.steps).toHaveLength(7);
  });

  it('усиленный профиль 30Б1 проходит по изгибу и прогибу', () => {
    const res = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 40, weldLegMm: 10 });
    expect(res.stressPasses).toBe(true);
    expect(res.deflectionPasses).toBe(true);
    expect(res.shearPasses).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.utilization).toBeLessThanOrEqual(1);
  });

  it('равномерная нагрузка и схема «сила + q» дают момент и прогиб по своим формулам', () => {
    const uniform = checkSteelCorbel({ ...base, loadKind: 'uniform', pointLoadKN: 0, uniformLoadKNM: 20, profileId: '30B1' });
    expect(uniform.momentKNM).toBeCloseTo((20 * 1.2 ** 2) / 2, 6);
    expect(uniform.shearKN).toBeCloseTo(20 * 1.2, 6);
    const inertia = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '30B1')!.ixCm4 * 1e4;
    expect(uniform.deflectionMm).toBeCloseTo((20 * 1200 ** 4) / (8 * 206000 * inertia), 6);

    const both = checkSteelCorbel({ ...base, loadKind: 'both', pointLoadKN: 30, uniformLoadKNM: 10, profileId: '30B1' });
    expect(both.momentKNM).toBeCloseTo(30 * 1.2 + (10 * 1.2 ** 2) / 2, 6);
    expect(both.shearKN).toBeCloseTo(30 + 10 * 1.2, 6);
  });

  it('слабый шов не проходит', () => {
    const res = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 120, weldLegMm: 4 });
    expect(res.weldPasses).toBe(false);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Сварной шов крепления'))).toBe(true);
  });

  it('проверяет исходные данные и подписи', () => {
    expect(() => checkSteelCorbel({ ...base, lengthM: 0 })).toThrow('Длина консоли L, м: значение должно быть больше нуля.');
    expect(() => checkSteelCorbel({ ...base, ryMPa: 0 })).toThrow('Расчётное сопротивление стали Ry, МПа: значение должно быть больше нуля.');
    expect(() => checkSteelCorbel({ ...base, weldLegMm: 0 })).toThrow('Катет сварного шва k_f, мм: значение должно быть больше нуля.');
    expect(() => checkSteelCorbel({ ...base, pointLoadKN: 0, uniformLoadKNM: 0 })).toThrow('Задайте нагрузку');
    expect(() => checkSteelCorbel({ ...base, pointLoadKN: -5 })).toThrow('Сосредоточенная сила P, кН: значение не может быть отрицательным.');
    expect(CORBEL_LOAD_KIND_LABELS.both).toContain('равномерная');
  });
});
