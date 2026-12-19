import type { Coordinate2D } from '../editor/model';
import type { SectionGeometry, SectionMetrics, SectionModel, SectionRegion, SectionRevision, SectionRing } from './model';

const EPS = 1e-10;
const uuid = () => globalThis.crypto.randomUUID();
const now = () => new Date().toISOString();
const finite = (p: Coordinate2D) => Number.isFinite(p.x) && Number.isFinite(p.y);
const cross = (a: Coordinate2D,b: Coordinate2D,c: Coordinate2D) => (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const near = (a: Coordinate2D,b: Coordinate2D) => Math.hypot(a.x-b.x,a.y-b.y) <= EPS;
function onSegment(p:Coordinate2D,a:Coordinate2D,b:Coordinate2D):boolean {
  return Math.abs(cross(a,b,p))<=EPS && p.x>=Math.min(a.x,b.x)-EPS && p.x<=Math.max(a.x,b.x)+EPS && p.y>=Math.min(a.y,b.y)-EPS && p.y<=Math.max(a.y,b.y)+EPS;
}
function segmentsIntersect(a:Coordinate2D,b:Coordinate2D,c:Coordinate2D,d:Coordinate2D):boolean {
  const abC=cross(a,b,c), abD=cross(a,b,d), cdA=cross(c,d,a), cdB=cross(c,d,b);
  if (((abC>EPS&&abD< -EPS)||(abC< -EPS&&abD>EPS)) && ((cdA>EPS&&cdB< -EPS)||(cdA< -EPS&&cdB>EPS))) return true;
  return (Math.abs(abC)<=EPS&&onSegment(c,a,b))||(Math.abs(abD)<=EPS&&onSegment(d,a,b))||(Math.abs(cdA)<=EPS&&onSegment(a,c,d))||(Math.abs(cdB)<=EPS&&onSegment(b,c,d));
}
function ringEdges(r:SectionRing):Array<[Coordinate2D,Coordinate2D]> { return r.points.map((p,i)=>[p,r.points[(i+1)%r.points.length]]); }
function signedArea(r:SectionRing):number { let s=0; for(let i=0;i<r.points.length;i++){const a=r.points[i],b=r.points[(i+1)%r.points.length];s+=a.x*b.y-b.x*a.y;} return s/2; }
function validateRing(r:SectionRing,label:string):void {
  if(!r||!Array.isArray(r.points)||r.points.length<3) throw new TypeError(`${label}: требуется не менее трёх вершин.`);
  if(r.points.some(p=>!p||!finite(p))) throw new TypeError(`${label}: координаты должны быть конечными числами.`);
  for(let i=0;i<r.points.length;i++) if(near(r.points[i],r.points[(i+1)%r.points.length])) throw new TypeError(`${label}: соседние вершины не должны совпадать.`);
  const edges=ringEdges(r);
  for(let i=0;i<edges.length;i++) for(let j=i+1;j<edges.length;j++) {
    if(j===i+1||(i===0&&j===edges.length-1)) continue;
    if(segmentsIntersect(...edges[i],...edges[j])) throw new TypeError(`${label}: обнаружено самопересечение или касание контура.`);
  }
  for(let i=0;i<r.points.length;i++) {
    const a=r.points[(i+r.points.length-1)%r.points.length],b=r.points[i],c=r.points[(i+1)%r.points.length];
    const ab={x:b.x-a.x,y:b.y-a.y},bc={x:c.x-b.x,y:c.y-b.y};
    if(Math.abs(cross(a,b,c))<=EPS && ab.x*bc.x+ab.y*bc.y < -EPS) throw new TypeError(`${label}: соседние рёбра накладываются друг на друга.`);
  }
  if(Math.abs(signedArea(r))<=EPS) throw new TypeError(`${label}: площадь контура должна быть больше нуля.`);
}
/** Returns 1 inside, 0 on boundary, -1 outside. */
function pointInRing(p:Coordinate2D,r:SectionRing):1|0|-1 {
  let inside=false;
  for(let i=0,j=r.points.length-1;i<r.points.length;j=i++) {
    const a=r.points[j],b=r.points[i]; if(onSegment(p,a,b)) return 0;
    if(((a.y>p.y)!==(b.y>p.y)) && p.x < (b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside?1:-1;
}
function ringsIntersect(a:SectionRing,b:SectionRing):boolean { return ringEdges(a).some(e1=>ringEdges(b).some(e2=>segmentsIntersect(...e1,...e2))); }
function validateRegion(region:SectionRegion,index:number):void {
  validateRing(region.outer,`Внешний контур ${index+1}`);
  region.holes.forEach((hole,i)=>{
    validateRing(hole,`Отверстие ${i+1} в области ${index+1}`);
    if(ringsIntersect(region.outer,hole)||hole.points.some(p=>pointInRing(p,region.outer)!==1)) throw new TypeError(`Отверстие ${i+1} должно полностью находиться внутри внешнего контура и не касаться его.`);
    for(let j=0;j<i;j++) if(ringsIntersect(hole,region.holes[j])||pointInRing(hole.points[0],region.holes[j])!==-1||pointInRing(region.holes[j].points[0],hole)!==-1) throw new TypeError('Отверстия не должны пересекаться, касаться или содержать друг друга.');
  });
}
function ringMoments(r:SectionRing):{area:number;cx:number;cy:number;perimeter:number} {
  let twiceA=0,cx6=0,cy6=0,perimeter=0;
  for(let i=0;i<r.points.length;i++){const a=r.points[i],b=r.points[(i+1)%r.points.length],c=a.x*b.y-b.x*a.y;twiceA+=c;cx6+=(a.x+b.x)*c;cy6+=(a.y+b.y)*c;perimeter+=Math.hypot(b.x-a.x,b.y-a.y);}
  const signed=twiceA/2; return {area:signed,cx:cx6/(6*signed),cy:cy6/(6*signed),perimeter};
}
export function validateSectionGeometry(geometry:SectionGeometry):void {
  if(!geometry||!Array.isArray(geometry.regions)||geometry.regions.length===0) throw new TypeError('Сечение должно содержать хотя бы одну область.');
  geometry.regions.forEach(validateRegion);
  for(let i=0;i<geometry.regions.length;i++) for(let j=0;j<i;j++) {
    const a=geometry.regions[i].outer,b=geometry.regions[j].outer;
    if(ringsIntersect(a,b)||pointInRing(a.points[0],b)!==-1||pointInRing(b.points[0],a)!==-1) throw new TypeError('Составные области не должны пересекаться, касаться или перекрывать друг друга.');
  }
}
export function calculateSectionMetrics(geometry:SectionGeometry):SectionMetrics {
  validateSectionGeometry(geometry);
  let area=0,firstX=0,firstY=0,perimeter=0,holeCount=0;
  for(const region of geometry.regions) {
    const outer=ringMoments(region.outer), outerArea=Math.abs(outer.area); area+=outerArea; firstX+=outerArea*outer.cx; firstY+=outerArea*outer.cy; perimeter+=outer.perimeter;
    for(const hole of region.holes){const m=ringMoments(hole);const a=Math.abs(m.area);area-=a;firstX-=a*m.cx;firstY-=a*m.cy;perimeter+=m.perimeter;holeCount++;}
  }
  if(!Number.isFinite(area)||area<=EPS) throw new TypeError('Итоговая площадь сечения должна быть больше нуля.');
  const centroid={x:firstX/area,y:firstY/area};
  return {areaM2:area,perimeterM:perimeter,centroid,componentCount:geometry.regions.length,holeCount,firstMomentXM3:firstY,firstMomentYM3:firstX};
}
export function calculateSectionSecondMoments(geometry: SectionGeometry): {
  ixM4: number;
  iyM4: number;
  wxMinM3: number;
  wyMinM3: number;
} {
  const metrics = calculateSectionMetrics(geometry);
  const ringOriginSecondMoments = (r: SectionRing) => {
    let twiceA = 0;
    let ix12 = 0;
    let iy12 = 0;
    for (let i = 0; i < r.points.length; i += 1) {
      const a = r.points[i];
      const b = r.points[(i + 1) % r.points.length];
      const c = a.x * b.y - b.x * a.y;
      twiceA += c;
      ix12 += (a.y * a.y + a.y * b.y + b.y * b.y) * c;
      iy12 += (a.x * a.x + a.x * b.x + b.x * b.x) * c;
    }
    const sign = twiceA >= 0 ? 1 : -1;
    return { ix0: (sign * ix12) / 12, iy0: (sign * iy12) / 12 };
  };
  let ix0 = 0;
  let iy0 = 0;
  let maxDy = 0;
  let maxDx = 0;
  for (const region of geometry.regions) {
    const outer = ringOriginSecondMoments(region.outer);
    ix0 += outer.ix0;
    iy0 += outer.iy0;
    for (const p of region.outer.points) {
      maxDx = Math.max(maxDx, Math.abs(p.x - metrics.centroid.x));
      maxDy = Math.max(maxDy, Math.abs(p.y - metrics.centroid.y));
    }
    for (const hole of region.holes) {
      const hm = ringOriginSecondMoments(hole);
      ix0 -= hm.ix0;
      iy0 -= hm.iy0;
    }
  }
  const ixM4 = Math.max(0, ix0 - metrics.areaM2 * metrics.centroid.y ** 2);
  const iyM4 = Math.max(0, iy0 - metrics.areaM2 * metrics.centroid.x ** 2);
  return {
    ixM4,
    iyM4,
    wxMinM3: maxDy > EPS ? ixM4 / maxDy : 0,
    wyMinM3: maxDx > EPS ? iyM4 / maxDx : 0,
  };
}

export function createSectionModel(args:{projectId:string;name:string;geometry:SectionGeometry}):SectionModel {
  if(!args.projectId.trim()||!args.name.trim()) throw new TypeError('Укажите проект и название сечения.');
  const geometry=structuredClone(args.geometry),metrics=calculateSectionMetrics(geometry),t=now();
  return {id:uuid(),projectId:args.projectId,name:args.name.trim(),geometry,metrics,revision:1,createdAt:t,updatedAt:t};
}
export function reviseSectionModel(model:SectionModel,geometry:SectionGeometry):{model:SectionModel;revision:SectionRevision} {
  const cloned=structuredClone(geometry),metrics=calculateSectionMetrics(cloned),t=now(),revisionNumber=model.revision+1;
  const updated={...model,geometry:cloned,metrics,revision:revisionNumber,updatedAt:t};
  return {model:updated,revision:{id:uuid(),sectionId:model.id,revision:revisionNumber,snapshot:structuredClone(updated),createdAt:t}};
}
export function sectionMetricsMatch(geometry:SectionGeometry,metrics:SectionMetrics):boolean {
  const actual=calculateSectionMetrics(geometry);
  return Math.abs(actual.areaM2-metrics.areaM2)<=1e-8 && Math.abs(actual.perimeterM-metrics.perimeterM)<=1e-8 && Math.abs(actual.centroid.x-metrics.centroid.x)<=1e-8 && Math.abs(actual.centroid.y-metrics.centroid.y)<=1e-8 && actual.componentCount===metrics.componentCount && actual.holeCount===metrics.holeCount && Math.abs(actual.firstMomentXM3-metrics.firstMomentXM3)<=1e-8 && Math.abs(actual.firstMomentYM3-metrics.firstMomentYM3)<=1e-8;
}
