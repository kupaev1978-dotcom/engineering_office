import type { StructuralModel, StructuralModelRevision } from '../../core/structural/model';
import { database } from './database';
export const structuralRepository = {
 list: (projectId?: string) => projectId ? database.structuralModels.where('projectId').equals(projectId).toArray() : database.structuralModels.toArray(),
 revisions: (modelId: string) => database.structuralModelRevisions.where('modelId').equals(modelId).sortBy('revision'),
 async save(model: StructuralModel, revision: StructuralModelRevision) {
  await database.transaction('rw', database.structuralModels, database.structuralModelRevisions, async()=>{await database.structuralModels.put(model); await database.structuralModelRevisions.put(revision);});
 },
 async delete(modelId: string) { await database.transaction('rw',database.structuralModels,database.structuralModelRevisions,async()=>{await database.structuralModelRevisions.where('modelId').equals(modelId).delete(); await database.structuralModels.delete(modelId);}); }
};
