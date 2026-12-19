import type { StructuralLoadAssignment, StructuralLoadAssignmentRevision } from '../../core/structural/loadAssignments';
import { database } from './database';

export const structuralLoadAssignmentRepository = {
  list: (projectId?: string) => projectId
    ? database.structuralLoadAssignments.where('projectId').equals(projectId).toArray()
    : database.structuralLoadAssignments.toArray(),
  revisions: (assignmentId: string) => database.structuralLoadAssignmentRevisions
    .where('assignmentId').equals(assignmentId).sortBy('revision'),
  async save(item: StructuralLoadAssignment, revision: StructuralLoadAssignmentRevision) {
    await database.transaction('rw', database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions, async () => {
      await database.structuralLoadAssignments.put(item);
      await database.structuralLoadAssignmentRevisions.put(revision);
    });
  },
  async delete(id: string) {
    await database.transaction('rw', database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions, async () => {
      await database.structuralLoadAssignmentRevisions.where('assignmentId').equals(id).delete();
      await database.structuralLoadAssignments.delete(id);
    });
  },
  async deleteByTargets(modelId: string, nodeIds: string[], memberIds: string[]): Promise<number> {
    if (!nodeIds.length && !memberIds.length) return 0;
    const nodeSet = new Set(nodeIds);
    const memberSet = new Set(memberIds);
    return database.transaction('rw', database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions, async () => {
      const matches = await database.structuralLoadAssignments
        .where('structuralModelId').equals(modelId)
        .filter(item => (item.targetKind === 'node' && nodeSet.has(item.targetId)) || (item.targetKind === 'member' && memberSet.has(item.targetId)))
        .toArray();
      if (!matches.length) return 0;
      const ids = matches.map(item => item.id);
      await database.structuralLoadAssignmentRevisions.where('assignmentId').anyOf(ids).delete();
      await database.structuralLoadAssignments.where('id').anyOf(ids).delete();
      return matches.length;
    });
  },
};
