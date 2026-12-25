import type { ElementType } from '../projects/model';

/** Импортированный элемент модели IFC с привязками к данным ПТО. */
export interface IfcModelElement {
  id: string;
  globalId: string;
  ifcClass: string;
  name: string;
  description: string;
  objectType: string;
  tag: string;
  elementType: ElementType;
  storeyName: string;
  storeyElevationM: number | null;
  properties: Record<string, string>;
  volumeM3: number | null;
  areaM2: number | null;
  lengthM: number | null;
  weightKg: number | null;
  count: number | null;
  placement: { x: number; y: number; z: number } | null;
  /** Привязанный конструктивный элемент проекта. */
  linkedProjectElementId: string | null;
  /** Привязанная позиция ВОР. */
  workItemId: string | null;
  /** Привязанные замечания полевого журнала. */
  inspectionIds: string[];
}

/** Сохранённая модель IFC проекта. */
export interface IfcModelRecord {
  id: string;
  projectId: string;
  name: string;
  fileName: string;
  schema: string;
  importedAt: string;
  updatedAt: string;
  revision: number;
  warnings: string[];
  elements: IfcModelElement[];
}
