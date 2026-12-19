import { database } from './database';
import type { MaterialDefinition, SolidModel, SolidRevision } from '../../core/geometry/solids/model';

export const solidRepository = {
  async list(projectId?: string): Promise<SolidModel[]> {
    const rows = await database.solidModels.toArray();
    return (projectId ? rows.filter(row => row.projectId === projectId) : rows).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },
  async save(model: SolidModel, revision?: SolidRevision): Promise<void> {
    await database.transaction('rw', database.solidModels, database.solidRevisions, async () => {
      await database.solidModels.put(model);
      if (revision) await database.solidRevisions.put(revision);
    });
  },
  async remove(id: string): Promise<void> {
    await database.transaction('rw', database.solidModels, database.solidRevisions, async () => {
      await database.solidModels.delete(id);
      await database.solidRevisions.where('solidId').equals(id).delete();
    });
  },
  async listMaterials(): Promise<MaterialDefinition[]> {
    return (await database.materials.toArray()).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  },
  async saveMaterial(material: MaterialDefinition): Promise<void> { await database.materials.put(material); },
  async deleteMaterial(id: string): Promise<void> {
    const existing = await database.materials.get(id);
    if (existing?.isBuiltIn) throw new Error('Встроенные эталонные материалы нельзя удалить.');
    await database.materials.delete(id);
  },
  async seedMaterials(defaults: readonly Omit<MaterialDefinition, 'createdAt' | 'updatedAt'>[]): Promise<void> {
    const timestamp = new Date().toISOString();
    await database.transaction('rw', database.materials, async () => {
      for (const item of defaults) if (!(await database.materials.get(item.id))) await database.materials.put({ ...item, createdAt: timestamp, updatedAt: timestamp });
    });
  },
};
