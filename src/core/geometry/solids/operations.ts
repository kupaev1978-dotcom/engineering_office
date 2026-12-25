import type { SectionGeometry } from '../sections/model';
import { calculateSectionMetrics } from '../sections/operations';
import type { MaterialDefinition, MaterialTakeoffRow, SolidMetrics, SolidModel, SolidRevision, SolidShape } from './model';

const uuid = () => globalThis.crypto.randomUUID();
const now = () => new Date().toISOString();
const positive = (value: number, label: string) => {
  if (!Number.isFinite(value) || value <= 0) throw new TypeError(`${label}: значение должно быть конечным и больше нуля.`);
};

export const BUILT_IN_MATERIALS: readonly Omit<MaterialDefinition, 'createdAt' | 'updatedAt'>[] = [
  { id: 'material-concrete-general', name: 'Бетон (условная плотность)', category: 'concrete', densityKgM3: 2500, unitPricePerM3: null, isBuiltIn: true, source: 'Справочник плотностей строительных материалов', version: 'ориентир (уточните по СП 63 / паспорту смеси)' },
  { id: 'material-steel-general', name: 'Сталь конструкционная', category: 'steel', densityKgM3: 7850, unitPricePerM3: null, isBuiltIn: true, source: 'ГОСТ 27772 / справочник плотностей', version: 'ориентир (уточните по сертификату металлопроката)' },
  { id: 'material-brick-general', name: 'Кирпичная кладка (условная плотность)', category: 'masonry', densityKgM3: 1800, unitPricePerM3: null, isBuiltIn: true, source: 'Справочник плотностей строительных материалов', version: 'ориентир (уточните по СП 15 / проекту)' },
  { id: 'material-timber-general', name: 'Древесина (условная плотность)', category: 'timber', densityKgM3: 500, unitPricePerM3: null, isBuiltIn: true, source: 'СП 64.13330.2017 / справочник', version: 'ориентир (уточните по породе и влажности)' },
  { id: 'material-water-general', name: 'Вода', category: 'other', densityKgM3: 1000, unitPricePerM3: null, isBuiltIn: true, source: 'Справочник физических констант', version: 'постоянная' },
];

export function calculateSolidMetrics(shape: SolidShape, densityKgM3: number, unitPricePerM3: number | null = null): SolidMetrics {
  positive(densityKgM3, 'Плотность');
  if (unitPricePerM3 !== null && (!Number.isFinite(unitPricePerM3) || unitPricePerM3 < 0)) throw new TypeError('Цена должна быть неотрицательным конечным числом.');
  let volumeM3: number;
  let surfaceAreaM2: number;
  if (shape.kind === 'box') {
    positive(shape.widthM, 'Ширина'); positive(shape.heightM, 'Высота'); positive(shape.depthM, 'Глубина');
    volumeM3 = shape.widthM * shape.heightM * shape.depthM;
    surfaceAreaM2 = 2 * (shape.widthM * shape.heightM + shape.widthM * shape.depthM + shape.heightM * shape.depthM);
  } else if (shape.kind === 'cylinder') {
    positive(shape.radiusM, 'Радиус'); positive(shape.heightM, 'Высота');
    volumeM3 = Math.PI * shape.radiusM ** 2 * shape.heightM;
    surfaceAreaM2 = 2 * Math.PI * shape.radiusM * (shape.radiusM + shape.heightM);
  } else {
    positive(shape.lengthM, 'Длина выдавливания');
    const section = calculateSectionMetrics(shape.section);
    volumeM3 = section.areaM2 * shape.lengthM;
    surfaceAreaM2 = section.perimeterM * shape.lengthM + 2 * section.areaM2;
  }
  if (!Number.isFinite(volumeM3) || !Number.isFinite(surfaceAreaM2) || volumeM3 <= 0) throw new TypeError('Получены недопустимые геометрические характеристики тела.');
  const massKg = volumeM3 * densityKgM3;
  const materialCost = unitPricePerM3 === null ? null : volumeM3 * unitPricePerM3;
  if (!Number.isFinite(massKg) || (materialCost !== null && !Number.isFinite(materialCost))) throw new TypeError('Результат расчёта выходит за допустимый числовой диапазон.');
  return { volumeM3, surfaceAreaM2, massKg, materialCost };
}

