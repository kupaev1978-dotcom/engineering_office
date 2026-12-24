export type LoadCaseKind = 'permanent' | 'variable' | 'snow' | 'wind' | 'seismic' | 'other';
export type LoadDistribution = 'point' | 'line' | 'area';
export type LoadAxis = 'x' | 'y' | 'z';
export type LoadUnit = 'kN' | 'kN/m' | 'kN/m2';
export interface LoadCase { id: string; projectId: string; name: string; kind: LoadCaseKind; description: string; normDocumentId: string | null; normReference: string; createdAt: string; updatedAt: string; revision: number; }
export interface LoadAction { id: string; loadCaseId: string; projectId: string; elementId: string | null; name: string; distribution: LoadDistribution; value: number; unit: LoadUnit; axis: LoadAxis; sign: 1 | -1; sourceReference: string; note: string; createdAt: string; updatedAt: string; revision: number; }
export interface LoadCaseRevision { id: string; loadCaseId: string; revision: number; snapshot: LoadCase; createdAt: string; }
export interface LoadActionRevision { id: string; loadActionId: string; revision: number; snapshot: LoadAction; createdAt: string; }
export const LOAD_CASE_KIND_LABELS: Record<LoadCaseKind, string> = { permanent: 'Постоянное', variable: 'Временное', snow: 'Снеговое', wind: 'Ветровое', seismic: 'Сейсмическое', other: 'Другое' };
export const LOAD_DISTRIBUTION_LABELS: Record<LoadDistribution, string> = { point: 'Сосредоточенная', line: 'Линейная', area: 'Распределённая по площади' };
export const LOAD_UNIT_BY_DISTRIBUTION: Record<LoadDistribution, LoadUnit> = { point: 'kN', line: 'kN/m', area: 'kN/m2' };
export const LOAD_UNIT_LABELS: Record<LoadUnit, string> = { kN: 'кН', 'kN/m': 'кН/м', 'kN/m2': 'кН/м²' };
/** Единицы нагрузок для интерфейса: кН, кН/м, кН/м² (в данных хранятся как kN, kN/m, kN/m2). */
export function formatLoadUnit(unit: string): string {
  return LOAD_UNIT_LABELS[unit as LoadUnit] ?? unit;
}
