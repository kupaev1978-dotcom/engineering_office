import type { WorkUnitLabel } from './model';
import { WORK_UNIT_LABELS } from './model';
import type { InspectionKind, FieldInspectionRecord } from './model';
import type { MaterialBatchRecord, MaterialBatchStatus } from './workLogs';

export type PassportFieldKey =
  | 'materialName'
  | 'standard'
  | 'batchNumber'
  | 'documentNumber'
  | 'date'
  | 'quantity'
  | 'unitLabel'
  | 'targetClass'
  | 'supplier';

export interface PassportExtract {
  materialName: string;
  manufacturer: string;
  supplier: string;
  grade: string;
  targetClass: string;
  standard: string;
  batchNumber: string;
  documentNumber: string;
  issueDate: string | null;
  deliveryDate: string | null;
  quantity: number | null;
  unitLabel: WorkUnitLabel | null;
  strength7dMPa: number | null;
  strength28dMPa: number | null;
  confidence: Record<PassportFieldKey, 'found' | 'missing'>;
  warnings: string[];
  rawText: string;
}

const MATERIAL_PATTERNS: readonly RegExp[] = [
  /(?:бетонн(?:ая|ой)\s+смес[ьи]|БСГ|бетон(?![А-Яа-яЁёA-Za-z]))[^\n]{0,80}/i,
  /(?:арматур[аы]|арматурн(?:ый|ая)\s+прокат)[^\n]{0,80}/i,
  /(?:цемент)[^\n]{0,60}/i,
  /(?:кирпич|газобетон|пеноблок|блок)[^\n]{0,60}/i,
  /(?:строительн(?:ый|ая)\s+)?раствор[^\n]{0,60}/i,
  /(?:сухая\s+)?смесь[^\n]{0,60}/i,
  /(?:плит[аы]|перемычк[аи]|сва[яи]|панел[ьи])[^\n]{0,60}/i,
  /(?:труб[аы]|профил[ьи]|лист|балк[аи]|швеллер|уголок)[^\n]{0,60}/i,
  /(?:утеплител[ьи]|минват[аы]|минеральн[а-я]*\s+ват[аы]|пеноплекс|пенопласт)[^\n]{0,60}/i,
  /(?:гидроизоляц[а-я]*|мастик[аи]|праймер|грунтовк[аи]|эмал[ьи]|краск[аи])[^\n]{0,60}/i,
  /(?:песок|щебень|гравий)[^\n]{0,60}/i,
];

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(line => line.replace(/[\t\u00A0]+/g, ' ').replace(/ {2,}/g, ' ').trim())
    .join('\n')
    .trim();
}

function normalizeUnit(raw: string | null | undefined): WorkUnitLabel | null {
  const token = (raw ?? '').toLowerCase().replace(/\s+/g, '').replace(/\.$/, '');
  if (!token) return null;
  if (['м3', 'м³', 'куб', 'кубм', 'куб.м'].includes(token)) return 'м³';
  if (['м2', 'м²', 'квм', 'кв.м'].includes(token)) return 'м²';
  if (['т', 'тн', 'тонн', 'тонна'].includes(token)) return 'т';
  if (['кг', 'килограмм'].includes(token)) return 'кг';
  if (['шт', 'штук'].includes(token)) return 'шт';
  if (['м', 'мп', 'м.п', 'погм', 'пог.м'].includes(token)) return 'м';
  return WORK_UNIT_LABELS.includes(token as WorkUnitLabel) ? token as WorkUnitLabel : null;
}

