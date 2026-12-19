import type { LoadAction, LoadCase } from '../loads/model';
import type { LoadCombination } from '../loads/combinationModel';
import { getCombinationFactor, validateLoadCombination } from '../loads/combinationOperations';
import type { StructuralModel } from './model';
import type { AxialStiffnessAssembly, StructuralDofAxis } from './axialSolver';
import type { StructuralLoadAssignment } from './loadAssignments';
import { validateStructuralLoadAssignment } from './loadAssignments';
import { reduceAxialSystemBySupports, solveLinearSystem } from './linearSystem';

export interface AxialNodalResult { nodeId: string; uxMm: number; uyMm: number; uzMm: number | null; }
export interface AxialSupportReaction { nodeId: string; rxN: number; ryN: number; rzN: number | null; resultantN: number; }
export interface AxialMemberForceResult {
  memberId: string; lengthMm: number; axialForceStartN: number; axialForceEndN: number;
  stressStartMPa: number; stressEndMPa: number;
}
export interface AxialAnalysisResult {
  engineVersion: string; loadCaseId: string; dimension: '2d' | '3d';
  displacements: AxialNodalResult[]; reactions: AxialSupportReaction[];
  memberForces: AxialMemberForceResult[]; globalLoadVectorN: number[];
  residualInfinityNormN: number; relativeResidual: number;
  equilibrium: { appliedForceN: [number, number, number]; supportReactionN: [number, number, number]; imbalanceN: [number, number, number]; imbalanceNormN: number; };
  warnings: string[];
}
export type AxialAnalysisOutcome =
  | { ok: true; result: AxialAnalysisResult }
  | { ok: false; errors: string[]; warnings: string[] };

const AXIS_INDEX: Record<StructuralDofAxis, number> = { x: 0, y: 1, z: 2 };
const AXIS_TOLERANCE = 1e-8;
const norm = (v: number[]) => Math.hypot(...v);

interface WeightedLoadCase {
  loadCase: LoadCase;
  factor: number;
}

