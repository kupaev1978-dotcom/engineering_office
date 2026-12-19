import { database } from './database';
import type { SectionModel, SectionRevision } from '../../core/geometry/sections/model';
export const sectionRepository={
 async list(projectId?:string):Promise<SectionModel[]>{const rows=await database.sectionModels.toArray();return (projectId?rows.filter(x=>x.projectId===projectId):rows).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));},
 async revisions(id:string):Promise<SectionRevision[]>{return (await database.sectionRevisions.where('sectionId').equals(id).toArray()).sort((a,b)=>a.revision-b.revision);},
 async save(model:SectionModel,revision?:SectionRevision):Promise<void>{await database.transaction('rw',database.sectionModels,database.sectionRevisions,async()=>{await database.sectionModels.put(model);if(revision)await database.sectionRevisions.put(revision);});},
 async remove(id:string):Promise<void>{await database.transaction('rw',database.sectionModels,database.sectionRevisions,async()=>{await database.sectionModels.delete(id);await database.sectionRevisions.where('sectionId').equals(id).delete();});}
};
