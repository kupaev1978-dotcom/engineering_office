import type { CalculationMessage, CalculationResult, CalculationRevision, CalculationTask, CalculationValue } from '../calculations/model';
import { applyCalculationSnapshot, captureCalculationSnapshot, createCalculationTask } from '../calculations/operations';
import type { AxialAnalysisResult } from './axialAnalysis';
import type { FrameAnalysis2DResult } from './frameSolver2d';
import type { StructuralModel } from './model';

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

  const snapshot = await captureCalculationSnapshot({ task, inputs, results, messages });
  return applyCalculationSnapshot(task, snapshot);
}
