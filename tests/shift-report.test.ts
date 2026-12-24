import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildShiftReport,
  buildShiftReportDocx,
  buildShiftReportPrintHtml,
  createShiftReportDocument,
  type ShiftReportInput,
} from '../src/core/pto/shiftReport';
import { validatePprDocument, type PprDocumentRecord } from '../src/core/pto/ppr';
import { summarizeWorkSchedule } from '../src/core/pto/operations';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const DATE = '2026-03-15';
const TS = '2026-03-15T10:00:00.000Z';

function workItem(over: Record<string, unknown>): never {
  return {
    id: 'w1', projectId: 'p1', elementId: null, code: 'ВОР-1', name: 'Бетонирование',
    unitLabel: 'м³', plannedQuantity: 10, completedQuantity: 0, normativeMaterialQty: 10,
    actualMaterialQty: 10, unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null,
    note: '', createdAt: '2026-03-01T00:00:00.000Z', updatedAt: DATESAFE(13), revision: 1,
    ...over,
  } as never;
}

function DATESAFE(day: number): string {
  return `2026-03-${String(day).padStart(2, '0')}T10:00:00.000Z`;
}

function acceptance(over: Record<string, unknown>): never {
  return {
    id: 'acc1', projectId: 'p1', workItemId: 'w1', acceptedDate: DATE, quantity: 1,
    actRef: 'КС-6а № 1', performer: 'Прораб', note: '', createdAt: DATESAFE(15),
    ...over,
  } as never;
}

function pourLog(over: Record<string, unknown>): never {
  return {
    id: 'pl1', projectId: 'p1', elementId: null, structureName: 'Плита Пм-1', pourDate: DATE,
    concreteClass: 'B25', volumeM3: 12, targetStrengthPercent: 70, datumTempC: -10,
    readings: [{ id: 'r1', hoursFromPour: 12, tempC: 18, note: '' }], note: '',
    createdAt: TS, updatedAt: TS, revision: 1,
    ...over,
  } as never;
}

function inspection(over: Record<string, unknown>): never {
  return {
    id: 'i1', projectId: 'p1', elementId: null, kind: 'defect', title: 'Замечание',
    locationAxis: 'Оси А-Б', description: '', normativeRef: 'СП 70', responsible: 'Прораб',
    dueDate: null, status: 'open', attachmentIds: [],
    createdAt: '2026-03-01T00:00:00.000Z', updatedAt: '2026-03-01T00:00:00.000Z', revision: 1,
    ...over,
  } as never;
}

function testReport(over: Record<string, unknown>): never {
  return {
    id: 'tr1', projectId: 'p1', kind: 'concrete', protocolNumber: '45', protocolDate: DATE,
    objectName: 'ЖК Север', elementId: null, actId: null, locationAxis: 'Плита Пм-1',
    normRef: 'ГОСТ 18105', labName: 'Лаборатория', performer: 'Лаб', conclusion: '',
    note: '', concreteClass: 'B25', batchNumber: 'П-114', sampleCount: 3,
    strength7dMPa: null, strength28dMPa: 28, pressureKind: 'hydraulic', testPressureMPa: null,
    holdMinutes: null, pressureDropMPa: null, allowedDropMPa: null, insulationResistanceMOhm: null,
    requiredResistanceMOhm: null, compactionFactor: null, requiredCompactionFactor: null,
    createdAt: TS, updatedAt: TS, revision: 1,
    ...over,
  } as never;
}

function geodetic(over: Record<string, unknown>): never {
  return {
    id: 'g1', projectId: 'p1', elementId: null, axisLabel: 'А/1', designXM: 0, designYM: 0,
    dxMm: 25, dyMm: 2, dhMm: 3, allowedPlanMm: 10, allowedElevMm: 10,
    measuredDate: DATE, note: '', createdAt: TS, updatedAt: TS, revision: 1,
    ...over,
  } as never;
}

