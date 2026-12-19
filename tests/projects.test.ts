import { describe, expect, it } from 'vitest';
import { EMPTY_PROJECT_REGISTRY, type ProjectRegistry } from '../src/core/projects/model';
import * as ops from '../src/core/projects/operations';
import { removeEntity, saveProject } from '../src/core/projects/operations';
import { validateBuilding, validateElement, validateLevel, validateObject, validateProject } from '../src/core/projects/validation';

const registry: ProjectRegistry = {
  projects: [{ id: 'p1', code: 'P-01', name: 'Проект 1', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  objects: [{ id: 'o1', projectId: 'p1', name: 'Площадка 1', address: '', description: '', status: 'active', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  buildings: [{ id: 'b1', projectId: 'p1', objectId: 'o1', name: 'Корпус А', purpose: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  levels: [{ id: 'l1', projectId: 'p1', buildingId: 'b1', name: '1 этаж', elevationMm: 0, order: 0, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
  elements: [{ id: 'e1', projectId: 'p1', buildingId: 'b1', levelId: 'l1', code: 'К-1', name: 'Колонна', elementType: 'column', source: 'manual', revision: 1, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }],
};

describe('project registry validation', () => {
  it('requires a project name and rejects duplicate project codes case-insensitively', () => {
    expect(validateProject({ code: '', name: ' ', description: '', status: 'active' }, EMPTY_PROJECT_REGISTRY).valid).toBe(false);
    expect(validateProject({ code: 'p-01', name: 'Проект 2', description: '', status: 'active' }, registry).errors).toContain('Проект с таким шифром уже существует.');
  });
  it('checks that a building belongs to the selected project object', () => {
    const result = validateBuilding({ projectId: 'p1', objectId: 'missing', name: 'Корпус Б', purpose: '' }, registry);
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('не принадлежит');
  });
  it('rejects duplicate object names inside one project', () => {
    expect(validateObject({ projectId: 'p1', name: 'площадка 1', address: '', description: '', status: 'active' }, registry).valid).toBe(false);
  });
  it('rejects duplicate level order and inconsistent element-level links', () => {
    expect(validateLevel({ projectId: 'p1', buildingId: 'b1', name: 'Техэтаж', elevationMm: 3000, order: 0 }, registry).valid).toBe(false);
    expect(validateElement({ projectId: 'p1', buildingId: null, levelId: 'l1', code: 'К-2', name: 'Колонна', elementType: 'column' }, registry).valid).toBe(false);
  });
  it('prevents moving parent records while dependent children exist', () => {
    expect(validateObject({ projectId: 'other', name: 'Площадка 1', address: '', description: '', status: 'active' }, registry, 'o1').valid).toBe(false);
    expect(validateLevel({ projectId: 'p1', buildingId: 'other-building', name: '1 этаж', elevationMm: 0, order: 0 }, registry, 'l1').valid).toBe(false);
  });
});

describe('project registry operations', () => {
  it('cascades project deletion through the complete hierarchy', () => {
    const next = removeEntity(registry, 'project', 'p1');
    expect(next).toEqual({ projects: [], objects: [], buildings: [], levels: [], elements: [] });
  });
  it('unlinks elements when a level is removed without deleting the elements', () => {
    const next = removeEntity(registry, 'level', 'l1');
    expect(next.levels).toHaveLength(0);
    expect(next.elements).toHaveLength(1);
    expect(next.elements[0].levelId).toBeNull();
  });
  it('creates a project with an id and audit timestamps', () => {
    const next = saveProject(EMPTY_PROJECT_REGISTRY, { code: 'NEW-01', name: 'Новый проект', description: '', status: 'active' });
    expect(next.projects).toHaveLength(1);
    expect(next.projects[0].id).toBeTruthy();
    expect(next.projects[0].createdAt).toBeTruthy();
    expect(next.projects[0].defaultUnitSystem).toBe('metric');
  });
  it('normalizes element text and increments its revision when edited', () => {
    const first = { projectId: 'p1', buildingId: 'b1', levelId: 'l1', code: ' K-2 ', name: ' Колонна 2 ', elementType: 'column' as const };
    const created = ops.saveElement(registry, first);
    const element = created.elements[created.elements.length - 1];
    expect(element.code).toBe('K-2');
    expect(element.name).toBe('Колонна 2');
    const edited = ops.saveElement(created, { ...first, name: 'Колонна 2A' }, element.id);
    expect(edited.elements.find(item => item.id === element.id)?.revision).toBe(2);
  });
});
