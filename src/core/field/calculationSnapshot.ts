import type { CalculationMessage, CalculationResult, CalculationRevision, CalculationStep, CalculationTask, CalculationValue } from '../calculations/model';
import { applyCalculationSnapshot, captureCalculationSnapshot, createCalculationTask } from '../calculations/operations';

export async function createFieldCalculationRecord(args: {
  projectId: string;
  elementId?: string | null;
  moduleId: string;
  title: string;
  inputs: CalculationValue[];
  results: CalculationResult[];
  steps?: CalculationStep[];
  warnings?: string[];
  workspace?: 'constructor' | 'pto';
}): Promise<{ task: CalculationTask; revision: CalculationRevision }> {
  const messages: CalculationMessage[] = (args.warnings ?? []).map((message, index) => ({
    code: `FIELD-W${index + 1}`,
    severity: 'warning',
    message,
  }));
  const task = createCalculationTask({
    projectId: args.projectId,
    elementId: args.elementId ?? null,
    workspace: args.workspace ?? 'pto',
    moduleId: args.moduleId,
    title: args.title,
    engineId: 'engineering-office.field-calculators',
    engineVersion: '1.1.0',
    inputs: args.inputs,
  });
  const snapshot = await captureCalculationSnapshot({
    task,
    inputs: args.inputs,
    results: args.results,
    steps: args.steps,
    messages,
  });
  return applyCalculationSnapshot(task, snapshot);
}