function notice(over: Record<string, unknown>): never {
  return {
    id: 'n1', projectId: 'p1', kind: 'start', number: '3', noticeDate: DATE,
    objectName: 'ЖК Север', objectAddress: 'г. Москва', basis: '', workScope: 'Начало работ',
    senderOrg: '', senderName: '', senderBasis: '', addresseeOrg: 'Госстройнадзор',
    addresseeName: '', addresseeAddress: '', eventDate: null, attachments: '',
    deliveryMethod: '', status: 'sent', sentDate: DATE, deliveryDate: null, note: '',
    createdAt: TS, updatedAt: TS, revision: 1,
    ...over,
  } as never;
}

function welding(over: Record<string, unknown>): never {
  return {
    id: 'wl1', projectId: 'p1', elementId: null, weldDate: DATE, jointLocation: 'Узел У-1',
    steelGrade: 'С245', electrodeOrWire: 'УОНИ-13/55', welderStamp: 'Клеймо 12',
    inspectionMethod: 'ВИК + УЗК', result: 'accepted', note: '',
    createdAt: TS, updatedAt: TS, revision: 1,
    ...over,
  } as never;
}

function installLog(over: Record<string, unknown>): never {
  return {
    id: 'il1', projectId: 'p1', kind: 'slab', logNumber: '12', installDate: DATE,
    objectName: 'ЖК Север', elementId: null, elementMark: 'П-14', locationAxis: 'Ось Б',
    slingScheme: '4СТ', slingBranches: 4, slingAngleDeg: 30, elementMassT: 2.5,
    slingSafeLoadT: 5, tempFixMethod: 'Подкосы', tempFixChecked: true,
    designElevationM: 6.3, actualElevationM: 6.3, allowedElevationMm: 10,
    planDeviationMm: 4, allowedPlanMm: 10, verticalDeviationMm: null,
    allowedVerticalMm: null, geodeticChecked: true, geodeticRef: 'ГЕО-3',
    installer: 'Монтажники', note: '', createdAt: TS, updatedAt: TS, revision: 1,
    ...over,
  } as never;
}

