import type { GeometryKind, GeometryMetrics, GeometryModel, GeometryParameters, GeometryRevision, Point2D } from './model';
const now = () => new Date().toISOString();
const uuid = () => globalThis.crypto.randomUUID();
const finitePositive = (n: number, label: string) => { if (!Number.isFinite(n) || n <= 0) throw new TypeError(`${label}: значение должно быть конечным и больше нуля.`); };
const point = (p: Point2D) => { if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new TypeError('Координаты точки должны быть конечными числами.'); };
function polygonArea(points: Point2D[]): number {
 if (points.length < 3) throw new TypeError('Многоугольник должен содержать не менее трёх вершин.');
 points.forEach(point); let sum = 0;
 for (let i=0;i<points.length;i++){ const a=points[i], b=points[(i+1)%points.length]; sum += a.x*b.y-b.x*a.y; }
 const area = Math.abs(sum)/2; if (area <= Number.EPSILON) throw new TypeError('Площадь многоугольника должна быть больше нуля.'); return area;
}
export function calculateGeometry(p: GeometryParameters): GeometryMetrics {
 switch(p.kind){
  case 'point': point(p.point); return {};
  case 'segment': point(p.start); point(p.end); { const lengthM=Math.hypot(p.end.x-p.start.x,p.end.y-p.start.y); if(lengthM<=0) throw new TypeError('Длина отрезка должна быть больше нуля.'); return {lengthM}; }
  case 'rectangle': finitePositive(p.width,'Ширина'); finitePositive(p.height,'Высота'); return {perimeterM:2*(p.width+p.height),areaM2:p.width*p.height};
  case 'triangle': {
   finitePositive(p.sideA,'Сторона a'); finitePositive(p.sideB,'Сторона b'); finitePositive(p.sideC,'Сторона c');
   if (p.sideA + p.sideB <= p.sideC || p.sideA + p.sideC <= p.sideB || p.sideB + p.sideC <= p.sideA) {
    throw new TypeError('Нарушено неравенство треугольника: сумма двух сторон должна превышать третью.');
   }
   const perimeterM = p.sideA + p.sideB + p.sideC;
   const s = perimeterM / 2;
   return { perimeterM, areaM2: Math.sqrt(s * (s - p.sideA) * (s - p.sideB) * (s - p.sideC)) };
  }
  case 'trapezoid': {
   finitePositive(p.baseA,'Основание a'); finitePositive(p.baseB,'Основание b'); finitePositive(p.height,'Высота h');
   const areaM2 = ((p.baseA + p.baseB) / 2) * p.height;
   const leg = Math.hypot((p.baseA - p.baseB) / 2, p.height);
   return { perimeterM: p.baseA + p.baseB + 2 * leg, areaM2 };
  }
  case 'circle': finitePositive(p.radius,'Радиус'); return {perimeterM:2*Math.PI*p.radius,areaM2:Math.PI*p.radius*p.radius};
  case 'polygon': { const areaM2=polygonArea(p.points); let perimeterM=0; for(let i=0;i<p.points.length;i++){const a=p.points[i],b=p.points[(i+1)%p.points.length];perimeterM+=Math.hypot(b.x-a.x,b.y-a.y);} return {perimeterM,areaM2}; }
  case 'opening-subtraction': {
   finitePositive(p.outerAreaM2,'Общая площадь');
   if (!Number.isFinite(p.openingAreaM2) || p.openingAreaM2 < 0) throw new TypeError('Площадь проёма не может быть отрицательной.');
   if (!Number.isInteger(p.openingCount) || p.openingCount < 0) throw new TypeError('Число проёмов должно быть целым неотрицательным.');
   const net = p.outerAreaM2 - p.openingAreaM2 * p.openingCount;
   if (net < 0) throw new TypeError('Суммарная площадь проёмов превышает общую площадь.');
   return { areaM2: net };
  }
  case 'rectangular-prism': finitePositive(p.width,'Ширина');finitePositive(p.height,'Высота');finitePositive(p.depth,'Глубина');return {areaM2:2*(p.width*p.height+p.width*p.depth+p.height*p.depth),volumeM3:p.width*p.height*p.depth};
  case 'cylinder': finitePositive(p.radius,'Радиус');finitePositive(p.height,'Высота');return {areaM2:2*Math.PI*p.radius*(p.radius+p.height),volumeM3:Math.PI*p.radius*p.radius*p.height};
  case 'section-prismoid': {
   finitePositive(p.area1M2,'Площадь сечения A1');
   finitePositive(p.area2M2,'Площадь сечения A2');
   finitePositive(p.lengthM,'Расстояние L');
   return { lengthM: p.lengthM, volumeM3: ((p.area1M2 + p.area2M2) / 2) * p.lengthM };
  }
 }
}
export function createGeometryModel(args:{projectId:string;elementId?:string|null;name:string;parameters:GeometryParameters}):GeometryModel {
 if(!args.projectId.trim()) throw new TypeError('Не выбран проект.'); if(!args.name.trim()) throw new TypeError('Название геометрической модели обязательно.');
 const metrics=calculateGeometry(args.parameters), timestamp=now();
 return {id:uuid(),projectId:args.projectId,elementId:args.elementId??null,name:args.name.trim(),kind:args.parameters.kind,parameters:structuredClone(args.parameters),unitId:'m',metrics,revision:1,createdAt:timestamp,updatedAt:timestamp};
}
export function reviseGeometryModel(model:GeometryModel,parameters:GeometryParameters):{model:GeometryModel;revision:GeometryRevision}{
 const metrics=calculateGeometry(parameters), timestamp=now(), revisionNumber=model.revision+1;
 const updated={...model,kind:parameters.kind,parameters:structuredClone(parameters),metrics,revision:revisionNumber,updatedAt:timestamp};
 return {model:updated,revision:{id:uuid(),modelId:model.id,revision:revisionNumber,snapshot:structuredClone(updated),createdAt:timestamp}};
}
export function validateGeometryKind(kind: string): kind is GeometryKind { return ['point','segment','rectangle','triangle','trapezoid','circle','polygon','opening-subtraction','rectangular-prism','cylinder','section-prismoid'].includes(kind); }
