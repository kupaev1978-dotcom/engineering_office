import type { LoadCombination, LoadCombinationRevision } from '../../core/loads/combinationModel';
import { database } from './database';
export const loadCombinationRepository = {
  list: (projectId?: string) => projectId ? database.loadCombinations.where('projectId').equals(projectId).sortBy('updatedAt') : database.loadCombinations.orderBy('updatedAt').reverse().toArray(),
  revisions: (id: string) => database.loadCombinationRevisions.where('combinationId').equals(id).sortBy('revision'),
  async save(item: LoadCombination, revision: LoadCombinationRevision) {
    await database.transaction('rw', database.loadCombinations, database.loadCombinationRevisions, async () => {
      await database.loadCombinations.put(item); await database.loadCombinationRevisions.put(revision);
    });
  },
  async delete(id: string) {
    await database.transaction('rw', database.loadCombinations, database.loadCombinationRevisions, async () => {
      await database.loadCombinationRevisions.where('combinationId').equals(id).delete(); await database.loadCombinations.delete(id);
    });
  },
};