const baseInput: ShiftReportInput = {
  projectId: 'p1',
  projectName: 'ЖК Север',
  objectName: 'Корпус 1',
  objectAddress: 'г. Москва, ул. Полевая',
  date: DATE,
  foremanName: 'Иванов И.И.',
  supervisorName: 'Петров П.П.',
  generatedAt: '2026-03-15T18:00:00.000Z',
  workItems: [
    workItem({ id: 'w1', code: 'ВОР-1', completedQuantity: 5, updatedAt: DATESAFE(15) }),
    workItem({ id: 'w2', code: 'ВОР-2', completedQuantity: 2, updatedAt: DATESAFE(14) }),
    workItem({ id: 'w3', code: 'ВОР-3', completedQuantity: 0, updatedAt: DATESAFE(15) }),
    workItem({ id: 'w-other', projectId: 'p2', code: 'ВОР-9', completedQuantity: 4, updatedAt: DATESAFE(15) }),
  ],
  acceptances: [
    acceptance({ id: 'acc1', workItemId: 'w1', acceptedDate: DATE, quantity: 2 }),
    acceptance({ id: 'acc2', workItemId: 'w2', acceptedDate: '2026-03-14', quantity: 1 }),
    acceptance({ id: 'acc-other', projectId: 'p2', acceptedDate: DATE, quantity: 9 }),
  ],
  pourLogs: [
    pourLog({ id: 'pl1', pourDate: DATE, volumeM3: 12 }),
    pourLog({ id: 'pl2', pourDate: '2026-03-14', volumeM3: 8 }),
    pourLog({ id: 'pl-other', projectId: 'p2', pourDate: DATE, volumeM3: 5 }),
  ],
  inspections: [
    inspection({ id: 'd-issued', title: 'Выдано сегодня', createdAt: DATESAFE(15), updatedAt: DATESAFE(15), status: 'open' }),
    inspection({ id: 'd-closed', title: 'Закрыто сегодня', createdAt: DATESAFE(10), updatedAt: DATESAFE(15), status: 'resolved' }),
    inspection({ id: 'd-overdue', title: 'Просрочено', createdAt: DATESAFE(10), updatedAt: DATESAFE(10), status: 'open', dueDate: '2026-03-14' }),
    inspection({ id: 'd-open', title: 'В работе', createdAt: DATESAFE(10), updatedAt: DATESAFE(10), status: 'in_progress', dueDate: '2026-03-20' }),
    inspection({ id: 'd-aosr', kind: 'aosr', title: 'Не замечание', createdAt: DATESAFE(15), updatedAt: DATESAFE(15) }),
    inspection({ id: 'd-other', projectId: 'p2', title: 'Чужое', createdAt: DATESAFE(15), updatedAt: DATESAFE(15) }),
  ],
  testReports: [
    testReport({ id: 'tr1', protocolNumber: '45', protocolDate: DATE }),
    testReport({ id: 'tr-old', protocolNumber: '40', protocolDate: '2026-03-14' }),
    testReport({ id: 'tr-other', projectId: 'p2', protocolNumber: '99', protocolDate: DATE }),
  ],
  geodeticPoints: [
    geodetic({ id: 'g1', measuredDate: DATE }),
    geodetic({ id: 'g-old', measuredDate: '2026-03-14', dxMm: 2 }),
    geodetic({ id: 'g-other', projectId: 'p2', measuredDate: DATE }),
  ],
  notices: [
    notice({ id: 'n1', noticeDate: DATE }),
    notice({ id: 'n-old', noticeDate: '2026-03-14' }),
    notice({ id: 'n-other', projectId: 'p2', noticeDate: DATE }),
  ],
  weldingLogs: [
    welding({ id: 'wl1', weldDate: DATE }),
    welding({ id: 'wl-old', weldDate: '2026-03-14' }),
    welding({ id: 'wl-other', projectId: 'p2', weldDate: DATE }),
  ],
  installLogs: [
    installLog({ id: 'il1', installDate: DATE }),
    installLog({ id: 'il-old', installDate: '2026-03-14' }),
    installLog({ id: 'il-other', projectId: 'p2', installDate: DATE }),
  ],
};

afterEach(async () => {
  const docs = await ptoRepository.listPprDocs('shift-pr1');
  for (const doc of docs) await ptoRepository.deletePprDoc(doc.id);
});

