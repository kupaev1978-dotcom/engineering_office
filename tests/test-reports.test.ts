import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { ExecutiveActRecord } from '../src/core/pto/acts';
import {
  TEST_REPORT_KIND_LABELS,
  buildTestReportDocx,
  buildTestReportPrintHtml,
  concreteClassStrengthMPa,
  createTestReport,
  evaluateTestReport,
  resolveLinkedActs,
  validateTestReport,
  type TestReportRecord,
} from '../src/core/pto/testReports';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const ts = '2026-12-20T00:00:00.000Z';

const actBase = {
  projectId: 'pr1', templateId: 'aosr-344' as const, objectName: 'ЖК Север', locationAxis: 'Оси А/1',
  workDescription: 'Армирование плиты', projectDocsRef: 'РД', materialsAndCerts: '', testingAndSurveys: '',
  startDate: '2026-12-01', endDate: '2026-12-02', normComplianceRef: 'СП 63', nextWorkAllowed: '',
  attachmentsNote: '', copiesCount: 1, developerOrg: '', contractorOrg: '', subcontractorOrg: '', designerOrg: '',
  repDeveloper: '', repDeveloperBasis: '', repContractor: '', repContractorBasis: '',
  repContractorQuality: '', repContractorQualityBasis: '', repDesigner: '', repDesignerBasis: '',
  repSubcontractor: '', repSubcontractorBasis: '', attachmentIds: [], status: 'signed' as const,
  createdAt: ts, updatedAt: ts, revision: 1,
};

const acts: ExecutiveActRecord[] = [
  { ...actBase, id: 'a1', elementId: 'el1', actNumber: '1', actDate: '2026-12-10' },
  { ...actBase, id: 'a2', elementId: 'el1', templateId: 'aous-344', actNumber: '2', actDate: '2026-12-12', workDescription: 'Участок сети' },
  { ...actBase, id: 'a3', elementId: 'el2', actNumber: '3', actDate: '2026-12-11' },
  { ...actBase, id: 'a4', elementId: 'el1', templateId: 'geo-sp126', actNumber: '4', actDate: '2026-12-09' },
];

function report(partial: Partial<TestReportRecord>): TestReportRecord {
  return {
    ...createTestReport({ projectId: 'pr1', projectName: 'ЖК Север', objectName: 'Корпус 1', number: '1', today: '2026-12-20' }),
    revision: 1,
    ...partial,
  };
}

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

