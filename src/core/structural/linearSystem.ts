import type { StructuralModel } from './model';
import { validateStructuralModel } from './operations';
import type { AxialStiffnessAssembly } from './axialSolver';

export interface ReducedStructuralSystem {
  dimension: '2d' | '3d';
  freeDofIndices: number[];
  constrainedDofIndices: number[];
  freeDofLabels: string[];
  constrainedDofLabels: string[];
  stiffnessMatrixNPerMm: number[][];
  warnings: string[];
}

export type ReductionResult =
  | { ok: true; system: ReducedStructuralSystem }
  | { ok: false; errors: string[]; warnings: string[] };

export interface LinearSolveResult {
  solution: number[];
  residualInfinityNorm: number;
  relativeResidual: number;
  pivotTolerance: number;
}

export type LinearSolveOutcome =
  | { ok: true; result: LinearSolveResult }
  | { ok: false; errors: string[] };

const DEFAULT_RELATIVE_PIVOT_TOLERANCE = 1e-12;

/** Исключает нулевые закреплённые степени свободы из глобальной матрицы. */
export function reduceAxialSystemBySupports(
  assembly: AxialStiffnessAssembly,
  model: StructuralModel,
): ReductionResult {
  const validation = validateStructuralModel(model);
  const errors: string[] = [...validation.errors];
  const warnings: string[] = [...validation.warnings];
  const dofPerNode = assembly.dofPerNode;
  const expectedDofPerNode = assembly.dimension === '2d' ? 2 : 3;
  const totalDofs = assembly.nodeIds.length * dofPerNode;

  if (dofPerNode !== expectedDofPerNode) errors.push('Размерность матрицы не соответствует расчётной размерности.');
  if (assembly.nodeIds.length !== model.nodes.length || assembly.nodeIds.some((id, i) => id !== model.nodes[i]?.id)) {
    errors.push('Порядок узлов модели не совпадает с порядком узлов при сборке матрицы.');
  }
  if (assembly.stiffnessMatrixNPerMm.length !== totalDofs || assembly.stiffnessMatrixNPerMm.some((row) => row.length !== totalDofs)) {
    errors.push('Матрица жёсткости имеет некорректный размер.');
  }
  if (assembly.dofLabels.length !== totalDofs) errors.push('Список степеней свободы не соответствует размеру матрицы.');
  if (assembly.stiffnessMatrixNPerMm.some((row) => row.some((value) => !Number.isFinite(value)))) errors.push('Матрица жёсткости содержит неконечные значения.');
  if (errors.length) return { ok: false, errors, warnings };

  const nodeIndex = new Map(assembly.nodeIds.map((id, index) => [id, index]));
  const constrained = new Set<number>();
  for (const support of model.supports) {
    const index = nodeIndex.get(support.nodeId);
    if (index === undefined) {
      errors.push(`Опора «${support.id}» ссылается на узел, отсутствующий в матрице.`);
      continue;
    }
    const flags = assembly.dimension === '2d'
      ? [support.ux, support.uy]
      : [support.ux, support.uy, support.uz];
    flags.forEach((isConstrained, axis) => {
      if (isConstrained) constrained.add(index * dofPerNode + axis);
    });
    if (support.rx || support.ry || support.rz) {
      warnings.push(`Опора «${support.id}»: поворотные закрепления не участвуют в осевой стержневой модели.`);
    }
    if (assembly.dimension === '2d' && support.uz) {
      warnings.push(`Опора «${support.id}»: закрепление UZ не применяется в плоской модели 2D.`);
    }
  }
  if (errors.length) return { ok: false, errors, warnings };

  const constrainedDofIndices = [...constrained].sort((a, b) => a - b);
  const constrainedSet = new Set(constrainedDofIndices);
  const freeDofIndices = Array.from({ length: totalDofs }, (_, i) => i).filter((i) => !constrainedSet.has(i));
  if (constrainedDofIndices.length === 0) warnings.push('Не задано ни одного учитываемого поступательного закрепления.');
  if (freeDofIndices.length === 0) warnings.push('Все степени свободы закреплены; сокращённая система имеет нулевой размер.');

  const reduced = freeDofIndices.map((i) => freeDofIndices.map((j) => assembly.stiffnessMatrixNPerMm[i][j]));
  return {
    ok: true,
    system: {
      dimension: assembly.dimension,
      freeDofIndices,
      constrainedDofIndices,
      freeDofLabels: freeDofIndices.map((i) => assembly.dofLabels[i]),
      constrainedDofLabels: constrainedDofIndices.map((i) => assembly.dofLabels[i]),
      stiffnessMatrixNPerMm: reduced,
      warnings: [...assembly.warnings, ...warnings],
    },
  };
}

