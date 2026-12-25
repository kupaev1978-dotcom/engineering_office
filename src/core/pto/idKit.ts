import { buildDocx, buildXlsx, type DocxBlock, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import { base64ToBytes } from '../../infrastructure/media/imageCompression';
import { createZip, utf8 } from '../../infrastructure/backup/zip';
import type { ConstructionElement } from '../projects/model';
import type { ProjectSearchKind } from '../search/projectSearch';
import { buildActDocx, buildActXlsx } from './actExport';
import { getActSignatureSummary, getActTemplateMeta, type ExecutiveActRecord, type ProjectParticipantsTemplate } from './acts';
import { evaluateConcreteMaturity, type ConcretePourLog } from './concreteMaturity';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import { buildGost70108Inventory, buildGost70108InventoryDocx, buildIdTrafficLightMatrix } from './gost70108Compliance';
import { buildInstallLogDocx, evaluateInstallLogEntry, INSTALL_KIND_SHORT_LABELS, type InstallLogEntry } from './installLog';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from './model';
import { buildNoticeDocx, NOTICE_KIND_LABELS, NOTICE_STATUS_LABELS, type ConstructionNoticeRecord } from './notices';
import { buildTestReportDocx, evaluateTestReport, resolveLinkedActs, TEST_REPORT_KIND_LABELS, type TestReportRecord } from './testReports';
import type { KokkInspectionRecord } from './ttkKokk';
import { BATCH_STATUS_LABELS, type MaterialBatchRecord } from './workLogs';
import type { CustomerDocTemplate } from './docTemplates';

/** Вид документа в едином реестре комплекта ИД. */
export type IdKitCategoryId =
  | 'acts'
  | 'batches'
  | 'tests'
  | 'kokk'
  | 'geodetic'
  | 'pours'
  | 'welding'
  | 'install'
  | 'notices';

export const ID_KIT_CATEGORY_LABELS: Record<IdKitCategoryId, string> = {
  acts: 'Акты АОСР / АООК',
  batches: 'Паспорта и сертификаты',
  tests: 'Протоколы испытаний',
  kokk: 'Карты КОКК',
  geodetic: 'Геодезическая схема',
  pours: 'Журнал бетонирования',
  welding: 'Журнал сварки',
  install: 'Журнал монтажа',
  notices: 'Извещения',
};

export const ID_KIT_CATEGORY_ORDER: readonly IdKitCategoryId[] = [
  'acts',
  'batches',
  'tests',
  'kokk',
  'geodetic',
  'pours',
  'welding',
  'install',
  'notices',
];

/** Экраны раздела «Документы», куда ведёт переход из комплекта. */
export type IdKitScreen =
  | 'acts'
  | 'batches'
  | 'tests'
  | 'ttk-kokk'
  | 'geodetic'
  | 'curing'
  | 'welding'
  | 'install'
  | 'notices'
  | 'passport'
  | 'vor'
  | 'journal';

export type IdKitTone = 'ok' | 'warn' | 'bad' | 'info';

export type IdKitBlockerSeverity = 'critical' | 'warning';

export const ID_KIT_SEVERITY_LABELS: Record<IdKitBlockerSeverity, string> = {
  critical: 'Блокирует сдачу',
  warning: 'Требует внимания',
};

export type IdKitBlockerCode =
  | 'unsigned-act'
  | 'vor-without-act'
  | 'batch-without-scan'
  | 'open-defect'
  | 'geo-out-of-tolerance'
  | 'weld-rework'
  | 'kokk-not-passed'
  | 'test-failed'
  | 'install-failed'
  | 'test-unlinked'
  | 'notice-draft';

export interface IdKitDocument {
  key: string;
  categoryId: IdKitCategoryId;
  kind: ProjectSearchKind;
  recordId: string;
  elementId: string | null;
  number: string;
  title: string;
  date: string;
  statusLabel: string;
  statusTone: IdKitTone;
  screen: IdKitScreen;
  pagesEstimate: number;
  format: string;
}

export interface IdKitBlocker {
  id: string;
  code: IdKitBlockerCode;
  severity: IdKitBlockerSeverity;
  title: string;
  detail: string;
  screen: IdKitScreen;
  focusKind?: ProjectSearchKind;
  focusId?: string;
  elementId?: string | null;
}

export interface IdKitRequirement {
  id: string;
  title: string;
  description: string;
  doneCount: number;
  totalCount: number;
  ratio: number;
  done: boolean;
  screen: IdKitScreen;
  focusKind?: ProjectSearchKind;
  focusId?: string;
}

export interface IdKitElementRow {
  elementId: string;
  elementCode: string;
  elementName: string;
  aosrCount: number;
  hasAosrAllSigned: boolean;
  hasKokkPassed: boolean;
  hasJvkAccepted: boolean;
  hasPourOrWeldingDone: boolean;
  hasGeodeticDone: boolean;
  testsCount: number;
  openDefectsCount: number;
  readinessPct: number;
  status: 'ready' | 'partial' | 'blocked';
}

export interface IdKitSummary {
  readinessPercent: number;
  status: 'ready' | 'almost' | 'not-ready';
  statusLabel: string;
  documentsCount: number;
  pagesEstimate: number;
  actsTotal: number;
  actsSigned: number;
  actsUnsigned: number;
  batchesTotal: number;
  batchScansMissing: number;
  testsTotal: number;
  testsFailed: number;
  kokkTotal: number;
  kokkNotPassed: number;
  openDefects: number;
  overdueDefects: number;
  geoTotal: number;
  geoFailing: number;
  weldingRework: number;
  noticesDraft: number;
  elementsTotal: number;
  elementsReady: number;
  elementsBlocked: number;
  blockersCritical: number;
  blockersWarning: number;
  requirementsTotal: number;
  requirementsDone: number;
}

export interface IdKitModel {
  summary: IdKitSummary;
  requirements: IdKitRequirement[];
  blockers: IdKitBlocker[];
  elements: IdKitElementRow[];
  documents: IdKitDocument[];
  generatedAt: string;
}

export interface IdKitInput {
  elements: readonly ConstructionElement[];
  workItems: readonly WorkVolumeItem[];
  acts: readonly ExecutiveActRecord[];
  batches: readonly MaterialBatchRecord[];
  /** ID партий, для которых в базе есть скан паспорта/сертификата. */
  batchScanOwnerIds: readonly string[];
  inspections: readonly FieldInspectionRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
  kokkList: readonly KokkInspectionRecord[];
  testReports: readonly TestReportRecord[];
  notices: readonly ConstructionNoticeRecord[];
  installLogs: readonly InstallLogEntry[];
  today?: string;
}

const BLOCKER_CODE_ORDER: Record<IdKitBlockerCode, number> = {
  'unsigned-act': 1,
  'vor-without-act': 2,
  'open-defect': 3,
  'geo-out-of-tolerance': 4,
  'test-failed': 5,
  'kokk-not-passed': 6,
  'weld-rework': 7,
  'install-failed': 8,
  'test-unlinked': 9,
  'batch-without-scan': 10,
  'notice-draft': 11,
};

const CATEGORY_SCREEN: Record<IdKitCategoryId, IdKitScreen> = {
  acts: 'acts',
  batches: 'batches',
  tests: 'tests',
  kokk: 'ttk-kokk',
  geodetic: 'geodetic',
  pours: 'curing',
  welding: 'welding',
  install: 'install',
  notices: 'notices',
};

interface RequirementDraft {
  id: string;
  title: string;
  description: string;
  weight: number;
  totalCount: number;
  doneCount: number;
  /** Требование учитывается, только если по нему есть данные (акты — всегда). */
  applicable: boolean;
  screen: IdKitScreen;
}

/**
 * Единый комплект исполнительной документации по объекту:
 * сводка готовности, что мешает сдаче, требования, матрица по элементам и реестр документов.
 */
export function buildIdKit(input: IdKitInput): IdKitModel {
  const today = input.today ?? new Date().toISOString().slice(0, 10);
  const scanOwners = new Set(input.batchScanOwnerIds);
  const documents: IdKitDocument[] = [];
  const blockers: IdKitBlocker[] = [];

  // 1. Акты АОСР / АООК
  let actsSigned = 0;
  for (const act of input.acts) {
    const meta = getActTemplateMeta(act.templateId);
    const signature = getActSignatureSummary(act);
    if (signature.allSigned) actsSigned += 1;
    documents.push({
      key: `act:${act.id}`,
      categoryId: 'acts',
      kind: 'act',
      recordId: act.id,
      elementId: act.elementId ?? null,
      number: `№ ${act.actNumber} от ${act.actDate}`,
      title: `${meta.shortName}: ${act.workDescription}`,
      date: act.actDate,
      statusLabel: signature.allSigned ? 'Подписано всеми сторонами' : signature.statusLabel,
      statusTone: signature.allSigned ? 'ok' : 'warn',
      screen: CATEGORY_SCREEN.acts,
      pagesEstimate: Math.max(2, 2 + act.attachmentIds.length),
      format: 'DOCX / XLSX / XML',
    });
    if (!signature.allSigned) {
      blockers.push({
        id: `unsigned-act:${act.id}`,
        code: 'unsigned-act',
        severity: 'critical',
        title: `Акт № ${act.actNumber} не подписан всеми сторонами`,
        detail: `${meta.shortName} · ${act.workDescription} — ${signature.missingLabel}`,
        screen: CATEGORY_SCREEN.acts,
        focusKind: 'act',
        focusId: act.id,
        elementId: act.elementId ?? null,
      });
    }
  }
  const actsUnsigned = input.acts.length - actsSigned;

  // 2. Партии материалов и сканы паспортов
  const activeBatches = input.batches.filter(b => b.status !== 'rejected');
  let batchesWithScan = 0;
  for (const batch of input.batches) {
    const hasScan = scanOwners.has(batch.id);
    if (batch.status !== 'rejected' && hasScan) batchesWithScan += 1;
    const statusLabel = batch.status === 'rejected'
      ? `${BATCH_STATUS_LABELS.rejected}${hasScan ? ' · скан приложен' : ''}`
      : `${BATCH_STATUS_LABELS[batch.status]}${hasScan ? ' · скан приложен' : ' · нет скана'}`;
    const statusTone: IdKitTone = batch.status === 'rejected'
      ? 'info'
      : batch.status === 'accepted' && hasScan
        ? 'ok'
        : 'warn';
    documents.push({
      key: `batch:${batch.id}`,
      categoryId: 'batches',
      kind: 'batch',
      recordId: batch.id,
      elementId: batch.elementId ?? null,
      number: `${batch.batchNumber || 'б/н'} от ${batch.deliveryDate}`,
      title: `${batch.materialName} (${batch.supplier || 'поставщик не указан'})`,
      date: batch.deliveryDate,
      statusLabel,
      statusTone,
      screen: CATEGORY_SCREEN.batches,
      pagesEstimate: 1,
      format: 'PDF / XML ЖВК',
    });
    if (batch.status !== 'rejected' && !hasScan) {
      blockers.push({
        id: `batch-without-scan:${batch.id}`,
        code: 'batch-without-scan',
        severity: 'warning',
        title: `Партия без скана паспорта: ${batch.materialName}`,
        detail: `Партия ${batch.batchNumber || 'б/н'} от ${batch.deliveryDate} · ${batch.supplier || 'поставщик не указан'} — приложите скан паспорта или сертификата.`,
        screen: CATEGORY_SCREEN.batches,
        focusKind: 'batch',
        focusId: batch.id,
        elementId: batch.elementId ?? null,
      });
    }
  }
  const batchScansMissing = activeBatches.length - batchesWithScan;

  // 3. Протоколы испытаний
  let testsFailed = 0;
  let testsLinked = 0;
  for (const report of input.testReports) {
    const evaluation = evaluateTestReport({ record: report, allReports: input.testReports, acts: input.acts });
    const linked = resolveLinkedActs(report, input.acts);
    if (linked.length > 0) testsLinked += 1;
    if (evaluation.verdict === 'fail') testsFailed += 1;
    documents.push({
      key: `test:${report.id}`,
      categoryId: 'tests',
      kind: 'testReport',
      recordId: report.id,
      elementId: report.elementId ?? null,
      number: `№ ${report.protocolNumber} от ${report.protocolDate}`,
      title: `${TEST_REPORT_KIND_LABELS[report.kind]} · ${report.objectName || report.locationAxis || 'объект не указан'}`,
      date: report.protocolDate,
      statusLabel: evaluation.verdictLabel,
      statusTone: evaluation.verdict === 'pass' ? 'ok' : evaluation.verdict === 'fail' ? 'bad' : 'warn',
      screen: CATEGORY_SCREEN.tests,
      pagesEstimate: 1,
      format: 'DOCX / PDF / XML',
    });
    if (evaluation.verdict === 'fail') {
      blockers.push({
        id: `test-failed:${report.id}`,
        code: 'test-failed',
        severity: 'critical',
        title: `Протокол № ${report.protocolNumber} не проходит`,
        detail: `${TEST_REPORT_KIND_LABELS[report.kind]} · ${report.objectName || report.locationAxis || 'объект не указан'} — ${evaluation.headline}`,
        screen: CATEGORY_SCREEN.tests,
        focusKind: 'testReport',
        focusId: report.id,
        elementId: report.elementId ?? null,
      });
    } else if (linked.length === 0) {
      blockers.push({
        id: `test-unlinked:${report.id}`,
        code: 'test-unlinked',
        severity: 'warning',
        title: `Протокол № ${report.protocolNumber} не привязан к АОСР`,
        detail: `${TEST_REPORT_KIND_LABELS[report.kind]} · ${report.objectName || report.locationAxis || 'объект не указан'} — укажите акт или привяжите протокол к элементу.`,
        screen: CATEGORY_SCREEN.tests,
        focusKind: 'testReport',
        focusId: report.id,
        elementId: report.elementId ?? null,
      });
    }
  }

  // 4. Карты КОКК
  let kokkPassed = 0;
  for (const kokk of input.kokkList) {
    const passed = kokk.overallStatus === 'passed';
    if (passed) kokkPassed += 1;
    const statusLabel = passed ? 'Пройдена' : kokk.overallStatus === 'rejected' ? 'Есть несоответствия' : 'В работе';
    documents.push({
      key: `kokk:${kokk.id}`,
      categoryId: 'kokk',
      kind: 'kokk',
      recordId: kokk.id,
      elementId: kokk.elementId ?? null,
      number: `${kokk.ttkCode} от ${kokk.inspectionDate}`,
      title: `${kokk.ttkTitle} — ${kokk.locationAxis || 'захватка не указана'}`,
      date: kokk.inspectionDate,
      statusLabel,
      statusTone: passed ? 'ok' : kokk.overallStatus === 'rejected' ? 'bad' : 'warn',
      screen: CATEGORY_SCREEN.kokk,
      pagesEstimate: 2,
      format: 'DOCX / PDF',
    });
    if (!passed) {
      blockers.push({
        id: `kokk-not-passed:${kokk.id}`,
        code: 'kokk-not-passed',
        severity: kokk.overallStatus === 'rejected' ? 'critical' : 'warning',
        title: `КОКК ${kokk.overallStatus === 'rejected' ? 'не пройдена' : 'не завершена'}: ${kokk.ttkCode}`,
        detail: `${kokk.ttkTitle} · ${kokk.locationAxis || 'захватка не указана'}`,
        screen: CATEGORY_SCREEN.kokk,
        focusKind: 'kokk',
        focusId: kokk.id,
        elementId: kokk.elementId ?? null,
      });
    }
  }
  const kokkNotPassed = input.kokkList.length - kokkPassed;

  // 5. Геодезическая исполнительная схема
  const geoFailing = input.geodeticPoints.filter(g => !evaluateGeodeticPoint(g).passes);
  const geoPassing = input.geodeticPoints.length - geoFailing.length;
  if (input.geodeticPoints.length > 0) {
    const first = input.geodeticPoints[0];
    documents.push({
      key: 'geodetic:summary',
      categoryId: 'geodetic',
      kind: 'geodetic',
      recordId: first.id,
      elementId: first.elementId ?? null,
      number: `${input.geodeticPoints.length} точек`,
      title: 'Исполнительная геодезическая схема по СП 70 / СП 126',
      date: input.geodeticPoints.reduce((latest, g) => (g.measuredDate > latest ? g.measuredDate : latest), first.measuredDate),
      statusLabel: geoFailing.length === 0 ? 'В допуске' : `Отклонения: ${geoFailing.length}`,
      statusTone: geoFailing.length === 0 ? 'ok' : 'bad',
      screen: CATEGORY_SCREEN.geodetic,
      pagesEstimate: 1,
      format: 'DXF / PDF',
    });
  }
  for (const point of geoFailing) {
    const ev = evaluateGeodeticPoint(point);
    blockers.push({
      id: `geo-out-of-tolerance:${point.id}`,
      code: 'geo-out-of-tolerance',
      severity: 'critical',
      title: `Геодезический замер вне допуска: ${point.axisLabel}`,
      detail: `ΔX ${point.dxMm} мм, ΔY ${point.dyMm} мм (план ${ev.radialPlanMm.toFixed(1)} ≤ ${point.allowedPlanMm} мм), ΔH ${point.dhMm} мм (допуск ${point.allowedElevMm} мм).`,
      screen: CATEGORY_SCREEN.geodetic,
      focusKind: 'geodetic',
      focusId: point.id,
      elementId: point.elementId ?? null,
    });
  }

  // 6. Журнал бетонирования
  for (const pour of input.pourLogs) {
    const ev = evaluateConcreteMaturity(pour);
    const pct = Math.round(ev.estimatedPercentR28);
    documents.push({
      key: `pour:${pour.id}`,
      categoryId: 'pours',
      kind: 'pourLog',
      recordId: pour.id,
      elementId: pour.elementId ?? null,
      number: `ЖБР · ${pour.pourDate}`,
      title: `${pour.structureName} (${pour.concreteClass}, ${pour.volumeM3} м³)`,
      date: pour.pourDate,
      statusLabel: ev.targetReached ? `Набрано ~${pct}% R28` : `Набор прочности ~${pct}% R28`,
      statusTone: ev.targetReached ? 'ok' : 'warn',
      screen: CATEGORY_SCREEN.pours,
      pagesEstimate: 1,
      format: 'XML / PDF',
    });
  }

  // 7. Журнал сварочных работ
  const reworkWelds = input.weldingLogs.filter(w => w.result === 'rework');
  const weldingAccepted = input.weldingLogs.length - reworkWelds.length;
  if (input.weldingLogs.length > 0) {
    const first = input.weldingLogs[0];
    documents.push({
      key: 'welding:summary',
      categoryId: 'welding',
      kind: 'welding',
      recordId: first.id,
      elementId: first.elementId ?? null,
      number: `${input.weldingLogs.length} стыков`,
      title: 'Журнал сварочных работ и контроля ВИК/УЗК',
      date: input.weldingLogs.reduce((latest, w) => (w.weldDate > latest ? w.weldDate : latest), first.weldDate),
      statusLabel: reworkWelds.length === 0 ? 'Все стыки приняты' : `На исправлении: ${reworkWelds.length}`,
      statusTone: reworkWelds.length === 0 ? 'ok' : 'bad',
      screen: CATEGORY_SCREEN.welding,
      pagesEstimate: Math.max(1, Math.ceil(input.weldingLogs.length / 15)),
      format: 'XML / PDF',
    });
  }
  for (const weld of reworkWelds) {
    blockers.push({
      id: `weld-rework:${weld.id}`,
      code: 'weld-rework',
      severity: 'critical',
      title: `Сварной стык требует исправления: ${weld.jointLocation || 'место не указано'}`,
      detail: `${weld.weldDate} · ${weld.steelGrade || 'сталь не указана'} · ${weld.welderStamp || 'клеймо не указано'} — после исправления выполните повторный контроль.`,
      screen: CATEGORY_SCREEN.welding,
      focusKind: 'welding',
      focusId: weld.id,
      elementId: weld.elementId ?? null,
    });
  }

  // 8. Журнал монтажных работ
  let installFailed = 0;
  let installTotalChecks = 0;
  for (const entry of input.installLogs) {
    const ev = evaluateInstallLogEntry({ entry, geodeticPoints: input.geodeticPoints });
    if (ev.verdict === 'fail') installFailed += 1;
    if (ev.verdict !== 'info') installTotalChecks += 1;
    documents.push({
      key: `install:${entry.id}`,
      categoryId: 'install',
      kind: 'install',
      recordId: entry.id,
      elementId: entry.elementId ?? null,
      number: `№ ${entry.logNumber} от ${entry.installDate}`,
      title: `Монтаж: ${INSTALL_KIND_SHORT_LABELS[entry.kind]}${entry.elementMark.trim() ? ` ${entry.elementMark.trim()}` : ''} (${entry.locationAxis.trim() || 'место не указано'})`,
      date: entry.installDate,
      statusLabel: ev.verdictLabel,
      statusTone: ev.verdict === 'pass' ? 'ok' : ev.verdict === 'fail' ? 'bad' : 'warn',
      screen: CATEGORY_SCREEN.install,
      pagesEstimate: 1,
      format: 'DOCX / PDF',
    });
    if (ev.verdict === 'fail') {
      blockers.push({
        id: `install-failed:${entry.id}`,
        code: 'install-failed',
        severity: 'critical',
        title: `Монтаж № ${entry.logNumber} не проходит по допускам`,
        detail: `${INSTALL_KIND_SHORT_LABELS[entry.kind]}${entry.elementMark.trim() ? ` ${entry.elementMark.trim()}` : ''} · ${entry.locationAxis.trim() || 'место не указано'} — ${ev.headline}`,
        screen: CATEGORY_SCREEN.install,
        focusKind: 'install',
        focusId: entry.id,
        elementId: entry.elementId ?? null,
      });
    }
  }

  // 9. Извещения по СП 48.13330
  let noticesSent = 0;
  for (const notice of input.notices) {
    const sent = notice.status !== 'draft';
    if (sent) noticesSent += 1;
    documents.push({
      key: `notice:${notice.id}`,
      categoryId: 'notices',
      kind: 'notice',
      recordId: notice.id,
      elementId: null,
      number: `№ ${notice.number} от ${notice.noticeDate}`,
      title: NOTICE_KIND_LABELS[notice.kind],
      date: notice.noticeDate,
      statusLabel: NOTICE_STATUS_LABELS[notice.status],
      statusTone: notice.status === 'draft' ? 'warn' : notice.status === 'delivered' ? 'ok' : 'info',
      screen: CATEGORY_SCREEN.notices,
      pagesEstimate: 1,
      format: 'DOCX / PDF / XML',
    });
    if (!sent) {
      blockers.push({
        id: `notice-draft:${notice.id}`,
        code: 'notice-draft',
        severity: 'warning',
        title: `Извещение № ${notice.number} не отправлено`,
        detail: `${NOTICE_KIND_LABELS[notice.kind]} от ${notice.noticeDate} · ${notice.addresseeOrg || 'адресат не указан'} — отметьте отправку и доставку.`,
        screen: CATEGORY_SCREEN.notices,
        focusKind: 'notice',
        focusId: notice.id,
      });
    }
  }

  // 10. Выполненные работы ВОР без АОСР и открытые замечания
  const actElementIds = new Set(input.acts.map(act => act.elementId).filter((id): id is string => Boolean(id)));
  const completedItems = input.workItems.filter(item => item.completedQuantity > 0);
  const completedWithElement = completedItems.filter(item => Boolean(item.elementId));
  const coveredItems = completedWithElement.filter(item => item.elementId !== null && actElementIds.has(item.elementId));
  for (const item of completedWithElement) {
    if (item.elementId !== null && actElementIds.has(item.elementId)) continue;
    const full = item.plannedQuantity > 0 && item.completedQuantity >= item.plannedQuantity;
    blockers.push({
      id: `vor-without-act:${item.id}`,
      code: 'vor-without-act',
      severity: 'critical',
      title: `По ВОР ${item.code} не оформлен АОСР`,
      detail: `«${item.name}» — выполнено ${item.completedQuantity} ${item.unitLabel} из ${item.plannedQuantity} ${item.unitLabel}${full ? ' (полностью)' : ''}.`,
      screen: 'vor',
      focusKind: 'workItem',
      focusId: item.id,
      elementId: item.elementId,
    });
  }

  const defects = input.inspections.filter(record => record.kind === 'defect');
  const openDefects = defects.filter(record => record.status === 'open' || record.status === 'in_progress');
  const verifiedDefects = defects.filter(record => record.status === 'verified');
  const overdueDefects = openDefects.filter(record => Boolean(record.dueDate) && record.dueDate! < today);
  for (const defect of defects) {
    if (defect.status === 'verified') continue;
    const overdue = Boolean(defect.dueDate) && defect.dueDate! < today && defect.status !== 'resolved';
    const resolvedWaiting = defect.status === 'resolved';
    blockers.push({
      id: `open-defect:${defect.id}`,
      code: 'open-defect',
      severity: overdue ? 'critical' : 'warning',
      title: resolvedWaiting
        ? `Замечание устранено, ждёт приёмки: ${defect.title}`
        : `Открытое замечание: ${defect.title}`,
      detail: [
        defect.locationAxis || 'место не указано',
        defect.responsible || 'ответственный не назначен',
        defect.dueDate ? `срок ${defect.dueDate}${overdue ? ' — просрочено' : ''}` : '',
        defect.normativeRef,
      ].filter(Boolean).join(' · '),
      screen: 'journal',
      focusKind: 'inspection',
      focusId: defect.id,
      elementId: defect.elementId ?? null,
    });
  }

  // Матрица по элементам: светофор комплектности с учётом подписания актов и допусков геодезии.
  const traffic = buildIdTrafficLightMatrix({
    elements: input.elements,
    batches: input.batches,
    kokkList: input.kokkList,
    pourLogs: input.pourLogs,
    weldingLogs: input.weldingLogs,
    geodeticPoints: input.geodeticPoints,
    inspections: input.inspections,
    acts: input.acts,
  });
  const elements: IdKitElementRow[] = traffic.rows.map(row => {
    const elementActs = input.acts.filter(act => act.elementId === row.elementId);
    const aosrAllSigned = elementActs.length > 0 && elementActs.every(act => getActSignatureSummary(act).allSigned);
    const elementGeo = input.geodeticPoints.filter(point => point.elementId === row.elementId);
    const geoOk = elementGeo.length > 0 && elementGeo.every(point => evaluateGeodeticPoint(point).passes);
    const testsCount = input.testReports.filter(report => report.elementId === row.elementId).length;
    const gates = [
      row.hasJvkAccepted,
      row.hasKokkPassed,
      row.hasPourOrWeldingDone,
      geoOk,
      row.openDefectsCount === 0,
      aosrAllSigned,
    ];
    const doneCount = gates.filter(Boolean).length;
    const readinessPct = Math.round((doneCount / gates.length) * 100);
    const status: IdKitElementRow['status'] = row.openDefectsCount > 0
      ? 'blocked'
      : readinessPct === 100 ? 'ready' : 'partial';
    return {
      elementId: row.elementId,
      elementCode: row.elementCode,
      elementName: row.elementName,
      aosrCount: elementActs.length,
      hasAosrAllSigned: aosrAllSigned,
      hasKokkPassed: row.hasKokkPassed,
      hasJvkAccepted: row.hasJvkAccepted,
      hasPourOrWeldingDone: row.hasPourOrWeldingDone,
      hasGeodeticDone: geoOk,
      testsCount,
      openDefectsCount: row.openDefectsCount,
      readinessPct,
      status,
    };
  });

  // Требования к комплекту и общая готовность
  const drafts: RequirementDraft[] = [
    {
      id: 'acts-signed',
      title: 'Акты АОСР подписаны всеми сторонами',
      description: 'Каждый акт освидетельствования подписывают застройщик, генподрядчик, стройконтроль подрядчика, проектировщик и субподрядчик.',
      weight: 4,
      totalCount: input.acts.length,
      doneCount: actsSigned,
      applicable: true,
      screen: 'acts',
    },
    {
      id: 'vor-covered',
      title: 'Выполненные работы ВОР закрыты АОСР',
      description: 'На каждую выполненную позицию ведомости объёмов работ должен быть оформлен акт на элемент.',
      weight: 2,
      totalCount: completedWithElement.length,
      doneCount: coveredItems.length,
      applicable: completedWithElement.length > 0,
      screen: 'vor',
    },
    {
      id: 'batch-scans',
      title: 'Паспорта и сертификаты приложены к партиям',
      description: 'Для каждой принятой партии материалов в базе должен быть скан паспорта качества или сертификата.',
      weight: 2,
      totalCount: activeBatches.length,
      doneCount: Math.min(batchesWithScan, activeBatches.length),
      applicable: activeBatches.length > 0,
      screen: 'batches',
    },
    {
      id: 'defects-closed',
      title: 'Замечания стройконтроля закрыты',
      description: 'Замечания должны быть устранены и приняты стройконтролем (статус «Принято / проверено»).',
      weight: 2,
      totalCount: defects.length,
      doneCount: verifiedDefects.length,
      applicable: defects.length > 0,
      screen: 'journal',
    },
    {
      id: 'tests-passed',
      title: 'Протоколы испытаний пройдены',
      description: 'Протоколы бетона, гидроиспытаний, изоляции и грунта не должны иметь отрицательного заключения.',
      weight: 1,
      totalCount: input.testReports.length,
      doneCount: input.testReports.length - testsFailed,
      applicable: input.testReports.length > 0,
      screen: 'tests',
    },
    {
      id: 'tests-linked',
      title: 'Протоколы испытаний привязаны к АОСР',
      description: 'Каждый протокол должен быть явно привязан к акту или элементу с оформленным АОСР.',
      weight: 1,
      totalCount: input.testReports.length,
      doneCount: testsLinked,
      applicable: input.testReports.length > 0,
      screen: 'tests',
    },
    {
      id: 'kokk-passed',
      title: 'Карты КОКК пройдены',
      description: 'Все карты операционного контроля качества должны иметь итог «Пройдена».',
      weight: 1,
      totalCount: input.kokkList.length,
      doneCount: kokkPassed,
      applicable: input.kokkList.length > 0,
      screen: 'ttk-kokk',
    },
    {
      id: 'geo-tolerance',
      title: 'Геодезические отклонения в допуске',
      description: 'Исполнительная геодезическая схема не должна содержать замеров с превышением допуска.',
      weight: 1,
      totalCount: input.geodeticPoints.length,
      doneCount: geoPassing,
      applicable: input.geodeticPoints.length > 0,
      screen: 'geodetic',
    },
    {
      id: 'welds-accepted',
      title: 'Сварные стыки приняты',
      description: 'В журнале сварочных работ не должно оставаться стыков с результатом «Требует исправления».',
      weight: 1,
      totalCount: input.weldingLogs.length,
      doneCount: weldingAccepted,
      applicable: input.weldingLogs.length > 0,
      screen: 'welding',
    },
    {
      id: 'install-tolerances',
      title: 'Монтаж конструкций в допуске',
      description: 'Записи журнала монтажных работ не должны иметь результата «Не проходит» по отметкам и допускам СП 70.',
      weight: 1,
      totalCount: installTotalChecks,
      doneCount: installTotalChecks - installFailed,
      applicable: installTotalChecks > 0,
      screen: 'install',
    },
    {
      id: 'notices-sent',
      title: 'Извещения отправлены адресату',
      description: 'Извещения о начале, окончании, приостановке и возобновлении работ должны быть отправлены и доставлены.',
      weight: 1,
      totalCount: input.notices.length,
      doneCount: noticesSent,
      applicable: input.notices.length > 0,
      screen: 'notices',
    },
  ];

  const requirements: IdKitRequirement[] = drafts
    .filter(draft => draft.applicable)
    .map(draft => {
      const ratio = draft.totalCount > 0 ? draft.doneCount / draft.totalCount : 0;
      return {
        id: draft.id,
        title: draft.title,
        description: draft.description,
        doneCount: draft.doneCount,
        totalCount: draft.totalCount,
        ratio,
        done: draft.totalCount > 0 && draft.doneCount >= draft.totalCount,
        screen: draft.screen,
      };
    });

  const applicableDrafts = drafts.filter(draft => draft.applicable);
  const weightSum = applicableDrafts.reduce((sum, draft) => sum + draft.weight, 0);
  const weightedSum = applicableDrafts.reduce((sum, draft) => {
    const ratio = draft.totalCount > 0 ? draft.doneCount / draft.totalCount : 0;
    return sum + draft.weight * Math.min(1, Math.max(0, ratio));
  }, 0);
  const readinessPercent = weightSum > 0 ? Math.round((weightedSum / weightSum) * 100) : 0;

  documents.sort((left, right) => (
    ID_KIT_CATEGORY_ORDER.indexOf(left.categoryId) - ID_KIT_CATEGORY_ORDER.indexOf(right.categoryId)
    || right.date.localeCompare(left.date)
    || left.title.localeCompare(right.title, 'ru')
  ));

  blockers.sort((left, right) => (
    (left.severity === right.severity ? 0 : left.severity === 'critical' ? -1 : 1)
    || BLOCKER_CODE_ORDER[left.code] - BLOCKER_CODE_ORDER[right.code]
    || left.title.localeCompare(right.title, 'ru')
  ));

  const criticalCount = blockers.filter(b => b.severity === 'critical').length;
  const warningCount = blockers.length - criticalCount;
  const status: IdKitSummary['status'] = documents.length === 0
    ? 'not-ready'
    : readinessPercent === 100 && blockers.length === 0
      ? 'ready'
      : readinessPercent >= 70
        ? 'almost'
        : 'not-ready';
  const statusLabel = status === 'ready'
    ? 'Комплект готов к сдаче'
    : status === 'almost'
      ? 'Требуется доработка комплекта'
      : 'Комплект не готов к сдаче';

  const summary: IdKitSummary = {
    readinessPercent,
    status,
    statusLabel,
    documentsCount: documents.length,
    pagesEstimate: documents.reduce((sum, doc) => sum + doc.pagesEstimate, 0),
    actsTotal: input.acts.length,
    actsSigned,
    actsUnsigned,
    batchesTotal: input.batches.length,
    batchScansMissing,
    testsTotal: input.testReports.length,
    testsFailed,
    kokkTotal: input.kokkList.length,
    kokkNotPassed,
    openDefects: openDefects.length,
    overdueDefects: overdueDefects.length,
    geoTotal: input.geodeticPoints.length,
    geoFailing: geoFailing.length,
    weldingRework: reworkWelds.length,
    noticesDraft: input.notices.length - noticesSent,
    elementsTotal: elements.length,
    elementsReady: elements.filter(row => row.status === 'ready').length,
    elementsBlocked: elements.filter(row => row.status === 'blocked').length,
    blockersCritical: criticalCount,
    blockersWarning: warningCount,
    requirementsTotal: requirements.length,
    requirementsDone: requirements.filter(req => req.done).length,
  };

  return {
    summary,
    requirements,
    blockers,
    elements,
    documents,
    generatedAt: new Date().toISOString(),
  };
}

const SEVERITY_MARK: Record<IdKitBlockerSeverity, string> = {
  critical: 'КРИТИЧНО',
  warning: 'ВНИМАНИЕ',
};

/** Сводка комплекта ИД в Word (.docx): готовность, блокеры, требования, матрица и реестр. */
export function buildIdKitDocx(
  projectName: string,
  model: IdKitModel,
  participants: ProjectParticipantsTemplate | null,
): Blob {
  const s = model.summary;
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ · ГОСТ Р 70108-2025', align: 'right', small: true },
    { kind: 'title', text: 'Сводка комплекта ИД к сдаче объекта', subtitle: `Объект: ${participants?.objectFullName || projectName}` },
    { kind: 'field', label: 'Застройщик / техн. заказчик', value: participants?.developerOrg || '—' },
    { kind: 'field', label: 'Генподрядчик', value: participants?.contractorOrg || '—' },
    { kind: 'field', label: 'Готовность комплекта', value: `${s.readinessPercent}% · ${s.statusLabel}` },
    { kind: 'field', label: 'Состав тома ИД', value: `${s.documentsCount} док. · ~${s.pagesEstimate} л.` },
    { kind: 'field', label: 'Акты АОСР / АООК', value: `подписано ${s.actsSigned} из ${s.actsTotal}, ждут подписи ${s.actsUnsigned}` },
    { kind: 'field', label: 'Блокеры сдачи', value: `критичных ${s.blockersCritical}, предупреждений ${s.blockersWarning}` },
    { kind: 'heading', text: '1. Что мешает сдаче', level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Важность', 'Что мешает', 'Подробности'],
      colWidthsPct: [6, 14, 32, 48],
      rows: model.blockers.length > 0
        ? model.blockers.map((b, index) => [index + 1, SEVERITY_MARK[b.severity], b.title, b.detail])
        : [['—', '—', 'Блокеров нет — комплект можно передавать заказчику', '—']],
    },
    { kind: 'heading', text: '2. Требования к комплекту', level: 1 },
    {
      kind: 'table',
      headers: ['Требование', 'Выполнено', 'Всего', 'Статус'],
      colWidthsPct: [52, 16, 16, 16],
      rows: model.requirements.map(req => [
        req.title,
        req.doneCount,
        req.totalCount,
        req.done ? 'Выполнено' : 'Не выполнено',
      ]),
    },
    { kind: 'heading', text: '3. Матрица комплектности по элементам', level: 1 },
    {
      kind: 'table',
      headers: ['Элемент', 'АОСР', 'КОКК', 'ЖБР / ВИК', 'Геодезия', 'Испытания', 'Замечания', 'Готовность'],
      colWidthsPct: [30, 9, 9, 10, 10, 10, 10, 12],
      rows: model.elements.length > 0
        ? model.elements.map(row => [
          `${row.elementCode} · ${row.elementName}`,
          row.hasAosrAllSigned ? 'Да' : `Нет (${row.aosrCount})`,
          row.hasKokkPassed ? 'Да' : 'Нет',
          row.hasPourOrWeldingDone ? 'Да' : 'Нет',
          row.hasGeodeticDone ? 'Да' : 'Нет',
          row.testsCount > 0 ? String(row.testsCount) : '—',
          row.openDefectsCount > 0 ? String(row.openDefectsCount) : '0',
          `${row.readinessPct}%`,
        ])
        : [['Элементы проекта не заданы', '—', '—', '—', '—', '—', '—', '—']],
    },
    { kind: 'heading', text: '4. Реестр документов комплекта ИД', level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Раздел', 'Номер и дата', 'Наименование документа', 'Статус', 'Формат'],
      colWidthsPct: [5, 16, 16, 37, 16, 10],
      rows: model.documents.length > 0
        ? model.documents.map((doc, index) => [
          index + 1,
          ID_KIT_CATEGORY_LABELS[doc.categoryId],
          doc.number,
          doc.title,
          doc.statusLabel,
          doc.format,
        ])
        : [['—', '—', '—', 'Документы пока не сформированы', '—', '—']],
    },
    {
      kind: 'signatures',
      items: [
        { role: 'Сдал: Инженер ПТО (подрядчик)', signer: (participants?.repContractor || '').trim() || '____________________', basis: participants?.repContractorBasis || undefined },
        { role: 'Принял: Строительный контроль (заказчик)', signer: (participants?.repDeveloper || '').trim() || '____________________', basis: participants?.repDeveloperBasis || undefined },
      ],
    },
  ];
  return buildDocx({ blocks, landscape: true });
}

