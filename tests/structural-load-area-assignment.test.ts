import { describe, expect, it } from 'vitest';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { validateStructuralLoadAssignment } from '../src/core/structural/loadAssignments';
import { analyzeFrame2DCase } from '../src/core/structural/frameSolver2d';

const ts = '2026-12-10T00:00:00.000Z';

function simpleBeamModel(): StructuralModel {
  return {
    id: 'area-beam', projectId: 'p1', name: 'Балка под площадной нагрузкой', description: '', revision: 1, createdAt: ts, updatedAt: ts,
    nodes: [
      { id: 'A', modelId: 'area-beam', name: 'A', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      { id: 'B', modelId: 'area-beam', name: 'B', x: 6, y: 0, z: 0, createdAt: ts, updatedAt: ts },
    ],
    members: [{
      id: 'AB', modelId: 'area-beam', name: 'Ригель', startNodeId: 'A', endNodeId: 'B', kind: 'beam',
      materialName: 'Сталь', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 8e7,
      createdAt: ts, updatedAt: ts,
    }],
    supports: [
      { id: 'sA', modelId: 'area-beam', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
      { id: 'sB', modelId: 'area-beam', nodeId: 'B', kind: 'roller-y', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: ts, updatedAt: ts },
    ],
  };
}

describe('Площадная нагрузка на стержень через грузовую ширину', () => {
  const model = simpleBeamModel();
  const loadCase: LoadCase = { id: 'lc1', projectId: 'p1', name: 'Полезная', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: ts, updatedAt: ts, revision: 1 };
  const areaAction: LoadAction = {
    id: 'a-area', loadCaseId: 'lc1', projectId: 'p1', elementId: null, name: 'p = 5 кН/м²', distribution: 'area',
    value: 5, unit: 'kN/m2', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: ts, updatedAt: ts, revision: 1,
  };
  const areaAssignment: StructuralLoadAssignment = {
    id: 'as-area', projectId: 'p1', structuralModelId: 'area-beam', loadCaseId: 'lc1', loadActionId: 'a-area',
    targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load',
    sourceValue: 5, sourceUnit: 'kN/m2', value: 10, unit: 'kN/m', tributaryWidthM: 2,
    axis: 'y', sign: -1, sourceName: 'p = 5 кН/м²', sourceRevision: 1, note: '', createdAt: ts, updatedAt: ts, revision: 1,
  };

  it('валидирует преобразование q = p·b и отклоняет отсутствующую или нулевую грузовую ширину', () => {
    expect(validateStructuralLoadAssignment(areaAssignment, model, loadCase, areaAction, [areaAssignment]).valid).toBe(true);

    const noWidth = validateStructuralLoadAssignment({ ...areaAssignment, tributaryWidthM: undefined }, model, loadCase, areaAction);
    expect(noWidth.valid).toBe(false);
    expect(noWidth.errors.join(' ')).toMatch(/грузовую ширину/);

    const zeroWidth = validateStructuralLoadAssignment({ ...areaAssignment, tributaryWidthM: 0 }, model, loadCase, areaAction);
    expect(zeroWidth.valid).toBe(false);
    expect(zeroWidth.errors.join(' ')).toMatch(/b > 0/);

    const wrongValue = validateStructuralLoadAssignment({ ...areaAssignment, value: 12 }, model, loadCase, areaAction);
    expect(wrongValue.valid).toBe(false);
    expect(wrongValue.errors.join(' ')).toMatch(/p·b/);

    const wrongUnit = validateStructuralLoadAssignment({ ...areaAssignment, unit: 'kN' }, model, loadCase, areaAction);
    expect(wrongUnit.valid).toBe(false);
    expect(wrongUnit.errors.join(' ')).toMatch(/кН\/м/);
  });

  it('линейная нагрузка по-прежнему принимается без грузовой ширины', () => {
    const lineAction: LoadAction = { ...areaAction, id: 'a-line', name: 'q = 10 кН/м', distribution: 'line', value: 10, unit: 'kN/m' };
    const lineAssignment: StructuralLoadAssignment = {
      ...areaAssignment, id: 'as-line', loadActionId: 'a-line', sourceValue: 10, sourceUnit: 'kN/m',
      value: 10, unit: 'kN/m', sourceName: 'q = 10 кН/м', tributaryWidthM: undefined,
    };
    expect(validateStructuralLoadAssignment(lineAssignment, model, loadCase, lineAction, [lineAssignment]).valid).toBe(true);
  });

  it('2D рама принимает площадное назначение как линейную нагрузку q = p·b и даёт верные реакции', () => {
    const out = analyzeFrame2DCase(model, loadCase, [areaAction], [areaAssignment]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;

    // q = 5 кН/м² × 2 м = 10 кН/м на пролёте 6 м: суммарно 60 кН, реакции по 30 кН.
    expect(out.result.reactions[0].ryKN).toBeCloseTo(30, 5);
    expect(out.result.reactions[1].ryKN).toBeCloseTo(30, 5);
    expect(out.result.equilibrium.imbalanceNorm).toBeCloseTo(0, 5);
    // Эквивалентная линейная нагрузка для сравнения с линейным назначением.
    const lineAction: LoadAction = { ...areaAction, id: 'a-line', name: 'q = 10 кН/м', distribution: 'line', value: 10, unit: 'kN/m' };
    const lineAssignment: StructuralLoadAssignment[] = [{ ...areaAssignment, id: 'as-line', loadActionId: 'a-line', sourceValue: 10, sourceUnit: 'kN/m', tributaryWidthM: undefined }];
    const lineOut = analyzeFrame2DCase(model, loadCase, [lineAction], lineAssignment);
    expect(lineOut.ok).toBe(true);
    if (!lineOut.ok) return;
    expect(out.result.reactions[0].ryKN).toBeCloseTo(lineOut.result.reactions[0].ryKN, 6);
    // qL²/8 = 10·36/8 = 45 кН·м — максимум момента в середине пролёта.
    expect(out.result.memberDiagrams[0].maxAbsMomentKNM).toBeGreaterThan(44);
    expect(out.result.memberDiagrams[0].maxAbsMomentKNM).toBeLessThanOrEqual(45.001);
  });
});
