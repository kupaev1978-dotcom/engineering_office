import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/infrastructure/database/database';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import type { ProjectRegistry } from '../src/core/projects/model';
import { createSolidModel } from '../src/core/geometry/solids/operations';
import type { MaterialDefinition } from '../src/core/geometry/solids/model';
import {
  buildWorkItemsFromSolids,
  summarizeWorkSchedule,
  validateFieldInspection,
  validateWorkVolumeItem,
  workScheduleToCsv,
} from '../src/core/pto/operations';
import { bytesToBase64, sha256Hex } from '../src/infrastructure/media/imageCompression';
import { createPprDocument } from '../src/core/pto/ppr';

const stamp = '2026-12-10T00:00:00.000Z';
const registry: ProjectRegistry = {
  projects: [{ id: 'p-1', code: 'S-01', name: 'Корпус 1', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: stamp, updatedAt: stamp }],
  objects: [],
  buildings: [],
  levels: [],
  elements: [{ id: 'e-1', projectId: 'p-1', buildingId: null, levelId: null, code: 'Пм-1', name: 'Плита', elementType: 'slab', source: 'manual', revision: 1, createdAt: stamp, updatedAt: stamp }],
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('PTO documents, field log and attachments backup', () => {
  it('imports work schedule items from 3D solid models and summarizes material variance', () => {
    const concrete: MaterialDefinition = { id: 'mat-c', name: 'Бетон B25', category: 'concrete', densityKgM3: 2500, unitPricePerM3: 7000, isBuiltIn: false, createdAt: stamp, updatedAt: stamp };
    const solid = createSolidModel({ projectId: 'p-1', elementId: 'e-1', name: 'Плита 1 эт', shape: { kind: 'box', widthM: 10, heightM: 5, depthM: 0.2 }, material: concrete });

    const items = buildWorkItemsFromSolids([solid], [], 'p-1');
    expect(items).toHaveLength(1);
    expect(items[0].plannedQuantity).toBeCloseTo(10, 4);
    expect(validateWorkVolumeItem(items[0]).valid).toBe(true);

    // No duplicate import for the same solid
    expect(buildWorkItemsFromSolids([solid], items, 'p-1')).toHaveLength(0);

    items[0].completedQuantity = 5;
    items[0].actualMaterialQty = 11.2; // +1.2 m3 overconsumption vs 10 m3 norm
    const summary = summarizeWorkSchedule(items);
    expect(summary.completionByCostPercent).toBeCloseTo(50, 2);
    expect(summary.materialVarianceTotal).toBeCloseTo(1.2, 4);
    expect(summary.overconsumedItems).toBe(1);

    const csv = workScheduleToCsv(items);
    expect(csv).toContain('ВОР-1');
    expect(csv).toContain('Плита 1 эт');
  });

  it('backs up and restores PTO work items, inspections and binary attachments with SHA-256 verification', async () => {
    const rawPhoto = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6]);
    const hash = await sha256Hex(rawPhoto);
    const attachment = {
      id: 'att-1',
      projectId: 'p-1',
      ownerKind: 'inspection' as const,
      ownerId: 'ins-1',
      fileName: 'slab-check.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: rawPhoto.length,
      sha256: hash,
      dataBase64: bytesToBase64(rawPhoto),
      createdAt: stamp,
    };
    const inspection = {
      id: 'ins-1',
      projectId: 'p-1',
      elementId: 'e-1',
      kind: 'defect' as const,
      title: 'Проверить защитный слой',
      locationAxis: 'А-Б/1-2',
      description: 'Зафиксирован зазор 15 мм вместо 25 мм',
      normativeRef: 'СП 63.13330',
      responsible: 'Иванов И.И.',
      dueDate: '2026-12-20',
      status: 'open' as const,
      attachmentIds: ['att-1'],
      createdAt: stamp,
      updatedAt: stamp,
      revision: 1,
    };
    const workItem = {
      id: 'vor-1',
      projectId: 'p-1',
      elementId: 'e-1',
      code: 'ВОР-1',
      name: 'Бетонирование плиты',
      unitLabel: 'м³' as const,
      plannedQuantity: 20,
      completedQuantity: 10,
      normativeMaterialQty: 20,
      actualMaterialQty: 20.5,
      unitRateCost: 8000,
      sourceSolidId: null,
      sourceSolidRevision: null,
      note: '',
      createdAt: stamp,
      updatedAt: stamp,
      revision: 1,
    };
    expect(validateFieldInspection(inspection).valid).toBe(true);

    await database.fieldAttachments.put(attachment);
    await database.fieldInspections.put(inspection);
    await database.ptoWorkItems.put(workItem);

    const archive = await createBackup(registry);
    const restored = await readBackup(archive);
    expect(restored.ptoWorkItems).toHaveLength(1);
    expect(restored.fieldInspections).toHaveLength(1);
    expect(restored.fieldAttachments).toHaveLength(1);
    expect(restored.fieldAttachments[0].sha256).toBe(hash);
    expect(restored.fieldAttachments[0].dataBase64).toBe(attachment.dataBase64);
  });

  it('backs up and restores PPR documents with section text', async () => {
    const doc = createPprDocument({ projectId: 'p-1', kind: 'general', title: 'ППР на устройство плиты' });
    doc.sections.workers.body = 'График движения рабочих — по данным календарного графика.';
    await database.pprDocuments.put(doc);
    const archive = await createBackup(registry);
    const restored = await readBackup(archive);
    expect(restored.pprDocuments).toHaveLength(1);
    expect(restored.pprDocuments[0].title).toBe('ППР на устройство плиты');
    expect(restored.pprDocuments[0].sections.workers.body).toContain('График движения рабочих');
  });
});
