import { PLATFORM_ID, PLATFORM_VERSION } from '../../core/identity';
import type { ProjectRegistry } from '../../core/projects/model';
import { database, DATABASE_SCHEMA_VERSION } from '../database/database';
import { readBackup } from './backupService';
import { createZip, utf8 } from './zip';
import { renderDrawing2DToSvg, renderSectionModelToSvg, renderStructuralModelToSvg } from './vectorExport';
import { base64ToBytes } from '../media/imageCompression';

export interface ProjectMergeReport {
  projectName: string;
  added: number;
  updated: number;
  skippedOlder: number;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Для экспорта пакета проекта требуется безопасный контекст HTTPS.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2, '0')).join('');
}

/** Экспортирует только один проект и все связанные с ним данные в переносимый ZIP-пакет. */
export async function exportProjectPackage(registry: ProjectRegistry, projectId: string): Promise<{ blob: Blob; fileName: string }> {
  const project = registry.projects.find(p => p.id === projectId);
  if (!project) throw new Error('Выбранный проект не найден.');

  const scopedRegistry: ProjectRegistry = {
    projects: [project],
    objects: registry.objects.filter(o => o.projectId === projectId),
    buildings: registry.buildings.filter(b => b.projectId === projectId),
    levels: registry.levels.filter(l => l.projectId === projectId),
    elements: registry.elements.filter(e => e.projectId === projectId),
  };

  const [
    allCalcs, allCalcRevs, normDocuments, normProfiles,
    allGeoms, allGeomRevs, allDraws, allDrawRevs,
    allSecs, allSecRevs, materials, allSolids, allSolidRevs,
    allCases, allActions, allCaseRevs, allActionRevs,
    allCombs, allCombRevs, allStructs, allStructRevs,
    allAssigns, allAssignRevs,
    ptoWorkItems, fieldInspections, fieldAttachments,
    concretePourLogs, workAcceptances, materialBatches, geodeticMeasurements,
    executiveActs, projectParticipants, ptoScheduleItems, weldingLogs, drawingMarkups, ttkTemplates, kokkInspections, pprDocuments,
    idTransferActs, constructionNotices, testReports, installLogs,
    supervisionEntries, prescriptions, ifcModels,
  ] = await Promise.all([
    database.calculations.where('projectId').equals(projectId).toArray(),
    database.calculationRevisions.toArray(),
    database.normDocuments.toArray(),
    database.normProfiles.toArray(),
    database.geometryModels.where('projectId').equals(projectId).toArray(),
    database.geometryRevisions.toArray(),
    database.drawings2D.where('projectId').equals(projectId).toArray(),
    database.drawingRevisions.toArray(),
    database.sectionModels.where('projectId').equals(projectId).toArray(),
    database.sectionRevisions.toArray(),
    database.materials.toArray(),
    database.solidModels.where('projectId').equals(projectId).toArray(),
    database.solidRevisions.toArray(),
    database.loadCases.where('projectId').equals(projectId).toArray(),
    database.loadActions.where('projectId').equals(projectId).toArray(),
    database.loadCaseRevisions.toArray(),
    database.loadActionRevisions.toArray(),
    database.loadCombinations.where('projectId').equals(projectId).toArray(),
    database.loadCombinationRevisions.toArray(),
    database.structuralModels.where('projectId').equals(projectId).toArray(),
    database.structuralModelRevisions.toArray(),
    database.structuralLoadAssignments.where('projectId').equals(projectId).toArray(),
    database.structuralLoadAssignmentRevisions.toArray(),
    database.ptoWorkItems.where('projectId').equals(projectId).toArray(),
    database.fieldInspections.where('projectId').equals(projectId).toArray(),
    database.fieldAttachments.where('projectId').equals(projectId).toArray(),
    database.concretePourLogs.where('projectId').equals(projectId).toArray(),
    database.workAcceptances.where('projectId').equals(projectId).toArray(),
    database.materialBatches.where('projectId').equals(projectId).toArray(),
    database.geodeticMeasurements.where('projectId').equals(projectId).toArray(),
    database.executiveActs.where('projectId').equals(projectId).toArray(),
    database.projectParticipants.where('projectId').equals(projectId).toArray(),
    database.ptoScheduleItems.where('projectId').equals(projectId).toArray(),
    database.weldingLogs.where('projectId').equals(projectId).toArray(),
    database.drawingMarkups.where('projectId').equals(projectId).toArray(),
    database.ttkTemplates.where('projectId').equals(projectId).toArray(),
    database.kokkInspections.where('projectId').equals(projectId).toArray(),
    database.pprDocuments.where('projectId').equals(projectId).toArray(),
    database.idTransferActs.where('projectId').equals(projectId).toArray(),
    database.constructionNotices.where('projectId').equals(projectId).toArray(),
    database.testReports.where('projectId').equals(projectId).toArray(),
    database.installLogs.where('projectId').equals(projectId).toArray(),
    database.supervisionEntries.where('projectId').equals(projectId).toArray(),
    database.prescriptions.where('projectId').equals(projectId).toArray(),
    database.ifcModels.where('projectId').equals(projectId).toArray(),
  ]);

  const calcIds = new Set(allCalcs.map(c => c.id));
  const geomIds = new Set(allGeoms.map(g => g.id));
  const drawIds = new Set(allDraws.map(d => d.id));
  const secIds = new Set(allSecs.map(s => s.id));
  const solidIds = new Set(allSolids.map(s => s.id));
  const caseIds = new Set(allCases.map(c => c.id));
  const actIds = new Set(allActions.map(a => a.id));
  const combIds = new Set(allCombs.map(c => c.id));
  const structIds = new Set(allStructs.map(s => s.id));
  const assignIds = new Set(allAssigns.map(a => a.id));

  const payload = {
    registry: scopedRegistry,
    calculations: allCalcs,
    calculationRevisions: allCalcRevs.filter(r => calcIds.has(r.taskId)),
    normDocuments,
    normProfiles,
    geometryModels: allGeoms,
    geometryRevisions: allGeomRevs.filter(r => geomIds.has(r.modelId)),
    drawings2D: allDraws,
    drawingRevisions: allDrawRevs.filter(r => drawIds.has(r.drawingId)),
    sectionModels: allSecs,
    sectionRevisions: allSecRevs.filter(r => secIds.has(r.sectionId)),
    materials,
    solidModels: allSolids,
    solidRevisions: allSolidRevs.filter(r => solidIds.has(r.solidId)),
    loadCases: allCases,
    loadActions: allActions,
    loadCaseRevisions: allCaseRevs.filter(r => caseIds.has(r.loadCaseId)),
    loadActionRevisions: allActionRevs.filter(r => actIds.has(r.loadActionId)),
    loadCombinations: allCombs,
    loadCombinationRevisions: allCombRevs.filter(r => combIds.has(r.combinationId)),
    structuralModels: allStructs,
    structuralModelRevisions: allStructRevs.filter(r => structIds.has(r.modelId)),
    structuralLoadAssignments: allAssigns,
    structuralLoadAssignmentRevisions: allAssignRevs.filter(r => assignIds.has(r.assignmentId)),
    ptoWorkItems,
    fieldInspections,
    fieldAttachments: fieldAttachments.map(({ dataBase64: _ignored, ...rest }) => rest),
    concretePourLogs,
    workAcceptances,
    materialBatches,
    geodeticMeasurements,
    executiveActs,
    projectParticipants,
    ptoScheduleItems,
    weldingLogs,
    drawingMarkups,
    ttkTemplates,
    kokkInspections,
    pprDocuments,
    idTransferActs,
    constructionNotices,
    testReports,
    installLogs,
    supervisionEntries,
    prescriptions,
    ifcModels,
  };

  const attachmentEntries: Array<{ path: string; data: Uint8Array }> = [];
  const vectorEntries: Array<{ path: string; data: Uint8Array }> = [];
  const manifestFiles: Array<{ path: string; size: number; sha256: string }> = [];
  for (const att of fieldAttachments) {
    const bytes = base64ToBytes(att.dataBase64);
    const path = `attachments/${att.id}`;
    attachmentEntries.push({ path, data: bytes });
    manifestFiles.push({ path, size: bytes.length, sha256: await sha256(bytes) });
  }

  const vectorCatalog: Array<{ kind: string; id: string; name: string; revision: number; path: string }> = [];
  for (const drw of allDraws) {
    const svgBytes = utf8.encode(renderDrawing2DToSvg(drw));
    const path = `vectors/drawing-${drw.id}.svg`;
    vectorEntries.push({ path, data: svgBytes });
    manifestFiles.push({ path, size: svgBytes.length, sha256: await sha256(svgBytes) });
    vectorCatalog.push({ kind: 'drawing2d', id: drw.id, name: drw.name, revision: drw.revision, path });
  }
  for (const sec of allSecs) {
    const svgBytes = utf8.encode(renderSectionModelToSvg(sec));
    const path = `vectors/section-${sec.id}.svg`;
    vectorEntries.push({ path, data: svgBytes });
    manifestFiles.push({ path, size: svgBytes.length, sha256: await sha256(svgBytes) });
    vectorCatalog.push({ kind: 'section', id: sec.id, name: sec.name, revision: sec.revision, path });
  }
  for (const sm of allStructs) {
    const svgBytes = utf8.encode(renderStructuralModelToSvg(sm));
    const path = `vectors/structural-${sm.id}.svg`;
    vectorEntries.push({ path, data: svgBytes });
    manifestFiles.push({ path, size: svgBytes.length, sha256: await sha256(svgBytes) });
    vectorCatalog.push({ kind: 'structural', id: sm.id, name: sm.name, revision: sm.revision, path });
  }
  if (vectorCatalog.length > 0) {
    const idxBytes = utf8.encode(JSON.stringify({ projectId, projectName: project.name, schemas: vectorCatalog }, null, 2));
    const path = 'vectors/index.json';
    vectorEntries.push({ path, data: idxBytes });
    manifestFiles.push({ path, size: idxBytes.length, sha256: await sha256(idxBytes) });
  }

  const data = utf8.encode(JSON.stringify(payload, null, 2));
  const manifest = {
    format: 'engineering-office-pro-backup',
    formatVersion: 1,
    platform: PLATFORM_ID,
    appVersion: PLATFORM_VERSION,
    schemaVersion: DATABASE_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    files: [{ path: 'data/registry.json', size: data.length, sha256: await sha256(data) }, ...manifestFiles],
  };

  const archive = createZip([
    { path: 'manifest.json', data: utf8.encode(JSON.stringify(manifest, null, 2)) },
    { path: 'data/registry.json', data },
    ...attachmentEntries,
    ...vectorEntries,
  ]);
  const safeCode = project.code.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'project';
  return {
    blob: new Blob([archive], { type: 'application/zip' }),
    fileName: `project-${safeCode}-${new Date().toISOString().slice(0, 10)}.zip`,
  };
}

