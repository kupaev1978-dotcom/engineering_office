import type { CalculationDraft, CalculationMessage, CalculationRevision, CalculationSnapshot, CalculationStep, CalculationTask, CalculationValue, CalculationResult } from './model';
import type { NormDocument, NormativeProfile } from '../norms/model';
import { deriveNormDocumentsFromSteps } from './normEditions';

const now = () => new Date().toISOString();
const uuid = () => globalThis.crypto.randomUUID();
export function validateCalculationDraft(draft: CalculationDraft): string[] {
  const errors: string[] = [];
  if (!draft.projectId.trim()) errors.push('Не выбран проект.');
  if (!draft.moduleId.trim()) errors.push('Не указан идентификатор расчётного модуля.');
  if (!draft.title.trim()) errors.push('Название расчёта обязательно.');
  if (!draft.engineId.trim() || !draft.engineVersion.trim()) errors.push('Не указаны идентификатор и версия расчётного ядра.');
  for (const reference of draft.geometryReferences ?? []) {
    if (!reference.sourceId.trim() || !reference.projectId.trim() || !reference.elementId.trim() || !Number.isInteger(reference.revision) || reference.revision < 1 || Object.values(reference.metrics).some(value => !Number.isFinite(value))) errors.push('Некорректная ссылка на геометрическую модель.');
  }
  for (const input of draft.inputs ?? []) {
    if (!input.key.trim()) errors.push('У каждого исходного параметра должен быть ключ.');
    if (typeof input.value === 'number' && !Number.isFinite(input.value)) errors.push(`Параметр «${input.label}» содержит неконечное число.`);
  }
  return errors;
}
export function createCalculationTask(draft: CalculationDraft): CalculationTask {
  const errors = validateCalculationDraft(draft);
  if (errors.length) throw new TypeError(errors.join(' '));
  const timestamp = now();
  return { id: uuid(), projectId: draft.projectId, objectId: draft.objectId ?? null, buildingId: draft.buildingId ?? null,
    elementId: draft.elementId ?? null, workspace: draft.workspace, moduleId: draft.moduleId, title: draft.title.trim(),
    status: 'draft', engineId: draft.engineId, engineVersion: draft.engineVersion, inputs: structuredClone(draft.inputs ?? []), geometryReferences: structuredClone(draft.geometryReferences ?? []),
    currentSnapshot: null, verificationMeta: null, createdAt: timestamp, updatedAt: timestamp, revision: 0 };
}
export async function hashCalculationPayload(payload: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stableStringify(payload));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export async function captureCalculationSnapshot(args: {
  task: CalculationTask; inputs: CalculationValue[]; results: CalculationResult[]; steps?: CalculationStep[]; messages?: CalculationMessage[];
  profile?: NormativeProfile | null; documents?: NormDocument[]; geometryReferences?: CalculationTask['geometryReferences'];
}): Promise<CalculationSnapshot> {
  const geometryReferences = structuredClone(args.geometryReferences ?? args.task.geometryReferences ?? []);
  const inputHash = await hashCalculationPayload({ inputs: args.inputs, geometryReferences });
  const normativeDocuments = args.documents
    ? args.documents.map(doc => ({ id: doc.id, designation: doc.designation, edition: doc.edition, verification: doc.verification }))
    : deriveNormDocumentsFromSteps(args.steps ?? []);
  return { schemaVersion: 1, capturedAt: now(), engineId: args.task.engineId, engineVersion: args.task.engineVersion,
    inputHash, inputs: structuredClone(args.inputs), results: structuredClone(args.results),
    steps: args.steps ? structuredClone(args.steps) : undefined,
    messages: structuredClone(args.messages ?? []),
    normativeProfile: args.profile ? structuredClone(args.profile) : null,
    normativeDocuments, geometryReferences };
}
export function applyCalculationSnapshot(task: CalculationTask, snapshot: CalculationSnapshot): { task: CalculationTask; revision: CalculationRevision } {
  if (snapshot.engineId !== task.engineId || snapshot.engineVersion !== task.engineVersion) throw new TypeError('Версия расчётного ядра снимка не совпадает с задачей.');
  const snapshotErrors = validateSnapshot(snapshot);
  if (snapshotErrors.length) throw new TypeError(snapshotErrors.join(' '));
  const revision = task.revision + 1;
  const updated: CalculationTask = { ...task, inputs: structuredClone(snapshot.inputs), geometryReferences: structuredClone(snapshot.geometryReferences ?? task.geometryReferences ?? []), currentSnapshot: structuredClone(snapshot), status: 'calculated', verificationMeta: null, revision, updatedAt: now() };
  return { task: updated, revision: { id: uuid(), taskId: task.id, revision, snapshot: structuredClone(snapshot), createdAt: now() } };
}