function parseDateToken(token: string): string | null {
  let day: number, month: number, year: number;
  const dotted = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(token);
  if (dotted) {
    day = Number(dotted[1]);
    month = Number(dotted[2]);
    year = Number(dotted[3]);
  } else {
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(token);
    if (!iso) return null;
    year = Number(iso[1]);
    month = Number(iso[2]);
    day = Number(iso[3]);
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function datesInLine(line: string): string[] {
  const tokens = line.match(/\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}-\d{1,2}-\d{1,2}/g) ?? [];
  return tokens.map(parseDateToken).filter((value): value is string => value !== null);
}

function cleanMaterialLine(line: string): string {
  let value = line.trim();
  const colon = value.indexOf(':');
  if (colon >= 0 && colon < 70) value = value.slice(colon + 1).trim();
  value = value.replace(/^(?:наименование(?:\s+продукции)?|продукция|материал|изделие)\s*[:\-]?\s*/i, '').trim();
  value = value.replace(/^[-•·]\s*/, '').replace(/[;]+$/, '').trim();
  return value.slice(0, 160);
}

function findMaterialName(lines: readonly string[]): string {
  for (const line of lines) {
    for (const pattern of MATERIAL_PATTERNS) {
      if (pattern.test(line)) {
        const cleaned = cleanMaterialLine(line);
        if (cleaned.length >= 3) return cleaned;
      }
    }
  }
  return '';
}

function findStandard(text: string): string {
  // \b в JS не работает с кириллицей (она не входит в \w), поэтому граница проверяется явно.
  const re = /(?:^|[^А-Яа-яЁёA-Za-z])(ГОСТ|ТУ|СТБ|EN)\s*(?:№\s*)?(\d[\dA-Za-zА-Яа-яЁё]*(?:[.\-–]\d{1,8})*)/gim;
  const match = re.exec(text);
  if (!match) return '';
  return `${match[1].toUpperCase()} ${match[2].replace(/\s+/g, '')}`;
}

function findBatchNumber(lines: readonly string[]): string {
  for (const line of lines) {
    const match = /(?:парти[яию]|плавк[аи]|замес[ау]?|batch)[^А-Яа-яA-Za-z0-9№N]{0,10}(?:№|N|номер)?\s*[:№]?\s*([A-Za-zА-Яа-я0-9][A-Za-zА-Яа-я0-9\-_/]{0,25})/i.exec(line);
    if (match && match[1] && !/^(номер|no)$/i.test(match[1])) return match[1].replace(/[.,;]+$/, '');
  }
  return '';
}

function findDocumentNumber(lines: readonly string[]): string {
  const line = lines.find(item => /(паспорт|сертификат|декларац|протокол)/i.test(item));
  if (!line) return '';
  const explicit = /№\s*([A-Za-zА-Яа-я0-9][A-Za-zА-Яа-я0-9\-_/.]{0,30})/.exec(line);
  if (explicit) return explicit[1].replace(/[.,;]+$/, '');
  const labeled = /(?:номер|N|No)\s*[:.]?\s*([A-Za-zА-Яа-я0-9][A-Za-zА-Яа-я0-9\-_/.]{0,30})/i.exec(line);
  return labeled ? labeled[1].replace(/[.,;]+$/, '') : '';
}

function findLabeledStart(lines: readonly string[], labels: readonly string[]): string {
  for (const line of lines) {
    const lower = line.toLowerCase();
    for (const label of labels) {
      const index = lower.indexOf(label);
      if (index < 0) continue;
      const rest = line.slice(index + label.length).replace(/^[\s:№-]+/, '').replace(/[;,]+$/, '').trim();
      if (rest) return rest.slice(0, 120);
    }
  }
  return '';
}

function findQuantity(lines: readonly string[], text: string): { quantity: number | null; unitLabel: WorkUnitLabel | null } {
  const linePattern = /(?:количество|кол-во|объ[её]м|масса(?:\s+нетто)?|вес(?:\s+нетто)?|нетто)[^0-9\n]{0,25}(\d+(?:[.,]\d+)?)\s*([A-Za-zА-Яа-я0-9³²]{1,4})?/i;
  const unitInLine = /(?:^|[^А-Яа-яA-Za-z])(м3|м³|м2|м²|тн|кг|шт|т|м)(?=$|[^А-Яа-яA-Za-z])/i;
  // «м3»/«м2» содержат цифру, из-за которой она попадала в количество — перед разбором числа убираем единицу из строки.
  const digitUnit = /(?:^|[^А-Яа-яA-Za-z])(?:м3|м2)(?=$|[^А-Яа-яA-Za-z])/gi;
  for (const line of lines) {
    const unitMatch = unitInLine.exec(line);
    const withoutUnit = line.replace(digitUnit, ' ');
    const match = linePattern.exec(withoutUnit);
    if (!match) continue;
    const quantity = Number(match[1].replace(',', '.'));
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    let unit = normalizeUnit(match[2] ?? null);
    if (!unit && unitMatch) unit = normalizeUnit(unitMatch[1]);
    return { quantity, unitLabel: unit };
  }
  const fallback = /(\d+(?:[.,]\d+)?)\s*(м3|м³|м2|м²|тн|кг|шт|т|м)(?=$|[^А-Яа-яA-Za-z])/i.exec(text);
  if (fallback) {
    const quantity = Number(fallback[1].replace(',', '.'));
    if (Number.isFinite(quantity) && quantity > 0) {
      return { quantity, unitLabel: normalizeUnit(fallback[2]) };
    }
  }
  return { quantity: null, unitLabel: null };
}

function findStrength(text: string, days: 7 | 28): number | null {
  const patterns = [
    new RegExp(`(?:^|[^0-9])${days}\\s*(?:сут(?:ок|ки|\\.)?)[^0-9\\n]{0,15}(\\d+(?:[.,]\\d+)?)\\s*МПа`, 'i'),
    new RegExp(`${days}\\s*[- ]?суточн[а-я]*[^0-9\\n]{0,15}(\\d+(?:[.,]\\d+)?)\\s*МПа`, 'i'),
    new RegExp(`прочность[^\\n\\d]{0,25}${days}\\s*сут[^0-9\\n]{0,15}(\\d+(?:[.,]\\d+)?)\\s*МПа`, 'i'),
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match) {
      const value = Number(match[1].replace(',', '.'));
      if (Number.isFinite(value) && value >= 0) return value;
    }
  }
  return null;
}

