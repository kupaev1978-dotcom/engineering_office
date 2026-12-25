import { isPhotoAttachment } from '../pto/photoFixation';
import type { FieldAttachment } from '../pto/model';

/**
 * Аудит локального хранилища: объём фото, сканов, шаблонов и расчётов
 * по объектам, самые большие вложения и оценка заполнения квоты браузера.
 */

export const STORAGE_WARNING_PERCENT = 75;
export const STORAGE_CRITICAL_PERCENT = 90;
export const STORAGE_ADVICE =
  'Сожмите фотографии, выгрузите проект архивом и удалите вложения тяжёлого объекта, а ненужные расчёты и ревизии удалите из раздела «Расчёты».';

export interface StorageProjectLike {
  id: string;
  code: string;
  name: string;
}

export interface StorageAttachmentLike {
  id: string;
  projectId: string;
  ownerKind: FieldAttachment['ownerKind'];
  ownerId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes?: number;
  dataBase64?: string;
  createdAt?: string;
}

export interface StorageCalculationLike {
  id: string;
  projectId?: string | null;
  title?: string;
  updatedAt?: string;
}

export interface StorageCalculationRevisionLike {
  taskId: string;
}

export interface StorageTemplateLike {
  id: string;
  projectId?: string | null;
  code?: string;
  title?: string;
  updatedAt?: string;
}

export interface StorageParticipantTemplateLike {
  projectId: string;
  updatedAt?: string;
}

export interface StorageAuditInput {
  projects: readonly StorageProjectLike[];
  attachments: readonly StorageAttachmentLike[];
  calculations?: readonly StorageCalculationLike[];
  calculationRevisions?: readonly StorageCalculationRevisionLike[];
  templates?: readonly StorageTemplateLike[];
  participantTemplates?: readonly StorageParticipantTemplateLike[];
  largestLimit?: number;
}

export interface StorageProjectUsage {
  projectId: string;
  code: string;
  name: string;
  photosBytes: number;
  scansBytes: number;
  templatesBytes: number;
  calculationsBytes: number;
  totalBytes: number;
  attachmentsCount: number;
  photosCount: number;
  scansCount: number;
  templatesCount: number;
  calculationsCount: number;
}

export interface StorageLargestAttachment {
  id: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  ownerKind: FieldAttachment['ownerKind'];
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  isPhoto: boolean;
}

export interface StorageAuditTotals {
  photosBytes: number;
  scansBytes: number;
  templatesBytes: number;
  calculationsBytes: number;
  totalBytes: number;
  attachmentsCount: number;
  photosCount: number;
  scansCount: number;
  templatesCount: number;
  calculationsCount: number;
}

export interface StorageAudit {
  projects: StorageProjectUsage[];
  totals: StorageAuditTotals;
  largestAttachments: StorageLargestAttachment[];
}

export type StorageQuotaLevel = 'ok' | 'notice' | 'warning' | 'critical';

export interface StorageQuotaStatus {
  usedBytes: number;
  quotaBytes: number | null;
  freeBytes: number | null;
  percent: number | null;
  level: StorageQuotaLevel;
  title: string;
  message: string;
  advice: string;
}

/** Размер файла по строке base64 (без декодирования всего содержимого). */
export function base64ByteLength(dataBase64: string | null | undefined): number {
  if (!dataBase64) return 0;
  const raw = dataBase64.trim();
  if (!raw) return 0;
  const value = raw.startsWith('data:') && raw.includes(',') ? raw.slice(raw.indexOf(',') + 1) : raw;
  if (!value) return 0;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((value.length * 3) / 4) - padding);
}

/** Фактический объём вложения в базе: по dataBase64, иначе по заявленному sizeBytes. */
export function attachmentStoredBytes(attachment: Pick<StorageAttachmentLike, 'dataBase64' | 'sizeBytes'>): number {
  if (attachment.dataBase64) return base64ByteLength(attachment.dataBase64);
  const size = Number(attachment.sizeBytes);
  return Number.isFinite(size) && size > 0 ? size : 0;
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return text.length * 2;
}