/** Сводка комплекта ИД в Excel (.xlsx): сводка, блокеры, требования, матрица и реестр. */
export function buildIdKitXlsx(projectName: string, model: IdKitModel): Blob {
  const s = model.summary;
  const summaryRows: XlsxSheetSpec['rows'] = [
    [{ value: `КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ — ${projectName}`, style: 'banner' }, ''],
    [{ value: 'Показатель', style: 'header' }, { value: 'Значение', style: 'header' }],
    ['Готовность комплекта, %', s.readinessPercent],
    ['Статус', s.statusLabel],
    ['Документов в томе ИД', s.documentsCount],
    ['Ориентировочно листов', s.pagesEstimate],
    ['Акты: подписано / всего', `${s.actsSigned} / ${s.actsTotal}`],
    ['Партии без скана паспорта', s.batchScansMissing],
    ['Протоколы испытаний: не проходят', s.testsFailed],
    ['КОКК: не пройдено', s.kokkNotPassed],
    ['Открытые замечания / просрочено', `${s.openDefects} / ${s.overdueDefects}`],
    ['Геодезия: вне допуска', s.geoFailing],
    ['Сварка: на исправлении', s.weldingRework],
    ['Извещения: черновики', s.noticesDraft],
    ['Элементы: готово / заблокировано / всего', `${s.elementsReady} / ${s.elementsBlocked} / ${s.elementsTotal}`],
    ['Блокеры: критичные / предупреждения', `${s.blockersCritical} / ${s.blockersWarning}`],
    ['Требования: выполнено / всего', `${s.requirementsDone} / ${s.requirementsTotal}`],
  ];
  const blockerRows: XlsxSheetSpec['rows'] = [
    [{ value: 'ЧТО МЕШАЕТ СДАЧЕ КОМПЛЕКТА ИД', style: 'banner' }, null, null, null],
    [
      { value: '№', style: 'header' },
      { value: 'Важность', style: 'header' },
      { value: 'Что мешает', style: 'header' },
      { value: 'Подробности', style: 'header' },
    ],
    ...(model.blockers.length > 0
      ? model.blockers.map((b, index) => [index + 1, SEVERITY_MARK[b.severity], b.title, b.detail])
      : [[1, '—', 'Блокеров нет — комплект можно передавать заказчику', '—']]),
  ];
  const requirementRows: XlsxSheetSpec['rows'] = [
    [{ value: 'ТРЕБОВАНИЯ К КОМПЛЕКТУ ИД', style: 'banner' }, null, null, null, null],
    [
      { value: 'Требование', style: 'header' },
      { value: 'Выполнено', style: 'header' },
      { value: 'Всего', style: 'header' },
      { value: 'Статус', style: 'header' },
      { value: 'Описание', style: 'header' },
    ],
    ...model.requirements.map(req => [
      req.title,
      req.doneCount,
      req.totalCount,
      req.done ? 'Выполнено' : 'Не выполнено',
      req.description,
    ]),
  ];
  const elementRows: XlsxSheetSpec['rows'] = [
    [{ value: 'МАТРИЦА КОМПЛЕКТНОСТИ ПО ЭЛЕМЕНТАМ', style: 'banner' }, null, null, null, null, null, null, null],
    [
      { value: 'Элемент', style: 'header' },
      { value: 'АОСР подписаны', style: 'header' },
      { value: 'КОКК', style: 'header' },
      { value: 'ЖБР / ВИК', style: 'header' },
      { value: 'Геодезия', style: 'header' },
      { value: 'Испытания', style: 'header' },
      { value: 'Замечания', style: 'header' },
      { value: 'Готовность, %', style: 'header' },
    ],
    ...(model.elements.length > 0
      ? model.elements.map(row => [
        `${row.elementCode} · ${row.elementName}`,
        row.hasAosrAllSigned ? 'Да' : `Нет (${row.aosrCount})`,
        row.hasKokkPassed ? 'Да' : 'Нет',
        row.hasPourOrWeldingDone ? 'Да' : 'Нет',
        row.hasGeodeticDone ? 'Да' : 'Нет',
        row.testsCount,
        row.openDefectsCount,
        row.readinessPct,
      ])
      : [['Элементы проекта не заданы', '—', '—', '—', '—', '—', '—', '—']]),
  ];
  const documentRows: XlsxSheetSpec['rows'] = [
    [{ value: `РЕЕСТР ДОКУМЕНТОВ КОМПЛЕКТА ИД — ${projectName}`, style: 'banner' }, null, null, null, null, null],
    [
      { value: '№', style: 'header' },
      { value: 'Раздел', style: 'header' },
      { value: 'Номер и дата', style: 'header' },
      { value: 'Наименование документа', style: 'header' },
      { value: 'Статус', style: 'header' },
      { value: 'Формат', style: 'header' },
    ],
    ...model.documents.map((doc, index) => [
      index + 1,
      ID_KIT_CATEGORY_LABELS[doc.categoryId],
      doc.number,
      doc.title,
      doc.statusLabel,
      doc.format,
    ]),
  ];
  return buildXlsx([
    { name: 'Сводка', colWidths: [44, 46], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 1 }], rows: summaryRows },
    { name: 'Что мешает сдаче', colWidths: [6, 18, 46, 60], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 3 }], rows: blockerRows },
    { name: 'Требования', colWidths: [44, 12, 10, 16, 60], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }], rows: requirementRows },
    { name: 'Матрица элементов', colWidths: [32, 16, 10, 12, 12, 11, 11, 14], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 7 }], rows: elementRows },
    { name: 'Реестр документов', colWidths: [6, 24, 20, 52, 24, 18], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 5 }], rows: documentRows },
  ]);
}