describe('Отчёт прораба за смену: сборка данных', () => {
  it('собирает разделы за выбранную дату и фильтрует чужие проекты', () => {
    const report = buildShiftReport(baseInput);
    expect(report.projectId).toBe('p1');
    expect(report.objectName).toBe('Корпус 1');
    expect(report.date).toBe(DATE);
    expect(report.title).toContain('Отчёт за смену');
    expect(report.foremanName).toBe('Иванов И.И.');
    expect(report.supervisorName).toBe('Петров П.П.');
    expect(report.sections).toHaveLength(9);
    expect(report.summaryRows).toHaveLength(9);

    const works = report.sections.find(section => section.id === 'works');
    expect(works?.items.map(item => item.id)).toEqual(['w1']);
    expect(works?.items[0].focus).toEqual({ kind: 'workItem', id: 'w1' });
    expect(works?.items[0].detail).toContain('принято КС-6а: 2 м³');
    expect(works?.totalLabel).toContain('Нарастающим итогом: 2 поз.');

    const acceptances = report.sections.find(section => section.id === 'acceptances');
    expect(acceptances?.items.map(item => item.id)).toEqual(['acc1']);
    expect(acceptances?.items[0].focus).toEqual({ kind: 'workItem', id: 'w1' });
    expect(acceptances?.items[0].detail).toContain('Принято 2 м³');

    const pours = report.sections.find(section => section.id === 'pours');
    expect(pours?.items.map(item => item.id)).toEqual(['pl1']);
    expect(pours?.items[0].focus).toEqual({ kind: 'pourLog', id: 'pl1' });
    expect(pours?.items[0].detail).toContain('зрелость');
    expect(pours?.items[0].detail).toContain('18 °C');

    const inspections = report.sections.find(section => section.id === 'inspections');
    expect(inspections?.items.map(item => item.id).sort()).toEqual(['d-closed', 'd-issued', 'd-overdue']);
    expect(inspections?.items.find(item => item.id === 'd-issued')?.detail).toContain('выдано');
    expect(inspections?.items.find(item => item.id === 'd-closed')?.detail).toContain('закрыто');
    expect(inspections?.items.find(item => item.id === 'd-overdue')?.detail).toContain('просрочено');
    expect(inspections?.dayLabel).toBe('Выдано: 1 · закрыто: 1 · просрочено: 1');

    const tests = report.sections.find(section => section.id === 'tests');
    expect(tests?.items.map(item => item.id)).toEqual(['tr1']);
    expect(tests?.items[0].title).toContain('Протокол № 45');
    expect(tests?.items[0].focus).toEqual({ kind: 'testReport', id: 'tr1' });

    const geodeticSection = report.sections.find(section => section.id === 'geodetic');
    expect(geodeticSection?.items.map(item => item.id)).toEqual(['g1']);
    expect(geodeticSection?.items[0].detail).toContain('превышение допуска');

    const noticesSection = report.sections.find(section => section.id === 'notices');
    expect(noticesSection?.items.map(item => item.id)).toEqual(['n1']);
    expect(noticesSection?.items[0].focus).toEqual({ kind: 'notice', id: 'n1' });

    const weldingSection = report.sections.find(section => section.id === 'welding');
    expect(weldingSection?.items.map(item => item.id)).toEqual(['wl1']);
    expect(weldingSection?.items[0].focus).toEqual({ kind: 'welding', id: 'wl1' });

    const installSection = report.sections.find(section => section.id === 'install');
    expect(installSection?.items.map(item => item.id)).toEqual(['il1']);
    expect(installSection?.items[0].focus).toEqual({ kind: 'install', id: 'il1' });
  });

  it('считает итоги за смену и нарастающим итогом', () => {
    const report = buildShiftReport(baseInput);
    const expectedProgress = Math.round(summarizeWorkSchedule([baseInput.workItems[0], baseInput.workItems[1]]).averageVolumeProgressPercent * 10) / 10;
    expect(report.summary).toMatchObject({
      worksDoneToday: 1,
      worksTotalWithProgress: 2,
      workProgressPercent: expectedProgress,
      acceptancesToday: 1,
      acceptancesTotal: 2,
      poursToday: 1,
      pourVolumeTodayM3: 12,
      poursTotal: 2,
      pourVolumeTotalM3: 20,
      defectsIssuedToday: 1,
      defectsClosedToday: 1,
      defectsOverdue: 1,
      defectsOpen: 3,
      defectsTotal: 4,
      testReportsToday: 1,
      testReportsTotal: 2,
      geodeticToday: 1,
      geodeticTotal: 2,
      noticesToday: 1,
      noticesTotal: 2,
      weldingToday: 1,
      weldingTotal: 2,
      installToday: 1,
      installTotal: 2,
    });
    const summaryLabels = report.summaryRows.map(row => row.label);
    expect(summaryLabels).toContain('Выполненные работы (ВОР)');
    expect(summaryLabels).toContain('Приёмки КС-6а');
    expect(summaryLabels).toContain('Заливки и прогрев бетона');
    expect(summaryLabels).toContain('Замечания стройконтроля');
    expect(summaryLabels).toContain('Журнал монтажных работ');
    expect(report.summaryRows.find(row => row.label === 'Заливки и прогрев бетона')?.day).toContain('12');
  });

  it('показывает «нет записей» в пустых разделах и нулевые итоги', () => {
    const report = buildShiftReport({
      ...baseInput,
      date: '2026-03-01',
      workItems: [],
      acceptances: [],
      pourLogs: [],
      inspections: [],
      testReports: [],
      geodeticPoints: [],
      notices: [],
      weldingLogs: [],
      installLogs: [],
    });
    for (const section of report.sections) {
      expect(section.items).toHaveLength(0);
      expect(section.emptyText.toLowerCase()).toContain('нет записей');
    }
    expect(report.summary.worksDoneToday).toBe(0);
    expect(report.summary.poursToday).toBe(0);
    expect(report.summary.testReportsToday).toBe(0);
    expect(report.summary.installToday).toBe(0);
  });
});

