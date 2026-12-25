import { database } from './database';
import { assertProjectAreaWritable } from '../access/writeGuard';
import type { IfcModelRecord } from '../../core/ifc/model';

export const ifcRepository = {
  list: (projectId?: string) =>
    projectId
      ? database.ifcModels.where('projectId').equals(projectId).sortBy('updatedAt')
      : database.ifcModels.orderBy('updatedAt').toArray(),

  get: (id: string) => database.ifcModels.get(id),

  save: async (record: IfcModelRecord) => {
    assertProjectAreaWritable(record.projectId, 'exchange');
    return database.ifcModels.put(record);
  },

  delete: async (id: string) => {
    const existing = await database.ifcModels.get(id);
    if (existing) assertProjectAreaWritable(existing.projectId, 'exchange');
    return database.ifcModels.delete(id);
  },
};