function findGrade(materialName: string, text: string): { grade: string; targetClass: string } {
  const materialLower = materialName.toLowerCase();
  const concretePreferred = /(бетон|смес|раствор)/.test(materialLower);
  const steelPreferred = /(арматур|стал|метал|прокат|балк|профил|лист|труб|швеллер)/.test(materialLower);
  const concreteMatch = /(?:^|[^А-Яа-яA-Za-z])([BВ]\s?\d{1,2}(?:[.,]\d)?)(?![0-9])/.exec(text);
  const steelMatch = /(?:^|[^А-Яа-яA-Za-z0-9])([АA]\s?\d{3,4}(?:[СC])?|[СC]\s?\d{3}(?:К)?)(?![А-Яа-яA-Za-z0-9])/.exec(text);
  let grade = '';
  if (steelPreferred && steelMatch) {
    grade = steelMatch[1].replace(/\s+/g, '');
  } else if (concretePreferred && concreteMatch) {
    grade = `B${concreteMatch[1].replace(/\s+/g, '').replace(/^[BВ]/, '').replace(',', '.')}`;
  } else if (steelMatch) {
    grade = steelMatch[1].replace(/\s+/g, '');
  } else if (concreteMatch) {
    grade = `B${concreteMatch[1].replace(/\s+/g, '').replace(/^[BВ]/, '').replace(',', '.')}`;
  }
  if (!grade) return { grade: '', targetClass: '' };
  const extras: string[] = [];
  for (const re of [/\bW\s?\d{1,2}\b/gi, /\bF\s?\d{2,3}\b/gi]) {
    const match = re.exec(text);
    if (match) extras.push(match[0].replace(/\s+/g, '').toUpperCase());
  }
  return { grade, targetClass: [grade, ...extras].join(' ') };
}

