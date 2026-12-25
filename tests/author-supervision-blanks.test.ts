import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PRESCRIPTION_STATUS_LABELS,
  SUPERVISION_STATUS_LABELS,
  buildPrescriptionDocx,
  buildPrescriptionPrintHtml,
  buildPrescriptionsRegisterDocx,
  buildPrescriptionsRegisterPrintHtml,
  buildSupervisionJournalDocx,
  buildSupervisionJournalPrintHtml,
  createPrescription,
  createSupervisionEntry,
  isPrescriptionOverdue,
  isSupervisionEntryOverdue,
  summarizeAuthorSupervision,
  validatePrescription,
  validateSupervisionEntry,
  type PrescriptionRecord,
  type SupervisionEntry,
} from '../src/core/pto/authorSupervision';
import {
  BLANK_CATEGORIES,
  BLANK_FORMS,
  BLANK_KIND_LABELS,
  blankFormsByCategory,
  buildBlankFormDocx,
  buildBlankFormHtml,
  buildBlankFormXlsx,
  getBlankForm,
} from '../src/core/pto/blankForms';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const ts = '2026-12-20T00:00:00.000Z';

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

function supervisionEntry(extra: Partial<SupervisionEntry> = {}): SupervisionEntry {
  return {
    ...createSupervisionEntry({ projectId: 'pr1', projectName: 'ЖК Север', objectName: 'Корпус 1', authorName: 'Петров П.П.', authorOrg: 'Проектная организация', today: '2026-06-05' }),
    locationAxis: 'Оси 2–4 / Б–В, этаж 3',
    workDescription: 'Армирование плиты перем. Пм-1',
    remark: 'Защитный слой арматуры менее проектного в зоне оси 3',
    requirement: 'Установить фиксаторы, обеспечить защитный слой 30 мм',
    dueDate: '2026-06-08',
    ...extra,
    id: extra.id ?? 'se-1', updatedAt: ts, createdAt: ts, revision: 1,
  };
}

function prescriptionRecord(extra: Partial<PrescriptionRecord> = {}): PrescriptionRecord {
  return {
    ...createPrescription({ projectId: 'pr1', projectName: 'ЖК Север', objectName: 'Корпус 1', issuedByOrg: 'Проектная организация (авторский надзор)', issuedByName: 'Петров П.П.', number: 3, today: '2026-06-05' }),
    locationAxis: 'Оси 2–4 / Б–В, этаж 3',
    violation: 'Отступление от проекта при армировании плиты перекрытия',
    requirement: 'Приостановить бетонирование до устранения и предъявить конструкцию',
    dueDate: '2026-06-09',
    ...extra,
    id: extra.id ?? 'pr-1', updatedAt: ts, createdAt: ts, revision: 1,
  };
}

