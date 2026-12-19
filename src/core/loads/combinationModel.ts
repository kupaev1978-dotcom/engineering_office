import type { LoadCase } from './model';

export type CombinationKind = 'ultimate' | 'serviceability' | 'special' | 'seismic';
export type CombinationRole = 'permanent' | 'leading' | 'accompanying' | 'special';
export interface LoadCombinationItem {
  loadCaseId: string;
  role: CombinationRole;
  gammaF: number;
  psi: number;
  sourceReference: string;
  note: string;
}
export interface LoadCombination {
  id: string;
  projectId: string;
  name: string;
  kind: CombinationKind;
  limitState: 'first' | 'second' | 'special';
  items: LoadCombinationItem[];
  normDocumentId: string | null;
  normDesignation: string;
  normEdition: string;
  normClause: string;
  verificationStatus: 'unverified' | 'checked';
  createdAt: string;
  updatedAt: string;
  revision: number;
}
export interface LoadCombinationRevision { id: string; combinationId: string; revision: number; snapshot: LoadCombination; createdAt: string; }
export const COMBINATION_KIND_LABELS: Record<CombinationKind, string> = {
  ultimate: 'Основное (предельное состояние I группы)',
  serviceability: 'Основное (предельное состояние II группы)',
  special: 'Особое',
  seismic: 'Особое с сейсмическим воздействием',
};
export const COMBINATION_ROLE_LABELS: Record<CombinationRole, string> = {
  permanent: 'Постоянное', leading: 'Ведущее временное', accompanying: 'Сопутствующее временное', special: 'Особое воздействие',
};
export function isLoadCaseKindCompatibleWithRole(kind: LoadCase['kind'], role: CombinationRole): boolean {
  if (kind === 'permanent') return role === 'permanent';
  if (kind === 'seismic') return role === 'special';
  return role === 'leading' || role === 'accompanying';
}
