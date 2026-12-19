import type { LoadAction, LoadCase } from '../loads/model';
import type { StructuralModel } from './model';

export type StructuralLoadTargetKind = 'node' | 'member';
export type StructuralLoadAssignmentKind = 'nodal-force' | 'member-line-load';

export interface StructuralLoadAssignment {
  id: string;
  projectId: string;
  structuralModelId: string;
  loadCaseId: string;
  loadActionId: string;
  targetKind: StructuralLoadTargetKind;
  targetId: string;
  assignmentKind: StructuralLoadAssignmentKind;
  sourceValue: number;
  sourceUnit: 'kN' | 'kN/m' | 'kN/m2';
  value: number;
  unit: 'kN' | 'kN/m';
  axis: 'x' | 'y' | 'z';
  sign: 1 | -1;
  sourceName: string;
  sourceRevision: number;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface StructuralLoadAssignmentRevision {
  id: string;
  assignmentId: string;
  revision: number;
  snapshot: StructuralLoadAssignment;
  createdAt: string;
}

export interface AssignmentValidation { valid: boolean; errors: string[]; warnings: string[]; }

export function validateStructuralLoadAssignment(
  assignment: StructuralLoadAssignment,
  model: StructuralModel,
  loadCase: LoadCase,
  action: LoadAction,
  existing: StructuralLoadAssignment[] = [],
): AssignmentValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (assignment.projectId !== model.projectId || assignment.projectId !== loadCase.projectId || assignment.projectId !== action.projectId)
    errors.push('Проект назначения, схемы, загружения и воздействия должен совпадать.');
  if (assignment.structuralModelId !== model.id) errors.push('Назначение ссылается на другую расчётную схему.');
  if (assignment.loadCaseId !== loadCase.id || action.loadCaseId !== loadCase.id) errors.push('Воздействие должно принадлежать выбранному загружению.');
  if (assignment.loadActionId !== action.id) errors.push('Назначение ссылается на другое воздействие.');
  if (!Number.isFinite(assignment.value) || assignment.value <= 0) errors.push('Значение назначения должно быть положительным и конечным.');
  if (assignment.axis !== 'x' && assignment.axis !== 'y' && assignment.axis !== 'z') errors.push('Не задана глобальная ось нагрузки.');
  if (assignment.sign !== 1 && assignment.sign !== -1) errors.push('Знак нагрузки должен быть явно задан.');
  if (assignment.sourceValue !== action.value || assignment.sourceUnit !== action.unit || assignment.sourceRevision !== action.revision)
    errors.push('Снимок исходного воздействия не соответствует его текущей версии.');
  if (assignment.axis !== action.axis || assignment.sign !== action.sign) errors.push('Направление и знак должны соответствовать исходному воздействию.');
  if (assignment.targetKind === 'node') {
    if (action.distribution !== 'point') errors.push('На узел можно назначить только сосредоточенное воздействие.');
    if (assignment.assignmentKind !== 'nodal-force' || assignment.unit !== 'kN' || action.unit !== 'kN') errors.push('Для узла допустима только сила в кН.');
    if (!model.nodes.some(node => node.id === assignment.targetId)) errors.push('Выбранный узел отсутствует в расчётной схеме.');
  } else {
    if (action.distribution !== 'line') errors.push(action.distribution === 'area'
      ? 'Площадное воздействие нельзя назначить стержню без преобразования через грузовую ширину.'
      : 'Сосредоточенное воздействие на стержень пока не поддерживается.');
    if (assignment.assignmentKind !== 'member-line-load' || assignment.unit !== 'kN/m' || action.unit !== 'kN/m') errors.push('Для стержня допустима только линейная нагрузка в кН/м.');
    if (!model.members.some(member => member.id === assignment.targetId)) errors.push('Выбранный стержень отсутствует в расчётной схеме.');
  }
  if (existing.some(item => item.id !== assignment.id && item.loadActionId === action.id))
    errors.push('Это воздействие уже назначено. Разделение одного воздействия на несколько целей пока не поддерживается.');
  if (action.elementId) warnings.push('Исходное воздействие также связано с конструктивным элементом проекта; геометрическое распределение по расчётной схеме не выполняется.');
  return { valid: errors.length === 0, errors, warnings };
}