describe('Отчёт прораба за смену: документ, Word, PDF и резервная копия', () => {
  it('упаковывает отчёт в документ и наращивает ревизию при повторном сохранении', () => {
    const report = buildShiftReport(baseInput);
    const first = createShiftReportDocument({ report });
    expect(first.kind).toBe('shift-report');
    expect(first.shiftReport?.date).toBe(DATE);
    expect(first.shiftReport?.report.summaryRows).toHaveLength(9);
    expect(validatePprDocument(first).valid).toBe(true);

    const second = createShiftReportDocument({ report, existing: first });
    expect(second.id).toBe(first.id);
    expect(second.revision).toBe(2);
    expect(second.shiftReport?.revision).toBe(2);
    expect(second.createdAt).toBe(first.createdAt);

    const broken: PprDocumentRecord = { ...first, shiftReport: undefined };
    expect(validatePprDocument(broken).valid).toBe(false);
  });

  it('выгружает отчёт в Word и печатную форму A4', async () => {
    const report = buildShiftReport(baseInput);
    const docxBlob = buildShiftReportDocx(report);
    const entries = readZip(new Uint8Array(await docxBlob.arrayBuffer()));
    const xml = utf8.decode(entries.get('word/document.xml')!);
    expect(xml).toContain('ОТЧЁТ ПРОРАБА ЗА СМЕНУ');
    expect(xml).toContain('Отчёт за смену');
    expect(xml).toContain('Корпус 1');
    expect(xml).toContain(DATE);
    expect(xml).toContain('Итоги за смену и нарастающим итогом');
    expect(xml).toContain('Выполненные работы (ВОР)');
    expect(xml).toContain('Производитель работ (прораб)');
    expect(xml).toContain('Иванов И.И.');
    expect(xml).toContain('Петров П.П.');

    const html = buildShiftReportPrintHtml(report);
    expect(html).toContain('ОТЧЁТ ПРОРАБА ЗА СМЕНУ');
    expect(html).toContain('Корпус 1');
    expect(html).toContain('Иванов И.И.');
    expect(html).toContain('Петров П.П.');
    expect(html).toContain('Итоги за смену и нарастающим итогом');
    expect(html).toContain('@media print');

    const emptyReport = buildShiftReport({ ...baseInput, workItems: [], acceptances: [], pourLogs: [], inspections: [], testReports: [], geodeticPoints: [], notices: [], weldingLogs: [], installLogs: [] });
    expect(buildShiftReportPrintHtml(emptyReport)).toContain('Нет записей за выбранную смену.');
  });

  it('сохраняет отчёт в документы и возвращает его из резервной копии', async () => {
    const registry = {
      projects: [{
        id: 'shift-pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: TS, updatedAt: TS,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const report = buildShiftReport({
      ...baseInput,
      projectId: 'shift-pr1',
      projectName: 'ЖК Север',
      workItems: [],
      acceptances: [],
      pourLogs: [],
      inspections: [],
      testReports: [],
      geodeticPoints: [],
      notices: [],
      weldingLogs: [],
      installLogs: [],
    });
    const doc = createShiftReportDocument({ report });
    await ptoRepository.savePprDoc(doc);
    const listed = await ptoRepository.listPprDocs('shift-pr1');
    expect(listed.some(item => item.id === doc.id && item.kind === 'shift-report')).toBe(true);

    const restored = await readBackup(await createBackup(registry));
    const restoredDoc = restored.pprDocuments.find(item => item.id === doc.id);
    expect(restoredDoc?.kind).toBe('shift-report');
    expect(restoredDoc?.shiftReport?.date).toBe(DATE);
    expect(restoredDoc?.shiftReport?.report.title).toContain('Отчёт за смену');
  });
});
