import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { database } from '../src/infrastructure/database/database';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { buildDocx, buildXlsx } from '../src/infrastructure/export/ooxml';
import { ACT_TEMPLATE_CATALOG, validateExecutiveAct, type ExecutiveActRecord } from '../src/core/pto/acts';
import { buildActDocx, buildActXlsx } from '../src/core/pto/actExport';
import { buildCalculationDocx, buildCalculationXlsx, buildProjectCalculationsXlsx } from '../src/core/calculations/calculationExport';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import type { ProjectRegistry } from '../src/core/projects/model';

const ts = '2026-12-15T00:00:00.000Z';
const registry: ProjectRegistry = {
  projects: [{ id: 'p-1', code: 'S-01', name: 'Жилой дом № 1', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: ts, updatedAt: ts }],
  objects: [], buildings: [], levels: [], elements: [],
};

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('OOXML Word/Excel export, SP/RD executive acts, and DB v16', () => {
  it('generates valid .docx and .xlsx ZIP containers with Cyrillic, numbers, and embedded images', async () => {
    const fakeJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0xd9]);
    const docxBlob = buildDocx({
      blocks: [
        { kind: 'title', text: 'АКТ № 12 & Проба', subtitle: 'СП 63.13330' },
        { kind: 'field', label: 'Объект', value: 'Корпус <А>' },
        { kind: 'table', headers: ['Параметр', 'Значение'], rows: [['Момент M', 142.5]] },
        { kind: 'image', bytes: fakeJpg, mimeType: 'image/jpeg', caption: 'Фото армирования' },
      ],
    });
    const docxMap = readZip(new Uint8Array(await docxBlob.arrayBuffer()));
    expect(docxMap.has('[Content_Types].xml')).toBe(true);
    expect(docxMap.has('word/document.xml')).toBe(true);
    expect(docxMap.has('word/styles.xml')).toBe(true);
    expect(docxMap.has('word/media/image1.jpg')).toBe(true);
    const docXml = utf8.decode(docxMap.get('word/document.xml')!);
    expect(docXml).toContain('АКТ № 12 &amp; Проба');
    expect(docXml).toContain('Корпус &lt;А&gt;');

    const xlsxBlob = buildXlsx([
      {
        name: 'Балка: M/Q/w?', // invalid Excel chars must be sanitized
        rows: [
          [{ value: 'Сводка', style: 'banner' }, ''],
          ['Нагрузка q, кН/м', 24.5],
          ['Проходит', true],
        ],
        merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 1 }],
      },
    ]);
    const xlsxMap = readZip(new Uint8Array(await xlsxBlob.arrayBuffer()));
    expect(xlsxMap.has('xl/workbook.xml')).toBe(true);
    expect(xlsxMap.has('xl/styles.xml')).toBe(true);
    expect(xlsxMap.has('xl/worksheets/sheet1.xml')).toBe(true);
    const sheetXml = utf8.decode(xlsxMap.get('xl/worksheets/sheet1.xml')!);
    expect(sheetXml).toContain('t="n"><v>24.5</v>');
    expect(sheetXml).toContain('<mergeCell ref="A1:B1"/>');
  });

  it('validates all SP/RD act forms, exports them to .docx/.xlsx, and backs up DB v16', async () => {
    expect(ACT_TEMPLATE_CATALOG).toHaveLength(6);
    const act: ExecutiveActRecord = {
      id: 'act-1',
      projectId: 'p-1',
      elementId: null,
      templateId: 'aosr-344',
      actNumber: '14/КЖ',
      actDate: '2026-12-15',
      objectName: 'Жилой дом № 1, секция Б',
      locationAxis: 'Оси 1–4 / А–В, отм. +3.300',
      workDescription: 'Армирование монолитной плиты перекрытия',
      projectDocsRef: '102-КЖ, листы 4–7',
      materialsAndCerts: 'Арматура А500С Ø12 (сертификат № 88)',
      testingAndSurveys: 'Исполнительная схема № 14',
      startDate: '2026-12-10',
      endDate: '2026-12-14',
      normComplianceRef: 'СП 63.13330.2018, СП 70.13330.2012',
      nextWorkAllowed: 'Разрешается бетонирование плиты',
      attachmentsNote: 'Схема, сертификат',
      copiesCount: 3,
      developerOrg: 'ООО «Заказчик»',
      contractorOrg: 'ООО «Генподряд»',
      subcontractorOrg: '',
      designerOrg: 'ООО «Проект»',
      repDeveloper: 'Иванов И.И.',
      repDeveloperBasis: 'Приказ № 11',
      repContractor: 'Петров П.П.',
      repContractorBasis: 'Приказ № 22',
      repContractorQuality: 'Сидоров С.С.',
      repContractorQualityBasis: 'НРС С-77-123456',
      repDesigner: 'Смирнов А.А.',
      repDesignerBasis: 'Приказ № 5',
      repSubcontractor: '',
      repSubcontractorBasis: '',
      attachmentIds: [],
      status: 'signed',
      createdAt: ts,
      updatedAt: ts,
      revision: 1,
    };
    expect(validateExecutiveAct(act).valid).toBe(true);

    const actDocx = readZip(new Uint8Array(await buildActDocx(act).arrayBuffer()));
    expect(utf8.decode(actDocx.get('word/document.xml')!)).toContain('Приказ Минстроя России');
    expect(utf8.decode(actDocx.get('word/document.xml')!)).toContain('НРС С-77-123456');

    const actXlsx = readZip(new Uint8Array(await buildActXlsx(act).arrayBuffer()));
    expect(utf8.decode(actXlsx.get('xl/worksheets/sheet1.xml')!)).toContain('Армирование монолитной плиты');

    await ptoRepository.saveAct(act);
    await ptoRepository.saveParticipantsTemplate({
      projectId: 'p-1', objectFullName: act.objectName, developerOrg: act.developerOrg,
      contractorOrg: act.contractorOrg, subcontractorOrg: '', designerOrg: act.designerOrg,
      repDeveloper: act.repDeveloper, repDeveloperBasis: act.repDeveloperBasis,
      repContractor: act.repContractor, repContractorBasis: act.repContractorBasis,
      repContractorQuality: act.repContractorQuality, repContractorQualityBasis: act.repContractorQualityBasis,
      repDesigner: act.repDesigner, repDesignerBasis: act.repDesignerBasis,
      repSubcontractor: '', repSubcontractorBasis: '', updatedAt: ts, revision: 1,
    });

    const blob = await createBackup(registry);
    const restored = await readBackup(blob);
    expect(restored.executiveActs).toHaveLength(1);
    expect(restored.projectParticipants).toHaveLength(1);
  });

  it('exports single calculation and project calculations registry to Word (.docx) and Excel (.xlsx)', async () => {
    const rec = await createFieldCalculationRecord({
      projectId: 'p-1',
      moduleId: 'field-concrete',
      title: 'Бетон на плиту Пм-1',
      inputs: [{ key: 'vol', label: 'Объём', value: 42.5, unitId: 'm3' }],
      results: [{ key: 'trips', label: 'Миксеров', value: 6 }],
      warnings: ['Учитывать потери 3%.'],
    });
    const docx = readZip(new Uint8Array(await buildCalculationDocx(rec.task, 'Жилой дом № 1', [rec.revision]).arrayBuffer()));
    expect(utf8.decode(docx.get('word/document.xml')!)).toContain('Бетон на плиту Пм-1');

    const xlsx = readZip(new Uint8Array(await buildCalculationXlsx(rec.task, 'Жилой дом № 1', [rec.revision]).arrayBuffer()));
    const s1 = utf8.decode(xlsx.get('xl/worksheets/sheet1.xml')!);
    expect(s1).toContain('t="n"><v>42.5</v>');
    expect(s1).toContain('t="n"><v>6</v>');

    const regXlsx = readZip(new Uint8Array(await buildProjectCalculationsXlsx([rec.task], new Map([['p-1', 'Жилой дом № 1']])).arrayBuffer()));
    expect(regXlsx.has('xl/worksheets/sheet2.xml')).toBe(true);
  });
});
