import {
  INSPECTION_STATUS_LABELS,
  type FieldInspectionRecord,
  type WeldingLogEntry,
  type WorkVolumeItem,
} from './model';
import { evaluateConcreteMaturity, type ConcretePourLog } from './concreteMaturity';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import {
  evaluateInstallLogEntry,
  INSTALL_KIND_LABELS,
  INSTALL_KIND_SHORT_LABELS,
  type InstallLogEntry,
} from './installLog';
import {
  NOTICE_KIND_LABELS,
  NOTICE_STATUS_LABELS,
  type ConstructionNoticeRecord,
} from './notices';
import {
  evaluateTestReport,
  TEST_REPORT_KIND_LABELS,
  type TestReportRecord,
} from './testReports';
import type { WorkAcceptanceEntry } from './workLogs';
import type { ProjectParticipantsTemplate } from './acts';
import {
  customerRequisiteFields,
  resolveDocTemplate,
  splitWordingParagraphs,
  type CustomerDocTemplate,
} from './docTemplates';
import type { ProjectSearchKind } from '../search/projectSearch';
import { summarizeWorkSchedule } from './operations';
import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import { emptyPprSections, type PprDocumentRecord } from './ppr';

const fmtQty = (value: number, digits = 2): string => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

const datePart = (value: string | null | undefined): string => (value ?? '').slice(0, 10);
const onDate = (value: string | null | undefined, date: string): boolean => datePart(value) === date;
const onOrBefore = (value: string | null | undefined, date: string): boolean => {
  const day = datePart(value);
  return day.length > 0 && day <= date;
};

function shortText(text: string, max = 110): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function escHtml(text: string): string {
  return text.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
}

export interface ShiftReportRef {
  kind: ProjectSearchKind;
  id: string;
}

export interface ShiftReportItem {
  id: string;
  title: string;
  detail: string;
  focus?: ShiftReportRef;
}

export interface ShiftReportSection {
  id:
    | 'works'
    | 'acceptances'
    | 'pours'
    | 'inspections'
    | 'tests'
    | 'geodetic'
    | 'notices'
    | 'welding'
    | 'install';
  title: string;
  dayLabel: string;
  totalLabel: string;
  items: ShiftReportItem[];
  emptyText: string;
}

export interface ShiftReportSummaryRow {
  label: string;
  day: string;
  total: string;
}

export interface ShiftReportSummary {
  worksDoneToday: number;
  worksTotalWithProgress: number;
  workProgressPercent: number;
  acceptancesToday: number;
  acceptancesTotal: number;
  poursToday: number;
  pourVolumeTodayM3: number;
  poursTotal: number;
  pourVolumeTotalM3: number;
  defectsIssuedToday: number;
  defectsClosedToday: number;
  defectsOverdue: number;
  defectsOpen: number;
  defectsTotal: number;
  testReportsToday: number;
  testReportsTotal: number;
  geodeticToday: number;
  geodeticTotal: number;
  noticesToday: number;
  noticesTotal: number;
  weldingToday: number;
  weldingTotal: number;
  installToday: number;
  installTotal: number;
}

export interface ShiftReportData {
  projectId: string;
  projectName: string;
  objectName: string;
  objectAddress: string;
  date: string;
  title: string;
  generatedAt: string;
  foremanName: string;
  supervisorName: string;
  summary: ShiftReportSummary;
  summaryRows: ShiftReportSummaryRow[];
  sections: ShiftReportSection[];
}

export interface ShiftReportInput {
  projectId: string;
  projectName: string;
  objectName?: string;
  objectAddress?: string;
  date: string;
  workItems: readonly WorkVolumeItem[];
  acceptances: readonly WorkAcceptanceEntry[];
  pourLogs: readonly ConcretePourLog[];
  inspections: readonly FieldInspectionRecord[];
  testReports: readonly TestReportRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  notices: readonly ConstructionNoticeRecord[];
  weldingLogs: readonly WeldingLogEntry[];
  installLogs: readonly InstallLogEntry[];
  foremanName?: string;
  supervisorName?: string;
  participants?: ProjectParticipantsTemplate | null;
  generatedAt?: string;
}

