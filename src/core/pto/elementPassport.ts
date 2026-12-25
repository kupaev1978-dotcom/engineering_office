import type { CalculationResult, CalculationTask } from '../calculations/model';
import { getCalculationVerificationSummary } from '../calculations/operations';
import { collectNormEditions, type NormEditionUse } from '../calculations/normEditions';
import { assessScopeWarnings, findVerificationBenchmarks } from '../calculations/reportScope';
import type { ConstructionElement, ElementType } from '../projects/model';
import type { ExecutiveActRecord } from './acts';
import {
  INSPECTION_STATUS_LABELS,
  type FieldInspectionRecord,
  type WorkUnitLabel,
  type WorkVolumeItem,
} from './model';
import { summarizeWorkSchedule } from './operations';
import type { KokkInspectionRecord } from './ttkKokk';
import { buildWarehouseM29Balance } from './warehouseM29';
import { BATCH_STATUS_LABELS, type MaterialBatchRecord, type WorkAcceptanceEntry } from './workLogs';

/** Вид проверки в паспорте конструктивного элемента. */
export type PassportCheckCategory =
  | 'strength'
  | 'stability'
  | 'fire'
  | 'anchors'
  | 'corbel'
  | 'masonry'
  | 'foundation'
  | 'seismic'
  | 'other';

export const PASSPORT_CHECK_CATEGORY_LABELS: Record<PassportCheckCategory, string> = {
  strength: 'Прочность',
  stability: 'Устойчивость',
  fire: 'Огнестойкость',
  anchors: 'Анкеры и узлы',
  corbel: 'Консоль',
  masonry: 'Кладка',
  foundation: 'Основание и фундамент',
  seismic: 'Сейсмика',
  other: 'Прочие расчёты',
};

const PASSPORT_CATEGORY_ORDER: readonly PassportCheckCategory[] = [
  'strength', 'stability', 'fire', 'anchors', 'corbel', 'masonry', 'foundation', 'seismic', 'other',
];

export type PassportVerdict = 'pass' | 'fail' | 'info';

export const PASSPORT_VERDICT_LABELS: Record<PassportVerdict, string> = {
  pass: 'Проходит',
  fail: 'Не проходит',
  info: 'Справочно',
};

export type ElementPassportStatus = 'ready' | 'attention' | 'not-ready';

export const ELEMENT_PASSPORT_STATUS_LABELS: Record<ElementPassportStatus, string> = {
  ready: 'Готов к сдаче',
  attention: 'Требует внимания',
  'not-ready': 'Есть блокеры',
};

export const PASSPORT_ELEMENT_TYPE_LABELS: Record<ElementType, string> = {
  column: 'Колонна',
  beam: 'Балка',
  slab: 'Плита',
  wall: 'Стена / простенок',
  foundation: 'Фундамент',
  stair: 'Лестница',
  other: 'Прочее',
};

export interface PassportCheckResultItem {
  label: string;
  value: string;
  isVerdict: boolean;
}

export interface PassportCheckBenchmark {
  id: string;
  title: string;
  passed: boolean;
}

export interface PassportCheck {
  id: string;
  title: string;
  category: PassportCheckCategory;
  categoryLabel: string;
  verdict: PassportVerdict;
  verdictLabel: string;
  moduleId: string;
  revision: number;
  updatedAt: string;
  utilizationPct: number | null;
  headline: string;
  results: PassportCheckResultItem[];
  warnings: string[];
  /** Статус проверки: предварительный расчёт или сверен с РД. */
  verificationState: 'draft' | 'preliminary' | 'verified-rd';
  verificationLabel: string;
  verificationDetail: string;
  /** Предупреждения о выходе за область применимости для этой проверки. */
  scopeWarnings: string[];
  /** Верификационные эталоны, закреплённые за расчётным модулем. */
  benchmarks: PassportCheckBenchmark[];
}

export interface PassportScopeWarning {
  checkId: string;
  checkTitle: string;
  message: string;
}

export interface PassportWorkItem {
  id: string;
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  plannedQuantity: number;
  completedQuantity: number;
  progressPct: number;
  normativeMaterialQty: number;
  actualMaterialQty: number;
  deliveredQty: number;
  needToOrderQty: number;
  overrunQty: number;
  supplyPackHint: string;
}

export interface PassportMaterialDeficit {
  workItemId: string;
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  needToOrderQty: number;
  supplyPackHint: string;
}

export interface PassportBatch {
  id: string;
  materialName: string;
  batchNumber: string;
  invoiceRef: string;
  deliveryDate: string;
  quantity: number;
  unitLabel: WorkUnitLabel;
  statusLabel: string;
  strength28dMPa: number | null;
}

export interface PassportKokk {
  id: string;
  ttkCode: string;
  ttkTitle: string;
  inspectionDate: string;
  locationAxis: string;
  statusLabel: string;
  passedChecks: number;
  totalChecks: number;
}