interface VersionedEntity {
  id: string;
  revision?: number;
  updatedAt?: string;
  createdAt?: string;
}

function shouldReplace(existing: VersionedEntity | undefined, incoming: VersionedEntity): 'add' | 'update' | 'skip' {
  if (!existing) return 'add';
  const rEx = existing.revision ?? 0;
  const rIn = incoming.revision ?? 0;
  if (rIn > rEx) return 'update';
  if (rIn < rEx) return 'skip';
  const tEx = Date.parse(existing.updatedAt ?? existing.createdAt ?? '') || 0;
  const tIn = Date.parse(incoming.updatedAt ?? incoming.createdAt ?? '') || 0;
  return tIn > tEx ? 'update' : 'skip';
}

/** Выполняет умное слияние ZIP-пакета проекта в существующую БД без удаления чужих проектов. */
export async function mergeProjectPackage(file: Blob): Promise<ProjectMergeReport> {
  const pkg = await readBackup(file);
  if (pkg.registry.projects.length === 0) throw new Error('В пакете отсутствует проект.');
  const projectName = pkg.registry.projects.map(p => p.name).join(', ');
  let added = 0;
  let updated = 0;
  let skippedOlder = 0;

  const mergeTable = async <T extends VersionedEntity>(
    table: { get: (id: string) => Promise<T | undefined>; put: (row: T) => Promise<unknown> },
    rows: T[],
  ) => {
    for (const row of rows) {
      const existing = await table.get(row.id);
      const decision = shouldReplace(existing, row);
      if (decision === 'add') {
        await table.put(row);
        added += 1;
      } else if (decision === 'update') {
        await table.put(row);
        updated += 1;
      } else {
        skippedOlder += 1;
      }
    }
  };

  await database.transaction('rw', [
    database.projects, database.objects, database.buildings, database.levels, database.elements,
    database.calculations, database.calculationRevisions, database.normDocuments, database.normProfiles,
    database.geometryModels, database.geometryRevisions, database.drawings2D, database.drawingRevisions,
    database.sectionModels, database.sectionRevisions, database.materials, database.solidModels, database.solidRevisions,
    database.loadCases, database.loadActions, database.loadCaseRevisions, database.loadActionRevisions,
    database.loadCombinations, database.loadCombinationRevisions, database.structuralModels, database.structuralModelRevisions,
    database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions,
    database.ptoWorkItems, database.fieldInspections, database.fieldAttachments, database.concretePourLogs,
    database.workAcceptances, database.materialBatches, database.geodeticMeasurements,
    database.executiveActs, database.projectParticipants,
    database.ptoScheduleItems, database.weldingLogs, database.drawingMarkups,
    database.ttkTemplates, database.kokkInspections, database.pprDocuments, database.idTransferActs, database.constructionNotices, database.testReports, database.installLogs,
    database.supervisionEntries, database.prescriptions, database.ifcModels,
  ], async () => {
    await mergeTable(database.projects, pkg.registry.projects);
    await mergeTable(database.objects, pkg.registry.objects);
    await mergeTable(database.buildings, pkg.registry.buildings);
    await mergeTable(database.levels, pkg.registry.levels);
    await mergeTable(database.elements, pkg.registry.elements);
    await mergeTable(database.calculations, pkg.calculations);
    if (pkg.calculationRevisions.length) await database.calculationRevisions.bulkPut(pkg.calculationRevisions);
    await mergeTable(database.normDocuments, pkg.normDocuments);
    await mergeTable(database.normProfiles, pkg.normProfiles);
    await mergeTable(database.geometryModels, pkg.geometryModels);
    if (pkg.geometryRevisions.length) await database.geometryRevisions.bulkPut(pkg.geometryRevisions);
    await mergeTable(database.drawings2D, pkg.drawings2D);
    if (pkg.drawingRevisions.length) await database.drawingRevisions.bulkPut(pkg.drawingRevisions);
    await mergeTable(database.sectionModels, pkg.sectionModels);
    if (pkg.sectionRevisions.length) await database.sectionRevisions.bulkPut(pkg.sectionRevisions);
    await mergeTable(database.materials, pkg.materials);
    await mergeTable(database.solidModels, pkg.solidModels);
    if (pkg.solidRevisions.length) await database.solidRevisions.bulkPut(pkg.solidRevisions);
    await mergeTable(database.loadCases, pkg.loadCases);
    await mergeTable(database.loadActions, pkg.loadActions);
    if (pkg.loadCaseRevisions.length) await database.loadCaseRevisions.bulkPut(pkg.loadCaseRevisions);
    if (pkg.loadActionRevisions.length) await database.loadActionRevisions.bulkPut(pkg.loadActionRevisions);
    await mergeTable(database.loadCombinations, pkg.loadCombinations);
    if (pkg.loadCombinationRevisions.length) await database.loadCombinationRevisions.bulkPut(pkg.loadCombinationRevisions);
    await mergeTable(database.structuralModels, pkg.structuralModels);
    if (pkg.structuralModelRevisions.length) await database.structuralModelRevisions.bulkPut(pkg.structuralModelRevisions);
    await mergeTable(database.structuralLoadAssignments, pkg.structuralLoadAssignments);
    if (pkg.structuralLoadAssignmentRevisions.length) await database.structuralLoadAssignmentRevisions.bulkPut(pkg.structuralLoadAssignmentRevisions);
    await mergeTable(database.ptoWorkItems, pkg.ptoWorkItems);
    await mergeTable(database.fieldInspections, pkg.fieldInspections);
    await mergeTable(database.fieldAttachments, pkg.fieldAttachments);
    await mergeTable(database.concretePourLogs, pkg.concretePourLogs);
    await mergeTable(database.workAcceptances, pkg.workAcceptances);
    await mergeTable(database.materialBatches, pkg.materialBatches);
    await mergeTable(database.geodeticMeasurements, pkg.geodeticMeasurements);
    await mergeTable(database.executiveActs, pkg.executiveActs);
    await mergeTable(database.ptoScheduleItems, pkg.ptoScheduleItems);
    await mergeTable(database.weldingLogs, pkg.weldingLogs);
    await mergeTable(database.drawingMarkups, pkg.drawingMarkups);
    await mergeTable(database.ttkTemplates, pkg.ttkTemplates);
    await mergeTable(database.kokkInspections, pkg.kokkInspections);
    await mergeTable(database.pprDocuments, pkg.pprDocuments);
    await mergeTable(database.constructionNotices, pkg.constructionNotices);
    await mergeTable(database.testReports, pkg.testReports);
    await mergeTable(database.installLogs, pkg.installLogs);
    await mergeTable(database.supervisionEntries, pkg.supervisionEntries);
    await mergeTable(database.prescriptions, pkg.prescriptions);
    await mergeTable(database.ifcModels, pkg.ifcModels);
    for (const transfer of pkg.idTransferActs) {
      const existing = await database.idTransferActs.get(transfer.projectId);
      const decision = shouldReplace(existing ? { id: existing.projectId, revision: existing.revision, updatedAt: existing.updatedAt } : undefined, { id: transfer.projectId, revision: transfer.revision, updatedAt: transfer.updatedAt });
      if (decision === 'add') { await database.idTransferActs.put(transfer); added += 1; }
      else if (decision === 'update') { await database.idTransferActs.put(transfer); updated += 1; }
      else skippedOlder += 1;
    }
    for (const tpl of pkg.projectParticipants) {
      const existing = await database.projectParticipants.get(tpl.projectId);
      const decision = shouldReplace(existing ? { id: existing.projectId, revision: existing.revision, updatedAt: existing.updatedAt } : undefined, { id: tpl.projectId, revision: tpl.revision, updatedAt: tpl.updatedAt });
      if (decision === 'add') { await database.projectParticipants.put(tpl); added += 1; }
      else if (decision === 'update') { await database.projectParticipants.put(tpl); updated += 1; }
      else skippedOlder += 1;
    }
  });

  return { projectName, added, updated, skippedOlder };
}
