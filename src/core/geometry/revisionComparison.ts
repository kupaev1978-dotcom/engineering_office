export interface MetricChange { key: string; before: number | null; after: number | null; delta: number | null; relativePercent: number | null; }
/** Compare numeric engineering metrics without mutating either immutable snapshot. */
export function compareNumericMetrics(before: Record<string, unknown>, after: Record<string, unknown>): MetricChange[] {
 const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
 return keys.filter(key => (typeof before[key] === 'number' && Number.isFinite(before[key])) || (typeof after[key] === 'number' && Number.isFinite(after[key]))).map(key => {
  const a = typeof before[key] === 'number' && Number.isFinite(before[key]) ? before[key] as number : null;
  const b = typeof after[key] === 'number' && Number.isFinite(after[key]) ? after[key] as number : null;
  const delta = a !== null && b !== null ? b - a : null;
  return { key, before: a, after: b, delta, relativePercent: delta !== null && a !== null && a !== 0 ? delta / Math.abs(a) * 100 : null };
 });
}
