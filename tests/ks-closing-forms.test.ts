import { describe, expect, it } from 'vitest';
import { emptyParticipantsTemplate } from '../src/core/pto/acts';
import {
  buildKs11Docx,
  buildKs11Xlsx,
  buildKs14Docx,
  buildKs14Xlsx,
  buildKsClosingSummary,
} from '../src/core/pto/ksClosingForms';
import type { FieldInspectionRecord, WorkVolumeItem } from '../src/core/pto/model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../src/core/pto/workLogs';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-15T00:00:00.000Z';

const workPriced: WorkVolumeItem = {
  id: 'w1', projectId: 'p1', elementId: 'e1', code: 'ВОР-1',
  name: 'Бетонирование ростверка В25', unitLabel: 'м³', plannedQuantity: 100,
  completedQuantity: 60, normativeMaterialQty: 100, actualMaterialQty: 61, unitRateCost: 10000,
  sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
};

const workUnpriced: WorkVolumeItem = {
  ...workPriced, id: 'w2', code: 'ВОР-2', name: 'Гидроизоляция фундамента', unitLabel: 'м²',
  plannedQuantity: 10, completedQuantity: 5, normativeMaterialQty: 10, actualMaterialQty: 5, unitRateCost: null,
};

const acceptances: WorkAcceptanceEntry[] = [
  { id: 'a1', projectId: 'p1', workItemId: 'w1', acceptedDate: '2026-11-20', quantity: 25, actRef: 'КС-6а №1', performer: 'Иванов И.И.', note: '', createdAt: ts },
  { id: 'a2', projectId: 'p1', workItemId: 'w1', acceptedDate: '2026-12-10', quantity: 35, actRef: 'КС-6а №2', performer: 'Иванов И.И.', note: '', createdAt: ts },
];

const defectOpen: FieldInspectionRecord = {
  id: 'd1', projectId: 'p1', elementId: 'e1', kind: 'defect', title: 'Трещина', locationAxis: 'Оси А/1',
  description: '', normativeRef: 'СП 63', responsible: 'Прораб', dueDate: '2026-12-15', status: 'open',
  attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
};

const rejectedBatch: MaterialBatchRecord = {
  id: 'b1', projectId: 'p1', elementId: 'e1', materialName: 'Бетон В25', supplier: 'РБУ',
  batchNumber: 'П-1', invoiceRef: 'ТТН-1', deliveryDate: '2026-12-01', quantity: 20, unitLabel: 'м³',
  strength7dMPa: null, strength28dMPa: null, targetClass: 'B25', status: 'rejected', note: '',
  createdAt: ts, updatedAt: ts, revision: 1,
};

const participants = {
  ...emptyParticipantsTemplate('p1', 'ЖК Север'),
  developerOrg: 'ООО «Заказчик»',
  contractorOrg: 'АО «Генподрядчик»',
  designerOrg: 'ООО «Проект»',
  repDeveloper: 'Иванов И.И.',
  repContractor: 'Петров П.П.',
  repDesigner: 'Сидоров С.С.',
};

