import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { afterEach } from 'vitest';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { createZip, utf8 } from '../src/infrastructure/backup/zip';
import { DATABASE_SCHEMA_VERSION, database } from '../src/infrastructure/database/database';
import { PLATFORM_ID, PLATFORM_VERSION } from '../src/core/identity';
import type { ProjectRegistry } from '../src/core/projects/model';
import { createSolidModel } from '../src/core/geometry/solids/operations';
import type { MaterialDefinition } from '../src/core/geometry/solids/model';

const registry: ProjectRegistry = {
  projects: [{ id: 'p-1', code: 'A-01', name: 'Тестовый проект', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  objects: [{ id: 'o-1', projectId: 'p-1', name: 'Площадка', address: '', description: '', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  buildings: [{ id: 'b-1', projectId: 'p-1', objectId: 'o-1', name: 'Корпус А', purpose: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  levels: [{ id: 'l-1', projectId: 'p-1', buildingId: 'b-1', name: '1 этаж', elevationMm: 0, order: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  elements: [{ id: 'e-1', projectId: 'p-1', buildingId: 'b-1', levelId: 'l-1', code: 'К-1', name: 'Колонна', elementType: 'column', source: 'manual', revision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('ZIP backup', () => {
  it('exports and restores the complete project registry', async () => {
    const archive = await createBackup(registry);
    const restored = await readBackup(archive);
    expect(restored.registry).toEqual(registry);
    expect(restored.calculations).toEqual([]);
    expect(restored.calculationRevisions).toEqual([]);
    expect(restored.normDocuments).toEqual([]);
    expect(restored.normProfiles).toEqual([]);
    expect(restored.materials).toEqual([]);
    expect(restored.solidModels).toEqual([]);
    expect(restored.solidRevisions).toEqual([]);
    expect(Number.isFinite(Date.parse(restored.createdAt))).toBe(true);
  });

  it('includes calculation and normative records in the archive', async () => {
    const timestamp = new Date().toISOString();
    await database.calculations.put({ id: 'c-1', projectId: 'p-1', objectId: null, buildingId: null, elementId: null, workspace: 'constructor', moduleId: 'geometry', title: 'Проверка', status: 'draft', engineId: 'eo.core', engineVersion: '1.0.0', inputs: [], currentSnapshot: null, createdAt: timestamp, updatedAt: timestamp, revision: 0 });
    await database.normDocuments.put({ id: 'n-1', type: 'SP', designation: 'СП TEST', title: 'Тестовый документ', edition: '2026', effectiveFrom: null, effectiveTo: null, verification: 'unverified', sourceUrl: null, notes: '', createdAt: timestamp, updatedAt: timestamp });
    const restored = await readBackup(await createBackup(registry));
    expect(restored.calculations.map(item => item.id)).toEqual(['c-1']);
    expect(restored.normDocuments[0].verification).toBe('unverified');
  });


  it('backs up material catalog entries, solids and their snapshots', async () => {
    const timestamp = new Date().toISOString();
    const material: MaterialDefinition = { id: 'mat-1', name: 'Бетон B25 (пример)', category: 'concrete', densityKgM3: 2500, unitPricePerM3: 6000, isBuiltIn: false, createdAt: timestamp, updatedAt: timestamp };
    await database.materials.put(material);
    const solid = createSolidModel({ projectId: 'p-1', name: 'Плита П-1', shape: { kind: 'box', widthM: 4, heightM: 3, depthM: 0.2 }, material });
    await database.solidModels.put(solid);
    await database.solidRevisions.put({ id: 'sr-1', solidId: solid.id, revision: 1, snapshot: structuredClone(solid), createdAt: timestamp });
    const restored = await readBackup(await createBackup(registry));
    expect(restored.materials).toHaveLength(1);
    expect(restored.solidModels[0].metrics.volumeM3).toBeCloseTo(2.4);
    expect(restored.solidRevisions[0].snapshot.id).toBe(solid.id);
  });

  it('rejects a modified archive when its CRC or SHA-256 no longer matches', async () => {
    const archive = await createBackup(registry);
    const bytes = new Uint8Array(await archive.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 0; let changed = false;
    while (offset + 30 < bytes.length && view.getUint32(offset, true) === 0x04034b50) {
      const size = view.getUint32(offset + 18, true);
      const nameLength = view.getUint16(offset + 26, true);
      const extraLength = view.getUint16(offset + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
      const dataStart = offset + 30 + nameLength + extraLength;
      if (name === 'data/registry.json') { bytes[dataStart] ^= 0x01; changed = true; break; }
      offset = dataStart + size;
    }
    expect(changed).toBe(true);
    await expect(readBackup(new Blob([bytes]))).rejects.toThrow();
  });

  it('rejects structurally inconsistent project relationships', async () => {
    const invalid = structuredClone(registry);
    invalid.objects[0].projectId = 'missing-project';
    await expect(createBackup(invalid)).rejects.toThrow(/несогласованные данные/);

    const payloadBytes = utf8.encode(JSON.stringify({ registry: invalid }));
    const digest = await globalThis.crypto.subtle.digest('SHA-256', payloadBytes.slice().buffer);
    const sha256Hex = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
    const manifest = {
      format: 'engineering-office-pro-backup',
      formatVersion: 1,
      platform: PLATFORM_ID,
      appVersion: PLATFORM_VERSION,
      schemaVersion: DATABASE_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      files: [{ path: 'data/registry.json', size: payloadBytes.length, sha256: sha256Hex }],
    };
    const corruptZip = createZip([
      { path: 'manifest.json', data: utf8.encode(JSON.stringify(manifest)) },
      { path: 'data/registry.json', data: payloadBytes },
    ]);
    await expect(readBackup(new Blob([corruptZip]))).rejects.toThrow(/несогласованные данные/);
  });

  it('restores backups with historical revisions whose previously linked element was later unlinked and deleted', async () => {
    const now = '2026-01-01T00:00:00.000Z';
    const drawingV1 = { id: 'd-1', projectId: 'p-1', elementId: 'e-1', name: 'Схема', unit: 'm' as const, entities: [], revision: 1, createdAt: now, updatedAt: now };
    const drawingV2 = { ...drawingV1, elementId: null, revision: 2 };
    await database.drawings2D.put(drawingV2);
    await database.drawingRevisions.put({ id: 'dr-1', drawingId: 'd-1', revision: 1, snapshot: drawingV1, createdAt: now });
    await database.drawingRevisions.put({ id: 'dr-2', drawingId: 'd-1', revision: 2, snapshot: drawingV2, createdAt: now });
    const withoutElement: ProjectRegistry = { ...registry, elements: [] };
    const restored = await readBackup(await createBackup(withoutElement));
    expect(restored.drawings2D[0].elementId).toBeNull();
    expect(restored.drawingRevisions).toHaveLength(2);
  });
});
