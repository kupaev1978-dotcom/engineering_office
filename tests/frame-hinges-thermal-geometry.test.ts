import { describe, expect, it } from 'vitest';
import { analyzeFrame2DCase } from '../src/core/structural/frameSolver2d';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { calculateGeometry } from '../src/core/geometry/operations';
import { buildCalculationDocx } from '../src/core/calculations/calculationExport';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-15T00:00:00.000Z';

describe('2D frame hinges, thermal loads, geometry presets, and diagram image embedding', () => {
  it('models cantilever beam with end hinge releasing moment to zero (propped vs hinged joint)', () => {
    // Fixed support at A (x=0), roller-x at B (x=4), PLUS a beam from A to B with endHinge=false vs startHinge=true
    // Simpler exact benchmark: fixed at A (x=0), pinned at B (x=4), beam A-B with startHinge=true, endHinge=false?
    // Wait: at pinned support B, M_B=0; if startHinge=true at A, that's a mechanism!
    // Instead: fixed at A (x=0), fixed at B (x=4), beam A-B has startHinge=true, endHinge=false, uniform q=-10 kN/m!
    // Analytical solution for propped cantilever (hinged at A, fixed at B, L=4, q=10):
    // R_A = 3/8 * q * L = 15 kN; R_B = 5/8 * q * L = 25 kN; M_A = 0; M_B = -q*L^2/8 = -20 kN*m!
    const model: StructuralModel = {
      id: 'm1', projectId: 'p1', name: 'Шарнир в раме', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'nA', modelId: 'm1', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'nB', modelId: 'm1', name: 'B', x: 4, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        {
          id: 'mem1', modelId: 'm1', name: 'Балка A-B', startNodeId: 'nA', endNodeId: 'nB', kind: 'beam',
          materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 4e7,
          startHinge: true, endHinge: false, createdAt: ts, updatedAt: ts,
        },
      ],
      supports: [
        { id: 'sA', modelId: 'm1', nodeId: 'nA', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
        { id: 'sB', modelId: 'm1', nodeId: 'nB', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
      ],
    };
    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'q=10', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const act: LoadAction = { id: 'act1', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'q', distribution: 'line', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const asg: StructuralLoadAssignment = { id: 'asg1', projectId: 'p1', structuralModelId: 'm1', loadCaseId: 'lc1', loadActionId: 'act1', targetKind: 'member', targetId: 'mem1', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 };

    const out = analyzeFrame2DCase(model, lc, [act], [asg]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const rA = out.result.reactions.find(r => r.nodeId === 'nA')!;
    const rB = out.result.reactions.find(r => r.nodeId === 'nB')!;
    expect(rA.ryKN).toBeCloseTo(15, 4);
    expect(rB.ryKN).toBeCloseTo(25, 4);
    expect(out.result.memberDiagrams[0].momentStartKNM).toBeCloseTo(0, 6);
    expect(out.result.memberDiagrams[0].momentEndKNM).toBeCloseTo(-20, 4);
    expect(out.result.equilibrium.imbalanceNorm).toBeLessThan(1e-6);

    // 3-node Gerber beam A(x=0, fixed) -- B(x=2, free node) --[startHinge]-- C(x=6, roller-x) with P_B=-12 kN
    // Wait: AB is cantilever of L=2, BC is simply supported of L=4 with hinge at B -> R_C = 0, M_B = 0, R_A = +12 kN, M_A = -24 kN*m!
    const gerber: StructuralModel = {
      id: 'm1g', projectId: 'p1', name: 'Герберовский прогон', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'nA', modelId: 'm1g', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'nB', modelId: 'm1g', name: 'B', x: 2, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'nC', modelId: 'm1g', name: 'C', x: 6, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        { id: 'mAB', modelId: 'm1g', name: 'AB', startNodeId: 'nA', endNodeId: 'nB', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 4e7, createdAt: ts, updatedAt: ts },
        { id: 'mBC', modelId: 'm1g', name: 'BC', startNodeId: 'nB', endNodeId: 'nC', kind: 'beam', materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 4e7, startHinge: true, createdAt: ts, updatedAt: ts },
      ],
      supports: [
        { id: 'sA', modelId: 'm1g', nodeId: 'nA', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
        { id: 'sC', modelId: 'm1g', nodeId: 'nC', kind: 'roller-x', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      ],
    };
    const actNode: LoadAction = { id: 'actN', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'P', distribution: 'point', value: 12, unit: 'kN', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const asgNode: StructuralLoadAssignment = { id: 'asgN', projectId: 'p1', structuralModelId: 'm1g', loadCaseId: 'lc1', loadActionId: 'actN', targetKind: 'node', targetId: 'nB', assignmentKind: 'nodal-force', sourceValue: 12, sourceUnit: 'kN', value: 12, unit: 'kN', axis: 'y', sign: -1, sourceName: 'P', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const gerberOut = analyzeFrame2DCase(gerber, lc, [actNode], [asgNode]);
    expect(gerberOut.ok).toBe(true);
    if (!gerberOut.ok) return;
    expect(gerberOut.result.reactions.find(r => r.nodeId === 'nA')!.ryKN).toBeCloseTo(12, 4);
    expect(gerberOut.result.reactions.find(r => r.nodeId === 'nC')!.ryKN).toBeCloseTo(0, 4);
    expect(gerberOut.result.memberDiagrams[1].momentStartKNM).toBeCloseTo(0, 6);
    expect(gerberOut.result.memberDiagrams[0].momentStartKNM).toBeCloseTo(-24, 4);
  });

  it('computes axial thermal restraint force N = -E*A*alpha*dT and gradient curvature', () => {
    const model: StructuralModel = {
      id: 'm2', projectId: 'p1', name: 'Стержень ΔT', description: '', revision: 1, createdAt: ts, updatedAt: ts,
      nodes: [
        { id: 'nA', modelId: 'm2', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
        { id: 'nB', modelId: 'm2', name: 'B', x: 5, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      ],
      members: [
        {
          id: 'mem1', modelId: 'm2', name: 'Ригель', startNodeId: 'nA', endNodeId: 'nB', kind: 'beam',
          materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 4000, inertiaMm4: 2e7,
          createdAt: ts, updatedAt: ts,
        },
      ],
      supports: [
        { id: 'sA', modelId: 'm2', nodeId: 'nA', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
        { id: 'sB', modelId: 'm2', nodeId: 'nB', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: ts, updatedAt: ts },
      ],
    };
    const lc: LoadCase = { id: 'lc1', projectId: 'p1', name: 'Нагрев', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };

    // EA = 200e6 kPa * 4e-3 m2 = 800,000 kN; alpha=1e-5; dT=+25°C -> N = -800000 * 1e-5 * 25 = -200 kN compression!
    const out = analyzeFrame2DCase(model, lc, [], [], [{
      deltaTAxialC: 25,
      deltaTGradientC: 20,
      sectionHeightM: 0.4,
      alphaPerC: 1e-5,
    }]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    const diag = out.result.memberDiagrams[0];
    expect(diag.axialStartKN).toBeCloseTo(-200, 3);
    // EI = 200e6 * 2e-5 = 4000 kN*m2; M = -EI * alpha * dGrad / h = -4000 * 1e-5 * 20 / 0.4 = -2 kN*m
    expect(diag.momentStartKNM).toBeCloseTo(-2, 4);
    expect(out.result.equilibrium.imbalanceNorm).toBeLessThan(1e-6);
  });

  it('computes triangle, trapezoid, opening subtraction, and cross-section prismoid + embeds diagram PNG in Word', async () => {
    const tri = calculateGeometry({ kind: 'triangle', sideA: 3, sideB: 4, sideC: 5 });
    expect(tri.areaM2).toBeCloseTo(6, 6);
    expect(tri.perimeterM).toBeCloseTo(12, 6);

    const trap = calculateGeometry({ kind: 'trapezoid', baseA: 6, baseB: 4, height: 3 });
    expect(trap.areaM2).toBeCloseTo(15, 6);

    const net = calculateGeometry({ kind: 'opening-subtraction', outerAreaM2: 45, openingAreaM2: 2.1, openingCount: 3 });
    expect(net.areaM2).toBeCloseTo(38.7, 6);

    const prismoid = calculateGeometry({ kind: 'section-prismoid', area1M2: 12, area2M2: 18, lengthM: 25 });
    expect(prismoid.volumeM3).toBeCloseTo(375, 6);

    const rec = await createFieldCalculationRecord({
      projectId: 'p1',
      moduleId: 'frame-2d',
      title: 'Рама с рисунком',
      inputs: [{ key: 'L', label: 'Пролёт', value: 6, unitId: 'm' }],
      results: [{ key: 'M', label: 'Момент Mmax', value: 45, unitId: 'kN_m' }],
    });
    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const docx = readZip(new Uint8Array(await buildCalculationDocx(rec.task, 'Проект', [rec.revision], [{
      bytes: fakePng, mimeType: 'image/png', caption: 'Эпюра M рамы',
    }]).arrayBuffer()));
    expect(docx.has('word/media/image1.png')).toBe(true);
    expect(utf8.decode(docx.get('word/document.xml')!)).toContain('Эпюра M рамы');
  });
});
