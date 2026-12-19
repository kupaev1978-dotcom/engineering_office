import { describe, expect, it } from 'vitest';
import { buildMaterialTakeoff, calculateSolidMetrics, createSolidModel, reviseSolidModel, validateSolidModel } from '../src/core/geometry/solids/operations';
import type { MaterialDefinition } from '../src/core/geometry/solids/model';

const concrete: MaterialDefinition = { id: 'concrete-test', name: 'Бетон тестовый', category: 'concrete', densityKgM3: 2500, unitPricePerM3: 5000, isBuiltIn: false, createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() };

describe('solid geometry and material takeoff', () => {
  it('calculates box volume, surface and mass', () => {
    const result = calculateSolidMetrics({ kind: 'box', widthM: 4, heightM: 3, depthM: 0.2 }, 2500, 5000);
    expect(result.volumeM3).toBeCloseTo(2.4, 10);
    expect(result.surfaceAreaM2).toBeCloseTo(26.8, 10);
    expect(result.massKg).toBeCloseTo(6000, 8);
    expect(result.materialCost).toBeCloseTo(12000, 8);
  });
  it('calculates cylinder volume', () => {
    const result = calculateSolidMetrics({ kind: 'cylinder', radiusM: 0.5, heightM: 2 }, 1000);
    expect(result.volumeM3).toBeCloseTo(Math.PI * 0.5, 10);
    expect(result.surfaceAreaM2).toBeCloseTo(2 * Math.PI * 0.5 * 2.5, 10);
  });
  it('rejects invalid dimensions and density', () => {
    expect(() => calculateSolidMetrics({ kind: 'box', widthM: 0, heightM: 2, depthM: 1 }, 2500)).toThrow();
    expect(() => calculateSolidMetrics({ kind: 'box', widthM: 1, heightM: 2, depthM: 1 }, -1)).toThrow();
  });
  it('creates and revises immutable snapshots', () => {
    const model = createSolidModel({ projectId: 'p1', name: 'Плита', shape: { kind: 'box', widthM: 4, heightM: 3, depthM: 0.2 }, material: concrete });
    expect(validateSolidModel(model)).toBe(true);
    const result = reviseSolidModel(model, { kind: 'box', widthM: 4, heightM: 3, depthM: 0.25 }, concrete);
    expect(result.model.revision).toBe(2);
    expect(result.revision.snapshot.metrics.volumeM3).toBeCloseTo(3);
    expect(model.metrics.volumeM3).toBeCloseTo(2.4);
  });
  it('aggregates a material takeoff', () => {
    const a = createSolidModel({ projectId: 'p1', name: 'A', shape: { kind: 'box', widthM: 1, heightM: 1, depthM: 1 }, material: concrete });
    const b = createSolidModel({ projectId: 'p1', name: 'B', shape: { kind: 'box', widthM: 2, heightM: 1, depthM: 1 }, material: concrete });
    const rows = buildMaterialTakeoff([a, b], 'p1');
    expect(rows).toHaveLength(1);
    expect(rows[0].volumeM3).toBeCloseTo(3);
    expect(rows[0].massKg).toBeCloseTo(7500);
    expect(rows[0].estimatedCost).toBeCloseTo(15000);
    expect(buildMaterialTakeoff([a], 'other')).toHaveLength(0);
  });
});
