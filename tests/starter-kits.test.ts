import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ACT_TEMPLATE_CATALOG, validateExecutiveAct } from '../src/core/pto/acts';
import { BUILTIN_TTK_TEMPLATES, validateKokkInspection } from '../src/core/pto/ttkKokk';
import { validateWorkVolumeItem } from '../src/core/pto/operations';
import { validatePprDocument } from '../src/core/pto/ppr';
import { validateTestReport } from '../src/core/pto/testReports';
import { validateMaterialBatch } from '../src/core/pto/workLogs';
import { validateConstructionNotice } from '../src/core/pto/notices';
import { TYPICAL_REMARKS } from '../src/core/pto/typicalRemarks';
import {
  STARTER_KITS,
  STARTER_KIT_CATEGORIES,
  buildStarterKitParticipants,
  buildStarterKitRecords,
  describeStarterKitResult,
  getStarterKit,
  searchStarterKits,
  starterKitDocumentSummary,
  starterKitStats,
} from '../src/core/projects/starterKits';
import { EMPTY_PROJECT_REGISTRY } from '../src/core/projects/model';
import { createStarterKitProject } from '../src/infrastructure/projects/starterKits';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import { database } from '../src/infrastructure/database/database';

afterEach(async () => {
  await database.delete({ disableAutoOpen: false });
});

describe('каталог стартовых наборов', () => {
  it('содержит много наборов по всем типам объектов, включая промздание, ИЖС и реконструкцию', () => {
    expect(STARTER_KITS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(STARTER_KITS.map(kit => kit.id)).size).toBe(STARTER_KITS.length);
    expect(new Set(STARTER_KITS.map(kit => kit.code)).size).toBe(STARTER_KITS.length);
    for (const category of STARTER_KIT_CATEGORIES) {
      expect(STARTER_KITS.filter(kit => kit.category === category.id).length).toBeGreaterThanOrEqual(3);
    }
    expect(STARTER_KITS.some(kit => kit.tags.includes('промздание'))).toBe(true);
    expect(STARTER_KITS.some(kit => kit.objectType === 'ИЖС')).toBe(true);
    expect(STARTER_KITS.some(kit => kit.category === 'reconstruction')).toBe(true);
    expect(STARTER_KITS.map(kit => kit.id)).toEqual(expect.arrayContaining([
      'prom-corpus-steel', 'izhs-gas-house', 'mkr-monolith', 'school-550', 'road-access', 'water-sewer-networks', 'reconstruct-industrial',
    ]));
  });

  it('ищет наборы по запросу и категории', () => {
    expect(searchStarterKits('ИЖС').length).toBeGreaterThanOrEqual(2);
    expect(searchStarterKits('школа').some(kit => kit.id === 'school-550')).toBe(true);
    expect(searchStarterKits('', 'reconstruction').every(kit => kit.category === 'reconstruction')).toBe(true);
    expect(searchStarterKits('', 'mep').length).toBeGreaterThanOrEqual(3);
    expect(searchStarterKits('нет-такого-набора-zzz')).toEqual([]);
    expect(getStarterKit('missing')).toBeNull();
    expect(getStarterKit('prom-corpus-steel')?.name).toContain('Производственный корпус');
  });

  it('у каждого набора согласованы элементы, уровни, ТТК, акты, ЖВК и замечания', () => {
    const ttkIds = new Set(BUILTIN_TTK_TEMPLATES.map(template => template.id));
    const actIds = new Set(ACT_TEMPLATE_CATALOG.map(template => template.id));
    const remarkIds = new Set(TYPICAL_REMARKS.map(template => template.id));
    for (const kit of STARTER_KITS) {
      const elementCodes = new Set(kit.elements.map(element => element.code));
      const levelNames = new Set(kit.levels.map(level => level.name));
      expect(elementCodes.size, kit.id).toBe(kit.elements.length);
      expect(kit.works.length, kit.id).toBeGreaterThanOrEqual(5);
      expect(kit.ttkIds.length, kit.id).toBeGreaterThanOrEqual(3);
      expect(kit.acts.length, kit.id).toBeGreaterThanOrEqual(3);
      expect(kit.kokk.length, kit.id).toBeGreaterThanOrEqual(1);
      for (const ttkId of kit.ttkIds) expect(ttkIds.has(ttkId), `${kit.id}: ${ttkId}`).toBe(true);
      for (const level of kit.levels) expect(Number.isFinite(level.elevationMm), kit.id).toBe(true);
      for (const element of kit.elements) {
        if (element.level) expect(levelNames.has(element.level), `${kit.id}: ${element.code}`).toBe(true);
      }
      for (const work of kit.works) {
        expect(work.durationDays, `${kit.id}: ${work.name}`).toBeGreaterThanOrEqual(1);
        expect(work.quantity, `${kit.id}: ${work.name}`).toBeGreaterThan(0);
        expect(work.crew, `${kit.id}: ${work.name}`).toMatch(/\d+\s*чел/);
        if (work.element) expect(elementCodes.has(work.element), `${kit.id}: ${work.element}`).toBe(true);
      }
      for (const entry of kit.kokk) {
        expect(ttkIds.has(entry.ttkId), `${kit.id}: ${entry.ttkId}`).toBe(true);
        expect(kit.ttkIds, `${kit.id}: ${entry.ttkId}`).toContain(entry.ttkId);
        if (entry.element) expect(elementCodes.has(entry.element), `${kit.id}: ${entry.element}`).toBe(true);
      }
      for (const act of kit.acts) {
        expect(actIds.has(act.templateId), `${kit.id}: ${act.templateId}`).toBe(true);
        if (act.element) expect(elementCodes.has(act.element), `${kit.id}: ${act.element}`).toBe(true);
      }
      for (const batch of kit.batches ?? []) {
        if (batch.element) expect(elementCodes.has(batch.element), `${kit.id}: ${batch.element}`).toBe(true);
      }
      for (const remark of kit.remarks ?? []) {
        expect(remarkIds.has(remark.remarkId), `${kit.id}: ${remark.remarkId}`).toBe(true);
        if (remark.element) expect(elementCodes.has(remark.element), `${kit.id}: ${remark.element}`).toBe(true);
      }
    }
  });
});

