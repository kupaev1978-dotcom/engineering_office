import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ACT_SIGNATORY_ROLES,
  emptyParticipantsTemplate,
  ensureActSignatures,
  getActSignatureSummary,
  isActPartySigned,
  resolveActSignatures,
  summarizeActSignatures,
  validateExecutiveAct,
  type ActPartySignatures,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../src/core/pto/acts';
import { buildActDocx, buildActHtmlForPrint, buildActXlsx } from '../src/core/pto/actExport';
import { buildIdCompletenessReport, exportIdRegistryDocx, exportIdRegistryXlsx } from '../src/core/pto/idPackage';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const TS = '2026-12-10T00:00:00.000Z';

function participants(): ProjectParticipantsTemplate {
  return {
    ...emptyParticipantsTemplate('pr1', 'ЖК Север'),
    developerOrg: 'ООО Застройщик',
    contractorOrg: 'ООО Генподрядчик',
    designerOrg: 'ООО Проектировщик',
    repDeveloper: 'Директор Иванов И.И.',
    repDeveloperBasis: 'Приказ № 1 от 01.12.2026',
    repContractor: 'Прораб Петров П.П.',
    repContractorBasis: 'Приказ № 2 от 01.12.2026',
    repContractorQuality: 'Инженер Сидоров С.С.',
    repContractorQualityBasis: 'Приказ № 3 от 01.12.2026',
    repDesigner: 'ГАП Кузнецов К.К.',
    repDesignerBasis: 'Приказ № 4 от 01.12.2026',
    repSubcontractor: 'Мастер Смирнов А.А.',
    repSubcontractorBasis: 'Приказ № 5 от 01.12.2026',
  };
}

function makeAct(over: Record<string, unknown> = {}): ExecutiveActRecord {
  const tpl = participants();
  return {
    id: 'act1',
    projectId: 'pr1',
    elementId: null,
    templateId: 'aosr-344',
    actNumber: '1',
    actDate: '2026-12-10',
    objectName: 'ЖК Север',
    locationAxis: 'Ось 1',
    workDescription: 'Армирование ростверка',
    projectDocsRef: 'КЖ-1',
    materialsAndCerts: 'А500С',
    testingAndSurveys: 'Схема № 1',
    startDate: '2026-12-08',
    endDate: '2026-12-10',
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
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  } as ExecutiveActRecord;
}

function fullySignedSignatures(base: ActPartySignatures, date = '2026-12-15', original = true): ActPartySignatures {
  const out = { ...base } as ActPartySignatures;
  for (const role of ACT_SIGNATORY_ROLES) {
    out[role] = { ...out[role], signed: true, signedDate: date, originalReceived: original };
  }
  return out;
}

afterEach(async () => {
  const acts = await ptoRepository.listActs('pr-sign');
  for (const act of acts) await ptoRepository.deleteAct(act.id);
});

