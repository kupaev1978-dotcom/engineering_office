import { describe, expect, it } from 'vitest';
import type { StructuralModel } from '../src/core/structural/model';
import type { AxialStiffnessAssembly } from '../src/core/structural/axialSolver';
import { reduceAxialSystemBySupports, solveLinearSystem } from '../src/core/structural/linearSystem';

const stamp = '2026-12-09T00:00:00.000Z';
function model(supports: StructuralModel['supports']): StructuralModel {
  return {
    id: 'm1', projectId: 'p1', name: 'Test', description: '', revision: 1,
    nodes: [
      { id: 'n1', modelId: 'm1', name: 'N1', x: 0, y: 0, z: 0, createdAt: stamp, updatedAt: stamp },
      { id: 'n2', modelId: 'm1', name: 'N2', x: 1, y: 0, z: 0, createdAt: stamp, updatedAt: stamp },
    ],
    members: [], supports, createdAt: stamp, updatedAt: stamp,
  };
}
function support(nodeId: string, flags: Partial<StructuralModel['supports'][number]> = {}): StructuralModel['supports'][number] {
  return { id: `s-${nodeId}`, modelId: 'm1', nodeId, kind: 'custom', ux: false, uy: false, uz: false, rx: false, ry: false, rz: false, createdAt: stamp, updatedAt: stamp, ...flags };
}
const assembly: AxialStiffnessAssembly = {
  engineVersion: '0.1.0', dimension: '2d', dofPerNode: 2, nodeIds: ['n1', 'n2'],
  dofLabels: ['n1:UX', 'n1:UY', 'n2:UX', 'n2:UY'],
  stiffnessMatrixNPerMm: [
    [200000, 0, -200000, 0], [0, 0, 0, 0], [-200000, 0, 200000, 0], [0, 0, 0, 0],
  ],
  members: [], units: { coordinates: 'm', elasticModulus: 'MPa', area: 'mm2', stiffness: 'N/mm', length: 'mm' }, warnings: [],
};

describe('linear system foundation', () => {
  it('reduces matrix using fixed translations', () => {
    const result = reduceAxialSystemBySupports(assembly, model([support('n1', { ux: true, uy: true }), support('n2', { uy: true })]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.system.freeDofLabels).toEqual(['n2:UX']);
    expect(result.system.stiffnessMatrixNPerMm).toEqual([[200000]]);
  });

  it('warns when rotational restraints are ignored by axial model', () => {
    const result = reduceAxialSystemBySupports(assembly, model([support('n1', { ux: true, uy: true, rz: true })]));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.system.warnings.some((warning) => warning.includes('поворотные закрепления'))).toBe(true);
  });

  it('solves a one degree-of-freedom system', () => {
    const result = solveLinearSystem([[200000]], [100000]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.result.solution[0]).toBeCloseTo(0.5, 12);
  });

  it('uses row pivoting when the leading diagonal is zero', () => {
    const result = solveLinearSystem([[0, 2], [1, 1]], [4, 3]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.result.solution).toEqual([1, 2]);
  });

  it('rejects singular systems', () => {
    const result = solveLinearSystem([[1, 2], [2, 4]], [3, 6]);
    expect(result.ok).toBe(false);
  });

  it('rejects non-square matrices and non-finite values', () => {
    expect(solveLinearSystem([[1, 2]], [1]).ok).toBe(false);
    expect(solveLinearSystem([[Number.NaN]], [1]).ok).toBe(false);
  });

  it('supports an empty fully constrained system', () => {
    const result = solveLinearSystem([], []);
    expect(result).toMatchObject({ ok: true, result: { solution: [] } });
  });
});
