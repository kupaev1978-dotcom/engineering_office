import type { CalculationMessage, CalculationResult, CalculationRevision, CalculationStep, CalculationTask, CalculationValue } from '../calculations/model';
import { applyCalculationSnapshot, captureCalculationSnapshot, createCalculationTask } from '../calculations/operations';
import type { AxialAnalysisResult } from './axialAnalysis';
import type { FrameAnalysis2DResult } from './frameSolver2d';
import type { StructuralModel } from './model';

const stepNum = (value: number, digits = 2) => {
  if (!Number.isFinite(value)) return '—';
  const safe = Math.abs(value) < 1e-9 ? 0 : value;
  return safe.toLocaleString('ru-RU', { maximumFractionDigits: digits });
};

/** Шаги осевого МКЭ-расчёта для отчётной записки: перемещения, N, σ = N/A, реакции и невязка. */
export function buildAxialSteps(args: {
  model: StructuralModel;
  result: AxialAnalysisResult;
  dimension: '2d' | '3d';
}): CalculationStep[] {
  const { model, result, dimension } = args;
  const steps: CalculationStep[] = [];

  let maxDispMm = 0;
  let maxDispNodeId = '';
  for (const d of result.displacements) {
    const magnitude = Math.hypot(d.uxMm, d.uyMm, d.uzMm ?? 0);
    if (magnitude > maxDispMm) {
      maxDispMm = magnitude;
      maxDispNodeId = d.nodeId;
    }
  }
  const dispNodeName = model.nodes.find(n => n.id === maxDispNodeId)?.name ?? maxDispNodeId;
  steps.push({
    stepTitle: 'Перемещения узлов (МКЭ)',
    formula: 'K·U = F;  U = K⁻¹·F',
    substitution: `max полное перемещение по ${result.displacements.length} узлам: узел ${dispNodeName} — ${stepNum(maxDispMm, 4)} мм`,
    result: `${stepNum(maxDispMm, 4)} мм`,
  });

  let maxTensionN = 0;
  let maxCompressionN = 0;
  let maxAbsStressMPa = 0;
  for (const m of result.memberForces) {
    maxTensionN = Math.max(maxTensionN, m.axialForceStartN, m.axialForceEndN);
    maxCompressionN = Math.min(maxCompressionN, m.axialForceStartN, m.axialForceEndN);
    maxAbsStressMPa = Math.max(maxAbsStressMPa, Math.abs(m.stressStartMPa), Math.abs(m.stressEndMPa));
  }
  steps.push({
    stepTitle: 'Продольные усилия в стержнях',
    formula: 'N = E·A·Δl/l ± q·l/2',
    substitution: `max N+ = ${stepNum(maxTensionN / 1000, 3)} кН; max N− = ${stepNum(maxCompressionN / 1000, 3)} кН по ${result.memberForces.length} стержням`,
    result: `N+ = ${stepNum(maxTensionN / 1000, 3)} кН; N− = ${stepNum(maxCompressionN / 1000, 3)} кН`,
  });

  steps.push({
    stepTitle: 'Осевые напряжения в стержнях',
    formula: 'σ = N / A',
    substitution: `max|σ| = ${stepNum(maxAbsStressMPa, 3)} МПа по ${result.memberForces.length} стержням`,
    result: `${stepNum(maxAbsStressMPa, 3)} МПа`,
  });

  const maxReactionN = result.reactions.reduce((max, r) => Math.max(max, r.resultantN), 0);
  steps.push({
    stepTitle: 'Реакции опор',
    formula: 'R = K·u − F (по направлению связи)',
    substitution: `${result.reactions.length} опор(ы) в схеме; max|R| = ${stepNum(maxReactionN / 1000, 3)} кН`,
    result: `${stepNum(maxReactionN / 1000, 3)} кН`,
  });

  const axes = dimension === '3d' ? 'x; y; z' : 'x; y';
  steps.push({
    stepTitle: 'Невязка равновесия системы',
    formula: 'ΣF = F_прилож + R_опор → 0',
    substitution: `F = [${result.equilibrium.appliedForceN.map(v => stepNum(v, 1)).join('; ')}] Н; `
      + `R = [${result.equilibrium.supportReactionN.map(v => stepNum(v, 1)).join('; ')}] Н (${axes})`,
    result: `${stepNum(result.equilibrium.imbalanceNormN, 6)} Н`,
  });

  return steps;
}

