import { describe, expect, it } from 'vitest';
import {
  NORM_CATALOG,
  NORM_CATALOG_ACTUALITY_DATE,
  filterNormCatalog,
  findNormCatalogEntry,
  formatNormEdition,
  getCurrentNormCatalogEntry,
  getNormCatalogStats,
  isNormEntryEffectiveOn,
  normCatalogEntryToDocument,
  extractNormReferences,
  normKeyFromDesignation,
} from '../src/core/norms/normCatalog';
import {
  SP_EDITION_REGISTRY,
  collectNormEditions,
  collectNormWarnings,
  deriveNormDocumentsFromSteps,
} from '../src/core/calculations/normEditions';
import { assessScopeWarnings } from '../src/core/calculations/reportScope';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { buildCalculationReportHtml } from '../src/core/calculations/calculationReport';

describe('встроенный каталог нормативной базы: актуальные редакции и изменения', () => {
  it('содержит полный перечень СП и ГОСТ приложения без дублей обозначений', () => {
    const stats = getNormCatalogStats();
    expect(stats.total).toBeGreaterThanOrEqual(70);
    expect(stats.sp).toBeGreaterThanOrEqual(55);
    expect(stats.gost).toBeGreaterThanOrEqual(20);
    const designations = NORM_CATALOG.map(item => item.designation);
    expect(new Set(designations).size).toBe(designations.length);
    for (const item of NORM_CATALOG) {
      expect(item.key).toBeTruthy();
      expect(item.title.trim().length).toBeGreaterThan(2);
      expect(item.sourceUrl).toMatch(/^https:\/\//);
      expect(item.effectiveFrom === null || /^\d{4}-\d{2}-\d{2}$/.test(item.effectiveFrom)).toBe(true);
      if (item.status === 'superseded') {
        expect(item.supersededBy || item.notes).toBeTruthy();
      }
    }
  });

  it('фиксирует редакции 2025–2026 годов и замену прежних редакций', () => {
    const sp131New = findNormCatalogEntry('СП 131.13330.2025')!;
    const sp131Old = findNormCatalogEntry('СП 131.13330.2020')!;
    expect(sp131New.status).toBe('active');
    expect(sp131New.effectiveFrom).toBe('2025-09-09');
    expect(sp131New.supersedes).toBe('СП 131.13330.2020');
    expect(sp131Old.status).toBe('superseded');
    expect(sp131Old.effectiveTo).toBe('2025-09-08');
    expect(sp131Old.supersededBy).toBe('СП 131.13330.2025');
    expect(isNormEntryEffectiveOn(sp131Old, '2025-09-08')).toBe(true);
    expect(isNormEntryEffectiveOn(sp131Old, '2025-09-09')).toBe(false);
    expect(isNormEntryEffectiveOn(sp131New, '2025-09-09')).toBe(true);

    expect(findNormCatalogEntry('СП 50.13330.2024')?.status).toBe('active');
    expect(findNormCatalogEntry('СП 50.13330.2012')?.status).toBe('superseded');
    expect(findNormCatalogEntry('СП 42.13330.2026')?.status).toBe('active');
    expect(findNormCatalogEntry('СП 42.13330.2016')?.status).toBe('superseded');
    expect(findNormCatalogEntry('СП 6.13130.2025')?.status).toBe('active');
    expect(findNormCatalogEntry('СП 6.13130.2021')?.status).toBe('superseded');
    expect(findNormCatalogEntry('СП 3.13130.2026')?.status).toBe('active');
    expect(findNormCatalogEntry('СП 3.13130.2009')?.status).toBe('superseded');
    expect(findNormCatalogEntry('ГОСТ Р 21.101-2026')?.status).toBe('active');
    expect(findNormCatalogEntry('ГОСТ Р 21.101-2020')?.status).toBe('superseded');
    expect(findNormCatalogEntry('ГОСТ 7473-2026')?.status).toBe('active');
    expect(findNormCatalogEntry('ГОСТ 7473-2010')?.status).toBe('superseded');
    expect(findNormCatalogEntry('ГОСТ 35087-2024')?.status).toBe('active');
    expect(findNormCatalogEntry('ГОСТ Р 57837-2017')?.status).toBe('superseded');
  });

  it('хранит перечень изменений с датами и приказами, показывает редакцию с учётом изменений', () => {
    const sp20 = findNormCatalogEntry('СП 20.13330.2016')!;
    expect(sp20.amendments).toHaveLength(6);
    expect(sp20.amendments[5].number).toBe('6');
    expect(sp20.amendments[5].date).toBe('2024-09-05');
    expect(sp20.amendments[5].order).toContain('597/пр');
    expect(formatNormEdition(sp20)).toBe('СП 20.13330.2016 (с Изм. № 1, 2, 3, 4, 5, 6)');

    const sp63 = findNormCatalogEntry('СП 63.13330.2018')!;
    expect(sp63.amendments.map(a => a.number)).toEqual(['1', '2']);
    expect(sp63.amendments[1].date).toBe('2021-12-20');
    expect(formatNormEdition(sp63)).toContain('с Изм. № 1, 2');

    const sp70 = findNormCatalogEntry('СП 70.13330.2012')!;
    expect(sp70.amendments.some(a => a.number === '8' && a.date === '2026-06-03')).toBe(true);

    const sp22 = findNormCatalogEntry('СП 22.13330.2016')!;
    expect(sp22.amendments.some(a => a.date === '2026-10-28')).toBe(true);

    const sp4 = findNormCatalogEntry('СП 4.13130.2013')!;
    const future = sp4.amendments.find(a => a.number === '5')!;
    expect(future.effectiveFrom).toBe('2027-01-01');
    expect(formatNormEdition(sp4, '2026-12-25')).not.toContain('№ 5');
    expect(formatNormEdition(sp4, '2027-01-01')).toContain('№ 5');

    const sp433 = findNormCatalogEntry('СП 433.1325800.2019')!;
    expect(sp433.status).toBe('active');
    expect(sp433.amendments[0].number).toBe('1');
    expect(sp433.amendments[0].order).toContain('355/пр');
    expect(sp433.amendments[0].clauses).toContain('6.2.2');
    expect(findNormCatalogEntry('СП 433.1325800.2016')?.status).toBe('superseded');
  });

  it('ищет по номеру и названию, фильтрует по типу, статусу и дате действия', () => {
    const byNumber = filterNormCatalog(NORM_CATALOG, { query: '131.13330', effectiveOn: NORM_CATALOG_ACTUALITY_DATE });
    expect(byNumber.map(i => i.designation)).toEqual(['СП 131.13330.2025']);
    const all131 = filterNormCatalog(NORM_CATALOG, { query: '131 13330' });
    expect(all131.map(i => i.designation)).toEqual(expect.arrayContaining(['СП 131.13330.2025', 'СП 131.13330.2020']));

    const byTitle = filterNormCatalog(NORM_CATALOG, { query: 'Нагрузки и воздействия' });
    expect(byTitle.some(i => i.designation === 'СП 20.13330.2016')).toBe(true);

    const gosts = filterNormCatalog(NORM_CATALOG, { type: 'GOST' });
    expect(gosts.length).toBeGreaterThan(10);
    expect(gosts.every(i => i.type === 'GOST')).toBe(true);

    const superseded = filterNormCatalog(NORM_CATALOG, { status: 'superseded' });
    expect(superseded.every(i => i.status === 'superseded')).toBe(true);
    expect(superseded.length).toBeGreaterThanOrEqual(10);

    const on2025 = filterNormCatalog(NORM_CATALOG, { query: 'СП 131', effectiveOn: '2025-01-01' });
    expect(on2025.map(i => i.designation)).toEqual(['СП 131.13330.2020']);
    const on2026 = filterNormCatalog(NORM_CATALOG, { query: 'СП 131', effectiveOn: '2026-12-25' });
    expect(on2026.map(i => i.designation)).toEqual(['СП 131.13330.2025']);
  });

  it('нормализует обозначения и извлекает ссылки СП и ГОСТ с годами редакций', () => {
    expect(normKeyFromDesignation('СП 63.13330.2018')).toBe('СП 63.13330');
    expect(normKeyFromDesignation('СП 2.13130.2020')).toBe('СП 2.13130');
    expect(normKeyFromDesignation('СП 433.1325800.2019')).toBe('СП 433.1325800');
    expect(normKeyFromDesignation('ГОСТ Р 21.101-2026')).toBe('ГОСТ Р 21.101');
    expect(normKeyFromDesignation('ГОСТ 34028-2016')).toBe('ГОСТ 34028');

    const refs = extractNormReferences('СП 131.13330.2020 п. 7.1; СП 63.13330; ГОСТ 7473-2010; ГОСТ Р 21.101-2026');
    expect(refs).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'СП 131.13330', year: '2020', designation: 'СП 131.13330.2020' }),
      expect.objectContaining({ key: 'СП 63.13330', year: null }),
      expect.objectContaining({ key: 'ГОСТ 7473', year: '2010', designation: 'ГОСТ 7473-2010' }),
      expect.objectContaining({ key: 'ГОСТ Р 21.101', year: '2026', designation: 'ГОСТ Р 21.101-2026' }),
    ]));
    expect(getCurrentNormCatalogEntry('СП 433.1325800')?.designation).toBe('СП 433.1325800.2019');
  });

  it('преобразует запись каталога в документ реестра с признаком встроенного', () => {
    const doc = normCatalogEntryToDocument(findNormCatalogEntry('СП 63.13330.2018')!);
    expect(doc.builtIn).toBe(true);
    expect(doc.verification).toBe('verified');
    expect(doc.edition).toContain('СП 63.13330.2018');
    expect(doc.edition).toContain('Изм. № 1, 2');
    expect(doc.amendments).toContain('717/пр');
    expect(doc.amendments).toContain('965/пр');
    expect(doc.amendmentsList?.map(a => a.number)).toEqual(['1', '2']);
    expect(doc.copyVerifiedAt).toBe(NORM_CATALOG_ACTUALITY_DATE);
    expect(doc.status).toBe('active');
  });
});

