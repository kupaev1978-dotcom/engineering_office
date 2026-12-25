import { database } from './database';
import type { IfcModelRecord } from '../../core/ifc/model';

export const ifcRepository = {
  list: (projectId?: string) =>
    projectId
      ? database.ifcModels.where('projectId').equals(projectId).sortBy('updatedAt')
      : database.ifcModels.orderBy('updatedAt').toArray(),

  get: (id: string) => database.ifcModels.get(id),

  save: (record: IfcModelRecord) => database.ifcModels.put(record),

  delete: (id: string) => database.ifcModels.delete(id),
};
