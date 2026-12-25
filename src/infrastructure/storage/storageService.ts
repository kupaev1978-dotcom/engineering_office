import type { Project } from '../../core/projects/model';
import { isPhotoAttachment } from '../../core/pto/photoFixation';
import {
  attachmentStoredBytes,
  buildStorageAudit,
  type StorageAudit,
} from '../../core/storage/storageAudit';
import { calculationRepository } from '../database/calculationRepository';
import { ptoRepository } from '../database/ptoRepository';
import { bytesToBase64, recompressImageBase64, sha256Hex } from '../media/imageCompression';

/** Минимальный размер фото, которое имеет смысл пересжимать. */
export const MIN_PHOTO_COMPRESS_BYTES = 120 * 1024;

export interface PhotoCompressionResult {
  eligible: number;
  compressed: number;
  savedBytes: number;
}

/** Собирает аудит хранилища по фактическим данным локальной базы. */
export async function loadStorageAudit(projects: readonly Project[]): Promise<StorageAudit> {
  const [attachments, calculations, calculationRevisions, templates, participantTemplates] = await Promise.all([
    ptoRepository.listAttachments(),
    calculationRepository.list(),
    calculationRepository.allRevisions(),
    ptoRepository.listTtkTemplates(),
    ptoRepository.listParticipantsTemplates(),
  ]);
  return buildStorageAudit({
    projects,
    attachments,
    calculations,
    calculationRevisions,
    templates,
    participantTemplates,
  });
}

/** Сжимает фотографии объекта (до 1200 px, JPEG 0.72) и обновляет вложения в базе. */
export async function compressProjectPhotos(projectId: string): Promise<PhotoCompressionResult> {
  const attachments = await ptoRepository.listAttachments(projectId);
  const targets = attachments.filter(attachment => (
    isPhotoAttachment(attachment)
    && attachment.mimeType.toLowerCase().startsWith('image/')
    && attachment.mimeType.toLowerCase() !== 'image/svg+xml'
    && attachmentStoredBytes(attachment) >= MIN_PHOTO_COMPRESS_BYTES
  ));
  let compressed = 0;
  let savedBytes = 0;
  for (const attachment of targets) {
    const packed = await recompressImageBase64(attachment.dataBase64, attachment.fileName);
    if (!packed) continue;
    const previousBytes = Math.round(attachmentStoredBytes(attachment));
    const saved = previousBytes - packed.bytes.length;
    if (saved <= 0) continue;
    await ptoRepository.saveAttachment({
      ...attachment,
      fileName: packed.fileName,
      mimeType: packed.mimeType,
      sizeBytes: packed.bytes.length,
      sha256: await sha256Hex(packed.bytes),
      dataBase64: bytesToBase64(packed.bytes),
    });
    compressed += 1;
    savedBytes += saved;
  }
  return { eligible: targets.length, compressed, savedBytes };
}

/** Удаляет все вложения объекта (фото, сканы, планы, схемы), сохраняя записи проекта. */
export async function deleteProjectAttachments(projectId: string): Promise<{ deletedCount: number; freedBytes: number }> {
  return ptoRepository.deleteProjectAttachments(projectId);
}

/** Оценка занятой и свободной квоты браузера. */
export async function readBrowserStorageEstimate(): Promise<{ usage?: number; quota?: number } | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      return { usage: estimate.usage, quota: estimate.quota };
    }
  } catch {
    /* оценка квоты недоступна — покажем объём по данным аудита */
  }
  return null;
}
