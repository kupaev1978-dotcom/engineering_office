import { describe, expect, it } from 'vitest';
import { BUILT_IN_MATERIALS, createSolidModel, reviseSolidModel } from '../src/core/geometry/solids/operations';
import { buildWorkItemsFromSolids, findStaleCalculationTasks, findStaleWorkItems, syncWorkItemsWithSolids } from '../src/core/pto/operations';
import { buildSiteAlerts } from '../src/core/pto/alerts';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../src/core/calculations/calculationExport';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { applyCalculationSnapshot, captureCalculationSnapshot, createCalculationTask } from '../src/core/calculations/operations';

const stamp = '2026-12-15T00:00:00.000Z';

describe('cross-module staleness tracking, step-by-step formulas, and norm metadata', () => {
  it('detects stale VOR items when linked 3D solid is revised and syncs them cleanly', () => {
    const mat = { ...BUILT_IN_MATERIALS[0], unitPricePerM3: 6000, createdAt: stamp, updatedAt: stamp };
    const solid1 = createSolidModel({
      projectId: 'p-1',
      elementId: 'e-1',
      name: 'Плита Пм-1',
      shape: { kind: 'box', widthM: 10, heightM: 0.2, depthM: 6 }, // 12 m3
      material: mat,
    });
    const vor = buildWorkItemsFromSolids([solid1], [], 'p-1');
    expect(vor).toHaveLength(1);
    expect(vor[0].plannedQuantity).toBeCloseTo(12, 4);
    expect(findStaleWorkItems(vor, [solid1])).toHaveLength(0);

    // Designer thickens slab from 200mm to 250mm -> 15 m3 (revision 2)
    const { model: solid2 } = reviseSolidModel(
      solid1,
      { kind: 'box', widthM: 10, heightM: 0.25, depthM: 6 },
      mat,
    );
    const stale = findStaleWorkItems(vor, [solid2]);
    expect(stale).toHaveLength(1);
    expect(stale[0].previousRevision).toBe(1);
    expect(stale[0].currentVolumeM3).toBeCloseTo(15, 4);

    const alerts = buildSiteAlerts({
      projectId: 'p-1',
      inspections: [],
      pourLogs: [],
      workItems: vor,
      geodeticPoints: [],
      batches: [],
      solids: [solid2],
    });
    expect(alerts.some(a => a.id.startsWith('stale-vor-'))).toBe(true);

    const synced = syncWorkItemsWithSolids(vor, [solid2]);
    expect(synced[0].plannedQuantity).toBeCloseTo(15, 4);
    expect(synced[0].sourceSolidRevision).toBe(2);
    expect(findStaleWorkItems(synced, [solid2])).toHaveLength(0);
  });

  it('detects stale geometry references in CalculationTask', async () => {
    const mat = { ...BUILT_IN_MATERIALS[0], createdAt: stamp, updatedAt: stamp };
    const solid1 = createSolidModel({
      projectId: 'p-1',
      elementId: 'e-1',
      name: 'Балка Б-1',
      shape: { kind: 'box', widthM: 6, heightM: 0.5, depthM: 0.3 },
      material: mat,
    });
    const task = createCalculationTask({
      projectId: 'p-1',
      elementId: 'e-1',
      workspace: 'constructor',
      moduleId: 'norm-rc-shear-crack',
      title: 'Проверка Б-1',
      engineId: 'test',
      engineVersion: '1.0.0',
      geometryReferences: [{
        sourceKind: 'solid',
        sourceId: solid1.id,
        sourceName: solid1.name,
        revision: 1,
        projectId: 'p-1',
        elementId: 'e-1',
        metrics: { volumeM3: solid1.metrics.volumeM3 },
      }],
    });
    const snap = await captureCalculationSnapshot({
      task,
      inputs: [{ key: 'V', label: 'Объём', value: solid1.metrics.volumeM3, unitId: 'm3' }],
      results: [{ key: 'm', label: 'Масса', value: solid1.metrics.massKg, unitId: 'kg' }],
    });
    const { task: saved } = applyCalculationSnapshot(task, snap);
    const { model: solid2 } = reviseSolidModel(solid1, { kind: 'box', widthM: 6, heightM: 0.6, depthM: 0.3 }, mat);

    const staleCalcs = findStaleCalculationTasks([saved], [], [solid2]);
    expect(staleCalcs).toHaveLength(1);
    expect(staleCalcs[0].referencedRevision).toBe(1);
    expect(staleCalcs[0].latestRevision).toBe(2);
  });

  it('includes step-by-step formulas and SP clause refs in Word and Excel calculation exports', async () => {
    const rec = await createFieldCalculationRecord({
      projectId: 'p-1',
      moduleId: 'norm-footing',
      title: 'СП 22 Фундамент',
      inputs: [{ key: 'N', label: 'Нагрузка N', value: 600, unitId: 'kN' }],
      results: [{ key: 'pMax', label: 'Давление p_max', value: 217.5, unitId: 'kPa' }],
      steps: [{
        stepTitle: 'Краевое давление под подошвой',
        formula: 'p_max = N_tot / A + |Mx| / Wx',
        substitution: '720 / 4.0 + 50 / 1.333',
        result: '217.5 кПа',
        clauseRef: 'СП 22.13330 п. 5.6.27',
      }],
    });

    const docx = readZip(new Uint8Array(await buildCalculationDocx(rec.task, 'Объект', [rec.revision]).arrayBuffer()));
    const xml = utf8.decode(docx.get('word/document.xml')!);
    expect(xml).toContain('ГОСТ Р 21.101-2026');
    expect(xml).toContain('СП 22.13330 п. 5.6.27');
    expect(xml).toContain('p_max = N_tot / A + |Mx| / Wx');

    const xlsx = readZip(new Uint8Array(await buildCalculationXlsx(rec.task, 'Объект', [rec.revision]).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet2.xml')).toBe(true);
    const wbXml = utf8.decode(xlsx.get('xl/workbook.xml')!);
    expect(wbXml).toContain('Ход расчёта (формулы)');
  });
});
