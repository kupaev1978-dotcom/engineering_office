import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import type { ProjectParticipantsTemplate } from './acts';
import {
  customerRequisiteFields,
  resolveDocTemplate,
  splitWordingParagraphs,
  type CustomerDocTemplateInput,
} from './docTemplates';
import type { WorkScheduleTask, WorkVolumeItem } from './model';
import type { TtkTemplate } from './ttkKokk';
import type { ShiftReportRecord } from './shiftReport';

const DAY_MS = 86_400_000;

export type PprSectionId =
  | 'title'
  | 'composition'
  | 'characteristics'
  | 'schedule'
  | 'siteplan'
  | 'workers'
  | 'machines'
  | 'materials'
  | 'ttk'
  | 'quality'
  | 'safety'
  | 'transport'
  | 'attachments'
  | 'acknowledgement';

export interface PprSectionDef {
  id: PprSectionId;
  number: number;
  title: string;
  hint: string;
}

/** Инвариантный состав ППР по СП 48.13330.2019: разделы общие для любого проекта производства работ. */
export const PPR_SECTIONS: readonly PprSectionDef[] = [
  { id: 'title', number: 1, title: 'Титульный лист', hint: 'Объект, участники строительства, кто разработал и утвердил ППР' },
  { id: 'composition', number: 2, title: 'Состав ППР', hint: 'Перечень разделов и приложений проекта производства работ' },
  { id: 'characteristics', number: 3, title: 'Характеристика объекта и исходные данные', hint: 'Краткая характеристика объекта, условия площадки и решения по производству работ' },
  { id: 'schedule', number: 4, title: 'Календарный план производства работ', hint: 'Задачи графика: сроки, трудозатраты, машиночасы и бригады' },
  { id: 'siteplan', number: 5, title: 'Стройгенплан', hint: 'Склады, бытовки, сети и машины — расчёт на экране «Стройгенплан»' },
  { id: 'workers', number: 6, title: 'График движения рабочих', hint: 'Численность рабочих по дням, пик и средняя численность' },
  { id: 'machines', number: 7, title: 'График работы машин и механизмов', hint: 'Машиночасы и число машин по дням из календарного графика' },
  { id: 'materials', number: 8, title: 'График поступления материалов и конструкций', hint: 'Потребность материалов по дням из позиций ВОР и календарного графика' },
  { id: 'ttk', number: 9, title: 'Технологические карты (ТТК)', hint: 'Выбранные технологические карты: операции, допуски, звено и нормативы' },
  { id: 'quality', number: 10, title: 'Программа контроля качества (ПК)', hint: 'Контрольные точки ТТК и КОКК: входной, операционный, приёмочный, лабораторный и геодезический контроль' },
  { id: 'safety', number: 11, title: 'Охрана труда, пожарная и экологическая безопасность', hint: 'Требования безопасности из выбранных ТТК и собственные мероприятия' },
  { id: 'transport', number: 12, title: 'Схема движения транспорта и временные дороги', hint: 'Въезды, выезды, маршруты, зоны разгрузки и складирования' },
  { id: 'attachments', number: 13, title: 'Приложения', hint: 'Перечень приложений к ППР: графики, ТТК, ПК, расчёты' },
  { id: 'acknowledgement', number: 14, title: 'Лист ознакомления с ППР', hint: 'Должности, ФИО, дата ознакомления и подписи' },
];

export type PprDocumentKind = 'general' | 'work-kind' | 'shift-report';

export const PPR_KIND_LABELS: Record<PprDocumentKind, string> = {
  general: 'ППР на объект (общий)',
  'work-kind': 'ППР на отдельный вид работ (по ТТК)',
  'shift-report': 'Отчёт за смену',
};

export interface PprSectionContent {
  enabled: boolean;
  body: string;
}

export type PprSections = Record<PprSectionId, PprSectionContent>;

