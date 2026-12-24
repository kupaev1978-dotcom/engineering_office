import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { ConstructionElement } from '../src/core/projects/model';
import {
  emptyParticipantsTemplate,
  ensureActSignatures,
  ACT_SIGNATORY_ROLES,
  type ActPartySignatures,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../src/core/pto/acts';
import { buildIdCompletenessReport } from '../src/core/pto/idPackage';
import {
  buildIdKit,
  buildIdKitDocx,
  buildIdKitPrintHtml,
  buildIdKitXlsx,
  buildIdKitZip,
  countIdKitDocumentsByCategory,
  type IdKitInput,
} from '../src/core/pto/idKit';
import type { ConcretePourLog } from '../src/core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
import type { InstallLogEntry } from '../src/core/pto/installLog';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../src/core/pto/model';
import type { ConstructionNoticeRecord } from '../src/core/pto/notices';
import type { TestReportRecord } from '../src/core/pto/testReports';
import type { KokkInspectionRecord } from '../src/core/pto/ttkKokk';
import type { MaterialBatchRecord } from '../src/core/pto/workLogs';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { bytesToBase64 } from '../src/infrastructure/media/imageCompression';

const DATE = '2026-03-15';
const TS = '2026-03-15T10:00:00.000Z';

function participants(): ProjectParticipantsTemplate {
  return {
    ...emptyParticipantsTemplate('p1', 'ЖК Север'),
    developerOrg: 'ООО Застройщик',
    contractorOrg: 'ООО Генподрядчик',
    repDeveloper: 'Директор Иванов И.И.',
    repDeveloperBasis: 'Приказ № 1',
    repContractor: 'Прораб Петров П.П.',
    repContractorBasis: 'Приказ № 2',
    repContractorQuality: 'Инженер Сидоров С.С.',
    repContractorQualityBasis: 'Приказ № 3',
    repDesigner: 'ГАП Кузнецов К.К.',
    repDesignerBasis: 'Приказ № 4',
    repSubcontractor: 'Мастер Смирнов А.А.',
    repSubcontractorBasis: 'Приказ № 5',
  };
}

function makeElement(id: string, code: string): ConstructionElement {
  return {
    id,
    projectId: 'p1',
    buildingId: null,
    levelId: null,
    code,
    name: `Конструкция ${code}`,
    elementType: 'slab',
    source: 'manual',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
  };
}

function fullySigned(): ActPartySignatures {
  const base = ensureActSignatures(participants());
  const out = { ...base } as ActPartySignatures;
  for (const role of ACT_SIGNATORY_ROLES) {
    out[role] = { ...out[role], signed: true, signedDate: DATE, originalReceived: true };
  }
  return out;
}

function makeAct(over: Partial<ExecutiveActRecord> = {}): ExecutiveActRecord {
  const tpl = participants();
  return {
    id: 'act1',
    projectId: 'p1',
    elementId: 'el1',
    templateId: 'aosr-344',
    actNumber: '1',
    actDate: DATE,
    objectName: 'ЖК Север',
    locationAxis: 'Ось 1',
    workDescription: 'Армирование плиты',
    projectDocsRef: 'КЖ-1',
    materialsAndCerts: 'А500С',
    testingAndSurveys: 'Схема № 1',
    startDate: '2026-03-10',
    endDate: DATE,
    normComplianceRef: 'СП 63.13330',
    nextWorkAllowed: 'Бетонирование',
    attachmentsNote: 'Схема',
    copiesCount: 3,
    developerOrg: tpl.developerOrg,
    contractorOrg: tpl.contractorOrg,
    subcontractorOrg: tpl.subcontractorOrg,
    designerOrg: tpl.designerOrg,
    repDeveloper: tpl.repDeveloper,
    repDeveloperBasis: tpl.repDeveloperBasis,
    repContractor: tpl.repContractor,
    repContractorBasis: tpl.repContractorBasis,
    repContractorQuality: tpl.repContractorQuality,
    repContractorQualityBasis: tpl.repContractorQualityBasis,
    repDesigner: tpl.repDesigner,
    repDesignerBasis: tpl.repDesignerBasis,
    repSubcontractor: tpl.repSubcontractor,
    repSubcontractorBasis: tpl.repSubcontractorBasis,
    attachmentIds: [],
    status: 'signed',
    signatures: fullySigned(),
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeWorkItem(over: Partial<WorkVolumeItem> = {}): WorkVolumeItem {
  return {
    id: 'w1',
    projectId: 'p1',
    elementId: 'el1',
    code: 'ВОР-1',
    name: 'Бетонирование плиты',
    unitLabel: 'м³',
    plannedQuantity: 10,
    completedQuantity: 10,
    normativeMaterialQty: 10,
    actualMaterialQty: 10,
    unitRateCost: null,
    sourceSolidId: null,
    sourceSolidRevision: null,
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeBatch(over: Partial<MaterialBatchRecord> = {}): MaterialBatchRecord {
  return {
    id: 'b1',
    projectId: 'p1',
    elementId: 'el1',
    materialName: 'Бетонная смесь БСГ В25',
    supplier: 'ООО Бетон-Строй',
    batchNumber: 'П-114',
    invoiceRef: '№ 452',
    deliveryDate: DATE,
    quantity: 12,
    unitLabel: 'м³',
    strength7dMPa: null,
    strength28dMPa: 28,
    targetClass: 'B25 W6 F150',
    status: 'accepted',
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeInspection(over: Partial<FieldInspectionRecord> = {}): FieldInspectionRecord {
  return {
    id: 'i1',
    projectId: 'p1',
    elementId: 'el1',
    kind: 'defect',
    title: 'Замечание по защитному слою',
    locationAxis: 'Ось 1',
    description: '',
    normativeRef: 'СП 63.13330',
    responsible: 'Прораб',
    dueDate: null,
    status: 'open',
    attachmentIds: [],
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeGeodetic(over: Partial<GeodeticMeasurement> = {}): GeodeticMeasurement {
  return {
    id: 'g1',
    projectId: 'p1',
    elementId: 'el1',
    axisLabel: 'А/1',
    designXM: 0,
    designYM: 0,
    dxMm: 4,
    dyMm: -3,
    dhMm: 5,
    allowedPlanMm: 15,
    allowedElevMm: 15,
    measuredDate: DATE,
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makePour(over: Partial<ConcretePourLog> = {}): ConcretePourLog {
  return {
    id: 'pl1',
    projectId: 'p1',
    elementId: 'el1',
    structureName: 'Плита Пм-1',
    pourDate: DATE,
    concreteClass: 'B25',
    volumeM3: 12,
    targetStrengthPercent: 70,
    datumTempC: -10,
    readings: [{ id: 'r1', hoursFromPour: 24, tempC: 20, note: '' }],
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeWelding(over: Partial<WeldingLogEntry> = {}): WeldingLogEntry {
  return {
    id: 'wl1',
    projectId: 'p1',
    elementId: 'el1',
    weldDate: DATE,
    jointLocation: 'Узел У-1',
    steelGrade: 'С245',
    electrodeOrWire: 'УОНИ-13/55',
    welderStamp: 'Клеймо 12',
    inspectionMethod: 'ВИК + УЗК',
    result: 'accepted',
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeKokk(over: Partial<KokkInspectionRecord> = {}): KokkInspectionRecord {
  return {
    id: 'k1',
    projectId: 'p1',
    elementId: 'el1',
    templateId: 'ttk-monolith',
    ttkCode: 'КОКК-1',
    ttkTitle: 'Бетонирование плиты',
    normRef: 'СП 70.13330',
    locationAxis: 'Ось 1',
    inspectionDate: DATE,
    masterName: 'Прораб',
    techSupervisionName: 'Стройконтроль',
    overallStatus: 'passed',
    entries: [],
    linkedInspectionIds: [],
    linkedAosrId: null,
    notes: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeTestReport(over: Partial<TestReportRecord> = {}): TestReportRecord {
  return {
    id: 'tr1',
    projectId: 'p1',
    kind: 'concrete',
    protocolNumber: '45',
    protocolDate: DATE,
    objectName: 'ЖК Север',
    elementId: 'el1',
    actId: 'act1',
    locationAxis: 'Плита Пм-1',
    normRef: 'ГОСТ 18105',
    labName: 'Строительная лаборатория',
    performer: 'Лаборант',
    conclusion: '',
    note: '',
    concreteClass: 'B25',
    batchNumber: 'П-114',
    sampleCount: 3,
    strength7dMPa: null,
    strength28dMPa: 28,
    pressureKind: 'hydraulic',
    testPressureMPa: null,
    holdMinutes: null,
    pressureDropMPa: null,
    allowedDropMPa: null,
    insulationResistanceMOhm: null,
    requiredResistanceMOhm: null,
    compactionFactor: null,
    requiredCompactionFactor: null,
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeNotice(over: Partial<ConstructionNoticeRecord> = {}): ConstructionNoticeRecord {
  return {
    id: 'n1',
    projectId: 'p1',
    kind: 'start',
    number: '3',
    noticeDate: DATE,
    objectName: 'ЖК Север',
    objectAddress: 'г. Москва',
    basis: 'Разрешение на строительство',
    senderOrg: 'ООО Застройщик',
    senderName: '',
    senderBasis: '',
    addresseeOrg: 'Госстройнадзор',
    addresseeName: '',
    addresseeAddress: '',
    eventDate: null,
    workScope: 'Начало работ',
    attachments: '',
    deliveryMethod: 'ЭДО',
    status: 'sent',
    sentDate: DATE,
    deliveryDate: null,
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function makeInstall(over: Partial<InstallLogEntry> = {}): InstallLogEntry {
  return {
    id: 'il1',
    projectId: 'p1',
    kind: 'slab',
    logNumber: '1',
    installDate: DATE,
    objectName: 'ЖК Север',
    elementId: 'el1',
    elementMark: 'П-1',
    locationAxis: 'Ось 1',
    slingScheme: '4СТ-5,0',
    slingBranches: 4,
    slingAngleDeg: 45,
    elementMassT: 2.8,
    slingSafeLoadT: 5,
    tempFixMethod: 'Сварка закладных',
    tempFixChecked: true,
    designElevationM: 3.3,
    actualElevationM: 3.3,
    allowedElevationMm: 10,
    planDeviationMm: 4,
    allowedPlanMm: 10,
    verticalDeviationMm: 2,
    allowedVerticalMm: 8,
    geodeticChecked: true,
    geodeticRef: 'ИГС-1',
    installer: 'Монтажник',
    note: '',
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function cleanInput(): IdKitInput {
  return {
    elements: [makeElement('el1', 'Пм-1')],
    workItems: [makeWorkItem()],
    acts: [makeAct()],
    batches: [makeBatch()],
    batchScanOwnerIds: ['b1'],
    inspections: [],
    geodeticPoints: [makeGeodetic()],
    pourLogs: [makePour()],
    weldingLogs: [],
    kokkList: [makeKokk()],
    testReports: [makeTestReport()],
    notices: [makeNotice()],
    installLogs: [],
    today: DATE,
  };
}

describe('Единый комплект ИД', () => {
  it('собирает готовый комплект: готовность 100%, матрица и реестр документов', () => {
    const model = buildIdKit(cleanInput());
    expect(model.summary.readinessPercent).toBe(100);
    expect(model.summary.status).toBe('ready');
    expect(model.summary.statusLabel).toBe('Комплект готов к сдаче');
    expect(model.blockers).toEqual([]);
    expect(model.summary.actsSigned).toBe(1);
    expect(model.summary.actsUnsigned).toBe(0);
    expect(model.summary.batchScansMissing).toBe(0);
    expect(model.documents.map(d => d.categoryId)).toEqual([
      'acts', 'batches', 'tests', 'kokk', 'geodetic', 'pours', 'notices',
    ]);
    expect(model.documents.find(d => d.categoryId === 'acts')?.statusTone).toBe('ok');
    expect(model.documents.find(d => d.categoryId === 'batches')?.statusLabel).toContain('скан приложен');
    expect(model.elements).toHaveLength(1);
    expect(model.elements[0].status).toBe('ready');
    expect(model.elements[0].hasAosrAllSigned).toBe(true);
    expect(model.elements[0].readinessPct).toBe(100);
    const requirementIds = model.requirements.map(req => req.id);
    expect(requirementIds).toContain('acts-signed');
    expect(requirementIds).toContain('tests-linked');
    expect(requirementIds).not.toContain('defects-closed');
    expect(requirementIds).not.toContain('welds-accepted');
    expect(model.summary.requirementsDone).toBe(model.summary.requirementsTotal);
    const counts = countIdKitDocumentsByCategory(model.documents);
    expect(counts.acts).toBe(1);
    expect(counts.tests).toBe(1);
    expect(counts.batches).toBe(1);
  });

  it('показывает, что мешает сдаче, и ведёт к конкретной записи', () => {
    const input: IdKitInput = {
      elements: [makeElement('el1', 'Пм-1'), makeElement('el2', 'Пм-2')],
      workItems: [
        makeWorkItem(),
        makeWorkItem({ id: 'w2', elementId: 'el2', code: 'ВОР-2', name: 'Бетонирование Пм-2', completedQuantity: 4 }),
      ],
      acts: [
        makeAct(),
        makeAct({ id: 'a-unsigned', actNumber: '2', elementId: null, status: 'draft', signatures: undefined }),
      ],
      batches: [
        makeBatch(),
        makeBatch({ id: 'b2', elementId: 'el2', materialName: 'Арматура Ø16 А500С', batchNumber: 'П-115' }),
      ],
      batchScanOwnerIds: ['b1'],
      inspections: [
        makeInspection({ id: 'i-overdue', dueDate: '2026-03-10', title: 'Просроченное замечание' }),
      ],
      geodeticPoints: [
        makeGeodetic(),
        makeGeodetic({ id: 'g2', elementId: 'el2', axisLabel: 'Б/2', dxMm: 30, dyMm: 20 }),
      ],
      pourLogs: [makePour()],
      weldingLogs: [makeWelding({ id: 'wl-rework', result: 'rework', elementId: 'el2', jointLocation: 'Узел У-7' })],
      kokkList: [makeKokk(), makeKokk({ id: 'k2', elementId: 'el2', ttkCode: 'КОКК-2', overallStatus: 'rejected' })],
      testReports: [
        makeTestReport(),
        makeTestReport({ id: 'tr-fail', protocolNumber: '46', elementId: 'el2', actId: 'a-unsigned', concreteClass: 'B30', strength28dMPa: 12 }),
        makeTestReport({ id: 'tr-unlinked', protocolNumber: '47', elementId: null, actId: null, concreteClass: 'B20' }),
      ],
      notices: [makeNotice(), makeNotice({ id: 'n2', number: '4', kind: 'finish', status: 'draft' })],
      installLogs: [],
      today: DATE,
    };

    const model = buildIdKit(input);
    const codes = model.blockers.map(b => b.code);
    expect(codes).toEqual(expect.arrayContaining([
      'unsigned-act',
      'vor-without-act',
      'batch-without-scan',
      'open-defect',
      'geo-out-of-tolerance',
      'weld-rework',
      'kokk-not-passed',
      'test-failed',
      'test-unlinked',
      'notice-draft',
    ]));
    expect(model.summary.readinessPercent).toBeLessThan(100);
    expect(model.summary.readinessPercent).toBeGreaterThan(0);
    expect(model.summary.status).not.toBe('ready');
    expect(model.summary.actsUnsigned).toBe(1);
    expect(model.summary.batchScansMissing).toBe(1);
    expect(model.summary.geoFailing).toBe(1);
    expect(model.summary.weldingRework).toBe(1);
    expect(model.summary.kokkNotPassed).toBe(1);
    expect(model.summary.testsFailed).toBe(1);
    expect(model.summary.noticesDraft).toBe(1);
    expect(model.summary.openDefects).toBe(1);
    expect(model.summary.overdueDefects).toBe(1);
    expect(model.summary.blockersCritical).toBeGreaterThan(0);
    expect(model.summary.blockersWarning).toBeGreaterThan(0);

    const unsigned = model.blockers.find(b => b.code === 'unsigned-act');
    expect(unsigned?.screen).toBe('acts');
    expect(unsigned?.focusKind).toBe('act');
    expect(unsigned?.focusId).toBe('a-unsigned');
    expect(unsigned?.severity).toBe('critical');
    expect(unsigned?.detail).toContain('Не подписали');

    const vorBlocker = model.blockers.find(b => b.code === 'vor-without-act');
    expect(vorBlocker?.screen).toBe('vor');
    expect(vorBlocker?.focusKind).toBe('workItem');
    expect(vorBlocker?.focusId).toBe('w2');

    const overdue = model.blockers.find(b => b.code === 'open-defect');
    expect(overdue?.severity).toBe('critical');
    expect(overdue?.detail).toContain('просрочено');

    const testFail = model.blockers.find(b => b.code === 'test-failed');
    expect(testFail?.focusKind).toBe('testReport');
    expect(testFail?.focusId).toBe('tr-fail');

    // Критичные блокеры идут первыми
    const severities = model.blockers.map(b => b.severity);
    const lastCritical = severities.lastIndexOf('critical');
    const firstWarning = severities.indexOf('warning');
    expect(lastCritical).toBeLessThan(firstWarning);

    const el2 = model.elements.find(row => row.elementId === 'el2');
    expect(el2?.hasAosrAllSigned).toBe(false);
    expect(el2?.hasGeodeticDone).toBe(false);
    expect(el2?.status).toBe('partial');
    expect(el2?.readinessPct).toBeLessThan(100);

    const el1 = model.elements.find(row => row.elementId === 'el1');
    expect(el1?.status).toBe('blocked');
    expect(el1?.hasAosrAllSigned).toBe(true);
  });

  it('экспортирует сводку в Word, Excel, печатную форму и полный ZIP-том', async () => {
    const input = cleanInput();
    const model = buildIdKit(input);
    const tpl = participants();

    const docx = readZip(new Uint8Array(await buildIdKitDocx('ЖК Север', model, tpl).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('Сводка комплекта ИД к сдаче объекта');
    expect(docXml).toContain('Что мешает сдаче');
    expect(docXml).toContain('Матрица комплектности по элементам');
    expect(docXml).toContain('Реестр документов комплекта ИД');
    expect(docXml).toContain('Готовность комплекта');

    const xlsx = readZip(new Uint8Array(await buildIdKitXlsx('ЖК Север', model).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(xlsx.has('xl/worksheets/sheet5.xml')).toBe(true);
    const registryXml = utf8.decode(xlsx.get('xl/worksheets/sheet5.xml')!);
    expect(registryXml).toContain('Акты АОСР');

    const html = buildIdKitPrintHtml('ЖК Север', model, tpl);
    expect(html).toContain('КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ К СДАЧЕ');
    expect(html).toContain('ЖК Север');
    expect(html).toContain('Пм-1');
    expect(html).toContain('Сдал: инженер ПТО');

    const attachment: FieldAttachment = {
      id: 'att-passport',
      projectId: 'p1',
      ownerKind: 'batch',
      ownerId: 'b1',
      fileName: 'passport.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 4,
      sha256: '',
      dataBase64: bytesToBase64(new Uint8Array([1, 2, 3, 4])),
      createdAt: TS,
    };
    const zip = readZip(new Uint8Array(await (await buildIdKitZip({
      projectName: 'ЖК Север',
      objectName: 'ЖК Север, корпус 1',
      participants: tpl,
      elements: input.elements,
      workItems: input.workItems,
      acts: input.acts,
      batches: input.batches,
      attachments: [attachment],
      inspections: input.inspections,
      geodeticPoints: input.geodeticPoints,
      pourLogs: input.pourLogs,
      weldingLogs: input.weldingLogs,
      kokkList: input.kokkList,
      testReports: input.testReports,
      notices: input.notices,
      installLogs: [makeInstall()],
    })).arrayBuffer()));
    expect(zip.has('01_Опись_и_аудит/Комплект_ИД.docx')).toBe(true);
    expect(zip.has('01_Опись_и_аудит/Комплект_ИД.xlsx')).toBe(true);
    expect(zip.has('01_Опись_и_аудит/Аудит_комплектности.txt')).toBe(true);
    expect(zip.has('02_Акты_АОСР/aosr-344-N1.docx')).toBe(true);
    expect(zip.has('02_Акты_АОСР/aosr-344-N1.xlsx')).toBe(true);
    expect(zip.has('03_Паспорта_и_сертификаты/att-pa_passport.pdf')).toBe(true);
    expect(zip.has('05_Протоколы_испытаний/Протокол_N45.docx')).toBe(true);
    expect(zip.has('06_Журналы_и_схемы/Извещение_N3.docx')).toBe(true);
    expect(zip.has('06_Журналы_и_схемы/Журнал_монтажных_работ.docx')).toBe(true);
    const audit = utf8.decode(zip.get('01_Опись_и_аудит/Аудит_комплектности.txt')!);
    expect(audit).toContain('100%');
  });

  it('строит ту же опись для акта приёма-передачи без чтения самих сканов', () => {
    const input = cleanInput();
    const synthetic: FieldAttachment[] = input.batchScanOwnerIds.map(ownerId => ({
      id: `scan:${ownerId}`,
      projectId: 'p1',
      ownerKind: 'batch',
      ownerId,
      fileName: '',
      mimeType: '',
      sizeBytes: 0,
      sha256: '',
      dataBase64: '',
      createdAt: '',
    }));
    const report = buildIdCompletenessReport({
      acts: input.acts,
      workItems: input.workItems,
      batches: input.batches,
      attachments: synthetic,
      inspections: input.inspections,
      geodeticPoints: input.geodeticPoints,
      pourLogs: input.pourLogs,
      weldingLogs: input.weldingLogs,
    });
    expect(report.missingChecklist).toEqual([]);
    expect(report.completenessPercent).toBe(100);
    expect(report.signedActsCount).toBe(1);
    expect(report.entries.some(entry => entry.key === 'act:act1')).toBe(true);
  });
});