describe('сборка записей стартового набора', () => {
  it('строит корректные ВОР, график, КОКК, ППР, акты, ЖВК, извещения и замечания для каждого набора', () => {
    for (const kit of STARTER_KITS) {
      const elements = kit.elements.map((element, index) => ({ id: `el-${index}`, code: element.code, name: element.name }));
      const participants = buildStarterKitParticipants('pr1', kit.objectName);
      expect(participants.objectFullName).toBe(kit.objectName);
      expect(participants.contractorOrg).not.toBe('');
      expect(participants.repContractor).not.toBe('');

      const records = buildStarterKitRecords(kit, {
        projectId: 'pr1',
        projectCode: kit.code,
        projectName: kit.name,
        objectName: kit.objectName,
        objectAddress: kit.address,
        today: '2026-06-20',
        elements,
        participants,
      });

      expect(records.workItems, kit.id).toHaveLength(kit.works.length);
      for (const item of records.workItems) expect(validateWorkVolumeItem(item), kit.id).toEqual({ valid: true, errors: [] });
      expect(records.scheduleTasks, kit.id).toHaveLength(kit.works.length);
      for (const task of records.scheduleTasks) {
        expect(task.startDate <= task.endDate, kit.id).toBe(true);
        expect(task.workItemId, kit.id).toBeTruthy();
        expect(task.laborManHours, kit.id).toBeGreaterThan(0);
        expect(task.progressPercent, kit.id).toBeGreaterThanOrEqual(0);
        expect(task.progressPercent, kit.id).toBeLessThanOrEqual(100);
      }
      expect(records.scheduleTasks[0].startDate).toBe('2026-06-20');

      expect(records.kokkInspections, kit.id).toHaveLength(kit.kokk.length);
      for (const kokk of records.kokkInspections) {
        expect(validateKokkInspection(kokk), kit.id).toEqual({ valid: true, errors: [] });
        expect(kokk.entries.length, kit.id).toBeGreaterThan(0);
        expect(kokk.overallStatus, kit.id).toBe('passed');
        expect(kokk.entries.every(entry => entry.status === 'passed' && entry.actualValue.trim().length > 0 && entry.checkedAt.length > 0), kit.id).toBe(true);
      }

      expect(records.pprDocuments.length, kit.id).toBe(2);
      expect(records.ttkTemplateIds).toEqual(kit.ttkIds.slice());
      for (const ppr of records.pprDocuments) {
        expect(validatePprDocument(ppr), kit.id).toEqual({ valid: true, errors: [] });
        expect(Object.values(ppr.sections).every(section => section.enabled && section.body.trim().length > 0), kit.id).toBe(true);
      }
      expect(records.pprDocuments[0].kind).toBe('general');
      expect(records.pprDocuments[0].ttkTemplateIds).toEqual(kit.ttkIds.slice());
      expect(records.pprDocuments[0].sections.characteristics.body).toContain(kit.objectName);
      expect(records.pprDocuments[1].kind).toBe('work-kind');
      expect(records.pprDocuments[1].ttkTemplateId).toBe(kit.ttkIds[0]);

      expect(records.acts, kit.id).toHaveLength(kit.acts.length);
      for (const act of records.acts) {
        expect(validateExecutiveAct(act), kit.id).toEqual({ valid: true, errors: [] });
        expect(act.signatures, kit.id).toBeTruthy();
        expect(act.status, kit.id).toBe('draft');
        expect(act.workDescription.trim().length, kit.id).toBeGreaterThan(10);
        expect(act.projectDocsRef.trim().length, kit.id).toBeGreaterThan(10);
        expect(act.materialsAndCerts.trim().length, kit.id).toBeGreaterThan(10);
        expect(act.testingAndSurveys.trim().length, kit.id).toBeGreaterThan(10);
        expect(act.nextWorkAllowed.trim().length, kit.id).toBeGreaterThan(10);
      }

      expect(records.testReports.length, kit.id).toBeGreaterThan(0);
      for (const report of records.testReports) {
        expect(validateTestReport(report), kit.id).toEqual({ valid: true, errors: [] });
        expect(report.conclusion.trim().length, kit.id).toBeGreaterThan(10);
      }

      expect(records.batches, kit.id).toHaveLength(kit.batches?.length ?? 0);
      for (const batch of records.batches) expect(validateMaterialBatch(batch), kit.id).toEqual({ valid: true, errors: [] });

      expect(records.notices, kit.id).toHaveLength(1);
      for (const notice of records.notices) {
        expect(validateConstructionNotice(notice), kit.id).toEqual({ valid: true, errors: [] });
        expect(notice.kind).toBe('start');
      }

      expect(records.inspections, kit.id).toHaveLength(kit.remarks?.length ?? 0);
      for (const inspection of records.inspections) {
        expect(['defect', 'input-control'], kit.id).toContain(inspection.kind);
        expect(inspection.status, kit.id).toBe('open');
        expect(inspection.description.trim().length, kit.id).toBeGreaterThan(40);
      }

      const stats = starterKitStats(kit);
      expect(stats.works, kit.id).toBe(kit.works.length);
      expect(stats.scheduleTasks, kit.id).toBe(kit.works.length);
      expect(stats.durationDays, kit.id).toBeGreaterThan(0);
      expect(stats.pprDocuments, kit.id).toBe(2);
      expect(stats.testReports, kit.id).toBe(records.testReports.length);
      expect(stats.kokkPoints, kit.id).toBeGreaterThan(0);
      expect(describeStarterKitResult(kit), kit.id).toContain(`ВОР ${kit.works.length}`);
      expect(starterKitDocumentSummary(kit), kit.id).toContain('протоколы испытаний');
    }
  });

  it('четыре флагманских набора полностью готовы к показу', () => {
    const flagshipIds = ['school-550', 'izhs-gas-house', 'prom-corpus-steel', 'reconstruct-industrial'];
    for (const id of flagshipIds) {
      const kit = getStarterKit(id);
      expect(kit, id).toBeTruthy();
      expect(kit?.showcase, id).toBe(true);
      const stats = starterKitStats(kit!);
      expect(stats.showcase, id).toBe(true);
      expect(stats.testReports, id).toBeGreaterThanOrEqual(3);
      expect(stats.kokkPoints, id).toBeGreaterThan(0);
      const elements = kit!.elements.map((element, index) => ({ id: `el-${index}`, code: element.code, name: element.name }));
      const participants = buildStarterKitParticipants('pr-showcase', kit!.objectName);
      const records = buildStarterKitRecords(kit!, {
        projectId: 'pr-showcase',
        projectCode: kit!.code,
        projectName: kit!.name,
        objectName: kit!.objectName,
        objectAddress: kit!.address,
        today: '2026-06-20',
        elements,
        participants,
      });
      expect(records.acts.every(act => act.workDescription.length > 40), id).toBe(true);
      expect(records.testReports.every(report => validateTestReport(report).valid), id).toBe(true);
      expect(records.inspections.every(inspection => inspection.description.length > 60), id).toBe(true);
      expect(Object.values(records.pprDocuments[0].sections).every(section => section.body.length > 40), id).toBe(true);
      expect(records.kokkInspections.every(kokk => kokk.entries.every(entry => entry.status === 'passed' && entry.actualValue.length > 0)), id).toBe(true);
    }
  });
});

