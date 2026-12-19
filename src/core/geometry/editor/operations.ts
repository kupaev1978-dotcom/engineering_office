import type { Coordinate2D, Drawing2D, DrawingEntity, DrawingRevision } from './model';
const uuid = () => globalThis.crypto.randomUUID();
const now = () => new Date().toISOString();
const finitePoint = (p: Coordinate2D) => Number.isFinite(p.x) && Number.isFinite(p.y);
export function distance(a: Coordinate2D,b: Coordinate2D): number { return Math.hypot(b.x-a.x,b.y-a.y); }
export function segmentIntersection(a: Coordinate2D,b: Coordinate2D,c: Coordinate2D,d: Coordinate2D): Coordinate2D | null {
 const rx=b.x-a.x, ry=b.y-a.y, sx=d.x-c.x, sy=d.y-c.y, den=rx*sy-ry*sx;
 if(Math.abs(den)<1e-12)return null;
 const t=((c.x-a.x)*sy-(c.y-a.y)*sx)/den, u=((c.x-a.x)*ry-(c.y-a.y)*rx)/den;
 return t>=0&&t<=1&&u>=0&&u<=1?{x:a.x+t*rx,y:a.y+t*ry}:null;
}
export function snapCoordinate(point:Coordinate2D, entities:DrawingEntity[], tolerance:number):{point:Coordinate2D;snapped:boolean;kind:'point'|'intersection'|'none'} {
 if(!finitePoint(point)||!Number.isFinite(tolerance)||tolerance<0)throw new TypeError('Некорректные координаты или допуск привязки.');
 let best:Coordinate2D|null=null, bestDistance=tolerance, kind:'point'|'intersection'|'none'='none';
 const consider=(candidate:Coordinate2D,type:'point'|'intersection')=>{const d=distance(point,candidate);if(d<=bestDistance){best=candidate;bestDistance=d;kind=type;}};
 const segments:Array<[Coordinate2D,Coordinate2D]>=[];
 for(const entity of entities){if(entity.kind==='point')consider(entity.position,'point');else if(entity.kind==='segment'||entity.kind==='dimension')segments.push([entity.start,entity.end]);else for(let i=1;i<entity.points.length;i++)segments.push([entity.points[i-1],entity.points[i]]);}
 for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){const hit=segmentIntersection(...segments[i],...segments[j]);if(hit)consider(hit,'intersection');}
 return {point:best??point,snapped:best!==null,kind};
}
export function validateDrawingEntities(entities:DrawingEntity[]):void {
 const ids=new Set<string>();
 for(const e of entities){if(!e.id||ids.has(e.id))throw new TypeError('Идентификаторы геометрических объектов должны быть уникальными.');ids.add(e.id);
  if(!e.name.trim())throw new TypeError('Каждый геометрический объект должен иметь название.');
  const pts=e.kind==='point'?[e.position]:(e.kind==='segment'||e.kind==='dimension')?[e.start,e.end]:e.points;
  if(pts.some(p=>!finitePoint(p)))throw new TypeError('Координаты должны быть конечными числами.');
  if((e.kind==='segment'||e.kind==='dimension')&&distance(e.start,e.end)<=1e-12)throw new TypeError('Нулевой отрезок недопустим.');
  if(e.kind==='dimension'&&!Number.isFinite(e.offset))throw new TypeError('Смещение размерной линии должно быть конечным числом.');
  if(e.kind==='polyline'&&(e.points.length<(e.closed?3:2)||e.points.some((p,i)=>i>0&&distance(p,e.points[i-1])<=1e-12)))throw new TypeError(e.closed?'Замкнутый контур должен содержать минимум три различные последовательные точки.':'Полилиния должна содержать минимум две различные последовательные точки.');
 }
}
export function createDrawing(args:{projectId:string;name:string;entities?:DrawingEntity[]}):Drawing2D {if(!args.projectId.trim()||!args.name.trim())throw new TypeError('Укажите проект и название чертежа.');const entities=args.entities??[];validateDrawingEntities(entities);const t=now();return{id:uuid(),projectId:args.projectId,name:args.name.trim(),unit:'m',entities:structuredClone(entities),revision:1,createdAt:t,updatedAt:t};}
export function reviseDrawing(drawing:Drawing2D,entities:DrawingEntity[]):{drawing:Drawing2D;revision:DrawingRevision}{validateDrawingEntities(entities);const t=now(),next={...drawing,entities:structuredClone(entities),revision:drawing.revision+1,updatedAt:t};return{drawing:next,revision:{id:uuid(),drawingId:drawing.id,revision:next.revision,snapshot:structuredClone(next),createdAt:t}};}