describe('журнал авторского надзора и реестр предписаний', () => {
  it('создаёт и проверяет записи журнала и предписания', () => {
    const entry = createSupervisionEntry({ projectId: 'pr1', projectName: 'ЖК Север', authorName: 'Петров П.П.', today: '2026-06-05' });
    expect(validateSupervisionEntry(entry).errors.join(' ')).toContain('замечание');
    const filled = supervisionEntry();
    expect(validateSupervisionEntry(filled)).toEqual({ valid: true, errors: [] });
    expect(validateSupervisionEntry({ ...filled, entryDate: 'не дата' }).valid).toBe(false);

    const rx = createPrescription({ projectId: 'pr1', projectName: 'ЖК Север', number: 3, today: '2026-06-05' });
    expect(validatePrescription(rx).errors.join(' ')).toContain('нарушение');
    const filledRx = prescriptionRecord();
    expect(validatePrescription(filledRx)).toEqual({ valid: true, errors: [] });
    expect(validatePrescription({ ...filledRx, number: ' ' }).errors.join(' ')).toContain('номер');
    expect(SUPERVISION_STATUS_LABELS.verified).toBe('Принято');
    expect(PRESCRIPTION_STATUS_LABELS.issued).toBe('Выдано');
  });

  it('считает просроченные записи и предписания и сводку', () => {
    const openOverdue = supervisionEntry({ id: 'se-1', dueDate: '2026-06-08', status: 'open' });
    const verifiedPast = supervisionEntry({ id: 'se-2', dueDate: '2026-06-01', status: 'verified' });
    const resolvedFuture = supervisionEntry({ id: 'se-3', dueDate: '2026-06-20', status: 'resolved' });
    expect(isSupervisionEntryOverdue(openOverdue, '2026-06-10')).toBe(true);
    expect(isSupervisionEntryOverdue(verifiedPast, '2026-06-10')).toBe(false);
    expect(isSupervisionEntryOverdue(resolvedFuture, '2026-06-10')).toBe(false);

    const rxIssuedOverdue = prescriptionRecord({ id: 'pr-1', dueDate: '2026-06-08', status: 'issued' });
    const rxVerified = prescriptionRecord({ id: 'pr-2', dueDate: '2026-06-01', status: 'verified' });
    expect(isPrescriptionOverdue(rxIssuedOverdue, '2026-06-10')).toBe(true);
    expect(isPrescriptionOverdue(rxVerified, '2026-06-10')).toBe(false);

    const summary = summarizeAuthorSupervision([openOverdue, verifiedPast, resolvedFuture], [rxIssuedOverdue, rxVerified], '2026-06-10');
    expect(summary.entriesTotal).toBe(3);
    expect(summary.entriesOpen).toBe(1);
    expect(summary.entriesVerified).toBe(1);
    expect(summary.entriesOverdue).toBe(1);
    expect(summary.prescriptionsTotal).toBe(2);
    expect(summary.prescriptionsIssued).toBe(1);
    expect(summary.prescriptionsVerified).toBe(1);
    expect(summary.prescriptionsOverdue).toBe(1);
    expect(summary.overdueEntries.map(e => e.id)).toEqual(['se-1']);
    expect(summary.overduePrescriptions.map(p => p.id)).toEqual(['pr-1']);
  });

  it('выгружает журнал, предписание и реестр в Word и печатную форму A4', async () => {
    const entry = supervisionEntry();
    const journalDocx = readZip(new Uint8Array(await buildSupervisionJournalDocx('ЖК Север', [entry]).arrayBuffer()));
    const journalXml = utf8.decode(journalDocx.get('word/document.xml')!);
    expect(journalXml).toContain('ЖУРНАЛ АВТОРСКОГО НАДЗОРА');
    expect(journalXml).toContain('ЖК Север');
    expect(journalXml).toContain('Защитный слой арматуры менее проектного');
    expect(journalXml).toContain('Петров П.П.');

    const journalHtml = buildSupervisionJournalPrintHtml('ЖК Север', [entry], '10.06.2026');
    expect(journalHtml).toContain('Печать / Сохранить в PDF');
    expect(journalHtml).toContain('ЖУРНАЛ АВТОРСКОГО НАДЗОРА');
    expect(journalHtml).toContain('Защитный слой арматуры менее проектного');
    expect(journalHtml).toContain('Петров П.П.');

    const rx = prescriptionRecord();
    const rxDocx = readZip(new Uint8Array(await buildPrescriptionDocx(rx, 'ЖК Север').arrayBuffer()));
    const rxXml = utf8.decode(rxDocx.get('word/document.xml')!);
    expect(rxXml).toContain('ПРЕДПИСАНИЕ № 3');
    expect(rxXml).toContain('Отступление от проекта при армировании');
    expect(rxXml).toContain('Требование по устранению');
    expect(rxXml).toContain('Выдано');

    const rxHtml = buildPrescriptionPrintHtml(rx, 'ЖК Север', '10.06.2026');
    expect(rxHtml).toContain('Печать / Сохранить в PDF');
    expect(rxHtml).toContain('ПРЕДПИСАНИЕ № 3');
    expect(rxHtml).toContain('Приостановить бетонирование');

    const regDocx = readZip(new Uint8Array(await buildPrescriptionsRegisterDocx('ЖК Север', [rx]).arrayBuffer()));
    const regXml = utf8.decode(regDocx.get('word/document.xml')!);
    expect(regXml).toContain('РЕЕСТР ПРЕДПИСАНИЙ');
    expect(regXml).toContain('№ 3');
    expect(regXml).toContain('Отступление от проекта при армировании');

    const regHtml = buildPrescriptionsRegisterPrintHtml('ЖК Север', [rx], '10.06.2026');
    expect(regHtml).toContain('РЕЕСТР ПРЕДПИСАНИЙ');
    expect(regHtml).toContain('Печать / Сохранить в PDF');
    expect(regHtml).toContain('Отступление от проекта при армировании');
  });

  it('сохраняет журнал и предписания в IndexedDB и включает их в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    await ptoRepository.saveSupervisionEntry(supervisionEntry());
    await ptoRepository.savePrescription(prescriptionRecord());

    expect(await ptoRepository.listSupervisionEntries('pr1')).toHaveLength(1);
    expect(await ptoRepository.listPrescriptions('pr1')).toHaveLength(1);

    const restored = await readBackup(await createBackup(registry));
    expect(restored.supervisionEntries).toHaveLength(1);
    expect(restored.supervisionEntries[0].remark).toContain('Защитный слой');
    expect(restored.prescriptions).toHaveLength(1);
    expect(restored.prescriptions[0].number).toBe('3');

    await ptoRepository.deleteSupervisionEntry('se-1');
    await ptoRepository.deletePrescription('pr-1');
    expect(await ptoRepository.listSupervisionEntries('pr1')).toHaveLength(0);
    expect(await ptoRepository.listPrescriptions('pr1')).toHaveLength(0);
  });
});

