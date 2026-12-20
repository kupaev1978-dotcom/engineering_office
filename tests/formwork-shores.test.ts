import { describe, expect, it } from 'vitest';
import {
  evaluateFormworkPourSpeedAndTies,
  type FormworkSpeedAndTiesResult,
} from '../src/core/field/concreteEarth';

const baseArgs = {
  pourHeightM: 3.2,
  pourRateMPerHour: 2.0,
  concreteTempC: 15,
  shieldMaxPressureKPa: 60,
  tieSpacingHorizontalM: 0.9,
  tieSpacingVerticalM: 1.1,
  tieCapacityKN: 90,
};

const hasWarning = (res: FormworkSpeedAndTiesResult, text: string) =>
  res.warnings.some(w => w.includes(text));

describe('Опалубка перекрытия: стойки, прогоны и оборачиваемость', () => {
  it('по умолчанию: стойка 60×3,0 при шаге 1,2×1,2 м и прогон 100×150 на 1,2 м проходят', () => {
    const res = evaluateFormworkPourSpeedAndTies(baseArgs);

    expect(res.deckLoadKPa).toBeCloseTo(9.25, 6);
    expect(res.shoreLoadKN).toBeCloseTo(13.32, 6);
    expect(res.shoreCapacityKN).toBeCloseTo(25, 6);
    expect(res.shoreUtilizationPct).toBeCloseTo(53.28, 4);
    expect(res.passesShoreCapacity).toBe(true);
    expect(res.shoreSpacingPasses).toBe(true);
    expect(res.maxShoreSpacingM).toBeCloseTo(1.6439, 3);

    expect(res.shoreAreaMm2).toBeCloseTo(537.2, 1);
    expect(res.shoreInertiaMm4).toBeCloseTo(218779.7, 0);
    expect(res.shoreSlenderness).toBeCloseTo(148.6, 0);
    expect(res.shoreCriticalLoadKN).toBeCloseTo(49.18, 1);
    expect(res.shoreStabilitySafety).toBeCloseTo(3.69, 2);
    expect(res.passesShoreStability).toBe(true);

    expect(res.ledgerLineLoadKNPerM).toBeCloseTo(11.1, 6);
    expect(res.ledgerSectionModulusCm3).toBeCloseTo(375, 6);
    expect(res.ledgerMomentKNM).toBeCloseTo(1.998, 3);
    expect(res.ledgerBendingStressMPa).toBeCloseTo(5.328, 3);
    expect(res.ledgerDeflectionLimitMm).toBeCloseTo(3.0, 6);
    expect(res.ledgerDeflectionMm).toBeCloseTo(1.066, 2);
    expect(res.ledgerPasses).toBe(true);
    expect(res.maxLedgerSpanM).toBeCloseTo(1.694, 2);
    expect(res.maxLedgerSpanM).toBeGreaterThan(1.2);

    expect(res.formworkTurnover).toBeCloseTo(30 / 7, 6);
    expect(res.formworkSetsNeeded).toBe(5);

    expect(hasWarning(res, 'ПЕРЕГРУЗ СТОЙКИ')).toBe(false);
    expect(hasWarning(res, 'УСТОЙЧИВОСТЬ СТОЕК')).toBe(false);
    expect(hasWarning(res, 'ПРОГОН НЕ ПРОХОДИТ')).toBe(false);
    expect(hasWarning(res, 'ЦИКЛ ОБОРОТА')).toBe(false);
    expect(hasWarning(res, 'Оборачиваемость')).toBe(false);
  });

  it('шаг стоек 2×2 м перегружает стойку: 37,0 кН > 25 кН', () => {
    const res = evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreSpacingXM: 2, shoreSpacingYM: 2 });
    expect(res.shoreLoadKN).toBeCloseTo(37.0, 6);
    expect(res.shoreUtilizationPct).toBeCloseTo(148.0, 6);
    expect(res.passesShoreCapacity).toBe(false);
    expect(res.shoreSpacingPasses).toBe(false);
    expect(hasWarning(res, 'ПЕРЕГРУЗ СТОЙКИ')).toBe(true);
  });

  it('тонкая стойка 48×3,0 мм теряет устойчивость по гибкости (λ > 180)', () => {
    const res = evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreOuterDiaMm: 48, shoreWallMm: 3 });
    expect(res.shoreSlenderness).toBeGreaterThan(180);
    expect(res.passesShoreStability).toBe(false);
    expect(hasWarning(res, 'УСТОЙЧИВОСТЬ СТОЕК')).toBe(true);
  });

  it('высокая стойка H = 6 м: запас по Эйлеру n < 1,5', () => {
    const res = evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreHeightM: 6 });
    expect(res.shoreCriticalLoadKN).toBeCloseTo(12.3, 1);
    expect(res.shoreStabilitySafety).toBeLessThan(1.5);
    expect(res.passesShoreStability).toBe(false);
    expect(hasWarning(res, 'УСТОЙЧИВОСТЬ СТОЕК')).toBe(true);
  });

  it('прогон 50×100 мм на 1,2 м не проходит по σ и прогибу', () => {
    const res = evaluateFormworkPourSpeedAndTies({ ...baseArgs, ledgerWidthMm: 50, ledgerHeightMm: 100 });
    expect(res.ledgerSectionModulusCm3).toBeCloseTo(83.333, 2);
    expect(res.ledgerBendingStressMPa).toBeGreaterThan(13);
    expect(res.ledgerDeflectionMm).toBeGreaterThan(res.ledgerDeflectionLimitMm);
    expect(res.ledgerPasses).toBe(false);
    expect(res.maxLedgerSpanM).toBeLessThan(1.2);
    expect(hasWarning(res, 'ПРОГОН НЕ ПРОХОДИТ')).toBe(true);
  });

  it('оборачиваемость комплектов: цикл больше срока и перегрев > 30 раз', () => {
    const slow = evaluateFormworkPourSpeedAndTies({ ...baseArgs, pouringDurationDays: 5, turnoverCycleDays: 7 });
    expect(slow.formworkTurnover).toBeCloseTo(5 / 7, 6);
    expect(slow.formworkSetsNeeded).toBe(1);
    expect(hasWarning(slow, 'ЦИКЛ ОБОРОТА')).toBe(true);

    const exact = evaluateFormworkPourSpeedAndTies({ ...baseArgs, pouringDurationDays: 21, turnoverCycleDays: 7 });
    expect(exact.formworkTurnover).toBeCloseTo(3, 6);
    expect(exact.formworkSetsNeeded).toBe(3);

    const fast = evaluateFormworkPourSpeedAndTies({ ...baseArgs, pouringDurationDays: 120, turnoverCycleDays: 3 });
    expect(fast.formworkTurnover).toBeCloseTo(40, 6);
    expect(fast.formworkSetsNeeded).toBe(40);
    expect(hasWarning(fast, 'Оборачиваемость')).toBe(true);
  });

  it('шаги расчёта попадают в результат с формулами и нормами', () => {
    const res = evaluateFormworkPourSpeedAndTies(baseArgs);
    expect(res.steps).toHaveLength(4);
    expect(res.steps.map(s => s.stepTitle)).toEqual([
      'Нагрузка на стойку опалубки',
      'Проверка устойчивости стойки',
      'Шаг и сечение прогона',
      'Комплекты и оборачиваемость опалубки',
    ]);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].substitution).toContain('13.32 кН');
    expect(res.steps[3].result).toContain('5 компл.');
  });

  it('валидация входных данных стоек, прогонов и графика', () => {
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, slabThicknessM: 0 }))
      .toThrow('Толщина перекрытия h_пл, м: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, deckLiveLoadKPa: -1 }))
      .toThrow('Нагрузка на настил от рабочих и оборудования, кПа: значение должно быть конечным и неотрицательным.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreSpacingXM: 0 }))
      .toThrow('Шаг стоек вдоль прогона, м: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreSpacingYM: 0 }))
      .toThrow('Шаг рядов стоек, м: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreCapacityKN: 0 }))
      .toThrow('Несущая способность стойки, кН: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreHeightM: 0 }))
      .toThrow('Высота стойки, м: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreOuterDiaMm: 0 }))
      .toThrow('Наружный диаметр стойки, мм: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreWallMm: 0 }))
      .toThrow('Толщина стенки стойки, мм: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, shoreOuterDiaMm: 60, shoreWallMm: 30 }))
      .toThrow('Толщина стенки стойки должна быть меньше половины наружного диаметра.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, ledgerWidthMm: 0 }))
      .toThrow('Ширина прогона b, мм: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, ledgerHeightMm: 0 }))
      .toThrow('Высота прогона h, мм: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, ledgerStrengthMPa: 0 }))
      .toThrow('Расчётное сопротивление изгибу R_и, МПа: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, ledgerEMPa: 0 }))
      .toThrow('Модуль упругости прогона E, МПа: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, pouringDurationDays: 0 }))
      .toThrow('Продолжительность бетонирования по графику, сут: значение должно быть конечным и больше нуля.');
    expect(() => evaluateFormworkPourSpeedAndTies({ ...baseArgs, turnoverCycleDays: 0 }))
      .toThrow('Цикл оборота комплекта опалубки, сут: значение должно быть конечным и больше нуля.');
  });
});
