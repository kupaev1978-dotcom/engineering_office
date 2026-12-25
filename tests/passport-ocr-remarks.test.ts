import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildBatchFromPassport,
  buildInputControlInspectionFromPassport,
  emptyPassportExtract,
  parsePassportText,
} from '../src/core/pto/passportOcr';
import { validateMaterialBatch } from '../src/core/pto/workLogs';
import {
  TYPICAL_REMARKS,
  TYPICAL_REMARK_CATEGORIES,
  addDaysIso,
  createInspectionFromTypicalRemark,
  getTypicalRemark,
  searchTypicalRemarks,
  typicalRemarkDueDate,
} from '../src/core/pto/typicalRemarks';
import {
  buildReminderDigest,
  buildReminderNotificationBody,
  buildReminderNotificationTitle,
  collectInspectionReminders,
  isoDateDiffDays,
  reminderText,
} from '../src/core/pto/reminders';
import { validateFieldInspection } from '../src/core/pto/operations';
import type { FieldInspectionRecord } from '../src/core/pto/model';
import { extractTextFromOcrResponse, recognizePassportText } from '../src/infrastructure/ocr/passportOcr';
import { isVoiceInputSupported, voiceErrorMessage } from '../src/infrastructure/speech/voiceInput';
import { urlBase64ToUint8Array } from '../src/infrastructure/notifications/reminders';

const CONCRETE_PASSPORT = `ПАСПОРТ КАЧЕСТВА № 118
Продукция: Бетонная смесь БСГ B25 П4
ГОСТ 7473-2010
Номер партии: П-114
Дата изготовления: 12.06.2026
Дата поставки: 15.06.2026
Количество: 18 м3
Прочность 7 сут 18,5 МПа
Прочность 28 сут 29,4 МПа
Изготовитель: ООО «БетонСтрой»`;

const REBAR_CERTIFICATE = `СЕРТИФИКАТ СООТВЕТСТВИЯ № 452/2026
Продукция: Арматура А500С Ø16
ГОСТ 34028-2016
Партия: 12
Дата отгрузки: 01.07.2026
Масса нетто: 25,5 т
ООО «МеталлТрейд»`;

afterEach(() => { vi.unstubAllGlobals(); });

