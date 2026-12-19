import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/infrastructure/database/database';
import { projectRepository } from '../src/infrastructure/database/projectRepository';
import { exportProjectPackage, mergeProjectPackage } from '../src/infrastructure/backup/projectExchange';
import { createStarterProjectTemplate } from '../src/infrastructure/projects/starterTemplate';
import { EMPTY_PROJECT_REGISTRY, type ProjectRegistry } from '../src/core/projects/model';
import { buildSiteAlerts } from '../src/core/pto/alerts';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const ts = '2026-12-10T00:00:00.000Z';

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('per-project smart merge, starter template, and operational alerts', () => {
  it('merges a single exported project package without overwriting unrelated projects', async () => {
    const baseRegistry: ProjectRegistry = {
      projects: [
        { id: 'p-1', code: 'A1', name: 'Корпус А', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: ts, updatedAt: ts },
        { id: 'p-2', code: 'B2', name: 'Корпус Б', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: ts, updatedAt: ts },
      ],
      objects: [], buildings: [], levels: [], elements: [],
    };
    await projectRepository.replace(baseRegistry);
    await ptoRepository.saveWorkItem({
      id: 'w-p1', projectId: 'p-1', elementId: null, code: 'ВОР-1', name: 'Сваи', unitLabel: 'шт',
      plannedQuantity: 20, completedQuantity: 5, normativeMaterialQty: 20, actualMaterialQty: 5,
      unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
    });
    await ptoRepository.saveWorkItem({
      id: 'w-p2', projectId: 'p-2', elementId: null, code: 'ВОР-9', name: 'Кровля (чужой проект)', unitLabel: 'м²',
      plannedQuantity: 100, completedQuantity: 40, normativeMaterialQty: 100, actualMaterialQty: 40,
      unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
    });

    // Export only p-1
    const pkg = await exportProjectPackage(baseRegistry, 'p-1');

    // Locally p-1 advances to revision 2, and p-2 stays untouched; also simulate an incoming older or newer item
    // Reset DB to hold ONLY p-2 plus older p-1 (rev 1) -> actually let's make p-1 in package rev 2 before exporting, or test merge into DB with only p-2!
    await ptoRepository.saveWorkItem({
      id: 'w-p1', projectId: 'p-1', elementId: null, code: 'ВОР-1', name: 'Сваи', unitLabel: 'шт',
      plannedQuantity: 20, completedQuantity: 12, normativeMaterialQty: 20, actualMaterialQty: 12,
      unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: 'Обновлено на объекте', createdAt: ts, updatedAt: '2026-12-12T00:00:00.000Z', revision: 2,
    });
    const pkgUpdated = await exportProjectPackage(baseRegistry, 'p-1');

    // Restore local DB to rev 1 of w-p1 and keep w-p2
    await ptoRepository.saveWorkItem({
      id: 'w-p1', projectId: 'p-1', elementId: null, code: 'ВОР-1', name: 'Сваи', unitLabel: 'шт',
      plannedQuantity: 20, completedQuantity: 5, normativeMaterialQty: 20, actualMaterialQty: 5,
      unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
    });

    const report = await mergeProjectPackage(pkgUpdated.blob);
    expect(report.updated).toBeGreaterThanOrEqual(1);
    const p1Items = await ptoRepository.listWorkItems('p-1');
    const p2Items = await ptoRepository.listWorkItems('p-2');
    expect(p1Items[0].completedQuantity).toBe(12); // updated from incoming rev 2
    expect(p2Items).toHaveLength(1);              // unrelated project preserved untouched!
    expect(p2Items[0].name).toBe('Кровля (чужой проект)');

    // Merging the older rev 1 package must skip w-p1 (not downgrade rev 2 -> rev 1)
    const olderReport = await mergeProjectPackage(pkg.blob);
    expect(olderReport.skippedOlder).toBeGreaterThanOrEqual(1);
    const p1AfterOlder = await ptoRepository.listWorkItems('p-1');
    expect(p1AfterOlder[0].completedQuantity).toBe(12);
  });

  it('builds a valid starter project template and raises site alerts accurately', async () => {
    const starter = await createStarterProjectTemplate(EMPTY_PROJECT_REGISTRY);
    expect(starter.nextRegistry.projects).toHaveLength(1);
    expect(starter.nextRegistry.elements).toHaveLength(3);

    const alerts = buildSiteAlerts({
      projectId: starter.projectId,
      todayIso: '2026-12-15',
      inspections: [{
        id: 'i1', projectId: starter.projectId, elementId: null, kind: 'defect', title: 'Скол защитного слоя',
        locationAxis: 'А/1', description: '', normativeRef: 'СП 63', responsible: 'Прораб', dueDate: '2026-12-10',
        status: 'open', attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
      }],
      pourLogs: [{
        id: 'c1', projectId: starter.projectId, elementId: null, structureName: 'Фундамент', pourDate: '2026-12-14',
        concreteClass: 'B25', volumeM3: 10, targetStrengthPercent: 70, datumTempC: -10,
        readings: [{ id: 'r1', hoursFromPour: 0, tempC: -2, note: '' }], note: '', createdAt: ts, updatedAt: ts, revision: 1,
      }],
      workItems: [{
        id: 'w1', projectId: starter.projectId, elementId: null, code: 'ВОР-1', name: 'Бетон', unitLabel: 'м³',
        plannedQuantity: 10, completedQuantity: 10, normativeMaterialQty: 10, actualMaterialQty: 11.5,
        unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
      }],
      geodeticPoints: [],
      batches: [],
    });

    expect(alerts.some(a => a.severity === 'critical' && a.title.includes('Просрочено'))).toBe(true);
    expect(alerts.some(a => a.severity === 'critical' && a.title.includes('замораживания'))).toBe(true);
    expect(alerts.some(a => a.severity === 'warning' && a.title.includes('Перерасход'))).toBe(true);
  });
});
