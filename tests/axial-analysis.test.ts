import { describe, expect, it } from 'vitest';
import type { StructuralModel } from '../src/core/structural/model';
import { assembleAxialStiffnessMatrix, type AxialStiffnessAssembly } from '../src/core/structural/axialSolver';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { analyzeAxialModel } from '../src/core/structural/axialAnalysis';

const stamp = '2026-12-09T00:00:00.000Z';
const loadCase: LoadCase = { id: 'lc1', projectId: 'p1', name: 'Постоянное', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: stamp, updatedAt: stamp, revision: 1 };
const action: LoadAction = { id: 'a1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'Сила', distribution: 'point', value: 100, unit: 'kN', axis: 'x', sign: 1, sourceReference: '', note: '', createdAt: stamp, updatedAt: stamp, revision: 1 };
function makeModel(bothFixed = false): StructuralModel {
  const nodes = [
    { id: 'n1', modelId: 'm1', name: 'N1', x: 0, y: 0, z: 0, createdAt: stamp, updatedAt: stamp },
    { id: 'n2', modelId: 'm1', name: 'N2', x: 1, y: 0, z: 0, createdAt: stamp, updatedAt: stamp },
  ];
  const member = { id: 'bar1', modelId: 'm1', name: 'Стержень', startNodeId: 'n1', endNodeId: 'n2', kind: 'bar' as const, materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: stamp, updatedAt: stamp };
  const support = (id: string, nodeId: string, ux: boolean, uy: boolean) => ({ id, modelId: 'm1', nodeId, kind: 'custom' as const, ux, uy, uz: false, rx: false, ry: false, rz: false, createdAt: stamp, updatedAt: stamp });
  return { id: 'm1', projectId: 'p1', name: 'Test', description: '', nodes, members: [member], supports: bothFixed ? [support('s1', 'n1', true, true), support('s2', 'n2', true, true)] : [support('s1', 'n1', true, true), support('s2', 'n2', false, true)], createdAt: stamp, updatedAt: stamp, revision: 1 };
}
const assembly: AxialStiffnessAssembly = {
  engineVersion: '0.1.0', dimension: '2d', dofPerNode: 2, nodeIds: ['n1', 'n2'], dofLabels: ['n1:UX', 'n1:UY', 'n2:UX', 'n2:UY'],
  stiffnessMatrixNPerMm: [[200000, 0, -200000, 0], [0, 0, 0, 0], [-200000, 0, 200000, 0], [0, 0, 0, 0]],
  members: [{ memberId: 'bar1', lengthMm: 1000, direction: [1, 0, 0], axialStiffnessNPerMm: 200000 }],
  units: { coordinates: 'm', elasticModulus: 'MPa', area: 'mm2', stiffness: 'N/mm', length: 'mm' }, warnings: [],
};
function assignment(overrides: Partial<StructuralLoadAssignment> = {}): StructuralLoadAssignment {
  return { id: 'as1', projectId: 'p1', structuralModelId: 'm1', loadCaseId: 'lc1', loadActionId: 'a1', targetKind: 'node', targetId: 'n2', assignmentKind: 'nodal-force', sourceValue: 100, sourceUnit: 'kN', value: 100, unit: 'kN', axis: 'x', sign: 1, sourceName: 'Сила', sourceRevision: 1, note: '', createdAt: stamp, updatedAt: stamp, revision: 1, ...overrides };
}

describe('axial analysis', () => {
  it('calculates displacement, support reaction, axial force and stress for a tension bar', () => {
    const result = analyzeAxialModel(assembly, makeModel(), loadCase, [action], [assignment()]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result.displacements[1].uxMm).toBeCloseTo(0.5, 10);
    expect(result.result.reactions[0].rxN).toBeCloseTo(-100000, 6);
    expect(result.result.memberForces[0].axialForceStartN).toBeCloseTo(100000, 6);
    expect(result.result.memberForces[0].stressStartMPa).toBeCloseTo(100, 8);
    expect(result.result.equilibrium.imbalanceNormN).toBeCloseTo(0, 6);
  });

  it('converts an axial uniform line load to equivalent nodal loads and end forces', () => {
    const lineAction: LoadAction = { ...action, id: 'line', name: 'Линейная', distribution: 'line', value: 10, unit: 'kN/m' };
    const lineAssignment = assignment({ loadActionId: 'line', targetKind: 'member', targetId: 'bar1', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m' });
    const result = analyzeAxialModel(assembly, makeModel(true), loadCase, [lineAction], [lineAssignment]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result.globalLoadVectorN).toEqual([5000, 0, 5000, 0]);
    expect(result.result.reactions[0].rxN).toBeCloseTo(-5000, 6);
    expect(result.result.reactions[1].rxN).toBeCloseTo(-5000, 6);
    expect(result.result.memberForces[0].axialForceStartN).toBeCloseTo(5000, 6);
    expect(result.result.memberForces[0].axialForceEndN).toBeCloseTo(-5000, 6);
  });

  it('rejects transverse line loads on axial-only members', () => {
    const lineAction: LoadAction = { ...action, id: 'line', name: 'Поперечная', distribution: 'line', value: 10, unit: 'kN/m', axis: 'y' };
    const lineAssignment = assignment({ loadActionId: 'line', targetKind: 'member', targetId: 'bar1', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m', axis: 'y' });
    const result = analyzeAxialModel(assembly, makeModel(true), loadCase, [lineAction], [lineAssignment]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.some(error => error.includes('поперечная линейная нагрузка'))).toBe(true);
  });

  it('rejects assignments from stale source revisions', () => {
    const result = analyzeAxialModel(assembly, makeModel(), loadCase, [action], [assignment({ sourceRevision: 2 })]);
    expect(result.ok).toBe(false);
  });

  it('returns zero rzN instead of null when uz is unrestrained in 3D', () => {
    const model3d: StructuralModel = {
      id: 'm3', projectId: 'p1', name: '3D', description: '', revision: 1, createdAt: stamp, updatedAt: stamp,
      nodes: [
        { id: 'n1', modelId: 'm3', name: 'N1', x: 0, y: 0, z: 0, createdAt: stamp, updatedAt: stamp },
        { id: 'n2', modelId: 'm3', name: 'N2', x: 1, y: 0, z: 0, createdAt: stamp, updatedAt: stamp },
        { id: 'n3', modelId: 'm3', name: 'N3', x: 0, y: 0, z: 1, createdAt: stamp, updatedAt: stamp },
      ],
      members: [
        { id: 'bar1', modelId: 'm3', name: 'B1', startNodeId: 'n1', endNodeId: 'n2', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: stamp, updatedAt: stamp },
        { id: 'bar2', modelId: 'm3', name: 'B2', startNodeId: 'n3', endNodeId: 'n2', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: stamp, updatedAt: stamp },
      ],
      supports: [
        { id: 's1', modelId: 'm3', nodeId: 'n1', kind: 'custom', ux: true, uy: true, uz: true, rx: false, ry: false, rz: false, createdAt: stamp, updatedAt: stamp },
        { id: 's2', modelId: 'm3', nodeId: 'n2', kind: 'custom', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: stamp, updatedAt: stamp },
        { id: 's3', modelId: 'm3', nodeId: 'n3', kind: 'custom', ux: true, uy: true, uz: true, rx: false, ry: false, rz: false, createdAt: stamp, updatedAt: stamp },
      ],
    };
    const assembled = assembleAxialStiffnessMatrix(model3d, '3d');
    expect(assembled.ok).toBe(true);
    if (!assembled.ok) return;
    const result = analyzeAxialModel(assembled.assembly, model3d, loadCase, [action], [assignment({ structuralModelId: 'm3' })]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.result.reactions[1].rzN).toBe(0);
    expect(result.result.equilibrium.imbalanceNormN).toBeCloseTo(0, 6);
  });
});
