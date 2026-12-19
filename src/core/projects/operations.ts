import type { Building, BuildingDraft, ConstructionElement, ConstructionObject, ElementDraft, Level, LevelDraft, ObjectDraft, Project, ProjectDraft, ProjectRegistry } from './model';
import { validateBuilding, validateElement, validateLevel, validateObject, validateProject } from './validation';

export class DomainValidationError extends Error {
  constructor(public readonly issues: string[]) { super(issues.join(' ')); this.name = 'DomainValidationError'; }
}

const stamp = () => new Date().toISOString();
const text = (value: string) => value.trim();
const id = () => globalThis.crypto.randomUUID();
const ensure = (errors: string[]) => { if (errors.length) throw new DomainValidationError(errors); };
const audit = (existing?: { id: string; createdAt: string }) => ({ id: existing?.id ?? id(), createdAt: existing?.createdAt ?? stamp(), updatedAt: stamp() });

export function saveProject(registry: ProjectRegistry, draft: ProjectDraft, existingId?: string): ProjectRegistry {
  const existing = registry.projects.find(item => item.id === existingId);
  ensure(validateProject(draft, registry, existingId).errors);
  const entity: Project = { ...draft, code: text(draft.code), name: text(draft.name), description: text(draft.description), ...audit(existing), defaultUnitSystem: 'metric' };
  return { ...registry, projects: existing ? registry.projects.map(item => item.id === existingId ? entity : item) : [...registry.projects, entity] };
}

export function saveObject(registry: ProjectRegistry, draft: ObjectDraft, existingId?: string): ProjectRegistry {
  const existing = registry.objects.find(item => item.id === existingId);
  ensure(validateObject(draft, registry, existingId).errors);
  const entity: ConstructionObject = { ...draft, name: text(draft.name), address: text(draft.address), description: text(draft.description), ...audit(existing) };
  return { ...registry, objects: existing ? registry.objects.map(item => item.id === existingId ? entity : item) : [...registry.objects, entity] };
}

export function saveBuilding(registry: ProjectRegistry, draft: BuildingDraft, existingId?: string): ProjectRegistry {
  const existing = registry.buildings.find(item => item.id === existingId);
  ensure(validateBuilding(draft, registry, existingId).errors);
  const entity: Building = { ...draft, name: text(draft.name), purpose: text(draft.purpose), ...audit(existing) };
  return { ...registry, buildings: existing ? registry.buildings.map(item => item.id === existingId ? entity : item) : [...registry.buildings, entity] };
}

export function saveLevel(registry: ProjectRegistry, draft: LevelDraft, existingId?: string): ProjectRegistry {
  const existing = registry.levels.find(item => item.id === existingId);
  ensure(validateLevel(draft, registry, existingId).errors);
  const entity: Level = { ...draft, name: text(draft.name), ...audit(existing) };
  return { ...registry, levels: existing ? registry.levels.map(item => item.id === existingId ? entity : item) : [...registry.levels, entity] };
}

export function saveElement(registry: ProjectRegistry, draft: ElementDraft, existingId?: string): ProjectRegistry {
  const existing = registry.elements.find(item => item.id === existingId);
  ensure(validateElement(draft, registry, existingId).errors);
  const entity: ConstructionElement = { ...draft, code: text(draft.code), name: text(draft.name), ...audit(existing), source: 'manual', revision: existing ? existing.revision + 1 : 1 };
  return { ...registry, elements: existing ? registry.elements.map(item => item.id === existingId ? entity : item) : [...registry.elements, entity] };
}

export type RegistryEntity = 'project' | 'object' | 'building' | 'level' | 'element';
export function removeEntity(registry: ProjectRegistry, kind: RegistryEntity, entityId: string): ProjectRegistry {
  if (kind === 'project') {
    const objectIds = registry.objects.filter(item => item.projectId === entityId).map(item => item.id);
    const buildingIds = registry.buildings.filter(item => objectIds.includes(item.objectId)).map(item => item.id);
    const levelIds = registry.levels.filter(item => buildingIds.includes(item.buildingId)).map(item => item.id);
    return { projects: registry.projects.filter(item => item.id !== entityId), objects: registry.objects.filter(item => item.projectId !== entityId), buildings: registry.buildings.filter(item => !buildingIds.includes(item.id)), levels: registry.levels.filter(item => !levelIds.includes(item.id)), elements: registry.elements.filter(item => item.projectId !== entityId) };
  }
  if (kind === 'object') {
    const buildingIds = registry.buildings.filter(item => item.objectId === entityId).map(item => item.id);
    const levelIds = registry.levels.filter(item => buildingIds.includes(item.buildingId)).map(item => item.id);
    return { ...registry, objects: registry.objects.filter(item => item.id !== entityId), buildings: registry.buildings.filter(item => !buildingIds.includes(item.id)), levels: registry.levels.filter(item => !levelIds.includes(item.id)), elements: registry.elements.filter(item => !item.buildingId || !buildingIds.includes(item.buildingId)) };
  }
  if (kind === 'building') {
    const levelIds = registry.levels.filter(item => item.buildingId === entityId).map(item => item.id);
    return { ...registry, buildings: registry.buildings.filter(item => item.id !== entityId), levels: registry.levels.filter(item => item.buildingId !== entityId), elements: registry.elements.filter(item => item.buildingId !== entityId && (!item.levelId || !levelIds.includes(item.levelId))) };
  }
  if (kind === 'level') return { ...registry, levels: registry.levels.filter(item => item.id !== entityId), elements: registry.elements.map(item => item.levelId === entityId ? { ...item, levelId: null, updatedAt: stamp() } : item) };
  return { ...registry, elements: registry.elements.filter(item => item.id !== entityId) };
}

export function getProjectCounts(registry: ProjectRegistry, projectId: string) {
  const objectIds = registry.objects.filter(item => item.projectId === projectId).map(item => item.id);
  const buildingIds = registry.buildings.filter(item => objectIds.includes(item.objectId)).map(item => item.id);
  return {
    objects: objectIds.length,
    buildings: buildingIds.length,
    levels: registry.levels.filter(item => buildingIds.includes(item.buildingId)).length,
    elements: registry.elements.filter(item => item.projectId === projectId).length,
  };
}
