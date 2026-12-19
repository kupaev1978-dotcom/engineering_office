import { describe, expect, it } from 'vitest';
import { createCalculationTask, validateCalculationDraft, applyCalculationSnapshot, validateSnapshot } from '../src/core/calculations/operations';
import type { CalculationSnapshot } from '../src/core/calculations/model';
const draft = { projectId: 'p1', workspace: 'constructor' as const, moduleId: 'geometry', title: 'Проверка балки', engineId: 'eo.test', engineVersion: '1.0.0', inputs: [{ key: 'length', label: 'Длина', value: 6, unitId: 'm' }] };
describe('calculation contracts', () => {
  it('validates required task metadata', () => { expect(validateCalculationDraft(draft)).toEqual([]); expect(validateCalculationDraft({ ...draft, title: '' })).toContain('Название расчёта обязательно.'); });
  it('creates a draft without pretending to calculate', () => { const task = createCalculationTask(draft); expect(task.status).toBe('draft'); expect(task.currentSnapshot).toBeNull(); expect(task.revision).toBe(0); });
  it('applies immutable snapshot as a new revision', () => {
    const task = createCalculationTask(draft);
    const snapshot: CalculationSnapshot = { schemaVersion: 1, capturedAt: new Date().toISOString(), engineId: task.engineId, engineVersion: task.engineVersion, inputHash: 'a'.repeat(64), inputs: draft.inputs, results: [{ key: 'volume', label: 'Объём', value: 12, unitId: 'm3' }], messages: [], normativeProfile: null, normativeDocuments: [] };
    const applied = applyCalculationSnapshot(task, snapshot); expect(applied.task.status).toBe('calculated'); expect(applied.task.revision).toBe(1); expect(task.currentSnapshot).toBeNull(); expect(validateSnapshot(snapshot)).toEqual([]);
  });
  it('rejects engine version mismatch', () => { const task = createCalculationTask(draft); const snap: CalculationSnapshot = { schemaVersion: 1, capturedAt: '', engineId: task.engineId, engineVersion: '2.0', inputHash: 'a'.repeat(64), inputs: [], results: [], messages: [], normativeProfile: null, normativeDocuments: [] }; expect(() => applyCalculationSnapshot(task, snap)).toThrow(/не совпадает/); });
  it('flags error messages and refuses to apply an invalid snapshot', () => { const task = createCalculationTask(draft); const snap: CalculationSnapshot = { schemaVersion: 1, capturedAt: '', engineId: task.engineId, engineVersion: task.engineVersion, inputHash: 'b'.repeat(64), inputs: [], results: [], messages: [{ code: 'E1', severity: 'error', message: 'Ошибка' }], normativeProfile: null, normativeDocuments: [] }; expect(validateSnapshot(snap)).toContain('Снимок содержит ошибки расчёта.'); expect(() => applyCalculationSnapshot(task, snap)).toThrow(/ошибки расчёта/); });
});
