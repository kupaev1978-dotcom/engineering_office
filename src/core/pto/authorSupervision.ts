import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';

/** Статус записи журнала авторского надзора. */
export type SupervisionStatus = 'open' | 'resolved' | 'verified';

export const SUPERVISION_STATUS_LABELS: Record<SupervisionStatus, string> = {
  open: 'Открыто',
  resolved: 'Устранено',
  verified: 'Принято',
};

export const SUPERVISION_STATUSES: readonly SupervisionStatus[] = ['open', 'resolved', 'verified'];

export interface SupervisionEntry {
  id: string;
  projectId: string;
  entryDate: string;
  authorName: string;
  authorOrg: string;
  authorRole: string;
  objectName: string;
  locationAxis: string;
  workDescription: string;
  remark: string;
  requirement: string;
  dueDate: string | null;
  status: SupervisionStatus;
  linkedInspectionId: string | null;
  attachmentsNote: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

/** Источник предписания. */
export type PrescriptionSource = 'author' | 'customer' | 'gosstroynadzor';

export const PRESCRIPTION_SOURCE_LABELS: Record<PrescriptionSource, string> = {
  author: 'Авторский надзор',
  customer: 'Застройщик / технический заказчик',
  gosstroynadzor: 'Государственный строительный надзор',
};

/** Статус предписания: выдано → устранено → проверено. */
export type PrescriptionStatus = 'issued' | 'resolved' | 'verified';

export const PRESCRIPTION_STATUS_LABELS: Record<PrescriptionStatus, string> = {
  issued: 'Выдано',
  resolved: 'Устранено',
  verified: 'Проверено',
};

export const PRESCRIPTION_STATUSES: readonly PrescriptionStatus[] = ['issued', 'resolved', 'verified'];

export interface PrescriptionRecord {
  id: string;
  projectId: string;
  source: PrescriptionSource;
  number: string;
  issueDate: string;
  issuedByOrg: string;
  issuedByName: string;
  issuedByBasis: string;
  addresseeOrg: string;
  addresseeName: string;
  objectName: string;
  locationAxis: string;
  violation: string;
  requirement: string;
  dueDate: string;
  status: PrescriptionStatus;
  linkedInspectionId: string | null;
  linkedActId: string | null;
  resolutionNote: string;
  resolvedDate: string | null;
  verifiedDate: string | null;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Черновик записи журнала авторского надзора. */
export function createSupervisionEntry(args: {
  projectId: string;
  projectName?: string;
  objectName?: string;
  authorOrg?: string;
  authorName?: string;
  authorRole?: string;
  today?: string;
}): SupervisionEntry {
  const now = new Date().toISOString();
  const today = args.today ?? todayIso();
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    entryDate: today,
    authorName: (args.authorName ?? '').trim(),
    authorOrg: (args.authorOrg ?? '').trim(),
    authorRole: (args.authorRole ?? 'Представитель авторского надзора').trim(),
    objectName: (args.objectName ?? args.projectName ?? '').trim(),
    locationAxis: '',
    workDescription: '',
    remark: '',
    requirement: '',
    dueDate: null,
    status: 'open',
    linkedInspectionId: null,
    attachmentsNote: '',
    note: '',
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

/** Черновик предписания (реестр предписаний). */
export function createPrescription(args: {
  projectId: string;
  projectName?: string;
  objectName?: string;
  source?: PrescriptionSource;
  issuedByOrg?: string;
  issuedByName?: string;
  addresseeOrg?: string;
  number?: string | number;
  today?: string;
}): PrescriptionRecord {
  const now = new Date().toISOString();
  const today = args.today ?? todayIso();
  const source = args.source ?? 'author';
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    source,
    number: String(args.number ?? '1'),
    issueDate: today,
    issuedByOrg: (args.issuedByOrg ?? (source === 'author' ? 'Проектная организация (авторский надзор)' : '')).trim(),
    issuedByName: (args.issuedByName ?? '').trim(),
    issuedByBasis: '',
    addresseeOrg: (args.addresseeOrg ?? 'Генподрядная организация').trim(),
    addresseeName: '',
    objectName: (args.objectName ?? args.projectName ?? '').trim(),
    locationAxis: '',
    violation: '',
    requirement: '',
    dueDate: today,
    status: 'issued',
    linkedInspectionId: null,
    linkedActId: null,
    resolutionNote: '',
    resolvedDate: null,
    verifiedDate: null,
    note: '',
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

const validIsoDate = (value: string) => Number.isFinite(Date.parse(value));

export function validateSupervisionEntry(record: SupervisionEntry): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!record.projectId?.trim()) errors.push('Не указан проект записи журнала.');
  if (!validIsoDate(record.entryDate)) errors.push('Укажите корректную дату записи журнала.');
  if (!record.authorName?.trim()) errors.push('Укажите автора записи (ФИО представителя авторского надзора).');
  if (!record.remark?.trim()) errors.push('Опишите замечание или отклонение.');
  if (!record.locationAxis?.trim() && !record.workDescription?.trim()) errors.push('Укажите место (оси, этаж, захватка) или наименование работ.');
  if (record.dueDate && !validIsoDate(record.dueDate)) errors.push('Некорректный срок устранения.');
  if (!['open', 'resolved', 'verified'].includes(record.status)) errors.push('Неизвестный статус записи журнала.');
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('Некорректная ревизия записи журнала.');
  return { valid: errors.length === 0, errors };
}

export function validatePrescription(record: PrescriptionRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!record.projectId?.trim()) errors.push('Не указан проект предписания.');
  if (!['author', 'customer', 'gosstroynadzor'].includes(record.source)) errors.push('Неизвестный источник предписания.');
  if (!record.number?.trim()) errors.push('Укажите номер предписания.');
  if (!validIsoDate(record.issueDate)) errors.push('Укажите корректную дату выдачи предписания.');
  if (!record.issuedByOrg?.trim()) errors.push('Укажите организацию, выдавшую предписание.');
  if (!record.addresseeOrg?.trim()) errors.push('Укажите адресата предписания.');
  if (!record.violation?.trim()) errors.push('Опишите выявленное нарушение.');
  if (!record.requirement?.trim()) errors.push('Укажите требование по устранению.');
  if (!validIsoDate(record.dueDate)) errors.push('Укажите корректный срок устранения.');
  if (!['issued', 'resolved', 'verified'].includes(record.status)) errors.push('Неизвестный статус предписания.');
  if (record.resolvedDate && !validIsoDate(record.resolvedDate)) errors.push('Некорректная дата устранения.');
  if (record.verifiedDate && !validIsoDate(record.verifiedDate)) errors.push('Некорректная дата проверки устранения.');
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('Некорректная ревизия предписания.');
  return { valid: errors.length === 0, errors };
}

export function isSupervisionEntryOverdue(entry: SupervisionEntry, today = todayIso()): boolean {
  return entry.status !== 'verified' && Boolean(entry.dueDate) && entry.dueDate! < today;
}

export function isPrescriptionOverdue(record: PrescriptionRecord, today = todayIso()): boolean {
  return record.status !== 'verified' && Boolean(record.dueDate) && record.dueDate < today;
}

export interface AuthorSupervisionSummary {
  entriesTotal: number;
  entriesOpen: number;
  entriesResolved: number;
  entriesVerified: number;
  entriesOverdue: number;
  prescriptionsTotal: number;
  prescriptionsIssued: number;
  prescriptionsResolved: number;
  prescriptionsVerified: number;
  prescriptionsOverdue: number;
  overdueEntries: SupervisionEntry[];
  overduePrescriptions: PrescriptionRecord[];
}

export function summarizeAuthorSupervision(
  entries: readonly SupervisionEntry[],
  prescriptions: readonly PrescriptionRecord[],
  today = todayIso(),
): AuthorSupervisionSummary {
  const overdueEntries = entries.filter(e => isSupervisionEntryOverdue(e, today));
  const overduePrescriptions = prescriptions.filter(p => isPrescriptionOverdue(p, today));
  return {
    entriesTotal: entries.length,
    entriesOpen: entries.filter(e => e.status === 'open').length,
    entriesResolved: entries.filter(e => e.status === 'resolved').length,
    entriesVerified: entries.filter(e => e.status === 'verified').length,
    entriesOverdue: overdueEntries.length,
    prescriptionsTotal: prescriptions.length,
    prescriptionsIssued: prescriptions.filter(p => p.status === 'issued').length,
    prescriptionsResolved: prescriptions.filter(p => p.status === 'resolved').length,
    prescriptionsVerified: prescriptions.filter(p => p.status === 'verified').length,
    prescriptionsOverdue: overduePrescriptions.length,
    overdueEntries,
    overduePrescriptions,
  };
}

export function sortSupervisionEntries(entries: readonly SupervisionEntry[]): SupervisionEntry[] {
  return [...entries].sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.updatedAt.localeCompare(a.updatedAt));
}

