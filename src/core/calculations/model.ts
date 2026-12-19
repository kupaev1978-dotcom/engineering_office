import type { NormativeProfile } from '../norms/model';

export type CalculationWorkspace = 'constructor' | 'pto';
export type CalculationStatus = 'draft' | 'calculated' | 'review' | 'approved' | 'archived';
export type CalculationVerificationState = 'draft' | 'preliminary' | 'verified-rd';
export interface CalculationVerificationMeta {
  state: Exclude<CalculationVerificationState, 'draft'>;
  rdCode: string;
  verifiedBy: string;
  verifiedAt: string;
  note: string;
}
export type Severity = 'info' | 'warning' | 'error';
export interface CalculationMessage { code: string; severity: Severity; message: string; field?: string; normDocumentId?: string; }
export interface CalculationValue { key: string; label: string; value: number | string | boolean | null; unitId?: string; }
export interface CalculationResult { key: string; label: string; value: number | string | boolean | null; unitId?: string; precision?: number; }
export interface CalculationStep {
  stepTitle: string;
  formula: string;
  substitution?: string;
  result: string;
  clauseRef?: string;
}
export interface CalculationGeometryReference {
  sourceKind: 'geometry' | 'solid';
  sourceId: string;
  sourceName: string;
  revision: number;
  projectId: string;
  elementId: string;
  metrics: Record<string, number>;
  materialName?: string;
  densityKgM3?: number;
}
export interface CalculationSnapshot {
  schemaVersion: 1;
  capturedAt: string;
  engineId: string;
  engineVersion: string;
  inputHash: string;
  inputs: CalculationValue[];
  results: CalculationResult[];
  steps?: CalculationStep[];
  messages: CalculationMessage[];
  normativeProfile: NormativeProfile | null;
  normativeDocuments: Array<{ id: string; designation: string; edition: string; verification: string }>;
  geometryReferences?: CalculationGeometryReference[];
}
export interface CalculationTask {
  id: string;
  projectId: string;
  objectId: string | null;
  buildingId: string | null;
  elementId: string | null;
  workspace: CalculationWorkspace;
  moduleId: string;
  title: string;
  status: CalculationStatus;
  engineId: string;
  engineVersion: string;
  inputs: CalculationValue[];
  geometryReferences?: CalculationGeometryReference[];
  currentSnapshot: CalculationSnapshot | null;
  verificationMeta?: CalculationVerificationMeta | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
}
export interface CalculationRevision {
  id: string;
  taskId: string;
  revision: number;
  snapshot: CalculationSnapshot;
  createdAt: string;
}
export interface CalculationDraft {
  projectId: string; objectId?: string | null; buildingId?: string | null; elementId?: string | null;
  workspace: CalculationWorkspace; moduleId: string; title: string; engineId: string; engineVersion: string;
  inputs?: CalculationValue[]; geometryReferences?: CalculationGeometryReference[];
}