/** Оценка объёма записи в хранилище по её JSON-представлению. */
export function jsonByteSize(value: unknown): number {
  let text: string | undefined;
  try {
    text = JSON.stringify(value);
  } catch {
    return 0;
  }
  return text ? utf8ByteLength(text) : 0;
}

function emptyUsage(project: StorageProjectLike): StorageProjectUsage {
  return {
    projectId: project.id,
    code: project.code,
    name: project.name,
    photosBytes: 0,
    scansBytes: 0,
    templatesBytes: 0,
    calculationsBytes: 0,
    totalBytes: 0,
    attachmentsCount: 0,
    photosCount: 0,
    scansCount: 0,
    templatesCount: 0,
    calculationsCount: 0,
  };
}

function withTotal(usage: StorageProjectUsage): StorageProjectUsage {
  return {
    ...usage,
    totalBytes: usage.photosBytes + usage.scansBytes + usage.templatesBytes + usage.calculationsBytes,
  };
}

/** Строит сводку по объёму данных и список самых больших вложений. */
export function buildStorageAudit(input: StorageAuditInput): StorageAudit {
  const usageById = new Map<string, StorageProjectUsage>();
  for (const project of input.projects) usageById.set(project.id, emptyUsage(project));

  const ensureUsage = (projectId: string): StorageProjectUsage => {
    const key = projectId || '';
    let usage = usageById.get(key);
    if (!usage) {
      usage = emptyUsage({ id: key, code: '—', name: key ? 'Проект не найден в реестре' : 'Без проекта' });
      usageById.set(key, usage);
    }
    return usage;
  };

  const largest: StorageLargestAttachment[] = [];
  for (const attachment of input.attachments) {
    const usage = ensureUsage(attachment.projectId);
    const sizeBytes = Math.round(attachmentStoredBytes(attachment));
    const isPhoto = isPhotoAttachment(attachment as FieldAttachment);
    usage.attachmentsCount += 1;
    if (isPhoto) {
      usage.photosCount += 1;
      usage.photosBytes += sizeBytes;
    } else {
      usage.scansCount += 1;
      usage.scansBytes += sizeBytes;
    }
    largest.push({
      id: attachment.id,
      projectId: attachment.projectId,
      projectCode: usage.code,
      projectName: usage.name,
      ownerKind: attachment.ownerKind,
      fileName: attachment.fileName || 'Без имени',
      mimeType: attachment.mimeType || '',
      sizeBytes,
      createdAt: attachment.createdAt || '',
      isPhoto,
    });
  }

  const revisionSizes = new Map<string, number>();
  for (const revision of input.calculationRevisions ?? []) {
    const taskId = revision.taskId;
    if (!taskId) continue;
    revisionSizes.set(taskId, (revisionSizes.get(taskId) ?? 0) + jsonByteSize(revision));
  }
  for (const calculation of input.calculations ?? []) {
    const usage = ensureUsage(calculation.projectId ?? '');
    usage.calculationsCount += 1;
    usage.calculationsBytes += jsonByteSize(calculation) + (revisionSizes.get(calculation.id) ?? 0);
  }

  for (const template of input.templates ?? []) {
    const usage = ensureUsage(template.projectId ?? '');
    usage.templatesCount += 1;
    usage.templatesBytes += jsonByteSize(template);
  }
  for (const template of input.participantTemplates ?? []) {
    const usage = ensureUsage(template.projectId);
    usage.templatesCount += 1;
    usage.templatesBytes += jsonByteSize(template);
  }

  const projects = [...usageById.values()].map(withTotal).sort((a, b) => b.totalBytes - a.totalBytes || a.name.localeCompare(b.name, 'ru'));

  const totals = projects.reduce<StorageAuditTotals>((acc, item) => ({
    photosBytes: acc.photosBytes + item.photosBytes,
    scansBytes: acc.scansBytes + item.scansBytes,
    templatesBytes: acc.templatesBytes + item.templatesBytes,
    calculationsBytes: acc.calculationsBytes + item.calculationsBytes,
    totalBytes: acc.totalBytes + item.totalBytes,
    attachmentsCount: acc.attachmentsCount + item.attachmentsCount,
    photosCount: acc.photosCount + item.photosCount,
    scansCount: acc.scansCount + item.scansCount,
    templatesCount: acc.templatesCount + item.templatesCount,
    calculationsCount: acc.calculationsCount + item.calculationsCount,
  }), {
    photosBytes: 0,
    scansBytes: 0,
    templatesBytes: 0,
    calculationsBytes: 0,
    totalBytes: 0,
    attachmentsCount: 0,
    photosCount: 0,
    scansCount: 0,
    templatesCount: 0,
    calculationsCount: 0,
  });

  const limit = Math.max(1, Math.min(input.largestLimit ?? 12, 100));
  largest.sort((a, b) => b.sizeBytes - a.sizeBytes || a.fileName.localeCompare(b.fileName, 'ru'));

  return { projects, totals, largestAttachments: largest.slice(0, limit) };
}