const escHtml = (text: unknown): string => String(text ?? '').replace(/[&<>"]/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!
));

/** Печатная форма A4 (альбомная) сводки комплекта ИД для PDF. */
export function buildIdKitPrintHtml(
  projectName: string,
  model: IdKitModel,
  participants: ProjectParticipantsTemplate | null,
): string {
  const s = model.summary;
  const blockersHtml = model.blockers.length === 0
    ? '<p class="empty">Блокеров нет — комплект можно передавать заказчику.</p>'
    : `<table><thead><tr><th>№</th><th>Важность</th><th>Что мешает</th><th>Подробности</th></tr></thead><tbody>${
      model.blockers.map((b, index) => (
        `<tr><td>${index + 1}</td><td>${escHtml(SEVERITY_MARK[b.severity])}</td><td><b>${escHtml(b.title)}</b></td><td>${escHtml(b.detail)}</td></tr>`
      )).join('')
    }</tbody></table>`;
  const requirementsHtml = `<table><thead><tr><th>Требование</th><th>Выполнено</th><th>Всего</th><th>Статус</th></tr></thead><tbody>${
    model.requirements.map(req => (
      `<tr><td>${escHtml(req.title)}</td><td>${req.doneCount}</td><td>${req.totalCount}</td><td>${req.done ? 'Выполнено' : 'Не выполнено'}</td></tr>`
    )).join('')
  }</tbody></table>`;
  const elementsHtml = model.elements.length === 0
    ? '<p class="empty">Элементы проекта не заданы.</p>'
    : `<table><thead><tr><th>Элемент</th><th>АОСР</th><th>КОКК</th><th>ЖБР / ВИК</th><th>Геодезия</th><th>Испытания</th><th>Замечания</th><th>Готовность</th></tr></thead><tbody>${
      model.elements.map(row => (
        `<tr><td><b>${escHtml(row.elementCode)}</b> · ${escHtml(row.elementName)}</td><td>${row.hasAosrAllSigned ? 'Да' : `Нет (${row.aosrCount})`}</td><td>${row.hasKokkPassed ? 'Да' : 'Нет'}</td><td>${row.hasPourOrWeldingDone ? 'Да' : 'Нет'}</td><td>${row.hasGeodeticDone ? 'Да' : 'Нет'}</td><td>${row.testsCount > 0 ? row.testsCount : '—'}</td><td>${row.openDefectsCount}</td><td>${row.readinessPct}%</td></tr>`
      )).join('')
    }</tbody></table>`;
  const documentsHtml = model.documents.length === 0
    ? '<p class="empty">Документы пока не сформированы.</p>'
    : `<table><thead><tr><th>№</th><th>Раздел</th><th>Номер и дата</th><th>Наименование документа</th><th>Статус</th><th>Формат</th></tr></thead><tbody>${
      model.documents.map((doc, index) => (
        `<tr><td>${index + 1}</td><td>${escHtml(ID_KIT_CATEGORY_LABELS[doc.categoryId])}</td><td>${escHtml(doc.number)}</td><td>${escHtml(doc.title)}</td><td>${escHtml(doc.statusLabel)}</td><td>${escHtml(doc.format)}</td></tr>`
      )).join('')
    }</tbody></table>`;
  const objectName = participants?.objectFullName || projectName;
  const handedBy = (participants?.repContractor || '').trim() || '________________';
  const acceptedBy = (participants?.repDeveloper || '').trim() || '________________';
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Комплект ИД · ${escHtml(objectName)}</title>
<style>body{font-family:Arial,sans-serif;font-size:11.5px;color:#111;margin:18px}h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 6px;border-bottom:1px solid #999;padding-bottom:2px}table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #333;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9}.meta{margin:4px 0 8px;line-height:1.45;color:#333}.empty{font-style:italic;color:#555}.sigs{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:26px}.sig{border-top:1px solid #000;padding-top:4px;font-size:10.5px}.sig b{display:block;font-size:11px}.print-hint{margin-top:12px;font-size:10px;color:#666}@media print{@page{size:A4 landscape;margin:10mm}.print-hint{display:none}}</style>
</head><body>
<h1>КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ К СДАЧЕ</h1>
<div class="meta"><b>Объект:</b> ${escHtml(objectName)}<br><b>Проект:</b> ${escHtml(projectName)} · <b>Готовность:</b> ${s.readinessPercent}% · <b>Статус:</b> ${escHtml(s.statusLabel)}<br><b>Состав тома:</b> ${s.documentsCount} док. · ~${s.pagesEstimate} л. · <b>Акты:</b> подписано ${s.actsSigned} из ${s.actsTotal} · <b>Блокеры:</b> критичных ${s.blockersCritical}, предупреждений ${s.blockersWarning}</div>
<h2>1. Что мешает сдаче</h2>
${blockersHtml}
<h2>2. Требования к комплекту</h2>
${requirementsHtml}
<h2>3. Матрица комплектности по элементам</h2>
${elementsHtml}
<h2>4. Реестр документов комплекта ИД</h2>
${documentsHtml}
<div class="sigs">
  <div class="sig"><b>Сдал: инженер ПТО (подрядчик)</b>${escHtml(handedBy)}<br>подпись, дата</div>
  <div class="sig"><b>Принял: строительный контроль (заказчик)</b>${escHtml(acceptedBy)}<br>подпись, дата</div>
</div>
<div class="print-hint">Сформировано: ${escHtml(new Date(model.generatedAt).toLocaleString('ru-RU'))} · Инженерный офис PRO · Печать / Сохранить в PDF</div>
</body></html>`;
}

function safeFileToken(value: string, fallback: string): string {
  return value.replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '') || fallback;
}

/**
 * Полный ZIP-том комплекта ИД: опись и аудит, акты, паспорта и сертификаты, фотофиксация,
 * протоколы испытаний, журналы монтажа и извещения.
 */
export async function buildIdKitZip(args: {
  projectName: string;
  objectName?: string;
  participants: ProjectParticipantsTemplate | null;
  elements: readonly ConstructionElement[];
  workItems: readonly WorkVolumeItem[];
  acts: readonly ExecutiveActRecord[];
  batches: readonly MaterialBatchRecord[];
  attachments: readonly FieldAttachment[];
  inspections: readonly FieldInspectionRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
  kokkList: readonly KokkInspectionRecord[];
  testReports: readonly TestReportRecord[];
  notices: readonly ConstructionNoticeRecord[];
  installLogs: readonly InstallLogEntry[];
  docTemplate?: CustomerDocTemplate | null;
}): Promise<Blob> {
  const batchScanOwnerIds = [...new Set(
    args.attachments.filter(att => att.ownerKind === 'batch').map(att => att.ownerId),
  )];
  const model = buildIdKit({
    elements: args.elements,
    workItems: args.workItems,
    acts: args.acts,
    batches: args.batches,
    batchScanOwnerIds,
    inspections: args.inspections,
    geodeticPoints: args.geodeticPoints,
    pourLogs: args.pourLogs,
    weldingLogs: args.weldingLogs,
    kokkList: args.kokkList,
    testReports: args.testReports,
    notices: args.notices,
    installLogs: args.installLogs,
  });

  const entries: Array<{ path: string; data: Uint8Array }> = [
    {
      path: '01_Опись_и_аудит/Комплект_ИД.docx',
      data: new Uint8Array(await buildIdKitDocx(args.projectName, model, args.participants).arrayBuffer()),
    },
    {
      path: '01_Опись_и_аудит/Комплект_ИД.xlsx',
      data: new Uint8Array(await buildIdKitXlsx(args.projectName, model).arrayBuffer()),
    },
    {
      path: '01_Опись_и_аудит/Аудит_комплектности.txt',
      data: utf8.encode(
        model.summary.readinessPercent === 100 && model.blockers.length === 0
          ? 'Комплект готов к сдаче на 100%.'
          : [
            `Готовность комплекта: ${model.summary.readinessPercent}% (${model.summary.statusLabel}).`,
            ...model.blockers.map((b, index) => `${index + 1}. [${SEVERITY_MARK[b.severity]}] ${b.title} — ${b.detail}`),
          ].join('\n'),
      ),
    },
  ];

  const inventory = buildGost70108Inventory({
    acts: args.acts,
    kokkList: args.kokkList,
    batches: args.batches,
    pourLogs: args.pourLogs,
    geodeticPoints: args.geodeticPoints,
    weldingLogs: args.weldingLogs,
    workItems: args.workItems,
  });
  if (inventory.length > 0) {
    entries.push({
      path: '01_Опись_и_аудит/Опись_ИД_ГОСТ70108.docx',
      data: new Uint8Array(await buildGost70108InventoryDocx(args.projectName, inventory).arrayBuffer()),
    });
  }

  for (const act of args.acts) {
    const safeNum = safeFileToken(act.actNumber, act.id.slice(0, 6));
    const actAttachments = args.attachments.filter(att => act.attachmentIds.includes(att.id));
    entries.push({
      path: `02_Акты_АОСР/${act.templateId}-N${safeNum}.docx`,
      data: new Uint8Array(await buildActDocx(act, actAttachments, args.docTemplate).arrayBuffer()),
    });
    entries.push({
      path: `02_Акты_АОСР/${act.templateId}-N${safeNum}.xlsx`,
      data: new Uint8Array(await buildActXlsx(act, {
        materialsList: args.batches.filter(b => !act.elementId || b.elementId === act.elementId),
        geodeticList: args.geodeticPoints.filter(g => !act.elementId || g.elementId === act.elementId),
        docTemplate: args.docTemplate,
      }).arrayBuffer()),
    });
  }

  for (const att of args.attachments) {
    const bytes = base64ToBytes(att.dataBase64);
    if (att.ownerKind === 'batch' || att.ownerKind === 'act') {
      entries.push({ path: `03_Паспорта_и_сертификаты/${att.id.slice(0, 6)}_${att.fileName}`, data: bytes });
    } else if (att.ownerKind === 'scheme') {
      entries.push({ path: `05_Схемы/${att.fileName}`, data: bytes });
    } else if (att.ownerKind !== 'drawing' && att.ownerKind !== 'plan') {
      entries.push({ path: `04_Фотофиксация/${att.id.slice(0, 6)}_${att.fileName}`, data: bytes });
    }
  }

  for (const report of args.testReports) {
    const evaluation = evaluateTestReport({ record: report, allReports: args.testReports, acts: args.acts });
    const linkedActs = resolveLinkedActs(report, args.acts);
    const safeNum = safeFileToken(report.protocolNumber, report.id.slice(0, 6));
    entries.push({
      path: `05_Протоколы_испытаний/Протокол_N${safeNum}.docx`,
      data: new Uint8Array(await buildTestReportDocx({
        record: report,
        evaluation,
        linkedActs,
        participants: args.participants,
        docTemplate: args.docTemplate,
      }).arrayBuffer()),
    });
  }

  if (args.installLogs.length > 0) {
    entries.push({
      path: '06_Журналы_и_схемы/Журнал_монтажных_работ.docx',
      data: new Uint8Array(await buildInstallLogDocx({
        projectName: args.projectName,
        objectName: args.objectName || args.participants?.objectFullName || args.projectName,
        entries: args.installLogs,
        geodeticPoints: args.geodeticPoints,
        participants: args.participants,
      }).arrayBuffer()),
    });
  }

  for (const notice of args.notices) {
    const safeNum = safeFileToken(notice.number, notice.id.slice(0, 6));
    entries.push({
      path: `06_Журналы_и_схемы/Извещение_N${safeNum}.docx`,
      data: new Uint8Array(await buildNoticeDocx(notice).arrayBuffer()),
    });
  }

  const zipBytes = createZip(entries);
  return new Blob([zipBytes], { type: 'application/zip' });
}

/** Короткая подпись категории с количеством для фильтров реестра. */
export function countIdKitDocumentsByCategory(documents: readonly IdKitDocument[]): Record<IdKitCategoryId, number> {
  const counts: Record<IdKitCategoryId, number> = {
    acts: 0, batches: 0, tests: 0, kokk: 0, geodetic: 0, pours: 0, welding: 0, install: 0, notices: 0,
  };
  for (const doc of documents) counts[doc.categoryId] += 1;
  return counts;
}
