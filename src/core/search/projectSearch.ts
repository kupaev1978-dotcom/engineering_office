import {
  INSPECTION_KIND_LABELS,
  INSPECTION_STATUS_LABELS,
  type FieldAttachment,
  type FieldInspectionRecord,
  type WeldingLogEntry,
  type WorkScheduleTask,
  type WorkVolumeItem,
} from '../pto/model';
import type { ConstructionElement, ElementType, Project } from '../projects/model';
import type { KokkInspectionRecord } from '../pto/ttkKokk';
import type { ExecutiveActRecord } from '../pto/acts';
import type { TestReportKind, TestReportRecord } from '../pto/testReports';
import type { ConstructionNoticeRecord, NoticeKind } from '../pto/notices';
import type { InstallKind, InstallLogEntry } from '../pto/installLog';
import type { GeodeticMeasurement } from '../pto/geodeticSurvey';
import type { MaterialBatchRecord } from '../pto/workLogs';
import type { ConcretePourLog } from '../pto/concreteMaturity';
import type { CalculationTask } from '../calculations/model';

/** Виды записей, по которым идёт быстрый поиск по данным проекта. */
export type ProjectSearchKind =
  | 'element'
  | 'workItem'
  | 'inspection'
  | 'kokk'
  | 'act'
  | 'testReport'
  | 'notice'
  | 'welding'
  | 'install'
  | 'geodetic'
  | 'batch'
  | 'pourLog'
  | 'schedule'
  | 'calculation'
  | 'attachment';

export const SEARCH_KIND_LABELS: Record<ProjectSearchKind, string> = {
  element: 'Элементы проекта',
  workItem: 'ВОР и объёмы работ',
  inspection: 'Журнал и замечания',
  kokk: 'Карты КОКК',
  act: 'Акты АОСР',
  testReport: 'Протоколы испытаний',
  notice: 'Извещения',
  welding: 'Журнал сварки',
  install: 'Журнал монтажа',
  geodetic: 'Геодезия',
  batch: 'Входной контроль',
  pourLog: 'Бетонирование',
  schedule: 'График работ',
  calculation: 'Расчёты',
  attachment: 'Вложения',
};

export type ProjectSearchAttachment = Pick<
  FieldAttachment,
  'id' | 'projectId' | 'ownerKind' | 'ownerId' | 'fileName' | 'sizeBytes' | 'createdAt' | 'photo'
>;

/** Все данные, из которых строится локальный поисковый индекс. */
export interface ProjectSearchInput {
  projects: Project[];
  elements: ConstructionElement[];
  workItems: WorkVolumeItem[];
  inspections: FieldInspectionRecord[];
  kokkInspections: KokkInspectionRecord[];
  acts: ExecutiveActRecord[];
  testReports: TestReportRecord[];
  notices: ConstructionNoticeRecord[];
  weldingLogs: WeldingLogEntry[];
  installLogs: InstallLogEntry[];
  geodetic: GeodeticMeasurement[];
  batches: MaterialBatchRecord[];
  pourLogs: ConcretePourLog[];
  schedule: WorkScheduleTask[];
  calculations: CalculationTask[];
  attachments: ProjectSearchAttachment[];
}

/** Одна запись для поиска: то, что показывается в выдаче и куда ведёт выбор. */
export interface ProjectSearchRecord {
  kind: ProjectSearchKind;
  id: string;
  projectId: string;
  projectLabel: string;
  title: string;
  subtitle: string;
  date: string;
  searchText: string;
  elementId?: string | null;
  attachmentOwner?: { kind: FieldAttachment['ownerKind']; id: string };
}

type SearchRecordDraft = Omit<ProjectSearchRecord, 'projectLabel' | 'title' | 'subtitle' | 'date' | 'searchText'> & {
  title?: string;
  subtitle?: string;
  date?: string;
  searchText?: string;
};

export interface ProjectSearchIndexEntry {
  record: ProjectSearchRecord;
  title: string;
  subtitle: string;
  meta: string;
  body: string;
  haystack: string;
}

export type ProjectSearchIndex = ProjectSearchIndexEntry[];