const EMPTY_SECTION_TEXT = 'Нет записей за выбранную смену.';

/** Собирает отчёт прораба за выбранную дату и итоги «за смену / нарастающим итогом». */
export function buildShiftReport(args: ShiftReportInput): ShiftReportData {
  const date = datePart(args.date) || new Date().toISOString().slice(0, 10);
  const projectId = args.projectId;
  const participants = args.participants ?? null;
  const projectName = args.projectName?.trim() || 'Проект';
  const objectName = args.objectName?.trim() || participants?.objectFullName?.trim() || projectName;
  const objectAddress = args.objectAddress?.trim() || '';
  const foremanName = (args.foremanName ?? participants?.repContractor ?? '').trim();
  const supervisorName = (args.supervisorName ?? participants?.repContractorQuality ?? participants?.repDeveloper ?? '').trim();

  const workItems = args.workItems.filter(item => item.projectId === projectId);
  const acceptances = args.acceptances.filter(item => item.projectId === projectId);
  const pourLogs = args.pourLogs.filter(item => item.projectId === projectId);
  const defects = args.inspections.filter(item => item.projectId === projectId && item.kind === 'defect');
  const testReports = args.testReports.filter(item => item.projectId === projectId);
  const geodeticPoints = args.geodeticPoints.filter(item => item.projectId === projectId);
  const notices = args.notices.filter(item => item.projectId === projectId);
  const weldingLogs = args.weldingLogs.filter(item => item.projectId === projectId);
  const installLogs = args.installLogs.filter(item => item.projectId === projectId);

  // --- Выполненные работы ВОР ---
  const acceptedByItem = new Map<string, number>();
  for (const entry of acceptances) {
    acceptedByItem.set(entry.workItemId, (acceptedByItem.get(entry.workItemId) ?? 0) + (Number.isFinite(entry.quantity) ? entry.quantity : 0));
  }
  const worksToday = workItems
    .filter(item => item.completedQuantity > 0 && onDate(item.updatedAt, date))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const worksCumulative = workItems.filter(item => item.completedQuantity > 0 && onOrBefore(item.createdAt, date));
  const workProgress = Math.round(summarizeWorkSchedule(worksCumulative).averageVolumeProgressPercent * 10) / 10;
  const workItemsById = new Map(workItems.map(item => [item.id, item]));
  const worksSection: ShiftReportSection = {
    id: 'works',
    title: 'Выполненные работы (ВОР)',
    dayLabel: `За смену: ${worksToday.length}`,
    totalLabel: `Нарастающим итогом: ${worksCumulative.length} поз. · выполнение ${fmtQty(workProgress, 1)}%`,
    emptyText: EMPTY_SECTION_TEXT,
    items: worksToday.map(item => {
      const pct = item.plannedQuantity > 0 ? Math.min(999, (item.completedQuantity / item.plannedQuantity) * 100) : 0;
      const accepted = acceptedByItem.get(item.id) ?? 0;
      return {
        id: item.id,
        title: `${item.code} · ${item.name}`,
        detail: `Выполнено ${fmtQty(item.completedQuantity)} из ${fmtQty(item.plannedQuantity)} ${item.unitLabel} (${fmtQty(pct, 0)}%) · принято КС-6а: ${fmtQty(accepted)} ${item.unitLabel}`,
        focus: { kind: 'workItem', id: item.id },
      };
    }),
  };

  // --- Приёмки КС-6а ---
  const acceptancesToday = acceptances
    .filter(entry => entry.acceptedDate === date)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const acceptancesCumulative = acceptances.filter(entry => onOrBefore(entry.acceptedDate, date));
  const acceptancesSection: ShiftReportSection = {
    id: 'acceptances',
    title: 'Приёмки КС-6а',
    dayLabel: `За смену: ${acceptancesToday.length}`,
    totalLabel: `Нарастающим итогом: ${acceptancesCumulative.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: acceptancesToday.map(entry => {
      const item = workItemsById.get(entry.workItemId);
      return {
        id: entry.id,
        title: item ? `${item.code} · ${item.name}` : `Позиция ${entry.workItemId}`,
        detail: `Принято ${fmtQty(entry.quantity)} ${item?.unitLabel ?? ''} · ${entry.actRef || 'основание не указано'} · ${entry.performer || 'исполнитель не указан'}${entry.note ? ` · ${shortText(entry.note, 70)}` : ''}`,
        focus: item ? { kind: 'workItem', id: item.id } : undefined,
      };
    }),
  };

  // --- Заливки и прогрев бетона ---
  const poursToday = pourLogs
    .filter(log => log.pourDate === date)
    .sort((a, b) => b.pourDate.localeCompare(a.pourDate));
  const poursCumulative = pourLogs.filter(log => onOrBefore(log.pourDate, date));
  const pourVolumeToday = poursToday.reduce((sum, log) => sum + (Number.isFinite(log.volumeM3) ? log.volumeM3 : 0), 0);
  const pourVolumeTotal = poursCumulative.reduce((sum, log) => sum + (Number.isFinite(log.volumeM3) ? log.volumeM3 : 0), 0);
  const poursSection: ShiftReportSection = {
    id: 'pours',
    title: 'Заливки и прогрев бетона',
    dayLabel: `За смену: ${poursToday.length} · ${fmtQty(pourVolumeToday, 1)} м³`,
    totalLabel: `Нарастающим итогом: ${poursCumulative.length} · ${fmtQty(pourVolumeTotal, 1)} м³`,
    emptyText: EMPTY_SECTION_TEXT,
    items: poursToday.map(log => {
      const ev = evaluateConcreteMaturity(log);
      const latestReading = log.readings.reduce<ConcretePourLog['readings'][number] | null>(
        (latest, reading) => (!latest || reading.hoursFromPour >= latest.hoursFromPour ? reading : latest),
        null,
      );
      return {
        id: log.id,
        title: `Карта прогрева · ${log.structureName}`,
        detail: `${log.pourDate} · ${log.concreteClass} · ${fmtQty(log.volumeM3, 1)} м³ · замеров: ${log.readings.length}`
          + `${latestReading ? ` · посл. T ${fmtQty(latestReading.tempC, 1)} °C (${fmtQty(latestReading.hoursFromPour, 1)} ч)` : ''}`
          + ` · зрелость ~${fmtQty(ev.estimatedPercentR28, 0)}% R28 (цель ${log.targetStrengthPercent}%)`
          + ` · ${ev.targetReached ? 'цель набрана' : 'набор прочности'}`,
        focus: { kind: 'pourLog', id: log.id },
      };
    }),
  };

  // --- Замечания: выдано / закрыто / просрочено ---
  const defectsCumulative = defects.filter(item => onOrBefore(item.createdAt, date));
  const defectsIssuedToday = defectsCumulative.filter(item => onDate(item.createdAt, date));
  const defectsClosedToday = defectsCumulative.filter(item => (
    (item.status === 'resolved' || item.status === 'verified') && onDate(item.updatedAt, date)
  ));
  const defectsOverdue = defectsCumulative.filter(item => (
    (item.status === 'open' || item.status === 'in_progress') && Boolean(item.dueDate) && (item.dueDate as string) < date
  ));
  const defectsOpen = defectsCumulative.filter(item => item.status === 'open' || item.status === 'in_progress');
  const defectEntries = new Map<string, { record: FieldInspectionRecord; reasons: string[] }>();
  const addDefect = (record: FieldInspectionRecord, reason: string) => {
    const existing = defectEntries.get(record.id);
    if (existing) {
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
    } else {
      defectEntries.set(record.id, { record, reasons: [reason] });
    }
  };
  for (const record of defectsIssuedToday) addDefect(record, 'выдано');
  for (const record of defectsClosedToday) addDefect(record, 'закрыто');
  for (const record of defectsOverdue) addDefect(record, 'просрочено');
  const inspectionsSection: ShiftReportSection = {
    id: 'inspections',
    title: 'Замечания стройконтроля',
    dayLabel: `Выдано: ${defectsIssuedToday.length} · закрыто: ${defectsClosedToday.length} · просрочено: ${defectsOverdue.length}`,
    totalLabel: `Нарастающим итогом: ${defectsCumulative.length} · открыто: ${defectsOpen.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: Array.from(defectEntries.values())
      .sort((a, b) => b.record.updatedAt.localeCompare(a.record.updatedAt))
      .map(({ record, reasons }) => ({
        id: record.id,
        title: record.title,
        detail: `${reasons.join(' · ')} · ${INSPECTION_STATUS_LABELS[record.status]} · ${record.locationAxis || 'зона не указана'} · ${record.responsible || 'ответственный не задан'}${record.dueDate ? ` · срок ${record.dueDate}` : ''}`,
        focus: { kind: 'inspection', id: record.id },
      })),
  };

  // --- Протоколы испытаний ---
  const testsToday = testReports
    .filter(record => onDate(record.protocolDate, date))
    .sort((a, b) => b.protocolDate.localeCompare(a.protocolDate));
  const testsCumulative = testReports.filter(record => onOrBefore(record.protocolDate, date));
  const testsSection: ShiftReportSection = {
    id: 'tests',
    title: 'Протоколы испытаний',
    dayLabel: `За смену: ${testsToday.length}`,
    totalLabel: `Нарастающим итогом: ${testsCumulative.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: testsToday.map(record => {
      const evaluation = evaluateTestReport({ record, allReports: testReports });
      return {
        id: record.id,
        title: `Протокол № ${record.protocolNumber} · ${TEST_REPORT_KIND_LABELS[record.kind] ?? record.kind}`,
        detail: `${record.protocolDate} · ${record.locationAxis || record.objectName || 'объект не указан'} · ${evaluation.verdictLabel}: ${shortText(evaluation.headline || record.conclusion || 'заключение не заполнено', 90)}`,
        focus: { kind: 'testReport', id: record.id },
      };
    }),
  };

  // --- Геодезические замеры ---
  const geodeticToday = geodeticPoints
    .filter(point => onDate(point.measuredDate, date))
    .sort((a, b) => b.measuredDate.localeCompare(a.measuredDate));
  const geodeticCumulative = geodeticPoints.filter(point => onOrBefore(point.measuredDate, date));
  const geodeticSection: ShiftReportSection = {
    id: 'geodetic',
    title: 'Геодезические замеры',
    dayLabel: `За смену: ${geodeticToday.length}`,
    totalLabel: `Нарастающим итогом: ${geodeticCumulative.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: geodeticToday.map(point => {
      const ev = evaluateGeodeticPoint(point);
      return {
        id: point.id,
        title: `Ось ${point.axisLabel || '—'}`,
        detail: `${point.measuredDate} · ΔX ${fmtQty(point.dxMm, 1)} мм, ΔY ${fmtQty(point.dyMm, 1)} мм, ΔH ${fmtQty(point.dhMm, 1)} мм · `
          + `${ev.passes ? 'в допуске' : 'превышение допуска'} (план ${fmtQty(ev.radialPlanMm, 1)} / ${fmtQty(point.allowedPlanMm, 1)} мм, высота / ${fmtQty(point.allowedElevMm, 1)} мм)`,
        focus: { kind: 'geodetic', id: point.id },
      };
    }),
  };

  // --- Извещения ---
  const noticesToday = notices
    .filter(record => onDate(record.noticeDate, date))
    .sort((a, b) => b.noticeDate.localeCompare(a.noticeDate));
  const noticesCumulative = notices.filter(record => onOrBefore(record.noticeDate, date));
  const noticesSection: ShiftReportSection = {
    id: 'notices',
    title: 'Извещения и уведомления',
    dayLabel: `За смену: ${noticesToday.length}`,
    totalLabel: `Нарастающим итогом: ${noticesCumulative.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: noticesToday.map(record => ({
      id: record.id,
      title: `${NOTICE_KIND_LABELS[record.kind] ?? record.kind} № ${record.number}`,
      detail: `${record.noticeDate} · ${record.addresseeOrg || 'адресат не указан'} · ${NOTICE_STATUS_LABELS[record.status] ?? record.status}${record.workScope ? ` · ${shortText(record.workScope, 80)}` : ''}`,
      focus: { kind: 'notice', id: record.id },
    })),
  };

  // --- Журнал сварки ---
  const weldingToday = weldingLogs
    .filter(entry => onDate(entry.weldDate, date))
    .sort((a, b) => b.weldDate.localeCompare(a.weldDate));
  const weldingCumulative = weldingLogs.filter(entry => onOrBefore(entry.weldDate, date));
  const weldingSection: ShiftReportSection = {
    id: 'welding',
    title: 'Журнал сварочных работ',
    dayLabel: `За смену: ${weldingToday.length}`,
    totalLabel: `Нарастающим итогом: ${weldingCumulative.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: weldingToday.map(entry => ({
      id: entry.id,
      title: `Стык · ${entry.jointLocation || 'место не указано'}`,
      detail: `${entry.weldDate} · ${entry.steelGrade} · ${entry.electrodeOrWire} · ${entry.welderStamp || 'клеймо не указано'} · ${entry.inspectionMethod} · ${entry.result === 'accepted' ? 'годен' : 'требует исправления'}`,
      focus: { kind: 'welding', id: entry.id },
    })),
  };

  // --- Журнал монтажа ---
  const installToday = installLogs
    .filter(entry => onDate(entry.installDate, date))
    .sort((a, b) => b.installDate.localeCompare(a.installDate));
  const installCumulative = installLogs.filter(entry => onOrBefore(entry.installDate, date));
  const installSection: ShiftReportSection = {
    id: 'install',
    title: 'Журнал монтажных работ',
    dayLabel: `За смену: ${installToday.length}`,
    totalLabel: `Нарастающим итогом: ${installCumulative.length}`,
    emptyText: EMPTY_SECTION_TEXT,
    items: installToday.map(entry => {
      const ev = evaluateInstallLogEntry({ entry, geodeticPoints });
      return {
        id: entry.id,
        title: `Монтаж · ${entry.elementMark || INSTALL_KIND_SHORT_LABELS[entry.kind] || entry.kind}`,
        detail: `${entry.installDate} · ${INSTALL_KIND_LABELS[entry.kind] ?? entry.kind} · ${entry.locationAxis || 'место не указано'} · ${ev.verdictLabel}: ${shortText(ev.headline, 80)}`,
        focus: { kind: 'install', id: entry.id },
      };
    }),
  };

  const summary: ShiftReportSummary = {
    worksDoneToday: worksToday.length,
    worksTotalWithProgress: worksCumulative.length,
    workProgressPercent: workProgress,
    acceptancesToday: acceptancesToday.length,
    acceptancesTotal: acceptancesCumulative.length,
    poursToday: poursToday.length,
    pourVolumeTodayM3: Math.round(pourVolumeToday * 1000) / 1000,
    poursTotal: poursCumulative.length,
    pourVolumeTotalM3: Math.round(pourVolumeTotal * 1000) / 1000,
    defectsIssuedToday: defectsIssuedToday.length,
    defectsClosedToday: defectsClosedToday.length,
    defectsOverdue: defectsOverdue.length,
    defectsOpen: defectsOpen.length,
    defectsTotal: defectsCumulative.length,
    testReportsToday: testsToday.length,
    testReportsTotal: testsCumulative.length,
    geodeticToday: geodeticToday.length,
    geodeticTotal: geodeticCumulative.length,
    noticesToday: noticesToday.length,
    noticesTotal: noticesCumulative.length,
    weldingToday: weldingToday.length,
    weldingTotal: weldingCumulative.length,
    installToday: installToday.length,
    installTotal: installCumulative.length,
  };

  const summaryRows: ShiftReportSummaryRow[] = [
    {
      label: 'Выполненные работы (ВОР)',
      day: String(summary.worksDoneToday),
      total: `${summary.worksTotalWithProgress} поз. · ${fmtQty(summary.workProgressPercent, 1)}%`,
    },
    { label: 'Приёмки КС-6а', day: String(summary.acceptancesToday), total: String(summary.acceptancesTotal) },
    {
      label: 'Заливки и прогрев бетона',
      day: `${summary.poursToday} · ${fmtQty(summary.pourVolumeTodayM3, 1)} м³`,
      total: `${summary.poursTotal} · ${fmtQty(summary.pourVolumeTotalM3, 1)} м³`,
    },
    {
      label: 'Замечания стройконтроля',
      day: `выдано ${summary.defectsIssuedToday}, закрыто ${summary.defectsClosedToday}, просрочено ${summary.defectsOverdue}`,
      total: `всего ${summary.defectsTotal}, открыто ${summary.defectsOpen}`,
    },
    { label: 'Протоколы испытаний', day: String(summary.testReportsToday), total: String(summary.testReportsTotal) },
    { label: 'Геодезические замеры', day: String(summary.geodeticToday), total: String(summary.geodeticTotal) },
    { label: 'Извещения и уведомления', day: String(summary.noticesToday), total: String(summary.noticesTotal) },
    { label: 'Журнал сварочных работ', day: String(summary.weldingToday), total: String(summary.weldingTotal) },
    { label: 'Журнал монтажных работ', day: String(summary.installToday), total: String(summary.installTotal) },
  ];

  const sections: ShiftReportSection[] = [
    worksSection,
    acceptancesSection,
    poursSection,
    inspectionsSection,
    testsSection,
    geodeticSection,
    noticesSection,
    weldingSection,
    installSection,
  ];

  return {
    projectId,
    projectName,
    objectName,
    objectAddress,
    date,
    title: `Отчёт за смену · ${objectName} · ${date}`,
    generatedAt: args.generatedAt ?? new Date().toISOString(),
    foremanName,
    supervisorName,
    summary,
    summaryRows,
    sections,
  };
}

export interface ShiftReportRecord {
  id: string;
  projectId: string;
  date: string;
  title: string;
  report: ShiftReportData;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

/** Упаковывает отчёт за смену в запись документа (хранится в реестре документов ПТО). */
export function createShiftReportDocument(args: {
  report: ShiftReportData;
  existing?: PprDocumentRecord | null;
}): PprDocumentRecord {
  const now = new Date().toISOString();
  const previous = args.existing?.shiftReport ?? null;
  const shiftReport: ShiftReportRecord = {
    id: args.existing?.id ?? globalThis.crypto.randomUUID(),
    projectId: args.report.projectId,
    date: args.report.date,
    title: args.report.title,
    report: args.report,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
    revision: previous ? previous.revision + 1 : 1,
  };
  return {
    id: shiftReport.id,
    projectId: args.report.projectId,
    kind: 'shift-report',
    title: shiftReport.title,
    workKindName: args.report.date,
    ttkTemplateId: '',
    ttkTemplateIds: [],
    sections: args.existing?.sections ?? emptyPprSections(),
    shiftReport,
    createdAt: args.existing?.createdAt ?? now,
    updatedAt: now,
    revision: args.existing ? args.existing.revision + 1 : 1,
  };
}

/** Отчёт за смену в Word (.docx): итоги, разделы за день и подписи. */
export function buildShiftReportDocx(report: ShiftReportData, docTemplate?: CustomerDocTemplate | null): Blob {
  const docTpl = resolveDocTemplate(docTemplate);
  const reqFields = docTpl.fields.shiftCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const shiftWording = splitWordingParagraphs(docTpl.shiftWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const blocks: DocxBlock[] = [
    ...(docTpl.headerNote
      ? [{ kind: 'paragraph' as const, text: docTpl.headerNote, align: 'center' as const, bold: true, small: true }]
      : []),
    { kind: 'paragraph', text: 'ОТЧЁТ ПРОРАБА ЗА СМЕНУ · ОПЕРАТИВНЫЙ КОНТРОЛЬ', align: 'right', small: true },
    { kind: 'title', text: 'Отчёт за смену', subtitle: `${report.objectName} · ${report.date}` },
    { kind: 'field', label: 'Проект', value: report.projectName || '—' },
    { kind: 'field', label: 'Объект', value: report.objectName || '—' },
  ];
  if (report.objectAddress) blocks.push({ kind: 'field', label: 'Адрес объекта', value: report.objectAddress });
  for (const req of reqFields) blocks.push({ kind: 'field', label: req.label, value: req.value });
  blocks.push({ kind: 'field', label: 'Дата смены', value: report.date });
  blocks.push({ kind: 'field', label: 'Производитель работ (прораб)', value: report.foremanName || '________________' });
  blocks.push({ kind: 'field', label: 'Стройконтроль', value: report.supervisorName || '________________' });

  blocks.push({ kind: 'heading', text: '1. Итоги за смену и нарастающим итогом', level: 1 });
  blocks.push({
    kind: 'table',
    headers: ['Вид записей', 'За смену', 'Нарастающим итогом'],
    colWidthsPct: [36, 32, 32],
    rows: report.summaryRows.map(row => [row.label, row.day, row.total]),
  });

  report.sections.forEach((section, index) => {
    blocks.push({ kind: 'heading', text: `${index + 2}. ${section.title}`, level: 1 });
    blocks.push({ kind: 'paragraph', text: `${section.dayLabel} · ${section.totalLabel}` });
    if (section.items.length === 0) {
      blocks.push({ kind: 'paragraph', text: section.emptyText, italic: true });
      return;
    }
    blocks.push({
      kind: 'table',
      headers: ['№', 'Запись', 'Подробности'],
      colWidthsPct: [6, 34, 60],
      rows: section.items.map((item, itemIndex) => [itemIndex + 1, item.title, item.detail]),
    });
  });

  if (shiftWording.length > 0) {
    blocks.push({ kind: 'heading', text: `${report.sections.length + 2}. Дополнительные требования заказчика`, level: 1 });
    for (const line of shiftWording) blocks.push({ kind: 'paragraph', text: line });
  }

  if (signingOrder.length > 0) {
    blocks.push({ kind: 'heading', text: 'Порядок подписания и согласования', level: 1 });
    for (const line of signingOrder) blocks.push({ kind: 'paragraph', text: line });
  }

  if (docTpl.fields.shiftSignatures) {
    blocks.push({
      kind: 'signatures',
      items: [
        { role: 'Производитель работ (прораб)', signer: report.foremanName || '________________', basis: `подпись, дата ${report.date}` },
        { role: 'Стройконтроль', signer: report.supervisorName || '________________', basis: `подпись, дата ${report.date}` },
      ],
    });
  }
  blocks.push({ kind: 'paragraph', text: `Сформировано: ${new Date(report.generatedAt).toLocaleString('ru-RU')} · Инженерный офис PRO`, align: 'right', small: true });
  return buildDocx({ blocks });
}

/** Печатная форма A4 отчёта за смену. */
export function buildShiftReportPrintHtml(report: ShiftReportData, docTemplate?: CustomerDocTemplate | null): string {
  const docTpl = resolveDocTemplate(docTemplate);
  const reqFields = docTpl.fields.shiftCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const shiftWording = splitWordingParagraphs(docTpl.shiftWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const headerNoteHtml = docTpl.headerNote
    ? `<p style="text-align:center;font-weight:700;font-size:12px;margin:0 0 6px">${escHtml(docTpl.headerNote)}</p>`
    : '';
  const reqFieldsHtml = reqFields.length > 0
    ? `<br>${reqFields.map(req => `<b>${escHtml(req.label)}:</b> ${escHtml(req.value)}`).join('<br>')}`
    : '';
  const wordingHtml = shiftWording.length > 0
    ? `<h2>Дополнительные требования заказчика</h2>${shiftWording.map(line => `<p>${escHtml(line)}</p>`).join('')}`
    : '';
  const signingOrderHtml = signingOrder.length > 0
    ? `<h2>Порядок подписания и согласования</h2>${signingOrder.map(line => `<p>${escHtml(line)}</p>`).join('')}`
    : '';
  const signaturesHtml = docTpl.fields.shiftSignatures
    ? `<div class="sigs">
  <div class="sig"><b>Производитель работ (прораб)</b>${escHtml(report.foremanName || '________________')}<br>подпись, дата ${escHtml(report.date)}</div>
  <div class="sig"><b>Стройконтроль</b>${escHtml(report.supervisorName || '________________')}<br>подпись, дата ${escHtml(report.date)}</div>
</div>`
    : '';
  const summaryRows = report.summaryRows.map(row => (
    `<tr><td>${escHtml(row.label)}</td><td>${escHtml(row.day)}</td><td>${escHtml(row.total)}</td></tr>`
  )).join('');
  const sectionsHtml = report.sections.map((section, index) => {
    const rows = section.items.length === 0
      ? `<p class="empty">${escHtml(section.emptyText)}</p>`
      : `<table><thead><tr><th>№</th><th>Запись</th><th>Подробности</th></tr></thead><tbody>${
        section.items.map((item, itemIndex) => (
          `<tr><td>${itemIndex + 1}</td><td><b>${escHtml(item.title)}</b></td><td>${escHtml(item.detail)}</td></tr>`
        )).join('')
      }</tbody></table>`;
    return `<h2>${index + 2}. ${escHtml(section.title)}</h2><p class="meta">${escHtml(section.dayLabel)} · ${escHtml(section.totalLabel)}</p>${rows}`;
  }).join('');
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Отчёт за смену · ${escHtml(report.objectName)} · ${escHtml(report.date)}</title>
<style>body{font-family:Arial,sans-serif;font-size:11.5px;color:#111;margin:18px}h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 6px;border-bottom:1px solid #999;padding-bottom:2px}table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #333;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9}.meta{margin:4px 0 8px;line-height:1.45;color:#333}.empty{font-style:italic;color:#555}.sigs{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:26px}.sig{border-top:1px solid #000;padding-top:4px;font-size:10.5px}.sig b{display:block;font-size:11px}.print-hint{margin-top:12px;font-size:10px;color:#666}@media print{@page{size:A4;margin:12mm}.print-hint{display:none}}</style>
</head><body>
${headerNoteHtml}
<h1>ОТЧЁТ ПРОРАБА ЗА СМЕНУ</h1>
<div class="meta"><b>Объект:</b> ${escHtml(report.objectName)}${report.objectAddress ? `, ${escHtml(report.objectAddress)}` : ''}<br><b>Проект:</b> ${escHtml(report.projectName)} · <b>Дата смены:</b> ${escHtml(report.date)}<br><b>Прораб:</b> ${escHtml(report.foremanName || '________________')} · <b>Стройконтроль:</b> ${escHtml(report.supervisorName || '________________')}${reqFieldsHtml}</div>
<h2>1. Итоги за смену и нарастающим итогом</h2>
<table><thead><tr><th>Вид записей</th><th>За смену</th><th>Нарастающим итогом</th></tr></thead><tbody>${summaryRows}</tbody></table>
${sectionsHtml}
${wordingHtml}
${signingOrderHtml}
${signaturesHtml}
<div class="print-hint">Сформировано: ${escHtml(new Date(report.generatedAt).toLocaleString('ru-RU'))} · Инженерный офис PRO · Печать / Сохранить в PDF</div>
</body></html>`;
}