export function sortPrescriptions(records: readonly PrescriptionRecord[]): PrescriptionRecord[] {
  return [...records].sort((a, b) => b.issueDate.localeCompare(a.issueDate) || b.updatedAt.localeCompare(a.updatedAt));
}

function periodLabel(entries: readonly SupervisionEntry[]): string {
  if (entries.length === 0) return 'записи не вносились';
  const dates = entries.map(e => e.entryDate).filter(Boolean).sort();
  return `${dates[0] ?? '—'} — ${dates[dates.length - 1] ?? '—'}`;
}

function supervisionRow(entry: SupervisionEntry, index: number): string[] {
  return [
    String(index + 1),
    entry.entryDate,
    [entry.authorOrg, entry.authorName].filter(Boolean).join(' · ') || '—',
    [entry.locationAxis, entry.workDescription].filter(Boolean).join(' · ') || '—',
    entry.remark || '—',
    entry.requirement || '—',
    entry.dueDate || '—',
    SUPERVISION_STATUS_LABELS[entry.status],
  ];
}

/** Журнал авторского надзора в Word (.docx). */
export function buildSupervisionJournalDocx(projectName: string, entries: readonly SupervisionEntry[]): Blob {
  const sorted = sortSupervisionEntries(entries);
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'ЖУРНАЛ АВТОРСКОГО НАДЗОРА · ИНЖЕНЕРНЫЙ ОФИС PRO', align: 'right', small: true },
    { kind: 'title', text: 'ЖУРНАЛ АВТОРСКОГО НАДЗОРА', subtitle: `Проект: ${projectName} · Период: ${periodLabel(sorted)}` },
    { kind: 'field', label: 'Объект капитального строительства', value: sorted[0]?.objectName || projectName },
    { kind: 'field', label: 'Основание ведения', value: 'СП 48.13330.2019 (авторский надзор); договор на авторский надзор; приказ о назначении представителей' },
    { kind: 'heading', text: `Записи журнала (${sorted.length})`, level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Дата', 'Автор (организация, ФИО)', 'Место / работы', 'Замечание, отклонение', 'Требование', 'Срок', 'Статус'],
      colWidthsPct: [5, 11, 18, 16, 22, 16, 6, 6],
      rows: sorted.length
        ? sorted.map(supervisionRow)
        : [['—', '—', '—', '—', 'Записи журнала отсутствуют', '—', '—', '—']],
    },
    { kind: 'heading', text: 'Особые отметки', level: 2 },
    ...(sorted.filter(e => e.attachmentsNote.trim() || e.note.trim()).length
      ? sorted.filter(e => e.attachmentsNote.trim() || e.note.trim()).map(e => ({
        kind: 'paragraph' as const,
        text: `Запись от ${e.entryDate}: ${[e.attachmentsNote.trim() ? `вложения — ${e.attachmentsNote.trim()}` : '', e.note.trim() ? `примечание — ${e.note.trim()}` : ''].filter(Boolean).join('; ')}`,
        small: true,
      }))
      : [{ kind: 'paragraph' as const, text: 'Особых отметок нет.', small: true }]),
    { kind: 'heading', text: 'Подписи', level: 2 },
    {
      kind: 'signatures',
      items: [
        { role: 'Представитель авторского надзора (проектировщик)', signer: '' },
        { role: 'Представитель лица, осуществляющего строительство', signer: '' },
        { role: 'Представитель строительного контроля', signer: '' },
      ],
    },
    {
      kind: 'paragraph',
      text: 'Записи журнала авторского надзора подтверждают выявленные отклонения от проектной документации и сроки их устранения; после устранения делается отметка «Принято».',
      small: true,
      italic: true,
    },
  ];
  return buildDocx({ blocks });
}

