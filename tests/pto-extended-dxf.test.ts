import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/infrastructure/database/database';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import type { ProjectRegistry } from '../src/core/projects/model';
import { createDrawing } from '../src/core/geometry/editor/operations';
import { drawingToDxf, parseDxfToEntities } from '../src/core/geometry/editor/dxf';
import { evaluateGeodeticPoint, summarizeGeodeticSurvey, validateGeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
import { acceptancesToCsv, sumAcceptancesForItem, validateMaterialBatch, validateWorkAcceptance } from '../src/core/pto/workLogs';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const stamp = '2026-12-10T00:00:00.000Z';
const registry: ProjectRegistry = {
  projects: [{ id: 'p-1', code: 'S-01', name: 'Корпус 1', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: stamp, updatedAt: stamp }],
  objects: [],
  buildings: [],
  levels: [],
  elements: [],
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('geodetic survey, KS-6a acceptances, batches, DXF, and DB v15 backup', () => {
  it('round-trips POINT, LINE, and closed LWPOLYLINE via ASCII DXF', () => {
    const drawing = createDrawing({
      projectId: 'p-1',
      name: 'Оси',
      entities: [
        { id: 'pt1', kind: 'point', name: 'Т1', position: { x: 1.5, y: 2.5 }, layerId: 'layer-main' },
        { id: 'seg1', kind: 'segment', name: 'О1', start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, layerId: 'layer-main' },
        { id: 'poly1', kind: 'polyline', name: 'Контур', points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }], closed: true, layerId: 'layer-main' },
      ],
    });
    const dxf = drawingToDxf(drawing);
    expect(dxf).toContain('LWPOLYLINE');
    const parsed = parseDxfToEntities(dxf, 'layer-main');
    expect(parsed.entities).toHaveLength(3);
    expect(parsed.entities[0].kind).toBe('point');
    expect(parsed.entities[1].kind).toBe('segment');
    expect(parsed.entities[2].kind).toBe('polyline');
    if (parsed.entities[2].kind === 'polyline') {
      expect(parsed.entities[2].closed).toBe(true);
      expect(parsed.entities[2].points).toHaveLength(3);
    }
  });

  it('evaluates geodetic radial plan and elevation tolerances', () => {
    const p1 = {
      id: 'g1', projectId: 'p-1', elementId: null, axisLabel: 'А/1',
      designXM: 0, designYM: 0, dxMm: 9, dyMm: 12, dhMm: 5,
      allowedPlanMm: 15, allowedElevMm: 15, measuredDate: '2026-12-10', note: '', createdAt: stamp, updatedAt: stamp, revision: 1,
    };
    const p2 = { ...p1, id: 'g2', axisLabel: 'Б/1', dxMm: 12, dyMm: 12 }; // radial = 16.97 > 15
    expect(validateGeodeticMeasurement(p1).valid).toBe(true);
    expect(evaluateGeodeticPoint(p1).radialPlanMm).toBeCloseTo(15, 6);
    expect(evaluateGeodeticPoint(p1).passes).toBe(true);
    expect(evaluateGeodeticPoint(p2).passes).toBe(false);
    const sum = summarizeGeodeticSurvey([p1, p2]);
    expect(sum.passing).toBe(1);
    expect(sum.failing).toBe(1);
  });

  it('tracks KS-6a acceptances, updates completedQuantity, and backs up v15 tables', async () => {
    const workItem = {
      id: 'w1', projectId: 'p-1', elementId: null, code: 'ВОР-1', name: 'Бетон', unitLabel: 'м³' as const,
      plannedQuantity: 50, completedQuantity: 0, normativeMaterialQty: 50, actualMaterialQty: 0,
      unitRateCost: 7000, sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: stamp, updatedAt: stamp, revision: 1,
    };
    await ptoRepository.saveWorkItem(workItem);

    const a1 = { id: 'a1', projectId: 'p-1', workItemId: 'w1', acceptedDate: '2026-12-01', quantity: 15, actRef: 'Акт-1', performer: 'Иванов', note: '', createdAt: stamp };
    const a2 = { id: 'a2', projectId: 'p-1', workItemId: 'w1', acceptedDate: '2026-12-15', quantity: 20, actRef: 'Акт-2', performer: 'Иванов', note: '', createdAt: stamp };
    expect(validateWorkAcceptance(a1).valid).toBe(true);
    await ptoRepository.addAcceptance(a1);
    await ptoRepository.addAcceptance(a2);

    const itemsAfter = await ptoRepository.listWorkItems('p-1');
    expect(itemsAfter[0].completedQuantity).toBeCloseTo(35, 6);
    expect(sumAcceptancesForItem([a1, a2], 'w1', '2026-12-10', '2026-12-31')).toBe(20);
    expect(acceptancesToCsv([a1, a2], itemsAfter)).toContain('Акт-2');

    const batch = {
      id: 'b1', projectId: 'p-1', elementId: null, materialName: 'Бетон B25', supplier: 'РБУ-1',
      batchNumber: 'П-9', invoiceRef: 'ТТН-42', deliveryDate: '2026-12-01', quantity: 24, unitLabel: 'м³' as const,
      strength7dMPa: 24.5, strength28dMPa: 33.2, targetClass: 'B25', status: 'accepted' as const, note: '', createdAt: stamp, updatedAt: stamp, revision: 1,
    };
    expect(validateMaterialBatch(batch).valid).toBe(true);
    await ptoRepository.saveBatch(batch);

    const geo = {
      id: 'g1', projectId: 'p-1', elementId: null, axisLabel: 'А/1', designXM: 0, designYM: 0,
      dxMm: 4, dyMm: 3, dhMm: 2, allowedPlanMm: 15, allowedElevMm: 15, measuredDate: '2026-12-05', note: '', createdAt: stamp, updatedAt: stamp, revision: 1,
    };
    await ptoRepository.saveGeodetic(geo);

    const blob = await createBackup(registry);
    const restored = await readBackup(blob);
    expect(restored.workAcceptances).toHaveLength(2);
    expect(restored.materialBatches).toHaveLength(1);
    expect(restored.geodeticMeasurements).toHaveLength(1);
  });
});
