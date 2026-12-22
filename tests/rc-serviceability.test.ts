import { describe, expect, it } from 'vitest';
import { RC_DEFLECTION_SCHEME_LABELS, checkRcServiceability } from '../src/core/structural/rcServiceability';
import { checkRcSlabTwoWay } from '../src/core/structural/loadsAndElements';

const base = {
  concreteClass: 'B25' as const,
  serviceMomentKNM: 120,
  widthMm: 250,
  heightMm: 500,
  coverMm: 40,
  providedAreaMm2: 942,
  barDiameterMm: 20,
  spanM: 6,
  scheme: 'uniform-simple' as const,
  deflectionLimitDenom: 200,
  crackLimitMm: 0.3,
};

describe('СП 63.13330 · вторая группа предельных состояний: прогиб и трещины', () => {
  it('балка 250×500, M_ser = 120 кН·м: трещины, кривизна и прогиб', () => {
    const res = checkRcServiceability(base);
    // W_pl = 1,3·250·500²/6 = 13,54·10⁶ мм³; M_crc = 1,55·13,54·10⁶/10⁶ = 21,0 кН·м
    const wpl = 1.3 * 250 * 500 ** 2 / 6;
    expect(res.crackingMomentKNM).toBeCloseTo((1.55 * wpl) / 1e6, 6);
    expect(res.crackingMomentKNM).toBeCloseTo(20.99, 1);
    expect(res.cracked).toBe(true);

    // x = h₀·(√((μ·α_s)² + 2·μ·α_s) − μ·α_s), h₀ = 460, α_s = 200000/30000
    const h0 = 460;
    const mu = 942 / (250 * h0);
    const alphaS = 200000 / 30000;
    const x = h0 * (Math.sqrt((mu * alphaS) ** 2 + 2 * mu * alphaS) - mu * alphaS);
    expect(res.compressedZoneMm).toBeCloseTo(x, 6);
    expect(res.leverArmMm).toBeCloseTo(h0 - x / 3, 6);
    expect(res.stressMPa).toBeCloseTo((120 * 1e6) / (942 * (h0 - x / 3)), 6);

    // ψ_s = 1 − 0,8·M_crc/M_ser = 0,86
    expect(res.psiS).toBeCloseTo(Math.max(0.2, 1 - 0.8 * (res.crackingMomentKNM / 120)), 6);

    // κ = σ_s/(E_s·(h₀ − x)); f = (5/48)·L²·κ
    const kappa = res.stressMPa / (200000 * (h0 - x));
    expect(res.curvaturePerMm).toBeCloseTo(kappa, 12);
    expect(res.deflectionMm).toBeCloseTo((5 / 48) * 6000 ** 2 * kappa, 6);
    expect(res.deflectionLimitMm).toBeCloseTo(30, 6);
    expect(res.deflectionPasses).toBe(true);

    // a_crc = φ1·φ2·φ3·ψ_s·(σ_s/E_s)·l_s
    const abt = 250 * Math.min(2 * 40, 0.5 * 500);
    const ls = Math.min(400, Math.max(100, Math.min(40 * 20, 0.5 * (abt / 942) * 20)));
    expect(res.crackWidthMm).toBeCloseTo(1.4 * 0.5 * res.psiS * (res.stressMPa / 200000) * ls, 6);
    expect(res.crackLimitMm).toBe(0.3);
    expect(res.steps).toHaveLength(6);
  });

  it('слабое армирование и большая нагрузка: не проходит по трещинам и прогибу', () => {
    const weak = checkRcServiceability({ ...base, serviceMomentKNM: 400, providedAreaMm2: 402, barDiameterMm: 16 });
    expect(weak.cracked).toBe(true);
    expect(weak.crackPasses).toBe(false);
    expect(weak.deflectionPasses).toBe(false);
    expect(weak.passes).toBe(false);
    expect(weak.warnings.some(w => w.includes('Ширина раскрытия трещин'))).toBe(true);
    expect(weak.warnings.some(w => w.includes('Прогиб'))).toBe(true);
  });

  it('малый момент: трещин нет, прогиб по упругой стадии', () => {
    const res = checkRcServiceability({ ...base, serviceMomentKNM: 10 });
    expect(res.cracked).toBe(false);
    expect(res.crackWidthMm).toBe(0);
    expect(res.crackPasses).toBe(true);
    expect(res.warnings.some(w => w.includes('Трещины по расчёту не образуются'))).toBe(true);
    const inertia = (250 * 500 ** 3) / 12;
    expect(res.curvaturePerMm).toBeCloseTo((10 * 1e6) / (30000 * inertia), 12);
  });

  it('схемы прогиба дают разные коэффициенты S', () => {
    const simple = checkRcServiceability(base);
    const cantilever = checkRcServiceability({ ...base, scheme: 'cantilever-uniform' });
    expect(cantilever.deflectionMm).toBeCloseTo(simple.deflectionMm * (1 / 8) / (5 / 48), 6);
    const point = checkRcServiceability({ ...base, scheme: 'point-mid' });
    expect(point.deflectionMm).toBeCloseTo(simple.deflectionMm * (1 / 12) / (5 / 48), 6);
    expect(RC_DEFLECTION_SCHEME_LABELS['cantilever-end']).toContain('Консоль');
  });

  it('проверяет исходные данные', () => {
    expect(() => checkRcServiceability({ ...base, serviceMomentKNM: -1 })).toThrow('Момент от нормативных нагрузок');
    expect(() => checkRcServiceability({ ...base, widthMm: 0 })).toThrow('Ширина сечения b, мм: значение должно быть больше нуля.');
    expect(() => checkRcServiceability({ ...base, providedAreaMm2: 0 })).toThrow('Площадь растянутой арматуры A_s, мм²: значение должно быть больше нуля.');
    expect(() => checkRcServiceability({ ...base, coverMm: 500 })).toThrow('Высота сечения h должна быть больше привязки арматуры a.');
    expect(() => checkRcServiceability({ ...base, crackLimitMm: 0 })).toThrow('Предел раскрытия трещин');
  });

  it('плита считает II группу по кривизне и трещинам', () => {
    const slab = checkRcSlabTwoWay({
      spanXM: 4.5, spanYM: 6.0, thicknessMm: 200, coverMm: 30,
      designLoadKPa: 11, supportMode: 'four-sides', concreteClass: 'B25', rebarGrade: 'A500C',
    });
    // M_crc = 1,55·1,3·1000·200²/6/10⁶ = 13,43 кН·м/м; M_ser = 17,6 кН·м/м → сечение с трещинами
    expect(slab.crackingMomentKNM).toBeCloseTo(13.43, 1);
    expect(slab.cracked).toBe(true);
    expect(slab.crackWidthMm).toBeGreaterThan(0);
    expect(slab.passesCrack).toBe(true);
    expect(slab.passesDeflection).toBe(true);
    expect(slab.passesServiceability).toBe(true);
    expect(slab.steps.some(s => s.stepTitle === 'Принятое армирование плиты (1 п.м.)')).toBe(true);
    expect(slab.deflectionMm).toBeGreaterThan(0);
    expect(slab.deflectionLimitMm).toBeCloseTo(4500 / 200, 6);
  });
});