/** Шаги МКЭ-расчёта 2D рамы для отчётной записки: перемещения, эпюры M/Q/N, σ = N/A, невязка. */
export function buildFrame2DSteps(args: {
  model: StructuralModel;
  result: FrameAnalysis2DResult;
}): CalculationStep[] {
  const { model, result } = args;
  const steps: CalculationStep[] = [];
  const memberName = (id: string) => model.members.find(m => m.id === id)?.name ?? id;

  let maxDispMm = 0;
  let maxDispNodeId = '';
  for (const d of result.displacements) {
    const magnitude = Math.hypot(d.uxMm, d.uyMm);
    if (magnitude > maxDispMm) {
      maxDispMm = magnitude;
      maxDispNodeId = d.nodeId;
    }
  }
  const dispNodeName = model.nodes.find(n => n.id === maxDispNodeId)?.name ?? maxDispNodeId;
  steps.push({
    stepTitle: 'Перемещения узлов (МКЭ)',
    formula: 'K·U = F;  U = K⁻¹·F',
    substitution: `max √(u_x² + u_y²) по ${result.displacements.length} узлам: узел ${dispNodeName} — ${stepNum(maxDispMm, 3)} мм`,
    result: `${stepNum(maxDispMm, 3)} мм`,
  });

  let maxMomentDiag = result.memberDiagrams[0] ?? null;
  let maxShearDiag = result.memberDiagrams[0] ?? null;
  let maxAxialDiag = result.memberDiagrams[0] ?? null;
  let maxStressDiag = result.memberDiagrams[0] ?? null;
  for (const diag of result.memberDiagrams) {
    if (maxMomentDiag === null || diag.maxAbsMomentKNM > maxMomentDiag.maxAbsMomentKNM) maxMomentDiag = diag;
    if (maxShearDiag === null || diag.maxAbsShearKN > maxShearDiag.maxAbsShearKN) maxShearDiag = diag;
    if (maxAxialDiag === null || diag.maxAbsAxialKN > maxAxialDiag.maxAbsAxialKN) maxAxialDiag = diag;
    if (maxStressDiag === null || diag.maxStressMPa > maxStressDiag.maxStressMPa) maxStressDiag = diag;
  }

  if (maxMomentDiag) {
    steps.push({
      stepTitle: 'Изгибающий момент в стержнях',
      formula: 'M(x) = −M₁ + Q₁·x + q_y·x²/2 + Σ P_y·(x − a)',
      substitution: `max|M| по ${result.memberDiagrams.length} стержням: «${memberName(maxMomentDiag.memberId)}» — ${stepNum(maxMomentDiag.maxAbsMomentKNM, 3)} кН·м`,
      result: `${stepNum(maxMomentDiag.maxAbsMomentKNM, 3)} кН·м`,
    });
  }
  if (maxShearDiag) {
    steps.push({
      stepTitle: 'Поперечная сила в стержнях',
      formula: 'Q(x) = Q₁ + q_y·x + Σ P_y (при x > a)',
      substitution: `max|Q| по ${result.memberDiagrams.length} стержням: «${memberName(maxShearDiag.memberId)}» — ${stepNum(maxShearDiag.maxAbsShearKN, 3)} кН`,
      result: `${stepNum(maxShearDiag.maxAbsShearKN, 3)} кН`,
    });
  }
  if (maxAxialDiag) {
    steps.push({
      stepTitle: 'Продольная сила в стержнях',
      formula: 'N(x) = −N₁ − q_x·x − Σ P_x (при x > a)',
      substitution: `max|N| по ${result.memberDiagrams.length} стержням: «${memberName(maxAxialDiag.memberId)}» — ${stepNum(maxAxialDiag.maxAbsAxialKN, 3)} кН`,
      result: `${stepNum(maxAxialDiag.maxAbsAxialKN, 3)} кН`,
    });
  }
  if (maxStressDiag) {
    const stressMember = model.members.find(m => m.id === maxStressDiag.memberId);
    steps.push({
      stepTitle: 'Нормальное напряжение от продольной силы',
      formula: 'σ = |N| / A',
      substitution: `«${memberName(maxStressDiag.memberId)}»: σ = ${stepNum(maxStressDiag.maxAbsAxialKN * 1000, 0)} Н / ${stepNum(stressMember?.areaMm2 ?? 0, 0)} мм² = ${stepNum(maxStressDiag.maxStressMPa, 3)} МПа`,
      result: `${stepNum(maxStressDiag.maxStressMPa, 3)} МПа`,
    });
  }

  steps.push({
    stepTitle: 'Невязка равновесия системы',
    formula: '‖ΣF‖ = √(ΣF_x² + ΣF_y² + ΣM_z²) → 0',
    substitution: `ΣF_x = ${stepNum(result.equilibrium.sumFxKN, 5)} кН; ΣF_y = ${stepNum(result.equilibrium.sumFyKN, 5)} кН; `
      + `ΣM_z = ${stepNum(result.equilibrium.sumMzKNM, 5)} кН·м`,
    result: `${stepNum(result.equilibrium.imbalanceNorm, 6)}`,
  });

  return steps;
}

