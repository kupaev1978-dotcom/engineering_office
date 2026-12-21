import { describe, expect, it } from 'vitest';
import {
  STEEL_LOCAL_MEMBER_LABELS,
  STEEL_WELD_SEAM_LABELS,
  checkSteelLocalStability,
} from '../src/core/structural/steelLocalStability';

const base = {
  memberKind: 'beam' as const,
  heightMm: 500,
  webThicknessMm: 8,
  flangeWidthMm: 200,
  flangeThicknessMm: 12,
  ryMPa: 240,
};

describe('СП 16.13330 · местная устойчивость стенки и полки двутавра', () => {
  it('сварной двутавр 500×200 (t_w=8, t_f=12): стенка и полка проходят без рёбер', () => {
    const res = checkSteelLocalStability(base);
    // h_ef = 500 − 2·12 = 476 мм; ε = √(240/206000) = 0,034133
    expect(res.webHeightMm).toBeCloseTo(476, 6);
    expect(res.webSlenderness).toBeCloseTo((476 / 8) * Math.sqrt(240 / 206000), 6);
    expect(res.webSlenderness).toBeCloseTo(2.031, 2);
    expect(res.webLimit).toBe(3.5); // двусторонние швы, σ_loc = 0
    expect(res.webPasses).toBe(true);
    expect(res.stiffenersRequired).toBe(false);
    // b_ef = (200 − 8)/2 = 96 мм; b_ef/t_f = 8
    expect(res.flangeOverhangMm).toBeCloseTo(96, 6);
    expect(res.flangeSlenderness).toBeCloseTo(8, 6);
    expect(res.flangeLimit).toBeCloseTo(14.65, 2);
    expect(res.flangePasses).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.steps).toHaveLength(6);
    expect(res.warnings.some(w => w.includes('оценочный'))).toBe(true);
  });

  it('тонкая стенка 1000×250 (t_w=5) не проходит: нужны рёбра, шаг и размеры посчитаны', () => {
    const res = checkSteelLocalStability({ ...base, heightMm: 1000, webThicknessMm: 5, flangeWidthMm: 250, flangeThicknessMm: 10 });
    expect(res.webHeightMm).toBeCloseTo(980, 6);
    expect(res.webSlenderness).toBeGreaterThan(6);
    expect(res.webPasses).toBe(false);
    expect(res.stiffenersRequired).toBe(true);
    expect(res.passes).toBe(false);
    // a ≤ 2·h_ef = 1960 мм
    expect(res.stiffenerSpacingMaxMm).toBe(1960);
    // b_r ≥ h_ef/30 + 25 (двустороннее ребро) = 57,7 мм
    expect(res.stiffenerWidthMinMm).toBeCloseTo(57.7, 1);
    // t_r ≥ 2·b_r·√(Ry/E) = 3,94 мм, округляется вверх до 0,1 мм → 4,0 мм
    const rawThicknessMm = 2 * res.stiffenerWidthMinMm * Math.sqrt(240 / 206000);
    expect(rawThicknessMm).toBeCloseTo(3.94, 1);
    expect(res.stiffenerThicknessMinMm).toBeGreaterThanOrEqual(rawThicknessMm);
    expect(res.stiffenerThicknessMinMm).toBe(4);
    expect(res.warnings.some(w => w.includes('поперечные рёбра'))).toBe(true);
    expect(res.warnings.some(w => w.includes('увеличить t_w'))).toBe(true);
  });

  it('односторонние поясные швы снижают предел стенки до 3,2, местное напряжение — до 2,5', () => {
    const single = checkSteelLocalStability({ ...base, weldType: 'single' });
    expect(single.webLimit).toBe(3.2);
    expect(single.stiffenerWidthMinMm).toBeCloseTo(476 / 24 + 40, 1); // h_ef/24 + 40 для односторонних

    const loaded = checkSteelLocalStability({ ...base, hasLocalStress: true });
    expect(loaded.webLimit).toBe(2.5);
    expect(loaded.webLimitNote).toContain('2,5');
  });

  it('широкая тонкая полка не проходит по свесу', () => {
    const res = checkSteelLocalStability({ ...base, heightMm: 400, webThicknessMm: 6, flangeWidthMm: 400, flangeThicknessMm: 8 });
    expect(res.flangeSlenderness).toBeCloseTo(197 / 8, 6); // (400 − 6)/2 = 197
    expect(res.flangeSlenderness).toBeGreaterThan(res.flangeLimit);
    expect(res.flangePasses).toBe(false);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Свес сжатого пояса не проходит'))).toBe(true);
  });

  it('сжатая стойка: предел стенки зависит от гибкости стержня (табл. 22)', () => {
    const short = checkSteelLocalStability({ ...base, memberKind: 'column', heightMm: 300, webThicknessMm: 8, flangeWidthMm: 200, flangeThicknessMm: 12, memberSlenderness: 40 });
    // λ̄ = 40·0,034133 = 1,3653 → λ̄_uw = 1,3 + 0,15·λ̄² = 1,580
    expect(short.memberReducedSlenderness).toBeCloseTo(40 * Math.sqrt(240 / 206000), 6);
    expect(short.webLimit).toBeCloseTo(1.3 + 0.15 * short.memberReducedSlenderness ** 2, 6);
    expect(short.webPasses).toBe(true);

    const slender = checkSteelLocalStability({ ...base, memberKind: 'column', heightMm: 300, webThicknessMm: 8, flangeWidthMm: 200, flangeThicknessMm: 12, memberSlenderness: 100 });
    // λ̄ = 3,413 > 2 → λ̄_uw = 1,2 + 0,35·λ̄ = 2,394 (не более 3,1)
    expect(slender.webLimit).toBeCloseTo(Math.min(3.1, 1.2 + 0.35 * slender.memberReducedSlenderness), 6);
    expect(slender.warnings.some(w => w.includes('поперечные рёбра не повышают'))).toBe(true);
  });

  it('фактический шаг рёбер проверяется против a ≤ 2h_ef', () => {
    const ok = checkSteelLocalStability({ ...base, heightMm: 1000, webThicknessMm: 5, flangeWidthMm: 250, flangeThicknessMm: 10, stiffenerSpacingMm: 1500 });
    expect(ok.stiffenerSpacingOk).toBe(true);
    expect(ok.passes).toBe(false); // стенка всё равно не проходит без увеличения t_w

    const tooWide = checkSteelLocalStability({ ...base, heightMm: 1000, webThicknessMm: 5, flangeWidthMm: 250, flangeThicknessMm: 10, stiffenerSpacingMm: 2500 });
    expect(tooWide.stiffenerSpacingOk).toBe(false);
    expect(tooWide.warnings.some(w => w.includes('превышает допустимый'))).toBe(true);

    const notGiven = checkSteelLocalStability(base);
    expect(notGiven.stiffenerSpacingOk).toBeNull();
  });

  it('проверяет исходные данные и подписи', () => {
    expect(() => checkSteelLocalStability({ ...base, heightMm: 0 })).toThrow('Высота сечения h, мм: значение должно быть больше нуля.');
    expect(() => checkSteelLocalStability({ ...base, webThicknessMm: -1 })).toThrow('Толщина стенки t_w, мм: значение должно быть больше нуля.');
    expect(() => checkSteelLocalStability({ ...base, ryMPa: 0 })).toThrow('Расчётное сопротивление стали Ry, МПа: значение должно быть больше нуля.');
    expect(() => checkSteelLocalStability({ ...base, heightMm: 20, flangeThicknessMm: 12 })).toThrow('Расчётная высота стенки h_ef ≤ 0');
    expect(() => checkSteelLocalStability({ ...base, memberKind: 'column', memberSlenderness: 0 })).toThrow('Гибкость стержня λ: значение должно быть больше нуля.');
    expect(STEEL_LOCAL_MEMBER_LABELS.beam).toContain('балка');
    expect(STEEL_WELD_SEAM_LABELS.single).toContain('Односторонние');
  });
});
