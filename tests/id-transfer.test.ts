import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyParticipantsTemplate, type ExecutiveActRecord, type ProjectParticipantsTemplate } from '../src/core/pto/acts';
import type { ConcretePourLog } from '../src/core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
import {
  buildIdCompletenessReport,
  type IdCompletenessReport,
} from '../src/core/pto/idPackage';
import {
  ID_TRANSFER_STATUS_LABELS,
  applyParticipantsToIdTransfer,
  buildIdTransferDocx,
  buildIdTransferPrintHtml,
  buildIdTransferView,
  buildIdTransferXlsx,
  createIdTransferRecord,
  setAllDocumentsStatus,
  setDocumentField,
  setDocumentTransferStatus,
  validateIdTransferRecord,
} from '../src/core/pto/idTransfer';
import { buildSiteAlerts } from '../src/core/pto/alerts';
import type { MaterialBatchRecord } from '../src/core/pto/workLogs';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const ts = '2026-12-10T00:00:00.000Z';
const today = '2026-12-20';

const act: ExecutiveActRecord = {
  id: 'act1', projectId: 'pr1', elementId: 'el1', templateId: 'aosr-344', actNumber: '1', actDate: '2026-12-10',
  objectName: 'ЖК Север', locationAxis: 'А-Б/1-2', workDescription: 'Армирование ростверка',
  projectDocsRef: 'КЖ-1', materialsAndCerts: 'А500С', testingAndSurveys: 'Схема №1',
  startDate: '2026-12-08', endDate: '2026-12-10', normComplianceRef: 'СП 63',
  nextWorkAllowed: 'Бетонирование', attachmentsNote: 'Фото', copiesCount: 3,
  developerOrg: '', contractorOrg: '', subcontractorOrg: '', designerOrg: '',
  repDeveloper: '', repDeveloperBasis: '', repContractor: '', repContractorBasis: '',
  repContractorQuality: '', repContractorQualityBasis: '', repDesigner: '', repDesignerBasis: '',
  repSubcontractor: '', repSubcontractorBasis: '',
  attachmentIds: [], status: 'signed', createdAt: ts, updatedAt: ts, revision: 1,
};

const batch: MaterialBatchRecord = {
  id: 'b1', projectId: 'pr1', elementId: 'el1', materialName: 'Арматура Ø12 А500С',
  supplier: 'МеталлТорг', batchNumber: 'П-1', invoiceRef: 'Серт-10', deliveryDate: '2026-12-07',
  quantity: 5, unitLabel: 'т', strength7dMPa: null, strength28dMPa: null, targetClass: 'А500С',
  status: 'accepted', note: '', createdAt: ts, updatedAt: ts, revision: 1,
};

const geo: GeodeticMeasurement = {
  id: 'g1', projectId: 'pr1', elementId: 'el1', axisLabel: 'А/1', designXM: 0, designYM: 0,
  dxMm: 2, dyMm: 3, dhMm: 1, allowedPlanMm: 15, allowedElevMm: 15,
  measuredDate: '2026-12-09', note: '', createdAt: ts, updatedAt: ts, revision: 1,
};

const pour: ConcretePourLog = {
  id: 'p1', projectId: 'pr1', elementId: 'el1', structureName: 'Плита Пм-1',
  pourDate: '2026-12-01', concreteClass: 'B25', volumeM3: 24, targetStrengthPercent: 70, datumTempC: -10,
  readings: [{ id: 'r1', hoursFromPour: 168, tempC: 20, note: '' }],
  note: '', createdAt: ts, updatedAt: ts, revision: 1,
};

function buildReport(): IdCompletenessReport {
  return buildIdCompletenessReport({
    acts: [act],
    workItems: [],
    batches: [batch],
    attachments: [],
    inspections: [],
    geodeticPoints: [geo],
    pourLogs: [pour],
    weldingLogs: [{
      id: 'w1', projectId: 'pr1', elementId: 'el1', weldDate: '2026-12-09', jointLocation: 'Стык У-1',
      steelGrade: 'С245', electrodeOrWire: 'УОНИ', welderStamp: 'К1', inspectionMethod: 'ВИК',
      result: 'accepted', note: '', createdAt: ts, updatedAt: ts, revision: 1,
    }],
  });
}