describe('создание проекта из стартового набора', () => {
  it('создаёт проект, структуру и все реестры в локальной базе', async () => {
    const kit = getStarterKit('prom-corpus-steel')!;
    const result = await createStarterKitProject(EMPTY_PROJECT_REGISTRY, kit.id);
    const projectId = result.projectId;

    expect(result.nextRegistry.projects).toHaveLength(1);
    expect(result.nextRegistry.projects[0].code).toBe(kit.code);
    expect(result.nextRegistry.objects.filter(item => item.projectId === projectId)).toHaveLength(1);
    expect(result.nextRegistry.buildings.filter(item => item.projectId === projectId)).toHaveLength(1);
    expect(result.nextRegistry.levels.filter(item => item.projectId === projectId)).toHaveLength(kit.levels.length);
    const elements = result.nextRegistry.elements.filter(item => item.projectId === projectId);
    expect(elements).toHaveLength(kit.elements.length);
    expect(elements.every(element => element.buildingId !== null)).toBe(true);

    expect(await ptoRepository.listWorkItems(projectId)).toHaveLength(kit.works.length);
    expect(await ptoRepository.listSchedule(projectId)).toHaveLength(kit.works.length);
    expect(await ptoRepository.listKokkInspections(projectId)).toHaveLength(kit.kokk.length);
    expect(await ptoRepository.listPprDocs(projectId)).toHaveLength(2);
    expect(await ptoRepository.listActs(projectId)).toHaveLength(kit.acts.length);
    expect(await ptoRepository.listTestReports(projectId)).toHaveLength(starterKitStats(kit).testReports);
    expect(await ptoRepository.listBatches(projectId)).toHaveLength(kit.batches?.length ?? 0);
    expect(await ptoRepository.listNotices(projectId)).toHaveLength(1);
    expect(await ptoRepository.listInspections(projectId)).toHaveLength(kit.remarks?.length ?? 0);
    const participants = await ptoRepository.getParticipantsTemplate(projectId);
    expect(participants?.objectFullName).toBe(kit.objectName);
    expect(result.summary).toContain(kit.name);
    expect(result.summary).toContain(`ВОР ${kit.works.length}`);
  });

  it('повторное создание того же набора получает свободный шифр, а неизвестный набор отклоняется', async () => {
    const kit = getStarterKit('izhs-gas-house')!;
    const first = await createStarterKitProject(EMPTY_PROJECT_REGISTRY, kit.id);
    const second = await createStarterKitProject(first.nextRegistry, kit.id);
    expect(second.nextRegistry.projects).toHaveLength(2);
    expect(second.nextRegistry.projects[1].code).toBe(`${kit.code}-2`);
    expect(second.nextRegistry.projects[1].name).toContain('(2)');
    expect(second.projectId).not.toBe(first.projectId);
    await expect(createStarterKitProject(EMPTY_PROJECT_REGISTRY, 'missing-kit')).rejects.toThrow(/не найден/i);
  });
});