export async function createAxialCalculationRecord(args: {
  model: StructuralModel;
  dimension: '2d' | '3d';
  sourceKind: 'load-case' | 'load-combination';
  sourceName: string;
  sourceRevision: number;
  result: AxialAnalysisResult;
}): Promise<{ task: CalculationTask; revision: CalculationRevision }> {
  const { model, dimension, sourceKind, sourceName, sourceRevision, result } = args;
  const maxDispMm = result.displacements.reduce(
    (max, d) => Math.max(max, Math.hypot(d.uxMm, d.uyMm, d.uzMm ?? 0)),
    0,
  );
  let maxTensionN = 0;
  let maxCompressionN = 0;
  let maxAbsStressMPa = 0;
  for (const m of result.memberForces) {
    maxTensionN = Math.max(maxTensionN, m.axialForceStartN, m.axialForceEndN);
    maxCompressionN = Math.min(maxCompressionN, m.axialForceStartN, m.axialForceEndN);
    maxAbsStressMPa = Math.max(maxAbsStressMPa, Math.abs(m.stressStartMPa), Math.abs(m.stressEndMPa));
  }
  const maxReactionN = result.reactions.reduce((max, r) => Math.max(max, r.resultantN), 0);

  const inputs: CalculationValue[] = [
    { key: 'structuralModel.name', label: 'Расчётная схема', value: model.name },
    { key: 'structuralModel.revision', label: 'Ревизия схемы', value: model.revision },
    { key: 'structuralModel.dimension', label: 'Размерность', value: dimension.toUpperCase() },
    { key: 'structuralModel.nodes', label: 'Количество узлов', value: model.nodes.length },
    { key: 'structuralModel.members', label: 'Количество стержней', value: model.members.length },
    { key: 'structuralModel.supports', label: 'Количество опор', value: model.supports.length },
    {
      key: 'loadSource.kind',
      label: 'Источник нагрузки',
      value: sourceKind === 'load-combination' ? 'Сочетание нагрузок' : 'Загружение',
    },
    { key: 'loadSource.name', label: 'Название загружения / сочетания', value: sourceName },
    { key: 'loadSource.revision', label: 'Ревизия источника нагрузки', value: sourceRevision },
  ];

  const results: CalculationResult[] = [
    { key: 'displacement.maxMm', label: 'Макс. полное перемещение узла', value: maxDispMm, unitId: 'mm', precision: 4 },
    { key: 'member.maxTensionKN', label: 'Макс. растягивающее усилие N+', value: maxTensionN / 1000, unitId: 'kN', precision: 3 },
    { key: 'member.maxCompressionKN', label: 'Макс. сжимающее усилие N−', value: maxCompressionN / 1000, unitId: 'kN', precision: 3 },
    { key: 'member.maxStressMPa', label: 'Макс. осевое напряжение |σ|', value: maxAbsStressMPa, unitId: 'MPa', precision: 3 },
    { key: 'support.maxReactionKN', label: 'Макс. реакция опоры', value: maxReactionN / 1000, unitId: 'kN', precision: 3 },
    { key: 'equilibrium.imbalanceN', label: 'Невязка равновесия сил', value: result.equilibrium.imbalanceNormN, unitId: 'N', precision: 6 },
    { key: 'solver.relativeResidual', label: 'Относительная невязка решателя', value: result.relativeResidual, precision: 9 },
  ];

  for (const node of model.nodes) {
    const d = result.displacements.find(item => item.nodeId === node.id);
    if (d) {
      results.push({
        key: `node.${node.id}.dispMm`,
        label: `Перемещение узла ${node.name} (ux; uy${dimension === '3d' ? '; uz' : ''})`,
        value: dimension === '3d'
          ? `${d.uxMm.toFixed(3)}; ${d.uyMm.toFixed(3)}; ${(d.uzMm ?? 0).toFixed(3)}`
          : `${d.uxMm.toFixed(3)}; ${d.uyMm.toFixed(3)}`,
        unitId: 'mm',
      });
    }
  }

  for (const member of model.members) {
    const f = result.memberForces.find(item => item.memberId === member.id);
    if (f) {
      results.push({
        key: `member.${member.id}.forceKN`,
        label: `Усилие в стержне ${member.name} (N нач / N кон)`,
        value: `${(f.axialForceStartN / 1000).toFixed(2)} / ${(f.axialForceEndN / 1000).toFixed(2)}`,
        unitId: 'kN',
      });
    }
  }

  const messages: CalculationMessage[] = result.warnings.map((message, index) => ({
    code: `AXIAL-W${index + 1}`,
    severity: 'warning',
    message,
  }));

  const task = createCalculationTask({
    projectId: model.projectId,
    workspace: 'constructor',
    moduleId: 'axial-solver',
    title: `Осевой расчёт · ${model.name} · ${sourceName}`,
    engineId: 'engineering-office.axial-solver',
    engineVersion: result.engineVersion,
    inputs,
  });

  const snapshot = await captureCalculationSnapshot({
    task,
    inputs,
    results,
    steps: buildAxialSteps({ model, result, dimension }),
    messages,
  });

  return applyCalculationSnapshot(task, snapshot);
}

