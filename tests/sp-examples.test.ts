import { describe, expect, it } from 'vitest';
import {
  SP_EXAMPLES,
  SP_EXAMPLE_LIST,
  compareSpExample,
  evaluateSpExampleCheck,
  getSpExample,
} from '../src/core/calculations/spExamples';

describe('разобранные примеры из СП для экранов расчётов', () => {
  it('содержит примеры по всем заявленным направлениям с исходными данными и решением', () => {
    const ids = SP_EXAMPLE_LIST.map(example => example.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining([
      'beam-simple',
      'rc-slab-two-way',
      'rc-column-eccentric',
      'steel-column-buckling',
      'masonry-pier',
      'footing-bearing',
      'fire-rc-slab',
      'ventilation-air-exchange',
      'thermal-wall-sp50',
      'heat-loss-room',
    ]));

    for (const example of SP_EXAMPLE_LIST) {
      expect(example.title.length).toBeGreaterThan(10);
      expect(example.source.length).toBeGreaterThan(10);
      expect(example.summary.length).toBeGreaterThan(20);
      expect(example.given.length).toBeGreaterThan(1);
      expect(example.solution.length).toBeGreaterThan(1);
      expect(example.checks.length).toBeGreaterThan(0);
      expect(Object.keys(example.inputs).length).toBeGreaterThan(2);
      expect(example.solution.every(step => Boolean(step.formula) && Boolean(step.result))).toBe(true);
      expect(example.checks.every(check => check.unit.length > 0 && Number.isFinite(check.expectedValue))).toBe(true);
      expect(getSpExample(example.id)).toBe(example);
    }

    expect(getSpExample('missing')).toBeNull();
    expect(getSpExample('')).toBeNull();
  });

  it('сравнивает расчёт с эталоном и учитывает допуск', () => {
    const example = SP_EXAMPLES['beam-simple'];
    const expected: Record<string, number> = {};
    for (const check of example.checks) expected[check.key] = check.expectedValue;

    const ok = compareSpExample(example, expected);
    expect(ok.allCalculated).toBe(true);
    expect(ok.allPassed).toBe(true);
    expect(ok.checks.every(item => item.passed && item.absError === 0)).toBe(true);

    const wrong = compareSpExample(example, { maxMoment: 60, maxDeflection: expected.maxDeflection });
    expect(wrong.allCalculated).toBe(true);
    expect(wrong.allPassed).toBe(false);
    expect(wrong.checks.find(item => item.check.key === 'maxMoment')?.passed).toBe(false);
    expect(wrong.checks.find(item => item.check.key === 'maxMoment')?.absError).toBeCloseTo(6, 9);

    const missing = compareSpExample(example, { maxMoment: 54 });
    expect(missing.allCalculated).toBe(false);
    expect(missing.checks.find(item => item.check.key === 'maxDeflection')?.actualValue).toBeNull();
    expect(evaluateSpExampleCheck(example.checks[0], undefined).passed).toBe(false);
  });

  it('кнопка подстановки получает строковые значения полей для всех примеров', () => {
    for (const example of SP_EXAMPLE_LIST) {
      for (const value of Object.values(example.inputs)) {
        expect(value).not.toBeNull();
        expect(value).not.toBeUndefined();
      }
    }
    expect(String(SP_EXAMPLES['thermal-wall-sp50'].inputs.tIn)).toBe('20');
    expect(String(SP_EXAMPLES['ventilation-air-exchange'].inputs.volumeM3)).toBe('48');
    expect(String(SP_EXAMPLES['fire-rc-slab'].inputs.buildingDegree)).toBe('II');
  });
});
