import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DATABASE_SCHEMA_VERSION, database } from '../src/infrastructure/database/database';
import { projectRepository } from '../src/infrastructure/database/projectRepository';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { exportProjectPackage, mergeProjectPackage } from '../src/infrastructure/backup/projectExchange';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import type { ProjectRegistry } from '../src/core/projects/model';

const TS = '2026-12-15T08:00:00.000Z';

const baseRegistry: ProjectRegistry = {
  projects: [{ id: 'p-stage8', code: 'S8-01', name: 'Объект Этап 8', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: TS, updatedAt: TS }],
  objects: [{ id: 'o-1', projectId: 'p-stage8', name: 'Участок 1', address: '', description: '', status: 'active', createdAt: TS, updatedAt: TS }],
  buildings: [{ id: 'b-1', projectId: 'p-stage8', objectId: 'o-1', name: 'Корпус', purpose: '', createdAt: TS, updatedAt: TS }],
  levels: [{ id: 'l-1', projectId: 'p-stage8', buildingId: 'b-1', name: 'Этаж 1', elevationMm: 0, order: 0, createdAt: TS, updatedAt: TS }],
  elements: [{ id: 'el-1', projectId: 'p-stage8', buildingId: 'b-1', levelId: 'l-1', code: 'СТ-1', name: 'Стена наружная', elementType: 'wall', source: 'manual', revision: 1, createdAt: TS, updatedAt: TS }],
};

afterEach(async () => {
  await database.delete({ disableAutoOpen: false });
});

describe('Stage 8 PWA offline reliability, IndexedDB migrations, and vector exchange packages', () => {
  it('migrates legacy IndexedDB v10 with load cases/actions safely to v17 without data loss', async () => {
    const legacy = new Dexie('engineering-office-pro');
    legacy.version(10).stores({
      projects: 'id, code, name, status, updatedAt',
      objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt',
      levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt',
      metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]',
      normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt',
      geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt',
      sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt',
      solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt',
      loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]',
      loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt',
      loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
    });
    await legacy.open();
    await legacy.table('projects').put(baseRegistry.projects[0]);
    await legacy.table('loadCases').put({
      id: 'lc-legacy', projectId: 'p-stage8', name: 'Собственный вес', kind: 'permanent',
      description: '', normDocumentId: null, normReference: '', createdAt: TS, updatedAt: TS, revision: 1,
    });
    legacy.close();

    await database.open();
    expect(database.verno).toBe(DATABASE_SCHEMA_VERSION);
    expect((await database.projects.get('p-stage8'))?.name).toBe('Объект Этап 8');
    expect((await database.loadCases.get('lc-legacy'))?.name).toBe('Собственный вес');
    expect((await database.metadata.get('schemaVersion'))?.value).toBe(DATABASE_SCHEMA_VERSION);
  });

  it('exports unified project ZIP with vector SVGs (drawings, sections, FEM) and merges cleanly onto a blank device', async () => {
    await projectRepository.replace(baseRegistry);
    await database.drawings2D.put({
      id: 'drw-1',
      projectId: 'p-stage8',
      elementId: 'el-1',
      name: 'План кладки',
      unit: 'm',
      entities: [
        { id: 'seg-1', kind: 'segment', name: 'Ось А', start: { x: 0, y: 0 }, end: { x: 6, y: 0 } },
        { id: 'dim-1', kind: 'dimension', name: 'Пролёт', start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, offset: 0.5 },
      ],
      revision: 1,
      createdAt: TS,
      updatedAt: TS,
    });
    await database.sectionModels.put({
      id: 'sec-1',
      projectId: 'p-stage8',
      elementId: null,
      name: 'Короб 400x400',
      geometry: {
        regions: [{
          outer: { points: [{ x: 0, y: 0 }, { x: 0.4, y: 0 }, { x: 0.4, y: 0.4 }, { x: 0, y: 0.4 }] },
          holes: [],
        }],
      },
      metrics: { areaM2: 0.16, perimeterM: 1.6, centroid: { x: 0.2, y: 0.2 }, componentCount: 1, holeCount: 0, firstMomentXM3: 0.032, firstMomentYM3: 0.032 },
      revision: 1,
      createdAt: TS,
      updatedAt: TS,
    });
    await database.structuralModels.put({
      id: 'str-1',
      projectId: 'p-stage8',
      name: 'Рама Р-1',
      description: '',
      nodes: [
        { id: 'n1', modelId: 'str-1', name: '1', x: 0, y: 0, z: 0, createdAt: TS, updatedAt: TS },
        { id: 'n2', modelId: 'str-1', name: '2', x: 5, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      ],
      members: [
        { id: 'm1', modelId: 'str-1', name: 'Б-1', startNodeId: 'n1', endNodeId: 'n2', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 206000, areaMm2: 4000, inertiaMm4: 6e7, startHinge: false, endHinge: true, createdAt: TS, updatedAt: TS },
      ],
      supports: [
        { id: 'sup1', modelId: 'str-1', nodeId: 'n1', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: TS, updatedAt: TS },
      ],
      revision: 1,
      createdAt: TS,
      updatedAt: TS,
    });

    const pkg = await exportProjectPackage(baseRegistry, 'p-stage8');
    const zipEntries = readZip(new Uint8Array(await pkg.blob.arrayBuffer()));
    expect(zipEntries.has('vectors/drawing-drw-1.svg')).toBe(true);
    expect(zipEntries.has('vectors/section-sec-1.svg')).toBe(true);
    expect(zipEntries.has('vectors/structural-str-1.svg')).toBe(true);
    expect(zipEntries.has('vectors/index.json')).toBe(true);
    expect(utf8.decode(zipEntries.get('vectors/drawing-drw-1.svg')!)).toContain('<svg');
    expect(utf8.decode(zipEntries.get('vectors/structural-str-1.svg')!)).toContain('Рама Р-1');

    // Full backup + clean-device wipe + merge/restore verification
    const fullBackup = await createBackup(baseRegistry);
    await database.delete({ disableAutoOpen: false });
    await database.open();
    expect(await database.projects.count()).toBe(0);

    const parsedFull = await readBackup(fullBackup);
    expect(parsedFull.registry.projects[0].code).toBe('S8-01');
    expect(parsedFull.drawings2D).toHaveLength(1);
    expect(parsedFull.structuralModels).toHaveLength(1);

    const report = await mergeProjectPackage(pkg.blob);
    expect(report.projectName).toBe('Объект Этап 8');
    expect(report.added).toBeGreaterThanOrEqual(8);
    expect((await database.structuralModels.get('str-1'))?.name).toBe('Рама Р-1');
    expect((await database.drawings2D.get('drw-1'))?.entities).toHaveLength(2);
  });

  it('ships self-contained offline assets and fonts without external network URLs for iOS Safari flight mode', () => {
    const root = process.cwd();
    const indexHtml = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    expect(indexHtml).not.toMatch(/https?:\/\//i);

    const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('fonts/*');
    expect(viteCfg).toContain('ttf');

    for (const fontName of ['LiberationSans-Regular.ttf', 'LiberationSans-Bold.ttf', 'LiberationMono-Regular.ttf']) {
      const p = path.join(root, 'public', 'fonts', fontName);
      expect(fs.existsSync(p)).toBe(true);
      expect(fs.statSync(p).size).toBeGreaterThan(50_000);
    }
    expect(fs.existsSync(path.join(root, 'public', 'icons', 'app.svg'))).toBe(true);
  });
});
