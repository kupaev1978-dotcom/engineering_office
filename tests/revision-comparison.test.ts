import { describe, expect, it } from 'vitest';
import { compareNumericMetrics } from '../src/core/geometry/revisionComparison';

describe('compareNumericMetrics', () => {
  it('calculates absolute and relative changes', () => {
    expect(compareNumericMetrics({ area: 10, count: 2 }, { area: 12, count: 2 })).toEqual([
      { key: 'area', before: 10, after: 12, delta: 2, relativePercent: 20 },
      { key: 'count', before: 2, after: 2, delta: 0, relativePercent: 0 },
    ]);
  });
  it('handles added, removed, zero and non-numeric metrics', () => {
    expect(compareNumericMetrics({ old: 4, zero: 0, text: 'a' }, { added: 3, zero: 5, text: 'b' })).toEqual([
      { key: 'added', before: null, after: 3, delta: null, relativePercent: null },
      { key: 'old', before: 4, after: null, delta: null, relativePercent: null },
      { key: 'zero', before: 0, after: 5, delta: 5, relativePercent: null },
    ]);
  });
  it('does not mutate source snapshots', () => {
    const before = { area: 1 }, after = { area: 2 };
    compareNumericMetrics(before, after);
    expect(before).toEqual({ area: 1 });
    expect(after).toEqual({ area: 2 });
  });
});