export interface ProjectSearchGroup {
  kind: ProjectSearchKind;
  label: string;
  items: ProjectSearchRecord[];
  total: number;
}

export interface SearchProjectOptions {
  preferredProjectId?: string;
  perKindLimit?: number;
  totalLimit?: number;
}

const ELEMENT_TYPE_LABELS: Record<ElementType, string> = {
  column: 'Колонна',
  beam: 'Балка',
  slab: 'Плита',
  wall: 'Стена / простенок',
  foundation: 'Фундамент',
  stair: 'Лестница',
  other: 'Прочее',
};

const TEST_REPORT_SHORT_LABELS: Record<TestReportKind, string> = {
  concrete: 'Бетон · ГОСТ 18105',
  pressure: 'Гидро/пневмоиспытание',
  insulation: 'Изоляция',
  soil: 'Уплотнение грунта',
};

const NOTICE_SHORT_LABELS: Record<NoticeKind, string> = {
  start: 'Извещение о начале строительства',
  finish: 'Уведомление об окончании работ',
  suspend: 'Извещение о приостановлении строительства',
  resume: 'Извещение о возобновлении строительства',
};

const INSTALL_SHORT_LABELS: Record<InstallKind, string> = {
  slab: 'Плита',
  panel: 'Панель',
  stair: 'Марш',
  truss: 'Ферма',
  beam: 'Балка',
};

const ATTACHMENT_OWNER_LABELS: Record<FieldAttachment['ownerKind'], string> = {
  inspection: 'к записи журнала',
  element: 'к элементу',
  batch: 'к партии',
  act: 'к акту',
  drawing: 'к чертежу',
  scheme: 'к схеме',
  photo: 'к фотофиксации',
  plan: 'к плану',
};

const CALC_STATUS_SHORT: Record<string, string> = {
  draft: 'черновик',
  calculated: 'рассчитано',
  review: 'на проверке',
  approved: 'утверждено',
  archived: 'архив',
};

