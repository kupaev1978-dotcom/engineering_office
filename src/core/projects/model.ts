export type EntityStatus = 'active' | 'archived';
export type ElementType = 'column' | 'beam' | 'slab' | 'wall' | 'foundation' | 'stair' | 'other';

export interface AuditFields {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export interface Project extends AuditFields {
  code: string;
  name: string;
  description: string;
  status: EntityStatus;
  defaultUnitSystem: 'metric';
}

export interface ConstructionObject extends AuditFields {
  projectId: string;
  name: string;
  address: string;
  description: string;
  status: EntityStatus;
}

export interface Building extends AuditFields {
  projectId: string;
  objectId: string;
  name: string;
  purpose: string;
}

export interface Level extends AuditFields {
  projectId: string;
  buildingId: string;
  name: string;
  elevationMm: number | null;
  order: number;
}

export interface ConstructionElement extends AuditFields {
  projectId: string;
  buildingId: string | null;
  levelId: string | null;
  code: string;
  name: string;
  elementType: ElementType;
  source: 'manual';
  revision: number;
}

export interface ProjectRegistry {
  projects: Project[];
  objects: ConstructionObject[];
  buildings: Building[];
  levels: Level[];
  elements: ConstructionElement[];
}

export const EMPTY_PROJECT_REGISTRY: ProjectRegistry = {
  projects: [], objects: [], buildings: [], levels: [], elements: [],
};

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export type ProjectDraft = Pick<Project, 'code' | 'name' | 'description' | 'status'>;
export type ObjectDraft = Pick<ConstructionObject, 'projectId' | 'name' | 'address' | 'description' | 'status'>;
export type BuildingDraft = Pick<Building, 'projectId' | 'objectId' | 'name' | 'purpose'>;
export type LevelDraft = Pick<Level, 'projectId' | 'buildingId' | 'name' | 'elevationMm' | 'order'>;
export type ElementDraft = Pick<ConstructionElement, 'projectId' | 'buildingId' | 'levelId' | 'code' | 'name' | 'elementType'>;
