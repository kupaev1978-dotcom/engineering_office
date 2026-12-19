import { describe, expect, it } from 'vitest';
import { assembleAxialStiffnessMatrix } from '../src/core/structural/axialSolver';
import type { StructuralModel } from '../src/core/structural/model';

function makeModel(overrides: Partial<StructuralModel> = {}): StructuralModel {
  const now = '2026-12-08T00:00:00.000Z';
  return {
    id: 'model-1',
    projectId: 'project-1',
    name: 'Эталонная стержневая схема',
    description: '',
    revision: 1,
    createdAt: now,
    updatedAt: now,
    nodes: [
      { id: 'n1', modelId: 'model-1', name: 'A', x: 0, y: 0, z: 0, createdAt: now, updatedAt: now },
      { id: 'n2', modelId: 'model-1', name: 'B', x: 1, y: 0, z: 0, createdAt: now, updatedAt: now },
    ],
    members: [
      { id: 'm1', modelId: 'model-1', name: 'AB', startNodeId: 'n1', endNodeId: 'n2', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: now, updatedAt: now },
    ],
    supports: [],
    ...overrides,
  };
}

describe('assembleAxialStiffnessMatrix', () => {
  it('собирает матрицу горизонтального стержня в 2D с согласованными единицами', () => {
    const result = assembleAxialStiffnessMatrix(makeModel(), '2d');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const k = result.assembly.stiffnessMatrixNPerMm;
    expect(result.assembly.dofLabels).toEqual(['n1:X', 'n1:Y', 'n2:X', 'n2:Y']);
    expect(k).toHaveLength(4);
    expect(k[0][0]).toBeCloseTo(200000, 8);
    expect(k[0][2]).toBeCloseTo(-200000, 8);
    expect(k[2][0]).toBeCloseTo(-200000, 8);
    expect(k[2][2]).toBeCloseTo(200000, 8);
    expect(k[1].every((value) => value === 0)).toBe(true);
    expect(result.assembly.members[0].lengthMm).toBeCloseTo(1000, 8);
    expect(result.assembly.members[0].axialStiffnessNPerMm).toBeCloseTo(200000, 8);
  });

  it('собирает пространственную матрицу для стержня вдоль оси Z', () => {
    const model = makeModel({
      nodes: [
        { id: 'n1', modelId: 'model-1', name: 'A', x: 0, y: 0, z: 0, createdAt: 'x', updatedAt: 'x' },
        { id: 'n2', modelId: 'model-1', name: 'B', x: 0, y: 0, z: 2, createdAt: 'x', updatedAt: 'x' },
      ],
    });
    const result = assembleAxialStiffnessMatrix(model, '3d');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.assembly.stiffnessMatrixNPerMm).toHaveLength(6);
    expect(result.assembly.stiffnessMatrixNPerMm[2][2]).toBeCloseTo(100000, 8);
    expect(result.assembly.stiffnessMatrixNPerMm[2][5]).toBeCloseTo(-100000, 8);
  });

  it('отклоняет балочные элементы, а не игнорирует их', () => {
    const model = makeModel({
      members: [{
        id: 'm1', modelId: 'model-1', name: 'Балка', startNodeId: 'n1', endNodeId: 'n2',
        kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000,
        inertiaMm4: 1000000, createdAt: 'x', updatedAt: 'x',
      }],
    });
    const result = assembleAxialStiffnessMatrix(model, '2d');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((message) => message.includes('только осевые стержни'))).toBe(true);
  });

  it('отклоняет неплоскую геометрию в режиме 2D', () => {
    const model = makeModel({
      nodes: [
        { id: 'n1', modelId: 'model-1', name: 'A', x: 0, y: 0, z: 0, createdAt: 'x', updatedAt: 'x' },
        { id: 'n2', modelId: 'model-1', name: 'B', x: 1, y: 0, z: 0.1, createdAt: 'x', updatedAt: 'x' },
      ],
    });
    const result = assembleAxialStiffnessMatrix(model, '2d');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((message) => message.includes('одной плоскости'))).toBe(true);
  });

  it('отклоняет вырожденный стержень и некорректные физические параметры', () => {
    const model = makeModel({
      members: [{
        id: 'm1', modelId: 'model-1', name: 'AB', startNodeId: 'n1', endNodeId: 'n2',
        kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 0, areaMm2: 1000,
        inertiaMm4: null, createdAt: 'x', updatedAt: 'x',
      }],
    });
    const result = assembleAxialStiffnessMatrix(model, '2d');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((message) => message.includes('положительными конечными'))).toBe(true);
  });

  it('матрица симметрична', () => {
    const result = assembleAxialStiffnessMatrix(makeModel(), '2d');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const k = result.assembly.stiffnessMatrixNPerMm;
    for (let i = 0; i < k.length; i += 1) {
      for (let j = 0; j < k.length; j += 1) {
        expect(k[i][j]).toBeCloseTo(k[j][i], 10);
      }
    }
  });
});
