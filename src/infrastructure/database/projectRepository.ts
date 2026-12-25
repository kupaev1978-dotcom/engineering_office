import type { ProjectRegistry } from '../../core/projects/model';
import { EMPTY_PROJECT_REGISTRY } from '../../core/projects/model';
import { database } from './database';

/** Atomic persistence boundary for the complete project registry. */
export const projectRepository = {
  async load(): Promise<ProjectRegistry> {
    const [projects, objects, buildings, levels, elements] = await Promise.all([
      database.projects.toArray(), database.objects.toArray(), database.buildings.toArray(),
      database.levels.toArray(), database.elements.toArray(),
    ]);
    return { projects, objects, buildings, levels, elements };
  },

  async replace(registry: ProjectRegistry): Promise<void> {
    await database.transaction('rw', database.projects, database.objects, database.buildings, database.levels, database.elements, async () => {
      await Promise.all([
        database.projects.clear(), database.objects.clear(), database.buildings.clear(),
        database.levels.clear(), database.elements.clear(),
      ]);
      await Promise.all([
        registry.projects.length ? database.projects.bulkPut(registry.projects) : Promise.resolve(),
        registry.objects.length ? database.objects.bulkPut(registry.objects) : Promise.resolve(),
        registry.buildings.length ? database.buildings.bulkPut(registry.buildings) : Promise.resolve(),
        registry.levels.length ? database.levels.bulkPut(registry.levels) : Promise.resolve(),
        registry.elements.length ? database.elements.bulkPut(registry.elements) : Promise.resolve(),
      ]);
    });
  },

  /** Добавляет или обновляет строки реестра, не затрагивая остальные проекты (для изолированных сценариев). */
  async upsertRegistryRows(registry: ProjectRegistry): Promise<void> {
    await database.transaction('rw', database.projects, database.objects, database.buildings, database.levels, database.elements, async () => {
      await Promise.all([
        registry.projects.length ? database.projects.bulkPut(registry.projects) : Promise.resolve(),
        registry.objects.length ? database.objects.bulkPut(registry.objects) : Promise.resolve(),
        registry.buildings.length ? database.buildings.bulkPut(registry.buildings) : Promise.resolve(),
        registry.levels.length ? database.levels.bulkPut(registry.levels) : Promise.resolve(),
        registry.elements.length ? database.elements.bulkPut(registry.elements) : Promise.resolve(),
      ]);
    });
  },

  /** Удаляет строки структуры одного проекта, не затрагивая другие проекты. */
  async deleteRegistryRows(projectId: string): Promise<void> {
    if (!projectId) return;
    await database.transaction('rw', database.projects, database.objects, database.buildings, database.levels, database.elements, async () => {
      await database.projects.delete(projectId);
      await database.objects.where('projectId').equals(projectId).delete();
      await database.buildings.where('projectId').equals(projectId).delete();
      await database.levels.where('projectId').equals(projectId).delete();
      await database.elements.where('projectId').equals(projectId).delete();
    });
  },

  async clear(): Promise<void> {
    await this.replace(EMPTY_PROJECT_REGISTRY);
  },

  async deleteProjectData(projectId: string): Promise<void> {
    await database.transaction('rw', [
      database.calculations, database.calculationRevisions,
      database.geometryModels, database.geometryRevisions,
      database.drawings2D, database.drawingRevisions,
      database.sectionModels, database.sectionRevisions,
      database.solidModels, database.solidRevisions,
      database.loadCases, database.loadCaseRevisions,
      database.loadActions, database.loadActionRevisions,
      database.loadCombinations, database.loadCombinationRevisions,
      database.structuralModels, database.structuralModelRevisions,
      database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions,
      database.ptoWorkItems, database.fieldInspections, database.fieldAttachments, database.concretePourLogs,
      database.workAcceptances, database.materialBatches, database.geodeticMeasurements,
      database.executiveActs, database.projectParticipants,
      database.ptoScheduleItems, database.weldingLogs, database.drawingMarkups,
      database.ttkTemplates, database.kokkInspections, database.pprDocuments,
      database.idTransferActs, database.constructionNotices, database.testReports, database.installLogs,
      database.supervisionEntries, database.prescriptions, database.ifcModels,
    ], async () => {
      const [calcs, geoms, draws, secs, solids, cases, actions, combs, structs, assigns] = await Promise.all([
        database.calculations.where('projectId').equals(projectId).primaryKeys(),
        database.geometryModels.where('projectId').equals(projectId).primaryKeys(),
        database.drawings2D.where('projectId').equals(projectId).primaryKeys(),
        database.sectionModels.where('projectId').equals(projectId).primaryKeys(),
        database.solidModels.where('projectId').equals(projectId).primaryKeys(),
        database.loadCases.where('projectId').equals(projectId).primaryKeys(),
        database.loadActions.where('projectId').equals(projectId).primaryKeys(),
        database.loadCombinations.where('projectId').equals(projectId).primaryKeys(),
        database.structuralModels.where('projectId').equals(projectId).primaryKeys(),
        database.structuralLoadAssignments.where('projectId').equals(projectId).primaryKeys(),
      ]);
      await Promise.all([
        calcs.length ? database.calculationRevisions.where('taskId').anyOf(calcs).delete() : Promise.resolve(),
        database.calculations.where('projectId').equals(projectId).delete(),
        geoms.length ? database.geometryRevisions.where('modelId').anyOf(geoms).delete() : Promise.resolve(),
        database.geometryModels.where('projectId').equals(projectId).delete(),
        draws.length ? database.drawingRevisions.where('drawingId').anyOf(draws).delete() : Promise.resolve(),
        database.drawings2D.where('projectId').equals(projectId).delete(),
        secs.length ? database.sectionRevisions.where('sectionId').anyOf(secs).delete() : Promise.resolve(),
        database.sectionModels.where('projectId').equals(projectId).delete(),
        solids.length ? database.solidRevisions.where('solidId').anyOf(solids).delete() : Promise.resolve(),
        database.solidModels.where('projectId').equals(projectId).delete(),
        cases.length ? database.loadCaseRevisions.where('loadCaseId').anyOf(cases).delete() : Promise.resolve(),
        database.loadCases.where('projectId').equals(projectId).delete(),
        actions.length ? database.loadActionRevisions.where('loadActionId').anyOf(actions).delete() : Promise.resolve(),
        database.loadActions.where('projectId').equals(projectId).delete(),
        combs.length ? database.loadCombinationRevisions.where('combinationId').anyOf(combs).delete() : Promise.resolve(),
        database.loadCombinations.where('projectId').equals(projectId).delete(),
        structs.length ? database.structuralModelRevisions.where('modelId').anyOf(structs).delete() : Promise.resolve(),
        database.structuralModels.where('projectId').equals(projectId).delete(),
        assigns.length ? database.structuralLoadAssignmentRevisions.where('assignmentId').anyOf(assigns).delete() : Promise.resolve(),
        database.structuralLoadAssignments.where('projectId').equals(projectId).delete(),
        database.ptoWorkItems.where('projectId').equals(projectId).delete(),
        database.fieldInspections.where('projectId').equals(projectId).delete(),
        database.fieldAttachments.where('projectId').equals(projectId).delete(),
        database.concretePourLogs.where('projectId').equals(projectId).delete(),
        database.workAcceptances.where('projectId').equals(projectId).delete(),
        database.materialBatches.where('projectId').equals(projectId).delete(),
        database.geodeticMeasurements.where('projectId').equals(projectId).delete(),
        database.executiveActs.where('projectId').equals(projectId).delete(),
        database.projectParticipants.where('projectId').equals(projectId).delete(),
        database.ptoScheduleItems.where('projectId').equals(projectId).delete(),
        database.weldingLogs.where('projectId').equals(projectId).delete(),
        database.drawingMarkups.where('projectId').equals(projectId).delete(),
        database.ttkTemplates.where('projectId').equals(projectId).delete(),
        database.kokkInspections.where('projectId').equals(projectId).delete(),
        database.pprDocuments.where('projectId').equals(projectId).delete(),
        database.idTransferActs.where('projectId').equals(projectId).delete(),
        database.constructionNotices.where('projectId').equals(projectId).delete(),
        database.testReports.where('projectId').equals(projectId).delete(),
        database.installLogs.where('projectId').equals(projectId).delete(),
        database.supervisionEntries.where('projectId').equals(projectId).delete(),
        database.prescriptions.where('projectId').equals(projectId).delete(),
        database.ifcModels.where('projectId').equals(projectId).delete(),
      ]);
    });
  },

  async unlinkDeletedElements(elementIds: string[]): Promise<void> {
    if (!elementIds.length) return;
    const removed = new Set(elementIds);
    const timestamp = new Date().toISOString();
    await database.transaction('rw', [
      database.geometryModels, database.geometryRevisions,
      database.solidModels, database.solidRevisions,
      database.drawings2D, database.drawingRevisions,
      database.sectionModels, database.sectionRevisions,
      database.calculations,
      database.loadActions, database.loadActionRevisions,
      database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions,
      database.ptoWorkItems, database.fieldInspections, database.concretePourLogs,
      database.materialBatches, database.geodeticMeasurements, database.executiveActs,
      database.weldingLogs, database.kokkInspections, database.drawingMarkups,
      database.ptoScheduleItems, database.installLogs,
    ], async () => {
      const [geoms, solids, draws, secs, calcs, actions, assigns, ptos, insps, pours, batches, geos, acts, welds, kokks, scheduleTasks, installLogs] = await Promise.all([
        database.geometryModels.filter(m => m.elementId !== null && removed.has(m.elementId)).toArray(),
        database.solidModels.filter(m => m.elementId !== null && removed.has(m.elementId)).toArray(),
        database.drawings2D.filter(d => d.elementId != null && removed.has(d.elementId)).toArray(),
        database.sectionModels.filter(s => s.elementId != null && removed.has(s.elementId)).toArray(),
        database.calculations.filter(c => c.elementId !== null && removed.has(c.elementId)).toArray(),
        database.loadActions.filter(a => a.elementId !== null && removed.has(a.elementId)).toArray(),
        database.structuralLoadAssignments.toArray(),
        database.ptoWorkItems.filter(p => p.elementId !== null && removed.has(p.elementId)).toArray(),
        database.fieldInspections.filter(f => f.elementId !== null && removed.has(f.elementId)).toArray(),
        database.concretePourLogs.filter(c => c.elementId !== null && removed.has(c.elementId)).toArray(),
        database.materialBatches.filter(b => b.elementId !== null && removed.has(b.elementId)).toArray(),
        database.geodeticMeasurements.filter(g => g.elementId !== null && removed.has(g.elementId)).toArray(),
        database.executiveActs.filter(a => a.elementId !== null && removed.has(a.elementId)).toArray(),
        database.weldingLogs.filter(w => w.elementId !== null && removed.has(w.elementId)).toArray(),
        database.kokkInspections.filter(k => k.elementId !== null && removed.has(k.elementId)).toArray(),
        database.ptoScheduleItems.filter(t => t.elementId !== null && removed.has(t.elementId)).toArray(),
        database.installLogs.filter(l => l.elementId !== null && removed.has(l.elementId)).toArray(),
      ]);
      for (const w of welds) {
        await database.weldingLogs.put({ ...w, elementId: null, updatedAt: timestamp });
      }
      for (const k of kokks) {
        await database.kokkInspections.put({ ...k, elementId: null, updatedAt: timestamp });
      }
      for (const t of scheduleTasks) {
        await database.ptoScheduleItems.put({ ...t, elementId: null, updatedAt: timestamp });
      }
      for (const l of installLogs) {
        await database.installLogs.put({ ...l, elementId: null, updatedAt: timestamp });
      }
      for (const a of acts) {
        await database.executiveActs.put({ ...a, elementId: null, updatedAt: timestamp });
      }
      for (const b of batches) {
        await database.materialBatches.put({ ...b, elementId: null, updatedAt: timestamp });
      }
      for (const g of geos) {
        await database.geodeticMeasurements.put({ ...g, elementId: null, updatedAt: timestamp });
      }
      for (const p of ptos) {
        await database.ptoWorkItems.put({ ...p, elementId: null, updatedAt: timestamp });
      }
      for (const f of insps) {
        await database.fieldInspections.put({ ...f, elementId: null, updatedAt: timestamp });
      }
      for (const c of pours) {
        await database.concretePourLogs.put({ ...c, elementId: null, updatedAt: timestamp });
      }
      for (const m of geoms) {
        const updated = { ...m, elementId: null, revision: m.revision + 1, updatedAt: timestamp };
        await database.geometryModels.put(updated);
        await database.geometryRevisions.put({ id: crypto.randomUUID(), modelId: m.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: timestamp });
      }
      for (const s of solids) {
        const updated = { ...s, elementId: null, revision: s.revision + 1, updatedAt: timestamp };
        await database.solidModels.put(updated);
        await database.solidRevisions.put({ id: crypto.randomUUID(), solidId: s.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: timestamp });
      }
      for (const d of draws) {
        const updated = { ...d, elementId: null, revision: d.revision + 1, updatedAt: timestamp };
        await database.drawings2D.put(updated);
        await database.drawingRevisions.put({ id: crypto.randomUUID(), drawingId: d.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: timestamp });
      }
      for (const sec of secs) {
        const updated = { ...sec, elementId: null, revision: sec.revision + 1, updatedAt: timestamp };
        await database.sectionModels.put(updated);
        await database.sectionRevisions.put({ id: crypto.randomUUID(), sectionId: sec.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: timestamp });
      }
      for (const c of calcs) {
        await database.calculations.put({ ...c, elementId: null, updatedAt: timestamp });
      }
      for (const a of actions) {
        const updated = { ...a, elementId: null, revision: a.revision + 1, updatedAt: timestamp };
        await database.loadActions.put(updated);
        await database.loadActionRevisions.put({ id: crypto.randomUUID(), loadActionId: a.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: timestamp });
        for (const asg of assigns.filter(item => item.loadActionId === a.id)) {
          const nextAsg = { ...asg, sourceRevision: updated.revision, revision: asg.revision + 1, updatedAt: timestamp };
          await database.structuralLoadAssignments.put(nextAsg);
          await database.structuralLoadAssignmentRevisions.put({ id: crypto.randomUUID(), assignmentId: asg.id, revision: nextAsg.revision, snapshot: structuredClone(nextAsg), createdAt: timestamp });
        }
      }
    });
  },
};