export function getCalculationVerificationSummary(task: Pick<CalculationTask, 'status' | 'currentSnapshot' | 'verificationMeta'>): {
  state: 'draft' | 'preliminary' | 'verified-rd';
  label: string;
  badgeClass: 'verified' | 'warning';
  detail: string;
} {
  if (!task.currentSnapshot || task.status === 'draft') {
    return {
      state: 'draft',
      label: 'Черновик (не рассчитано)',
      badgeClass: 'warning',
      detail: 'Расчётный снимок отсутствует; для выпуска РД не применяется.',
    };
  }
  if (task.status === 'approved' || task.verificationMeta?.state === 'verified-rd') {
    const rd = task.verificationMeta?.rdCode?.trim();
    const who = task.verificationMeta?.verifiedBy?.trim();
    const when = task.verificationMeta?.verifiedAt ? new Date(task.verificationMeta.verifiedAt).toLocaleDateString('ru-RU') : '';
    return {
      state: 'verified-rd',
      label: 'Сверен с РД',
      badgeClass: 'verified',
      detail: [rd ? `Шифр: ${rd}` : null, who || null, when || null].filter(Boolean).join(' · ') || 'Подтверждён инженером',
    };
  }
  return {
    state: 'preliminary',
    label: 'Предварительный расчёт',
    badgeClass: 'warning',
    detail: 'Для предварительной оценки; до сверки с РД не применять для выпуска рабочей документации.',
  };
}

export function markCalculationVerification(
  task: CalculationTask,
  args: { state: 'preliminary' | 'verified-rd'; rdCode?: string; verifiedBy?: string; note?: string },
): CalculationTask {
  if (!task.currentSnapshot || task.status === 'draft') {
    throw new Error('Невозможно присвоить статус сверки черновику без зафиксированного расчётного снимка.');
  }
  const ts = now();
  if (args.state === 'verified-rd') {
    const rdCode = (args.rdCode ?? '').trim();
    const verifiedBy = (args.verifiedBy ?? '').trim();
    if (!rdCode) throw new Error('Укажите шифр или номер листа рабочей документации (РД).');
    if (!verifiedBy) throw new Error('Укажите ФИО / должность инженера, выполнившего сверку.');
    return {
      ...task,
      status: 'approved',
      verificationMeta: {
        state: 'verified-rd',
        rdCode,
        verifiedBy,
        verifiedAt: ts,
        note: (args.note ?? '').trim(),
      },
      updatedAt: ts,
    };
  }
  return {
    ...task,
    status: 'calculated',
    verificationMeta: {
      state: 'preliminary',
      rdCode: (args.rdCode ?? '').trim(),
      verifiedBy: (args.verifiedBy ?? '').trim(),
      verifiedAt: ts,
      note: (args.note ?? '').trim(),
    },
    updatedAt: ts,
  };
}
export function validateSnapshot(snapshot: CalculationSnapshot): string[] {
  const errors: string[] = [];
  if (snapshot.schemaVersion !== 1) errors.push('Неподдерживаемая версия структуры снимка.');
  if (!snapshot.engineId || !snapshot.engineVersion) errors.push('В снимке отсутствует версия расчётного ядра.');
  if (!/^[a-f0-9]{64}$/.test(snapshot.inputHash)) errors.push('Некорректная контрольная сумма исходных данных.');
  if (snapshot.messages.some(message => message.severity === 'error')) errors.push('Снимок содержит ошибки расчёта.');
  if (snapshot.inputs.some(item => typeof item.value === 'number' && !Number.isFinite(item.value)) || snapshot.results.some(item => typeof item.value === 'number' && !Number.isFinite(item.value))) errors.push('Снимок содержит неконечные числовые значения.');
  if (snapshot.geometryReferences?.some(ref => !ref.sourceId || !ref.elementId || !ref.projectId || !Number.isInteger(ref.revision) || ref.revision < 1 || Object.values(ref.metrics).some(value => !Number.isFinite(value)))) errors.push('Снимок содержит некорректную ссылку на геометрическую модель.');
  return errors;
}

export interface RevisionValueDiff {
  key: string;
  label: string;
  before: string;
  after: string;
  deltaNumeric: number | null;
  changed: boolean;
}

export function compareCalculationRevisions(left: CalculationRevision, right: CalculationRevision): {
  inputHashChanged: boolean;
  inputDiffs: RevisionValueDiff[];
  resultDiffs: RevisionValueDiff[];
} {
  const diffEntries = (
    aList: Array<{ key: string; label: string; value: number | string | boolean | null }>,
    bList: Array<{ key: string; label: string; value: number | string | boolean | null }>,
  ): RevisionValueDiff[] => {
    const aMap = new Map(aList.map(i => [i.key, i]));
    const bMap = new Map(bList.map(i => [i.key, i]));
    const keys = [...new Set([...aMap.keys(), ...bMap.keys()])];
    return keys.map(key => {
      const a = aMap.get(key);
      const b = bMap.get(key);
      const va = a?.value ?? null;
      const vb = b?.value ?? null;
      const deltaNumeric = typeof va === 'number' && typeof vb === 'number' ? vb - va : null;
      return {
        key,
        label: b?.label ?? a?.label ?? key,
        before: va === null ? '—' : String(va),
        after: vb === null ? '—' : String(vb),
        deltaNumeric,
        changed: va !== vb,
      };
    });
  };
  return {
    inputHashChanged: left.snapshot.inputHash !== right.snapshot.inputHash,
    inputDiffs: diffEntries(left.snapshot.inputs, right.snapshot.inputs),
    resultDiffs: diffEntries(left.snapshot.results, right.snapshot.results),
  };
}