describe('OCR паспортов и сертификатов', () => {
  it('разбирает паспорт бетонной смеси: марка, ГОСТ, партия, даты, количество и прочность', () => {
    const extract = parsePassportText(CONCRETE_PASSPORT);
    expect(extract.materialName).toBe('Бетонная смесь БСГ B25 П4');
    expect(extract.standard).toBe('ГОСТ 7473-2010');
    expect(extract.batchNumber).toBe('П-114');
    expect(extract.documentNumber).toBe('118');
    expect(extract.issueDate).toBe('2026-06-12');
    expect(extract.deliveryDate).toBe('2026-06-15');
    expect(extract.quantity).toBe(18);
    expect(extract.unitLabel).toBe('м³');
    expect(extract.strength7dMPa).toBe(18.5);
    expect(extract.strength28dMPa).toBe(29.4);
    expect(extract.grade).toBe('B25');
    expect(extract.targetClass).toBe('B25');
    expect(extract.supplier).toContain('БетонСтрой');
    expect(extract.warnings).toEqual([]);
    expect(Object.values(extract.confidence).every(value => value === 'found')).toBe(true);
  });

  it('разбирает сертификат арматуры и ручные обозначения единиц', () => {
    const extract = parsePassportText(REBAR_CERTIFICATE);
    expect(extract.materialName).toBe('Арматура А500С Ø16');
    expect(extract.standard).toBe('ГОСТ 34028-2016');
    expect(extract.batchNumber).toBe('12');
    expect(extract.documentNumber).toBe('452/2026');
    expect(extract.deliveryDate).toBe('2026-07-01');
    expect(extract.quantity).toBe(25.5);
    expect(extract.unitLabel).toBe('т');
    expect(extract.targetClass).toBe('А500С');
    expect(extract.supplier).toContain('МеталлТрейд');
  });

  it('предупреждает о ненайденных полях и создаёт партию ЖВК и запись входного контроля', () => {
    const empty = emptyPassportExtract();
    expect(empty.materialName).toBe('');
    expect(empty.warnings.length).toBeGreaterThan(3);

    const partial = parsePassportText('Бетон B30\nДата 05.08.2026\nКоличество, м3: 12,5');
    expect(partial.materialName).toContain('Бетон B30');
    expect(partial.issueDate).toBe('2026-08-05');
    expect(partial.quantity).toBe(12.5);
    expect(partial.unitLabel).toBe('м³');
    expect(partial.warnings.some(warning => warning.includes('ГОСТ'))).toBe(true);

    const extract = parsePassportText(CONCRETE_PASSPORT);
    const now = '2026-06-20T10:00:00.000Z';
    const batch = buildBatchFromPassport(extract, { projectId: 'pr1', elementId: 'el-1', now });
    expect(batch.materialName).toBe('Бетонная смесь БСГ B25 П4');
    expect(batch.supplier).toContain('БетонСтрой');
    expect(batch.batchNumber).toBe('П-114');
    expect(batch.invoiceRef).toBe('118');
    expect(batch.deliveryDate).toBe('2026-06-15');
    expect(batch.quantity).toBe(18);
    expect(batch.unitLabel).toBe('м³');
    expect(batch.targetClass).toBe('B25');
    expect(batch.strength7dMPa).toBe(18.5);
    expect(batch.strength28dMPa).toBe(29.4);
    expect(batch.status).toBe('pending');
    expect(batch.note).toContain('Паспорт № 118');
    expect(batch.note).toContain('ГОСТ 7473-2010');
    expect(validateMaterialBatch(batch)).toEqual({ valid: true, errors: [] });

    const overridden = buildBatchFromPassport(extract, {
      projectId: 'pr1', materialName: 'Бетонная смесь B25 (уточнено)', quantity: 20, status: 'accepted', now,
    });
    expect(overridden.materialName).toBe('Бетонная смесь B25 (уточнено)');
    expect(overridden.quantity).toBe(20);
    expect(overridden.status).toBe('accepted');

    const inspection = buildInputControlInspectionFromPassport({
      projectId: 'pr1',
      batch,
      extract,
      elementLabel: 'К-1 · Колонна',
      photoAttachmentId: 'photo-1',
      responsible: 'Инженер ПТО',
      now,
    });
    expect(inspection.kind).toBe('input-control');
    expect(inspection.title).toContain('Входной контроль');
    expect(inspection.title).toContain('П-114');
    expect(inspection.elementId).toBe('el-1');
    expect(inspection.locationAxis).toBe('К-1 · Колонна');
    expect(inspection.normativeRef).toBe('ГОСТ 7473-2010');
    expect(inspection.attachmentIds).toEqual(['photo-1']);
    expect(inspection.description).toContain('Паспорт / сертификат № 118');
    expect(inspection.description).toContain('18 м³');
    expect(inspection.responsible).toBe('Инженер ПТО');
    expect(validateFieldInspection(inspection)).toEqual({ valid: true, errors: [] });

    const withFallback = buildInputControlInspectionFromPassport({ projectId: 'pr1', batch, extract, now });
    expect(withFallback.normativeRef).toContain('ГОСТ 7473-2010');
    expect(empty.warnings.length).toBeGreaterThan(0);
  });

  it('извлекает текст из ответов OCR-сервисов разных форматов', () => {
    expect(extractTextFromOcrResponse(JSON.stringify({ ParsedResults: [{ ParsedText: 'ПАСПОРТ № 1' }] }))).toBe('ПАСПОРТ № 1');
    expect(extractTextFromOcrResponse(JSON.stringify({ text: 'ГОСТ 7473-2010' }))).toBe('ГОСТ 7473-2010');
    expect(extractTextFromOcrResponse(JSON.stringify({ result: { text: 'Партия П-1' } }))).toBe('Партия П-1');
    expect(extractTextFromOcrResponse(JSON.stringify({ responses: [{ fullTextAnnotation: { text: 'Ответ Vision' } }] }))).toBe('Ответ Vision');
    expect(extractTextFromOcrResponse('  Простой текст паспорта  ')).toBe('Простой текст паспорта');
    expect(() => extractTextFromOcrResponse('   ')).toThrow();
    expect(() => extractTextFromOcrResponse(JSON.stringify({ status: 'ok' }))).toThrow(/не найдено текста/);
  });

  it('распознаёт паспорт через HTTP OCR-сервис и сообщает при отсутствии OCR', async () => {
    const file = new File([new Uint8Array([1, 2, 3])], 'passport.jpg', { type: 'image/jpeg' });
    await expect(recognizePassportText({ file })).rejects.toThrow(/Живой текст|OCR/);

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ text: CONCRETE_PASSPORT }),
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const result = await recognizePassportText({
      file,
      endpointUrl: 'https://ocr.example.ru/recognize',
      token: 'secret-token',
    });
    expect(result.source).toBe('endpoint');
    expect(result.text).toContain('ПАСПОРТ КАЧЕСТВА');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://ocr.example.ru/recognize');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret-token');
    expect(parsePassportText(result.text).batchNumber).toBe('П-114');
  });
});

