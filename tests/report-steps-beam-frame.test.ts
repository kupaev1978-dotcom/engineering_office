import { describe, expect, it } from 'vitest';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { analyzeFrame2DCase } from '../src/core/structural/frameSolver2d';
import { assembleAxialStiffnessMatrix } from '../src/core/structural/axialSolver';
import { analyzeAxialModel } from '../src/core/structural/axialAnalysis';
import { buildBeamBendingSteps, calculateRcFlexuralRebar, solveBeamBending } from '../src/core/structural/beamBending';
import { createAxialCalculationRecord, createFrame2DCalculationRecord } from '../src/core/structural/calculationIntegration';
import { buildCalculationReportDocx } from '../src/core/calculations/calculationReport';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-10T00:00:00.000Z';

const contBeamModel: StructuralModel = {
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

const frameLoadCase: LoadCase = {
  id: 'lc1', projectId: 'p1', name: 'UDL', kind: 'variable', description: '',
  normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1,
};

const frameActions: LoadAction[] = [
  { id: 'a1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'q1', distribution: 'line', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
  { id: 'a2', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'q2', distribution: 'line', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
];

const frameAssignments: StructuralLoadAssignment[] = [
  { id: 'as1', projectId: 'p1', structuralModelId: 'cont-beam', loadCaseId: 'lc1', loadActionId: 'a1', targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load', sourceValue: 12, sourceUnit: 'kN/m', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q1', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
  { id: 'as2', projectId: 'p1', structuralModelId: 'cont-beam', loadCaseId: 'lc1', loadActionId: 'a2', targetKind: 'member', targetId: 'BC', assignmentKind: 'member-line-load', sourceValue: 12, sourceUnit: 'kN/m', value: 12, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q2', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 },
];

describe('report steps for beam, frame and axial calculations', () => {
  it('builds beam steps: qL^2/8, sigma = M/W and SP 63 rebar sizing', () => {
    const pointLoads = [{ id: 'pl-1', positionM: 3, forceKN: 25 }];
    const beam = solveBeamBending({
      spanM: 6, supportKind: 'pinned-pinned', uniformLoadKNM: 18, pointLoads,
      elasticModulusMPa: 206000, inertiaM4: 3541e-8, sectionModulusM3: 285.5e-6,
    });
    const rc = calculateRcFlexuralRebar({
      momentKNM: beam.maxAbsMomentKNM, widthMm: 250, heightMm: 500, coverMm: 40,
      concreteClass: 'B25', rebarGrade: 'A500C',
    });
    const steps = buildBeamBendingSteps({
      beam, uniformLoadKNM: 18, pointLoads,
      elasticModulusMPa: 206000, inertiaCm4: 3541, sectionModulusCm3: 285.5, ryMPa: 240,
      rc, rcSection: { widthMm: 250, heightMm: 500, coverMm: 40 }, rebarGrade: 'A500C',
    });

    const formulas = steps.map(s => s.formula).join('\n');
    expect(formulas).toContain('R_A = q·L/2 + Σ P_i·b_i/L');
    expect(formulas).toContain('M_q = q·L²/8');
    expect(formulas).toContain('σ = M_max / W_x');
    expect(formulas).toContain('σ = M_max / W_x ≤ R_y');
    expect(formulas).toContain('A_s = ξ·b·h₀·R_b / R_s');
    expect(formulas).toContain('A_s = max(A_s,треб; A_s,min)');

    // M_q = qL^2/8 = 18 * 36 / 8 = 81 kN*m
    const uniformMoment = steps.find(s => s.stepTitle === 'Изгибающий момент от равномерной нагрузки');
    expect(uniformMoment?.result).toBe('81 кН·м');
    expect(uniformMoment?.substitution).toContain('18');

    // sigma = M/W prints the stress the solver computed from the same numbers
    const stressStep = steps.find(s => s.stepTitle === 'Нормальное напряжение в сечении');
    expect(stressStep).toBeTruthy();
    expect(stressStep?.result).toContain('МПа');

    // Rebar steps carry SP 63.13330 clause refs and a bar selection
    expect(steps.filter(s => s.clauseRef === 'СП 63.13330 п. 8.1.8').length).toBeGreaterThanOrEqual(4);
    const barPick = steps.find(s => s.stepTitle === 'Подбор по сортаменту');
    expect(barPick?.result).toContain('A500C');
    expect(barPick?.result).toContain('мм²');
  });

  it('adds frame steps (K·U = F, M/Q/N, sigma = N/A, equilibrium) to the record and Word report', async () => {
    const out = analyzeFrame2DCase(contBeamModel, frameLoadCase, frameActions, frameAssignments);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const record = await createFrame2DCalculationRecord({
      model: contBeamModel, sourceKind: 'load-case', sourceName: 'UDL', sourceRevision: 1, result: out.result,
    });
    const steps = record.revision.snapshot.steps ?? [];
    expect(steps.length).toBeGreaterThanOrEqual(6);

    const formulas = steps.map(s => s.formula).join('\n');
    expect(formulas).toContain('K·U = F');
    expect(formulas).toContain('M(x) = −M₁ + Q₁·x');
    expect(formulas).toContain('Q(x) = Q₁ + q_y·x');
    expect(formulas).toContain('N(x) = −N₁ − q_x·x');
    expect(formulas).toContain('σ = |N| / A');
    expect(formulas).toContain('‖ΣF‖');

    // Extreme values the solver produced are referenced in the steps
    expect(steps.some(s => s.result.includes('кН·м'))).toBe(true);
    expect(steps.find(s => s.stepTitle === 'Невязка равновесия системы')).toBeTruthy();

    const docx = readZip(new Uint8Array(await buildCalculationReportDocx(record.task, [record.revision], { projectName: 'Тест' }).arrayBuffer()));
    const xml = utf8.decode(docx.get('word/document.xml')!);
    expect(xml).toContain('M(x) = −M₁ + Q₁·x');
    expect(xml).toContain('σ = |N| / A');
  });

  it('adds axial steps (N = EA·dl/l, sigma = N/A, reactions, equilibrium) to the axial record', async () => {
    const model: StructuralModel = {
      id: 'bar-1', projectId: 'p1', name: 'Стойка', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'N1', modelId: 'bar-1', name: 'N1', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'N2', modelId: 'bar-1', name: 'N2', x: 0, y: 2, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'M1', modelId: 'bar-1', name: 'Стойка 1', startNodeId: 'N1', endNodeId: 'N2', kind: 'bar', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 1000, inertiaMm4: null, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'S1', modelId: 'bar-1', nodeId: 'N1', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
        { id: 'S2', modelId: 'bar-1', nodeId: 'N2', kind: 'roller-y', ux: true, uy: false, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      ],
    };
    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'Сила', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const action: LoadAction = { id: 'a1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'P', distribution: 'point', value: 100, unit: 'kN', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const asg: StructuralLoadAssignment = { id: 'as1', projectId: 'p1', structuralModelId: 'bar-1', loadCaseId: 'lc1', loadActionId: 'a1', targetKind: 'node', targetId: 'N2', assignmentKind: 'nodal-force', sourceValue: 100, sourceUnit: 'kN', value: 100, unit: 'kN', axis: 'y', sign: -1, sourceName: 'P', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 };

    const assembled = assembleAxialStiffnessMatrix(model, '2d');
    expect(assembled.ok).toBe(true);
    if (!assembled.ok) return;
    const out = analyzeAxialModel(assembled.assembly, model, lc, [action], [asg]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const record = await createAxialCalculationRecord({
      model, dimension: '2d', sourceKind: 'load-case', sourceName: 'P', sourceRevision: 1, result: out.result,
    });
    const steps = record.revision.snapshot.steps ?? [];
    const formulas = steps.map(s => s.formula).join('\n');
    expect(formulas).toContain('K·U = F');
    expect(formulas).toContain('N = E·A·Δl/l ± q·l/2');
    expect(formulas).toContain('σ = N / A');
    expect(formulas).toContain('R = K·u − F');
    expect(formulas).toContain('ΣF = F_прилож + R_опор');
    expect(steps.find(s => s.stepTitle === 'Осевые напряжения в стержнях')?.result).toContain('МПа');
  });
});