export interface PprDocumentRecord {
  id: string;
  projectId: string;
  kind: PprDocumentKind;
  title: string;
  /** Вид работ для ППР на отдельный вид работ (из ТТК). */
  workKindName: string;
  /** Основание — выбранная ТТК для ППР на вид работ. */
  ttkTemplateId: string;
  /** Выбранные ТТК для общего ППР (разделы 9 и 10). */
  ttkTemplateIds: string[];
  sections: PprSections;
  /** Снимок отчёта прораба за смену (для документов с видом shift-report). */
  shiftReport?: ShiftReportRecord;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export function emptyPprSections(): PprSections {
  const out = {} as PprSections;
  for (const s of PPR_SECTIONS) out[s.id] = { enabled: true, body: '' };
  return out;
}

/** Создаёт ППР: общий или на отдельный вид работ (тогда разделы предзаполняются по ТТК). */
export function createPprDocument(args: {
  projectId: string;
  kind: PprDocumentKind;
  title?: string;
  template?: TtkTemplate;
}): PprDocumentRecord {
  const now = new Date().toISOString();
  const sections = emptyPprSections();
  const template = args.template;
  if (template && args.kind === 'work-kind') {
    sections.characteristics.body = `Область применения: ${template.scopeConditions}`;
    sections.ttk.body = template.operations.map((op, i) => `${i + 1}. ${op}`).join('\n');
    sections.safety.body = template.safetyRules.map((rule, i) => `${i + 1}. ${rule}`).join('\n');
    sections.acknowledgement.body = `Состав звена и инструмент: ${template.crewAndTools}`;
    sections.attachments.body = `Приложения: ТТК ${template.code} · ${template.title}; технологическая схема (${template.svgSchematicType}); КОКК по захваткам.`;
  }
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    kind: args.kind,
    title: args.title?.trim() || (template ? `ППР: ${template.title}` : 'ППР на объект'),
    workKindName: template && args.kind === 'work-kind' ? template.title : '',
    ttkTemplateId: template && args.kind === 'work-kind' ? template.id : '',
    ttkTemplateIds: template ? [template.id] : [],
    sections,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

export function validatePprDocument(doc: PprDocumentRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!doc.id?.trim() || !doc.projectId?.trim()) errors.push('Укажите проект и идентификатор ППР.');
  if (!doc.title?.trim()) errors.push('Укажите название ППР (например, «ППР на устройство монолитных перекрытий»).');
  if (doc.kind === 'shift-report') {
    if (!doc.shiftReport || !doc.shiftReport.date?.trim() || doc.shiftReport.projectId !== doc.projectId) {
      errors.push('Сохранённый отчёт за смену не содержит даты или проекта.');
    }
    if (!Number.isInteger(doc.revision) || doc.revision < 1) errors.push('Некорректная ревизия отчёта за смену.');
    return { valid: errors.length === 0, errors };
  }
  if (enabledPprSections(doc).length === 0) errors.push('Включите хотя бы один раздел ППР.');
  if (doc.kind === 'work-kind' && !doc.ttkTemplateId && !doc.workKindName?.trim()) {
    errors.push('Для ППР на вид работ выберите ТТК или укажите вид работ.');
  }
  if (!Number.isInteger(doc.revision) || doc.revision < 1) errors.push('Некорректный номер ревизии ППР.');
  return { valid: errors.length === 0, errors };
}

export function enabledPprSections(doc: PprDocumentRecord): PprSectionDef[] {
  return PPR_SECTIONS.filter(s => doc.sections?.[s.id]?.enabled);
}

function isoDayValid(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

function eachDay(startIso: string, endIso: string): string[] {
  if (!isoDayValid(startIso) || !isoDayValid(endIso)) return [];
  let start = Date.parse(`${startIso}T00:00:00Z`);
  let end = Date.parse(`${endIso}T00:00:00Z`);
  if (end < start) [start, end] = [end, start];
  const out: string[] = [];
  for (let t = start; t <= end && out.length < 2000; t += DAY_MS) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/** Численность бригады из строки «Звено бетонщиков (4 чел.)»; 0 — если она не указана. */
export function parseCrewSize(assignedCrew: string): number {
  const match = /(\d{1,4})\s*чел/.exec(assignedCrew || '');
  if (!match) return 0;
  const value = Math.round(Number(match[1]));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

const num = (value: number, digits = 1) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function shiftOf(value?: number): number {
  return Number.isFinite(value) && (value as number) > 0 && (value as number) <= 24 ? (value as number) : 8;
}

export interface DailyWorkforceRow {
  date: string;
  workers: number;
  manHours: number;
  crews: Array<{ taskId: string; title: string; workers: number }>;
}

export interface WorkforceMovementResult {
  rows: DailyWorkforceRow[];
  peakWorkers: number;
  peakDate: string;
  averageWorkers: number;
  totalManHours: number;
  spanDays: number;
  warnings: string[];
}

/**
 * График движения рабочих по дням: задачи календарного графика разворачиваются по датам,
 * численность за день — из состава звена или по трудозатратам (Т_чел/(Д·t_см)).
 */
export function calculateWorkforceMovement(args: {
  tasks: readonly WorkScheduleTask[];
  shiftHours?: number;
}): WorkforceMovementResult {
  const shiftHours = shiftOf(args.shiftHours);
  const warnings: string[] = [
    'График движения рабочих рассчитан по календарному графику (трудозатраты и состав звена) — оценочно, без учёта совмещения профессий и перехода бригад; уточните по ППР и графику движения рабочих подрядчика.',
  ];
  const byDate = new Map<string, DailyWorkforceRow>();
  let totalManHours = 0;
  let skipped = 0;

  for (const task of args.tasks) {
    const dates = eachDay(task.startDate, task.endDate);
    if (dates.length === 0) { skipped += 1; continue; }
    const manHours = Number.isFinite(task.laborManHours) && task.laborManHours > 0 ? task.laborManHours : 0;
    const crew = parseCrewSize(task.assignedCrew);
    const needed = manHours > 0 ? Math.ceil(manHours / (dates.length * shiftHours) - 1e-9) : 0;
    const workers = Math.max(crew, needed);
    if (workers <= 0) { skipped += 1; continue; }
    const manHoursPerDay = manHours / dates.length;
    totalManHours += manHours;
    for (const date of dates) {
      let row = byDate.get(date);
      if (!row) { row = { date, workers: 0, manHours: 0, crews: [] }; byDate.set(date, row); }
      row.workers += workers;
      row.manHours += manHoursPerDay;
      row.crews.push({ taskId: task.id, title: task.title, workers });
    }
  }

  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  let peakWorkers = 0;
  let peakDate = '';
  for (const row of rows) {
    if (row.workers > peakWorkers) { peakWorkers = row.workers; peakDate = row.date; }
  }
  const spanDays = rows.length > 0 ? Math.round((Date.parse(`${rows[rows.length - 1].date}T00:00:00Z`) - Date.parse(`${rows[0].date}T00:00:00Z`)) / DAY_MS) + 1 : 0;
  const averageWorkers = spanDays > 0 ? Math.round((totalManHours / (spanDays * shiftHours)) * 10) / 10 : 0;

  if (args.tasks.length === 0) warnings.push('Календарный график пуст — график движения рабочих не построен.');
  if (skipped > 0) warnings.push(`Не вошли в график движения рабочих задачи без сроков, трудозатрат и состава звена: ${skipped}.`);
  if (peakWorkers > 0) warnings.push(`Пик рабочих ${peakWorkers} чел. (${peakDate}); средняя численность ${num(averageWorkers, 1)} чел. — по ней считаются бытовки и сети стройгенплана.`);

  return { rows, peakWorkers, peakDate, averageWorkers, totalManHours, spanDays, warnings };
}

export interface DailyMachinesRow {
  date: string;
  machineHours: number;
  machines: number;
}

export interface MachinesMovementResult {
  rows: DailyMachinesRow[];
  peakMachines: number;
  peakDate: string;
  totalMachineHours: number;
  warnings: string[];
}

/** График работы машин и механизмов по дням: машиночасы задач графика, разнесённые по срокам. */
export function calculateMachinesMovement(args: {
  tasks: readonly WorkScheduleTask[];
  shiftHours?: number;
}): MachinesMovementResult {
  const shiftHours = shiftOf(args.shiftHours);
  const warnings: string[] = [
    'График работы машин и механизмов рассчитан по машиночасам задач календарного графика; марка и число машин уточняются по ППР и заявке на механизмы.',
  ];
  const byDate = new Map<string, DailyMachinesRow>();
  let totalMachineHours = 0;
  let skipped = 0;

  for (const task of args.tasks) {
    if (!Number.isFinite(task.machineHours) || task.machineHours <= 0) continue;
    const dates = eachDay(task.startDate, task.endDate);
    if (dates.length === 0) { skipped += 1; continue; }
    const perDay = task.machineHours / dates.length;
    const machines = Math.max(1, Math.ceil(perDay / shiftHours - 1e-9));
    totalMachineHours += task.machineHours;
    for (const date of dates) {
      let row = byDate.get(date);
      if (!row) { row = { date, machineHours: 0, machines: 0 }; byDate.set(date, row); }
      row.machineHours += perDay;
      row.machines += machines;
    }
  }

  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  let peakMachines = 0;
  let peakDate = '';
  for (const row of rows) {
    if (row.machines > peakMachines) { peakMachines = row.machines; peakDate = row.date; }
  }
  if (skipped > 0) warnings.push(`Задачи с машиночасами без сроков пропущены: ${skipped}.`);
  if (rows.length === 0) warnings.push('В задачах графика не заданы машиночасы — график работы машин не построен.');

  return { rows, peakMachines, peakDate, totalMachineHours, warnings };
}

export interface DailyMaterialRow {
  date: string;
  workItemId: string;
  code: string;
  name: string;
  unitLabel: string;
  qty: number;
}

export interface MaterialArrivalTotal {
  workItemId: string;
  code: string;
  name: string;
  unitLabel: string;
  totalQty: number;
  fromDate: string;
  toDate: string;
}

export interface MaterialsArrivalResult {
  rows: DailyMaterialRow[];
  totals: MaterialArrivalTotal[];
  totalQuantity: number;
  spanDays: number;
  warnings: string[];
}

/** График поступления материалов и конструкций по дням: норма расхода ВОР разносится на сроки задач графика. */
export function calculateMaterialsArrival(args: {
  tasks: readonly WorkScheduleTask[];
  workItems: readonly WorkVolumeItem[];
}): MaterialsArrivalResult {
  const warnings: string[] = [
    'График поступления материалов рассчитан по нормативной потребности ВОР (М-29), равномерно на сроки задач календарного графика; даты поставки и партии уточните по договорам и графику поставок.',
  ];
  const itemMap = new Map(args.workItems.map(item => [item.id, item]));
  const byKey = new Map<string, DailyMaterialRow>();
  const totalsMap = new Map<string, MaterialArrivalTotal>();
  let unlinked = 0;
  let zeroNorm = 0;

  for (const task of args.tasks) {
    if (!task.workItemId) { unlinked += 1; continue; }
    const item = itemMap.get(task.workItemId);
    if (!item) { unlinked += 1; continue; }
    const qty = item.normativeMaterialQty > 0 ? item.normativeMaterialQty : 0;
    if (qty <= 0) { zeroNorm += 1; continue; }
    const dates = eachDay(task.startDate, task.endDate);
    if (dates.length === 0) continue;
    const perDay = qty / dates.length;
    for (const date of dates) {
      const key = `${date}|${item.id}`;
      let row = byKey.get(key);
      if (!row) {
        row = { date, workItemId: item.id, code: item.code, name: item.name, unitLabel: item.unitLabel, qty: 0 };
        byKey.set(key, row);
      }
      row.qty += perDay;
    }
    let total = totalsMap.get(item.id);
    if (!total) {
      total = { workItemId: item.id, code: item.code, name: item.name, unitLabel: item.unitLabel, totalQty: 0, fromDate: dates[0], toDate: dates[dates.length - 1] };
      totalsMap.set(item.id, total);
    }
    total.totalQty += qty;
    if (dates[0] < total.fromDate) total.fromDate = dates[0];
    if (dates[dates.length - 1] > total.toDate) total.toDate = dates[dates.length - 1];
  }

  const rows = [...byKey.values()].sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code, 'ru'));
  const totals = [...totalsMap.values()].sort((a, b) => a.code.localeCompare(b.code, 'ru'));
  const totalQuantity = totals.reduce((sum, t) => sum + t.totalQty, 0);
  const spanDays = rows.length > 0 ? Math.round((Date.parse(`${rows[rows.length - 1].date}T00:00:00Z`) - Date.parse(`${rows[0].date}T00:00:00Z`)) / DAY_MS) + 1 : 0;

  if (unlinked > 0) warnings.push(`Задачи графика без привязки к ВОР не попали в график поступления материалов: ${unlinked}.`);
  if (zeroNorm > 0) warnings.push(`У позиций ВОР не задана норма расхода материала — пропущено позиций: ${zeroNorm}.`);
  if (rows.length === 0) warnings.push('График поступления материалов не построен: привяжите задачи графика к позициям ВОР с нормой расхода.');

  return { rows, totals, totalQuantity, spanDays, warnings };
}

export type QualityControlKind = 'incoming' | 'operational' | 'acceptance' | 'lab' | 'geodetic';

export const QUALITY_CONTROL_KIND_LABELS: Record<QualityControlKind, string> = {
  incoming: 'Входной контроль',
  operational: 'Операционный контроль',
  acceptance: 'Приёмочный контроль',
  lab: 'Лабораторный контроль',
  geodetic: 'Геодезический контроль',
};

export interface QualityProgramRow {
  id: string;
  kind: QualityControlKind;
  kindLabel: string;
  templateCode: string;
  templateTitle: string;
  parameter: string;
  tolerance: string;
  method: string;
  frequency: string;
  responsible: string;
  normRef: string;
  actForm: string;
}

export interface QualityProgramResult {
  rows: QualityProgramRow[];
  countByKind: Record<QualityControlKind, number>;
  warnings: string[];
}

const STAGE_TO_KIND: Record<TtkTemplate['checks'][number]['stage'], QualityControlKind> = {
  incoming: 'incoming',
  operational: 'operational',
  acceptance: 'acceptance',
};

const ACT_FORM_BY_KIND: Record<QualityControlKind, string> = {
  incoming: 'АОСР / журнал входного контроля',
  operational: 'КОКК (карта операционного контроля)',
  acceptance: 'АОСР / АООК',
  lab: 'Протокол испытаний',
  geodetic: 'Исполнительная геодезическая схема',
};

/** Программа контроля качества: контрольные точки ТТК/КОКК плюс лабораторный и геодезический контроль. */
export function buildQualityControlProgram(args: {
  templates: readonly TtkTemplate[];
  hasBatches?: boolean;
  hasGeodetic?: boolean;
  hasPourLogs?: boolean;
}): QualityProgramResult {
  const countByKind: Record<QualityControlKind, number> = { incoming: 0, operational: 0, acceptance: 0, lab: 0, geodetic: 0 };
  const rows: QualityProgramRow[] = [];
  const warnings: string[] = [
    'Программа контроля качества собрана из контрольных точек ТТК (операционный контроль) и КОКК; состав, формы актов и периодичность уточните по СП 48.13330, договору с заказчиком и ППР.',
  ];

  for (const template of args.templates) {
    for (const check of template.checks) {
      const kind = STAGE_TO_KIND[check.stage];
      countByKind[kind] += 1;
      rows.push({
        id: `${template.id}-${check.id}`,
        kind,
        kindLabel: QUALITY_CONTROL_KIND_LABELS[kind],
        templateCode: template.code,
        templateTitle: template.title,
        parameter: check.parameter,
        tolerance: check.tolerance,
        method: `${check.methodAndTool} (${check.frequency})`,
        frequency: check.frequency,
        responsible: check.responsibleRole,
        normRef: template.normRef,
        actForm: ACT_FORM_BY_KIND[kind],
      });
    }
  }

  if (args.hasBatches || args.hasPourLogs) {
    countByKind.lab += 1;
    rows.push({
      id: 'lab-beton',
      kind: 'lab',
      kindLabel: QUALITY_CONTROL_KIND_LABELS.lab,
      templateCode: 'Лаб.',
      templateTitle: 'Лабораторный контроль бетона и материалов',
      parameter: 'Прочность бетона на сжатие (7 и 28 сут), партии материалов',
      tolerance: 'Не ниже проектного класса бетона',
      method: 'Испытание контрольных образцов по ГОСТ 10180 / склерометр по ГОСТ 22690',
      frequency: 'Каждая партия, каждая серия образцов',
      responsible: 'Строительная лаборатория',
      normRef: 'ГОСТ 18105-2018, ГОСТ 10180, ГОСТ 22690',
      actForm: ACT_FORM_BY_KIND.lab,
    });
  }
  if (args.hasGeodetic) {
    countByKind.geodetic += 1;
    rows.push({
      id: 'geo-control',
      kind: 'geodetic',
      kindLabel: QUALITY_CONTROL_KIND_LABELS.geodetic,
      templateCode: 'Гео.',
      templateTitle: 'Геодезический контроль осей, отметок и исполнительные схемы',
      parameter: 'Отклонения ΔX, ΔY, ΔH в плане и по высоте',
      tolerance: 'По допускам СП 70.13330 и СП 126.13330',
      method: 'Нивелир / тахеометр, исполнительная схема',
      frequency: 'По захватке и ярусу',
      responsible: 'Геодезист',
      normRef: 'СП 70.13330, СП 126.13330, ГОСТ Р 51872',
      actForm: ACT_FORM_BY_KIND.geodetic,
    });
  }

  if (args.templates.length === 0) {
    warnings.push('ТТК не выбраны — в программе контроля качества только лабораторный и геодезический контроль.');
  } else {
    warnings.push(`Включено ТТК: ${args.templates.length}, контрольных точек: ${rows.length} (входных ${countByKind.incoming}, операционных ${countByKind.operational}, приёмочных ${countByKind.acceptance}, лабораторных ${countByKind.lab}, геодезических ${countByKind.geodetic}).`);
  }

  return { rows, countByKind, warnings };
}

export interface PprExportData {
  doc: PprDocumentRecord;
  projectName: string;
  participants: ProjectParticipantsTemplate | null;
  tasks: readonly WorkScheduleTask[];
  workItems: readonly WorkVolumeItem[];
  templates: readonly TtkTemplate[];
  hasBatches?: boolean;
  hasGeodetic?: boolean;
  hasPourLogs?: boolean;
  /** Шаблон документов под требования заказчика (если не задан — берётся из реквизитов участников). */
  docTemplate?: CustomerDocTemplateInput | null;
}

function derive(args: PprExportData) {
  const workforce = calculateWorkforceMovement({ tasks: args.tasks });
  const machines = calculateMachinesMovement({ tasks: args.tasks });
  const materials = calculateMaterialsArrival({ tasks: args.tasks, workItems: args.workItems });
  const quality = buildQualityControlProgram({
    templates: args.templates,
    hasBatches: args.hasBatches,
    hasGeodetic: args.hasGeodetic,
    hasPourLogs: args.hasPourLogs,
  });
  return { workforce, machines, materials, quality };
}

const objName = (args: PprExportData) => args.participants?.objectFullName || args.projectName;

function acknowledgementRows(args: PprExportData): Array<[string, string, string, string]> {
  const p = args.participants;
  return [
    ['Производитель работ (прораб)', p?.repContractor || '', '', ''],
    ['Ответственный за качество', p?.repContractorQuality || '', '', ''],
    ['Представитель генподрядчика', p?.repContractor || '', '', ''],
    ['Представитель застройщика (техн. заказчика)', p?.repDeveloper || '', '', ''],
    ['Представитель проектировщика', p?.repDesigner || '', '', ''],
    ['Представитель субподрядчика', p?.repSubcontractor || '', '', ''],
  ];
}

/** Собирает ППР в Word: разделы, графики по дням, ПК, ТТК и лист ознакомления. */
export function buildPprDocx(args: PprExportData): Blob {
  const doc = args.doc;
  const draft = derive(args);
  const enabled = enabledPprSections(doc);
  const docTpl = resolveDocTemplate(args.docTemplate ?? args.participants?.docTemplate ?? null);
  const reqFields = docTpl.fields.pprCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const pprWording = splitWordingParagraphs(docTpl.pprWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const blocks: DocxBlock[] = [
    ...(docTpl.headerNote
      ? [{ kind: 'paragraph' as const, text: docTpl.headerNote, align: 'center' as const, bold: true, small: true }]
      : []),
    { kind: 'paragraph', text: 'ПРОЕКТ ПРОИЗВОДСТВА РАБОТ · СП 48.13330.2019', align: 'right', small: true },
    { kind: 'title', text: doc.title || 'ППР', subtitle: `Объект: ${objName(args)}` },
  ];

  for (const section of enabled) {
    const content = doc.sections[section.id];
    const body = (content?.body ?? '').trim();
    blocks.push({ kind: 'heading', text: `${section.number}. ${section.title}`, level: 1 });

    if (section.id === 'title') {
      blocks.push({ kind: 'field', label: 'Вид документа', value: PPR_KIND_LABELS[doc.kind] });
      if (doc.workKindName) blocks.push({ kind: 'field', label: 'Вид работ', value: doc.workKindName });
      blocks.push({ kind: 'field', label: 'Застройщик / техн. заказчик', value: args.participants?.developerOrg || '—' });
      blocks.push({ kind: 'field', label: 'Генподрядчик', value: args.participants?.contractorOrg || '—' });
      blocks.push({ kind: 'field', label: 'Проектная организация', value: args.participants?.designerOrg || '—' });
      blocks.push({ kind: 'field', label: 'Составил (ПТО)', value: args.participants?.repContractor || '—' });
      blocks.push({ kind: 'field', label: 'Проверил (качество)', value: args.participants?.repContractorQuality || '—' });
      for (const req of reqFields) blocks.push({ kind: 'field', label: req.label, value: req.value });
    } else if (section.id === 'composition') {
      blocks.push({ kind: 'paragraph', text: `Состав ППР: ${enabled.map(s => `${s.number}. ${s.title}`).join('; ')}.` });
    } else if (section.id === 'characteristics') {
      blocks.push({
        kind: 'paragraph',
        text: `Объект: ${objName(args)}. Позиций ВОР: ${args.workItems.length}; задач календарного графика: ${args.tasks.length}; выбранных ТТК: ${args.templates.length}.`,
      });
    } else if (section.id === 'schedule') {
      if (args.tasks.length === 0) {
        blocks.push({ kind: 'paragraph', text: 'Календарный график не заполнен — добавьте задачи в «КС-2/3/6 и график».' });
      } else {
        blocks.push({
          kind: 'table',
          headers: ['№', 'Наименование работ', 'Начало', 'Окончание', 'Дн.', 'чел.-ч', 'маш.-ч', 'Бригада / звено'],
          colWidthsPct: [5, 30, 12, 12, 6, 10, 10, 15],
          rows: args.tasks.map((task, index) => [
            index + 1,
            task.title,
            task.startDate,
            task.endDate,
            eachDay(task.startDate, task.endDate).length,
            num(task.laborManHours, 1),
            num(task.machineHours, 1),
            task.assignedCrew || '—',
          ]),
        });
      }
    } else if (section.id === 'siteplan') {
      blocks.push({ kind: 'paragraph', text: 'Стройгенплан (площади складов, бытовок, машины и сети) — отчёт «Стройгенплан» в «Полевых расчётах», ПОС / ППР.' });
    } else if (section.id === 'workers') {
      if (draft.workforce.rows.length === 0) {
        blocks.push({ kind: 'paragraph', text: 'График движения рабочих не построен: в календарном графике нет задач с датами, трудозатратами и составом звена.' });
      } else {
        blocks.push({
          kind: 'paragraph',
          bold: true,
          text: `Пик рабочих: ${draft.workforce.peakWorkers} чел. (${draft.workforce.peakDate}); средняя численность: ${num(draft.workforce.averageWorkers, 1)} чел.; трудозатраты: ${num(draft.workforce.totalManHours, 1)} чел.-ч; период: ${draft.workforce.spanDays} дн.`,
        });
        blocks.push({
          kind: 'table',
          headers: ['Дата', 'Рабочих, чел.', 'чел.-ч за день', 'Работы и бригады'],
          colWidthsPct: [14, 12, 14, 60],
          rows: draft.workforce.rows.map(row => [
            row.date,
            row.workers,
            num(row.manHours, 1),
            row.crews.map(c => `${c.title} (${c.workers})`).join('; '),
          ]),
        });
      }
    } else if (section.id === 'machines') {
      if (draft.machines.rows.length === 0) {
        blocks.push({ kind: 'paragraph', text: 'График работы машин не построен: в задачах графика не заданы машиночасы.' });
      } else {
        blocks.push({
          kind: 'paragraph',
          bold: true,
          text: `Пик машин: ${draft.machines.peakMachines} ед. (${draft.machines.peakDate}); машиночасы: ${num(draft.machines.totalMachineHours, 1)} маш.-ч.`,
        });
        blocks.push({
          kind: 'table',
          headers: ['Дата', 'Машиночасы за день', 'Машин, ед.'],
          colWidthsPct: [20, 40, 40],
          rows: draft.machines.rows.map(row => [row.date, num(row.machineHours, 1), row.machines]),
        });
      }
    } else if (section.id === 'materials') {
      if (draft.materials.rows.length === 0) {
        blocks.push({ kind: 'paragraph', text: 'График поступления материалов не построен: привяжите задачи графика к позициям ВОР с нормой расхода.' });
      } else {
        blocks.push({
          kind: 'paragraph',
          bold: true,
          text: `Материалов и конструкций: ${draft.materials.totals.length} позиций, ${num(draft.materials.totalQuantity, 2)} ед.; период поставки: ${draft.materials.spanDays} дн.`,
        });
        blocks.push({
          kind: 'table',
          headers: ['Дата', 'Код', 'Материал / конструкция', 'Ед.', 'Кол-во за день'],
          colWidthsPct: [13, 10, 45, 8, 24],
          rows: draft.materials.rows.map(row => [row.date, row.code, row.name, row.unitLabel, num(row.qty, 2)]),
        });
      }
    } else if (section.id === 'ttk') {
      if (args.templates.length === 0) {
        blocks.push({ kind: 'paragraph', text: 'ТТК не выбраны: отметьте технологические карты в «ТТК и КОКК».' });
      }
      for (const tpl of args.templates) {
        blocks.push({ kind: 'heading', text: `${tpl.code} · ${tpl.title}`, level: 2 });
        blocks.push({ kind: 'field', label: 'Норматив', value: tpl.normRef });
        blocks.push({ kind: 'field', label: 'Область применения', value: tpl.scopeConditions });
        blocks.push({ kind: 'field', label: 'Состав звена и инструмент', value: tpl.crewAndTools });
        if (tpl.operations.length > 0) {
          blocks.push({
            kind: 'table',
            headers: ['№', 'Операция'],
            colWidthsPct: [8, 92],
            rows: tpl.operations.map((op, index) => [index + 1, op]),
          });
        }
        if (tpl.checks.length > 0) {
          blocks.push({ kind: 'paragraph', text: `Контрольных точек: ${tpl.checks.length} — см. программу контроля качества (раздел 10).` });
        }
      }
    } else if (section.id === 'quality') {
      if (draft.quality.rows.length === 0) {
        blocks.push({ kind: 'paragraph', text: 'Контрольные точки не заданы: выберите ТТК или добавьте партии материалов и геодезические замеры.' });
      } else {
        const kinds = draft.quality.rows.reduce<Record<string, number>>((acc, row) => {
          acc[row.kindLabel] = (acc[row.kindLabel] ?? 0) + 1;
          return acc;
        }, {});
        blocks.push({
          kind: 'paragraph',
          bold: true,
          text: `Контрольных точек: ${draft.quality.rows.length} (${Object.entries(kinds).map(([label, count]) => `${label}: ${count}`).join('; ')}).`,
        });
        blocks.push({
          kind: 'table',
          headers: ['Вид контроля', 'ТТК', 'Контролируемый параметр', 'Допуск', 'Метод и объём', 'Ответственный', 'Норматив', 'Форма акта'],
          colWidthsPct: [11, 12, 18, 14, 15, 10, 10, 10],
          rows: draft.quality.rows.map(row => [
            row.kindLabel,
            row.templateCode,
            row.parameter,
            row.tolerance,
            row.method,
            row.responsible,
            row.normRef,
            row.actForm,
          ]),
        });
      }
    } else if (section.id === 'safety') {
      const rules = args.templates.flatMap(tpl => tpl.safetyRules);
      if (rules.length > 0) {
        blocks.push({ kind: 'paragraph', text: 'Требования безопасности по выбранным ТТК:' });
        blocks.push({
          kind: 'table',
          headers: ['№', 'Требование'],
          colWidthsPct: [8, 92],
          rows: rules.map((rule, index) => [index + 1, rule]),
        });
      } else if (!body) {
        blocks.push({ kind: 'paragraph', text: 'Требования охраны труда и пожарной безопасности задаются в ТТК или в разделе ниже.' });
      }
    } else if (section.id === 'transport') {
      if (!body) {
        blocks.push({ kind: 'paragraph', text: 'Схема движения транспорта и временные дороги — по стройгенплану (раздел 5): въезды, выезды, одностороннее движение, зоны разгрузки и складирования.' });
      }
    } else if (section.id === 'attachments') {
      blocks.push({
        kind: 'paragraph',
        text: `Приложения: календарный график (${args.tasks.length} задач); график движения рабочих (${draft.workforce.rows.length} дн., пик ${draft.workforce.peakWorkers} чел.); график работы машин (${draft.machines.rows.length} дн.); график поступления материалов (${draft.materials.totals.length} позиций); программа контроля качества (${draft.quality.rows.length} точек); ТТК (${args.templates.length} шт.); стройгенплан — отчёт «Стройгенплан» в «Полевых расчётах».`,
      });
    } else if (section.id === 'acknowledgement') {
      blocks.push({
        kind: 'table',
        headers: ['Должность', 'ФИО', 'Дата ознакомления', 'Подпись'],
        colWidthsPct: [38, 26, 18, 18],
        rows: acknowledgementRows(args),
      });
    }

    if (body) blocks.push({ kind: 'paragraph', text: body });
  }

  if (pprWording.length > 0) {
    blocks.push({ kind: 'heading', text: 'Дополнительные требования заказчика к ППР', level: 1 });
    for (const line of pprWording) blocks.push({ kind: 'paragraph', text: line });
  }
  if (signingOrder.length > 0) {
    blocks.push({ kind: 'heading', text: 'Порядок подписания и согласования', level: 1 });
    for (const line of signingOrder) blocks.push({ kind: 'paragraph', text: line });
  }

  const warnings = [...draft.workforce.warnings, ...draft.machines.warnings, ...draft.materials.warnings, ...draft.quality.warnings];
  if (warnings.length > 0) {
    blocks.push({ kind: 'heading', text: 'Примечания и допущения', level: 1 });
    for (const warning of warnings) blocks.push({ kind: 'paragraph', text: `• ${warning}`, small: true });
  }
  blocks.push({
    kind: 'signatures',
    items: [
      { role: 'Разработал (ПТО)', signer: args.participants?.repContractor || '________________', basis: args.participants?.repContractorBasis || '' },
      { role: 'Проверил (качество)', signer: args.participants?.repContractorQuality || '________________', basis: args.participants?.repContractorQualityBasis || '' },
      { role: 'Утвердил', signer: args.participants?.repDeveloper || '________________', basis: args.participants?.repDeveloperBasis || '' },
    ],
  });

  return buildDocx({ blocks });
}

const escHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function htmlTable(headers: string[], rows: Array<Array<string | number>>): string {
  return `<table><thead><tr>${headers.map(h => `<th>${escHtml(h)}</th>`).join('')}</tr></thead><tbody>`
    + rows.map(row => `<tr>${row.map(cell => `<td>${escHtml(String(cell))}</td>`).join('')}</tr>`).join('')
    + '</tbody></table>';
}

/** Печатная форма ППР для A4: разделы, графики по дням, ПК и ТТК. */
export function buildPprPrintHtml(args: PprExportData): string {
  const doc = args.doc;
  const draft = derive(args);
  const enabled = enabledPprSections(doc);
  const docTpl = resolveDocTemplate(args.docTemplate ?? args.participants?.docTemplate ?? null);
  const reqFields = docTpl.fields.pprCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const pprWording = splitWordingParagraphs(docTpl.pprWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const headerNoteHtml = docTpl.headerNote
    ? `<p style="text-align:center;font-weight:700;font-size:12px;margin:0 0 6px">${escHtml(docTpl.headerNote)}</p>`
    : '';
  const reqFieldsHtml = reqFields.length > 0
    ? `<br>${reqFields.map(req => `<b>${escHtml(req.label)}:</b> ${escHtml(req.value)}`).join('<br>')}`
    : '';
  const parts: string[] = [];

  parts.push(`<h1>${escHtml(doc.title || 'ППР')}</h1>`);
  parts.push(`<div class="meta"><b>ПРОЕКТ ПРОИЗВОДСТВА РАБОТ · СП 48.13330.2019</b><br>Объект: ${escHtml(objName(args))} · Вид документа: ${escHtml(PPR_KIND_LABELS[doc.kind])}${doc.workKindName ? ` · Вид работ: ${escHtml(doc.workKindName)}` : ''}<br>Застройщик: ${escHtml(args.participants?.developerOrg || '—')} · Генподрядчик: ${escHtml(args.participants?.contractorOrg || '—')}${reqFieldsHtml}</div>`);

  for (const section of enabled) {
    const body = (doc.sections[section.id]?.body ?? '').trim();
    parts.push(`<h2>${section.number}. ${escHtml(section.title)}</h2>`);

    if (section.id === 'composition') {
      parts.push(`<p>Состав ППР: ${escHtml(enabled.map(s => `${s.number}. ${s.title}`).join('; '))}.</p>`);
    } else if (section.id === 'characteristics') {
      parts.push(`<p>Объект: ${escHtml(objName(args))}. Позиций ВОР: ${args.workItems.length}; задач календарного графика: ${args.tasks.length}; выбранных ТТК: ${args.templates.length}.</p>`);
    } else if (section.id === 'schedule') {
      if (args.tasks.length === 0) parts.push('<p>Календарный график не заполнен.</p>');
      else {
        parts.push(htmlTable(
          ['№', 'Наименование работ', 'Начало', 'Окончание', 'Дн.', 'чел.-ч', 'маш.-ч', 'Бригада'],
          args.tasks.map((task, index) => [
            index + 1, task.title, task.startDate, task.endDate,
            eachDay(task.startDate, task.endDate).length,
            num(task.laborManHours, 1), num(task.machineHours, 1), task.assignedCrew || '—',
          ]),
        ));
      }
    } else if (section.id === 'siteplan') {
      parts.push('<p>Стройгенплан (склады, бытовки, машины, сети) — отчёт «Стройгенплан» в «Полевых расчётах».</p>');
    } else if (section.id === 'workers') {
      if (draft.workforce.rows.length === 0) parts.push('<p>График движения рабочих не построен.</p>');
      else {
        parts.push(`<p><b>Пик рабочих: ${draft.workforce.peakWorkers} чел. (${escHtml(draft.workforce.peakDate)}); средняя численность: ${num(draft.workforce.averageWorkers, 1)} чел.; трудозатраты: ${num(draft.workforce.totalManHours, 1)} чел.-ч.</b></p>`);
        parts.push(htmlTable(
          ['Дата', 'Рабочих, чел.', 'чел.-ч за день', 'Работы и бригады'],
          draft.workforce.rows.map(row => [row.date, row.workers, num(row.manHours, 1), row.crews.map(c => `${c.title} (${c.workers})`).join('; ')]),
        ));
      }
    } else if (section.id === 'machines') {
      if (draft.machines.rows.length === 0) parts.push('<p>График работы машин не построен.</p>');
      else {
        parts.push(`<p><b>Пик машин: ${draft.machines.peakMachines} ед. (${escHtml(draft.machines.peakDate)}); машиночасы: ${num(draft.machines.totalMachineHours, 1)} маш.-ч.</b></p>`);
        parts.push(htmlTable(
          ['Дата', 'Машиночасы за день', 'Машин, ед.'],
          draft.machines.rows.map(row => [row.date, num(row.machineHours, 1), row.machines]),
        ));
      }
    } else if (section.id === 'materials') {
      if (draft.materials.rows.length === 0) parts.push('<p>График поступления материалов не построен.</p>');
      else {
        parts.push(`<p><b>Материалов и конструкций: ${draft.materials.totals.length} позиций, ${num(draft.materials.totalQuantity, 2)} ед.; период ${draft.materials.spanDays} дн.</b></p>`);
        parts.push(htmlTable(
          ['Дата', 'Код', 'Материал / конструкция', 'Ед.', 'Кол-во за день'],
          draft.materials.rows.map(row => [row.date, row.code, row.name, row.unitLabel, num(row.qty, 2)]),
        ));
      }
    } else if (section.id === 'ttk') {
      if (args.templates.length === 0) parts.push('<p>ТТК не выбраны.</p>');
      for (const tpl of args.templates) {
        parts.push(`<h3>${escHtml(tpl.code)} · ${escHtml(tpl.title)}</h3>`);
        parts.push(`<p><b>Норматив:</b> ${escHtml(tpl.normRef)}<br><b>Область применения:</b> ${escHtml(tpl.scopeConditions)}<br><b>Состав звена и инструмент:</b> ${escHtml(tpl.crewAndTools)}</p>`);
        if (tpl.operations.length > 0) {
          parts.push(htmlTable(['№', 'Операция'], tpl.operations.map((op, index) => [index + 1, op])));
        }
      }
    } else if (section.id === 'quality') {
      if (draft.quality.rows.length === 0) parts.push('<p>Контрольные точки не заданы.</p>');
      else {
        parts.push(`<p><b>Контрольных точек: ${draft.quality.rows.length}.</b></p>`);
        parts.push(htmlTable(
          ['Вид контроля', 'ТТК', 'Параметр', 'Допуск', 'Метод и объём', 'Ответственный', 'Норматив', 'Форма акта'],
          draft.quality.rows.map(row => [row.kindLabel, row.templateCode, row.parameter, row.tolerance, row.method, row.responsible, row.normRef, row.actForm]),
        ));
      }
    } else if (section.id === 'safety') {
      const rules = args.templates.flatMap(tpl => tpl.safetyRules);
      if (rules.length > 0) {
        parts.push(htmlTable(['№', 'Требование безопасности'], rules.map((rule, index) => [index + 1, rule])));
      }
    } else if (section.id === 'transport') {
      if (!body) parts.push('<p>Схема движения транспорта и временные дороги — по стройгенплану (раздел 5).</p>');
    } else if (section.id === 'attachments') {
      parts.push(`<p>Приложения: календарный график (${args.tasks.length} задач); график движения рабочих (${draft.workforce.rows.length} дн.); график работы машин (${draft.machines.rows.length} дн.); график поступления материалов (${draft.materials.totals.length} позиций); ПК (${draft.quality.rows.length} точек); ТТК (${args.templates.length} шт.).</p>`);
    } else if (section.id === 'acknowledgement') {
      parts.push(htmlTable(['Должность', 'ФИО', 'Дата ознакомления', 'Подпись'], acknowledgementRows(args)));
    }

    if (body) parts.push(`<p>${escHtml(body).replace(/\r?\n/g, '<br>')}</p>`);
  }

  if (pprWording.length > 0) {
    parts.push(`<h2>Дополнительные требования заказчика к ППР</h2>${pprWording.map(line => `<p>${escHtml(line)}</p>`).join('')}`);
  }
  if (signingOrder.length > 0) {
    parts.push(`<h2>Порядок подписания и согласования</h2>${signingOrder.map(line => `<p>${escHtml(line)}</p>`).join('')}`);
  }

  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>ППР · ${escHtml(objName(args))}</title>
<style>body{font-family:Arial,sans-serif;font-size:11.5px;color:#111;margin:18px}h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 6px;border-bottom:1px solid #999;padding-bottom:2px}h3{font-size:12px;margin:10px 0 4px}table{width:100%;border-collapse:collapse;margin:6px 0}th,td{border:1px solid #333;padding:4px 6px;text-align:left;vertical-align:top}th{background:#f1f5f9}.meta{margin-bottom:10px;line-height:1.45}@media print{@page{size:A4;margin:12mm}}</style>
</head><body>${headerNoteHtml}${parts.join('\n')}</body></html>`;
}
