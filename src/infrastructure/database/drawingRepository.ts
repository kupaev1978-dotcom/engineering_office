import { database } from './database';
import type { Drawing2D, DrawingRevision } from '../../core/geometry/editor/model';
export const drawingRepository = {
 async list(projectId?:string):Promise<Drawing2D[]>{const rows=await database.drawings2D.toArray();return (projectId?rows.filter(x=>x.projectId===projectId):rows).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));},
 async revisions(id:string):Promise<DrawingRevision[]>{return (await database.drawingRevisions.where('drawingId').equals(id).toArray()).sort((a,b)=>a.revision-b.revision);},
 async save(drawing:Drawing2D,revision?:DrawingRevision):Promise<void>{await database.transaction('rw',database.drawings2D,database.drawingRevisions,async()=>{await database.drawings2D.put(drawing);if(revision)await database.drawingRevisions.put(revision);});},
 async remove(id:string):Promise<void>{await database.transaction('rw',database.drawings2D,database.drawingRevisions,async()=>{await database.drawings2D.delete(id);await database.drawingRevisions.where('drawingId').equals(id).delete();});}
};
