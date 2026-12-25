import type { SectionGeometry } from '../sections/model';

export type SolidShape =
  | { kind: 'box'; widthM: number; heightM: number; depthM: number }
  | { kind: 'cylinder'; radiusM: number; heightM: number }
  | { kind: 'extruded-section'; section: SectionGeometry; lengthM: number };

export interface MaterialDefinition {
  id: string;
  name: string;
  category: 'concrete' | 'steel' | 'masonry' | 'timber' | 'other';
  densityKgM3: number;
  unitPricePerM3: number | null;
  isBuiltIn: boolean;
  /** Источник значения: ГОСТ, СП, паспорт, справочник. */
  source?: string;
  /** Версия или редакция источника (например, «СП 63.13330.2018», «паспорт от 01.06.2026»). */
  version?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SolidMetrics {
  volumeM3: number;
  surfaceAreaM2: number;
  massKg: number;
  materialCost: number | null;
}

export interface SolidModel {
  id: string;
  projectId: string;
  elementId: string | null;
  name: string;
  shape: SolidShape;
  materialId: string;
  materialNameSnapshot: string;
  densityKgM3Snapshot: number;
  unitPricePerM3Snapshot: number | null;
  metrics: SolidMetrics;
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface SolidRevision {
  id: string;
  solidId: string;
  revision: number;
  snapshot: SolidModel;
  createdAt: string;
}

export interface MaterialTakeoffRow {
  materialId: string;
  materialName: string;
  volumeM3: number;
  massKg: number;
  estimatedCost: number | null;
  solidCount: number;
}