describe('Подписание исполнительных актов сторонами', () => {
  it('автозаполняет должность, ФИО и основание из шаблона участников', () => {
    const tpl = participants();
    const signatures = ensureActSignatures(tpl);
    expect(signatures.developer.signer).toBe('Директор Иванов И.И.');
    expect(signatures.developer.basis).toBe('Приказ № 1 от 01.12.2026');
    expect(signatures.contractorQuality.signer).toBe('Инженер Сидоров С.С.');
    expect(signatures.designer.signer).toBe('ГАП Кузнецов К.К.');
    expect(signatures.subcontractor.signer).toBe('Мастер Смирнов А.А.');
    for (const role of ACT_SIGNATORY_ROLES) {
      expect(signatures[role].signed).toBe(false);
      expect(signatures[role].originalReceived).toBe(false);
      expect(signatures[role].signedDate).toBeNull();
    }

    const fallbackTpl = { ...tpl, repSubcontractor: '', repSubcontractorBasis: '' };
    const fallback = ensureActSignatures(fallbackTpl);
    expect(fallback.subcontractor.signer).toBe(tpl.repContractor);
    expect(fallback.subcontractor.basis).toBe(tpl.repContractorBasis);
  });

  it('считает статус «подписано всеми сторонами» и список кто не подписал', () => {
    const base = ensureActSignatures(participants());
    const partial = { ...base } as ActPartySignatures;
    partial.developer = { ...partial.developer, signed: true, signedDate: '2026-12-12', originalReceived: true };
    partial.contractor = { ...partial.contractor, signed: true, signedDate: '2026-12-13', originalReceived: false };
    const summary = summarizeActSignatures(partial);
    expect(summary.allSigned).toBe(false);
    expect(summary.signedCount).toBe(2);
    expect(summary.missingRoles).toEqual(['contractorQuality', 'designer', 'subcontractor']);
    expect(summary.statusLabel).toBe('Ждут подписи: 3');
    expect(summary.missingLabel).toBe('Не подписали: стройконтроль подрядчика, проектировщик, субподрядчик');
    expect(summary.originalsReceivedCount).toBe(1);

    const all = summarizeActSignatures(fullySignedSignatures(base));
    expect(all.allSigned).toBe(true);
    expect(all.statusLabel).toBe('Подписано всеми сторонами');
    expect(all.missingLabel).toBe('');
    expect(all.originalsReceivedCount).toBe(5);
    expect(all.allOriginalsReceived).toBe(true);

    expect(isActPartySigned({ signed: true, signedDate: '2026-12-12' })).toBe(true);
    expect(isActPartySigned({ signed: true, signedDate: null })).toBe(false);
    expect(isActPartySigned({ signed: false, signedDate: '2026-12-12' })).toBe(false);
  });

  it('переносит старые акты со статусом signed как подписанные всеми сторонами', () => {
    const legacy = makeAct({ status: 'signed' });
    const signatures = resolveActSignatures(legacy);
    for (const role of ACT_SIGNATORY_ROLES) {
      expect(signatures[role].signed).toBe(true);
      expect(signatures[role].signedDate).toBe('2026-12-10');
      expect(signatures[role].originalReceived).toBe(false);
    }
    const summary = getActSignatureSummary(legacy);
    expect(summary.allSigned).toBe(true);
    expect(summary.statusLabel).toBe('Подписано всеми сторонами');

    const draft = makeAct({ status: 'draft' });
    expect(getActSignatureSummary(draft).allSigned).toBe(false);
    expect(getActSignatureSummary(draft).missingRoles).toHaveLength(5);
  });

  it('не даёт сохранить отметку «подписано» без корректной даты', () => {
    const base = ensureActSignatures(participants());
    const signatures = { ...base } as ActPartySignatures;
    signatures.developer = { ...signatures.developer, signed: true, signedDate: null };
    const invalid = makeAct({ signatures });
    expect(validateExecutiveAct(invalid).valid).toBe(false);
    expect(validateExecutiveAct(invalid).errors.join(' ')).toContain('дату подписания');

    signatures.developer = { ...signatures.developer, signedDate: '2026-12-12' };
    expect(validateExecutiveAct(makeAct({ signatures })).valid).toBe(true);
  });

  it('Word, PDF и Excel показывают фактические даты подписания и пометку «не подписано»', async () => {
    const base = ensureActSignatures(participants());
    const signatures = { ...base } as ActPartySignatures;
    signatures.developer = { ...signatures.developer, signed: true, signedDate: '2026-12-12', originalReceived: true };
    signatures.contractor = { ...signatures.contractor, signed: true, signedDate: '2026-12-13', originalReceived: false };
    const act = makeAct({ signatures });

    const docx = readZip(new Uint8Array(await buildActDocx(act).arrayBuffer()));
    const xml = utf8.decode(docx.get('word/document.xml')!);
    expect(xml).toContain('Контроль подписания акта сторонами');
    expect(xml).toContain('Подписано');
    expect(xml).toContain('Не подписано');
    expect(xml).toContain('12 декабря 2026');
    expect(xml).toContain('13 декабря 2026');
    expect(xml).toContain('не подписано сторон — 3');
    expect(xml).toContain('оригинал получен');
    expect(xml).toContain('оригинал не получен');

    const html = buildActHtmlForPrint(act);
    expect(html).toContain('Контроль подписания сторон');
    expect(html).toContain('Подписано 12 декабря 2026');
    expect(html).toContain('Не подписано');
    expect(html).toContain('Не подписали: стройконтроль подрядчика, проектировщик, субподрядчик');
    expect(html).toContain('оригинал получен');

    const xlsx = readZip(new Uint8Array(await buildActXlsx(act).arrayBuffer()));
    const sheetXml = utf8.decode(xlsx.get('xl/worksheets/sheet1.xml')!);
    expect(sheetXml).toContain('Статус подписания сторон');
    expect(sheetXml).toContain('Ждут подписи: 3');
    expect(sheetXml).toContain('Не подписано');
    expect(sheetXml).toContain('12 декабря 2026');

    const allSignedAct = makeAct({ signatures: fullySignedSignatures(base) });
    const allDocx = readZip(new Uint8Array(await buildActDocx(allSignedAct).arrayBuffer()));
    const allXml = utf8.decode(allDocx.get('word/document.xml')!);
    expect(allXml).toContain('подписано всеми сторонами');
    expect(allXml).toContain('Подписано всеми сторонами');
    expect(buildActHtmlForPrint(allSignedAct)).toContain('подписано всеми сторонами');
  });

  it('опись ИД показывает статус подписания и кто ещё не подписал', async () => {
    const base = ensureActSignatures(participants());
    const partialSignatures = { ...base } as ActPartySignatures;
    partialSignatures.developer = { ...partialSignatures.developer, signed: true, signedDate: '2026-12-12', originalReceived: true };
    const partialAct = makeAct({ id: 'a-partial', actNumber: '1', signatures: partialSignatures, status: 'draft' });
    const allSignedAct = makeAct({ id: 'a-all', actNumber: '2', signatures: fullySignedSignatures(base), status: 'signed' });
    const report = buildIdCompletenessReport({
      acts: [partialAct, allSignedAct],
      workItems: [],
      batches: [],
      attachments: [],
      inspections: [],
      geodeticPoints: [],
      pourLogs: [],
      weldingLogs: [],
    });
    expect(report.signedActsCount).toBe(1);
    expect(report.draftActsCount).toBe(1);
    const partialEntry = report.entries.find(entry => entry.key === 'act:a-partial');
    const allEntry = report.entries.find(entry => entry.key === 'act:a-all');
    expect(partialEntry?.statusLabel).toBe('Ждут подписи: 4');
    expect(allEntry?.statusLabel).toBe('Подписано всеми сторонами');
    const checklist = report.missingChecklist.join('\n');
    expect(checklist).toContain('№1');
    expect(checklist).toContain('Не подписали: генподрядчик, стройконтроль подрядчика, проектировщик, субподрядчик');

    const docx = readZip(new Uint8Array(await exportIdRegistryDocx('ЖК Север', report, participants()).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('Подписано всеми сторонами');
    expect(docXml).toContain('Ждут подписи: 4');
    expect(docXml).toContain('Не подписали');
    const xlsx = readZip(new Uint8Array(await exportIdRegistryXlsx('ЖК Север', report).arrayBuffer()));
    const sheet2Xml = utf8.decode(xlsx.get('xl/worksheets/sheet2.xml')!);
    expect(sheet2Xml).toContain('Не подписали');
  });

  it('сохраняет подписи в локальной базе и резервной копии', async () => {
    const registry = {
      projects: [{
        id: 'pr-sign', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: TS, updatedAt: TS,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const base = ensureActSignatures(participants());
    const act = makeAct({
      id: 'act-sign',
      projectId: 'pr-sign',
      signatures: {
        ...base,
        developer: { ...base.developer, signed: true, signedDate: '2026-12-12', originalReceived: true },
      },
    });
    await ptoRepository.saveAct(act);
    const listed = await ptoRepository.listActs('pr-sign');
    expect(listed.find(item => item.id === 'act-sign')?.signatures?.developer.signed).toBe(true);

    const restored = await readBackup(await createBackup(registry));
    const restoredAct = restored.executiveActs.find(item => item.id === 'act-sign');
    expect(restoredAct?.signatures?.developer.signedDate).toBe('2026-12-12');
    expect(restoredAct?.signatures?.developer.originalReceived).toBe(true);
    expect(restoredAct?.signatures?.contractor.signer).toBe('Прораб Петров П.П.');
  });
});