function analyzeAxialWeightedCases(
  assembly: AxialStiffnessAssembly,
  model: StructuralModel,
  weightedCases: WeightedLoadCase[],
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
  primaryLoadCaseId: string,
  extraWarnings: string[] = [],
  extraErrors: string[] = [],
): AxialAnalysisOutcome {
  const warnings = [...assembly.warnings, ...extraWarnings];
  const errors: string[] = [...extraErrors];
  if (model.members.some(member => member.kind !== 'bar')) errors.push('Расчёт 2.5.3 поддерживает только осевые стержни; балочные элементы не рассчитываются.');
  if (assembly.members.length !== model.members.length || model.members.some(member => !assembly.members.some(item => item.memberId === member.id))) errors.push('Состав стержней не совпадает с ранее собранной матрицей жёсткости.');
  for (const item of weightedCases) {
    if (item.loadCase.projectId !== model.projectId) errors.push(`Загружение «${item.loadCase.name}» и расчётная схема должны относиться к одному проекту.`);
  }
  const factorByCaseId = new Map(weightedCases.map(item => [item.loadCase.id, item.factor]));
  const caseById = new Map(weightedCases.map(item => [item.loadCase.id, item.loadCase]));
  const actionById = new Map(actions.map(action => [action.id, action]));
  const nodeIndex = new Map(assembly.nodeIds.map((id, index) => [id, index]));
  const memberById = new Map(model.members.map(member => [member.id, member]));
  const geometryById = new Map(assembly.members.map(member => [member.memberId, member]));
  const dofPerNode = assembly.dofPerNode;
  const totalDofs = assembly.nodeIds.length * dofPerNode;
  const globalLoad = Array<number>(totalDofs).fill(0);
  const lineLoadByMember = new Map<string, number>();

  for (const assignment of assignments) {
    const loadCase = caseById.get(assignment.loadCaseId);
    const factor = factorByCaseId.get(assignment.loadCaseId);
    if (!loadCase || factor === undefined) continue;
    const action = actionById.get(assignment.loadActionId);
    if (!action) { errors.push(`Назначение «${assignment.id}»: исходное воздействие не найдено.`); continue; }
    const validation = validateStructuralLoadAssignment(assignment, model, loadCase, action, assignments);
    errors.push(...validation.errors.map(message => `Назначение «${assignment.id}»: ${message}`));
    warnings.push(...validation.warnings);
    if (assignment.projectId !== model.projectId || assignment.structuralModelId !== model.id) continue;
    const signedValue = assignment.value * assignment.sign * factor;

    if (assignment.targetKind === 'node') {
      const index = nodeIndex.get(assignment.targetId);
      if (index === undefined) { errors.push(`Назначение «${assignment.id}»: узел отсутствует в расчётной матрице.`); continue; }
      if (assignment.axis === 'z' && assembly.dimension === '2d') { errors.push(`Назначение «${assignment.id}»: нагрузка UZ не поддерживается моделью 2D.`); continue; }
      globalLoad[index * dofPerNode + AXIS_INDEX[assignment.axis]] += signedValue * 1000;
      continue;
    }

    const member = memberById.get(assignment.targetId);
    const geometry = geometryById.get(assignment.targetId);
    if (!member || !geometry) { errors.push(`Назначение «${assignment.id}»: стержень отсутствует в расчётной модели.`); continue; }
    if (assignment.axis === 'z' && assembly.dimension === '2d') { errors.push(`Назначение «${assignment.id}»: нагрузка UZ не поддерживается моделью 2D.`); continue; }
    const axis = assignment.axis === 'x' ? [1, 0, 0] : assignment.axis === 'y' ? [0, 1, 0] : [0, 0, 1];
    const projection = axis[0] * geometry.direction[0] + axis[1] * geometry.direction[1] + axis[2] * geometry.direction[2];
    const transverse = Math.sqrt(Math.max(0, 1 - projection * projection));
    if (transverse > AXIS_TOLERANCE) {
      errors.push(`Назначение «${assignment.id}»: поперечная линейная нагрузка на стержень «${member.name}» не поддерживается; требуется балочный элемент.`);
      continue;
    }
    const qLocalNPerMm = signedValue * projection;
    lineLoadByMember.set(member.id, (lineLoadByMember.get(member.id) ?? 0) + qLocalNPerMm);
    const totalN = qLocalNPerMm * geometry.lengthMm;
    const startIndex = nodeIndex.get(member.startNodeId);
    const endIndex = nodeIndex.get(member.endNodeId);
    if (startIndex === undefined || endIndex === undefined) { errors.push(`Стержень «${member.name}»: узлы отсутствуют в расчётной матрице.`); continue; }
    for (let axisIndex = 0; axisIndex < dofPerNode; axisIndex += 1) {
      const component = geometry.direction[axisIndex] * totalN / 2;
      globalLoad[startIndex * dofPerNode + axisIndex] += component;
      globalLoad[endIndex * dofPerNode + axisIndex] += component;
    }
  }
  if (errors.length) return { ok: false, errors, warnings };

  const reduction = reduceAxialSystemBySupports(assembly, model);
  if (!reduction.ok) return { ok: false, errors: reduction.errors, warnings: [...warnings, ...reduction.warnings] };
  warnings.push(...reduction.system.warnings);
  const reducedRhs = reduction.system.freeDofIndices.map(index => globalLoad[index]);
  const solved = solveLinearSystem(reduction.system.stiffnessMatrixNPerMm, reducedRhs);
  if (!solved.ok) return { ok: false, errors: solved.errors, warnings };

  const displacement = Array<number>(totalDofs).fill(0);
  reduction.system.freeDofIndices.forEach((globalIndex, reducedIndex) => { displacement[globalIndex] = solved.result.solution[reducedIndex]; });
  const residual = Array<number>(totalDofs).fill(0);
  for (let i = 0; i < totalDofs; i += 1) {
    let internal = 0;
    for (let j = 0; j < totalDofs; j += 1) internal += assembly.stiffnessMatrixNPerMm[i][j] * displacement[j];
    residual[i] = internal - globalLoad[i];
  }

  const displacements = model.nodes.map((node, index): AxialNodalResult => ({
    nodeId: node.id, uxMm: displacement[index * dofPerNode], uyMm: displacement[index * dofPerNode + 1],
    uzMm: assembly.dimension === '3d' ? displacement[index * dofPerNode + 2] : null,
  }));
  const reactions = model.supports.map((support): AxialSupportReaction => {
    const index = nodeIndex.get(support.nodeId)!;
    const rxN = support.ux ? residual[index * dofPerNode] : 0;
    const ryN = support.uy ? residual[index * dofPerNode + 1] : 0;
    const rzN = assembly.dimension === '3d' ? (support.uz ? residual[index * dofPerNode + 2] : 0) : null;
    return { nodeId: support.nodeId, rxN, ryN, rzN, resultantN: norm([rxN, ryN, rzN ?? 0]) };
  });

  const memberForces = model.members.filter(member => member.kind === 'bar').map((member): AxialMemberForceResult => {
    const geometry = geometryById.get(member.id)!;
    const start = nodeIndex.get(member.startNodeId)!;
    const end = nodeIndex.get(member.endNodeId)!;
    let axialExtensionMm = 0;
    for (let axis = 0; axis < dofPerNode; axis += 1) axialExtensionMm += (displacement[end * dofPerNode + axis] - displacement[start * dofPerNode + axis]) * geometry.direction[axis];
    const elasticForceN = geometry.axialStiffnessNPerMm * axialExtensionMm;
    const halfDistributedLoadN = (lineLoadByMember.get(member.id) ?? 0) * geometry.lengthMm / 2;
    const axialForceStartN = elasticForceN + halfDistributedLoadN;
    const axialForceEndN = elasticForceN - halfDistributedLoadN;
    return { memberId: member.id, lengthMm: geometry.lengthMm, axialForceStartN, axialForceEndN,
      stressStartMPa: axialForceStartN / member.areaMm2, stressEndMPa: axialForceEndN / member.areaMm2 };
  });

  const appliedForceN: [number, number, number] = [0, 0, 0];
  const supportReactionN: [number, number, number] = [0, 0, 0];
  for (let node = 0; node < assembly.nodeIds.length; node += 1) for (let axis = 0; axis < dofPerNode; axis += 1) appliedForceN[axis] += globalLoad[node * dofPerNode + axis];
  for (const reaction of reactions) { supportReactionN[0] += reaction.rxN; supportReactionN[1] += reaction.ryN; supportReactionN[2] += reaction.rzN ?? 0; }
  const imbalanceN: [number, number, number] = [appliedForceN[0] + supportReactionN[0], appliedForceN[1] + supportReactionN[1], appliedForceN[2] + supportReactionN[2]];

  return { ok: true, result: {
    engineVersion: `${assembly.engineVersion}+analysis-0.1.0`, loadCaseId: primaryLoadCaseId, dimension: assembly.dimension,
    displacements, reactions, memberForces, globalLoadVectorN: globalLoad,
    residualInfinityNormN: solved.result.residualInfinityNorm, relativeResidual: solved.result.relativeResidual,
    equilibrium: { appliedForceN, supportReactionN, imbalanceN, imbalanceNormN: norm(imbalanceN) },
    warnings: [...warnings,
      'Расчёт линейный, при малых перемещениях; геометрическая и физическая нелинейность не учитываются.',
      'Напряжения N/A являются средними осевыми; местные эффекты, прочность, устойчивость и нормативные проверки не выполняются.',
      'Линейная нагрузка допускается только вдоль оси стержня; поперечные нагрузки требуют балочной модели.'],
  } };
}

