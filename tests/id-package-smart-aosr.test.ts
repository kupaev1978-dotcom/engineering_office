import { describe, expect, it } from 'vitest';
import {
  buildDraftActFromInspection,
  buildDraftActFromPourLog,
  buildDraftActFromWorkItem,
  buildExecutiveActsBatchZip,
  buildFullIdPackageZip,
  buildIdCompletenessReport,
  exportIdRegistryDocx,
  exportIdRegistryXlsx,
} from '../src/core/pto/idPackage';
import { emptyParticipantsTemplate, type ExecutiveActRecord } from '../src/core/pto/acts';
import type { ConcretePourLog } from '../src/core/pto/concreteMaturity';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../src/core/pto/model';
import type { MaterialBatchRecord } from '../src/core/pto/workLogs';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-15T00:00:00.000Z';

describe('ID registry completeness, smart AOSR drafts, passport scans, and batch/full ZIP', () => {
  it('prefills smart AOSR drafts from concrete curing, VOR items, and resolved defects', () => {
    const pour: ConcretePourLog = {
      id: 'p1', projectId: 'pr1', elementId: 'el1', structureName: 'Плита Пм-1 (оси А-Б/1-4)',
      pourDate: '2026-12-01', concreteClass: 'B25', volumeM3: 24, targetStrengthPercent: 70, datumTempC: -10,
      readings: [{ id: 'r1', hoursFromPour: 168, tempC: 20, note: '' }],
      note: '', createdAt: ts, updatedAt: ts, revision: 1,
    };
    const batches: MaterialBatchRecord[] = [{
      id: 'b1', projectId: 'pr1', elementId: 'el1', materialName: 'Бетон БСГ В25 П4',
      supplier: 'РБУ-1', batchNumber: 'П-77', invoiceRef: 'ТТН-45', deliveryDate: '2026-12-01',
      quantity: 24, unitLabel: 'м³', strength7dMPa: 24, strength28dMPa: null, targetClass: 'B25',
      status: 'accepted', note: '', createdAt: ts, updatedAt: ts, revision: 1,
    }];
    const fromPour = buildDraftActFromPourLog({ pour, batches, geodeticPoints: [] });
    expect(fromPour.workDescription).toContain('B25');
    expect(fromPour.workDescription).toContain('24 м³');
    expect(fromPour.materialsAndCerts).toContain('П-77');
    expect(fromPour.testingAndSurveys).toContain('76% R28');

    const workItem: WorkVolumeItem = {
      id: 'w1', projectId: 'pr1', elementId: 'el1', code: 'ВОР-1', name: 'Кладка стен', unitLabel: 'м³',
      plannedQuantity: 10, completedQuantity: 10, normativeMaterialQty: 10, actualMaterialQty: 10,
      unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
    };
    expect(buildDraftActFromWorkItem({ item: workItem, batches }).workDescription).toContain('ВОР-1');

    const insp: FieldInspectionRecord = {
      id: 'i1', projectId: 'pr1', elementId: 'el1', kind: 'defect', title: 'Защитный слой бетона',
      locationAxis: 'Ось 2/А', description: 'Установлены фиксаторы', normativeRef: 'СП 63',
      responsible: 'Петров', dueDate: null, status: 'resolved', attachmentIds: ['att-photo-1'],
      createdAt: ts, updatedAt: ts, revision: 1,
    };
    const fromDefect = buildDraftActFromInspection({ inspection: insp });
    expect(fromDefect.carriedAttachmentIds).toEqual(['att-photo-1']);
    expect(fromDefect.locationAxis).toBe('Ось 2/А');
  });

  it('audits missing stage documents, exports ID registry Word/Excel, and assembles batch & full ZIP with subfolders', async () => {
    const tpl = emptyParticipantsTemplate('pr1', 'ЖК Север');
    const act1: ExecutiveActRecord = {
      id: 'act1', projectId: 'pr1', elementId: 'el1', templateId: 'aosr-344', actNumber: '1', actDate: '2026-12-10',
      objectName: 'ЖК Север', locationAxis: 'А-Б/1-2', workDescription: 'Армирование ростверка',
      projectDocsRef: 'КЖ-1', materialsAndCerts: 'А500С', testingAndSurveys: 'Схема №1',
      startDate: '2026-12-08', endDate: '2026-12-10', normComplianceRef: 'СП 63',
      nextWorkAllowed: 'Бетонирование', attachmentsNote: 'Фото', copiesCount: 3,
      developerOrg: tpl.developerOrg, contractorOrg: tpl.contractorOrg, subcontractorOrg: '', designerOrg: '',
      repDeveloper: '', repDeveloperBasis: '', repContractor: '', repContractorBasis: '',
      repContractorQuality: '', repContractorQualityBasis: '', repDesigner: '', repDesignerBasis: '',
      repSubcontractor: '', repSubcontractorBasis: '',
      attachmentIds: ['att-photo'], status: 'signed', createdAt: ts, updatedAt: ts, revision: 1,
    };
    const batchWithScan: MaterialBatchRecord = {
      id: 'b1', projectId: 'pr1', elementId: 'el1', materialName: 'Арматура Ø12 А500С',
      supplier: 'МеталлТорг', batchNumber: 'П-1', invoiceRef: 'Серт-10', deliveryDate: '2026-12-07',
      quantity: 5, unitLabel: 'т', strength7dMPa: null, strength28dMPa: null, targetClass: 'А500С',
      status: 'accepted', note: '', createdAt: ts, updatedAt: ts, revision: 1,
    };
    const batchMissingScan: MaterialBatchRecord = { ...batchWithScan, id: 'b2', materialName: 'Бетон В25' };
    const attachments: FieldAttachment[] = [
      { id: 'att-cert', projectId: 'pr1', ownerKind: 'batch', ownerId: 'b1', fileName: 'passport-a500c.pdf', mimeType: 'application/pdf', sizeBytes: 4, sha256: '00', dataBase64: 'JVBERg==', createdAt: ts },
      { id: 'att-photo', projectId: 'pr1', ownerKind: 'inspection', ownerId: 'act1', fileName: 'rebar.jpg', mimeType: 'image/jpeg', sizeBytes: 4, sha256: '11', dataBase64: '/9j/4AAQ', createdAt: ts },
    ];
    const weldingLogs: WeldingLogEntry[] = [
      { id: 'wld1', projectId: 'pr1', elementId: 'el1', weldDate: '2026-12-09', jointLocation: 'Стык У-1', steelGrade: 'С245', electrodeOrWire: 'УОНИ', welderStamp: 'К1', inspectionMethod: 'ВИК', result: 'accepted', note: '', createdAt: ts, updatedAt: ts, revision: 1 },
    ];

    const report = buildIdCompletenessReport({
      acts: [act1], workItems: [], batches: [batchWithScan, batchMissingScan],
      attachments, inspections: [], geodeticPoints: [], pourLogs: [], weldingLogs,
    });
    expect(report.signedActsCount).toBe(1);
    expect(report.batchCertsCount).toBe(1);
    expect(report.missingChecklist.some(m => m.includes('Бетон В25'))).toBe(true);

    const regDocx = readZip(new Uint8Array(await exportIdRegistryDocx('ЖК Север', report, tpl).arrayBuffer()));
    expect(utf8.decode(regDocx.get('word/document.xml')!)).toContain('Реестр исполнительной документации');
    const regXlsx = readZip(new Uint8Array(await exportIdRegistryXlsx('ЖК Север', report).arrayBuffer()));
    expect(regXlsx.has('xl/worksheets/sheet2.xml')).toBe(true);

    const batchBlob = await buildExecutiveActsBatchZip({
      projectName: 'ЖК Север', acts: [act1], attachments, batches: [batchWithScan], geodeticPoints: [],
    });
    const batchZip = readZip(new Uint8Array(await batchBlob.arrayBuffer()));
    expect(batchZip.has('Word/aosr-344-1.docx')).toBe(true);
    expect(batchZip.has('Excel/aosr-344-1.xlsx')).toBe(true);

    const fullBlob = await buildFullIdPackageZip({
      projectName: 'ЖК Север', participants: tpl, acts: [act1], workItems: [],
      batches: [batchWithScan], attachments, inspections: [], geodeticPoints: [], pourLogs: [], weldingLogs,
    });
    const fullZip = readZip(new Uint8Array(await fullBlob.arrayBuffer()));
    const paths = [...fullZip.keys()];
    expect(paths.some(p => p.startsWith('01_Опись_ИД/'))).toBe(true);
    expect(paths.some(p => p.startsWith('02_Акты_освидетельствования/'))).toBe(true);
    expect(paths.some(p => p.startsWith('03_Сертификаты_и_паспорта/'))).toBe(true);
    expect(paths.some(p => p.startsWith('04_Фотофиксация/'))).toBe(true);
  });
});