export interface PassportAct {
  id: string;
  actNumber: string;
  actDate: string;
  workDescription: string;
  locationAxis: string;
  statusLabel: string;
}

export interface PassportRemark {
  id: string;
  title: string;
  description: string;
  statusLabel: string;
  dueDate: string | null;
  responsible: string;
  locationAxis: string;
  overdue: boolean;
}

export interface PassportBlocker {
  kind: 'check' | 'missing-check' | 'remark' | 'material' | 'kokk' | 'act' | 'batch';
  text: string;
  refId?: string;
}

export interface ElementPassportSummary {
  status: ElementPassportStatus;
  statusLabel: string;
  checksTotal: number;
  checksPassed: number;
  checksFailed: number;
  checksInfo: number;
  /** Проверки, сверенные с рабочей документацией. */
  checksVerifiedRd: number;
  /** Предварительные проверки (до сверки с РД). */
  checksPreliminary: number;
  categoriesChecked: PassportCheckCategory[];
  categoriesMissing: PassportCheckCategory[];
  /** Перечень невыполненных для элемента проверок (по видам). */
  missingChecks: string[];
  /** Предупреждения о выходе за область применимости по связанным проверкам. */
  scopeWarnings: PassportScopeWarning[];
  failingChecks: PassportCheck[];
  openRemarksCount: number;
  overdueRemarksCount: number;
  closedRemarksCount: number;
  materialDeficitCount: number;
  kokkTotal: number;
  kokkPassed: number;
  kokkRejected: number;
  kokkInProgress: number;
  actsTotal: number;
  actsSigned: number;
  actsDraft: number;
  workItemsCount: number;
  workProgressPct: number;
  materialOverrunCount: number;
  blockers: PassportBlocker[];
}

export interface ElementPassport {
  element: {
    id: string;
    projectId: string;
    code: string;
    name: string;
    elementType: ElementType;
    elementTypeLabel: string;
  };
  generatedAt: string;
  checks: PassportCheck[];
  /** Сводный перечень нормативных документов и их редакций по проверкам элемента. */
  normEditions: NormEditionUse[];
  workItems: PassportWorkItem[];
  materialDeficit: PassportMaterialDeficit[];
  batches: PassportBatch[];
  kokk: PassportKokk[];
  acts: PassportAct[];
  remarks: PassportRemark[];
  closedRemarksCount: number;
  summary: ElementPassportSummary;
}

const UNIT_SUFFIX: Record<string, string> = {
  mm: ' мм', cm: ' см', m: ' м', mm2: ' мм²', cm2: ' см²', m2: ' м²', m3: ' м³',
  kg: ' кг', t: ' т', N: ' Н', kN: ' кН', MN: ' МН',
  Pa: ' Па', kPa: ' кПа', MPa: ' МПа', GPa: ' ГПа', Nmm2: ' Н/мм²',
  kN_m: ' кН·м', kNm: ' кН·м', kN_per_m: ' кН/м', kNm3: ' кН/м³', kgm3: ' кг/м³',
  s: ' с', min: ' мин', h: ' ч', day: ' сут', deg: '°', percent: ' %',
};

const fmt = (value: number, digits = 3) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function formatResultValue(result: CalculationResult): string {
  const value = result.value;
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  if (typeof value === 'number') {
    const digits = typeof result.precision === 'number' && Number.isFinite(result.precision)
      ? Math.max(0, Math.min(6, Math.trunc(result.precision)))
      : 3;
    const suffix = result.unitId ? (UNIT_SUFFIX[result.unitId] ?? ` ${result.unitId}`) : '';
    return `${fmt(value, digits)}${suffix}`;
  }
  return String(value);
}

/** Ключи булевых результатов, которые являются итоговым критерием проверки. */
const VERDICT_KEYS = new Set(['passes', 'crackPass', 'Rpass', 'SDeff', 'slendPass', 'lateralPass', 'web']);

/**
 * Относит сохранённый расчёт к виду проверки паспорта по шифру модуля и заголовку.
 */
export function classifyPassportCheck(task: Pick<CalculationTask, 'moduleId' | 'title'>): PassportCheckCategory {
  const source = `${task.moduleId ?? ''} ${task.title ?? ''}`.toLowerCase();
  if (/fire|огнест/.test(source)) return 'fire';
  if (/corbel|консол|кронштейн/.test(source)) return 'corbel';
  if (/anchor|анкер|bolt|болт|weld|свар|joint|узел|friction|фрикц/.test(source)) return 'anchors';
  if (/buckl|устойчив|внецентр|eccentr|lateral|p-delta|steel-local|local|местн|steel-web|web-panel|отсек/.test(source)) return 'stability';
  if (/masonry|кладк|простенок|перемычк/.test(source)) return 'masonry';
  if (/seismic|сейсм/.test(source)) return 'seismic';
  if (/footing|подошв|strip|fundament|фундамент|settle|осадк|pile|свай|сваи|сваю|soil|грунт|retain|подпорн|elastic|упруг/.test(source)) return 'foundation';
  if (/strength|прочност|rc-|rc\b|slab|плит|column|колонн|shear|срез|punch|продавл|bend|изгиб|deflect|прогиб|cfrp|углеволок|timber|дерев|nm-/.test(source)) return 'strength';
  return 'other';
}

