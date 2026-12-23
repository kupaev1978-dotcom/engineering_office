import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import type { ProjectParticipantsTemplate } from './acts';

/** Вид извещения/уведомления по СП 48.13330.2019 п. 6.2.3. */
export type NoticeKind = 'start' | 'finish' | 'suspend' | 'resume';

export const NOTICE_KIND_LABELS: Record<NoticeKind, string> = {
  start: 'Извещение о начале строительства',
  finish: 'Уведомление об окончании работ',
  suspend: 'Извещение о приостановлении строительства',
  resume: 'Извещение о возобновлении строительства',
};

export const NOTICE_KINDS: readonly NoticeKind[] = ['start', 'finish', 'suspend', 'resume'];

export type NoticeSendStatus = 'draft' | 'sent' | 'delivered';

export const NOTICE_STATUS_LABELS: Record<NoticeSendStatus, string> = {
  draft: 'Подготовлено',
  sent: 'Отправлено',
  delivered: 'Доставлено / получено',
};

export const NOTICE_STATUSES: readonly NoticeSendStatus[] = ['draft', 'sent', 'delivered'];

export interface ConstructionNoticeRecord {
  id: string;
  projectId: string;
  kind: NoticeKind;
  number: string;
  noticeDate: string;
  objectName: string;
  objectAddress: string;
  basis: string;
  senderOrg: string;
  senderName: string;
  senderBasis: string;
  addresseeOrg: string;
  addresseeName: string;
  addresseeAddress: string;
  /** Дата начала / окончания / приостановления / возобновления работ. */
  eventDate: string | null;
  workScope: string;
  /** Перечень приложений (вложений) к извещению. */
  attachments: string;
  deliveryMethod: string;
  status: NoticeSendStatus;
  sentDate: string | null;
  deliveryDate: string | null;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

/** Подпись поля даты события для каждого вида извещения. */
export function noticeEventDateLabel(kind: NoticeKind): string {
  switch (kind) {
    case 'start': return 'Дата начала строительства';
    case 'finish': return 'Дата окончания работ';
    case 'suspend': return 'Дата приостановления работ';
    default: return 'Дата возобновления работ';
  }
}

export function defaultNoticeAttachments(kind: NoticeKind): string {
  switch (kind) {
    case 'start':
      return [
        '1. Копия разрешения на строительство;',
        '2. Проектная документация, получившая положительное заключение экспертизы;',
        '3. Положительное заключение экспертизы проектной документации;',
        '4. Приказ о назначении лиц, осуществляющих строительный контроль.',
      ].join('\n');
    case 'finish':
      return [
        '1. Акт приёмки законченного строительством объекта (КС-11);',
        '2. Акт приёмки объекта в эксплуатацию (КС-14) — при наличии;',
        '3. Исполнительная документация по объекту;',
        '4. Заключение органа государственного строительного надзора — при наличии.',
      ].join('\n');
    case 'suspend':
      return [
        '1. Приказ о приостановлении строительства;',
        '2. Уведомление подрядной организации о приостановлении работ;',
        '3. Ведомость выполненных работ на дату приостановки.',
      ].join('\n');
    default:
      return [
        '1. Приказ о возобновлении строительства;',
        '2. Уведомление подрядной организации о возобновлении работ;',
        '3. Документы об устранении причин приостановки.',
      ].join('\n');
  }
}

/** Создаёт черновик извещения с подстановкой реквизитов проекта, застройщика и объекта. */
export function createConstructionNotice(args: {
  projectId: string;
  projectName: string;
  objectName?: string;
  objectAddress?: string;
  participants?: ProjectParticipantsTemplate | null;
  kind?: NoticeKind;
  number?: string | number;
  today?: string;
}): ConstructionNoticeRecord {
  const now = new Date().toISOString();
  const today = args.today ?? now.slice(0, 10);
  const tpl = args.participants ?? null;
  const kind: NoticeKind = args.kind ?? 'start';
  const objectName = (args.objectName ?? '').trim() || (tpl?.objectFullName ?? '').trim() || args.projectName;
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    kind,
    number: String(args.number ?? '1'),
    noticeDate: today,
    objectName,
    objectAddress: (args.objectAddress ?? '').trim(),
    basis: 'Разрешение на строительство № ___ от ___; договор подряда № ___ от ___',
    senderOrg: (tpl?.developerOrg ?? '').trim() || (tpl?.contractorOrg ?? '').trim(),
    senderName: (tpl?.repDeveloper ?? '').trim(),
    senderBasis: (tpl?.repDeveloperBasis ?? '').trim(),
    addresseeOrg: 'Орган государственного строительного надзора',
    addresseeName: '',
    addresseeAddress: '',
    eventDate: today,
    workScope: 'Строительство объекта капитального строительства',
    attachments: defaultNoticeAttachments(kind),
    deliveryMethod: 'Единая система электронного документооборота (ЭДО) / почтовое отправление',
    status: 'draft',
    sentDate: null,
    deliveryDate: null,
    note: '',
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

/** Подставляет актуальные реквизиты застройщика и объекта из шаблона проекта. */
export function applyParticipantsToNotice(
  record: ConstructionNoticeRecord,
  participants: ProjectParticipantsTemplate | null,
  objectName?: string,
  objectAddress?: string,
): ConstructionNoticeRecord {
  return {
    ...record,
    objectName: (objectName ?? '').trim() || participants?.objectFullName.trim() || record.objectName,
    objectAddress: (objectAddress ?? '').trim() || record.objectAddress,
    senderOrg: participants?.developerOrg.trim() || participants?.contractorOrg.trim() || record.senderOrg,
    senderName: participants?.repDeveloper.trim() || record.senderName,
    senderBasis: participants?.repDeveloperBasis.trim() || record.senderBasis,
  };
}

export function validateConstructionNotice(record: ConstructionNoticeRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!record.projectId?.trim()) errors.push('Не указан проект извещения.');
  if (!NOTICE_KINDS.includes(record.kind)) errors.push('Неизвестный вид извещения.');
  if (!record.number?.trim()) errors.push('Укажите номер извещения.');
  if (!record.noticeDate?.trim() || Number.isNaN(Date.parse(record.noticeDate))) errors.push('Укажите корректную дату извещения.');
  if (!record.objectName?.trim()) errors.push('Укажите наименование объекта капитального строительства.');
  if (!record.addresseeOrg?.trim()) errors.push('Укажите адресата (орган или организацию).');
  if (!NOTICE_STATUSES.includes(record.status)) errors.push('Неизвестный статус отправки.');
  if (record.eventDate && Number.isNaN(Date.parse(record.eventDate))) errors.push('Некорректная дата события (начала / окончания / приостановки / возобновления работ).');
  if (record.sentDate && Number.isNaN(Date.parse(record.sentDate))) errors.push('Некорректная дата отправки.');
  if (record.deliveryDate && Number.isNaN(Date.parse(record.deliveryDate))) errors.push('Некорректная дата доставки.');
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('Некорректная ревизия извещения.');
  return { valid: errors.length === 0, errors };
}

/** Текст извещения по существу (для Word и печати A4). */
export function noticeBodyParagraphs(record: ConstructionNoticeRecord): string[] {
  const objectPhrase = `«${record.objectName.trim() || 'объект капитального строительства'}»${record.objectAddress.trim() ? ` по адресу: ${record.objectAddress.trim()}` : ''}`;
  const eventDate = record.eventDate || '___';
  const paragraphs: string[] = [];
  if (record.workScope.trim()) {
    paragraphs.push(`Предмет извещения: ${record.workScope.trim()}.`);
  }
  if (record.kind === 'start') {
    paragraphs.push(
      `В соответствии с пунктом 6.2.3 СП 48.13330.2019 настоящим извещаем о начале строительства (реконструкции) объекта капитального строительства ${objectPhrase}.`,
      `Дата начала работ: ${eventDate}.`,
      `Строительство осуществляется на основании: ${record.basis.trim() || 'разрешения на строительство и договора подряда'}.`,
      'Просим зарегистрировать настоящее извещение и включить объект в перечень объектов, подлежащих государственному строительному надзору.',
    );
  } else if (record.kind === 'finish') {
    paragraphs.push(
      `В соответствии с пунктом 6.2.3 СП 48.13330.2019 настоящим уведомляем об окончании строительства (работ) на объекте капитального строительства ${objectPhrase}.`,
      `Дата окончания работ: ${eventDate}.`,
      `Объект выполнен в соответствии с проектной документацией, требованиями технических регламентов, СП и ГОСТ. Основание: ${record.basis.trim() || 'разрешение на строительство и договор подряда'}.`,
      'Просим назначить и провести итоговую проверку объекта.',
    );
  } else if (record.kind === 'suspend') {
    paragraphs.push(
      `В соответствии с пунктом 6.2.3 СП 48.13330.2019 настоящим извещаем о приостановлении строительства на объекте капитального строительства ${objectPhrase}.`,
      `Работы приостановлены с ${eventDate}.${record.note.trim() ? ` Причина: ${record.note.trim()}.` : ''}`,
      `Основание: ${record.basis.trim() || 'разрешение на строительство и договор подряда'}.`,
      'Просим учесть приостановление строительства при проведении государственного строительного надзора.',
    );
  } else {
    paragraphs.push(
      `В соответствии с пунктом 6.2.3 СП 48.13330.2019 настоящим извещаем о возобновлении строительства на объекте капитального строительства ${objectPhrase}.`,
      `Работы возобновлены с ${eventDate}.`,
      `Основание: ${record.basis.trim() || 'разрешение на строительство и договор подряда'}.`,
      'Просим возобновить государственный строительный надзор.',
    );
  }
  if (record.note.trim() && record.kind !== 'suspend') {
    paragraphs.push(`Примечание: ${record.note.trim()}.`);
  }
  return paragraphs;
}

function signatureItems(record: ConstructionNoticeRecord): Array<{ role: string; signer: string; basis?: string }> {
  return [
    {
      role: record.senderOrg.trim() || 'Заявитель (застройщик / технический заказчик)',
      signer: record.senderName.trim(),
      basis: record.senderBasis.trim() || undefined,
    },
    {
      role: `Отметка о получении: ${record.addresseeOrg.trim() || 'адресат'}`,
      signer: '',
      basis: 'Вх. № ___ от ___',
    },
  ];
}

/** Извещение (уведомление) в Word (.docx). */
export function buildNoticeDocx(record: ConstructionNoticeRecord): Blob {
  const blocks: DocxBlock[] = [
    {
      kind: 'title',
      text: NOTICE_KIND_LABELS[record.kind].toUpperCase(),
      subtitle: 'СП 48.13330.2019 п. 6.2.3 · уведомление органа государственного строительного надзора',
    },
    { kind: 'field', label: 'Номер и дата извещения', value: `№ ${record.number} от ${record.noticeDate}` },
    { kind: 'field', label: 'Объект капитального строительства', value: `${record.objectName}${record.objectAddress ? `, ${record.objectAddress}` : ''}` },
    { kind: 'field', label: 'Заявитель (застройщик / технический заказчик)', value: `${record.senderOrg || '—'}${record.senderName ? ` · ${record.senderName}` : ''}${record.senderBasis ? ` (${record.senderBasis})` : ''}` },
    { kind: 'field', label: 'Адресат', value: `${record.addresseeOrg || '—'}${record.addresseeName ? ` · ${record.addresseeName}` : ''}${record.addresseeAddress ? `, ${record.addresseeAddress}` : ''}` },
    { kind: 'field', label: 'Основание', value: record.basis.trim() || '—' },
    { kind: 'field', label: noticeEventDateLabel(record.kind), value: record.eventDate || '—' },
    { kind: 'field', label: 'Вложение (приложения)', value: record.attachments.trim() || '—' },
    { kind: 'field', label: 'Способ направления', value: record.deliveryMethod.trim() || '—' },
    {
      kind: 'field',
      label: 'Статус отправки',
      value: `${NOTICE_STATUS_LABELS[record.status]}${record.sentDate ? ` · отправлено ${record.sentDate}` : ''}${record.deliveryDate ? ` · доставлено ${record.deliveryDate}` : ''}`,
    },
    { kind: 'heading', text: 'Текст извещения', level: 1 },
    ...noticeBodyParagraphs(record).map(text => ({ kind: 'paragraph' as const, text })),
    { kind: 'heading', text: 'Приложения', level: 1 },
    { kind: 'paragraph', text: record.attachments.trim() || 'Приложения не указаны.' },
    { kind: 'signatures', items: signatureItems(record) },
  ];
  return buildDocx({ blocks });
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Печатная форма A4 извещения (уведомления) по СП 48.13330.2019 п. 6.2.3. */
export function buildNoticePrintHtml(record: ConstructionNoticeRecord, dateLabel?: string): string {
  const printed = dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const bodyHtml = noticeBodyParagraphs(record).map(p => `<p>${esc(p)}</p>`).join('');
  const attachmentsHtml = (record.attachments.trim() || 'Приложения не указаны.')
    .split('\n')
    .map(line => `<div>${esc(line)}</div>`)
    .join('');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(NOTICE_KIND_LABELS[record.kind])} № ${esc(record.number)}</title>
<style>
@page { size: A4; margin: 15mm; }
body { font-family: "Times New Roman", serif; font-size: 11pt; line-height: 1.45; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 10px; }
.sender { font-size: 10pt; margin-bottom: 14px; }
h1 { font-size: 14pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 9.5pt; color: #444; margin-bottom: 14px; }
.fields { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 9.5pt; }
.fields td { border: 1px solid #999; padding: 4px 6px; vertical-align: top; }
.fields td:first-child { width: 36%; font-weight: 600; background: #f3f5f8; }
.body p { margin: 0 0 6px; text-indent: 12mm; text-align: justify; }
h2 { font-size: 12pt; margin: 12px 0 6px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
.attach { font-size: 10pt; white-space: pre-wrap; }
.sign { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; font-size: 10pt; }
.sign .line { border-bottom: 1px solid #333; height: 22px; margin-bottom: 3px; }
.sign .basis { font-size: 8.5pt; color: #555; min-height: 12px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · извещения и уведомления по СП 48.13330</span><span>${esc(printed)}</span></div>
<div class="sender"><b>${esc(record.senderOrg || 'Заявитель (застройщик / технический заказчик)')}</b>${record.senderName ? ` · ${esc(record.senderName)}` : ''}</div>
<h1>${esc(NOTICE_KIND_LABELS[record.kind].toUpperCase())}</h1>
<div class="sub">№ ${esc(record.number)} от ${esc(record.noticeDate)}</div>
<table class="fields">
<tr><td>Адресат</td><td>${esc(record.addresseeOrg || '—')}${record.addresseeName ? ` · ${esc(record.addresseeName)}` : ''}${record.addresseeAddress ? `, ${esc(record.addresseeAddress)}` : ''}</td></tr>
<tr><td>Объект капитального строительства</td><td>${esc(record.objectName)}${record.objectAddress ? `, ${esc(record.objectAddress)}` : ''}</td></tr>
<tr><td>Основание</td><td>${esc(record.basis || '—')}</td></tr>
<tr><td>${esc(noticeEventDateLabel(record.kind))}</td><td>${esc(record.eventDate || '—')}</td></tr>
<tr><td>Способ направления</td><td>${esc(record.deliveryMethod || '—')}</td></tr>
<tr><td>Статус отправки</td><td>${esc(NOTICE_STATUS_LABELS[record.status])}${record.sentDate ? ` · отправлено ${esc(record.sentDate)}` : ''}${record.deliveryDate ? ` · доставлено ${esc(record.deliveryDate)}` : ''}</td></tr>
</table>
<div class="body">${bodyHtml}</div>
<h2>Приложения (вложение)</h2>
<div class="attach">${attachmentsHtml}</div>
<div class="sign">
  <div>
    <div class="basis">${esc(record.senderOrg || 'Заявитель')}</div>
    <div class="line"></div>
    <div>${esc(record.senderName || 'подпись, Ф.И.О.')}</div>
    <div class="basis">${esc(record.senderBasis || 'основание полномочий')}</div>
  </div>
  <div>
    <div class="basis">Отметка о получении: ${esc(record.addresseeOrg || 'адресат')}</div>
    <div class="line"></div>
    <div>Вх. № ___ от ___</div>
    <div class="basis">${esc(record.addresseeName || 'должность, Ф.И.О.')}</div>
  </div>
</div>
</body></html>`;
}