/**
 * Линейный расчёт осевой стержневой модели по одному загружению.
 * Силы/реакции — Н, перемещения — мм, напряжения — МПа (= Н/мм²).
 * Линейная нагрузка на стержень допускается только вдоль его оси.
 */
export function analyzeAxialModel(
  assembly: AxialStiffnessAssembly,
  model: StructuralModel,
  loadCase: LoadCase,
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
): AxialAnalysisOutcome {
  return analyzeAxialWeightedCases(assembly, model, [{ loadCase, factor: 1 }], actions, assignments, loadCase.id);
}

/**
 * Линейный расчёт осевой стержневой модели по сочетанию нагрузок методом суперпозиции (γf × ψ).
 */
export function analyzeAxialCombination(
  assembly: AxialStiffnessAssembly,
  model: StructuralModel,
  combination: LoadCombination,
  loadCases: LoadCase[],
  actions: LoadAction[],
  assignments: StructuralLoadAssignment[],
): AxialAnalysisOutcome {
  const validation = validateLoadCombination(combination, loadCases);
  const errors = [...validation.errors];
  if (combination.projectId !== model.projectId) {
    errors.push('Сочетание нагрузок и расчётная схема должны относиться к одному проекту.');
  }
  const caseById = new Map(loadCases.map(item => [item.id, item]));
  const weightedCases: WeightedLoadCase[] = [];
  for (const line of combination.items) {
    const loadCase = caseById.get(line.loadCaseId);
    if (loadCase) weightedCases.push({ loadCase, factor: getCombinationFactor(line) });
  }
  const warnings = [
    ...validation.warnings,
    `Сочетание «${combination.name}» рассчитано методом линейной суперпозиции с множителями γf × ψ.`,
  ];
  const modelAssignments = assignments.filter(item => item.structuralModelId === model.id);
  return analyzeAxialWeightedCases(
    assembly,
    model,
    weightedCases,
    actions,
    modelAssignments,
    combination.id,
    warnings,
    errors,
  );
}
