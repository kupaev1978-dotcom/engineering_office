import type { CalculationRevision, CalculationTask } from '../../core/calculations/model';
import type { NormDocument, NormativeProfile } from '../../core/norms/model';
import { buildBuiltInNormDocuments, NORM_CATALOG_ACTUALITY_DATE } from '../../core/norms/normCatalog';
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
  allRevisions: () => database.calculationRevisions.toArray(),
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
  /**
   * Заполняет/обновляет реестр встроенным каталогом нормативной базы.
   * Пользовательские документы не изменяются; встроенные записи обновляются до текущей версии каталога.
   */
  async syncCatalogDocuments(): Promise<{ added: number; updated: number; total: number }> {
    const builtIn = buildBuiltInNormDocuments();
    const existing = await database.normDocuments.toArray();
    const existingById = new Map(existing.map(doc => [doc.id, doc] as const));
    let added = 0;
    let updated = 0;
    const timestamp = new Date().toISOString();
    const prepared: NormDocument[] = [];
    for (const doc of builtIn) {
      const previous = existingById.get(doc.id);
      if (!previous) added += 1;
      else if (previous.registryUpdatedAt !== NORM_CATALOG_ACTUALITY_DATE || previous.edition !== doc.edition) updated += 1;
      prepared.push({ ...doc, updatedAt: timestamp });
    }
    if (prepared.length > 0) await database.normDocuments.bulkPut(prepared);
    return { added, updated, total: builtIn.length };
  },
  async countBuiltInDocuments(): Promise<number> {
    const all = await database.normDocuments.toArray();
    return all.filter(doc => doc.builtIn).length;
  },
};