export function createSolidModel(args: { projectId: string; elementId?: string | null; name: string; shape: SolidShape; material: MaterialDefinition }): SolidModel {
  if (!args.projectId.trim() || !args.name.trim()) throw new TypeError('Укажите проект и название объёмной модели.');
  const metrics = calculateSolidMetrics(args.shape, args.material.densityKgM3, args.material.unitPricePerM3);
  const timestamp = now();
  return {
    id: uuid(), projectId: args.projectId, elementId: args.elementId ?? null, name: args.name.trim(),
    shape: structuredClone(args.shape), materialId: args.material.id, materialNameSnapshot: args.material.name,
    densityKgM3Snapshot: args.material.densityKgM3, unitPricePerM3Snapshot: args.material.unitPricePerM3,
    metrics, revision: 1, createdAt: timestamp, updatedAt: timestamp,
  };
}

export function reviseSolidModel(model: SolidModel, shape: SolidShape, material: MaterialDefinition, elementId: string | null = model.elementId, name?: string): { model: SolidModel; revision: SolidRevision } {
  const nextName = name !== undefined ? name.trim() : model.name;
  if (!nextName) throw new TypeError('Название объёмной модели обязательно.');
  const metrics = calculateSolidMetrics(shape, material.densityKgM3, material.unitPricePerM3);
  const timestamp = now();
  const updated: SolidModel = { ...model, name: nextName, elementId, shape: structuredClone(shape), materialId: material.id, materialNameSnapshot: material.name, densityKgM3Snapshot: material.densityKgM3, unitPricePerM3Snapshot: material.unitPricePerM3, metrics, revision: model.revision + 1, updatedAt: timestamp };
  return { model: updated, revision: { id: uuid(), solidId: model.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: timestamp } };
}

export function validateSolidModel(model: SolidModel): boolean {
  const metrics = calculateSolidMetrics(model.shape, model.densityKgM3Snapshot, model.unitPricePerM3Snapshot);
  return model.materialId.length > 0 && model.materialNameSnapshot.trim().length > 0 &&
    Math.abs(metrics.volumeM3 - model.metrics.volumeM3) <= 1e-9 &&
    Math.abs(metrics.surfaceAreaM2 - model.metrics.surfaceAreaM2) <= 1e-9 &&
    Math.abs(metrics.massKg - model.metrics.massKg) <= 1e-6 &&
    (metrics.materialCost === null ? model.metrics.materialCost === null : model.metrics.materialCost !== null && Math.abs(metrics.materialCost - model.metrics.materialCost) <= 1e-6);
}

export function buildMaterialTakeoff(models: readonly SolidModel[], projectId?: string): MaterialTakeoffRow[] {
  const grouped = new Map<string, MaterialTakeoffRow>();
  for (const model of models) {
    if (projectId && model.projectId !== projectId) continue;
    const row = grouped.get(model.materialId) ?? { materialId: model.materialId, materialName: model.materialNameSnapshot, volumeM3: 0, massKg: 0, estimatedCost: model.unitPricePerM3Snapshot === null ? null : 0, solidCount: 0 };
    row.volumeM3 += model.metrics.volumeM3;
    row.massKg += model.metrics.massKg;
    row.solidCount += 1;
    if (row.estimatedCost !== null && model.metrics.materialCost !== null) row.estimatedCost += model.metrics.materialCost;
    else row.estimatedCost = null;
    grouped.set(model.materialId, row);
  }
  return [...grouped.values()].sort((a, b) => a.materialName.localeCompare(b.materialName, 'ru'));
}

export function sectionShape(section: SectionGeometry, lengthM: number): SolidShape {
  return { kind: 'extruded-section', section: structuredClone(section), lengthM };
}
