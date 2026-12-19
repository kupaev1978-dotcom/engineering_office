import { describe, expect, it } from 'vitest';
import { createCalculationTask, captureCalculationSnapshot, validateSnapshot } from '../src/core/calculations/operations';
import type { CalculationGeometryReference } from '../src/core/calculations/model';

describe('geometry references in calculation tasks', () => {
  const reference: CalculationGeometryReference = {
    sourceKind: 'solid', sourceId: 'solid-1', sourceName: 'Колонна К-1', revision: 3,
    projectId: 'project-1', elementId: 'element-1', metrics: { volumeM3: 0.72, massKg: 1800 },
    materialName: 'Бетон', densityKgM3: 2500,
  };
  it('stores immutable source revision references in a task draft', () => {
    const task = createCalculationTask({ projectId: 'project-1', elementId: 'element-1', workspace: 'constructor', moduleId: 'geometry-linked', title: 'Геометрия К-1', engineId: 'geometry', engineVersion: '1.0.0', geometryReferences: [reference] });
    expect(task.geometryReferences).toEqual([reference]);
    expect(task.status).toBe('draft');
  });
  it('copies geometry references into a calculation snapshot and hashes them with inputs', async () => {
    const task = createCalculationTask({ projectId: 'project-1', elementId: 'element-1', workspace: 'constructor', moduleId: 'geometry-linked', title: 'Геометрия К-1', engineId: 'geometry', engineVersion: '1.0.0', geometryReferences: [reference] });
    const snapshot = await captureCalculationSnapshot({ task, inputs: [{ key: 'volume', label: 'Объём', value: 0.72, unitId: 'm3' }], results: [{ key: 'mass', label: 'Масса', value: 1800, unitId: 'kg' }] });
    expect(snapshot.geometryReferences).toEqual([reference]);
    expect(validateSnapshot(snapshot)).toEqual([]);
    const withoutReference = await captureCalculationSnapshot({ task: { ...task, geometryReferences: [] }, inputs: [{ key: 'volume', label: 'Объём', value: 0.72, unitId: 'm3' }], results: [] });
    expect(snapshot.inputHash).not.toBe(withoutReference.inputHash);
  });
  it('rejects non-finite geometry metrics', () => {
    expect(() => createCalculationTask({ projectId: 'project-1', workspace: 'constructor', moduleId: 'geometry-linked', title: 'Bad reference', engineId: 'geometry', engineVersion: '1.0.0', geometryReferences: [{ ...reference, metrics: { volumeM3: Number.NaN } }] })).toThrow();
  });
});
