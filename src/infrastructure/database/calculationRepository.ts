import type { CalculationRevision, CalculationTask } from '../../core/calculations/model';
import type { NormDocument, NormativeProfile } from '../../core/norms/model';
import { database } from './database';
export const calculationRepository = {
  list: () => database.calculations.orderBy('updatedAt').reverse().toArray(),
  get: (id: string) => database.calculations.get(id),
  async save(task: CalculationTask, revision?: CalculationRevision) {
    await database.transaction('rw', database.calculations, database.calculationRevisions, async () => {
      await database.calculations.put(task);
      if (revision) await database.calculationRevisions.put(revision);
    });
  },
  revisions: (taskId: string) => database.calculationRevisions.where('taskId').equals(taskId).sortBy('revision'),
  async remove(id: string) {
    await database.transaction('rw', database.calculations, database.calculationRevisions, async () => {
      await database.calculationRevisions.where('taskId').equals(id).delete();
      await database.calculations.delete(id);
    });
  },
};
export const normativeRepository = {
  listDocuments: () => database.normDocuments.orderBy('designation').toArray(),
  listProfiles: () => database.normProfiles.orderBy('name').toArray(),
  saveDocument: (document: NormDocument) => database.normDocuments.put(document),
  deleteDocument: (id: string) => database.normDocuments.delete(id),
  saveProfile: (profile: NormativeProfile) => database.normProfiles.put(profile),
  deleteProfile: (id: string) => database.normProfiles.delete(id),
};
