import { buildDocx, buildXlsx, type DocxBlock, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import type { ProjectParticipantsTemplate } from './acts';
import type { IdCompletenessReport, IdRegistryEntry } from './idPackage';

/** Статус передачи документа исполнительной документации заказчику. */
export type IdTransferStatus = 'ready' | 'transferred' | 'accepted';

export const ID_TRANSFER_STATUS_LABELS: Record<IdTransferStatus, string> = {
  ready: 'Готов',
  transferred: 'Передан',
  accepted: 'Принят заказчиком',
};

export const ID_TRANSFER_STATUS_ORDER: readonly IdTransferStatus[] = ['ready', 'transferred', 'accepted'];

export interface IdTransferDocumentState {
  status: IdTransferStatus;
  /** Дата передачи документа заказчику. */
  transferredDate: string | null;
  /** Дата приёмки документа заказчиком. */
  acceptedDate: string | null;
  note: string;
}

/** Акт приёма-передачи исполнительной документации заказчику (один на проект). */
export interface IdTransferRecord {
  projectId: string;
  actNumber: string;
  actDate: string;
  objectName: string;
  handedByRole: string;
  handedByName: string;
  handedByBasis: string;
  acceptedByRole: string;
  acceptedByName: string;
  acceptedByBasis: string;
  handedDate: string | null;
  acceptedDate: string | null;
  note: string;
  /** Статусы и даты по каждому документу описи, ключ — IdRegistryEntry.key. */
  documents: Record<string, IdTransferDocumentState>;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface IdTransferRow {
  key: string;
  index: number;
  category: IdRegistryEntry['category'];
  numberAndDate: string;
  title: string;
  registryStatusLabel: string;
  status: IdTransferStatus;
  statusLabel: string;
  transferredDate: string | null;
  acceptedDate: string | null;
  note: string;
}

export interface IdTransferSummary {
  total: number;
  readyCount: number;
  transferredCount: number;
  acceptedCount: number;
  completedPercent: number;
  notTransferred: IdTransferRow[];
  notAccepted: IdTransferRow[];
  missingChecklist: string[];
  alerts: string[];
}

export interface IdTransferView {
  rows: IdTransferRow[];
  summary: IdTransferSummary;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Создаёт черновик акта приёма-передачи с подстановкой реквизитов сторон из шаблона проекта. */
export function createIdTransferRecord(args: {
  projectId: string;
  projectName: string;
  participants?: ProjectParticipantsTemplate | null;
  actNumber?: string;
  today?: string;
}): IdTransferRecord {
  const now = new Date().toISOString();
  const today = args.today ?? now.slice(0, 10);
  const tpl = args.participants ?? null;
  return {
    projectId: args.projectId,
    actNumber: args.actNumber ?? '1',
    actDate: today,
    objectName: (tpl?.objectFullName ?? '').trim() || args.projectName,
    handedByRole: 'Генподрядчик / ПТО',
    handedByName: (tpl?.repContractor ?? '').trim() || (tpl?.repContractorQuality ?? '').trim(),
    handedByBasis: (tpl?.repContractorBasis ?? '').trim() || (tpl?.repContractorQualityBasis ?? '').trim(),
    acceptedByRole: 'Застройщик / технический заказчик',
    acceptedByName: (tpl?.repDeveloper ?? '').trim(),
    acceptedByBasis: (tpl?.repDeveloperBasis ?? '').trim(),
    handedDate: null,
    acceptedDate: null,
    note: '',
    documents: {},
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

/** Подставляет актуальные реквизиты и подписантов сторон из шаблона участников проекта. */
export function applyParticipantsToIdTransfer(
  record: IdTransferRecord,
  participants: ProjectParticipantsTemplate | null,
): IdTransferRecord {
  if (!participants) return record;
  return {
    ...record,
    objectName: participants.objectFullName.trim() || record.objectName,
    handedByName: participants.repContractor.trim() || participants.repContractorQuality.trim() || record.handedByName,
    handedByBasis: participants.repContractorBasis.trim() || participants.repContractorQualityBasis.trim() || record.handedByBasis,
    acceptedByName: participants.repDeveloper.trim() || record.acceptedByName,
    acceptedByBasis: participants.repDeveloperBasis.trim() || record.acceptedByBasis,
  };
}

export function validateIdTransferRecord(record: IdTransferRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!record.projectId?.trim()) errors.push('Не указан проект акта приёма-передачи.');
  if (!record.actNumber?.trim()) errors.push('Укажите номер акта приёма-передачи.');
  if (!record.actDate?.trim() || Number.isNaN(Date.parse(record.actDate))) errors.push('Укажите корректную дату акта.');
  if (!record.objectName?.trim()) errors.push('Укажите объект капитального строительства.');
  for (const [key, state] of Object.entries(record.documents ?? {})) {
    if (!ID_TRANSFER_STATUS_ORDER.includes(state.status)) errors.push(`Некорректный статус документа ${key}.`);
    if (state.transferredDate && Number.isNaN(Date.parse(state.transferredDate))) errors.push(`Некорректная дата передачи документа ${key}.`);
    if (state.acceptedDate && Number.isNaN(Date.parse(state.acceptedDate))) errors.push(`Некорректная дата приёмки документа ${key}.`);
  }
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('Некорректная ревизия акта.');
  return { valid: errors.length === 0, errors };
}

/**
 * Объединяет опись ИД (реестр документов) со статусами передачи и считает сводку
 * «что не передано / что передано, но не принято».
 */
export function buildIdTransferView(args: {
  report: IdCompletenessReport;
  record: IdTransferRecord | null;
}): IdTransferView {
  const { report, record } = args;
  const rows: IdTransferRow[] = report.entries.map(entry => {
    const state = record?.documents[entry.key];
    const status: IdTransferStatus = state?.status ?? 'ready';
    return {
      key: entry.key,
      index: entry.index,
      category: entry.category,
      numberAndDate: entry.numberAndDate,
      title: entry.title,
      registryStatusLabel: entry.statusLabel,
      status,
      statusLabel: ID_TRANSFER_STATUS_LABELS[status],
      transferredDate: state?.transferredDate ?? null,
      acceptedDate: state?.acceptedDate ?? null,
      note: state?.note ?? '',
    };
  });

  const readyCount = rows.filter(r => r.status === 'ready').length;
  const transferredCount = rows.filter(r => r.status === 'transferred').length;
  const acceptedCount = rows.filter(r => r.status === 'accepted').length;
  const notTransferred = rows.filter(r => r.status === 'ready');
  const notAccepted = rows.filter(r => r.status !== 'accepted');
  const completedPercent = rows.length > 0 ? Math.round((acceptedCount / rows.length) * 100) : 0;

  const alerts: string[] = [];
  if (notTransferred.length > 0) {
    alerts.push(`Не передано заказчику документов: ${notTransferred.length}. ${notTransferred.slice(0, 3).map(r => `${r.numberAndDate} — ${r.title}`).join('; ')}${notTransferred.length > 3 ? '…' : ''}`);
  }
  if (transferredCount > 0) {
    alerts.push(`Передано, но не принято заказчиком: ${transferredCount}. ${rows.filter(r => r.status === 'transferred').slice(0, 3).map(r => `${r.numberAndDate} — ${r.title}`).join('; ')}${transferredCount > 3 ? '…' : ''}`);
  }

  return {
    rows,
    summary: {
      total: rows.length,
      readyCount,
      transferredCount,
      acceptedCount,
      completedPercent,
      notTransferred,
      notAccepted,
      missingChecklist: report.missingChecklist,
      alerts,
    },
  };
}

/** Устанавливает статус документа и проставляет даты передачи/приёмки (оценочно: дата по умолчанию — сегодня). */
export function setDocumentTransferStatus(
  record: IdTransferRecord,
  key: string,
  status: IdTransferStatus,
  today = todayIso(),
): IdTransferRecord {
  const prev = record.documents[key];
  const next: IdTransferDocumentState = {
    status,
    transferredDate: status === 'ready' ? null : (prev?.transferredDate || record.handedDate || today),
    acceptedDate: status === 'accepted' ? (prev?.acceptedDate || record.acceptedDate || today) : null,
    note: prev?.note ?? '',
  };
  return { ...record, documents: { ...record.documents, [key]: next } };
}

/** Массово переводит все документы описи в статус «Передан» или «Принят заказчиком». */
export function setAllDocumentsStatus(
  record: IdTransferRecord,
  keys: readonly string[],
  status: IdTransferStatus,
  today = todayIso(),
): IdTransferRecord {
  const documents = { ...record.documents };
  for (const key of keys) {
    const prev = documents[key];
    documents[key] = {
      status,
      transferredDate: status === 'ready' ? null : (prev?.transferredDate || record.handedDate || today),
      acceptedDate: status === 'accepted' ? (prev?.acceptedDate || record.acceptedDate || today) : null,
      note: prev?.note ?? '',
    };
  }
  return { ...record, documents };
}

/** Устанавливает дату передачи или приёмки по конкретному документу. */
export function setDocumentField<K extends 'transferredDate' | 'acceptedDate' | 'note'>(
  record: IdTransferRecord,
  key: string,
  field: K,
  value: IdTransferDocumentState[K],
): IdTransferRecord {
  const prev = record.documents[key] ?? { status: 'ready' as IdTransferStatus, transferredDate: null, acceptedDate: null, note: '' };
  return { ...record, documents: { ...record.documents, [key]: { ...prev, [field]: value } } };
}

/** Акт приёма-передачи ИД в Word (.docx): реестр документов, статусы, даты и подписи сторон. */
export function buildIdTransferDocx(args: {
  projectName: string;
  record: IdTransferRecord;
  view: IdTransferView;
}): Blob {
  const { record, view } = args;
  const s = view.summary;
  const rows = view.rows.length > 0
    ? view.rows.map(r => [
      r.index,
      r.category,
      r.numberAndDate,
      r.title,
      r.statusLabel,
      r.transferredDate ?? '—',
      r.acceptedDate ?? '—',
      r.note || '—',
    ])
    : [['—', '—', '—', 'Документы описи не сформированы', '—', '—', '—', '—']];

  const blocks: DocxBlock[] = [
    { kind: 'title', text: 'АКТ ПРИЁМА-ПЕРЕДАЧИ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ', subtitle: `Объект: ${record.objectName || args.projectName}` },
    { kind: 'field', label: 'Номер и дата акта', value: `№ ${record.actNumber} от ${record.actDate}` },
    { kind: 'field', label: `Сдал: ${record.handedByRole}`, value: `${record.handedByName || '—'}${record.handedByBasis ? ` (${record.handedByBasis})` : ''}` },
    { kind: 'field', label: `Принял: ${record.acceptedByRole}`, value: `${record.acceptedByName || '—'}${record.acceptedByBasis ? ` (${record.acceptedByBasis})` : ''}` },
    { kind: 'field', label: 'Дата передачи / дата приёмки заказчиком', value: `${record.handedDate || '—'} / ${record.acceptedDate || '—'}` },
    { kind: 'field', label: 'Итог передачи комплекта', value: `Принято заказчиком ${s.acceptedCount} из ${s.total} (${s.completedPercent}%) · не передано: ${s.readyCount} · передано, но не принято: ${s.transferredCount}` },
    ...(record.note.trim() ? [{ kind: 'field' as const, label: 'Примечания', value: record.note.trim() }] : []),
    { kind: 'heading', text: `1. Реестр документов (${view.rows.length})`, level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Раздел', 'Номер и дата', 'Наименование документа', 'Статус', 'Передан', 'Принят', 'Примечание'],
      colWidthsPct: [5, 12, 15, 29, 14, 9, 9, 7],
      rows,
    },
    { kind: 'heading', text: `2. Что не передано (${s.notTransferred.length})`, level: 1 },
    ...(s.notTransferred.length > 0
      ? s.notTransferred.map((r, idx) => ({ kind: 'paragraph' as const, text: `${idx + 1}. ${r.numberAndDate} — ${r.title}` }))
      : [{ kind: 'paragraph' as const, text: 'Все документы реестра переданы заказчику.', bold: true }]),
    ...(s.transferredCount > 0
      ? [{ kind: 'paragraph' as const, text: `Передано, но не принято заказчиком: ${s.transferredCount} (${view.rows.filter(r => r.status === 'transferred').map(r => `${r.numberAndDate} — ${r.title}`).join('; ')}).` }]
      : []),
    { kind: 'heading', text: '3. Замечания по комплектности описи', level: 1 },
    ...(s.missingChecklist.length > 0
      ? s.missingChecklist.map((m, idx) => ({ kind: 'paragraph' as const, text: `${idx + 1}. ${m}` }))
      : [{ kind: 'paragraph' as const, text: 'Замечаний по комплектности нет.' }]),
    {
      kind: 'signatures',
      items: [
        { role: `Сдал: ${record.handedByRole}`, signer: record.handedByName, basis: record.handedByBasis || undefined },
        { role: `Принял: ${record.acceptedByRole}`, signer: record.acceptedByName, basis: record.acceptedByBasis || undefined },
      ],
    },
  ];
  return buildDocx({ blocks });
}

/** Акт приёма-передачи ИД в Excel (.xlsx): реестр со статусами и лист «Что не передано». */
export function buildIdTransferXlsx(args: {
  projectName: string;
  record: IdTransferRecord;
  view: IdTransferView;
}): Blob {
  const { record, view } = args;
  const s = view.summary;
  const sheetRows: XlsxSheetSpec['rows'] = [
    [{ value: `АКТ ПРИЁМА-ПЕРЕДАЧИ ИД · ${record.objectName || args.projectName}`, style: 'banner' }, '', '', '', '', '', '', ''],
    ['Номер и дата акта', `№ ${record.actNumber} от ${record.actDate}`, '', '', '', '', '', ''],
    ['Сдал', `${record.handedByRole}: ${record.handedByName || '—'}${record.handedByBasis ? ` (${record.handedByBasis})` : ''}`, '', '', '', '', '', ''],
    ['Принял', `${record.acceptedByRole}: ${record.acceptedByName || '—'}${record.acceptedByBasis ? ` (${record.acceptedByBasis})` : ''}`, '', '', '', '', '', ''],
    ['Дата передачи / приёмки', `${record.handedDate || '—'} / ${record.acceptedDate || '—'}`, '', '', '', '', '', ''],
    ['Итог', `Принято ${s.acceptedCount} из ${s.total} (${s.completedPercent}%); не передано ${s.readyCount}; передано, не принято ${s.transferredCount}`, '', '', '', '', '', ''],
    [],
    [
      { value: '№', style: 'header' },
      { value: 'Раздел', style: 'header' },
      { value: 'Номер и дата', style: 'header' },
      { value: 'Наименование документа', style: 'header' },
      { value: 'Статус', style: 'header' },
      { value: 'Передан', style: 'header' },
      { value: 'Принят', style: 'header' },
      { value: 'Примечание', style: 'header' },
    ],
    ...(view.rows.length > 0
      ? view.rows.map(r => [
        r.index,
        r.category,
        r.numberAndDate,
        r.title,
        { value: r.statusLabel, style: r.status === 'accepted' ? 'pass' as const : 'warn' as const },
        r.transferredDate ?? '',
        r.acceptedDate ?? '',
        r.note,
      ])
      : [[{ value: '—', style: 'text' as const }, '', '', 'Документы описи не сформированы', '', '', '', '']]),
  ];

  const notTransferredRows: XlsxSheetSpec['rows'] = [
    [{ value: `Что не передано · ${record.objectName || args.projectName}`, style: 'banner' }, '', '', ''],
    [{ value: '№', style: 'header' }, { value: 'Статус', style: 'header' }, { value: 'Номер и дата', style: 'header' }, { value: 'Документ', style: 'header' }],
    ...(s.notAccepted.length > 0
      ? s.notAccepted.map((r, i) => [
        i + 1,
        { value: r.statusLabel, style: r.status === 'ready' ? 'warn' as const : 'text' as const },
        r.numberAndDate,
        r.title,
      ])
      : [[1, 'Все документы', '', 'Все документы описи переданы и приняты заказчиком']]),
    [],
    [{ value: 'Замечания по комплектности описи', style: 'header' }, '', '', ''],
    ...(s.missingChecklist.length > 0
      ? s.missingChecklist.map((m, i) => [i + 1, m, '', ''])
      : [[1, 'Замечаний по комплектности нет', '', '']]),
  ];

  return buildXlsx([
    { name: 'Акт приёма-передачи', colWidths: [8, 18, 18, 42, 18, 12, 12, 20], rows: sheetRows },
    { name: 'Что не передано', colWidths: [6, 18, 18, 52], rows: notTransferredRows },
  ]);
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Печатная форма (A4) акта приёма-передачи ИД: реестр, «что не передано» и подписи сторон. */
export function buildIdTransferPrintHtml(args: {
  projectName: string;
  record: IdTransferRecord;
  view: IdTransferView;
  dateLabel?: string;
}): string {
  const { record, view } = args;
  const s = view.summary;
  const dateLabel = args.dateLabel ?? new Date().toLocaleDateString('ru-RU');

  const rowsHtml = view.rows.length > 0
    ? view.rows.map(r => `<tr>
<td>${r.index}</td>
<td>${esc(r.category)}</td>
<td>${esc(r.numberAndDate)}</td>
<td>${esc(r.title)}</td>
<td class="${r.status === 'accepted' ? 'ok' : r.status === 'ready' ? 'bad' : 'warn'}">${esc(r.statusLabel)}</td>
<td>${esc(r.transferredDate || '—')}</td>
<td>${esc(r.acceptedDate || '—')}</td>
<td>${esc(r.note || '—')}</td>
</tr>`).join('')
    : '<tr><td colspan="8">Документы описи не сформированы</td></tr>';

  const notTransferredHtml = s.notTransferred.length > 0
    ? `<ol>${s.notTransferred.map(r => `<li>${esc(r.numberAndDate)} — ${esc(r.title)}</li>`).join('')}</ol>`
    : '<p><b>Все документы реестра переданы заказчику.</b></p>';

  const transferredOnlyHtml = s.transferredCount > 0
    ? `<p>Передано, но ещё не принято заказчиком (${s.transferredCount}): ${view.rows.filter(r => r.status === 'transferred').map(r => `${esc(r.numberAndDate)} — ${esc(r.title)}`).join('; ')}.</p>`
    : '';

  const missingHtml = s.missingChecklist.length > 0
    ? `<ol>${s.missingChecklist.map(m => `<li>${esc(m)}</li>`).join('')}</ol>`
    : '<p>Замечаний по комплектности описи нет.</p>';

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Акт приёма-передачи ИД № ${esc(record.actNumber)}</title>
<style>
@page { size: A4; margin: 12mm; }
body { font-family: "Times New Roman", serif; font-size: 10pt; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 8px; }
h1 { font-size: 14pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10.5pt; color: #333; margin-bottom: 10px; }
h2 { font-size: 11.5pt; margin: 12px 0 6px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 8.8pt; }
th, td { border: 1px solid #777; padding: 3px 4px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
td.ok { background: #d1fae5; text-align: center; white-space: nowrap; }
td.bad { background: #fee2e2; text-align: center; white-space: nowrap; }
td.warn { background: #fef3c7; text-align: center; white-space: nowrap; }
.fields td:first-child { width: 42%; font-weight: 600; }
ul, ol { margin: 4px 0 8px; padding-left: 20px; }
li { margin-bottom: 3px; }
.sign { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 18px; font-size: 9.5pt; }
.sign .line { border-bottom: 1px solid #333; height: 22px; margin-bottom: 3px; }
.sign .basis { font-size: 8.5pt; color: #555; min-height: 12px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · приём-передача исполнительной документации</span><span>${esc(dateLabel)}</span></div>
<h1>АКТ ПРИЁМА-ПЕРЕДАЧИ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ</h1>
<div class="sub">${esc(record.objectName || args.projectName)} · № ${esc(record.actNumber)} от ${esc(record.actDate)}</div>

<table class="fields">
<tr><td>Сдал</td><td>${esc(record.handedByRole)}: ${esc(record.handedByName || '—')}${record.handedByBasis ? ` · ${esc(record.handedByBasis)}` : ''}</td></tr>
<tr><td>Принял</td><td>${esc(record.acceptedByRole)}: ${esc(record.acceptedByName || '—')}${record.acceptedByBasis ? ` · ${esc(record.acceptedByBasis)}` : ''}</td></tr>
<tr><td>Дата передачи / дата приёмки</td><td>${esc(record.handedDate || '—')} / ${esc(record.acceptedDate || '—')}</td></tr>
<tr><td>Итог передачи комплекта</td><td><b>Принято заказчиком ${s.acceptedCount} из ${s.total} (${s.completedPercent}%)</b> · не передано: ${s.readyCount} · передано, но не принято: ${s.transferredCount}</td></tr>
${record.note.trim() ? `<tr><td>Примечания</td><td>${esc(record.note.trim())}</td></tr>` : ''}
</table>

<h2>1. Реестр документов (${view.rows.length})</h2>
<table><thead><tr><th>№</th><th>Раздел</th><th>Номер и дата</th><th>Наименование документа</th><th>Статус</th><th>Передан</th><th>Принят</th><th>Примечание</th></tr></thead><tbody>${rowsHtml}</tbody></table>

<h2>2. Что не передано (${s.notTransferred.length})</h2>
${notTransferredHtml}
${transferredOnlyHtml}

<h2>3. Замечания по комплектности описи</h2>
${missingHtml}

<div class="sign">
  <div>
    <div class="basis">Сдал: ${esc(record.handedByRole)}</div>
    <div class="line"></div>
    <div>${esc(record.handedByName || 'подпись, Ф.И.О.')}</div>
    <div class="basis">${esc(record.handedByBasis || 'основание (приказ / доверенность)')}</div>
  </div>
  <div>
    <div class="basis">Принял: ${esc(record.acceptedByRole)}</div>
    <div class="line"></div>
    <div>${esc(record.acceptedByName || 'подпись, Ф.И.О.')}</div>
    <div class="basis">${esc(record.acceptedByBasis || 'основание (приказ / доверенность)')}</div>
  </div>
</div>
</body></html>`;
}
