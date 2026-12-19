import { describe, expect, it } from 'vitest';
import {
  evaluateSteelIBeamCatalog,
  STEEL_ANGLE_CATALOG,
  STEEL_CHANNEL_CATALOG,
  STEEL_TUBE_CATALOG,
} from '../src/core/structural/beamBending';
import { checkStripFooting, checkTimberElementSp64 } from '../src/core/structural/loadsAndElements';
import { calculateMeshOrCageSpec, evaluateRebarSchedule } from '../src/core/field/rebarSchedule';
import {
  buildMaterialRequisitionRows,
  buildMaterialRequisitionXlsx,
  buildVorByLevelSummary,
} from '../src/core/pto/formsKsAndSchedule';
import type { ProjectRegistry } from '../src/core/projects/model';
import type { WorkVolumeItem } from '../src/core/pto/model';
import type { MaterialBatchRecord } from '../src/core/pto/workLogs';

describe('Final audit gap-closure modules', () => {
  it('evaluates GOST channels, square tubes, and angles in steel beam checks', () => {
    const channels = evaluateSteelIBeamCatalog({
      spanM: 4, supportKind: 'pinned-pinned', uniformLoadKNM: 12, ryMPa: 240, profiles: STEEL_CHANNEL_CATALOG,
    });
    const tubes = evaluateSteelIBeamCatalog({
      spanM: 4, supportKind: 'pinned-pinned', uniformLoadKNM: 12, ryMPa: 240, profiles: STEEL_TUBE_CATALOG,
    });
    const angles = evaluateSteelIBeamCatalog({
      spanM: 2, supportKind: 'pinned-pinned', uniformLoadKNM: 4, ryMPa: 240, profiles: STEEL_ANGLE_CATALOG,
    });
    expect(channels.some(c => c.passes)).toBe(true);
    expect(tubes.some(c => c.passes)).toBe(true);
    expect(angles.some(c => c.passes)).toBe(true);
  });

  it('checks strip footing pressure + transverse rebar and SP 64 timber bending + column stability', () => {
    const strip = checkStripFooting({
      linearLoadKNPerM: 210, momentKNMPerM: 6, wallThicknessM: 0.3,
      footingWidthBM: 1.5, footingHeightMm: 350, embedmentDepthM: 1.2, soilRKPa: 220,
    });
    expect(strip.pAvgKPa).toBeCloseTo((210 + 20 * 1.5 * 1.2) / 1.5, 2);
    expect(strip.passes).toBe(true);
    expect(strip.requiredAsMm2PerM).toBeGreaterThan(0);

    const timber = checkTimberElementSp64({
      grade: 'grade-2', widthMm: 100, heightMm: 200, spanM: 4,
      uniformLoadKNM: 2.5, axialCompressionKN: 30, effectiveLengthM: 2.8,
    });
    expect(timber.bendingRatio).toBeLessThan(1);
    expect(timber.compRatio).toBeLessThan(1);
    expect(timber.passes).toBe(true);
  });

  it('builds welded meshes (GOST 23279) and spatial rebar cages into BBS schedule items', () => {
    const mesh = calculateMeshOrCageSpec({
      kind: 'mesh', lengthMm: 6000, widthMm: 2000, heightMm: 0,
      longDiaMm: 12, longStepOrCount: 200, transDiaMm: 8, transStepMm: 200,
      quantity: 2, markPrefix: 'С1',
    });
    expect(mesh.longBarsCount).toBe(11);
    expect(mesh.transBarsCount).toBe(31);
    const evaluatedMesh = evaluateRebarSchedule(mesh.scheduleItems);
    expect(evaluatedMesh.grandTotalMassKg).toBeCloseTo(mesh.unitMassKg * 2, 1);

    const cage = calculateMeshOrCageSpec({
      kind: 'cage', lengthMm: 5000, widthMm: 300, heightMm: 450,
      longDiaMm: 16, longStepOrCount: 6, transDiaMm: 8, transStepMm: 200,
      quantity: 1, markPrefix: 'КП1',
    });
    expect(cage.longBarsCount).toBe(6);
    expect(cage.transBarsCount).toBe(26);
  });

  it('builds level-grouped VOR summary and material requisition XLSX from batches', async () => {
    const ts = '2026-12-15T00:00:00.000Z';
    const registry: ProjectRegistry = {
      projects: [{ id: 'p1', code: 'П-1', name: 'Корпус 1', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: ts, updatedAt: ts }],
      objects: [{ id: 'o1', projectId: 'p1', name: 'Объект А', address: '', description: '', status: 'active', createdAt: ts, updatedAt: ts }],
      buildings: [{ id: 'b1', projectId: 'p1', objectId: 'o1', name: 'Блок 1', purpose: '', createdAt: ts, updatedAt: ts }],
      levels: [{ id: 'l1', projectId: 'p1', buildingId: 'b1', name: 'Этаж 2', elevationMm: 3300, order: 2, createdAt: ts, updatedAt: ts }],
      elements: [{ id: 'e1', projectId: 'p1', buildingId: 'b1', levelId: 'l1', code: 'ПМ-2', name: 'Плита 2 этажа', elementType: 'slab', source: 'manual', createdAt: ts, updatedAt: ts, revision: 1 }],
    };
    const workItems: WorkVolumeItem[] = [
      {
        id: 'w1', projectId: 'p1', elementId: 'e1', code: 'ВОР-1', name: 'Бетон B25 плиты',
        unitLabel: 'м³', plannedQuantity: 100, completedQuantity: 50,
        normativeMaterialQty: 102, actualMaterialQty: 52, unitRateCost: 8500,
        sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
      },
    ];
    const batches: MaterialBatchRecord[] = [
      {
        id: 'mat1', projectId: 'p1', elementId: 'e1', materialName: 'Бетон B25',
        supplier: 'БСУ', batchNumber: 'П-10', invoiceRef: 'Паспорт 1',
        deliveryDate: '2026-12-10', quantity: 60, unitLabel: 'м³',
        strength7dMPa: null, strength28dMPa: null, targetClass: 'B25', status: 'accepted',
        note: '', createdAt: ts, updatedAt: ts, revision: 1,
      },
    ];

    const levels = buildVorByLevelSummary(workItems, registry);
    expect(levels).toHaveLength(1);
    expect(levels[0].levelName).toContain('Этаж 2');
    expect(levels[0].plannedCost).toBe(850000);

    const req = buildMaterialRequisitionRows(workItems, batches);
    expect(req[0].deliveredBatchQty).toBe(60);
    expect(req[0].toOrderQty).toBe(42);

    const xlsx = buildMaterialRequisitionXlsx({ projectName: 'Корпус 1', requisitionRows: req, levelRows: levels });
    expect(xlsx.size).toBeGreaterThan(2000);
  });
});
