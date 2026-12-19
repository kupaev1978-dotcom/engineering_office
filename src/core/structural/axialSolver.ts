import type { StructuralModel, StructuralMember } from './model';
import { validateStructuralModel } from './operations';

export type StructuralSolverDimension = '2d' | '3d';
export type StructuralDofAxis = 'x' | 'y' | 'z';

export interface AxialMemberGeometry {
  memberId: string;
  lengthMm: number;
  direction: [number, number, number];
  axialStiffnessNPerMm: number;
}

export interface AxialStiffnessAssembly {
  engineVersion: string;
  dimension: StructuralSolverDimension;
  dofPerNode: 2 | 3;
  nodeIds: string[];
  dofLabels: string[];
  stiffnessMatrixNPerMm: number[][];
  members: AxialMemberGeometry[];
  units: {
    coordinates: 'm';
    elasticModulus: 'MPa';
    area: 'mm2';
    stiffness: 'N/mm';
    length: 'mm';
  };
  warnings: string[];
}

export type AxialAssemblyResult =
  | { ok: true; assembly: AxialStiffnessAssembly }
  | { ok: false; errors: string[]; warnings: string[] };

export const AXIAL_SOLVER_ENGINE_VERSION = '0.1.0';

const PLANE_TOLERANCE_M = 1e-8;

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function indexOfDof(nodeIndex: number, axisIndex: number, dofPerNode: number): number {
  return nodeIndex * dofPerNode + axisIndex;
}

/**
 * Собирает глобальную матрицу жёсткости осевых стержней.
 *
 * Единицы согласованы следующим образом:
 * E: MPa = N/mm²; A: mm²; L: mm; K: N/mm.
 * Координаты модели хранятся в метрах и переводятся в миллиметры.
 *
 * Функция не прикладывает нагрузки, не учитывает опоры и не решает
 * систему уравнений — это отдельные подэтапы итерации 2.5.
 */
export function assembleAxialStiffnessMatrix(
  model: StructuralModel,
  dimension: StructuralSolverDimension,
): AxialAssemblyResult {
  const validation = validateStructuralModel(model);
  const errors = [...validation.errors];
  const warnings = [...validation.warnings];

  if (dimension !== '2d' && dimension !== '3d') {
    errors.push('Размерность расчётной модели должна быть 2D или 3D.');
  }
  if (model.members.some((member) => member.kind !== 'bar')) {
    errors.push('Решатель 2.5 поддерживает только осевые стержни. Балочные элементы не могут быть пропущены или заменены стержнями.');
  }
  if (model.nodes.length < 2) {
    errors.push('Для сборки матрицы требуется не менее двух узлов.');
  }
  if (model.members.length === 0) {
    errors.push('В расчётной схеме нет стержневых элементов.');
  }

  if (dimension === '2d' && model.nodes.length > 0) {
    const referenceZ = model.nodes[0].z;
    if (model.nodes.some((node) => Math.abs(node.z - referenceZ) > PLANE_TOLERANCE_M)) {
      errors.push('Для плоской схемы 2D все узлы должны лежать в одной плоскости XY (координата Z одинакова).');
    }
  }

  const nodeIndexById = new Map(model.nodes.map((node, index) => [node.id, index]));
  for (const member of model.members) {
    const start = model.nodes.find((node) => node.id === member.startNodeId);
    const end = model.nodes.find((node) => node.id === member.endNodeId);
    if (!start || !end) continue;
    if (!finitePositive(member.elasticModulusMPa) || !finitePositive(member.areaMm2)) {
      errors.push(`Стержень «${member.name}»: E и A должны быть положительными конечными числами.`);
    }
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dz = dimension === '3d' ? end.z - start.z : 0;
    const lengthM = Math.hypot(dx, dy, dz);
    if (!finitePositive(lengthM)) {
      errors.push(`Стержень «${member.name}»: длина должна быть больше нуля.`);
    }
  }

  if (errors.length > 0) return { ok: false, errors, warnings };

  const dofPerNode = dimension === '2d' ? 2 : 3;
  const axes: StructuralDofAxis[] = dimension === '2d' ? ['x', 'y'] : ['x', 'y', 'z'];
  const totalDofs = model.nodes.length * dofPerNode;
  const matrix = Array.from({ length: totalDofs }, () => Array<number>(totalDofs).fill(0));
  const memberResults: AxialMemberGeometry[] = [];

  for (const member of model.members as StructuralMember[]) {
    const startIndex = nodeIndexById.get(member.startNodeId);
    const endIndex = nodeIndexById.get(member.endNodeId);
    if (startIndex === undefined || endIndex === undefined) continue;

    const start = model.nodes[startIndex];
    const end = model.nodes[endIndex];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dz = dimension === '3d' ? end.z - start.z : 0;
    const lengthM = Math.hypot(dx, dy, dz);
    const lengthMm = lengthM * 1000;
    const direction: [number, number, number] = [
      dx / lengthM,
      dy / lengthM,
      dimension === '3d' ? dz / lengthM : 0,
    ];
    const axialStiffness = (member.elasticModulusMPa * member.areaMm2) / lengthMm;

    // Локальная осевая жёсткость в глобальных координатах:
    // [ +nnᵀ  -nnᵀ ]
    // [ -nnᵀ  +nnᵀ ] * EA/L
    for (let a = 0; a < dofPerNode; a += 1) {
      for (let b = 0; b < dofPerNode; b += 1) {
        const value = axialStiffness * direction[a] * direction[b];
        const iA = indexOfDof(startIndex, a, dofPerNode);
        const iB = indexOfDof(startIndex, b, dofPerNode);
        const jA = indexOfDof(endIndex, a, dofPerNode);
        const jB = indexOfDof(endIndex, b, dofPerNode);
        matrix[iA][iB] += value;
        matrix[jA][jB] += value;
        matrix[iA][jB] -= value;
        matrix[jA][iB] -= value;
      }
    }

    memberResults.push({
      memberId: member.id,
      lengthMm,
      direction,
      axialStiffnessNPerMm: axialStiffness,
    });
  }

  const dofLabels = model.nodes.flatMap((node) => axes.map((axis) => `${node.id}:${axis.toUpperCase()}`));
  if (dimension === '2d') {
    warnings.push('Плоская модель использует только UX и UY; все узлы должны иметь одинаковую координату Z.');
  }
  warnings.push('На этом этапе собрана только матрица жёсткости. Нагрузки, закрепления, решение системы, реакции и усилия будут добавлены в следующих подэтапах.');
  warnings.push('Балочные элементы, изгиб, кручение и поворотные степени свободы не поддерживаются.');

  return {
    ok: true,
    assembly: {
      engineVersion: AXIAL_SOLVER_ENGINE_VERSION,
      dimension,
      dofPerNode,
      nodeIds: model.nodes.map((node) => node.id),
      dofLabels,
      stiffnessMatrixNPerMm: matrix,
      members: memberResults,
      units: {
        coordinates: 'm',
        elasticModulus: 'MPa',
        area: 'mm2',
        stiffness: 'N/mm',
        length: 'mm',
      },
      warnings,
    },
  };
}