describe('реестр протоколов испытаний', () => {
  it('оценивает бетон по ГОСТ 18105 со скользящим средним последних серий класса', () => {
    expect(concreteClassStrengthMPa('B25')).toBe(25);
    expect(concreteClassStrengthMPa('b 30')).toBe(30);
    expect(concreteClassStrengthMPa('M300')).toBeNull();

    const r1 = report({ id: 'r1', protocolNumber: '1', protocolDate: '2026-12-10', kind: 'concrete', concreteClass: 'B25', strength7dMPa: 18, strength28dMPa: 27 });
    const r2 = report({ id: 'r2', protocolNumber: '2', protocolDate: '2026-12-15', kind: 'concrete', concreteClass: 'B25', strength7dMPa: 20, strength28dMPa: 30 });
    const r3 = report({ id: 'r3', protocolNumber: '3', protocolDate: '2026-12-20', kind: 'concrete', concreteClass: 'B25', strength7dMPa: 14, strength28dMPa: 18 });

    const ev2 = evaluateTestReport({ record: r2, allReports: [r1, r2] });
    expect(ev2.verdict).toBe('pass');
    expect(ev2.requiredStrengthMPa).toBe(25);
    expect(ev2.slidingAverageMPa).toBeCloseTo(28.5, 6);
    expect(ev2.headline).toContain('скользящее среднее');

    const ev3 = evaluateTestReport({ record: r3, allReports: [r1, r2, r3] });
    expect(ev3.slidingAverageMPa).toBeCloseTo(25, 6);
    expect(ev3.verdict).toBe('fail'); // 18 < 0,85·25 = 21,25
    expect(ev3.warnings.join(' ')).toContain('0,85·R_треб');

    const r7 = report({ id: 'r7', protocolDate: '2026-12-21', kind: 'concrete', concreteClass: 'B25', strength7dMPa: 18, strength28dMPa: null });
    const ev7 = evaluateTestReport({ record: r7, allReports: [r1, r7] });
    expect(ev7.verdict).toBe('info');
    expect(ev7.headline).toContain('28 суток не испытаны');

    const rB30 = report({ id: 'r30', protocolDate: '2026-12-22', kind: 'concrete', concreteClass: 'B30', strength28dMPa: 29 });
    const evB30 = evaluateTestReport({ record: rB30, allReports: [r1, r2, rB30] });
    expect(evB30.slidingAverageMPa).toBeCloseTo(29, 6);
    expect(evB30.verdict).toBe('fail');
  });

  it('оценивает давление, изоляцию и уплотнение грунта', () => {
    const pressurePass = report({ kind: 'pressure', pressureKind: 'hydraulic', testPressureMPa: 1.0, holdMinutes: 10, pressureDropMPa: 0.03, allowedDropMPa: 0.05 });
    expect(evaluateTestReport({ record: pressurePass }).verdict).toBe('pass');
    expect(evaluateTestReport({ record: pressurePass }).metrics.find(m => m.label === 'Вид испытания')?.value).toContain('Гидравлическое');

    const pressureFail = report({ kind: 'pressure', pressureKind: 'pneumatic', testPressureMPa: 0.6, holdMinutes: 10, pressureDropMPa: 0.08, allowedDropMPa: 0.05 });
    expect(evaluateTestReport({ record: pressureFail }).verdict).toBe('fail');
    expect(evaluateTestReport({ record: pressureFail }).warnings.join(' ')).toContain('превышает допустимое');

    const insPass = report({ kind: 'insulation', insulationResistanceMOhm: 0.8, requiredResistanceMOhm: 0.5 });
    expect(evaluateTestReport({ record: insPass }).verdict).toBe('pass');
    const insFail = report({ kind: 'insulation', insulationResistanceMOhm: 0.3, requiredResistanceMOhm: 0.5 });
    const insEv = evaluateTestReport({ record: insFail });
    expect(insEv.verdict).toBe('fail');
    expect(insEv.warnings.join(' ')).toContain('ниже нормы');

    const soilPass = report({ kind: 'soil', compactionFactor: 0.96, requiredCompactionFactor: 0.95 });
    expect(evaluateTestReport({ record: soilPass }).verdict).toBe('pass');
    const soilFail = report({ kind: 'soil', compactionFactor: 0.9, requiredCompactionFactor: 0.95 });
    expect(evaluateTestReport({ record: soilFail }).verdict).toBe('fail');
  });

  it('проверяет обязательные поля протокола по виду испытания', () => {
    const concrete = report({ kind: 'concrete', concreteClass: 'B25', strength7dMPa: null, strength28dMPa: null });
    expect(validateTestReport(concrete).errors.join(' ')).toContain('7 или 28 суток');
    expect(validateTestReport({ ...concrete, strength28dMPa: 28, revision: 1 }).valid).toBe(true);

    const pressure = report({ kind: 'pressure', testPressureMPa: 1, holdMinutes: 10, pressureDropMPa: null, allowedDropMPa: 0.05 });
    expect(validateTestReport(pressure).errors.join(' ')).toContain('падение давления');
    expect(validateTestReport({ ...pressure, pressureDropMPa: 0.02, revision: 1 }).valid).toBe(true);

    const insulation = report({ kind: 'insulation', insulationResistanceMOhm: null, requiredResistanceMOhm: 0.5 });
    expect(validateTestReport(insulation).errors.join(' ')).toContain('сопротивление изоляции');
    const soil = report({ kind: 'soil', compactionFactor: 0.95, requiredCompactionFactor: null });
    expect(validateTestReport(soil).errors.join(' ')).toContain('требуемый коэффициент уплотнения');
  });

  it('авто-привязывает протокол к АОСР и АОУС по элементу', () => {
    const rec = report({ elementId: 'el1', actId: null });
    const linked = resolveLinkedActs(rec, acts);
    expect(linked.map(a => a.id)).toEqual(['a1', 'a2']);
    const explicit = resolveLinkedActs({ ...rec, actId: 'a3' }, acts);
    expect(explicit[0].id).toBe('a3');
    expect(explicit.some(a => a.id === 'a1')).toBe(true);

    const ev = evaluateTestReport({ record: rec, allReports: [rec], acts });
    expect(ev.linkedActIds).toEqual(['a1', 'a2']);
    expect(ev.warnings.join(' ')).not.toContain('Не найден связанный');

    const lonely = evaluateTestReport({ record: report({ elementId: null, actId: null }), allReports: [], acts });
    expect(lonely.warnings.join(' ')).toContain('Не найден связанный АОСР / АОУС');
  });

  it('выгружает протокол в Word и печатную форму A4 (PDF)', async () => {
    const rec = report({
      id: 'r1', kind: 'concrete', protocolNumber: '12', protocolDate: '2026-12-20',
      objectName: 'Корпус 1', elementId: 'el1', actId: null, concreteClass: 'B25',
      strength7dMPa: 19, strength28dMPa: 27, batchNumber: 'П-77', sampleCount: 3,
      conclusion: 'Бетон соответствует классу B25.',
    });
    const evaluation = evaluateTestReport({ record: rec, allReports: [rec], acts });
    const linked = resolveLinkedActs(rec, acts);

    const docx = readZip(new Uint8Array(await buildTestReportDocx({ record: rec, evaluation, linkedActs: linked }).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('ПРОТОКОЛ ИСПЫТАНИЙ');
    expect(docXml).toContain(TEST_REPORT_KIND_LABELS.concrete);
    expect(docXml).toContain('№ 12 от 2026-12-20');
    expect(docXml).toContain('Корпус 1');
    expect(docXml).toContain('АОСР (№ 344/пр) № 1 от 2026-12-10');
    expect(docXml).toContain('АОУС (участки сетей) № 2 от 2026-12-12');
    expect(docXml).toContain('Бетон соответствует классу B25.');
    expect(docXml).toContain('Скользящее среднее');

    const html = buildTestReportPrintHtml({ record: rec, evaluation, linkedActs: linked, dateLabel: '20.12.2026' });
    expect(html).toContain('ПРОТОКОЛ ИСПЫТАНИЙ № 12');
    expect(html).toContain('Печать / Сохранить в PDF');
    expect(html).toContain(TEST_REPORT_KIND_LABELS.concrete);
    expect(html).toContain('Корпус 1');
    expect(html).toContain('АОСР (№ 344/пр) № 1 от 2026-12-10');
    expect(html).toContain('Скользящее среднее');
    expect(html).toContain('Бетон соответствует классу B25.');
  });

  it('сохраняет протокол в IndexedDB и включает его в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const rec: TestReportRecord = {
      ...report({ id: 'tr-1', kind: 'concrete', protocolNumber: '5', protocolDate: '2026-12-20', concreteClass: 'B25', strength28dMPa: 28 }),
      id: 'tr-1', protocolNumber: '5', revision: 1, createdAt: ts, updatedAt: ts,
    };
    await ptoRepository.saveTestReport(rec);
    const listed = await ptoRepository.listTestReports('pr1');
    expect(listed).toHaveLength(1);
    expect(listed[0].protocolNumber).toBe('5');

    const restored = await readBackup(await createBackup(registry));
    expect(restored.testReports).toHaveLength(1);
    expect(restored.testReports[0].id).toBe('tr-1');
    expect(restored.testReports[0].concreteClass).toBe('B25');

    await ptoRepository.deleteTestReport('tr-1');
    expect(await ptoRepository.listTestReports('pr1')).toHaveLength(0);
  });
});
