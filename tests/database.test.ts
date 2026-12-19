import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, describe, expect, it } from 'vitest';
import { DATABASE_SCHEMA_VERSION, database } from '../src/infrastructure/database/database';
import { projectRepository } from '../src/infrastructure/database/projectRepository';
import { EMPTY_PROJECT_REGISTRY, type ProjectRegistry } from '../src/core/projects/model';

const sample: ProjectRegistry = {
  projects: [{ id: 'p-1', code: 'A-01', name: 'Тестовый проект', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  objects: [{ id: 'o-1', projectId: 'p-1', name: 'Площадка', address: '', description: '', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  buildings: [{ id: 'b-1', projectId: 'p-1', objectId: 'o-1', name: 'Корпус А', purpose: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  levels: [{ id: 'l-1', projectId: 'p-1', buildingId: 'b-1', name: '1 этаж', elevationMm: 0, order: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  elements: [{ id: 'e-1', projectId: 'p-1', buildingId: 'b-1', levelId: 'l-1', code: 'К-1', name: 'Колонна', elementType: 'column', source: 'manual', revision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('IndexedDB project repository', () => {
  it('creates current schema version and persists the complete registry', async () => {
    await projectRepository.replace(sample);
    expect(database.verno).toBe(DATABASE_SCHEMA_VERSION);
    expect(await projectRepository.load()).toEqual(sample);
    expect(await database.metadata.get('schemaVersion')).toMatchObject({ value: DATABASE_SCHEMA_VERSION });
  });

  it('replaces all tables atomically at the repository boundary', async () => {
    await projectRepository.replace(sample);
    await projectRepository.replace(EMPTY_PROJECT_REGISTRY);
    expect(await projectRepository.load()).toEqual(EMPTY_PROJECT_REGISTRY);
  });

  it('retains parent-child records across reload-style reads', async () => {
    await projectRepository.replace(sample);
    const loaded = await projectRepository.load();
    expect(loaded.elements[0].levelId).toBe('l-1');
    expect(loaded.levels[0].buildingId).toBe('b-1');
  });

  it('upgrades a version-1 database to current schema and adds metadata', async () => {
    const legacy = new Dexie('engineering-office-pro');
    legacy.version(1).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt',
    });
    await legacy.open();
    await legacy.table('projects').put(sample.projects[0]);
    legacy.close();
    await database.open();
    expect(database.verno).toBe(DATABASE_SCHEMA_VERSION);
    expect(await database.projects.get('p-1')).toEqual(sample.projects[0]);
    expect(await database.metadata.get('schemaVersion')).toMatchObject({ value: DATABASE_SCHEMA_VERSION });
  });

  it('cleans up project-scoped tables and unlinks deleted elements', async () => {
    await projectRepository.replace(sample);
    const now = '2026-01-01T00:00:00.000Z';
    await database.drawings2D.put({ id: 'd-1', projectId: 'p-1', elementId: 'e-1', name: 'План', unit: 'm', entities: [], revision: 1, createdAt: now, updatedAt: now });
    await database.drawingRevisions.put({ id: 'dr-1', drawingId: 'd-1', revision: 1, snapshot: { id: 'd-1', projectId: 'p-1', elementId: 'e-1', name: 'План', unit: 'm', entities: [], revision: 1, createdAt: now, updatedAt: now }, createdAt: now });
    await projectRepository.unlinkDeletedElements(['e-1']);
    const unlinked = await database.drawings2D.get('d-1');
    expect(unlinked?.elementId).toBeNull();
    expect(unlinked?.revision).toBe(2);
    await projectRepository.deleteProjectData('p-1');
    expect(await database.drawings2D.toArray()).toHaveLength(0);
    expect(await database.drawingRevisions.toArray()).toHaveLength(0);
  });
});
