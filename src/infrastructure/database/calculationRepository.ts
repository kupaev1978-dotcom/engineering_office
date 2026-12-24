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
  async saveMany(records: ReadonlyArray<{ task: CalculationTask; revision?: CalculationRevision }>) {
    if (records.length === 0) return;
    const revisions = records
      .map(record => record.revision)
      .filter((revision): revision is CalculationRevision => Boolean(revision));
    // Каждый bulkPut выполняется в собственной транзакции: в Safari/WebKit явная общая
    // транзакция с несколькими await может закрываться раньше второй записи.
    await database.calculations.bulkPut(records.map(record => record.task));
    if (revisions.length > 0) await database.calculationRevisions.bulkPut(revisions);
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