/** Обязательные виды проверок для конструктивного элемента по его типу. */
export function expectedPassportCategories(elementType: ElementType): PassportCheckCategory[] {
  switch (elementType) {
    case 'column':
      return ['strength', 'stability', 'fire', 'anchors'];
    case 'beam':
      return ['strength', 'stability', 'fire'];
    case 'slab':
      return ['strength', 'fire'];
    case 'wall':
      return ['strength', 'stability', 'fire'];
    case 'foundation':
      return ['foundation'];
    case 'stair':
      return ['strength', 'fire'];
    default:
      return ['strength'];
  }
}

/** Наименования невыполненных проверок по видам для перечня «что не проверено». */
export const PASSPORT_REQUIRED_CHECK_NAMES: Record<PassportCheckCategory, string> = {
  strength: 'Проверка прочности (сечение, изгиб, срез)',
  stability: 'Проверка устойчивости',
  fire: 'Проверка огнестойкости',
  anchors: 'Проверка анкеров и узлов',
  corbel: 'Проверка консоли / кронштейна',
  masonry: 'Проверка кладки',
  foundation: 'Проверка основания и фундамента',
  seismic: 'Проверка сейсмики',
  other: 'Прочие расчёты',
};

function buildCheck(task: CalculationTask): PassportCheck {
  const category = classifyPassportCheck(task);
  const snapshot = task.currentSnapshot;
  const results = snapshot?.results ?? [];
  const verdictResults = results.filter(r => typeof r.value === 'boolean' && VERDICT_KEYS.has(r.key));
  const main = results.find(r => r.key === 'passes');

  let verdict: PassportVerdict = 'info';
  if (main && typeof main.value === 'boolean') {
    verdict = main.value ? 'pass' : 'fail';
  } else if (verdictResults.length > 0) {
    verdict = verdictResults.every(r => r.value === true) ? 'pass' : 'fail';
  }

  let utilizationPct: number | null = null;
  for (const r of results) {
    if (r.key === 'util' && typeof r.value === 'number' && Number.isFinite(r.value)) {
      utilizationPct = r.value * 100;
      break;
    }
    if (r.key === 'comb' && typeof r.value === 'number' && Number.isFinite(r.value)) {
      utilizationPct = r.value;
      break;
    }
  }

  const items: PassportCheckResultItem[] = results.map(r => ({
    label: r.label,
    value: formatResultValue(r),
    isVerdict: typeof r.value === 'boolean' && VERDICT_KEYS.has(r.key),
  }));
  const headline = results
    .filter(r => typeof r.value !== 'boolean' && r.key !== 'Rsrc')
    .slice(0, 2)
    .map(r => `${r.label}: ${formatResultValue(r)}`)
    .join(' · ');

  const warnings = (snapshot?.messages ?? [])
    .filter(m => m.severity !== 'info')
    .map(m => m.message);
  const verification = getCalculationVerificationSummary(task);
  const scopeWarnings = assessScopeWarnings(task);
  const benchmarks = findVerificationBenchmarks(task).map(b => ({ id: b.id, title: b.title, passed: b.passed }));

  return {
    id: task.id,
    title: task.title,
    category,
    categoryLabel: PASSPORT_CHECK_CATEGORY_LABELS[category],
    verdict,
    verdictLabel: PASSPORT_VERDICT_LABELS[verdict],
    moduleId: task.moduleId,
    revision: task.revision,
    updatedAt: task.updatedAt,
    utilizationPct,
    headline,
    results: items,
    warnings,
    verificationState: verification.state,
    verificationLabel: verification.label,
    verificationDetail: verification.detail,
    scopeWarnings,
    benchmarks,
  };
}

const KOKK_STATUS_LABELS: Record<KokkInspectionRecord['overallStatus'], string> = {
  passed: 'Пройдено',
  rejected: 'Отклонено',
  in_progress: 'В работе',
};

const VERDICT_RANK: Record<PassportVerdict, number> = { fail: 0, info: 1, pass: 2 };

/**
 * Собирает паспорт конструктивного элемента: связанные проверки, ВОР, дефицит материалов,
 * КОКК, АОСР и открытые замечания, плюс сводку «что проверено / что не проверено / что не проходит».
 */
