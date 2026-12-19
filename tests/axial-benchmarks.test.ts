import { describe, expect, it } from 'vitest';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { LoadCombination } from '../src/core/loads/combinationModel';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { assembleAxialStiffnessMatrix } from '../src/core/structural/axialSolver';
import { analyzeAxialCombination, analyzeAxialModel } from '../src/core/structural/axialAnalysis';
import { createAxialCalculationRecord } from '../src/core/structural/calculationIntegration';
import { validateSnapshot } from '../src/core/calculations/operations';

const ts = '2026-12-10T00:00:00.000Z';

describe('axial solver engineering benchmarks (2.5.4-2.5.5)', () => {
  it('matches analytical closed-form solution for a symmetric two-bar V-truss', () => {
    // Nodes: A=(0,0), B=(2,0), C=(1,1) in meters (bar length = sqrt(2) m, theta = 45 deg)
    const model: StructuralModel = {
      id: 'truss-1', projectId: 'p1', name: 'Ферма V', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'A', modelId: 'truss-1', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'B', modelId: 'truss-1', name: 'B', x: 2, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'C', modelId: 'truss-1', name: 'C', x: 1, y: 1, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'AC', modelId: 'truss-1', name: 'AC', startNodeId: 'A', endNodeId: 'C', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: ts, updatedAt: ts },
        { id: 'BC', modelId: 'truss-1', name: 'BC', startNodeId: 'B', endNodeId: 'C', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'sA', modelId: 'truss-1', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'sB', modelId: 'truss-1', nodeId: 'B', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      ],
    };
    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'Нагрузка на узел', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const action: LoadAction = { id: 'act1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'P', distribution: 'point', value: 100, unit: 'kN', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const asg: StructuralLoadAssignment = { id: 'asg1', projectId: 'p1', structuralModelId: 'truss-1', loadCaseId: 'lc1', loadActionId: 'act1', targetKind: 'node', targetId: 'C', assignmentKind: 'nodal-force', sourceValue: 100, sourceUnit: 'kN', value: 100, unit: 'kN', axis: 'y', sign: -1, sourceName: 'P', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 };

    const assembled = assembleAxialStiffnessMatrix(model, '2d');
    expect(assembled.ok).toBe(true);
    if (!assembled.ok) return;

    const outcome = analyzeAxialModel(assembled.assembly, model, lc, [action], [asg]);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    // Analytical: L = sqrt(2)*1000 mm, P = 100000 N downward, sin(45) = 1/sqrt(2)
    // uy = -P*L / (2*E*A*sin^2(45)) = -100000 * sqrt(2)*1000 / (2 * 2e5 * 1000 * 0.5) = -sqrt(2)/2 mm
    const expectedUyMm = -Math.SQRT2 / 2;
    const expectedAxialN = -100000 / (2 * Math.SQRT1_2); // -50000 * sqrt(2) compression
    expect(outcome.result.displacements[2].uxMm).toBeCloseTo(0, 9);
    expect(outcome.result.displacements[2].uyMm).toBeCloseTo(expectedUyMm, 8);
    expect(outcome.result.memberForces[0].axialForceStartN).toBeCloseTo(expectedAxialN, 4);
    expect(outcome.result.memberForces[1].axialForceStartN).toBeCloseTo(expectedAxialN, 4);
    expect(outcome.result.reactions[0].ryN).toBeCloseTo(50000, 4);
    expect(outcome.result.reactions[1].ryN).toBeCloseTo(50000, 4);
    expect(outcome.result.equilibrium.imbalanceNormN).toBeCloseTo(0, 5);
  });

  it('solves statically indeterminate two-bar collinear system accurately', () => {
    // A(0) --bar1(EA1, L=1m)-- B(1) --bar2(EA2=2*EA1, L=1m)-- C(2), A and C fixed, P=300 kN at B (+X)
    // K_B = EA1/L + 2*EA1/L = 3*EA1/L -> u_B = P*L/(3*EA1), N1 = +P/3 = +100 kN, N2 = -2P/3 = -200 kN
    const model: StructuralModel = {
      id: 'ind-1', projectId: 'p1', name: 'Стат. неопред.', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'A', modelId: 'ind-1', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'B', modelId: 'ind-1', name: 'B', x: 1, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'C', modelId: 'ind-1', name: 'C', x: 2, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'm1', modelId: 'ind-1', name: 'AB', startNodeId: 'A', endNodeId: 'B', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: ts, updatedAt: ts },
        { id: 'm2', modelId: 'ind-1', name: 'BC', startNodeId: 'B', endNodeId: 'C', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 2000, inertiaMm4: null, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'sA', modelId: 'ind-1', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'sB', modelId: 'ind-1', nodeId: 'B', kind: 'roller-x', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'sC', modelId: 'ind-1', nodeId: 'C', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      ],
    };
    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'Сила', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const action: LoadAction = { id: 'act1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'F', distribution: 'point', value: 300, unit: 'kN', axis: 'x', sign: 1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const asg: StructuralLoadAssignment = { id: 'asg1', projectId: 'p1', structuralModelId: 'ind-1', loadCaseId: 'lc1', loadActionId: 'act1', targetKind: 'node', targetId: 'B', assignmentKind: 'nodal-force', sourceValue: 300, sourceUnit: 'kN', value: 300, unit: 'kN', axis: 'x', sign: 1, sourceName: 'F', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 };

    const assembled = assembleAxialStiffnessMatrix(model, '2d');
    expect(assembled.ok).toBe(true);
    if (!assembled.ok) return;
    const outcome = analyzeAxialModel(assembled.assembly, model, lc, [action], [asg]);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    expect(outcome.result.displacements[1].uxMm).toBeCloseTo(0.5, 8);
    expect(outcome.result.memberForces[0].axialForceStartN).toBeCloseTo(100000, 5);
    expect(outcome.result.memberForces[1].axialForceStartN).toBeCloseTo(-200000, 5);
    expect(outcome.result.reactions[0].rxN).toBeCloseTo(-100000, 5);
    expect(outcome.result.reactions[2].rxN).toBeCloseTo(-200000, 5);
  });

  it('solves linear combinations using gammaF * psi superposition and builds valid snapshots', async () => {
    const model: StructuralModel = {
      id: 'bar-comb', projectId: 'p1', name: 'Стойка', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'N1', modelId: 'bar-comb', name: 'N1', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'N2', modelId: 'bar-comb', name: 'N2', x: 0, y: 2, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'M1', modelId: 'bar-comb', name: 'Стойка 1', startNodeId: 'N1', endNodeId: 'N2', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'S1', modelId: 'bar-comb', nodeId: 'N1', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'S2', modelId: 'bar-comb', nodeId: 'N2', kind: 'roller-y', ux: true, uy: false, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      ],
    };
    const gCase: LoadCase = { id: 'g', projectId: 'p1', name: 'Постоянная', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const qCase: LoadCase = { id: 'q', projectId: 'p1', name: 'Временная', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const gAct: LoadAction = { id: 'ga', loadCaseId: 'g', projectId: 'p1', elementId: null, name: 'G', distribution: 'point', value: 100, unit: 'kN', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const qAct: LoadAction = { id: 'qa', loadCaseId: 'q', projectId: 'p1', elementId: null, name: 'Q', distribution: 'point', value: 50, unit: 'kN', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const assignments: StructuralLoadAssignment[] = [
      { id: 'ag', projectId: 'p1', structuralModelId: 'bar-comb', loadCaseId: 'g', loadActionId: 'ga', targetKind: 'node', targetId: 'N2', assignmentKind: 'nodal-force', sourceValue: 100, sourceUnit: 'kN', value: 100, unit: 'kN', axis: 'y', sign: -1, sourceName: 'G', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
      { id: 'aq', projectId: 'p1', structuralModelId: 'bar-comb', loadCaseId: 'q', loadActionId: 'qa', targetKind: 'node', targetId: 'N2', assignmentKind: 'nodal-force', sourceValue: 50, sourceUnit: 'kN', value: 50, unit: 'kN', axis: 'y', sign: -1, sourceName: 'Q', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
    ];
    const combination: LoadCombination = {
      id: 'comb1', projectId: 'p1', name: 'ПС I', kind: 'ultimate', limitState: 'first',
      items: [
        { loadCaseId: 'g', role: 'permanent', gammaF: 1.1, psi: 1, sourceReference: 'СП 20', note: '' },
        { loadCaseId: 'q', role: 'leading', gammaF: 1.3, psi: 0.9, sourceReference: 'СП 20', note: '' },
      ],
      normDocumentId: null, normDesignation: 'СП 20.13330.2016', normEdition: '', normClause: '', verificationStatus: 'unverified',
      createdAt: ts, updatedAt: ts, revision: 1,
    };

    const assembled = assembleAxialStiffnessMatrix(model, '2d');
    expect(assembled.ok).toBe(true);
    if (!assembled.ok) return;
    const outcome = analyzeAxialCombination(assembled.assembly, model, combination, [gCase, qCase], [gAct, qAct], assignments);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    // Total load = -(100*1.1 + 50*1.3*0.9) = -(110 + 58.5) = -168.5 kN = -168500 N
    expect(outcome.result.reactions[0].ryN).toBeCloseTo(168500, 4);
    expect(outcome.result.memberForces[0].axialForceStartN).toBeCloseTo(-168500, 4);

    const record = await createAxialCalculationRecord({
      model, dimension: '2d', sourceKind: 'load-combination', sourceName: combination.name, sourceRevision: combination.revision, result: outcome.result,
    });
    expect(record.task.status).toBe('calculated');
    expect(validateSnapshot(record.revision.snapshot)).toEqual([]);
  });
});
