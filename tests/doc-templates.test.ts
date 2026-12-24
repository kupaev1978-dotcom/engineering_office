import { describe, expect, it } from 'vitest';
import {
  emptyParticipantsTemplate,
  ensureActSignatures,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../src/core/pto/acts';
import {
  DEFAULT_CUSTOMER_DOC_FIELDS,
  customerRequisiteFields,
  isCustomerDocTemplateConfigured,
  normalizeCustomerDocTemplate,
  resolveCustomerDocTemplate,
  splitWordingParagraphs,
  validateCustomerDocTemplate,
  type CustomerDocTemplate,
} from '../src/core/pto/docTemplates';
import { buildActDocx, buildActHtmlForPrint, buildActXlsx } from '../src/core/pto/actExport';
import {
  buildTestReportDocx,
  buildTestReportPrintHtml,
  evaluateTestReport,
  type TestReportRecord,
} from '../src/core/pto/testReports';
import { buildShiftReport, buildShiftReportDocx, buildShiftReportPrintHtml } from '../src/core/pto/shiftReport';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import type { FieldAttachment } from '../src/core/pto/model';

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

function makeAct(over: Partial<ExecutiveActRecord> = {}): ExecutiveActRecord {
  const tpl = participants();
  return {
    id: 'act1',
    projectId: 'p1',
    elementId: null,
    templateId: 'aosr-344',
    actNumber: '12',
    actDate: '2026-03-10',
    objectName: 'ЖК Север',
    locationAxis: 'Ось 2',
    workDescription: 'Армирование плиты перекрытия',
    projectDocsRef: 'КЖ-1',
    materialsAndCerts: 'А500С',
    testingAndSurveys: 'Схема № 1',
    startDate: '2026-03-08',
    endDate: '2026-03-10',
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
    status: 'draft',
    signatures: ensureActSignatures(tpl),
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
    protocolDate: '2026-03-15',
    objectName: 'ЖК Север',
    elementId: null,
    actId: null,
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

function photoAttachment(): FieldAttachment {
  return {
    id: 'ph-1',
    projectId: 'p1',
    ownerKind: 'act',
    ownerId: 'act1',
    fileName: 'photo.png',
    mimeType: 'image/png',
    sizeBytes: 68,
    sha256: 'abcdef1234567890',
    dataBase64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==',
    createdAt: TS,
  };
}

function customTemplate(over: Partial<CustomerDocTemplate> = {}): CustomerDocTemplate {
  return normalizeCustomerDocTemplate({
    customerName: 'ГКУ «Заказчик»',
    customerDetails: 'ИНН 7700000000',
    contractRef: '№ 14/2026',
    headerNote: 'Документация по требованиям технического заказчика',
    actWording: 'Строка акта 1\nСтрока акта 2',
    testWording: 'Требование к протоколу',
    shiftWording: 'Требование к отчёту смены',
    defaultNormRef: 'СП 48.13330.2019',
    actNumberPrefix: '14/',
    ...over,
  });
}

function docxXml(blob: Blob): Promise<string> {
  return blob.arrayBuffer().then(buffer => utf8.decode(readZip(new Uint8Array(buffer)).get('word/document.xml')!));
}

function xlsxSheetXml(blob: Blob, sheet = 1): Promise<string> {
  return blob.arrayBuffer().then(buffer => utf8.decode(readZip(new Uint8Array(buffer)).get(`xl/worksheets/sheet${sheet}.xml`)!));
}

describe('Шаблоны документов под требования заказчика', () => {
  it('нормализует шаблон, проверяет длину полей и определяет настройку', () => {
    const def = resolveCustomerDocTemplate(null);
    expect(def.fields).toEqual(DEFAULT_CUSTOMER_DOC_FIELDS);
    expect(def.customerName).toBe('');
    expect(isCustomerDocTemplateConfigured(def)).toBe(false);

    const custom = normalizeCustomerDocTemplate({ customerName: '  Заказчик  ', fields: { actSignatures: false } });
    expect(custom.customerName).toBe('Заказчик');
    expect(custom.fields.actSignatures).toBe(false);
    expect(custom.fields.actSigningControl).toBe(true);
    expect(isCustomerDocTemplateConfigured(custom)).toBe(true);
    expect(isCustomerDocTemplateConfigured(resolveCustomerDocTemplate({ docTemplate: custom }))).toBe(true);
    expect(isCustomerDocTemplateConfigured(resolveCustomerDocTemplate({ docTemplate: { ...custom, customerName: '' } }))).toBe(true);

    expect(customerRequisiteFields({ ...def, customerName: 'ООО Заказчик', customerDetails: 'ИНН 1', contractRef: 'Д-14' })).toEqual([
      { label: 'Заказчик (требования заказчика)', value: 'ООО Заказчик, ИНН 1' },
      { label: 'Договор / шифр объекта', value: 'Д-14' },
    ]);
    expect(customerRequisiteFields(def)).toEqual([]);
    expect(splitWordingParagraphs(' первая строка \n\n вторая строка ')).toEqual(['первая строка', 'вторая строка']);

    const invalid = validateCustomerDocTemplate({ ...def, customerName: 'x'.repeat(201), actWording: 'y'.repeat(4001) });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.length).toBeGreaterThanOrEqual(2);
    expect(validateCustomerDocTemplate(custom).valid).toBe(true);
  });

  it('подставляет реквизиты и формулировки заказчика в акт (Word, Excel, печать)', async () => {
    const tpl = customTemplate();
    const act = makeAct();

    const xml = await docxXml(buildActDocx(act, [], tpl));
    expect(xml).toContain('Документация по требованиям технического заказчика');
    expect(xml).toContain('ГКУ «Заказчик»');
    expect(xml).toContain('№ 14/2026');
    expect(xml).toContain('Дополнительные требования заказчика');
    expect(xml).toContain('Строка акта 1');
    expect(xml).toContain('Строка акта 2');
    expect(xml).toContain('Контроль подписания акта сторонами');
    expect(xml).toContain('Подписи представителей сторон');

    const sheet = await xlsxSheetXml(buildActXlsx(act, { docTemplate: tpl }));
    expect(sheet).toContain('Дополнительные требования заказчика');
    expect(sheet).toContain('Строка акта 1');
    expect(sheet).toContain('ГКУ «Заказчик»');

    const html = buildActHtmlForPrint(act, [], tpl);
    expect(html).toContain('Документация по требованиям технического заказчика');
    expect(html).toContain('ГКУ «Заказчик»');
    expect(html).toContain('Строка акта 1');
    expect(html).toContain('Контроль подписания сторон');
  });

  it('исключает отключённые блоки акта и сохраняет типовой вид без настроек', async () => {
    const baseTpl = customTemplate();
    const off = normalizeCustomerDocTemplate({
      ...baseTpl,
      fields: {
        ...baseTpl.fields,
        actRepresentatives: false,
        actCustomerRequisites: false,
        actSigningControl: false,
        actSignatures: false,
        actPhotos: false,
      },
    });
    const act = makeAct({ attachmentIds: ['ph-1'] });
    const xml = await docxXml(buildActDocx(act, [photoAttachment()], off));
    expect(xml).not.toContain('Представители участников строительства');
    expect(xml).not.toContain('Заказчик (требования заказчика)');
    expect(xml).not.toContain('Контроль подписания акта сторонами');
    expect(xml).not.toContain('Подписи представителей сторон');
    expect(xml).not.toContain('Приложение: фотофиксация освидетельствования');
    expect(xml).toContain('Дополнительные требования заказчика');

    const sheet = await xlsxSheetXml(buildActXlsx(act, { docTemplate: off }));
    expect(sheet).not.toContain('Подпись:');
    expect(sheet).toContain('Дополнительные требования заказчика');

    const html = buildActHtmlForPrint(act, [photoAttachment()], off);
    expect(html).not.toContain('Контроль подписания сторон');
    expect(html).not.toContain('class="sigs"');
    expect(html).not.toContain('Фотофиксация');
    expect(html).toContain('Дополнительные требования заказчика');

    const defaultXml = await docxXml(buildActDocx(act, []));
    expect(defaultXml).toContain('Представители участников строительства');
    expect(defaultXml).toContain('Контроль подписания акта сторонами');
    expect(defaultXml).toContain('Подписи представителей сторон');
    expect(defaultXml).not.toContain('Дополнительные требования заказчика');
  });

  it('применяет шаблон к протоколу испытаний и отчёту за смену', async () => {
    const tpl = customTemplate();
    const record = makeTestReport();
    const evaluation = evaluateTestReport({ record, allReports: [record] });

    const reportXml = await docxXml(buildTestReportDocx({
      record,
      evaluation,
      participants: participants(),
      docTemplate: tpl,
    }));
    expect(reportXml).toContain('Документация по требованиям технического заказчика');
    expect(reportXml).toContain('ГКУ «Заказчик»');
    expect(reportXml).toContain('Дополнительные требования заказчика');
    expect(reportXml).toContain('Требование к протоколу');
    expect(reportXml).toContain('Допущения и предупреждения');

    const noWarnTpl = normalizeCustomerDocTemplate({
      ...tpl,
      fields: { ...tpl.fields, testWarnings: false, testCustomerRequisites: false },
    });
    const reportNoWarnXml = await docxXml(buildTestReportDocx({
      record,
      evaluation,
      participants: participants(),
      docTemplate: noWarnTpl,
    }));
    expect(reportNoWarnXml).not.toContain('Допущения и предупреждения');
    expect(reportNoWarnXml).not.toContain('Заказчик (требования заказчика)');
    expect(reportNoWarnXml).toContain('Требование к протоколу');

    const reportHtml = buildTestReportPrintHtml({ record, evaluation, docTemplate: tpl });
    expect(reportHtml).toContain('Документация по требованиям технического заказчика');
    expect(reportHtml).toContain('Требование к протоколу');
    expect(reportHtml).toContain('ГКУ «Заказчик»');
    const reportHtmlNoReq = buildTestReportPrintHtml({ record, evaluation, docTemplate: noWarnTpl });
    expect(reportHtmlNoReq).not.toContain('ГКУ «Заказчик»');
    expect(reportHtmlNoReq).not.toContain('Допущения и предупреждения');

    const shift = buildShiftReport({
      projectId: 'p1',
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      date: '2026-03-15',
      workItems: [],
      acceptances: [],
      pourLogs: [],
      inspections: [],
      testReports: [],
      geodeticPoints: [],
      notices: [],
      weldingLogs: [],
      installLogs: [],
      foremanName: 'Прораб Петров',
      supervisorName: 'Инженер Сидоров',
    });
    const shiftXml = await docxXml(buildShiftReportDocx(shift, tpl));
    expect(shiftXml).toContain('Документация по требованиям технического заказчика');
    expect(shiftXml).toContain('ГКУ «Заказчик»');
    expect(shiftXml).toContain('Требование к отчёту смены');
    expect(shiftXml).toContain('подпись, дата');

    const noShiftSig = normalizeCustomerDocTemplate({
      ...tpl,
      fields: { ...tpl.fields, shiftSignatures: false, shiftCustomerRequisites: false },
    });
    const shiftNoSigXml = await docxXml(buildShiftReportDocx(shift, noShiftSig));
    expect(shiftNoSigXml).not.toContain('подпись, дата');
    expect(shiftNoSigXml).not.toContain('Заказчик (требования заказчика)');
    expect(shiftNoSigXml).toContain('Требование к отчёту смены');

    const shiftHtml = buildShiftReportPrintHtml(shift, tpl);
    expect(shiftHtml).toContain('Документация по требованиям технического заказчика');
    expect(shiftHtml).toContain('Требование к отчёту смены');
    expect(shiftHtml).toContain('class="sigs"');
    const shiftNoSigHtml = buildShiftReportPrintHtml(shift, noShiftSig);
    expect(shiftNoSigHtml).not.toContain('class="sigs"');
    expect(shiftNoSigHtml).not.toContain('ГКУ «Заказчик»');
  });
});
