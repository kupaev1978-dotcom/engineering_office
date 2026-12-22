import { describe, expect, it } from 'vitest';
import { CORBEL_LOAD_KIND_LABELS, checkSteelCorbel, estimateSectionThickness } from '../src/core/structural/steelCorbel';
import { ALL_STEEL_PROFILES_CATALOG } from '../src/core/structural/beamBending';

const G = 9.80665;
const profile20 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '20B1')!;
const profile30 = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === '30B1')!;

const base = {
  profileId: '20B1',
  lengthM: 1.2,
  loadKind: 'point' as const,
  pointLoadKN: 45,
  uniformLoadKNM: 0,
  includeSelfWeight: false,
  ryMPa: 240,
  gammaC: 1,
  deflectionLimitDenom: 200,
  weldLegMm: 8,
  rwfMPa: 180,
};

describe('СП 16.13330 · стальная консоль и кронштейн', () => {
  it('без собственного веса: изгиб, срез, прогиб, шов', () => {
    const res = checkSteelCorbel(base);
    expect(res.momentKNM).toBeCloseTo(54, 6);
    expect(res.shearKN).toBeCloseTo(45, 6);
    expect(res.bendingStressMPa).toBeCloseTo((54 * 1e6) / (profile20.wxCm3 * 1000), 6);
    expect(res.bendingStressMPa).toBeGreaterThan(240);
    expect(res.stressPasses).toBe(false);
    expect(res.shearStressMPa).toBeCloseTo((1.5 * 45 * 1000) / (profile20.areaCm2 * 100), 6);
    const inertia = profile20.ixCm4 * 1e4;
    expect(res.deflectionMm).toBeCloseTo((45 * 1000 * 1200 ** 3) / (3 * 206000 * inertia), 6);
    expect(res.deflectionLimitMm).toBeCloseTo(6, 6);
    expect(res.deflectionPasses).toBe(false);
    expect(res.selfWeightKNM).toBe(0);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Прочность по изгибу не обеспечена'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Собственный вес профиля не учтён'))).toBe(true);
    expect(res.steps).toHaveLength(10);
  });

  it('собственный вес профиля увеличивает момент, срез и прогиб', () => {
    const withWeight = checkSteelCorbel({ ...base, includeSelfWeight: true });
    const qSw = (profile20.massKgPerM / 1000) * G;
    expect(withWeight.selfWeightKNM).toBeCloseTo(qSw, 9);
    expect(withWeight.uniformTotalKNM).toBeCloseTo(qSw, 9);
    expect(withWeight.momentKNM).toBeCloseTo(54 + (qSw * 1.2 ** 2) / 2, 6);
    expect(withWeight.shearKN).toBeCloseTo(45 + qSw * 1.2, 6);
    expect(withWeight.deflectionMm).toBeGreaterThan(checkSteelCorbel(base).deflectionMm);
  });

  it('толщины сечения: сортамент профиля, ввод и оценка по площади', () => {
    const estimated = estimateSectionThickness(profile30);
    expect(estimated.webThicknessMm).toBeGreaterThan(3);
    // t_f принимается как 1,47·t_w с округлением до 0,1 мм (поправка 0,93 на радиусы)
    expect(estimated.flangeThicknessMm).toBeGreaterThan(estimated.webThicknessMm * 1.4);
    expect(estimated.flangeThicknessMm).toBeLessThan(estimated.webThicknessMm * 1.8);

    const sortament = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 40, weldLegMm: 10 });
    expect(sortament.thicknessEstimated).toBe(false);
    expect(sortament.webThicknessMm).toBeCloseTo(5.5, 9);
    expect(sortament.flangeThicknessMm).toBeCloseTo(8.0, 9);
    expect(sortament.warnings.some(w => w.includes('Толщины сечения оценены'))).toBe(false);

    const auto = checkSteelCorbel({ ...base, profileId: '20B1', pointLoadKN: 10, weldLegMm: 10 });
    expect(auto.thicknessEstimated).toBe(true);
    expect(auto.warnings.some(w => w.includes('Толщины сечения оценены по площади'))).toBe(true);
    expect(auto.warnings.some(w => w.includes('t_f/t_w = 1,47'))).toBe(true);

    const given = checkSteelCorbel({ ...base, profileId: '20B1', pointLoadKN: 10, weldLegMm: 10, webThicknessMm: 6, flangeThicknessMm: 10 });
    expect(given.thicknessEstimated).toBe(false);
    expect(given.webThicknessMm).toBe(6);
    expect(given.flangeThicknessMm).toBe(10);
    expect(given.warnings.some(w => w.includes('Толщины сечения оценены'))).toBe(false);
  });

  it('общая устойчивость: свободный пояс на вылете и раскрепление', () => {
    const free = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 40, weldLegMm: 10 });
    // λ̄_b = (L·1000/b)·√(Ry/E)
    expect(free.lateralSlenderness).toBeCloseTo((1200 / profile30.bMm) * Math.sqrt(240 / 206000), 6);
    expect(free.lateralPasses).toBe(true);

    const slender = checkSteelCorbel({ ...base, profileId: '16B1', lengthM: 3, pointLoadKN: 5, weldLegMm: 6 });
    expect(slender.lateralSlenderness).toBeGreaterThan(slender.lateralLimit);
    expect(slender.lateralPasses).toBe(false);
    expect(slender.passes).toBe(false);
    expect(slender.warnings.some(w => w.includes('Общая устойчивость не обеспечена'))).toBe(true);

    const braced = checkSteelCorbel({ ...base, profileId: '16B1', lengthM: 3, pointLoadKN: 5, weldLegMm: 6, bracingSpacingM: 0.6 });
    expect(braced.lateralPasses).toBe(true);
  });

  it('местная устойчивость стенки и полки считается по общему модулю СП 16', () => {
    const res = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 40, weldLegMm: 10, webThicknessMm: 6, flangeThicknessMm: 10 });
    expect(res.webHeightMm).toBeCloseTo(276, 6);
    expect(res.webSlenderness).toBeCloseTo((276 / 6) * Math.sqrt(240 / 206000), 6);
    expect(res.webLimit).toBe(3.5);
    expect(res.webPasses).toBe(true);
    expect(res.flangeSlenderness).toBeCloseTo((149 - 6) / 2 / 10, 6);
    expect(res.flangePasses).toBe(true);

    const thin = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 5, weldLegMm: 10, webThicknessMm: 2.5, flangeThicknessMm: 4 });
    expect(thin.webSlenderness).toBeGreaterThan(3.5);
    expect(thin.webPasses).toBe(false);
    expect(thin.warnings.some(w => w.includes('Местная устойчивость стенки не обеспечена'))).toBe(true);
  });

  it('кручение швеллера и уголка от внецентренной нагрузки', () => {
    const channel = checkSteelCorbel({ ...base, profileId: '20P', pointLoadKN: 20, weldLegMm: 8, loadEccentricityMm: 40 });
    expect(channel.torsionMomentKNM).toBeGreaterThan(0);
    expect(channel.torsionStressMPa).toBeGreaterThan(0);
    expect(channel.shearTotalMPa).toBeCloseTo(channel.shearStressMPa + channel.torsionStressMPa, 6);
    expect(channel.warnings.some(w => w.includes('Швеллер: нагрузка вне центра изгиба'))).toBe(true);

    const angle = checkSteelCorbel({ ...base, profileId: 'L100x8', pointLoadKN: 10, weldLegMm: 6, loadEccentricityMm: 30 });
    expect(angle.torsionStressMPa).toBeGreaterThan(0);
    expect(angle.warnings.some(w => w.includes('Уголок работает с кручением'))).toBe(true);

    const iBeam = checkSteelCorbel({ ...base, profileId: '30B1', pointLoadKN: 40, weldLegMm: 10 });
    expect(iBeam.torsionStressMPa).toBe(0);
    expect(iBeam.shearTotalMPa).toBeCloseTo(iBeam.shearStressMPa, 9);
  });

  it('проверяет исходные данные и подписи', () => {
    expect(() => checkSteelCorbel({ ...base, lengthM: 0 })).toThrow('Длина консоли L, м: значение должно быть больше нуля.');
    expect(() => checkSteelCorbel({ ...base, ryMPa: 0 })).toThrow('Расчётное сопротивление стали Ry, МПа: значение должно быть больше нуля.');
    expect(() => checkSteelCorbel({ ...base, weldLegMm: 0 })).toThrow('Катет сварного шва k_f, мм: значение должно быть больше нуля.');
    expect(() => checkSteelCorbel({ ...base, pointLoadKN: 0, uniformLoadKNM: 0 })).toThrow('Задайте нагрузку');
    expect(() => checkSteelCorbel({ ...base, pointLoadKN: -5 })).toThrow('Сосредоточенная сила P, кН: значение не может быть отрицательным.');
    expect(() => checkSteelCorbel({ ...base, bracingSpacingM: 0 })).toThrow('Расстояние между раскреплениями сжатого пояса: значение должно быть больше нуля.');
    expect(CORBEL_LOAD_KIND_LABELS.both).toContain('равномерная');
  });
});