export function buildElementPassport(args: {
  element: ConstructionElement;
  checks?: readonly CalculationTask[];
  workItems?: readonly WorkVolumeItem[];
  acceptances?: readonly WorkAcceptanceEntry[];
  batches?: readonly MaterialBatchRecord[];
  kokkList?: readonly KokkInspectionRecord[];
  acts?: readonly ExecutiveActRecord[];
  inspections?: readonly FieldInspectionRecord[];
  today?: string;
  generatedAt?: string;
}): ElementPassport {
  const { element } = args;
  const today = args.today ?? new Date().toISOString().slice(0, 10);
  const generatedAt = args.generatedAt ?? new Date().toISOString();
  const checksSource = args.checks ?? [];
  const workItemsSource = args.workItems ?? [];
  const batchesSource = args.batches ?? [];
  const kokkSource = args.kokkList ?? [];
  const actsSource = args.acts ?? [];
  const inspectionsSource = args.inspections ?? [];
  const acceptancesSource = args.acceptances ?? [];

  // Связанные проверки: прямая привязка к элементу или ссылка на геометрию элемента.
  const linkedTasks = checksSource.filter(task =>
    task.elementId === element.id
    || (task.currentSnapshot?.geometryReferences ?? task.geometryReferences ?? []).some(ref => ref.elementId === element.id),
  );
  // Повторные сохранения одной проверки заменяются последним по времени.
  const latestByKey = new Map<string, CalculationTask>();
  for (const task of linkedTasks) {
    const key = `${task.moduleId}||${task.title}`;
    const prev = latestByKey.get(key);
    if (!prev || task.updatedAt > prev.updatedAt || (task.updatedAt === prev.updatedAt && task.revision > prev.revision)) {
      latestByKey.set(key, task);
    }
  }
  const checks = [...latestByKey.values()]
    .map(buildCheck)
    .sort((a, b) =>
      VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict]
      || PASSPORT_CATEGORY_ORDER.indexOf(a.category) - PASSPORT_CATEGORY_ORDER.indexOf(b.category)
      || b.updatedAt.localeCompare(a.updatedAt),
    );

  const elementWorkItems = workItemsSource.filter(item => item.elementId === element.id);
  const balance = buildWarehouseM29Balance({
    workItems: workItemsSource,
    acceptances: acceptancesSource,
    batches: batchesSource,
  });
  const balanceByItem = new Map(balance.rows.map(row => [row.workItemId, row] as const));
  const workItems: PassportWorkItem[] = elementWorkItems.map(item => {
    const row = balanceByItem.get(item.id);
    return {
      id: item.id,
      code: item.code,
      name: item.name,
      unitLabel: item.unitLabel,
      plannedQuantity: item.plannedQuantity,
      completedQuantity: item.completedQuantity,
      progressPct: item.plannedQuantity > 0 ? Math.min(100, (item.completedQuantity / item.plannedQuantity) * 100) : 0,
      normativeMaterialQty: item.normativeMaterialQty,
      actualMaterialQty: item.actualMaterialQty,
      deliveredQty: row?.deliveredByJvkQty ?? 0,
      needToOrderQty: row?.needToOrderQty ?? 0,
      overrunQty: row?.overrunQty ?? 0,
      supplyPackHint: row?.supplyPackHint ?? '',
    };
  });
  const materialDeficit: PassportMaterialDeficit[] = workItems
    .filter(w => w.needToOrderQty > 1e-4)
    .map(w => ({
      workItemId: w.id,
      code: w.code,
      name: w.name,
      unitLabel: w.unitLabel,
      needToOrderQty: w.needToOrderQty,
      supplyPackHint: w.supplyPackHint,
    }));
  const materialOverrunCount = workItems.filter(w => w.overrunQty > 1e-4).length;

  const batches: PassportBatch[] = batchesSource
    .filter(b => b.elementId === element.id)
    .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate))
    .map(b => ({
      id: b.id,
      materialName: b.materialName,
      batchNumber: b.batchNumber,
      invoiceRef: b.invoiceRef,
      deliveryDate: b.deliveryDate,
      quantity: b.quantity,
      unitLabel: b.unitLabel,
      statusLabel: BATCH_STATUS_LABELS[b.status],
      strength28dMPa: b.strength28dMPa,
    }));

  const kokk: PassportKokk[] = kokkSource
    .filter(k => k.elementId === element.id)
    .map(k => ({
      id: k.id,
      ttkCode: k.ttkCode,
      ttkTitle: k.ttkTitle,
      inspectionDate: k.inspectionDate,
      locationAxis: k.locationAxis,
      statusLabel: KOKK_STATUS_LABELS[k.overallStatus],
      passedChecks: k.entries.filter(e => e.status === 'passed').length,
      totalChecks: k.entries.length,
    }));

  const acts: PassportAct[] = actsSource
    .filter(a => a.elementId === element.id)
    .sort((a, b) => b.actDate.localeCompare(a.actDate))
    .map(a => ({
      id: a.id,
      actNumber: a.actNumber,
      actDate: a.actDate,
      workDescription: a.workDescription,
      locationAxis: a.locationAxis,
      statusLabel: a.status === 'signed' ? 'Подписан' : 'Черновик',
    }));

  const elementDefects = inspectionsSource.filter(i => i.elementId === element.id && i.kind === 'defect');
  const openDefects = elementDefects.filter(i => i.status === 'open' || i.status === 'in_progress');
  const remarks: PassportRemark[] = openDefects
    .map(i => {
      const overdue = Boolean(i.dueDate) && i.dueDate! < today;
      return {
        id: i.id,
        title: i.title,
        description: i.description,
        statusLabel: overdue ? 'Просрочено' : INSPECTION_STATUS_LABELS[i.status],
        dueDate: i.dueDate,
        responsible: i.responsible,
        locationAxis: i.locationAxis,
        overdue,
      };
    })
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  const closedRemarksCount = elementDefects.length - openDefects.length;

  const checkedCategories = PASSPORT_CATEGORY_ORDER.filter(c => checks.some(ch => ch.category === c));
  const expected = expectedPassportCategories(element.elementType);
  const missingCategories = expected.filter(c => !checkedCategories.includes(c));
  const missingChecks = missingCategories.map(c => PASSPORT_REQUIRED_CHECK_NAMES[c]);
  const failingChecks = checks.filter(c => c.verdict === 'fail');
  const checksPassed = checks.filter(c => c.verdict === 'pass').length;
  const checksInfo = checks.length - checksPassed - failingChecks.length;
  const checksVerifiedRd = checks.filter(c => c.verificationState === 'verified-rd').length;
  const checksPreliminary = checks.length - checksVerifiedRd;
  const scopeWarnings: PassportScopeWarning[] = checks.flatMap(c =>
    c.scopeWarnings.map(message => ({ checkId: c.id, checkTitle: c.title, message })),
  );
  const editionMap = new Map<string, NormEditionUse>();
  for (const task of latestByKey.values()) {
    for (const entry of collectNormEditions(task)) {
      const key = `${entry.designation}|${entry.edition}`;
      const prev = editionMap.get(key);
      if (!prev) editionMap.set(key, { ...entry, clauses: [...entry.clauses] });
      else for (const clause of entry.clauses) if (!prev.clauses.includes(clause)) prev.clauses.push(clause);
    }
  }
  const normEditions = [...editionMap.values()].sort((a, b) => a.designation.localeCompare(b.designation, 'ru'));

  const kokkPassed = kokk.filter(k => k.statusLabel === KOKK_STATUS_LABELS.passed).length;
  const kokkRejected = kokk.filter(k => k.statusLabel === KOKK_STATUS_LABELS.rejected).length;
  const kokkInProgress = kokk.length - kokkPassed - kokkRejected;
  const actsSigned = acts.filter(a => a.statusLabel === 'Подписан').length;
  const actsDraft = acts.length - actsSigned;
  const overdueRemarksCount = remarks.filter(r => r.overdue).length;
  const workProgressPct = summarizeWorkSchedule(elementWorkItems).averageVolumeProgressPercent;

  const blockers: PassportBlocker[] = [];
  for (const check of failingChecks) {
    blockers.push({
      kind: 'check',
      text: `Проверка не пройдена: ${check.title}${check.headline ? ` (${check.headline})` : ''}`,
      refId: check.id,
    });
  }
  for (const cat of missingCategories) {
    blockers.push({
      kind: 'missing-check',
      text: `Не выполнена проверка: ${PASSPORT_CHECK_CATEGORY_LABELS[cat]}`,
    });
  }
  for (const remark of remarks) {
    blockers.push({
      kind: 'remark',
      text: `Замечание${remark.overdue ? ' (просрочено)' : ''}: ${remark.title}${remark.dueDate ? `, срок ${remark.dueDate}` : ''}`,
      refId: remark.id,
    });
  }
  for (const k of kokk) {
    if (k.statusLabel === KOKK_STATUS_LABELS.rejected) {
      blockers.push({
        kind: 'kokk',
        text: `КОКК отклонён: ${k.ttkCode} · ${k.ttkTitle}${k.inspectionDate ? ` (${k.inspectionDate})` : ''}`,
        refId: k.id,
      });
    } else if (k.statusLabel === KOKK_STATUS_LABELS.in_progress) {
      blockers.push({
        kind: 'kokk',
        text: `КОКК не завершён: ${k.ttkCode} · ${k.ttkTitle}${k.locationAxis ? ` — ${k.locationAxis}` : ''}`,
        refId: k.id,
      });
    }
  }
  const draftActs = acts.filter(a => a.statusLabel !== 'Подписан');
  for (const act of draftActs) {
    blockers.push({
      kind: 'act',
      text: `АОСР № ${act.actNumber} от ${act.actDate} не подписан`,
      refId: act.id,
    });
  }
  for (const deficit of materialDeficit) {
    blockers.push({
      kind: 'material',
      text: `Дефицит материала: ${deficit.name} (${deficit.code}) — заказать ${fmt(deficit.needToOrderQty, 2)} ${deficit.unitLabel}${deficit.supplyPackHint ? ` (${deficit.supplyPackHint})` : ''}`,
      refId: deficit.workItemId,
    });
  }
  for (const batch of batches) {
    if (batch.statusLabel === BATCH_STATUS_LABELS.rejected) {
      blockers.push({
        kind: 'batch',
        text: `Партия забракована: ${batch.materialName}${batch.batchNumber ? ` (№ ${batch.batchNumber})` : ''}`,
        refId: batch.id,
      });
    }
  }

  let status: ElementPassportStatus = 'ready';
  if (failingChecks.length > 0 || kokkRejected > 0 || overdueRemarksCount > 0) status = 'not-ready';
  else if (missingCategories.length > 0 || remarks.length > 0 || kokkInProgress > 0 || actsDraft > 0 || materialDeficit.length > 0) status = 'attention';

  const summary: ElementPassportSummary = {
    status,
    statusLabel: ELEMENT_PASSPORT_STATUS_LABELS[status],
    checksTotal: checks.length,
    checksPassed,
    checksFailed: failingChecks.length,
    checksInfo,
    checksVerifiedRd,
    checksPreliminary,
    categoriesChecked: checkedCategories,
    categoriesMissing: missingCategories,
    missingChecks,
    scopeWarnings,
    failingChecks,
    openRemarksCount: remarks.length,
    overdueRemarksCount,
    closedRemarksCount,
    materialDeficitCount: materialDeficit.length,
    kokkTotal: kokk.length,
    kokkPassed,
    kokkRejected,
    kokkInProgress,
    actsTotal: acts.length,
    actsSigned,
    actsDraft,
    workItemsCount: workItems.length,
    workProgressPct,
    materialOverrunCount,
    blockers,
  };

  return {
    element: {
      id: element.id,
      projectId: element.projectId,
      code: element.code,
      name: element.name,
      elementType: element.elementType,
      elementTypeLabel: PASSPORT_ELEMENT_TYPE_LABELS[element.elementType],
    },
    generatedAt,
    checks,
    normEditions,
    workItems,
    materialDeficit,
    batches,
    kokk,
    acts,
    remarks,
    closedRemarksCount,
    summary,
  };
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function fmtDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString('ru-RU');
}

