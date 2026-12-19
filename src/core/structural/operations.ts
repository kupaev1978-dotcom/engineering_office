import type { StructuralModel } from './model';
export interface StructuralValidation { valid: boolean; errors: string[]; warnings: string[]; }
export function validateStructuralModel(model: StructuralModel): StructuralValidation {
 const errors: string[] = [], warnings: string[] = [];
 if (!model.id || !model.projectId || !model.name.trim()) errors.push('Укажите проект и название расчётной схемы.');
 if (!Number.isInteger(model.revision) || model.revision < 1) errors.push('Некорректный номер ревизии схемы.');
 if (!Array.isArray(model.nodes) || !Array.isArray(model.members) || !Array.isArray(model.supports)) return { valid:false, errors:['Состав расчётной схемы имеет неверный формат.'], warnings }; 
 const nodeIds = new Set<string>();
 for (const n of model.nodes) {
  if (!n.id || nodeIds.has(n.id)) errors.push('Идентификаторы узлов должны быть уникальными.');
  nodeIds.add(n.id);
  if (!n.name.trim() || ![n.x,n.y,n.z].every(Number.isFinite)) errors.push(`Узел «${n.name}» содержит некорректные координаты или имя.`);
  if (n.modelId !== model.id) errors.push(`Узел «${n.name}» относится к другой схеме.`);
 }
 const memberIds = new Set<string>();
 for (const m of model.members) {
  if (!m.id || memberIds.has(m.id)) errors.push('Идентификаторы стержней должны быть уникальными.');
  memberIds.add(m.id);
  if (!['bar','beam'].includes(m.kind)) errors.push(`Стержень «${m.name}» имеет неизвестный тип элемента.`);
  if (m.modelId !== model.id || !nodeIds.has(m.startNodeId) || !nodeIds.has(m.endNodeId)) errors.push(`Стержень «${m.name}» ссылается на отсутствующий узел или другую схему.`);
  if (m.startNodeId === m.endNodeId) errors.push(`Стержень «${m.name}» не может соединять узел сам с собой.`);
  if (![m.elasticModulusMPa,m.areaMm2].every(v => Number.isFinite(v) && v > 0)) errors.push(`Для стержня «${m.name}» задайте положительные E и A.`);
  if (m.kind === 'beam' && !(m.inertiaMm4 && Number.isFinite(m.inertiaMm4) && m.inertiaMm4 > 0)) errors.push(`Для балки «${m.name}» требуется положительный момент инерции I.`);
  const a=model.nodes.find(n=>n.id===m.startNodeId), b=model.nodes.find(n=>n.id===m.endNodeId);
  if(a&&b&&Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)<1e-9) errors.push(`Длина стержня «${m.name}» должна быть больше нуля.`);
 }
 const supportNodes = new Set<string>(), supportIds = new Set<string>();
 for (const s of model.supports) {
  if (!s.id || supportIds.has(s.id)) errors.push('Идентификаторы опор должны быть уникальными.');
  supportIds.add(s.id);
  if (!['fixed','pinned','roller-x','roller-y','custom'].includes(s.kind)) errors.push('Указан неизвестный тип опоры.');
  if(s.modelId!==model.id || !nodeIds.has(s.nodeId)) errors.push('Опора ссылается на отсутствующий узел или другую схему.');
  if (supportNodes.has(s.nodeId)) errors.push('Для одного узла допускается одна запись опоры; объедините закрепления.');
  supportNodes.add(s.nodeId);
  const springs = [s.springKxKNPerM, s.springKyKNPerM, s.springRzKNMPerRad];
  if (springs.some(v => v !== undefined && v !== null && (!Number.isFinite(v) || v < 0))) {
    errors.push('Жёсткость упругой опоры должна быть конечным неотрицательным числом.');
  }
  const hasSpring = springs.some(v => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (![s.ux, s.uy, s.uz, s.rx, s.ry, s.rz].some(Boolean) && !hasSpring && !s.rigidRz) {
    errors.push('Опора должна запрещать хотя бы одну степень свободы или задавать упругую жёсткость.');
  }
 }
 if(model.nodes.length<2) warnings.push('Добавьте минимум два узла для формирования стержневой схемы.');
 if(model.members.length===0) warnings.push('В схеме пока нет стержневых элементов.');
 if(model.members.some(m=>m.kind==='beam')) warnings.push('Балочные элементы рассчитываются плоским 2D-рамным решателем (линейная статика); в осевом решателе ферм не участвуют.');
 if(model.members.some(m=>m.kind==='bar')) warnings.push('Для осевых стержней поддерживается только линейный расчёт перемещений и продольных усилий в ядре 2.5 (без изгиба, устойчивости и проверок СП/ГОСТ).');
 if(model.supports.length===0) warnings.push('Не заданы опоры; схема не готова к расчётной постановке.');
 return {valid:errors.length===0,errors,warnings};
}
export function memberLength(model: StructuralModel, memberId: string): number | null {
 const m=model.members.find(v=>v.id===memberId); if(!m)return null;
 const a=model.nodes.find(v=>v.id===m.startNodeId), b=model.nodes.find(v=>v.id===m.endNodeId); if(!a||!b)return null;
 return Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
}