export async function createFrame2DCalculationRecord(args: {
  model: StructuralModel;
  sourceKind: 'load-case' | 'load-combination';
  sourceName: string;
  sourceRevision: number;
  result: FrameAnalysis2DResult;
}): Promise<{ task: CalculationTask; revision: CalculationRevision }> {
  const { model, sourceKind, sourceName, sourceRevision, result } = args;
  const maxDispMm = result.displacements.reduce((m, d) => Math.max(m, Math.hypot(d.uxMm, d.uyMm)), 0);
  const maxMoment = result.memberDiagrams.reduce((m, d) => Math.max(m, d.maxAbsMomentKNM), 0);
  const maxShear = result.memberDiagrams.reduce((m, d) => Math.max(m, d.maxAbsShearKN), 0);
  const maxAxial = result.memberDiagrams.reduce((m, d) => Math.max(m, d.maxAbsAxialKN), 0);
  const maxStress = result.memberDiagrams.reduce((m, d) => Math.max(m, d.maxStressMPa), 0);

  const inputs: CalculationValue[] = [
    { key: 'structuralModel.name', label: 'Расчётная схема', value: model.name },
    { key: 'structuralModel.revision', label: 'Ревизия схемы', value: model.revision },
    { key: 'structuralModel.dimension', label: 'Режим решателя', value: '2D Рама (N, Q, M)' },
    { key: 'loadSource.kind', label: 'Источник нагрузки', value: sourceKind === 'load-combination' ? 'Сочетание нагрузок' : 'Загружение' },
    { key: 'loadSource.name', label: 'Название загружения / сочетания', value: sourceName },
    { key: 'loadSource.revision', label: 'Ревизия источника нагрузки', value: sourceRevision },
  ];

  const results: CalculationResult[] = [
    { key: 'frame.maxDispMm', label: 'Макс. перемещение узла', value: maxDispMm, unitId: 'mm', precision: 3 },
    { key: 'frame.maxMomentKNM', label: 'Макс. изгибающий момент |M|max', value: maxMoment, unitId: 'kN_m', precision: 3 },
    { key: 'frame.maxShearKN', label: 'Макс. поперечная сила |Q|max', value: maxShear, unitId: 'kN', precision: 3 },
    { key: 'frame.maxAxialKN', label: 'Макс. продольная сила |N|max', value: maxAxial, unitId: 'kN', precision: 3 },
    { key: 'frame.maxStressMPa', label: 'Макс. осевое напряжение |σ|', value: maxStress, unitId: 'MPa', precision: 2 },
    { key: 'frame.equilibriumImbalance', label: 'Невязка равновесия', value: result.equilibrium.imbalanceNorm, precision: 6 },
  ];

  for (const member of model.members) {
    const diag = result.memberDiagrams.find(d => d.memberId === member.id);
    if (diag) {
      results.push({
        key: `member.${member.id}.summary`,
        label: `${member.name}: |N| / |Q| / |M|`,
        value: `${diag.maxAbsAxialKN.toFixed(2)} кН / ${diag.maxAbsShearKN.toFixed(2)} кН / ${diag.maxAbsMomentKNM.toFixed(2)} кН·м`,
      });
    }
  }

  const messages: CalculationMessage[] = result.warnings.map((message, index) => ({
    code: `FRAME2D-W${index + 1}`,
    severity: 'warning',
    message,
  }));

  const task = createCalculationTask({
    projectId: model.projectId,
    workspace: 'constructor',
    moduleId: 'frame-2d',
    title: `2D рама · ${model.name} · ${sourceName}`,
    engineId: 'engineering-office.frame2d',
    engineVersion: result.engineVersion,
    inputs,
  });

  const snapshot = await captureCalculationSnapshot({
    task,
    inputs,
    results,
    steps: buildFrame2DSteps({ model, result }),
    messages,
  });
  return applyCalculationSnapshot(task, snapshot);
}