function esc(text: unknown): string {
  return String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

/** Печатная форма журнала авторского надзора (A4, печать в PDF). */
export function buildSupervisionJournalPrintHtml(projectName: string, entries: readonly SupervisionEntry[], dateLabel?: string): string {
  const sorted = sortSupervisionEntries(entries);
  const printed = dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const rows = sorted.map((entry, index) => `<tr>
<td>${index + 1}</td>
<td>${esc(entry.entryDate)}</td>
<td>${esc([entry.authorOrg, entry.authorName].filter(Boolean).join(' · ') || '—')}</td>
<td>${esc([entry.locationAxis, entry.workDescription].filter(Boolean).join(' · ') || '—')}${entry.attachmentsNote.trim() ? `<br><span class="muted">Вложения: ${esc(entry.attachmentsNote)}</span>` : ''}</td>
<td>${esc(entry.remark || '—')}</td>
<td>${esc(entry.requirement || '—')}</td>
<td>${esc(entry.dueDate || '—')}</td>
<td class="${entry.status === 'verified' ? 'ok' : 'open'}">${esc(SUPERVISION_STATUS_LABELS[entry.status])}</td>
</tr>`).join('');

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Журнал авторского надзора · ${esc(projectName)}</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font-family: "Times New Roman", serif; font-size: 10pt; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 8px; }
h1 { font-size: 15pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10pt; color: #333; margin-bottom: 10px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9pt; }
th, td { border: 1px solid #777; padding: 3px 5px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
td.ok { background: #d1fae5; }
td.open { background: #fef3c7; }
.muted { font-size: 8.5pt; color: #555; }
.sign { display: flex; justify-content: space-between; margin-top: 22px; font-size: 10pt; }
.sign div { width: 30%; }
.line { border-bottom: 1px solid #333; height: 18px; margin-bottom: 3px; }
.note { font-size: 9pt; color: #555; margin-top: 10px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · журнал авторского надзора</span><span>${esc(printed)}</span></div>
<h1>ЖУРНАЛ АВТОРСКОГО НАДЗОРА</h1>
<div class="sub">Проект: ${esc(projectName)} · Объект: ${esc(sorted[0]?.objectName || projectName)} · Период: ${esc(periodLabel(sorted))}</div>
<p class="muted">Основание: СП 48.13330.2019 (авторский надзор); договор на авторский надзор; приказ о назначении представителей.</p>
<table>
<thead><tr><th>№</th><th>Дата</th><th>Автор (организация, ФИО)</th><th>Место / работы</th><th>Замечание, отклонение</th><th>Требование</th><th>Срок</th><th>Статус</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8">Записи журнала отсутствуют</td></tr>'}</tbody>
</table>
<div class="sign">
  <div><div class="line"></div>Представитель авторского надзора</div>
  <div><div class="line"></div>Производитель работ</div>
  <div><div class="line"></div>Строительный контроль</div>
</div>
<p class="note">Записи журнала подтверждают выявленные отклонения и сроки устранения; после устранения делается отметка «Принято».</p>
</body></html>`;
}

function prescriptionFields(record: PrescriptionRecord): Array<[string, string]> {
  return [
    ['Источник предписания', PRESCRIPTION_SOURCE_LABELS[record.source]],
    ['Номер и дата выдачи', `№ ${record.number} от ${record.issueDate}`],
    ['Объект капитального строительства', record.objectName || '—'],
    ['Место выявления (оси, этаж, захватка)', record.locationAxis || '—'],
    ['Выдал (организация, ФИО)', [record.issuedByOrg, record.issuedByName].filter(Boolean).join(' · ') || '—'],
    ['Основание полномочий', record.issuedByBasis || '—'],
    ['Адресат (организация, ФИО)', [record.addresseeOrg, record.addresseeName].filter(Boolean).join(' · ') || '—'],
    ['Выявленное нарушение', record.violation || '—'],
    ['Требование по устранению', record.requirement || '—'],
    ['Срок устранения', record.dueDate || '—'],
    ['Статус', `${PRESCRIPTION_STATUS_LABELS[record.status]}${record.resolvedDate ? ` · устранено ${record.resolvedDate}` : ''}${record.verifiedDate ? ` · проверено ${record.verifiedDate}` : ''}`],
    ['Отметка об устранении', record.resolutionNote || '—'],
  ];
}

/** Предписание в Word (.docx). */
export function buildPrescriptionDocx(record: PrescriptionRecord, projectName: string): Blob {
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'ПРЕДПИСАНИЕ · ИНЖЕНЕРНЫЙ ОФИС PRO', align: 'right', small: true },
    { kind: 'title', text: `ПРЕДПИСАНИЕ № ${record.number}`, subtitle: `${PRESCRIPTION_SOURCE_LABELS[record.source]} · Проект: ${projectName}` },
    ...prescriptionFields(record).map(([label, value]) => ({ kind: 'field' as const, label, value })),
    { kind: 'heading', text: 'Требование по устранению', level: 1 },
    { kind: 'paragraph', text: record.requirement || '—' },
    { kind: 'heading', text: 'Отметка о выполнении', level: 2 },
    { kind: 'field', label: 'Устранено (дата)', value: record.resolvedDate || '____________________' },
    { kind: 'field', label: 'Результат проверки устранения', value: record.resolutionNote || '________________________________________' },
    { kind: 'field', label: 'Проверено (дата)', value: record.verifiedDate || '____________________' },
    { kind: 'signatures', items: [
      { role: `Выдал: ${record.issuedByOrg || 'представитель надзора'}`, signer: record.issuedByName || '' },
      { role: `Принял: ${record.addresseeOrg || 'производитель работ'}`, signer: record.addresseeName || '' },
    ] },
  ];
  return buildDocx({ blocks });
}

/** Печатная форма предписания (A4, печать в PDF). */
export function buildPrescriptionPrintHtml(record: PrescriptionRecord, projectName: string, dateLabel?: string): string {
  const printed = dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const rows = prescriptionFields(record).map(([label, value]) => `<tr><td>${esc(label)}</td><td>${esc(value)}</td></tr>`).join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Предписание № ${esc(record.number)}</title>
<style>
@page { size: A4; margin: 15mm 15mm 15mm 20mm; }
body { font-family: "Times New Roman", serif; font-size: 11pt; color: #111; margin: 0; line-height: 1.4; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 10px; }
h1 { font-size: 15pt; text-align: center; margin: 6px 0 2px; }
.sub { text-align: center; font-size: 10pt; color: #333; margin-bottom: 12px; }
table { width: 100%; border-collapse: collapse; font-size: 10pt; margin-bottom: 10px; }
td { border: 1px solid #777; padding: 4px 6px; vertical-align: top; }
td:first-child { width: 34%; font-weight: 600; background: #f3f5f8; }
h2 { font-size: 12pt; margin: 12px 0 6px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
.sign { display: flex; justify-content: space-between; margin-top: 26px; font-size: 10pt; }
.sign div { width: 46%; }
.line { border-bottom: 1px solid #333; height: 20px; margin-bottom: 3px; }
.muted { font-size: 8.5pt; color: #555; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · предписание</span><span>${esc(printed)}</span></div>
<h1>ПРЕДПИСАНИЕ № ${esc(record.number)}</h1>
<div class="sub">${esc(PRESCRIPTION_SOURCE_LABELS[record.source])} · Проект: ${esc(projectName)}</div>
<table>${rows}</table>
<h2>Требование по устранению</h2>
<p>${esc(record.requirement || '—')}</p>
<h2>Отметка о выполнении</h2>
<p>Устранено: ${esc(record.resolvedDate || '________________')} · Проверено: ${esc(record.verifiedDate || '________________')}</p>
<p>${esc(record.resolutionNote || 'Результат проверки устранения: ________________________________')}</p>
<div class="sign">
  <div><div class="line"></div>Выдал: ${esc(record.issuedByName || record.issuedByOrg || '________________')}<br><span class="muted">${esc(record.issuedByOrg || '')}</span></div>
  <div><div class="line"></div>Принял: ${esc(record.addresseeName || record.addresseeOrg || '________________')}<br><span class="muted">${esc(record.addresseeOrg || '')}</span></div>
</div>
</body></html>`;
}

/** Реестр предписаний в Word (.docx). */
export function buildPrescriptionsRegisterDocx(projectName: string, records: readonly PrescriptionRecord[]): Blob {
  const sorted = sortPrescriptions(records);
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'РЕЕСТР ПРЕДПИСАНИЙ · ИНЖЕНЕРНЫЙ ОФИС PRO', align: 'right', small: true },
    { kind: 'title', text: 'РЕЕСТР ПРЕДПИСАНИЙ', subtitle: `Проект: ${projectName} · Записей: ${sorted.length}` },
    {
      kind: 'table',
      headers: ['№', 'Дата', 'Источник', 'Кому выдано', 'Место', 'Нарушение и требование', 'Срок', 'Статус'],
      colWidthsPct: [5, 10, 14, 16, 12, 27, 8, 8],
      rows: sorted.length
        ? sorted.map((record, index) => [
          `${index + 1}. № ${record.number}`,
          record.issueDate,
          PRESCRIPTION_SOURCE_LABELS[record.source],
          record.addresseeOrg || '—',
          record.locationAxis || '—',
          [record.violation, record.requirement].filter(Boolean).join(' → ') || '—',
          record.dueDate,
          PRESCRIPTION_STATUS_LABELS[record.status],
        ])
        : [['—', '—', '—', '—', '—', 'Предписания не зарегистрированы', '—', '—']],
    },
    { kind: 'paragraph', text: 'Реестр ведётся в хронологическом порядке выдачи предписаний; статус «Проверено» подтверждает устранение нарушения.', small: true, italic: true },
  ];
  return buildDocx({ blocks });
}

/** Печатная форма реестра предписаний (A4 landscape). */
export function buildPrescriptionsRegisterPrintHtml(projectName: string, records: readonly PrescriptionRecord[], dateLabel?: string): string {
  const sorted = sortPrescriptions(records);
  const printed = dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const rows = sorted.map((record, index) => `<tr>
<td>${index + 1}</td>
<td>№ ${esc(record.number)} от ${esc(record.issueDate)}</td>
<td>${esc(PRESCRIPTION_SOURCE_LABELS[record.source])}</td>
<td>${esc(record.addresseeOrg || '—')}</td>
<td>${esc(record.locationAxis || '—')}</td>
<td>${esc(record.violation || '—')}${record.requirement ? `<br><b>Требование:</b> ${esc(record.requirement)}` : ''}</td>
<td>${esc(record.dueDate)}</td>
<td class="${record.status === 'verified' ? 'ok' : 'open'}">${esc(PRESCRIPTION_STATUS_LABELS[record.status])}</td>
</tr>`).join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Реестр предписаний · ${esc(projectName)}</title>
<style>
@page { size: A4 landscape; margin: 12mm; }
body { font-family: "Times New Roman", serif; font-size: 10pt; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 8px; }
h1 { font-size: 15pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10pt; color: #333; margin-bottom: 10px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9pt; }
th, td { border: 1px solid #777; padding: 3px 5px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
td.ok { background: #d1fae5; }
td.open { background: #fef3c7; }
.muted { font-size: 9pt; color: #555; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · реестр предписаний</span><span>${esc(printed)}</span></div>
<h1>РЕЕСТР ПРЕДПИСАНИЙ</h1>
<div class="sub">Проект: ${esc(projectName)} · Записей: ${sorted.length}</div>
<table>
<thead><tr><th>№</th><th>Предписание</th><th>Источник</th><th>Кому</th><th>Место</th><th>Нарушение и требование</th><th>Срок</th><th>Статус</th></tr></thead>
<tbody>${rows || '<tr><td colspan="8">Предписания не зарегистрированы</td></tr>'}</tbody>
</table>
<p class="muted">Реестр ведётся в хронологическом порядке выдачи; статус «Проверено» подтверждает устранение нарушения.</p>
</body></html>`;
}
