import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import type { FieldAttachment } from '../src/core/pto/model';
import {
  STORAGE_CRITICAL_PERCENT,
  STORAGE_WARNING_PERCENT,
  attachmentStoredBytes,
  base64ByteLength,
  buildStorageAudit,
  evaluateStorageQuota,
  formatStorageBytes,
  jsonByteSize,
  type StorageAttachmentLike,
} from '../src/core/storage/storageAudit';

function attachment(overrides: Partial<StorageAttachmentLike> & { id: string }): StorageAttachmentLike {
  return {
    projectId: 'p1',
    ownerKind: 'photo',
    ownerId: 'album-1',
    fileName: 'site.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 4,
    dataBase64: 'AAAA',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function storedAttachment(overrides: Partial<FieldAttachment> & { id: string }): FieldAttachment {
  return {
    projectId: 'p1',
    ownerKind: 'photo',
    ownerId: 'album-1',
    fileName: 'site.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 3,
    sha256: 'hash',
    dataBase64: 'AAAA',
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('аудит хранилища', () => {
  it('считает размер base64 и вложений без декодирования', () => {
    expect(base64ByteLength('')).toBe(0);
    expect(base64ByteLength('AAAA')).toBe(3);
    expect(base64ByteLength('AAA=')).toBe(2);
    expect(base64ByteLength('AA==')).toBe(1);
    expect(base64ByteLength('data:image/jpeg;base64,AAAA')).toBe(3);
    expect(attachmentStoredBytes({ dataBase64: 'AAAA', sizeBytes: 999 })).toBe(3);
    expect(attachmentStoredBytes({ dataBase64: '', sizeBytes: 1500 })).toBe(1500);
  });

  it('раскладывает объём по объектам: фото, сканы, шаблоны и расчёты', () => {
    const task1 = { id: 't1', projectId: 'p1', title: 'Балка', payload: 'x'.repeat(120) };
    const task2 = { id: 't2', projectId: 'p2', title: 'Плита' };
    const rev1 = { id: 'r1', taskId: 't1', revision: 1, snapshot: { inputs: 'a'.repeat(80) } };
    const rev2 = { id: 'r2', taskId: 't1', revision: 2, snapshot: { inputs: 'b'.repeat(60) } };
    const ttk = { id: 'ttk-1', projectId: 'p1', code: 'ТТК-01', title: 'Бетонирование' };
    const participants = { projectId: 'p1', updatedAt: '2026-01-01T00:00:00.000Z' };

    const audit = buildStorageAudit({
      projects: [
        { id: 'p1', code: 'A-01', name: 'Корпус А' },
        { id: 'p2', code: 'B-02', name: 'Корпус Б' },
      ],
      attachments: [
        attachment({ id: 'a1', projectId: 'p1', dataBase64: 'A'.repeat(4000), sizeBytes: 1 }),
        attachment({ id: 'a2', projectId: 'p1', ownerKind: 'batch', fileName: 'passport.pdf', mimeType: 'application/pdf', dataBase64: 'A'.repeat(8000) }),
        attachment({ id: 'a3', projectId: 'p2', ownerKind: 'inspection', fileName: 'foto.png', mimeType: 'image/png', dataBase64: 'A'.repeat(2000) }),
      ],
      calculations: [task1, task2],
      calculationRevisions: [rev1, rev2],
      templates: [ttk],
      participantTemplates: [participants],
      largestLimit: 2,
    });

    expect(audit.projects.map(project => project.projectId)).toEqual(['p1', 'p2']);
    const p1 = audit.projects[0];
    expect(p1.photosBytes).toBe(3000);
    expect(p1.scansBytes).toBe(6000);
    expect(p1.attachmentsCount).toBe(2);
    expect(p1.photosCount).toBe(1);
    expect(p1.scansCount).toBe(1);
    expect(p1.calculationsBytes).toBe(jsonByteSize(task1) + jsonByteSize(rev1) + jsonByteSize(rev2));
    expect(p1.calculationsBytes).toBeGreaterThan(jsonByteSize(task1));
    expect(p1.templatesBytes).toBe(jsonByteSize(ttk) + jsonByteSize(participants));
    expect(p1.templatesCount).toBe(2);
    expect(p1.totalBytes).toBe(p1.photosBytes + p1.scansBytes + p1.templatesBytes + p1.calculationsBytes);

    const p2 = audit.projects[1];
    expect(p2.photosBytes).toBe(1500);
    expect(p2.calculationsCount).toBe(1);

    expect(audit.totals.photosBytes).toBe(4500);
    expect(audit.totals.scansBytes).toBe(6000);
    expect(audit.totals.attachmentsCount).toBe(3);
    expect(audit.largestAttachments).toHaveLength(2);
    expect(audit.largestAttachments[0]).toMatchObject({ id: 'a2', sizeBytes: 6000, isPhoto: false, projectCode: 'A-01' });
    expect(audit.largestAttachments[1]).toMatchObject({ id: 'a1', sizeBytes: 3000, isPhoto: true });
  });

  it('отдельно показывает вложения без проекта и не падает на пустых данных', () => {
    const empty = buildStorageAudit({ projects: [], attachments: [] });
    expect(empty.projects).toHaveLength(0);
    expect(empty.totals.totalBytes).toBe(0);
    expect(empty.largestAttachments).toHaveLength(0);

    const orphan = buildStorageAudit({
      projects: [],
      attachments: [attachment({ id: 'x1', projectId: 'deleted-project' })],
    });
    expect(orphan.projects[0]).toMatchObject({ projectId: 'deleted-project', code: '—' });
    expect(orphan.totals.attachmentsCount).toBe(1);
  });

  it('предупреждает о приближении к квоте и подсказывает, что очистить', () => {
    const unknown = evaluateStorageQuota(null, 2048);
    expect(unknown).toMatchObject({ level: 'notice', usedBytes: 2048, quotaBytes: null, freeBytes: null, percent: null });

    const ok = evaluateStorageQuota({ usage: 50, quota: 100 });
    expect(ok).toMatchObject({ level: 'ok', freeBytes: 50 });
    expect(ok.percent).toBe(50);

    const warning = evaluateStorageQuota({ usage: STORAGE_WARNING_PERCENT, quota: 100 });
    expect(warning.level).toBe('warning');
    expect(warning.title).toContain('приближается');

    const critical = evaluateStorageQuota({ usage: STORAGE_CRITICAL_PERCENT, quota: 100 });
    expect(critical.level).toBe('critical');
    expect(critical.title).toContain('почти заполнено');
    expect(critical.advice.toLowerCase()).toContain('сожмите фотографии');
    expect(critical.advice.toLowerCase()).toContain('удалите вложения');
  });

  it('форматирует объёмы в Б, КБ, МБ и ГБ', () => {
    expect(formatStorageBytes(0)).toBe('0 Б');
    expect(formatStorageBytes(512)).toBe('512 Б');
    expect(formatStorageBytes(1536)).toBe('1.5 КБ');
    expect(formatStorageBytes(2 * 1024 * 1024)).toBe('2.0 МБ');
    expect(formatStorageBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 ГБ');
    expect(formatStorageBytes(null)).toBe('—');
  });
});

describe('удаление вложений объекта', () => {
  it('удаляет вложения и пины выбранного объекта, не затрагивая другие проекты', async () => {
    await database.fieldAttachments.bulkPut([
      storedAttachment({ id: 'p1-photo', projectId: 'p1' }),
      storedAttachment({ id: 'p1-scan', projectId: 'p1', ownerKind: 'batch', fileName: 'passport.pdf', mimeType: 'application/pdf', dataBase64: 'A'.repeat(4000) }),
      storedAttachment({ id: 'p2-photo', projectId: 'p2' }),
    ]);
    const now = '2026-01-01T00:00:00.000Z';
    await database.drawingMarkups.bulkPut([
      {
        id: 'm1', projectId: 'p1', attachmentId: 'p1-photo', title: 'План', pixelsPerMeter: null,
        measurements: [], annotations: [], createdAt: now, updatedAt: now, revision: 1,
      },
      {
        id: 'm2', projectId: 'p2', attachmentId: 'p2-photo', title: 'План 2', pixelsPerMeter: null,
        measurements: [], annotations: [], createdAt: now, updatedAt: now, revision: 1,
      },
    ]);

    const result = await ptoRepository.deleteProjectAttachments('p1');
    expect(result.deletedCount).toBe(2);
    expect(result.freedBytes).toBe(3 + 3000);
    expect((await database.fieldAttachments.toArray()).map(item => item.id)).toEqual(['p2-photo']);
    expect((await database.drawingMarkups.toArray()).map(item => item.id)).toEqual(['m2']);

    const empty = await ptoRepository.deleteProjectAttachments('p1');
    expect(empty).toEqual({ deletedCount: 0, freedBytes: 0 });
  });
});
