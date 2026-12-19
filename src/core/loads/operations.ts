import { LOAD_UNIT_BY_DISTRIBUTION, type LoadAction, type LoadCase } from './model';
export interface LoadValidationResult { valid: boolean; errors: string[]; warnings: string[]; }
const hasText = (value: string) => typeof value === 'string' && value.trim().length > 0;
export function validateLoadCase(input: Pick<LoadCase, 'projectId' | 'name' | 'kind' | 'normDocumentId' | 'revision'>): LoadValidationResult {
 const errors: string[] = []; if (!hasText(input.projectId)) errors.push('Не выбран проект.'); if (typeof input.name !== 'string' || !input.name.trim()) errors.push('Укажите название загружения.');
 if (!['permanent','variable','snow','wind','seismic','other'].includes(input.kind)) errors.push('Неизвестный тип загружения.'); if (!Number.isInteger(input.revision) || input.revision < 1) errors.push('Номер ревизии должен быть положительным целым числом.');
 return { valid: errors.length === 0, errors, warnings: input.normDocumentId ? [] : ['Нормативный документ не привязан. Проверьте основание назначения нагрузки перед расчётом.'] };
}
export function validateLoadAction(input: Pick<LoadAction, 'loadCaseId' | 'projectId' | 'name' | 'distribution' | 'value' | 'unit' | 'axis' | 'sign' | 'revision'>): LoadValidationResult {
 const errors: string[] = []; if (!hasText(input.loadCaseId) || !hasText(input.projectId)) errors.push('Не задано загружение или проект.'); if (typeof input.name !== 'string' || !input.name.trim()) errors.push('Укажите название воздействия.');
 if (!['point','line','area'].includes(input.distribution)) errors.push('Неизвестная форма распределения нагрузки.'); if (!Number.isFinite(input.value) || input.value <= 0) errors.push('Величина нагрузки должна быть конечным положительным числом.');
 if (input.unit !== LOAD_UNIT_BY_DISTRIBUTION[input.distribution]) errors.push(`Для выбранной формы распределения требуется единица ${LOAD_UNIT_BY_DISTRIBUTION[input.distribution]}.`);
 if (!['x','y','z'].includes(input.axis)) errors.push('Выберите направление по глобальной оси X, Y или Z.'); if (input.sign !== 1 && input.sign !== -1) errors.push('Знак воздействия должен быть +1 или −1.'); if (!Number.isInteger(input.revision) || input.revision < 1) errors.push('Номер ревизии должен быть положительным целым числом.');
 return { valid: errors.length === 0, errors, warnings: [] };
}
export function loadActionSignedValue(action: Pick<LoadAction, 'value' | 'sign'>): number { return action.value * action.sign; }
export function compareLoadActionSnapshots(before: LoadAction, after: LoadAction) { const fields = ['name','distribution','value','unit','axis','sign','elementId'] as const; return fields.filter(field => before[field] !== after[field]).map(field => ({ field, before: before[field], after: after[field] })); }
