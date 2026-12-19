import { describe, expect, it } from 'vitest';
import { analyzeFrame2DCase } from '../src/core/structural/frameSolver2d';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadCase } from '../src/core/loads/model';

const ts = '2026-12-15T00:00:00.000Z';
const emptyCase: LoadCase = {
  id: 'lc-empty', projectId: 'p1', name: 'Пустое', kind: 'permanent', description: '',
  normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1,
};

function makeCantilever(springRzKNMPerRad: number): StructuralModel {
  return {
    id: 'm-cant', projectId: 'p1', name: 'Консоль с поворотной пружиной', description: '', revision: 1, createdAt: ts, updatedAt: ts,
    nodes: [
      { id: 'A', modelId: 'm-cant', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      { id: 'B', modelId: 'm-cant', name: 'B', x: 4, y: 0, z: 0, createdAt: ts, updatedAt: ts },
    ],
    members: [{
      id: 'AB', modelId: 'm-cant', name: 'AB', startNodeId: 'A', endNodeId: 'B', kind: 'beam',
      materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 8e7,
      createdAt: ts, updatedAt: ts,
    }],
    supports: [{
      id: 'sA', modelId: 'm-cant', nodeId: 'A', kind: 'custom',
      ux: true, uy: true, uz: false, rx: false, ry: false, rz: false,
      springRzKNMPerRad, createdAt: ts, updatedAt: ts,
    }],
  };
}

describe('2D frame elastic rotational spring', () => {
  it('rotates the base of a cantilever by tip load / rotational spring stiffness', () => {
    const k = 4000; // кН·м/рад
    const model = makeCantilever(k);
    const out = analyzeFrame2DCase(model, emptyCase, [], [], [], [{ memberId: 'AB', xM: 4, axis: 'global-y', forceKN: -25 }]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const diag = out.result.memberDiagrams[0];
    // M в заделке = P*L = 25*4 = 100 кН·м; угол поворота θ = M/k = 100/4000 = 0.025 рад
    expect(diag.momentStartKNM).toBeCloseTo(-100, 3);
    expect(out.result.displacements[0].rzRad).toBeCloseTo(-0.025, 4);
    expect(out.result.reactions[0].mzKNM).toBeCloseTo(100, 3);
    expect(out.result.equilibrium.imbalanceNorm).toBeCloseTo(0, 5);
  });

  it('gives zero base rotation for infinite rigid restraint (rigidRz) and positive rotation for soft spring', () => {
    const rigid = makeCantilever(1);
    rigid.supports[0].rigidRz = true;
    const outRigid = analyzeFrame2DCase(rigid, emptyCase, [], [], [], [{ memberId: 'AB', xM: 4, axis: 'global-y', forceKN: -25 }]);
    expect(outRigid.ok).toBe(true);
    if (!outRigid.ok) return;
    expect(outRigid.result.displacements[0].rzRad).toBeCloseTo(0, 9);

    const soft = makeCantilever(50);
    const outSoft = analyzeFrame2DCase(soft, emptyCase, [], [], [], [{ memberId: 'AB', xM: 4, axis: 'global-y', forceKN: -25 }]);
    expect(outSoft.ok).toBe(true);
    if (!outSoft.ok) return;
    expect(outSoft.result.displacements[0].rzRad).toBeCloseTo(-100 / 50, 4);
  });
});
