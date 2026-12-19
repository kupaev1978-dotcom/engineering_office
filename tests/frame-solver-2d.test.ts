import { describe, expect, it } from 'vitest';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { analyzeFrame2DCase, analyzeFrame2DCombination } from '../src/core/structural/frameSolver2d';
import type { LoadCombination } from '../src/core/loads/combinationModel';

const ts = '2026-12-10T00:00:00.000Z';

describe('2D frame FEA solver', () => {
  it('correctly handles beam with end hinge + elastic spring support', () => {
    const model: StructuralModel = {
      id: 'm-spring', projectId: 'p1', name: 'Балка с пружиной', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'A', modelId: 'm-spring', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'B', modelId: 'm-spring', name: 'B', x: 6, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [{
        id: 'AB', modelId: 'm-spring', name: 'AB', startNodeId: 'A', endNodeId: 'B', kind: 'beam',
        materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 8e7,
        startHinge: false, endHinge: true, createdAt: ts, updatedAt: ts,
      }],
      supports: [
        { id: 'sA', modelId: 'm-spring', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'sB', modelId: 'm-spring', nodeId: 'B', kind: 'custom', ux: false, uy: false, uz: false, rx: false, ry: false, rz: false, springKyKNPerM: 20000, createdAt: ts, updatedAt: ts },
      ],
    };

    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'q', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const act: LoadAction = { id: 'a1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'q', distribution: 'line', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const asg: StructuralLoadAssignment = { id: 'as1', projectId: 'p1', structuralModelId: 'm-spring', loadCaseId: 'lc1', loadActionId: 'a1', targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 };

    const out = analyzeFrame2DCase(model, lc, [act], [asg]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    // Момент на шарнирном конце B должен быть ~0
    expect(out.result.memberDiagrams[0].momentEndKNM).toBeCloseTo(0, 5);
    // Реакция на пружине
    expect(out.result.reactions[1].ryKN).toBeGreaterThan(20);
    expect(out.result.equilibrium.imbalanceNorm).toBeCloseTo(0, 6);
  });

  it('solves a two-span continuous beam under uniform distributed load accurately', () => {
    // Nodes: A(0,0), B(4,0), C(8,0), uniform downward q = 12 kN/m on both spans
    // Textbook exact: R_A = R_C = 3/8 * qL = 18 kN, R_B = 10/8 * qL = 60 kN, M_B = -qL^2/8 = -24 kN*m
    const model: StructuralModel = {
      id: 'cont-beam', projectId: 'p1', name: 'Двухпролётная балка', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'A', modelId: 'cont-beam', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'B', modelId: 'cont-beam', name: 'B', x: 4, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'C', modelId: 'cont-beam', name: 'C', x: 8, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'AB', modelId: 'cont-beam', name: 'Пролёт 1', startNodeId: 'A', endNodeId: 'B', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 4000, inertiaMm4: 80000000, createdAt: ts, updatedAt: ts },
        { id: 'BC', modelId: 'cont-beam', name: 'Пролёт 2', startNodeId: 'B', endNodeId: 'C', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 4000, inertiaMm4: 80000000, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'sA', modelId: 'cont-beam', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'sB', modelId: 'cont-beam', nodeId: 'B', kind: 'roller-y', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'sC', modelId: 'cont-beam', nodeId: 'C', kind: 'roller-y', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      ],
    };
    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'UDL', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const actions: LoadAction[] = [
      { id: 'a1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'q1', distribution: 'line', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
      { id: 'a2', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'q2', distribution: 'line', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
    ];
    const assignments: StructuralLoadAssignment[] = [
      { id: 'as1', projectId: 'p1', structuralModelId: 'cont-beam', loadCaseId: 'lc1', loadActionId: 'a1', targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load', sourceValue: 12, sourceUnit: 'kN/m', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q1', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
      { id: 'as2', projectId: 'p1', structuralModelId: 'cont-beam', loadCaseId: 'lc1', loadActionId: 'a2', targetKind: 'member', targetId: 'BC', assignmentKind: 'member-line-load', sourceValue: 12, sourceUnit: 'kN/m', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q2', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
    ];

    const out = analyzeFrame2DCase(model, lc, actions, assignments);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    expect(out.result.reactions[0].ryKN).toBeCloseTo(18, 5);
    expect(out.result.reactions[1].ryKN).toBeCloseTo(60, 5);
    expect(out.result.reactions[2].ryKN).toBeCloseTo(18, 5);
    expect(out.result.memberDiagrams[0].momentEndKNM).toBeCloseTo(-24, 4);
    expect(out.result.memberDiagrams[1].momentStartKNM).toBeCloseTo(-24, 4);
    expect(out.result.equilibrium.imbalanceNorm).toBeCloseTo(0, 5);
  });

  it('solves portal frame with rigid corners, lateral wind, and mixed truss brace', () => {
    // Portal frame: A(0,0) fixed, B(0,4), C(6,4), D(6,0) fixed + pinned diagonal bar A-C
    const model: StructuralModel = {
      id: 'portal', projectId: 'p1', name: 'Портальная рама', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'A', modelId: 'portal', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'B', modelId: 'portal', name: 'B', x: 0, y: 4, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'C', modelId: 'portal', name: 'C', x: 6, y: 4, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'D', modelId: 'portal', name: 'D', x: 6, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'AB', modelId: 'portal', name: 'Стойка 1', startNodeId: 'A', endNodeId: 'B', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 60000000, createdAt: ts, updatedAt: ts },
        { id: 'BC', modelId: 'portal', name: 'Ригель', startNodeId: 'B', endNodeId: 'C', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 90000000, createdAt: ts, updatedAt: ts },
        { id: 'CD', modelId: 'portal', name: 'Стойка 2', startNodeId: 'C', endNodeId: 'D', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 60000000, createdAt: ts, updatedAt: ts },
        { id: 'AC', modelId: 'portal', name: 'Связь', startNodeId: 'A', endNodeId: 'C', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1200, inertiaMm4: null, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'sA', modelId: 'portal', nodeId: 'A', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
        { id: 'sD', modelId: 'portal', nodeId: 'D', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
      ],
    };
    const lcG: LoadCase = { id: 'g', projectId: 'p1', name: 'Постоянная', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const lcW: LoadCase = { id: 'w', projectId: 'p1', name: 'Ветер', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const actions: LoadAction[] = [
      { id: 'ag', loadCaseId: 'g', projectId: 'p1', elementId: null, name: 'q_rig', distribution: 'line', value: 15, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
      { id: 'aw', loadCaseId: 'w', projectId: 'p1', elementId: null, name: 'W', distribution: 'point', value: 25, unit: 'kN', axis: 'x', sign: 1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
    ];
    const assignments: StructuralLoadAssignment[] = [
      { id: 'asg', projectId: 'p1', structuralModelId: 'portal', loadCaseId: 'g', loadActionId: 'ag', targetKind: 'member', targetId: 'BC', assignmentKind: 'member-line-load', sourceValue: 15, sourceUnit: 'kN/m', value: 15, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q_rig', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
      { id: 'asw', projectId: 'p1', structuralModelId: 'portal', loadCaseId: 'w', loadActionId: 'aw', targetKind: 'node', targetId: 'B', assignmentKind: 'nodal-force', sourceValue: 25, sourceUnit: 'kN', value: 25, unit: 'kN', axis: 'x', sign: 1, sourceName: 'W', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
    ];
    const comb: LoadCombination = {
      id: 'c1', projectId: 'p1', name: 'ОСН-1', kind: 'ultimate', limitState: 'first',
      items: [
        { loadCaseId: 'g', role: 'permanent', gammaF: 1.1, psi: 1, sourceReference: '', note: '' },
        { loadCaseId: 'w', role: 'leading', gammaF: 1.4, psi: 1, sourceReference: '', note: '' },
      ],
      normDocumentId: null, normDesignation: 'СП 20', normEdition: '', normClause: '', verificationStatus: 'unverified',
      createdAt: ts, updatedAt: ts, revision: 1,
    };

    const out = analyzeFrame2DCombination(model, comb, [lcG, lcW], actions, assignments);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    // Total vertical load = 15 * 1.1 * 6 = 99 kN; total horizontal = 25 * 1.4 = 35 kN
    expect(out.result.reactions[0].ryKN + out.result.reactions[1].ryKN).toBeCloseTo(99, 4);
    expect(out.result.reactions[0].rxKN + out.result.reactions[1].rxKN).toBeCloseTo(-35, 4);
    expect(out.result.equilibrium.imbalanceNorm).toBeCloseTo(0, 5);
    // Diagonal bar has zero bending moment
    expect(out.result.memberDiagrams[3].maxAbsMomentKNM).toBe(0);
    expect(out.result.memberDiagrams[3].maxAbsAxialKN).toBeGreaterThan(0);
  });
});
