import type { BuildingDraft, ElementDraft, LevelDraft, ObjectDraft, ProjectDraft, ProjectRegistry, ValidationResult } from './model';

const clean = (value: string) => value.trim();
const same = (a: string, b: string) => clean(a).toLocaleLowerCase('ru-RU') === clean(b).toLocaleLowerCase('ru-RU');
const result = (errors: string[]): ValidationResult => ({ valid: errors.length === 0, errors });

export function validateProject(draft: ProjectDraft, registry: ProjectRegistry, exceptId?: string): ValidationResult {
  const errors: string[] = [];
  if (!clean(draft.name)) errors.push('Укажите название проекта.');
  if (draft.name.trim().length > 160) errors.push('Название проекта не должно превышать 160 символов.');
  if (draft.code.trim().length > 40) errors.push('Шифр проекта не должен превышать 40 символов.');
  if (registry.projects.some(item => item.id !== exceptId && draft.code.trim() && same(item.code, draft.code))) errors.push('Проект с таким шифром уже существует.');
  return result(errors);
}

export function validateObject(draft: ObjectDraft, registry: ProjectRegistry, exceptId?: string): ValidationResult {
  const errors: string[] = [];
  if (!registry.projects.some(item => item.id === draft.projectId)) errors.push('Выбранный проект не существует.');
  if (exceptId && registry.buildings.some(item => item.objectId === exceptId) && registry.objects.find(item => item.id === exceptId)?.projectId !== draft.projectId) errors.push('Нельзя перенести объект в другой проект, пока в нём есть здания.');
  if (!clean(draft.name)) errors.push('Укажите название объекта.');
  if (registry.objects.some(item => item.id !== exceptId && item.projectId === draft.projectId && same(item.name, draft.name))) errors.push('В этом проекте уже есть объект с таким названием.');
  return result(errors);
}

export function validateBuilding(draft: BuildingDraft, registry: ProjectRegistry, exceptId?: string): ValidationResult {
  const errors: string[] = [];
  const parentObject = registry.objects.find(item => item.id === draft.objectId);
  if (!parentObject || parentObject.projectId !== draft.projectId) errors.push('Объект не принадлежит выбранному проекту.');
  if (exceptId && (registry.levels.some(item => item.buildingId === exceptId) || registry.elements.some(item => item.buildingId === exceptId)) && registry.buildings.find(item => item.id === exceptId)?.objectId !== draft.objectId) errors.push('Нельзя переместить здание, пока к нему привязаны этажи или элементы.');
  if (!clean(draft.name)) errors.push('Укажите название здания или сооружения.');
  if (registry.buildings.some(item => item.id !== exceptId && item.objectId === draft.objectId && same(item.name, draft.name))) errors.push('В этом объекте уже есть здание с таким названием.');
  return result(errors);
}

export function validateLevel(draft: LevelDraft, registry: ProjectRegistry, exceptId?: string): ValidationResult {
  const errors: string[] = [];
  const parent = registry.buildings.find(item => item.id === draft.buildingId);
  if (!parent || parent.projectId !== draft.projectId) errors.push('Здание не принадлежит выбранному проекту.');
  if (exceptId && registry.elements.some(item => item.levelId === exceptId) && registry.levels.find(item => item.id === exceptId)?.buildingId !== draft.buildingId) errors.push('Нельзя перенести уровень, пока к нему привязаны конструктивные элементы.');
  if (!clean(draft.name)) errors.push('Укажите название этажа или уровня.');
  if (!Number.isInteger(draft.order) || draft.order < 0) errors.push('Порядковый номер должен быть целым неотрицательным числом.');
  if (draft.elevationMm !== null && !Number.isFinite(draft.elevationMm)) errors.push('Отметка должна быть конечным числом в миллиметрах.');
  if (registry.levels.some(item => item.id !== exceptId && item.buildingId === draft.buildingId && (same(item.name, draft.name) || item.order === draft.order))) errors.push('В этом здании уже занято название или порядковый номер уровня.');
  return result(errors);
}

export function validateElement(draft: ElementDraft, registry: ProjectRegistry, exceptId?: string): ValidationResult {
  const errors: string[] = [];
  if (!registry.projects.some(item => item.id === draft.projectId)) errors.push('Выбранный проект не существует.');
  if (!clean(draft.code)) errors.push('Укажите марку или код элемента.');
  if (!clean(draft.name)) errors.push('Укажите название элемента.');
  if (registry.elements.some(item => item.id !== exceptId && item.projectId === draft.projectId && same(item.code, draft.code))) errors.push('В проекте уже существует элемент с такой маркой или кодом.');
  if (draft.buildingId) {
    const building = registry.buildings.find(item => item.id === draft.buildingId);
    if (!building || building.projectId !== draft.projectId) errors.push('Выбранное здание не принадлежит проекту.');
  }
  if (draft.levelId && !draft.buildingId) errors.push('Для привязки к уровню сначала выберите здание.');
  if (draft.levelId) {
    const level = registry.levels.find(item => item.id === draft.levelId);
    if (!level || level.projectId !== draft.projectId || (draft.buildingId && level.buildingId !== draft.buildingId)) errors.push('Выбранный уровень не соответствует зданию и проекту.');
  }
  return result(errors);
}