/** Разбирает текст паспорта или сертификата (OCR или введённый вручную): марка, ГОСТ, партия, дата, количество. */
export function parsePassportText(rawText: string): PassportExtract {
  const normalized = normalizeText(rawText);
  const lines = normalized.split('\n').map(line => line.trim()).filter(Boolean);
  const warnings: string[] = [];

  const materialName = findMaterialName(lines);
  const standard = findStandard(normalized);
  const batchNumber = findBatchNumber(lines);
  const documentNumber = findDocumentNumber(lines);
  let manufacturer = findLabeledStart(lines, ['изготовитель', 'производитель', 'завод-изготовитель']);
  if (!manufacturer) {
    const orgLine = lines.find(line => /^(?:ООО|АО|ПАО|ЗАО|ОАО|ИП)(?![А-Яа-яЁёA-Za-z])/i.test(line));
    if (orgLine) manufacturer = orgLine.slice(0, 120);
  }
  const supplierLabeled = findLabeledStart(lines, ['поставщик']);
  const supplier = supplierLabeled || manufacturer;

  let issueDate: string | null = null;
  let deliveryDate: string | null = null;
  for (const line of lines) {
    const lower = line.toLowerCase();
    const dates = datesInLine(line);
    if (dates.length === 0) continue;
    if (!deliveryDate && /(поставк|отгрузк|прибыт|доставк|получен)/.test(lower)) {
      deliveryDate = dates[0];
      continue;
    }
    if (!issueDate && /(изготовлен|выпуск|выдан|выдачи|составлен|дата паспорта|дата протокол)/.test(lower)) {
      issueDate = dates[0];
    }
  }
  if (!issueDate) {
    for (const line of lines) {
      if (/(годен до|срок годности|действителен до|годности)/i.test(line)) continue;
      const dates = datesInLine(line);
      if (dates.length > 0) {
        issueDate = dates[0];
        break;
      }
    }
  }

  const { quantity, unitLabel } = findQuantity(lines, normalized);
  const strength7dMPa = findStrength(normalized, 7);
  const strength28dMPa = findStrength(normalized, 28);
  const { grade, targetClass } = findGrade(materialName, normalized);

  const found = (value: string | number | null | undefined): 'found' | 'missing' => (
    value !== null && value !== undefined && value !== '' && value !== 0 ? 'found' : 'missing'
  );
  const confidence: Record<PassportFieldKey, 'found' | 'missing'> = {
    materialName: found(materialName),
    standard: found(standard),
    batchNumber: found(batchNumber),
    documentNumber: found(documentNumber),
    date: found(issueDate ?? deliveryDate),
    quantity: found(quantity),
    unitLabel: found(unitLabel),
    targetClass: found(targetClass),
    supplier: found(supplier),
  };

  if (normalized.length < 20) warnings.push('Текст слишком короткий — проверьте качество фото и распознавание.');
  if (!materialName) warnings.push('Не найдено наименование материала — укажите вручную.');
  if (!standard) warnings.push('Не найден ГОСТ / ТУ — проверьте нормативный документ.');
  if (!batchNumber) warnings.push('Не найден номер партии — можно присвоить автоматически.');
  if (!documentNumber) warnings.push('Не найден номер паспорта / сертификата.');
  if (!issueDate && !deliveryDate) warnings.push('Не найдена дата — будет подставлена текущая дата.');
  if (quantity === null) warnings.push('Не найдено количество — проверьте перед сохранением.');
  if (!unitLabel) warnings.push('Не найдена единица измерения — проверьте вручную.');
  if (!targetClass) warnings.push('Не найдена марка / класс — проверьте вручную.');
  if (!supplier) warnings.push('Не найден поставщик / изготовитель.');

  return {
    materialName,
    manufacturer,
    supplier,
    grade,
    targetClass,
    standard,
    batchNumber,
    documentNumber,
    issueDate,
    deliveryDate,
    quantity,
    unitLabel,
    strength7dMPa,
    strength28dMPa,
    confidence,
    warnings,
    rawText: normalized,
  };
}

export function emptyPassportExtract(): PassportExtract {
  return parsePassportText('');
}

export interface PassportBatchOverrides {
  projectId: string;
  elementId?: string | null;
  status?: MaterialBatchStatus;
  materialName?: string;
  supplier?: string;
  batchNumber?: string;
  invoiceRef?: string;
  deliveryDate?: string;
  quantity?: number;
  unitLabel?: WorkUnitLabel;
  targetClass?: string;
  strength7dMPa?: number | null;
  strength28dMPa?: number | null;
  note?: string;
  now?: string;
}

