import type { LoadCase } from './model';
import { isLoadCaseKindCompatibleWithRole, type LoadCombination } from './combinationModel';
export interface CombinationValidation { valid: boolean; errors: string[]; warnings: string[]; }
const hasText = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
export function validateLoadCombination(input: LoadCombination, cases: LoadCase[]): CombinationValidation {
  const errors: string[] = [], warnings: string[] = [];
  if (!hasText(input.id) || !hasText(input.projectId)) errors.push('Не задан идентификатор или проект сочетания.');
  if (!hasText(input.name)) errors.push('Укажите название сочетания.');
  if (!['ultimate','serviceability','special','seismic'].includes(input.kind)) errors.push('Неизвестный тип сочетания.');
  if (!['first','second','special'].includes(input.limitState)) errors.push('Не задана группа предельных состояний.');
  const expectedState = input.kind === 'ultimate' ? 'first' : input.kind === 'serviceability' ? 'second' : 'special';
  if (input.limitState !== expectedState) errors.push('Группа предельных состояний не соответствует типу сочетания.');
  if (!Number.isInteger(input.revision) || input.revision < 1) errors.push('Некорректный номер ревизии.');
  if (!Array.isArray(input.items) || input.items.length === 0) errors.push('Добавьте хотя бы одно загружение.');
  const seen = new Set<string>();
  for (const item of Array.isArray(input.items) ? input.items : []) {
    if (!item || typeof item !== 'object') { errors.push('Обнаружена некорректная строка сочетания.'); continue; }
    if (typeof item.loadCaseId !== 'string' || !item.loadCaseId.trim()) { errors.push('В строке сочетания не выбрано загружение.'); continue; }
    if (seen.has(item.loadCaseId)) errors.push('Одно загружение добавлено в сочетание более одного раза.');
    seen.add(item.loadCaseId);
    const loadCase = cases.find(candidate => candidate.id === item.loadCaseId && candidate.projectId === input.projectId);
    if (!loadCase) { errors.push('Сочетание содержит загружение из другого проекта или отсутствующее загружение.'); continue; }
    if (!isLoadCaseKindCompatibleWithRole(loadCase.kind, item.role)) errors.push(`Роль «${item.role}» не соответствует типу загружения «${loadCase.name}».`);
    if (!Number.isFinite(item.gammaF) || item.gammaF <= 0) errors.push(`Коэффициент надёжности для «${loadCase.name}» должен быть положительным числом.`);
    if (!Number.isFinite(item.psi) || item.psi < 0 || item.psi > 1) errors.push(`Коэффициент сочетания для «${loadCase.name}» должен быть в диапазоне от 0 до 1.`);
    if (!hasText(item.sourceReference)) warnings.push(`Для «${loadCase.name}» не указано нормативное основание коэффициентов.`);
  }
  if (input.verificationStatus === 'checked' && (!hasText(input.normDesignation) || !hasText(input.normEdition) || !hasText(input.normClause))) errors.push('Для статуса «Проверено» укажите обозначение, редакцию и пункт нормативного документа.');
  if (input.verificationStatus === 'unverified') warnings.push('Коэффициенты не подтверждены нормативным документом; сочетание нельзя считать нормативно проверенным.');
  if (input.kind === 'seismic' && !input.items.some(item => item.role === 'special')) warnings.push('В сейсмическом сочетании не обнаружено особое воздействие.');
  return { valid: errors.length === 0, errors, warnings };
}
export function getCombinationFactor(item: LoadCombination['items'][number]): number { return item.gammaF * item.psi; }
