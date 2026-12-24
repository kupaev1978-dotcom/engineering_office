import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Project } from '../src/core/projects/model';
import {
  emptyParticipantsTemplate,
  ensureActSignatures,
  validateExecutiveAct,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../src/core/pto/acts';
import { signActParty } from '../src/core/pto/signing';
import {
  analyzeSchemeFile,
  buildActExchangeXml,
  buildIdExchangeApiDescription,
  buildIdExchangeJson,
  buildIdExchangePackage,
  buildIdExchangePdfA,
  buildIdExchangeXml,
  buildIdRegistryXml,
  buildSignatureRegistryXml,
  inspectIdExchangePackage,
  parseActExchangeXml,
  planExchangeActImport,
  type IdExchangeInput,
} from '../src/core/pto/idExchange';
import { buildPdfA } from '../src/infrastructure/export/pdf';
import { createZip, readZip, utf8 } from '../src/infrastructure/backup/zip';
import { bytesToBase64 } from '../src/infrastructure/media/imageCompression';
import type { FieldAttachment } from '../src/core/pto/model';

const TS = '2026-03-15T10:00:00.000Z';
const fontBytes = new Uint8Array(readFileSync(new URL('../public/fonts/LiberationSans-Regular.ttf', import.meta.url)));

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

function makeProject(): Project {
  return {
    id: 'p1',
    code: 'УЧ-01',
    name: 'ЖК Север',
    description: 'Учебный объект',
    status: 'active',
    defaultUnitSystem: 'metric',
    createdAt: TS,
    updatedAt: TS,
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

const SAMPLE_DXF = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '10', '21', '5',
  '0', 'POINT', '8', '0', '10', '2', '20', '2',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

function schemeAttachment(): FieldAttachment {
  const bytes = utf8.encode(SAMPLE_DXF);
  return {
    id: 'scheme-1',
    projectId: 'p1',
    ownerKind: 'scheme',
    ownerId: 'p1',
    fileName: 'plan.dxf',
    mimeType: 'application/dxf',
    sizeBytes: bytes.length,
    sha256: 'a'.repeat(64),
    dataBase64: bytesToBase64(bytes),
    createdAt: TS,
  };
}

function buildInput(over: Partial<IdExchangeInput> = {}): IdExchangeInput {
  const act = signActParty(makeAct(), 'developer', { actor: 'Инженер ПТО', electronic: true, now: TS });
  return {
    project: makeProject(),
    objectName: 'ЖК Север, корпус 1',
    participants: participants(),
    elements: [],
    workItems: [],
    acts: [act],
    batches: [],
    inspections: [],
    geodeticPoints: [],
    pourLogs: [],
    weldingLogs: [],
    kokkList: [],
    testReports: [],
    notices: [],
    installLogs: [],
    attachments: [schemeAttachment()],
    today: '2026-03-15',
    ...over,
  };
}

describe('PDF/A генератор архивных документов', () => {
  it('формирует PDF 1.4 с встроенным шрифтом, XMP PDF/A-1b и корректной таблицей xref', () => {
    const pdf = buildPdfA({
      title: 'КОМПЛЕКТ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ',
      subtitle: 'ЖК Север',
      fontBytes,
      blocks: [
        { kind: 'heading', text: '1. Сводка' },
        { kind: 'field', label: 'Объект', value: 'ЖК Север, корпус 1' },
        { kind: 'table', headers: ['Показатель', 'Значение'], rows: [['Готовность', '100%'], ['Акты', '3 / 3']] },
        { kind: 'paragraph', text: 'Строка с кириллицей и знаком №, скобками (пример) — тире и «кавычки».' },
        { kind: 'signatures', items: [{ role: 'Прораб', signer: 'Петров П.П.', basis: 'Приказ № 2' }] },
      ],
    });
    const text = new TextDecoder('latin1').decode(pdf);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('/FontFile2');
    expect(text).toContain('/CIDFontType2');
    expect(text).toContain('pdfaid:part>1<');
    expect(text).toContain('pdfaid:conformance>B<');
    expect(text).toContain('/ToUnicode');
    expect(text).toContain('%%EOF');
    const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1]);
    expect(startxref).toBeGreaterThan(0);
    expect(text.slice(startxref, startxref + 5)).toBe('xref\n');
    expect(pdf.length).toBeGreaterThan(fontBytes.length);
  });

  it('собирает том ИД в PDF/A с актами и описью', () => {
    const input = buildInput();
    const bytes = buildIdExchangePdfA({ input, fontBytes });
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Type /Page');
    expect(text).toContain('/Metadata');
    expect(bytes.length).toBeGreaterThan(fontBytes.length);
  });
});

describe('XML-обмен актами и реестрами ИД', () => {
  it('выгружает и разбирает акт обратно со всеми подписями, ЭП и журналом', () => {
    const act = signActParty(makeAct({ attachmentIds: ['att-1'] }), 'developer', {
      actor: 'Инженер ПТО',
      electronic: true,
      now: TS,
    });
    const xml = buildActExchangeXml(act);
    expect(xml).toContain('<ExecutiveAct');
    expect(xml).toContain('<ActNumber>12</ActNumber>');
    expect(xml).toContain('esignCode="ЭП-');
    expect(xml).toContain('<LogEntry');

    const parsed = parseActExchangeXml(xml);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe('act1');
    expect(parsed?.projectId).toBe('p1');
    expect(parsed?.templateId).toBe('aosr-344');
    expect(parsed?.actNumber).toBe('12');
    expect(parsed?.workDescription).toBe('Армирование плиты перекрытия');
    expect(parsed?.attachmentIds).toEqual(['att-1']);
    expect(parsed?.signatures?.developer?.signed).toBe(true);
    expect(parsed?.signatures?.developer?.esignCode).toBe(act.signatures?.developer?.esignCode);
    expect(parsed?.signing?.log?.length).toBe(1);
    expect(parsed?.signing?.log?.[0].action).toBe('signed');
    expect(parsed ? validateExecutiveAct(parsed).valid : false).toBe(true);
    expect(parseActExchangeXml('<Other />')).toBeNull();
  });

  it('строит опись, реестр подписей, единый XML-пакет и JSON для API', () => {
    const input = buildInput();
    const registry = buildIdRegistryXml({ input });
    expect(registry).toContain('<IdRegistry');
    expect(registry).toContain('<Summary');
    expect(registry).toContain('<Document key="act:act1"');
    expect(registry).toContain('category="acts"');
    expect(registry).toContain('ЖК Север');

    const signatures = buildSignatureRegistryXml(input.acts);
    expect(signatures).toContain('<SignatureRegistry');
    expect(signatures).toContain('<Act actId="act1"');
    expect(signatures).toContain('verifyCode="');
    expect(signatures).toContain('esignValid="true"');
    expect(signatures).toContain('<Event');

    const xml = buildIdExchangeXml({ input });
    expect(xml).toContain('<IdExchangePackage');
    expect(xml).toContain('<Documents>');
    expect(xml).toContain('<Signatures>');
    expect(xml).toContain('projectName="ЖК Север"');

    const json = buildIdExchangeJson({ input });
    expect(json.format).toBe('id-exchange/1.0');
    expect((json.project as { name: string }).name).toBe('ЖК Север');
    expect((json.documents as unknown[]).length).toBe(1);
    const actsJson = json.acts as Array<{ actNumber: string; parties: Array<{ role: string; esignValid: boolean }> }>;
    expect(actsJson[0].actNumber).toBe('12');
    expect(actsJson[0].parties.find(party => party.role === 'developer')?.esignValid).toBe(true);

    const doc = buildIdExchangeApiDescription();
    expect(doc).toContain('POST');
    expect(doc).toContain('IdExchangePackage');
    expect(doc).toContain('Authorization');
  });
});

describe('Пакет обмена ИД (.zip): сборка, проверка и импорт', () => {
  it('собирает полный пакет с XML, PDF/A, подписями и схемами', async () => {
    const input = buildInput();
    const result = await buildIdExchangePackage({ input, fontBytes });
    expect(result.hasPdfA).toBe(true);
    expect(result.hasSchemes).toBe(true);
    expect(result.fileName).toContain('ID-exchange-');
    const entries = readZip(new Uint8Array(await result.blob.arrayBuffer()));
    expect(entries.has('manifest.xml')).toBe(true);
    expect(entries.has('01_Опись/registry.xml')).toBe(true);
    expect(entries.has('01_Опись/signatures.xml')).toBe(true);
    expect(entries.has('03_Журналы/ОЖР.xml')).toBe(true);
    expect(entries.has('03_Журналы/ЖВК.xml')).toBe(true);
    expect(entries.has('04_PDFA/Том_ИД.pdf')).toBe(true);
    expect(entries.has('05_Схемы/plan.dxf')).toBe(true);
    expect([...entries.keys()].some(path => path.startsWith('02_Акты_XML/') && path.endsWith('.xml'))).toBe(true);
    const manifest = utf8.decode(entries.get('manifest.xml')!);
    expect(manifest).toContain('<IdExchangeManifest');
    expect(manifest).toContain('sha256="');

    const inspection = await inspectIdExchangePackage(result.fileName, new Uint8Array(await result.blob.arrayBuffer()));
    expect(inspection.ok).toBe(true);
    expect(inspection.errors).toEqual([]);
    expect(inspection.sourceKind).toBe('zip');
    expect(inspection.projectName).toBe('ЖК Север');
    expect(inspection.documents.length).toBe(1);
    expect(inspection.acts).toHaveLength(1);
    expect(inspection.acts[0].id).toBe('act1');
    expect(inspection.acts[0].signatures?.developer?.signed).toBe(true);
    expect(inspection.filesVerified).toBe(inspection.files.length);
    expect(inspection.filesMismatched).toEqual([]);
    expect(inspection.summary.esignCodes).toBeGreaterThanOrEqual(1);
    expect(inspection.summary.esignValid).toBeGreaterThanOrEqual(1);
    expect(inspection.schemeFiles).toHaveLength(1);
    expect(inspection.schemeFiles[0].fileName).toBe('plan.dxf');
  });

  it('находит расхождение контрольной суммы файла в пакете', async () => {
    const result = await buildIdExchangePackage({ input: buildInput() });
    const original = readZip(new Uint8Array(await result.blob.arrayBuffer()));
    const tampered = createZip([...original.entries()].map(([path, data]) => ({
      path,
      data: path === '01_Опись/registry.xml' ? new Uint8Array([1, 2, 3]) : data,
    })));
    const inspection = await inspectIdExchangePackage('tampered.zip', tampered);
    expect(inspection.ok).toBe(true);
    expect(inspection.filesMismatched).toContain('01_Опись/registry.xml');
    expect(inspection.warnings.some(warning => warning.includes('Контрольные суммы'))).toBe(true);
  });

  it('проверяет одиночный XML-пакет и отклоняет неподходящий файл', async () => {
    const xml = buildIdExchangeXml({ input: buildInput() });
    const inspection = await inspectIdExchangePackage('exchange.xml', utf8.encode(xml));
    expect(inspection.ok).toBe(true);
    expect(inspection.sourceKind).toBe('xml');
    expect(inspection.projectName).toBe('ЖК Север');
    expect(inspection.documents).toHaveLength(1);
    expect(inspection.summary.acts).toBe(1);

    const broken = await inspectIdExchangePackage('broken.xml', utf8.encode('<UnknownRoot />'));
    expect(broken.ok).toBe(false);
    expect(broken.errors.length).toBeGreaterThan(0);
  });

  it('планирует импорт актов: добавляет новые, обновляет более новые и пропускает старые', () => {
    const incoming = makeAct({ projectId: 'other' });
    const existingSame = makeAct({ revision: 1 });
    const added = planExchangeActImport({ incoming: [incoming], existing: [], targetProjectId: 'target' });
    expect(added.added).toBe(1);
    expect(added.toSave[0].projectId).toBe('target');

    const skipped = planExchangeActImport({ incoming: [incoming], existing: [existingSame], targetProjectId: 'target' });
    expect(skipped.skipped).toBe(1);
    expect(skipped.toSave).toHaveLength(0);

    const updated = planExchangeActImport({
      incoming: [{ ...incoming, revision: 2 }],
      existing: [existingSame],
      targetProjectId: 'target',
    });
    expect(updated.updated).toBe(1);
    expect(updated.toSave[0].revision).toBe(2);

    const invalid = planExchangeActImport({
      incoming: [{ ...incoming, actNumber: '' }],
      existing: [],
      targetProjectId: 'target',
    });
    expect(invalid.invalid.length).toBe(1);
  });
});

describe('Импорт схем DWG / DXF', () => {
  it('разбирает DXF на примитивы и строит предпросмотр', () => {
    const analysis = analyzeSchemeFile('plan.dxf', utf8.encode(SAMPLE_DXF));
    expect(analysis.format).toBe('dxf');
    expect(analysis.entityCount).toBe(2);
    expect(analysis.segmentCount).toBe(1);
    expect(analysis.pointCount).toBe(1);
    expect(analysis.bounds).toEqual({ width: 10, height: 5 });
    expect(analysis.previewSvg).toContain('<svg');
    expect(analysis.previewSvg).toContain('<line');
    expect(analysis.previewSvg).toContain('<circle');
  });

  it('распознаёт бинарный DWG и сохраняет предупреждение', () => {
    const dwg = new Uint8Array(16);
    dwg.set([0x41, 0x43, 0x31, 0x30, 0x31, 0x35], 0); // AC1015
    const analysis = analyzeSchemeFile('frame.dwg', dwg);
    expect(analysis.format).toBe('dwg');
    expect(analysis.entityCount).toBeNull();
    expect(analysis.previewSvg).toBeNull();
    expect(analysis.warnings[0]).toContain('DWG');
  });

  it('предупреждает о пустом DXF без примитивов', () => {
    const analysis = analyzeSchemeFile('empty.dxf', utf8.encode('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF'));
    expect(analysis.entityCount).toBe(0);
    expect(analysis.previewSvg).toBeNull();
    expect(analysis.warnings.length).toBeGreaterThan(0);
  });
});
