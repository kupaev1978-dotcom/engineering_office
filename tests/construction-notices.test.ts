import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyParticipantsTemplate, type ProjectParticipantsTemplate } from '../src/core/pto/acts';
import {
  NOTICE_KIND_LABELS,
  applyParticipantsToNotice,
  buildNoticeDocx,
  buildNoticePrintHtml,
  createConstructionNotice,
  defaultNoticeAttachments,
  noticeBodyParagraphs,
  noticeEventDateLabel,
  validateConstructionNotice,
  type ConstructionNoticeRecord,
  type NoticeKind,
} from '../src/core/pto/notices';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const ts = '2026-12-20T00:00:00.000Z';
const today = '2026-12-20';

const participants: ProjectParticipantsTemplate = {
  ...emptyParticipantsTemplate('pr1', 'ЖК Север, корпус 1'),
  developerOrg: 'ООО «Заказчик-Застройщик»',
  contractorOrg: 'АО «Генподрядчик»',
  repDeveloper: 'Иванов И.И.',
  repDeveloperBasis: 'приказ № 15 от 01.12.2026',
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

function notice(kind: NoticeKind, extra: Partial<ConstructionNoticeRecord> = {}): ConstructionNoticeRecord {
  return {
    ...createConstructionNotice({
      projectId: 'pr1', projectName: 'ЖК Север', objectName: 'Корпус 1', objectAddress: 'г. Москва, ул. Южная, 1',
      participants, kind, number: '7', today,
    }),
    basis: 'Разрешение на строительство № RU-77-001 от 01.02.2026',
    addresseeOrg: 'Комитет государственного строительного надзора г. Москвы',
    addresseeName: 'Председателю комитета Петрову П.П.',
    addresseeAddress: 'г. Москва, ул. Верхняя, 5',
    workScope: 'Строительство жилого корпуса 1',
    ...extra,
  };
}

describe('извещения и уведомления по СП 48.13330 п. 6.2.3', () => {
  it('создаёт черновик с реквизитами проекта и подставляет подписанта', () => {
    const rec = createConstructionNotice({ projectId: 'pr1', projectName: 'ЖК Север', objectName: 'Корпус 1', objectAddress: 'ул. Южная, 1', participants, kind: 'start', number: 3, today });
    expect(rec.kind).toBe('start');
    expect(rec.number).toBe('3');
    expect(rec.noticeDate).toBe(today);
    expect(rec.objectName).toBe('Корпус 1');
    expect(rec.objectAddress).toBe('ул. Южная, 1');
    expect(rec.senderOrg).toBe('ООО «Заказчик-Застройщик»');
    expect(rec.senderName).toBe('Иванов И.И.');
    expect(rec.senderBasis).toContain('приказ № 15');
    expect(rec.addresseeOrg).toContain('строительного надзора');
    expect(rec.status).toBe('draft');
    expect(rec.attachments).toContain('разрешения на строительство');
    expect(validateConstructionNotice(rec)).toEqual({ valid: true, errors: [] });

    const applied = applyParticipantsToNotice(rec, { ...participants, repDeveloper: 'Сидоров С.С.', developerOrg: 'ООО «Новый заказчик»' }, 'Корпус 2', 'ул. Новая, 2');
    expect(applied.senderName).toBe('Сидоров С.С.');
    expect(applied.senderOrg).toBe('ООО «Новый заказчик»');
    expect(applied.objectName).toBe('Корпус 2');
    expect(applied.objectAddress).toBe('ул. Новая, 2');
  });

  it('даёт тексты извещений по видам и шаблоны вложений', () => {
    expect(noticeEventDateLabel('start')).toBe('Дата начала строительства');
    expect(noticeEventDateLabel('finish')).toBe('Дата окончания работ');
    expect(noticeEventDateLabel('suspend')).toBe('Дата приостановления работ');
    expect(noticeEventDateLabel('resume')).toBe('Дата возобновления работ');
    for (const kind of ['start', 'finish', 'suspend', 'resume'] as NoticeKind[]) {
      expect(NOTICE_KIND_LABELS[kind]).toBeTruthy();
      expect(defaultNoticeAttachments(kind)).toContain('1.');
    }

    const start = noticeBodyParagraphs(notice('start'));
    expect(start.join(' ')).toContain('пунктом 6.2.3 СП 48.13330.2019');
    expect(start.join(' ')).toContain('о начале строительства');
    expect(start.join(' ')).toContain('Корпус 1');
    expect(start.join(' ')).toContain('RU-77-001');

    const finish = noticeBodyParagraphs(notice('finish'));
    expect(finish.join(' ')).toContain('об окончании строительства');
    expect(finish.join(' ')).toContain('итоговую проверку');

    const suspend = noticeBodyParagraphs(notice('suspend', { note: 'отсутствие финансирования' }));
    expect(suspend.join(' ')).toContain('о приостановлении строительства');
    expect(suspend.join(' ')).toContain('Причина: отсутствие финансирования');

    const resume = noticeBodyParagraphs(notice('resume'));
    expect(resume.join(' ')).toContain('о возобновлении строительства');
    expect(resume.join(' ')).toContain('возобновить государственный строительный надзор');
  });

  it('проверяет обязательные поля и даты', () => {
    const rec = notice('start');
    expect(validateConstructionNotice({ ...rec, revision: 1 }).valid).toBe(true);
    expect(validateConstructionNotice({ ...rec, revision: 1, number: ' ', addresseeOrg: '' }).errors.join(' ')).toContain('номер извещения');
    expect(validateConstructionNotice({ ...rec, revision: 1, addresseeOrg: '', objectName: '' }).errors.join(' ')).toContain('адресата');
    expect(validateConstructionNotice({ ...rec, revision: 1, noticeDate: 'не дата' }).valid).toBe(false);
  });

  it('выгружает извещение в Word и печатную форму A4 (PDF)', async () => {
    const rec = notice('start');
    rec.status = 'sent';
    rec.sentDate = '2026-12-20';
    rec.attachments = '1. Копия разрешения на строительство;\n2. Проектная документация.';

    const docx = readZip(new Uint8Array(await buildNoticeDocx(rec).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('ИЗВЕЩЕНИЕ О НАЧАЛЕ СТРОИТЕЛЬСТВА');
    expect(docXml).toContain('№ 7 от 2026-12-20');
    expect(docXml).toContain('Корпус 1');
    expect(docXml).toContain('Комитет государственного строительного надзора');
    expect(docXml).toContain('Копия разрешения на строительство');
    expect(docXml).toContain('Иванов И.И.');
    expect(docXml).toContain('Отправлено');

    const html = buildNoticePrintHtml(rec, '20.12.2026');
    expect(html).toContain('ИЗВЕЩЕНИЕ О НАЧАЛЕ СТРОИТЕЛЬСТВА');
    expect(html).toContain('Печать / Сохранить в PDF');
    expect(html).toContain('№ 7 от 2026-12-20');
    expect(html).toContain('Корпус 1');
    expect(html).toContain('Комитет государственного строительного надзора');
    expect(html).toContain('Копия разрешения на строительство');
    expect(html).toContain('Иванов И.И.');
    expect(html).toContain('Отметка о получении');
  });

  it('сохраняет реестр извещений в IndexedDB и включает его в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const rec: ConstructionNoticeRecord = { ...notice('start'), id: 'n-1', revision: 1, createdAt: ts, updatedAt: ts };
    await ptoRepository.saveNotice(rec);
    const listed = await ptoRepository.listNotices('pr1');
    expect(listed).toHaveLength(1);
    expect(listed[0].number).toBe('7');

    const restored = await readBackup(await createBackup(registry));
    expect(restored.constructionNotices).toHaveLength(1);
    expect(restored.constructionNotices[0].id).toBe('n-1');
    expect(restored.constructionNotices[0].kind).toBe('start');

    await ptoRepository.deleteNotice('n-1');
    expect(await ptoRepository.listNotices('pr1')).toHaveLength(0);
  });
});