const VERDICT_CLASS: Record<PassportVerdict, string> = { pass: 'ok', fail: 'bad', info: 'info' };

/** Печатный паспорт конструктивного элемента (A4 книжная) для планёрки и передачи в ИД. */
export function buildElementPassportPrintHtml(args: {
  projectName: string;
  passport: ElementPassport;
  dateLabel?: string;
}): string {
  const { passport } = args;
  const s = passport.summary;
  const dateLabel = args.dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const el = passport.element;

  const checksRows = passport.checks.map(c => `<tr>
<td>${esc(c.categoryLabel)}</td>
<td><b>${esc(c.title)}</b><br><span class="muted">${esc(c.moduleId)} · р${c.revision} от ${esc(fmtDate(c.updatedAt))}${c.utilizationPct !== null ? ` · использование ${fmt(c.utilizationPct, 0)} %` : ''} · ${esc(c.verificationLabel)}</span>${c.warnings.length ? `<br><span class="warn">${c.warnings.map(w => esc(w)).join('; ')}</span>` : ''}${c.scopeWarnings.length ? `<br><span class="warn">Выход за область применимости: ${c.scopeWarnings.map(w => esc(w)).join('; ')}</span>` : ''}${c.benchmarks.length ? `<br><span class="muted">Верификационный эталон: ${c.benchmarks.map(b => `${esc(b.id)} (${b.passed ? 'пройден' : 'не пройден'})`).join(', ')}</span>` : ''}</td>
<td class="${VERDICT_CLASS[c.verdict]}">${esc(c.verdictLabel)}</td>
<td>${c.results.filter(r => !r.isVerdict).slice(0, 4).map(r => `${esc(r.label)}: ${esc(r.value)}`).join('<br>') || (c.headline ? esc(c.headline) : '—')}</td>
</tr>`).join('');

  const missingHtml = s.missingChecks.length
    ? `<ul>${s.missingChecks.map(name => `<li>${esc(name)}</li>`).join('')}</ul>`
    : '<p>Все обязательные виды проверок для этого типа элемента выполнены.</p>';

  const editionsHtml = passport.normEditions.length
    ? `<table><thead><tr><th>Обозначение</th><th>Редакция</th><th>Пункты</th><th>Статус</th></tr></thead><tbody>${
      passport.normEditions.map(e => `<tr><td>${esc(e.designation)}</td><td>${esc(e.edition)}</td><td>${esc(e.clauses.join('; ') || e.title || '—')}</td><td>${esc(e.status)}</td></tr>`).join('')
    }</tbody></table><p class="muted">Редакции приведены с учётом изменений по каталогу нормативной базы (актуальность 25.12.2026); предупреждения о заменённых документах — в разделе границ применимости.</p>`
    : '<p>Нормативные документы по связанным проверкам не зафиксированы.</p>';

  const scopeHtml = s.scopeWarnings.length
    ? `<ul>${s.scopeWarnings.map(w => `<li><b>${esc(w.checkTitle)}</b> — ${esc(w.message)}</li>`).join('')}</ul>`
    : '<p>Выхода за область применимости по связанным проверкам не выявлено.</p>';

  const failingHtml = s.failingChecks.length
    ? `<ul>${s.failingChecks.map(c => `<li><b>${esc(c.title)}</b>${c.headline ? ` — ${esc(c.headline)}` : ''}</li>`).join('')}</ul>`
    : '<p>Проверок с отрицательным результатом нет.</p>';

  const workRows = passport.workItems.map(w => `<tr>
<td>${esc(w.code)}</td><td>${esc(w.name)}</td>
<td>${fmt(w.plannedQuantity, 2)} ${esc(w.unitLabel)}</td>
<td>${fmt(w.completedQuantity, 2)} (${fmt(w.progressPct, 0)} %)</td>
<td>${fmt(w.normativeMaterialQty, 2)} / ${fmt(w.actualMaterialQty, 2)}</td>
</tr>`).join('');

  const deficitHtml = passport.materialDeficit.length
    ? `<table><thead><tr><th>Позиция ВОР</th><th>Наименование</th><th>К дозаказу</th><th>Поставка</th></tr></thead><tbody>${
      passport.materialDeficit.map(d => `<tr><td>${esc(d.code)}</td><td>${esc(d.name)}</td><td>${fmt(d.needToOrderQty, 2)} ${esc(d.unitLabel)}</td><td>${esc(d.supplyPackHint)}</td></tr>`).join('')
    }</tbody></table>`
    : '<p>Дефицита материалов по позициям элемента нет.</p>';

  const batchesHtml = passport.batches.length
    ? `<table><thead><tr><th>Дата</th><th>Материал</th><th>Партия / паспорт</th><th>Количество</th><th>Статус</th></tr></thead><tbody>${
      passport.batches.map(b => `<tr><td>${esc(b.deliveryDate)}</td><td>${esc(b.materialName)}</td><td>${esc(b.batchNumber || '—')} / ${esc(b.invoiceRef || '—')}</td><td>${fmt(b.quantity, 2)} ${esc(b.unitLabel)}</td><td>${esc(b.statusLabel)}</td></tr>`).join('')
    }</tbody></table>`
    : '<p>Партий материалов, привязанных к элементу, нет.</p>';

  const kokkHtml = passport.kokk.length
    ? `<table><thead><tr><th>ТТК</th><th>Карта контроля</th><th>Дата</th><th>Отметки</th><th>Статус</th></tr></thead><tbody>${
      passport.kokk.map(k => `<tr><td>${esc(k.ttkCode)}</td><td>${esc(k.ttkTitle)}${k.locationAxis ? `<br><span class="muted">${esc(k.locationAxis)}</span>` : ''}</td><td>${esc(k.inspectionDate || '—')}</td><td>${k.passedChecks}/${k.totalChecks}</td><td>${esc(k.statusLabel)}</td></tr>`).join('')
    }</tbody></table>`
    : '<p>Карты операционного контроля (КОКК) по элементу не зарегистрированы.</p>';

  const actsHtml = passport.acts.length
    ? `<table><thead><tr><th>Акт</th><th>Дата</th><th>Работы</th><th>Статус</th></tr></thead><tbody>${
      passport.acts.map(a => `<tr><td>№ ${esc(a.actNumber)}</td><td>${esc(a.actDate)}</td><td>${esc(a.workDescription)}${a.locationAxis ? `<br><span class="muted">${esc(a.locationAxis)}</span>` : ''}</td><td>${esc(a.statusLabel)}</td></tr>`).join('')
    }</tbody></table>`
    : '<p>Акты освидетельствования скрытых работ (АОСР) по элементу не зарегистрированы.</p>';

  const remarksHtml = passport.remarks.length
    ? `<table><thead><tr><th>Замечание</th><th>Зона</th><th>Ответственный</th><th>Срок</th><th>Статус</th></tr></thead><tbody>${
      passport.remarks.map(r => `<tr><td><b>${esc(r.title)}</b>${r.description ? `<br><span class="muted">${esc(r.description)}</span>` : ''}</td><td>${esc(r.locationAxis || '—')}</td><td>${esc(r.responsible || '—')}</td><td>${esc(r.dueDate || '—')}</td><td class="${r.overdue ? 'bad' : 'info'}">${esc(r.statusLabel)}</td></tr>`).join('')
    }</tbody></table>`
    : '<p>Открытых замечаний по элементу нет.</p>';

  const blockersHtml = s.blockers.length
    ? `<ul>${s.blockers.map(b => `<li>${esc(b.text)}</li>`).join('')}</ul>`
    : '<p>Блокеров нет — элемент обеспечен проверками и документами.</p>';

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Паспорт элемента ${esc(el.code)}</title>
<style>
@page { size: A4; margin: 12mm; }
body { font-family: "Times New Roman", serif; font-size: 10pt; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 8px; }
h1 { font-size: 15pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10.5pt; color: #333; margin-bottom: 10px; }
h2 { font-size: 12pt; margin: 12px 0 6px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9.5pt; }
th, td { border: 1px solid #777; padding: 3px 5px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
.muted { font-size: 8.5pt; color: #555; }
.warn { font-size: 8.5pt; color: #92400e; }
td.ok { background: #d1fae5; text-align: center; white-space: nowrap; }
td.bad { background: #fee2e2; text-align: center; white-space: nowrap; }
td.info { background: #f1f5f9; text-align: center; white-space: nowrap; }
.summary td:first-child { width: 58%; }
ul { margin: 4px 0 8px; padding-left: 20px; }
li { margin-bottom: 3px; }
.sign { display: flex; justify-content: space-between; margin-top: 18px; font-size: 10pt; }
.sign div { width: 46%; }
.line { border-bottom: 1px solid #333; height: 16px; margin-bottom: 3px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · паспорт конструктивного элемента</span><span>${esc(dateLabel)}</span></div>
<h1>ПАСПОРТ КОНСТРУКТИВНОГО ЭЛЕМЕНТА</h1>
<div class="sub">${esc(el.code)} · ${esc(el.name)} · ${esc(el.elementTypeLabel)}</div>
<div class="sub">Проект: ${esc(args.projectName)}</div>

<h2>Сводка</h2>
<table class="summary">
<tr><td>Итоговый статус элемента</td><td><b>${esc(s.statusLabel)}</b></td></tr>
<tr><td>Проверки: всего / пройдено / не пройдено / справочно</td><td>${s.checksTotal} / ${s.checksPassed} / ${s.checksFailed} / ${s.checksInfo}</td></tr>
<tr><td>Статус проверок: сверено с РД / предварительных</td><td>${s.checksVerifiedRd} / ${s.checksPreliminary}</td></tr>
<tr><td>Проверено видов проверок</td><td>${s.categoriesChecked.length ? s.categoriesChecked.map(c => esc(PASSPORT_CHECK_CATEGORY_LABELS[c])).join(', ') : '—'}</td></tr>
<tr><td>Не проверено видов проверок</td><td>${s.categoriesMissing.length ? s.missingChecks.map(name => esc(name)).join(', ') : 'нет'}</td></tr>
<tr><td>Открытые замечания</td><td>${s.openRemarksCount} (просрочено: ${s.overdueRemarksCount})</td></tr>
<tr><td>КОКК: всего / пройдено / отклонено / в работе</td><td>${s.kokkTotal} / ${s.kokkPassed} / ${s.kokkRejected} / ${s.kokkInProgress}</td></tr>
<tr><td>АОСР: всего / подписано / черновиков</td><td>${s.actsTotal} / ${s.actsSigned} / ${s.actsDraft}</td></tr>
<tr><td>ВОР: позиций / среднее выполнение</td><td>${s.workItemsCount} / ${fmt(s.workProgressPct, 1)} %</td></tr>
<tr><td>Дефицит материалов</td><td>${s.materialDeficitCount} позиций${s.materialOverrunCount ? ` · перерасход: ${s.materialOverrunCount}` : ''}</td></tr>
</table>

<h2>Что проверено</h2>
${passport.checks.length ? `<table><thead><tr><th>Вид</th><th>Проверка</th><th>Вердикт</th><th>Результаты</th></tr></thead><tbody>${checksRows}</tbody></table>` : '<p>Связанных проверок по элементу нет.</p>'}

<h2>Что не проверено</h2>
${missingHtml}

<h2>Нормативные документы и редакции СП</h2>
${editionsHtml}

<h2>Границы применимости и верификационные эталоны</h2>
${scopeHtml}

<h2>Что не проходит</h2>
${failingHtml}

<h2>Блокеры (${s.blockers.length})</h2>
${blockersHtml}

<h2>ВОР и выполнение</h2>
${passport.workItems.length ? `<table><thead><tr><th>Код</th><th>Работа</th><th>План</th><th>Факт</th><th>Норма / факт мат.</th></tr></thead><tbody>${workRows}</tbody></table>` : '<p>Позиций ВОР по элементу нет.</p>'}

<h2>Дефицит материалов (${passport.materialDeficit.length})</h2>
${deficitHtml}

<h2>Входной контроль партий</h2>
${batchesHtml}

<h2>КОКК (${passport.kokk.length})</h2>
${kokkHtml}

<h2>АОСР (${passport.acts.length})</h2>
${actsHtml}

<h2>Открытые замечания (${passport.remarks.length}${passport.closedRemarksCount ? `, закрыто ${passport.closedRemarksCount}` : ''})</h2>
${remarksHtml}

<div class="sign">
  <div><div class="line"></div>Подготовил: ПТО / стройконтроль</div>
  <div><div class="line"></div>Проверил: ГИП / ответственный конструктор</div>
</div>
</body></html>`;
}