describe('редакции в расчётах и предупреждение о заменённых документах', () => {
  it('выводит действующие редакции с изменениями в перечне норм расчёта', async () => {
    const rec = await createFieldCalculationRecord({
      projectId: 'p-1',
      moduleId: 'test-norms',
      title: 'Проверка норм',
      inputs: [],
      results: [],
      steps: [
        { stepTitle: 'Прочность', formula: 'M / W', result: 'ok', clauseRef: 'СП 63.13330 п. 8.1.8' },
        { stepTitle: 'Устойчивость', formula: 'N / (φ A R)', result: 'ok', clauseRef: 'СП 16.13330.2017 п. 7.1.3' },
      ],
    });
    const editions = collectNormEditions(rec.task);
    const sp63 = editions.find(e => e.designation === 'СП 63.13330')!;
    expect(sp63.edition).toContain('СП 63.13330.2018');
    expect(sp63.edition).toContain('Изм. № 1, 2');
    expect(sp63.statusCode).toBe('active');
    expect(sp63.status).toContain('каталог');
    const sp16 = editions.find(e => e.designation === 'СП 16.13330')!;
    expect(sp16.edition).toContain('Изм. № 1, 2, 3, 4, 5, 6');
    expect(assessScopeWarnings(rec.task)).toEqual([]);
  });

  it('предупреждает о заменённой редакции в границах применимости и в отчёте', async () => {
    const rec = await createFieldCalculationRecord({
      projectId: 'p-1',
      moduleId: 'test-norms-old',
      title: 'Теплотехника по старой редакции',
      inputs: [],
      results: [],
      steps: [
        { stepTitle: 'ГСОП', formula: 'ГСОП = (tв − tот)·zот', result: '4383', clauseRef: 'СП 131.13330.2020 п. 7.1' },
        { stepTitle: 'Сортамент', formula: 'W', result: 'ok', clauseRef: 'ГОСТ Р 57837-2017' },
      ],
    });
    const editions = collectNormEditions(rec.task);
    const sp131 = editions.find(e => e.designation === 'СП 131.13330')!;
    expect(sp131.statusCode).toBe('superseded');
    expect(sp131.status).toContain('СП 131.13330.2025');
    expect(sp131.warning).toContain('СП 131.13330.2025');
    const gost = editions.find(e => e.designation === 'ГОСТ Р 57837')!;
    expect(gost.status).toContain('ГОСТ 35087-2024');

    const warnings = collectNormWarnings(rec.task);
    expect(warnings.some(w => w.includes('СП 131.13330.2020') && w.includes('СП 131.13330.2025'))).toBe(true);
    expect(warnings.some(w => w.includes('ГОСТ Р 57837-2017') && w.includes('ГОСТ 35087-2024'))).toBe(true);

    const scopeWarnings = assessScopeWarnings(rec.task);
    expect(scopeWarnings.some(w => w.includes('СП 131.13330.2020'))).toBe(true);

    const html = buildCalculationReportHtml(rec.task, [rec.revision], { projectName: 'Тест' });
    expect(html).toContain('СП 131.13330.2025');
    expect(html).toContain('заменён');
    expect(html).toContain('Границы применимости');
  });

  it('сохраняет в снимке фактически применённую редакцию из ссылки шага', () => {
    const derived = deriveNormDocumentsFromSteps([
      { stepTitle: 'Шаг', formula: 'f', result: 'r', clauseRef: 'СП 50.13330.2012 п. 5.1; СП 63.13330 п. 8.1.8; ГОСТ 34028-2016' },
    ]);
    const sp50 = derived.find(d => d.designation === 'СП 50.13330')!;
    expect(sp50.edition).toBe('СП 50.13330.2012');
    const sp63 = derived.find(d => d.designation === 'СП 63.13330')!;
    expect(sp63.edition).toContain('Изм. № 1, 2');
    expect(derived.some(d => d.designation === 'ГОСТ 34028')).toBe(true);
  });

  it('строит справочник редакций СП из каталога', () => {
    expect(SP_EDITION_REGISTRY['СП 131.13330'].edition).toBe('СП 131.13330.2025');
    expect(SP_EDITION_REGISTRY['СП 50.13330'].edition).toBe('СП 50.13330.2024');
    expect(SP_EDITION_REGISTRY['СП 433.1325800'].designation).toBe('СП 433.1325800.2019');
    expect(SP_EDITION_REGISTRY['СП 42.13330'].designation).toBe('СП 42.13330.2026');
    expect(SP_EDITION_REGISTRY['СП 20.13330'].edition).toContain('с Изм. № 1, 2, 3, 4, 5, 6');
  });
});