function shorten(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

/** Нормализует текст для поиска: регистр, «ё», повторные пробелы. */
export function normalizeSearchText(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/** Строит записи поиска из данных всех проектов локальной базы. */
export function buildProjectSearchRecords(input: ProjectSearchInput): ProjectSearchRecord[] {
  const projects = new Map(input.projects.map(project => [project.id, project]));
  const elements = new Map(input.elements.map(element => [element.id, element]));

  const projectLabel = (projectId: string): string => {
    const project = projects.get(projectId);
    if (!project) return 'Проект';
    const code = project.code.trim();
    const name = project.name.trim();
    if (code && name) return `${code} · ${name}`;
    return name || code || 'Проект';
  };

  const elementLabel = (elementId: string | null | undefined): string => {
    if (!elementId) return '';
    const element = elements.get(elementId);
    return element ? `${element.code} ${element.name}`.trim() : '';
  };

  const inspectionIds = new Set(input.inspections.map(record => record.id));
  const actIds = new Set(input.acts.map(record => record.id));

  const records: ProjectSearchRecord[] = [];
  const push = (draft: SearchRecordDraft) => {
    const title = (draft.title ?? '').trim();
    const subtitle = (draft.subtitle ?? '').trim();
    const searchText = (draft.searchText ?? '').trim();
    if (!title && !subtitle && !searchText) return;
    records.push({
      ...draft,
      title: title || subtitle || 'Без названия',
      subtitle,
      date: (draft.date ?? '').trim(),
      searchText,
      projectLabel: projectLabel(draft.projectId),
    });
  };

  for (const element of input.elements) {
    push({
      kind: 'element',
      id: element.id,
      projectId: element.projectId,
      elementId: element.id,
      title: [element.code, element.name].filter(Boolean).join(' · '),
      subtitle: `Конструктивный элемент · ${ELEMENT_TYPE_LABELS[element.elementType] ?? element.elementType}`,
      date: element.updatedAt,
      searchText: `${element.code} ${element.name} ${ELEMENT_TYPE_LABELS[element.elementType] ?? element.elementType}`,
    });
  }

  for (const item of input.workItems) {
    push({
      kind: 'workItem',
      id: item.id,
      projectId: item.projectId,
      elementId: item.elementId,
      title: [item.code, item.name].filter(Boolean).join(' · '),
      subtitle: `ВОР · план ${item.plannedQuantity} ${item.unitLabel} · выполнено ${item.completedQuantity} ${item.unitLabel}`,
      date: item.updatedAt,
      searchText: `${item.note} ${elementLabel(item.elementId)}`,
    });
  }

  for (const record of input.inspections) {
    push({
      kind: 'inspection',
      id: record.id,
      projectId: record.projectId,
      elementId: record.elementId,
      title: record.title,
      subtitle: [
        INSPECTION_KIND_LABELS[record.kind],
        INSPECTION_STATUS_LABELS[record.status],
        record.locationAxis,
      ].filter(Boolean).join(' · '),
      date: record.updatedAt,
      searchText: [
        record.description,
        record.locationAxis,
        record.normativeRef,
        record.responsible,
        elementLabel(record.elementId),
      ].join(' '),
    });
  }

  for (const record of input.kokkInspections) {
    push({
      kind: 'kokk',
      id: record.id,
      projectId: record.projectId,
      elementId: record.elementId,
      title: [record.ttkCode, record.ttkTitle].filter(Boolean).join(' · '),
      subtitle: ['КОКК', record.locationAxis || 'Захватка не указана', record.inspectionDate].filter(Boolean).join(' · '),
      date: record.inspectionDate || record.updatedAt,
      searchText: [
        record.normRef,
        record.masterName,
        record.techSupervisionName,
        record.notes,
        record.entries.map(entry => `${entry.parameter} ${entry.actualValue} ${entry.comment}`).join(' '),
        elementLabel(record.elementId),
      ].join(' '),
    });
  }

  for (const act of input.acts) {
    push({
      kind: 'act',
      id: act.id,
      projectId: act.projectId,
      elementId: act.elementId,
      title: `Акт № ${act.actNumber}`,
      subtitle: `АОСР · ${shorten(act.workDescription || 'Работы не указаны', 120)}`,
      date: act.actDate,
      searchText: [
        act.workDescription,
        act.objectName,
        act.locationAxis,
        act.projectDocsRef,
        act.materialsAndCerts,
        act.testingAndSurveys,
        act.normComplianceRef,
        act.contractorOrg,
        act.repContractor,
        elementLabel(act.elementId),
      ].join(' '),
    });
  }

  for (const record of input.testReports) {
    push({
      kind: 'testReport',
      id: record.id,
      projectId: record.projectId,
      elementId: record.elementId,
      title: `Протокол № ${record.protocolNumber}`,
      subtitle: [
        TEST_REPORT_SHORT_LABELS[record.kind] ?? record.kind,
        record.protocolDate,
        shortObjectName(record.objectName),
      ].filter(Boolean).join(' · '),
      date: record.protocolDate,
      searchText: [
        record.objectName,
        record.locationAxis,
        record.normRef,
        record.labName,
        record.performer,
        record.conclusion,
        record.batchNumber,
        record.note,
        elementLabel(record.elementId),
      ].join(' '),
    });
  }

  for (const record of input.notices) {
    push({
      kind: 'notice',
      id: record.id,
      projectId: record.projectId,
      title: `${NOTICE_SHORT_LABELS[record.kind] ?? record.kind} № ${record.number}`,
      subtitle: [record.noticeDate, shortObjectName(record.objectName)].filter(Boolean).join(' · '),
      date: record.noticeDate,
      searchText: [
        record.objectName,
        record.objectAddress,
        record.basis,
        record.workScope,
        record.note,
        record.addresseeOrg,
        record.addresseeName,
        record.senderOrg,
        record.attachments,
      ].join(' '),
    });
  }

  for (const entry of input.weldingLogs) {
    push({
      kind: 'welding',
      id: entry.id,
      projectId: entry.projectId,
      elementId: entry.elementId,
      title: `Сварной стык · ${entry.jointLocation || 'место не указано'}`,
      subtitle: [
        entry.weldDate,
        entry.welderStamp || 'Клеймо не указано',
        entry.inspectionMethod,
      ].filter(Boolean).join(' · '),
      date: entry.weldDate,
      searchText: [
        entry.steelGrade,
        entry.electrodeOrWire,
        entry.note,
        entry.result === 'rework' ? 'требует исправления' : 'годен',
        elementLabel(entry.elementId),
      ].join(' '),
    });
  }

  for (const entry of input.installLogs) {
    const kindLabel = INSTALL_SHORT_LABELS[entry.kind] ?? entry.kind;
    push({
      kind: 'install',
      id: entry.id,
      projectId: entry.projectId,
      elementId: entry.elementId,
      title: `Монтаж · ${entry.elementMark || kindLabel}`,
      subtitle: [entry.installDate, entry.locationAxis || 'Место не указано', kindLabel].filter(Boolean).join(' · '),
      date: entry.installDate,
      searchText: [
        entry.objectName,
        entry.logNumber,
        entry.installer,
        entry.note,
        entry.slingScheme,
        entry.tempFixMethod,
        entry.geodeticRef,
        elementLabel(entry.elementId),
      ].join(' '),
    });
  }

  for (const point of input.geodetic) {
    push({
      kind: 'geodetic',
      id: point.id,
      projectId: point.projectId,
      elementId: point.elementId,
      title: `Геодезия · ${point.axisLabel || 'точка замера'}`,
      subtitle: `${point.measuredDate} · ΔX ${point.dxMm} мм, ΔY ${point.dyMm} мм, ΔH ${point.dhMm} мм`,
      date: point.measuredDate,
      searchText: `${point.note} ${elementLabel(point.elementId)}`,
    });
  }

  for (const batch of input.batches) {
    push({
      kind: 'batch',
      id: batch.id,
      projectId: batch.projectId,
      elementId: batch.elementId,
      title: `${batch.materialName} · партия ${batch.batchNumber || 'б/н'}`,
      subtitle: ['Входной контроль', batch.deliveryDate, batch.supplier].filter(Boolean).join(' · '),
      date: batch.deliveryDate,
      searchText: [
        batch.invoiceRef,
        batch.targetClass,
        batch.note,
        `${batch.quantity} ${batch.unitLabel}`,
        elementLabel(batch.elementId),
      ].join(' '),
    });
  }

  for (const log of input.pourLogs) {
    push({
      kind: 'pourLog',
      id: log.id,
      projectId: log.projectId,
      elementId: log.elementId,
      title: `Бетонирование · ${log.structureName}`,
      subtitle: `${log.pourDate} · ${log.concreteClass} · ${log.volumeM3} м³`,
      date: log.pourDate,
      searchText: `${log.note} ${elementLabel(log.elementId)}`,
    });
  }

  for (const task of input.schedule) {
    push({
      kind: 'schedule',
      id: task.id,
      projectId: task.projectId,
      elementId: task.elementId,
      title: task.title,
      subtitle: `График работ · ${task.startDate} → ${task.endDate}`,
      date: task.endDate || task.startDate,
      searchText: `${task.assignedCrew} ${elementLabel(task.elementId)}`,
    });
  }

  for (const task of input.calculations) {
    push({
      kind: 'calculation',
      id: task.id,
      projectId: task.projectId,
      elementId: task.elementId,
      title: task.title,
      subtitle: `Расчёт · ${CALC_STATUS_SHORT[task.status] ?? task.status}`,
      date: task.updatedAt,
      searchText: [
        task.moduleId,
        task.inputs.map(input => `${input.label} ${typeof input.value === 'string' || typeof input.value === 'number' ? input.value : ''}`).join(' '),
        elementLabel(task.elementId),
      ].join(' '),
    });
  }

  for (const attachment of input.attachments) {
    let ownerKind = attachment.ownerKind;
    // Часть вложений с видом «inspection» фактически привязана к акту (фото и сканы АОСР).
    if (ownerKind === 'inspection' && !inspectionIds.has(attachment.ownerId) && actIds.has(attachment.ownerId)) {
      ownerKind = 'act';
    }
    const ownerLabel = ATTACHMENT_OWNER_LABELS[ownerKind] ?? 'вложение';
    const photoMeta = attachment.photo;
    const photoDetails = photoMeta
      ? [photoMeta.album, photoMeta.axis, photoMeta.level, photoMeta.comment]
        .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
        .join(' ')
      : '';
    const photoDate = photoMeta?.capturedAt && Number.isFinite(Date.parse(photoMeta.capturedAt))
      ? photoMeta.capturedAt
      : attachment.createdAt;
    push({
      kind: 'attachment',
      id: attachment.id,
      projectId: attachment.projectId,
      title: attachment.fileName,
      subtitle: ['Вложение', ownerLabel, formatAttachmentSize(attachment.sizeBytes)].filter(Boolean).join(' · '),
      date: photoDate,
      searchText: `${attachment.fileName} ${ownerLabel} ${photoDetails}`.trim(),
      attachmentOwner: { kind: ownerKind, id: attachment.ownerId },
    });
  }

  return records;
}

function shortObjectName(name: string): string {
  const clean = name.trim();
  return clean.length > 60 ? `${clean.slice(0, 59)}…` : clean;
}

/** Готовит нормализованный индекс для повторных запросов без пересчёта текста. */
export function buildProjectSearchIndex(records: readonly ProjectSearchRecord[]): ProjectSearchIndex {
  return records.map(record => {
    const title = normalizeSearchText(record.title);
    const subtitle = normalizeSearchText(record.subtitle);
    const meta = normalizeSearchText(`${record.projectLabel} ${record.date}`);
    const body = normalizeSearchText(record.searchText);
    return {
      record,
      title,
      subtitle,
      meta,
      body,
      haystack: [title, subtitle, meta, body].filter(Boolean).join(' '),
    };
  });
}

/**
 * Ищет по индексу: все слова запроса должны встретиться в записи.
 * Результаты группируются по видам; внутри группы — по релевантности, затем по дате.
 */
export function searchProjectIndex(
  index: readonly ProjectSearchIndexEntry[],
  query: string,
  options: SearchProjectOptions = {},
): ProjectSearchGroup[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 0) return [];

  const perKindLimit = Math.max(1, options.perKindLimit ?? 5);
  const totalLimit = Math.max(1, options.totalLimit ?? 40);
  const scored: Array<{ entry: ProjectSearchIndexEntry; score: number }> = [];

  for (const entry of index) {
    if (!tokens.every(token => entry.haystack.includes(token))) continue;
    let score = 0;
    if (entry.title === normalized) score += 120;
    else if (entry.title.startsWith(normalized)) score += 70;
    else if (entry.title.includes(normalized)) score += 45;
    for (const token of tokens) {
      if (entry.title.includes(token)) score += 14;
      if (entry.subtitle.includes(token)) score += 6;
      if (entry.meta.includes(token)) score += 4;
      if (entry.body.includes(token)) score += 2;
    }
    if (options.preferredProjectId && entry.record.projectId === options.preferredProjectId) score += 3;
    scored.push({ entry, score });
  }

  scored.sort((left, right) => (
    right.score - left.score
    || right.entry.record.date.localeCompare(left.entry.record.date)
    || left.entry.record.title.localeCompare(right.entry.record.title, 'ru')
  ));

  const groups = new Map<ProjectSearchKind, { items: ProjectSearchRecord[]; total: number; bestScore: number }>();
  for (const { entry, score } of scored) {
    const { kind } = entry.record;
    let group = groups.get(kind);
    if (!group) {
      group = { items: [], total: 0, bestScore: score };
      groups.set(kind, group);
    }
    group.total += 1;
    if (group.items.length < perKindLimit) group.items.push(entry.record);
  }

  const ordered = Array.from(groups.entries())
    .map(([kind, group]) => ({ kind, group }))
    .sort((left, right) => (
      right.group.bestScore - left.group.bestScore
      || SEARCH_KIND_LABELS[left.kind].localeCompare(SEARCH_KIND_LABELS[right.kind], 'ru')
    ));

  const result: ProjectSearchGroup[] = [];
  let remaining = totalLimit;
  for (const { kind, group } of ordered) {
    if (remaining <= 0) break;
    const items = group.items.slice(0, remaining);
    if (items.length === 0) continue;
    remaining -= items.length;
    result.push({
      kind,
      label: SEARCH_KIND_LABELS[kind],
      items,
      total: group.total,
    });
  }
  return result;
}
