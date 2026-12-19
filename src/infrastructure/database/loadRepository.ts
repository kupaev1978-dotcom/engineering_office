import type { LoadAction, LoadActionRevision, LoadCase, LoadCaseRevision } from '../../core/loads/model';
import { database } from './database';
export const loadRepository = {
 listCases: (projectId?: string) => projectId ? database.loadCases.where('projectId').equals(projectId).sortBy('updatedAt') : database.loadCases.orderBy('updatedAt').reverse().toArray(),
 listActions: (loadCaseId?: string) => loadCaseId ? database.loadActions.where('loadCaseId').equals(loadCaseId).sortBy('createdAt') : database.loadActions.orderBy('createdAt').reverse().toArray(),
 revisionsForCase: (id: string) => database.loadCaseRevisions.where('loadCaseId').equals(id).sortBy('revision'), revisionsForAction: (id: string) => database.loadActionRevisions.where('loadActionId').equals(id).sortBy('revision'),
 async saveCase(item: LoadCase, revision: LoadCaseRevision) { await database.transaction('rw', database.loadCases, database.loadCaseRevisions, async () => { await database.loadCases.put(item); await database.loadCaseRevisions.put(revision); }); },
 async saveAction(item: LoadAction, revision: LoadActionRevision) { await database.transaction('rw', database.loadActions, database.loadActionRevisions, async () => { await database.loadActions.put(item); await database.loadActionRevisions.put(revision); }); },
 async deleteCase(id: string) {
  await database.transaction('rw', [database.loadCases, database.loadActions, database.loadCaseRevisions, database.loadActionRevisions, database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions], async () => {
   const actions = await database.loadActions.where('loadCaseId').equals(id).toArray();
   const assignments = await database.structuralLoadAssignments.where('loadCaseId').equals(id).toArray();
   if (assignments.length) {
    await database.structuralLoadAssignmentRevisions.where('assignmentId').anyOf(assignments.map(item => item.id)).delete();
    await database.structuralLoadAssignments.where('loadCaseId').equals(id).delete();
   }
   if (actions.length) {
    await database.loadActionRevisions.where('loadActionId').anyOf(actions.map(item => item.id)).delete();
   }
   await database.loadActions.where('loadCaseId').equals(id).delete();
   await database.loadCaseRevisions.where('loadCaseId').equals(id).delete();
   await database.loadCases.delete(id);
  });
 },
};