describe('завершающие формы КС-11 и КС-14', () => {
  it('собирает сводку по объекту к сдаче и выявляет препятствия к закрытию', () => {
    const summary = buildKsClosingSummary({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      objectAddress: 'г. Москва, ул. Южная, 1',
      workItems: [workPriced, workUnpriced],
      acceptances,
      batches: [rejectedBatch],
      inspections: [defectOpen],
      generatedAt: ts,
    });

    expect(summary.objectName).toBe('Корпус 1');
    expect(summary.works).toHaveLength(2);
    expect(summary.works[0]).toMatchObject({
      code: 'ВОР-1', plannedQty: 100, completedQty: 60, unitPrice: 10000,
      plannedAmount: 1000000, completedAmount: 600000, priced: true,
    });
    expect(summary.works[1]).toMatchObject({ code: 'ВОР-2', priced: false, completedAmount: 0 });

    expect(summary.acceptances).toHaveLength(2);
    expect(summary.acceptances[0].actRef).toBe('КС-6а №1');
    expect(summary.acceptances[1].amount).toBe(350000);

    expect(summary.totals.workItemsCount).toBe(2);
    expect(summary.totals.completedWorksCount).toBe(2);
    expect(summary.totals.acceptancesCount).toBe(2);
    expect(summary.totals.plannedCost).toBe(1000000);
    expect(summary.totals.completedCost).toBe(600000);
    expect(summary.totals.completionByCostPercent).toBe(60);

    expect(summary.readiness.unpricedCount).toBe(1);
    expect(summary.readiness.unacceptedCompletedCount).toBe(1);
    expect(summary.readiness.openDefects).toBe(1);
    expect(summary.readiness.rejectedBatches).toBe(1);
    expect(summary.readiness.readyToClose).toBe(false);
    const issues = summary.readiness.issues.join('\n');
    expect(issues).toContain('Не заполнена расценка у позиций ВОР: 1');
    expect(issues).toContain('По выполненным позициям ВОР нет приёмок КС-6а: 1');
    expect(issues).toContain('Открытые замечания стройконтроля: 1');
    expect(issues).toContain('Забракованные партии материалов: 1');
  });

  it('подтверждает готовность объекта к сдаче и пустую сводку', () => {
    const clean = buildKsClosingSummary({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      objectAddress: 'г. Москва, ул. Южная, 1',
      workItems: [{ ...workPriced, plannedQuantity: 10, completedQuantity: 10, unitRateCost: 1000 }],
      acceptances: [{ id: 'a9', projectId: 'p1', workItemId: 'w1', acceptedDate: '2026-12-18', quantity: 10, actRef: 'КС-6а №9', performer: 'Петров', note: '', createdAt: ts }],
      batches: [],
      inspections: [],
    });
    expect(clean.totals.plannedCost).toBe(10000);
    expect(clean.totals.completedCost).toBe(10000);
    expect(clean.totals.completionByCostPercent).toBe(100);
    expect(clean.readiness.readyToClose).toBe(true);
    expect(clean.readiness.issues).toEqual([]);

    const empty = buildKsClosingSummary({
      projectName: 'ЖК Север', workItems: [], acceptances: [], batches: [], inspections: [],
    });
    expect(empty.totals.workItemsCount).toBe(0);
    expect(empty.totals.completedCost).toBe(0);
    expect(empty.readiness.readyToClose).toBe(false);
    expect(empty.readiness.issues.join(' ')).toContain('В ВОР нет позиций');
  });

  it('формирует КС-11 с перечнем КС-2/КС-3 и итоговой стоимостью в Word и Excel', async () => {
    const summary = buildKsClosingSummary({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      objectAddress: 'г. Москва, ул. Южная, 1',
      workItems: [workPriced],
      acceptances,
      batches: [],
      inspections: [],
    });
    const args = {
      summary,
      actNumber: '5',
      actDate: '2026-12-20',
      objectName: 'Корпус 1',
      objectAddress: 'г. Москва, ул. Южная, 1',
      basis: 'Договор подряда № 7 от 01.02.2026',
      projectDocs: 'Рабочая документация 124-КЖ',
      startDate: '2026-02-01',
      endDate: '2026-12-19',
      estimatedCost: summary.totals.plannedCost,
      actualCost: summary.totals.completedCost,
      vatPct: 20,
      conclusion: 'Объект выполнен в соответствии с проектной документацией и СП; готов к вводу в эксплуатацию.',
      participants,
    };

    const docx = readZip(new Uint8Array(await buildKs11Docx(args).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('АКТ ПРИЁМКИ ЗАКОНЧЕННОГО СТРОИТЕЛЬСТВОМ ОБЪЕКТА');
    expect(docXml).toContain('Унифицированная форма № КС-11');
    expect(docXml).toContain('№ 5 от 2026-12-20');
    expect(docXml).toContain('Корпус 1');
    expect(docXml).toContain('Бетонирование ростверка В25');
    expect(docXml).toContain('600');
    expect(docXml).toContain('КС-6а №2');
    expect(docXml).toContain('Петров П.П.');
    expect(docXml).toContain('Иванов И.И.');
    expect(docXml).toContain('Заключение приёмочной комиссии');

    const xlsx = readZip(new Uint8Array(await buildKs11Xlsx(args).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(xlsx.has('xl/worksheets/sheet2.xml')).toBe(true);
    const sheet1 = utf8.decode(xlsx.get('xl/worksheets/sheet1.xml')!);
    expect(sheet1).toContain('Унифицированная форма № КС-11');
    expect(sheet1).toContain('Бетонирование ростверка В25');
    expect(sheet1).toContain('600000');
    const sheet2 = utf8.decode(xlsx.get('xl/worksheets/sheet2.xml')!);
    expect(sheet2).toContain('КС-6а №2');
  });

  it('формирует КС-14 (акт приёмки объекта в эксплуатацию) в Word и Excel', async () => {
    const summary = buildKsClosingSummary({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      objectAddress: 'г. Москва, ул. Южная, 1',
      workItems: [workPriced, workUnpriced],
      acceptances,
      batches: [rejectedBatch],
      inspections: [defectOpen],
    });
    const args = {
      summary,
      actNumber: '3',
      actDate: '2026-12-25',
      objectName: 'Корпус 1',
      objectAddress: 'г. Москва, ул. Южная, 1',
      basis: 'Разрешение на строительство № RU-77-001',
      projectDocs: 'Рабочая документация 124-КЖ',
      startDate: '2026-02-01',
      endDate: '2026-12-19',
      estimatedCost: summary.totals.plannedCost,
      actualCost: summary.totals.completedCost,
      vatPct: 0,
      conclusion: 'Объект принят в эксплуатацию.',
      participants,
    };

    const docx = readZip(new Uint8Array(await buildKs14Docx(args).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('АКТ ПРИЁМКИ ОБЪЕКТА В ЭКСПЛУАТАЦИЮ');
    expect(docXml).toContain('Унифицированная форма № КС-14');
    expect(docXml).toContain('№ 3 от 2026-12-25');
    expect(docXml).toContain('Приложения к акту');
    expect(docXml).toContain('Объект принят в эксплуатацию.');
    expect(docXml).toContain('Замечания к сдаче объекта');
    expect(docXml).toContain('Сидоров С.С.');

    const xlsx = readZip(new Uint8Array(await buildKs14Xlsx(args).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(xlsx.has('xl/worksheets/sheet2.xml')).toBe(true);
    const sheet1 = utf8.decode(xlsx.get('xl/worksheets/sheet1.xml')!);
    expect(sheet1).toContain('Унифицированная форма № КС-14');
    expect(sheet1).toContain('Бетонирование ростверка В25');
    expect(sheet1).toContain('Открытые замечания стройконтроля: 1');
  });
});
