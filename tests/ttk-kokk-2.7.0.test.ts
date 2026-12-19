import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildAosrDraftFromKokk,
  buildInspectionsFromKokkDefects,
  BUILTIN_TTK_TEMPLATES,
  createKokkFromTemplate,
  summarizeKokkInspection,
  type CustomTtkTemplate,
} from '../src/core/pto/ttkKokk';
import { buildKokkPrintHtml, buildKokkReportDocx } from '../src/core/pto/ttkKokkExport';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import type { ProjectRegistry } from '../src/core/projects/model';

afterEach(async () => {
  await database.delete({ disableAutoOpen: false });
});

describe('version 2.7.0 TTK + KOKK operational quality control suite', () => {
  it('ships at least 14 complete TTK templates covering all site stages with unique IDs and three-stage checks', () => {
    expect(BUILTIN_TTK_TEMPLATES.length).toBeGreaterThanOrEqual(14);
    const ids = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.id));
    const codes = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.code));
    expect(ids.size).toBe(BUILTIN_TTK_TEMPLATES.length);
    expect(codes.size).toBe(BUILTIN_TTK_TEMPLATES.length);

    for (const tpl of BUILTIN_TTK_TEMPLATES) {
      expect(tpl.operations.length).toBeGreaterThanOrEqual(3);
      expect(tpl.safetyRules.length).toBeGreaterThanOrEqual(1);
      expect(tpl.checks.length).toBeGreaterThanOrEqual(4);
      expect(tpl.checks.some(c => c.stage === 'incoming')).toBe(true);
      expect(tpl.checks.some(c => c.stage === 'acceptance')).toBe(true);
    }
  });

  it('tracks KOKK field measurements, emits defect inspections, and generates Smart AOSR drafts', async () => {
    const tpl = BUILTIN_TTK_TEMPLATES.find(t => t.id === 'ttk-05-rebar')!;
    const kokk = createKokkFromTemplate({
      template: tpl,
      projectId: 'p-ttk',
      elementId: 'el-1',
      locationAxis: 'Этаж 3 · Оси А–В / 1–4',
      masterName: 'Петров П.П.',
      techSupervisionName: 'Иванов И.И.',
    });

    // Mark entry 0 passed, entry 3 defect, rest passed
    kokk.entries = kokk.entries.map((e, idx) =>
      idx === 3
        ? { ...e, actualValue: '15', status: 'defect', comment: 'Не хватает фиксаторов по краю' }
        : { ...e, actualValue: idx === 1 ? '200' : 'OK', status: 'passed' },
    );

    const stats1 = summarizeKokkInspection(kokk);
    expect(stats1.defects).toBe(1);
    expect(stats1.readyForAosr).toBe(false);

    const defectRecords = buildInspectionsFromKokkDefects(kokk);
    expect(defectRecords).toHaveLength(1);
    expect(defectRecords[0].title).toContain(tpl.code);
    expect(defectRecords[0].locationAxis).toBe('Этаж 3 · Оси А–В / 1–4');

    // Fix the defect -> ready for AOSR
    kokk.entries[3] = { ...kokk.entries[3], actualValue: '25', status: 'fixed' };
    const stats2 = summarizeKokkInspection(kokk);
    expect(stats2.defects).toBe(0);
    expect(stats2.readyForAosr).toBe(true);
    expect(stats2.completionPct).toBe(100);

    const draft = buildAosrDraftFromKokk({
      kokk,
      batches: [
        {
          id: 'b-1',
          projectId: 'p-ttk',
          elementId: 'el-1',
          materialName: 'Арматура Ø16 А500С',
          supplier: 'МеталлТорг',
          batchNumber: 'П-88',
          invoiceRef: 'Серт. № 14',
          deliveryDate: '2026-12-14',
          quantity: 4.5,
          unitLabel: 'т',
          strength7dMPa: null,
          strength28dMPa: null,
          targetClass: 'А500С',
          status: 'accepted',
          note: '',
          createdAt: '2026-12-14T09:00:00Z',
          updatedAt: '2026-12-14T09:00:00Z',
          revision: 1,
        },
      ],
    });
    expect(draft.sourceLabel).toContain('ТТК-05');
    expect(draft.workDescription).toContain('ТТК-05');
    expect(draft.materialsAndCerts).toContain('Арматура Ø16 А500С');
    expect(draft.testingAndSurveys).toContain('ТТК-05');

    const docxBlob = buildKokkReportDocx({ kokk, template: tpl, projectName: 'ЖК Южный' });
    expect(docxBlob.size).toBeGreaterThan(1500);
    const html = buildKokkPrintHtml({ kokk, template: tpl, projectName: 'ЖК Южный' });
    expect(html).toContain('ТТК-05');
    expect(html).toContain('Петров П.П.');
  });

  it('persists custom TTK templates and KOKK inspections in IndexedDB v18 and round-trips through ZIP backup', async () => {
    const now = '2026-12-15T12:00:00.000Z';
    const registry: ProjectRegistry = {
      projects: [{ id: 'p-ttk', code: 'ТТК-1', name: 'Объект ТТК', description: '', status: 'active', defaultUnitSystem: 'metric', createdAt: now, updatedAt: now }],
      objects: [],
      buildings: [],
      levels: [],
      elements: [],
    };
    await database.projects.bulkPut(registry.projects);

    const customTpl: CustomTtkTemplate = {
      ...BUILTIN_TTK_TEMPLATES[0],
      id: 'custom-ttk-1',
      code: 'ТТК-01-П',
      title: 'Своя ТТК котлована',
      projectId: 'p-ttk',
      baseTemplateId: BUILTIN_TTK_TEMPLATES[0].id,
      approvedBy: 'ГИП Сидоров',
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    const kokk = createKokkFromTemplate({
      template: customTpl,
      projectId: 'p-ttk',
      elementId: null,
      locationAxis: 'Котлован блок Б',
      masterName: 'Мастер К.',
    });

    await ptoRepository.saveTtkTemplate(customTpl);
    await ptoRepository.saveKokkInspection(kokk);

    const loadedTpls = await ptoRepository.listTtkTemplates('p-ttk');
    const loadedKokks = await ptoRepository.listKokkInspections('p-ttk');
    expect(loadedTpls).toHaveLength(1);
    expect(loadedKokks).toHaveLength(1);

    const zipBlob = await createBackup(registry);
    const restored = await readBackup(zipBlob);
    expect(restored.ttkTemplates).toHaveLength(1);
    expect(restored.ttkTemplates[0].code).toBe('ТТК-01-П');
    expect(restored.kokkInspections).toHaveLength(1);
    expect(restored.kokkInspections[0].locationAxis).toBe('Котлован блок Б');
  });
});