/** Оценивает заполнение квоты браузера и даёт подсказку, что очистить. */
export function evaluateStorageQuota(
  estimate: { usage?: number; quota?: number } | null | undefined,
  fallbackUsedBytes = 0,
): StorageQuotaStatus {
  const rawUsed = Number(estimate?.usage);
  const rawQuota = Number(estimate?.quota);
  const usedBytes = Number.isFinite(rawUsed) && rawUsed >= 0 ? rawUsed : Math.max(0, fallbackUsedBytes);
  const quotaBytes = Number.isFinite(rawQuota) && rawQuota > 0 ? rawQuota : null;

  if (quotaBytes === null) {
    return {
      usedBytes,
      quotaBytes: null,
      freeBytes: null,
      percent: null,
      level: 'notice',
      title: 'Квота браузера недоступна',
      message: 'Браузер не сообщил свободное место — ориентируйтесь на объём вложений и расчётов в таблице ниже.',
      advice: STORAGE_ADVICE,
    };
  }

  const freeBytes = Math.max(0, quotaBytes - usedBytes);
  const percent = (usedBytes / quotaBytes) * 100;
  const rounded = Math.round(percent);
  if (percent >= STORAGE_CRITICAL_PERCENT) {
    return {
      usedBytes,
      quotaBytes,
      freeBytes,
      percent,
      level: 'critical',
      title: `Хранилище почти заполнено — занято ${rounded}% квоты`,
      message: 'Свободного места мало: новые фото и сканы могут не сохраниться. Освободите место сейчас.',
      advice: STORAGE_ADVICE,
    };
  }
  if (percent >= STORAGE_WARNING_PERCENT) {
    return {
      usedBytes,
      quotaBytes,
      freeBytes,
      percent,
      level: 'warning',
      title: `Хранилище приближается к пределу — занято ${rounded}% квоты`,
      message: 'Ещё немного места осталось: заранее сожмите фотографии или выгрузите тяжёлый объект архивом.',
      advice: STORAGE_ADVICE,
    };
  }
  return {
    usedBytes,
    quotaBytes,
    freeBytes,
    percent,
    level: 'ok',
    title: `Занято ${rounded}% квоты браузера`,
    message: `Свободно ${formatStorageBytes(freeBytes)} — этого достаточно для работы.`,
    advice: STORAGE_ADVICE,
  };
}

/** Читаемый объём: Б, КБ, МБ или ГБ. */
export function formatStorageBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  const value = Math.max(0, bytes);
  if (value < 1024) return `${Math.round(value)} Б`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} КБ`;
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} МБ`;
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}