describe('типовые замечания, голосовой ввод и напоминания', () => {
  it('содержит библиотеку типовых формулировок с нормами, сроками и ответственным', () => {
    expect(TYPICAL_REMARKS.length).toBeGreaterThanOrEqual(24);
    expect(TYPICAL_REMARK_CATEGORIES.map(category => category.id)).toEqual(expect.arrayContaining([
      'concrete', 'rebar', 'masonry', 'steel', 'waterproofing', 'geodesy', 'input-control', 'general',
    ]));
    const cover = searchTypicalRemarks('защитный слой');
    expect(cover.some(template => template.id === 'concrete-cover')).toBe(true);
    expect(cover[0].normativeRef).toContain('СП 63.13330');
    expect(searchTypicalRemarks('', 'steel').every(template => template.category === 'steel')).toBe(true);
    expect(searchTypicalRemarks('ГОСТ 24297').some(template => template.category === 'input-control')).toBe(true);
    expect(getTypicalRemark('concrete-cover')?.title).toContain('Защитный слой');
    expect(getTypicalRemark('missing')).toBeNull();
  });

  it('создаёт замечание по типовой формулировке с расчётом срока', () => {
    const template = getTypicalRemark('concrete-cover')!;
    expect(addDaysIso('2026-06-20', 3)).toBe('2026-06-23');
    expect(addDaysIso('2026-12-30', 3)).toBe('2027-01-02');
    expect(typicalRemarkDueDate(template, '2026-06-20')).toBe('2026-06-23');

    const record = createInspectionFromTypicalRemark({
      template,
      projectId: 'pr1',
      today: '2026-06-20',
      elementId: 'el-1',
      locationAxis: 'Оси 2–4, этаж 3',
    });
    expect(record.kind).toBe('defect');
    expect(record.status).toBe('open');
    expect(record.title).toBe(template.title);
    expect(record.description).toBe(template.description);
    expect(record.normativeRef).toBe(template.normativeRef);
    expect(record.responsible).toBe(template.defaultResponsible);
    expect(record.dueDate).toBe('2026-06-23');
    expect(record.elementId).toBe('el-1');
    expect(record.locationAxis).toBe('Оси 2–4, этаж 3');
    expect(validateFieldInspection(record)).toEqual({ valid: true, errors: [] });

    const incoming = createInspectionFromTypicalRemark({
      template: getTypicalRemark('incoming-docs')!,
      projectId: 'pr1',
      today: '2026-06-20',
      title: 'Нет паспорта на арматуру',
      responsible: 'Инженер ПТО',
      dueDate: '2026-06-22',
    });
    expect(incoming.kind).toBe('input-control');
    expect(incoming.title).toBe('Нет паспорта на арматуру');
    expect(incoming.dueDate).toBe('2026-06-22');
  });

  it('собирает напоминания по срокам замечаний и формирует уведомления', () => {
    const base: FieldInspectionRecord = {
      id: 'i-1', projectId: 'pr1', elementId: null, kind: 'defect', title: 'Просроченное',
      locationAxis: 'Оси 2', description: '', normativeRef: '', responsible: 'Прораб',
      dueDate: '2026-06-18', status: 'open', attachmentIds: [],
      createdAt: '2026-06-10T00:00:00.000Z', updatedAt: '2026-06-10T00:00:00.000Z', revision: 1,
    };
    const inspections: FieldInspectionRecord[] = [
      base,
      { ...base, id: 'i-2', title: 'Срок сегодня', dueDate: '2026-06-20', status: 'in_progress' },
      { ...base, id: 'i-3', title: 'Скоро', dueDate: '2026-06-22', responsible: 'Мастер' },
      { ...base, id: 'i-4', title: 'Далеко', dueDate: '2026-06-30' },
      { ...base, id: 'i-5', title: 'Закрыто', dueDate: '2026-06-19', status: 'resolved' },
      { ...base, id: 'i-6', title: 'Без срока', dueDate: null },
    ];
    expect(isoDateDiffDays('2026-06-18', '2026-06-20')).toBe(-2);
    expect(isoDateDiffDays('bad', '2026-06-20')).toBeNull();
    const reminders = collectInspectionReminders(inspections, { today: '2026-06-20', horizonDays: 3 });
    expect(reminders.map(item => item.recordId)).toEqual(['i-1', 'i-2', 'i-3']);
    expect(reminders[0].overdue).toBe(true);
    expect(reminders[0].daysLeft).toBe(-2);
    expect(reminders[1].daysLeft).toBe(0);
    expect(reminders[2].daysLeft).toBe(2);
    expect(reminderText(reminders[0])).toContain('Просрочено на 2 дн.');
    expect(reminderText(reminders[1])).toContain('сегодня');
    expect(reminderText(reminders[2])).toContain('через 2 дн.');
    expect(buildReminderNotificationTitle(reminders[0])).toContain('Просрочено');
    expect(buildReminderNotificationBody(reminders[0], 'ЖК Север')).toContain('Прораб');
    expect(buildReminderNotificationBody(reminders[0], 'ЖК Север')).toContain('ЖК Север');
    const digest = buildReminderDigest(reminders, '2026-06-20');
    expect(digest).toContain('просрочено 1');
    expect(digest).toContain('Срок сегодня');
    expect(collectInspectionReminders([], { today: '2026-06-20' })).toEqual([]);
    expect(buildReminderDigest([], '2026-06-20')).toContain('нет');
  });

  it('поддерживает голосовой ввод и разбор VAPID-ключа', () => {
    expect(isVoiceInputSupported()).toBe(false);
    expect(voiceErrorMessage('not-allowed')).toContain('микрофон');
    expect(voiceErrorMessage('no-speech')).toContain('не распознана');
    expect(voiceErrorMessage('audio-capture')).toContain('Микрофон не найден');
    expect(voiceErrorMessage('network')).toContain('сеть');
    expect(Array.from(urlBase64ToUint8Array('AQID'))).toEqual([1, 2, 3]);
    expect(Array.from(urlBase64ToUint8Array('AQIDBA'))).toEqual([1, 2, 3, 4]);
  });
});