describe('библиотека бланков, исполнительных схем и приложений к актам', () => {
  it('содержит бланки по всем видам работ, схемы и приложения', () => {
    const ids = new Set(BLANK_FORMS.map(f => f.id));
    const required = [
      'net-itp', 'net-cable-trench',
      'lowcurrent-laying', 'lowcurrent-test',
      'metal-install', 'metal-welding',
      'fin-facade', 'fin-roof-finish', 'fin-waterproofing', 'fin-interior', 'fin-landscaping',
      'lift-install',
      'scheme-rebar', 'scheme-welds', 'scheme-networks', 'scheme-openings',
      'app-photos', 'app-passports', 'app-appendix',
    ];
    for (const id of required) expect(ids.has(id)).toBe(true);
    expect(BLANK_FORMS.length).toBeGreaterThanOrEqual(37);
    expect(BLANK_CATEGORIES).toEqual(expect.arrayContaining(['lowcurrent', 'lifts', 'schemes', 'attachments']));
    expect(blankFormsByCategory('lowcurrent').length).toBeGreaterThanOrEqual(2);
    expect(blankFormsByCategory('lifts').length).toBeGreaterThanOrEqual(1);
    expect(blankFormsByCategory('schemes').every(f => f.kind === 'scheme')).toBe(true);
    expect(blankFormsByCategory('schemes').length).toBeGreaterThanOrEqual(4);
    expect(blankFormsByCategory('attachments').every(f => f.kind === 'attachment')).toBe(true);
    expect(blankFormsByCategory('attachments').length).toBeGreaterThanOrEqual(3);
    expect(getBlankForm('scheme-rebar').title).toContain('Исполнительная схема армирования');
  });

  it('выгружает шаблон исполнительной схемы и приложение к акту в Word, Excel и PDF', async () => {
    const scheme = getBlankForm('scheme-rebar');
    expect(BLANK_KIND_LABELS[scheme.kind ?? 'act']).toContain('исполнительной схемы');
    const docx = readZip(new Uint8Array(await buildBlankFormDocx(scheme, { object: 'ЖК Север', date: '10.06.2026' }).arrayBuffer()));
    const xml = utf8.decode(docx.get('word/document.xml')!);
    expect(xml).toContain('Исполнительная схема армирования железобетонной конструкции');
    expect(xml).toContain('Шаблон исполнительной схемы');
    expect(xml).toContain('ЖК Север');
    expect(xml).toContain('Ведомость армирования и отклонений');

    const html = buildBlankFormHtml(scheme, { object: 'ЖК Север' });
    expect(html).toContain('Исполнительная схема армирования железобетонной конструкции');
    expect(html).toContain('Шаблон исполнительной схемы');
    expect(html).toContain('Печать / Сохранить в PDF');

    const xlsx = readZip(new Uint8Array(await buildBlankFormXlsx(scheme, { object: 'ЖК Север' }).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet1.xml')).toBe(true);

    const app = getBlankForm('app-passports');
    const appHtml = buildBlankFormHtml(app);
    expect(appHtml).toContain('Приложение к акту: реестр документов о качестве материалов');
    expect(appHtml).toContain('Шаблон приложения к акту');
    const appDocx = readZip(new Uint8Array(await buildBlankFormDocx(app).arrayBuffer()));
    expect(utf8.decode(appDocx.get('word/document.xml')!)).toContain('Документы о качестве применённых материалов');
  });
});