const participants: ProjectParticipantsTemplate = {
  ...emptyParticipantsTemplate('pr1', 'ЖК Север'),
  repDeveloper: 'Иванов И.И.',
  repDeveloperBasis: 'приказ № 1',
  repContractor: 'Петров П.П.',
  repContractorBasis: 'приказ № 2',
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('акт приёма-передачи исполнительной документации заказчику', () => {
  it('создаёт черновик акта с реквизитами сторон и проверяет запись', () => {
    const rec = createIdTransferRecord({ projectId: 'pr1', projectName: 'ЖК Север', participants, today });
    expect(rec.actNumber).toBe('1');
    expect(rec.actDate).toBe(today);
    expect(rec.objectName).toBe('ЖК Север');
    expect(rec.handedByName).toBe('Петров П.П.');
    expect(rec.handedByBasis).toBe('приказ № 2');
    expect(rec.acceptedByName).toBe('Иванов И.И.');
    expect(rec.acceptedByBasis).toBe('приказ № 1');
    expect(rec.handedByRole).toContain('Генподрядчик');
    expect(rec.acceptedByRole).toContain('Заказчик');
    expect(validateIdTransferRecord(rec)).toEqual({ valid: true, errors: [] });

    const updated = applyParticipantsToIdTransfer(rec, { ...participants, repDeveloper: 'Сидоров С.С.' });
    expect(updated.acceptedByName).toBe('Сидоров С.С.');
    expect(updated.handedByName).toBe('Петров П.П.');

    const invalid = validateIdTransferRecord({ ...rec, actNumber: '  ', objectName: '' });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.join(' ')).toContain('номер акта');
    expect(invalid.errors.join(' ')).toContain('объект');
  });

  it('ведёт статусы по каждому документу и считает сводку «что не передано»', () => {
    const report = buildReport();
    expect(report.entries.map(e => e.key)).toEqual(['act:act1', 'batch:b1', 'geo:summary', 'pour:p1', 'weld:summary']);

    const draft = createIdTransferRecord({ projectId: 'pr1', projectName: 'ЖК Север', participants, today });
    const emptyView = buildIdTransferView({ report, record: draft });
    expect(emptyView.summary.total).toBe(5);
    expect(emptyView.summary.readyCount).toBe(5);
    expect(emptyView.summary.acceptedCount).toBe(0);
    expect(emptyView.summary.transferredCount).toBe(0);
    expect(emptyView.summary.completedPercent).toBe(0);
    expect(emptyView.summary.notTransferred).toHaveLength(5);
    expect(emptyView.summary.notAccepted).toHaveLength(5);
    expect(emptyView.summary.alerts.join(' ')).toContain('Не передано заказчику документов: 5');

    let rec = setDocumentTransferStatus({ ...draft, handedDate: '2026-12-15' }, 'act:act1', 'accepted', '2026-12-16');
    expect(rec.documents['act:act1'].status).toBe('accepted');
    expect(rec.documents['act:act1'].transferredDate).toBe('2026-12-15');
    expect(rec.documents['act:act1'].acceptedDate).toBe('2026-12-16');
    rec = setDocumentField(rec, 'act:act1', 'note', 'передан оригинал');
    rec = setDocumentTransferStatus(rec, 'batch:b1', 'transferred', today);
    rec = setAllDocumentsStatus(rec, ['geo:summary', 'pour:p1'], 'transferred', today);

    const view = buildIdTransferView({ report, record: rec });
    expect(view.rows.find(r => r.key === 'act:act1')?.statusLabel).toBe(ID_TRANSFER_STATUS_LABELS.accepted);
    expect(view.rows.find(r => r.key === 'act:act1')?.note).toBe('передан оригинал');
    expect(view.rows.find(r => r.key === 'batch:b1')?.transferredDate).toBe('2026-12-15');
    expect(view.summary.acceptedCount).toBe(1);
    expect(view.summary.transferredCount).toBe(3);
    expect(view.summary.readyCount).toBe(1);
    expect(view.summary.completedPercent).toBe(20);
    expect(view.summary.notTransferred.map(r => r.key)).toEqual(['weld:summary']);
    expect(view.summary.notAccepted.some(r => r.key === 'act:act1')).toBe(false);
    expect(view.summary.alerts.join(' ')).toContain('Не передано заказчику документов: 1');
    expect(view.summary.alerts.join(' ')).toContain('Передано, но не принято заказчиком: 3');
    expect(view.summary.missingChecklist.some(m => m.includes('Нет скан-копий'))).toBe(true);
  });

  it('выгружает Word, Excel и печатную форму PDF A4', async () => {
    const report = buildReport();
    const record = {
      ...createIdTransferRecord({ projectId: 'pr1', projectName: 'ЖК Север', participants, today }),
      actNumber: '7',
      handedDate: '2026-12-16',
      acceptedDate: '2026-12-17',
    };
    const recAccepted = setAllDocumentsStatus(record, ['act:act1'], 'accepted', '2026-12-17');
    const view = buildIdTransferView({ report, record: recAccepted });

    const docx = readZip(new Uint8Array(await buildIdTransferDocx({ projectName: 'ЖК Север', record: recAccepted, view }).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('АКТ ПРИЁМА-ПЕРЕДАЧИ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ');
    expect(docXml).toContain('№ 7 от 2026-12-20');
    expect(docXml).toContain('Петров П.П.');
    expect(docXml).toContain('Иванов И.И.');
    expect(docXml).toContain('Армирование ростверка');
    expect(docXml).toContain('Что не передано');
    expect(docXml).toContain('Принят заказчиком');

    const xlsx = readZip(new Uint8Array(await buildIdTransferXlsx({ projectName: 'ЖК Север', record: recAccepted, view }).arrayBuffer()));
    expect(xlsx.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(xlsx.has('xl/worksheets/sheet2.xml')).toBe(true);

    const html = buildIdTransferPrintHtml({ projectName: 'ЖК Север', record: recAccepted, view, dateLabel: '20.12.2026' });
    expect(html).toContain('АКТ ПРИЁМА-ПЕРЕДАЧИ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ');
    expect(html).toContain('ЖК Север · № 7 от 2026-12-20');
    expect(html).toContain('Петров П.П.');
    expect(html).toContain('Иванов И.И.');
    expect(html).toContain('Что не передано (4)');
    expect(html).toContain('Армирование ростверка');
    expect(html).toContain('Принят заказчиком');
    expect(html).toContain('Замечания по комплектности описи');
  });

  it('попадает в оперативные сигналы как непереданные документы', () => {
    const report = buildReport();
    const record = createIdTransferRecord({ projectId: 'pr1', projectName: 'ЖК Север', participants, today });
    const pending = buildSiteAlerts({
      projectId: 'pr1', inspections: [], pourLogs: [], workItems: [], geodeticPoints: [], batches: [],
      idTransfer: { record, report },
    });
    expect(pending.some(a => a.id === 'id-transfer-pending' && a.title === 'Не передано документов ИД: 5')).toBe(true);

    const allAccepted = setAllDocumentsStatus(record, report.entries.map(e => e.key), 'accepted', today);
    const done = buildSiteAlerts({
      projectId: 'pr1', inspections: [], pourLogs: [], workItems: [], geodeticPoints: [], batches: [],
      idTransfer: { record: allAccepted, report },
    });
    expect(done.some(a => a.id.startsWith('id-transfer'))).toBe(false);

    const transferred = setAllDocumentsStatus(record, report.entries.map(e => e.key), 'transferred', today);
    const waiting = buildSiteAlerts({
      projectId: 'pr1', inspections: [], pourLogs: [], workItems: [], geodeticPoints: [], batches: [],
      idTransfer: { record: transferred, report },
    });
    expect(waiting.some(a => a.id === 'id-transfer-not-accepted')).toBe(true);
  });

  it('сохраняет акт в IndexedDB и включает его в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const rec = { ...createIdTransferRecord({ projectId: 'pr1', projectName: 'ЖК Север', today }), actNumber: '3' };
    await ptoRepository.saveIdTransfer(rec);
    expect((await ptoRepository.getIdTransfer('pr1'))?.actNumber).toBe('3');
    expect(await ptoRepository.listIdTransfers()).toHaveLength(1);

    const restored = await readBackup(await createBackup(registry));
    expect(restored.idTransferActs).toHaveLength(1);
    expect(restored.idTransferActs[0].projectId).toBe('pr1');
    expect(restored.idTransferActs[0].actNumber).toBe('3');
  });
});