export function snapToGrid(point: Coordinate2D, spacing: number): Coordinate2D {
 if (!finitePoint(point) || !Number.isFinite(spacing) || spacing <= 0) throw new TypeError('Шаг сетки должен быть положительным конечным числом.');
 return { x: Math.round(point.x / spacing) * spacing, y: Math.round(point.y / spacing) * spacing };
}
export function closestPointOnSegment(point: Coordinate2D, a: Coordinate2D, b: Coordinate2D): Coordinate2D {
 const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;if(len<=1e-24)return {...a};
 const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/len));return{x:a.x+t*dx,y:a.y+t*dy};
}
export function snapAdvanced(point: Coordinate2D, entities: DrawingEntity[], tolerance: number, gridSpacing?: number): { point: Coordinate2D; kind: 'point'|'intersection'|'midpoint'|'perpendicular'|'grid'|'none' } {
 if (!finitePoint(point) || !Number.isFinite(tolerance) || tolerance < 0) throw new TypeError('Некорректные координаты или допуск привязки.');
 const candidates:Array<{point:Coordinate2D;kind:'point'|'intersection'|'midpoint'|'perpendicular'|'grid'}>=[];
 const segments:Array<[Coordinate2D,Coordinate2D]>=[];
 for(const entity of entities){if(entity.kind==='point')candidates.push({point:entity.position,kind:'point'});else if(entity.kind==='segment'||entity.kind==='dimension')segments.push([entity.start,entity.end]);else for(let i=1;i<entity.points.length;i++)segments.push([entity.points[i-1],entity.points[i]]);}
 for(const [a,b] of segments){candidates.push({point:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},kind:'midpoint'});const foot=closestPointOnSegment(point,a,b);if(distance(point,foot)<=tolerance)candidates.push({point:foot,kind:'perpendicular'});}
 for(let i=0;i<segments.length;i++)for(let j=i+1;j<segments.length;j++){const hit=segmentIntersection(...segments[i],...segments[j]);if(hit)candidates.push({point:hit,kind:'intersection'});}
 if(gridSpacing&&gridSpacing>0)candidates.push({point:snapToGrid(point,gridSpacing),kind:'grid'});
 let best:{point:Coordinate2D;kind:'point'|'intersection'|'midpoint'|'perpendicular'|'grid'}|null=null,bestD=tolerance;
 for(const c of candidates){const d=distance(point,c.point);if(d<=bestD){best=c;bestD=d;}}
 return best??{point,kind:'none'};
}
export function drawingToSvg(drawing: Drawing2D): string {
 const all=drawing.entities.flatMap(e=>{if(e.kind==='point')return [e.position];if(e.kind==='segment')return [e.start,e.end];if(e.kind==='dimension'){const dx=e.end.x-e.start.x,dy=e.end.y-e.start.y,len=Math.hypot(dx,dy);if(len<=1e-12)return [e.start,e.end];const nx=-dy/len*e.offset,ny=dx/len*e.offset;return [e.start,e.end,{x:e.start.x+nx,y:e.start.y+ny},{x:e.end.x+nx,y:e.end.y+ny}];}return e.points;});
 const minX=Math.min(0,...all.map(p=>p.x)),maxX=Math.max(1,...all.map(p=>p.x)),minY=Math.min(0,...all.map(p=>p.y)),maxY=Math.max(1,...all.map(p=>p.y));
 const pad=Math.max((maxX-minX)*.08,(maxY-minY)*.08,.25),w=maxX-minX+2*pad,h=maxY-minY+2*pad;
 const esc=(v:string)=>v.replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]!));
 const layer=(id?:string)=>drawing.layers?.find(l=>l.id===id);
 const body=drawing.entities.map(e=>{const l=layer(e.layerId);if(l&&!l.visible)return '';const color=l?.color??'#279b78';if(e.kind==='point')return `<circle cx="${e.position.x}" cy="${-e.position.y}" r="0.045" fill="${color}"/><text x="${e.position.x+.06}" y="${-e.position.y-.06}" font-size="0.12" fill="${color}">${esc(e.name)}</text>`;if(e.kind==='segment')return `<line x1="${e.start.x}" y1="${-e.start.y}" x2="${e.end.x}" y2="${-e.end.y}" stroke="${color}" stroke-width="0.025"/>`;if(e.kind==='dimension'){const dx=e.end.x-e.start.x,dy=e.end.y-e.start.y,len=Math.hypot(dx,dy);if(len<=1e-12)return '';const nx=-dy/len*e.offset,ny=dx/len*e.offset,a={x:e.start.x+nx,y:e.start.y+ny},b={x:e.end.x+nx,y:e.end.y+ny},m={x:(a.x+b.x)/2,y:(a.y+b.y)/2};return `<g stroke="${color}" fill="${color}" stroke-width="0.012"><line x1="${e.start.x}" y1="${-e.start.y}" x2="${a.x}" y2="${-a.y}"/><line x1="${e.end.x}" y1="${-e.end.y}" x2="${b.x}" y2="${-b.y}"/><line x1="${a.x}" y1="${-a.y}" x2="${b.x}" y2="${-b.y}"/><text x="${m.x}" y="${-m.y-.04}" font-size="0.12" text-anchor="middle">${distance(e.start,e.end).toLocaleString('ru-RU',{maximumFractionDigits:3})} м</text></g>`;}return `<polyline points="${e.points.map(p=>`${p.x},${-p.y}`).join(' ')}${e.closed&&e.points.length?` ${e.points[0].x},${-e.points[0].y}`:''}" fill="none" stroke="${color}" stroke-width="0.025"/>`;}).join('\n');
 return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX-pad} ${-maxY-pad} ${w} ${h}" width="${w*1000}mm" height="${h*1000}mm"><title>${esc(drawing.name)}</title>${body}</svg>`;
}
