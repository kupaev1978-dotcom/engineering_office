import { describe, expect, it } from 'vitest';
import {
  REGISTRY_KINDS,
  REGISTRY_LABELS,
  REGISTRY_SPECS,
  build1CExchangeXlsx,
  buildAllImportTemplatesXlsx,
  buildAllRegistriesXlsx,
  buildImportTemplateXlsx,
  buildKs2For1CCsv,
  buildKs2For1CXlsx,
  buildKs3For1CCsv,
  buildKs3For1CXlsx,
  buildM29For1CCsv,
  buildM29For1CXlsx,
  buildRegistryXlsx,
  importRegistryRecords,
  parseRegistryImportRows,
  parseRegistryWorkbook,
  registryCount,
  type RegistryExportData,
} from '../src/core/pto/excelBridge';
import { buildXlsx } from '../src/infrastructure/export/ooxml';
import { readXlsxWorkbook } from '../src/core/pto/xlsxReader';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import type { FieldInspectionRecord, WorkScheduleTask, WorkVolumeItem } from '../src/core/pto/model';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from '../src/core/pto/acts';
import type { GeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../src/core/pto/workLogs';
import { createTestReport, type TestReportRecord } from '../src/core/pto/testReports';

const ts = '2026-06-15T00:00:00.000Z';

async function zipText(blob: Blob, path: string): Promise<string> {
  const entries = readZip(new Uint8Array(await blob.arrayBuffer()));
  return utf8.decode(entries.get(path)!);
}

async function zipWorkbookName(blob: Blob): Promise<string> {
  return zipText(blob, 'xl/workbook.xml');
}

async function csvText(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(Array.from(bytes.slice(0, 3))).toEqual([0xEF, 0xBB, 0xBF]);
  return utf8.decode(bytes);
}

const participants: ProjectParticipantsTemplate = {
  projectId: 'p1',
  objectFullName: 'ЖК Север, корпус 1',
  developerOrg: 'ООО Застройщик',
  contractorOrg: 'ООО Генподряд',
  subcontractorOrg: '',
  designerOrg: 'АО Проектировщик',
  repDeveloper: 'Петров П.П.',
  repDeveloperBasis: 'Приказ № 15',
  repContractor: 'Иванов И.И.',
  repContractorBasis: 'Приказ № 3',
  repContractorQuality: 'Сидоров С.С.',
  repContractorQualityBasis: 'Приказ № 4',
  repDesigner: 'Кузнецов К.К.',
  repDesignerBasis: 'Договор № 7',
  repSubcontractor: '',
  repSubcontractorBasis: '',
  updatedAt: ts,
  revision: 1,
};

const workItem: WorkVolumeItem = {
  id: 'w1',
  projectId: 'p1',
  elementId: null,
  code: '01-01',
  name: 'Монтаж монолитного перекрытия Пм-1',
  unitLabel: 'м³',
  plannedQuantity: 125.5,
  completedQuantity: 40,
  normativeMaterialQty: 63,
  actualMaterialQty: 58,
  unitRateCost: 12500,
  sourceSolidId: null,
  sourceSolidRevision: null,
  note: '',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const acceptance: WorkAcceptanceEntry = {
  id: 'a1',
  projectId: 'p1',
  workItemId: 'w1',
  acceptedDate: '2026-06-10',
  quantity: 25,
  actRef: 'КС-6а № 1',
  performer: 'Иванов И.И.',
  note: '',
  createdAt: ts,
};

const scheduleTask: WorkScheduleTask = {
  id: 's1',
  projectId: 'p1',
  workItemId: 'w1',
  elementId: null,
  title: 'Монтаж перекрытия 3 этажа',
  startDate: '2026-06-01',
  endDate: '2026-06-15',
  progressPercent: 35,
  laborManHours: 240,
  machineHours: 32,
  assignedCrew: 'Бригада № 2',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const act: ExecutiveActRecord = {
  id: 'act1',
  projectId: 'p1',
  elementId: null,
  templateId: 'aosr-344',
  actNumber: '1',
  actDate: '2026-06-20',
  objectName: 'ЖК Север, корпус 1',
  locationAxis: 'Оси 2–4 / Б–В',
  workDescription: 'Армирование монолитной плиты перекрытия',
  projectDocsRef: 'ДСП-2026-КЖ, лист 12',
  materialsAndCerts: 'Арматура А500С — сертификаты',
  testingAndSurveys: 'Входной контроль, геодезическая схема',
  startDate: '2026-06-01',
  endDate: '2026-06-18',
  normComplianceRef: 'СП 70.13330.2012, СП 63.13330.2018',
  nextWorkAllowed: 'Разрешается бетонирование',
  attachmentsNote: 'Исполнительная схема',
  copiesCount: 3,
  developerOrg: 'ООО Застройщик',
  contractorOrg: 'ООО Генподряд',
  subcontractorOrg: '',
  designerOrg: 'АО Проектировщик',
  repDeveloper: 'Петров П.П.',
  repDeveloperBasis: '',
  repContractor: 'Иванов И.И.',
  repContractorBasis: '',
  repContractorQuality: 'Сидоров С.С.',
  repContractorQualityBasis: '',
  repDesigner: 'Кузнецов К.К.',
  repDesignerBasis: '',
  repSubcontractor: '',
  repSubcontractorBasis: '',
  attachmentIds: [],
  status: 'draft',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const batch: MaterialBatchRecord = {
  id: 'b1',
  projectId: 'p1',
  elementId: null,
  materialName: 'Бетонная смесь B25',
  supplier: 'ООО БетонСтрой',
  batchNumber: 'П-2026-14',
  invoiceRef: 'ТН № 118',
  deliveryDate: '2026-06-10',
  quantity: 18,
  unitLabel: 'м³',
  strength7dMPa: 18.5,
  strength28dMPa: 29.4,
  targetClass: 'B25 W6 F150',
  status: 'accepted',
  note: '',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const geodetic: GeodeticMeasurement = {
  id: 'g1',
  projectId: 'p1',
  elementId: null,
  axisLabel: 'Ось А/1, колонна К-1',
  designXM: 125.4,
  designYM: 48.15,
  dxMm: 4,
  dyMm: -3,
  dhMm: 6,
  allowedPlanMm: 10,
  allowedElevMm: 10,
  measuredDate: '2026-06-12',
  note: '',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const inspection: FieldInspectionRecord = {
  id: 'i1',
  projectId: 'p1',
  elementId: null,
  kind: 'defect',
  title: 'Защитный слой арматуры плиты',
  locationAxis: 'Оси 2–4 / Б–В, этаж 3',
  description: 'Защитный слой менее 20 мм в зоне оси 3',
  normativeRef: 'СП 63.13330.2018 п. 10.3.2',
  responsible: 'Иванов И.И., прораб',
  dueDate: '2026-06-25',
  status: 'open',
  attachmentIds: ['att-1'],
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const testReport: TestReportRecord = {
  ...createTestReport({
    projectId: 'p1',
    projectName: 'ЖК Север',
    objectName: 'ЖК Север, корпус 1',
    kind: 'concrete',
    number: 'П-7',
    today: '2026-06-14',
  }),
  locationAxis: 'Оси 2–4, перекрытие 3 этажа',
  concreteClass: 'B25',
  batchNumber: 'П-2026-14',
  strength7dMPa: 18.5,
  strength28dMPa: 29.4,
  conclusion: 'Бетон соответствует классу B25',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const exportData: RegistryExportData = {
  projectName: 'ЖК Север',
  workItems: [workItem],
  schedule: [scheduleTask],
  acts: [act],
  batches: [batch],
  geodetic: [geodetic],
  inspections: [inspection],
  testReports: [testReport],
};

const oneCArgs = {
  projectName: 'ЖК Север',
  participants,
  workItems: [workItem],
  acceptances: [acceptance],
  batches: [batch],
  actNumber: '12',
  actDate: '2026-06-20',
  periodFrom: '2026-06-01',
  periodTo: '2026-06-30',
};

describe('Excel-мост и обмен с 1С', () => {
  it('строит шаблоны массового импорта для всех 7 реестров с листами «Данные» и «Подсказки»', async () => {
    for (const kind of REGISTRY_KINDS) {
      const blob = buildImportTemplateXlsx(kind);
      const workbook = await zipWorkbookName(blob);
      expect(workbook).toContain('name="Данные"');
      expect(workbook).toContain('name="Подсказки"');
      const dataSheet = await zipText(blob, 'xl/worksheets/sheet1.xml');
      for (const column of REGISTRY_SPECS[kind].columns) {
        expect(dataSheet).toContain(column.title);
      }
      const hintsSheet = await zipText(blob, 'xl/worksheets/sheet2.xml');
      expect(hintsSheet).toContain('Пример заполнения строки данных');
      expect(hintsSheet).toContain(REGISTRY_LABELS[kind]);
    }

    const all = buildAllImportTemplatesXlsx();
    const allWorkbook = await zipWorkbookName(all);
    for (const kind of REGISTRY_KINDS) {
      expect(allWorkbook).toContain(`name="${REGISTRY_LABELS[kind].replace(/&/g, '&amp;')}"`);
    }
    expect(allWorkbook).toContain('name="Подсказки"');
    const allZip = readZip(new Uint8Array(await all.arrayBuffer()));
    expect([...allZip.keys()].filter(path => path.startsWith('xl/worksheets/sheet'))).toHaveLength(REGISTRY_KINDS.length + 1);
  });

  it('читает xlsx обратно и импортирует примеры всех реестров через шаблоны', async () => {
    let importedVor: WorkVolumeItem | null = null;
    let importedVorId = '';
    for (const kind of REGISTRY_KINDS) {
      const spec = REGISTRY_SPECS[kind];
      const headers = spec.columns.map(column => ({ value: column.title, style: 'header' as const }));
      const exampleRow = spec.columns.map(column => column.example);
      const blob = buildXlsx([{ name: 'Данные', rows: [headers, exampleRow] }]);
      const sheets = await readXlsxWorkbook(new Uint8Array(await blob.arrayBuffer()));
      const { sheetName, result } = parseRegistryWorkbook(kind, sheets);
      expect(sheetName).toBe('Данные');
      expect(result.errors).toEqual([]);
      expect(result.rows).toHaveLength(1);

      const outcome = importRegistryRecords(kind, result.rows, {
        projectId: 'p1',
        projectName: 'ЖК Север',
        objectName: 'ЖК Север, корпус 1',
        participants,
        workItems: importedVor ? [importedVor] : [],
        now: ts,
      });
      expect(outcome.errors).toEqual([]);
      expect(outcome.records).toHaveLength(1);
      if (kind === 'vor') importedVor = outcome.records[0] as WorkVolumeItem;
      if (kind === 'vor') {
        const item = outcome.records[0] as WorkVolumeItem;
        importedVorId = item.id;
        expect(item.name).toBe('Монтаж монолитного перекрытия Пм-1');
        expect(item.unitLabel).toBe('м³');
        expect(item.plannedQuantity).toBe(125.5);
        expect(item.unitRateCost).toBe(12500);
      }
      if (kind === 'schedule') {
        const task = outcome.records[0] as WorkScheduleTask;
        expect(task.workItemId).toBe(importedVorId);
        expect(task.startDate).toBe('2026-06-01');
        expect(task.endDate).toBe('2026-06-15');
      }
      if (kind === 'batches') {
        const record = outcome.records[0] as MaterialBatchRecord;
        expect(record.status).toBe('accepted');
        expect(record.unitLabel).toBe('м³');
        expect(record.strength28dMPa).toBe(29.4);
      }
      if (kind === 'geodetic') {
        const record = outcome.records[0] as GeodeticMeasurement;
        expect(record.dxMm).toBe(4);
        expect(record.dyMm).toBe(-3);
        expect(record.measuredDate).toBe('2026-06-12');
      }
      if (kind === 'acts') {
        const record = outcome.records[0] as ExecutiveActRecord;
        expect(record.templateId).toBe('aosr-344');
        expect(record.actDate).toBe('2026-06-20');
        expect(record.status).toBe('draft');
      }
      if (kind === 'inspections') {
        const record = outcome.records[0] as FieldInspectionRecord;
        expect(record.kind).toBe('defect');
        expect(record.status).toBe('open');
      }
      if (kind === 'test-reports') {
        const record = outcome.records[0] as TestReportRecord;
        expect(record.kind).toBe('concrete');
        expect(record.concreteClass).toBe('B25');
        expect(record.strength28dMPa).toBe(29.4);
      }
    }
  });

  it('сообщает об ошибках строк и пропускает некорректные записи при импорте', () => {
    const spec = REGISTRY_SPECS.vor;
    const headers = spec.columns.map(column => column.title);
    const makeRow = (values: Partial<Record<string, string>>): string[] =>
      spec.columns.map(column => values[column.key] ?? '');
    const result = parseRegistryImportRows('vor', [
      headers,
      makeRow({ unitLabel: 'м³', plannedQuantity: '10' }),
      makeRow({ name: 'Кладка стен', unitLabel: 'м³', plannedQuantity: 'abc' }),
      makeRow({ name: 'Кладка перегородок', unitLabel: 'м2', plannedQuantity: '25,5' }),
      makeRow({ name: '# пропустить строку', unitLabel: 'м³', plannedQuantity: '1' }),
    ]);
    expect(result.errors).toHaveLength(2);
    expect(result.errors[0]).toContain('Строка 2');
    expect(result.errors[1]).toContain('не является числом');
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].line).toBe(4);

    const outcome = importRegistryRecords('vor', result.rows, { projectId: 'p1', projectName: 'ЖК Север', now: ts });
    expect(outcome.errors).toEqual([]);
    expect(outcome.records).toHaveLength(1);
    const record = outcome.records[0] as WorkVolumeItem;
    expect(record.unitLabel).toBe('м²');
    expect(record.plannedQuantity).toBe(25.5);

    const missingHeader = parseRegistryImportRows('vor', [['Код', 'Наименование работы'], ['01', 'Работа']]);
    expect(missingHeader.errors.some(message => message.includes('Не найдена обязательная колонка «Ед. изм.»'))).toBe(true);
  });

  it('выгружает все реестры одной книгой Excel и отдельные реестры', async () => {
    const all = buildAllRegistriesXlsx(exportData, '2026-06-20');
    const workbook = await zipWorkbookName(all);
    for (const title of ['Сводка', ...REGISTRY_KINDS.map(kind => REGISTRY_LABELS[kind])]) {
      expect(workbook).toContain(`name="${title.replace(/&/g, '&amp;')}"`);
    }
    const allZip = readZip(new Uint8Array(await all.arrayBuffer()));
    expect(allZip.has('xl/worksheets/sheet8.xml')).toBe(true);
    expect(allZip.has('xl/worksheets/sheet9.xml')).toBe(false);
    const vorSheet = utf8.decode(allZip.get('xl/worksheets/sheet2.xml')!);
    expect(vorSheet).toContain('Монтаж монолитного перекрытия Пм-1');
    expect(vorSheet).toContain('Код');
    expect(vorSheet).toContain('Стоимость по плану, руб.');
    const summarySheet = utf8.decode(allZip.get('xl/worksheets/sheet1.xml')!);
    expect(summarySheet).toContain('Реестры ПТО');
    expect(summarySheet).toContain('Протоколы испытаний');
    expect(registryCount('vor', exportData)).toBe(1);
    expect(registryCount('test-reports', exportData)).toBe(1);

    const single = buildRegistryXlsx('batches', exportData, '2026-06-20');
    const singleWorkbook = await zipWorkbookName(single);
    expect(singleWorkbook).toContain('name="Партии (входной контроль)"');
    const singleSheet = await zipText(single, 'xl/worksheets/sheet1.xml');
    expect(singleSheet).toContain('Бетонная смесь B25');
    expect(singleSheet).toContain('Принято (входной контроль)');
  });

  it('выгруженные реестры читаются обратно и импортируются (обратный мост)', async () => {
    for (const kind of REGISTRY_KINDS) {
      const blob = buildRegistryXlsx(kind, exportData, '2026-06-20');
      const sheets = await readXlsxWorkbook(new Uint8Array(await blob.arrayBuffer()));
      const { result } = parseRegistryWorkbook(kind, sheets);
      expect(result.errors).toEqual([]);
      expect(result.rows).toHaveLength(1);
      const outcome = importRegistryRecords(kind, result.rows, {
        projectId: 'p1',
        projectName: 'ЖК Север',
        objectName: 'ЖК Север, корпус 1',
        participants,
        workItems: [workItem],
        now: ts,
      });
      expect(outcome.errors).toEqual([]);
      expect(outcome.records).toHaveLength(1);
    }
  });

  it('готовит КС-2, КС-3 и М-29 для 1С в xlsx и CSV с инструкцией', async () => {
    const combined = build1CExchangeXlsx(oneCArgs, '2026-06-20');
    const workbook = await zipWorkbookName(combined);
    expect(workbook).toContain('name="КС-2 для 1С"');
    expect(workbook).toContain('name="КС-3 для 1С"');
    expect(workbook).toContain('name="М-29 для 1С"');
    expect(workbook).toContain('name="Инструкция 1С"');

    const ks2Sheet = await zipText(combined, 'xl/worksheets/sheet1.xml');
    expect(ks2Sheet).toContain('НомерСтроки');
    expect(ks2Sheet).toContain('КодРаботы');
    expect(ks2Sheet).toContain('Наименование');
    expect(ks2Sheet).toContain('ЕдИзм');
    expect(ks2Sheet).toContain('Количество');
    expect(ks2Sheet).toContain('Цена');
    expect(ks2Sheet).toContain('Сумма');
    expect(ks2Sheet).toContain('Монтаж монолитного перекрытия Пм-1');
    expect(ks2Sheet).toContain('312500'); // 25 × 12500
    expect(ks2Sheet).toContain('Всего к оплате');

    const ks3Sheet = await zipText(combined, 'xl/worksheets/sheet2.xml');
    expect(ks3Sheet).toContain('СуммаСНачала');
    expect(ks3Sheet).toContain('СуммаЗаПериод');
    expect(ks3Sheet).toContain('НДСЗаПериод');
    expect(ks3Sheet).toContain('Всего с НДС');

    const m29Sheet = await zipText(combined, 'xl/worksheets/sheet3.xml');
    expect(m29Sheet).toContain('КодМатериала');
    expect(m29Sheet).toContain('НормаПлан');
    expect(m29Sheet).toContain('НормаПоКС6а');
    expect(m29Sheet).toContain('КДозаказу');
    expect(m29Sheet).toContain('Монтаж монолитного перекрытия Пм-1');

    const helpSheet = await zipText(combined, 'xl/worksheets/sheet4.xml');
    expect(helpSheet).toContain('Инструкция по обмену с 1С');
    expect(helpSheet).toContain('Выполнение работ');
    expect(helpSheet).toContain('Отчёт о расходе материалов');

    const ks2Xlsx = await zipWorkbookName(buildKs2For1CXlsx(oneCArgs));
    expect(ks2Xlsx).toContain('name="КС-2 для 1С"');
    expect(ks2Xlsx).toContain('name="Инструкция 1С"');
    const ks3Xlsx = await zipWorkbookName(buildKs3For1CXlsx(oneCArgs));
    expect(ks3Xlsx).toContain('name="КС-3 для 1С"');
    const m29Xlsx = await zipWorkbookName(buildM29For1CXlsx(oneCArgs, '2026-06-20'));
    expect(m29Xlsx).toContain('name="М-29 для 1С"');

    const ks2Csv = await csvText(buildKs2For1CCsv(oneCArgs));
    expect(ks2Csv).toContain('НомерСтроки;КодРаботы;Наименование;ЕдИзм;Количество;Цена;Сумма');
    expect(ks2Csv).toContain('1;01-01;Монтаж монолитного перекрытия Пм-1;м³;25;12500;312500');

    const ks3Csv = await csvText(buildKs3For1CCsv(oneCArgs));
    expect(ks3Csv).toContain('СуммаСНачала;СуммаЗаПериод;НДСЗаПериод;ВсегоЗаПериод');
    expect(ks3Csv).toContain('312500');
    expect(ks3Csv).toContain('375000'); // 312500 × 1.2

    const m29Csv = await csvText(buildM29For1CCsv(oneCArgs));
    expect(m29Csv).toContain('КодМатериала;Наименование;ЕдИзм');
    expect(m29Csv).toContain('КДозаказу');
    expect(m29Csv).toContain('Монтаж монолитного перекрытия Пм-1');
    expect(m29Csv.split('\r\n')).toHaveLength(2);
  });
});