/** Решает A·x=b методом Гаусса с частичным выбором главного элемента. */
export function solveLinearSystem(
  matrix: number[][],
  rhs: number[],
  relativePivotTolerance = DEFAULT_RELATIVE_PIVOT_TOLERANCE,
): LinearSolveOutcome {
  const n = rhs.length;
  if (!Array.isArray(matrix) || matrix.length !== n || matrix.some((row) => !Array.isArray(row) || row.length !== n)) {
    return { ok: false, errors: ['Матрица должна быть квадратной и соответствовать размеру вектора правой части.'] };
  }
  if (!Number.isFinite(relativePivotTolerance) || relativePivotTolerance <= 0 || relativePivotTolerance >= 1) {
    return { ok: false, errors: ['Относительный допуск выбора главного элемента должен находиться между 0 и 1.'] };
  }
  if (matrix.some((row) => row.some((value) => !Number.isFinite(value))) || rhs.some((value) => !Number.isFinite(value))) {
    return { ok: false, errors: ['Матрица и вектор правой части должны содержать только конечные числа.'] };
  }
  if (n === 0) return { ok: true, result: { solution: [], residualInfinityNorm: 0, relativeResidual: 0, pivotTolerance: 0 } };

  const a = matrix.map((row) => [...row]);
  const b = [...rhs];
  let scale = 0;
  for (const row of a) for (const value of row) scale = Math.max(scale, Math.abs(value));
  if (scale === 0) return { ok: false, errors: ['Матрица нулевая: система не имеет единственного решения.'] };
  const pivotTolerance = scale * relativePivotTolerance;

  for (let column = 0; column < n; column += 1) {
    let pivotRow = column;
    let pivotMagnitude = Math.abs(a[column][column]);
    for (let row = column + 1; row < n; row += 1) {
      const candidate = Math.abs(a[row][column]);
      if (candidate > pivotMagnitude) {
        pivotMagnitude = candidate;
        pivotRow = row;
      }
    }
    if (pivotMagnitude <= pivotTolerance) {
      return { ok: false, errors: [`Матрица вырождена или плохо обусловлена: недостаточный ведущий элемент в столбце ${column + 1}. Возможны механизм, недостаточные закрепления или разрыв связности схемы.`] };
    }
    if (pivotRow !== column) {
      [a[column], a[pivotRow]] = [a[pivotRow], a[column]];
      [b[column], b[pivotRow]] = [b[pivotRow], b[column]];
    }
    for (let row = column + 1; row < n; row += 1) {
      const factor = a[row][column] / a[column][column];
      a[row][column] = 0;
      for (let j = column + 1; j < n; j += 1) a[row][j] -= factor * a[column][j];
      b[row] -= factor * b[column];
    }
  }

  const solution = Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    let value = b[row];
    for (let j = row + 1; j < n; j += 1) value -= a[row][j] * solution[j];
    solution[row] = value / a[row][row];
    if (!Number.isFinite(solution[row])) return { ok: false, errors: ['Решение содержит неконечные значения; проверьте масштаб и обусловленность системы.'] };
  }

  let residualInfinityNorm = 0;
  let matrixInfinityNorm = 0;
  let solutionInfinityNorm = 0;
  let rhsInfinityNorm = 0;
  for (let i = 0; i < n; i += 1) {
    const residual = matrix[i].reduce((sum, coefficient, j) => sum + coefficient * solution[j], 0) - rhs[i];
    residualInfinityNorm = Math.max(residualInfinityNorm, Math.abs(residual));
    matrixInfinityNorm = Math.max(matrixInfinityNorm, matrix[i].reduce((sum, value) => sum + Math.abs(value), 0));
    rhsInfinityNorm = Math.max(rhsInfinityNorm, Math.abs(rhs[i]));
    solutionInfinityNorm = Math.max(solutionInfinityNorm, Math.abs(solution[i]));
  }
  const denominator = matrixInfinityNorm * solutionInfinityNorm + rhsInfinityNorm;
  const relativeResidual = denominator === 0 ? residualInfinityNorm : residualInfinityNorm / denominator;
  return { ok: true, result: { solution, residualInfinityNorm, relativeResidual, pivotTolerance } };
}