/** Создаёт запись партии ЖВК по результату OCR паспорта (с учётом ручных правок в форме). */
export function buildBatchFromPassport(extract: PassportExtract, overrides: PassportBatchOverrides): MaterialBatchRecord {
  const now = overrides.now ?? new Date().toISOString();
  const today = now.slice(0, 10);
  const deliveryDate = overrides.deliveryDate?.trim() || extract.deliveryDate || extract.issueDate || today;
  const noteParts = [
    extract.documentNumber ? `Паспорт № ${extract.documentNumber}` : '',
    extract.standard || '',
    overrides.note?.trim() ?? '',
  ].filter(Boolean);
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: overrides.projectId,
    elementId: overrides.elementId ?? null,
    materialName: overrides.materialName?.trim() || extract.materialName || 'Материал по паспорту',
    supplier: overrides.supplier?.trim() || extract.supplier || extract.manufacturer,
    batchNumber: overrides.batchNumber?.trim() || extract.batchNumber || `OCR-${today.replace(/-/g, '')}`,
    invoiceRef: overrides.invoiceRef?.trim() || extract.documentNumber,
    deliveryDate,
    quantity: overrides.quantity !== undefined && Number.isFinite(overrides.quantity)
      ? overrides.quantity
      : (extract.quantity ?? 0),
    unitLabel: overrides.unitLabel ?? extract.unitLabel ?? 'шт',
    strength7dMPa: overrides.strength7dMPa !== undefined ? overrides.strength7dMPa : extract.strength7dMPa,
    strength28dMPa: overrides.strength28dMPa !== undefined ? overrides.strength28dMPa : extract.strength28dMPa,
    targetClass: overrides.targetClass?.trim() || extract.targetClass,
    status: overrides.status ?? 'pending',
    note: noteParts.join(' · '),
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

/** Создаёт запись входного контроля (kind: input-control) по распознанному паспорту. */
export function buildInputControlInspectionFromPassport(args: {
  projectId: string;
  batch: MaterialBatchRecord;
  extract: PassportExtract;
  elementLabel?: string;
  title?: string;
  description?: string;
  responsible?: string;
  dueDate?: string | null;
  photoAttachmentId?: string | null;
  kind?: InspectionKind;
  now?: string;
}): FieldInspectionRecord {
  const now = args.now ?? new Date().toISOString();
  const { batch, extract } = args;
  const title = args.title?.trim()
    || `Входной контроль: ${batch.materialName}${batch.batchNumber ? ` · партия ${batch.batchNumber}` : ''}`;
  const descriptionLines = [
    args.description?.trim() ?? '',
    extract.documentNumber ? `Паспорт / сертификат № ${extract.documentNumber}` : '',
    extract.standard ? `Норматив: ${extract.standard}` : '',
    `Количество: ${batch.quantity} ${batch.unitLabel}`,
    batch.targetClass ? `Марка / класс: ${batch.targetClass}` : '',
    extract.issueDate ? `Дата изготовления: ${extract.issueDate}` : '',
    extract.deliveryDate || batch.deliveryDate ? `Дата поставки: ${batch.deliveryDate}` : '',
    batch.strength7dMPa !== null || batch.strength28dMPa !== null
      ? `Прочность: 7 сут — ${batch.strength7dMPa ?? '—'} МПа, 28 сут — ${batch.strength28dMPa ?? '—'} МПа`
      : '',
    'Материал принят по документам качества; проверена маркировка и целостность партии.',
  ].filter(Boolean);
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    elementId: batch.elementId ?? null,
    kind: args.kind ?? 'input-control',
    title,
    locationAxis: args.elementLabel?.trim() || 'Склад / входной контроль площадки',
    description: descriptionLines.join('\n'),
    normativeRef: extract.standard || 'СП 48.13330.2019, ГОСТ 24297-2013',
    responsible: args.responsible?.trim() ?? '',
    dueDate: args.dueDate?.trim() || null,
    status: 'open',
    attachmentIds: args.photoAttachmentId ? [args.photoAttachmentId] : [],
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}
