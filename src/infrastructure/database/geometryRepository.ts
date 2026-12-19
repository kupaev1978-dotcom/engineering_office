import { database } from './database';
import type { GeometryModel, GeometryRevision } from '../../core/geometry/model';
export const geometryRepository = {
 async list(projectId?:string):Promise<GeometryModel[]>{ const rows=await database.geometryModels.toArray(); return (projectId?rows.filter(x=>x.projectId===projectId):rows).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)); },
 async save(model:GeometryModel, revision?:GeometryRevision):Promise<void>{ await database.transaction('rw',database.geometryModels,database.geometryRevisions,async()=>{await database.geometryModels.put(model);if(revision) await database.geometryRevisions.put(revision);}); },
 async remove(id:string):Promise<void>{await database.transaction('rw',database.geometryModels,database.geometryRevisions,async()=>{await database.geometryModels.delete(id);await database.geometryRevisions.where('modelId').equals(id).delete();});}
};
