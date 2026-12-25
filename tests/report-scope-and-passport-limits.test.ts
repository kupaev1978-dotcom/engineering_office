import { describe, expect, it } from 'vitest';
import { createFieldCalculationRecord } from '../src/core/field/calculationSnapshot';
import { collectNormEditions } from '../src/core/calculations/normEditions';
import { assessScopeWarnings, findVerificationBenchmarks } from '../src/core/calculations/reportScope';
import { buildCalculationReportDocx, buildCalculationReportHtml } from '../src/core/calculations/calculationReport';
import { buildCalculationDocx } from '../src/core/calculations/calculationExport';
import { markCalculationVerification } from '../src/core/calculations/operations';
import type { CalculationTask } from '../src/core/calculations/model';
import type { ConstructionElement } from '../src/core/projects/model';
import { buildElementPassport, buildElementPassportPrintHtml } from '../src/core/pto/elementPassport';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-25T00:00:00.000Z';
const projectId = 'p-1';

const column: ConstructionElement = {
  id: 'el-1', projectId, buildingId: 'b1', levelId: null,
  code: 'К-1', name: 'Колонна К-1', elementType: 'column', source: 'manual', revision: 1,
  createdAt: ts, updatedAt: ts,
};

describe('границы применимости, редакции СП и верификационные эталоны в отчётах и паспорте', () => {
  it('выводит редакции СП из пунктов шагов и сохраняет их в снимке', async () => {
    const rec = await createFieldCalculationRecord({
      projectId,
      moduleId: 'norm-footing',
      title: 'СП 22 Фундамент',
      inputs: [{ key: 'N', label: 'Нагрузка N', value: 600, unitId: 'kN' }],
      results: [{ key: 'passes', label: 'Проходит', value: true }],
      steps: [
        {
          stepTitle: 'Краевое давление под подошвой',
          formula: 'p_max = N_tot / A + |Mx| / Wx',
          result: '217.5 кПа',
          clauseRef: 'СП 22.13330 п. 5.6.27',
        },
        {
          stepTitle: 'Сопротивление грунта по формуле (5.7)',
          formula: 'R = f(φ, c, γ)',
          result: '320 кПа',
          clauseRef: 'СП 22.13330.2016 п. 5.6.25; СП 24.13330 п. 7.2',
        },
      ],
    });
    const editions = collectNormEditions(rec.task);
    const sp22 = editions.find(e => e.designation === 'СП 22.13330');
    expect(sp22).toBeTruthy();
    expect(sp22?.edition).toContain('СП 22.13330.2016');
    expect(sp22?.clauses.join(' ')).toContain('п. 5.6.27');
    expect(editions.some(e => e.designation === 'СП 24.13330' && e.edition.includes('2021'))).toBe(true);
    expect(rec.task.currentSnapshot?.normativeDocuments.some(d => d.designation === 'СП 22.13330')).toBe(true);
  });

  it('предупреждает о выходе за область применимости: сейсмика и огнестойкость', async () => {
    const tall = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-seismic-sp14',
      title: 'СП 14 Сейсмика · 20 этажей',
      inputs: [
        { key: 'floors', label: 'Число этажей', value: 20 },
        { key: 'floorHeight', label: 'Высота этажа h, м', value: 3, unitId: 'm' },
      ],
      results: [
        { key: 'T1', label: 'Период основного тона T₁', value: 2.3, unitId: 's' },
      ],
    });
    const warnings = assessScopeWarnings(tall.task);
    expect(warnings.some(w => w.includes('Вне области применимости'))).toBe(true);
    expect(warnings.some(w => w.includes('T₁ = 2.30 с'))).toBe(true);

    const normal = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-seismic-sp14',
      title: 'СП 14 Сейсмика · 9 этажей',
      inputs: [
        { key: 'floors', label: 'Число этажей', value: 9 },
        { key: 'floorHeight', label: 'Высота этажа h, м', value: 3, unitId: 'm' },
      ],
      results: [{ key: 'T1', label: 'Период основного тона T₁', value: 0.9, unitId: 's' }],
    });
    expect(assessScopeWarnings(normal.task)).toEqual([]);

    const overTable = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-fire-resistance',
      title: 'СП 2.13130 Огнестойкость плиты',
      inputs: [
        { key: 'thickness', label: 'Толщина плиты h, мм', value: 250, unitId: 'mm' },
        { key: 'axis', label: 'Расстояние до оси арматуры a, мм', value: 60, unitId: 'mm' },
      ],
      results: [{ key: 'passes', label: 'Огнестойкость обеспечена', value: true }],
    });
    expect(assessScopeWarnings(overTable.task).some(w => w.includes('табличный диапазон СП 468'))).toBe(true);

    const rcInTable = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-fire-resistance',
      title: 'СП 2.13130 Огнестойкость плиты',
      inputs: [
        { key: 'thickness', label: 'Толщина плиты h, мм', value: 120, unitId: 'mm' },
        { key: 'axis', label: 'Расстояние до оси арматуры a, мм', value: 30, unitId: 'mm' },
      ],
      results: [{ key: 'passes', label: 'Огнестойкость обеспечена', value: true }],
    });
    expect(assessScopeWarnings(rcInTable.task)).toEqual([]);

    const thickSteel = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-fire-resistance',
      title: 'СП 2.13130 Огнестойкость стали',
      inputs: [
        { key: 'area', label: 'Площадь сечения металла A, см²', value: 100, unitId: 'cm2' },
        { key: 'perimeter', label: 'Периметр обогрева P_обогр, см', value: 20, unitId: 'cm' },
      ],
      results: [{ key: 'passes', label: 'Огнестойкость обеспечена', value: true }],
    });
    expect(assessScopeWarnings(thickSteel.task).some(w => w.includes('t_пр'))).toBe(true);
  });

  it('привязывает верификационные эталоны к расчётному модулю и показывает их статус', async () => {
    const beam = await createFieldCalculationRecord({
      projectId,
      moduleId: 'beam-bending',
      title: 'Расчёт балки Б-1',
      inputs: [{ key: 'L', label: 'Пролёт', value: 6, unitId: 'm' }],
      results: [{ key: 'M', label: 'Момент', value: 54, unitId: 'kN_m' }],
    });
    const beamBenchmarks = findVerificationBenchmarks(beam.task);
    expect(beamBenchmarks.map(b => b.id)).toEqual(expect.arrayContaining(['BM-01', 'BM-02']));
    expect(beamBenchmarks.every(b => b.passed)).toBe(true);

    const frame = await createFieldCalculationRecord({
      projectId,
      moduleId: 'frame-2d',
      title: '2D рама · Ригель',
      inputs: [],
      results: [],
    });
    expect(findVerificationBenchmarks(frame.task).map(b => b.id)).toEqual(expect.arrayContaining(['FR-01', 'FR-02']));

    const steel = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-steel-buckling',
      title: 'СП 16 Устойчивость стойки',
      inputs: [],
      results: [],
    });
    expect(findVerificationBenchmarks(steel.task).map(b => b.id)).toEqual(['ST-01', 'ST-02']);

    const generic = await createFieldCalculationRecord({
      projectId,
      moduleId: 'field-concrete',
      title: 'Бетон на плиту',
      inputs: [],
      results: [],
    });
    expect(findVerificationBenchmarks(generic.task)).toEqual([]);
  });

  it('включает статус, редакции СП, границы применимости и эталон в отчёты Word и HTML', async () => {
    const rec = await createFieldCalculationRecord({
      projectId,
      moduleId: 'designer-seismic-sp14',
      title: 'СП 14 Сейсмика · 20 этажей',
      inputs: [
        { key: 'floors', label: 'Число этажей', value: 20 },
        { key: 'floorHeight', label: 'Высота этажа h, м', value: 3, unitId: 'm' },
      ],
      results: [{ key: 'T1', label: 'Период основного тона T₁', value: 2.3, unitId: 's' }],
      steps: [
        {
          stepTitle: 'Период основного тона',
          formula: 'T₁ = c_T·n',
          result: 'T₁ = 2,0 с',
          clauseRef: 'СП 14.13330 п. 5.4',
        },
      ],
      warnings: ['Расчёт оценочный и упрощённый: метод эквивалентной статической нагрузки по первому тону.'],
    });

    const html = buildCalculationReportHtml(rec.task, [rec.revision], { projectName: 'Тест' });
    expect(html).toContain('Предварительный расчёт');
    expect(html).toContain('Границы применимости и верификация');
    expect(html).toContain('Вне области применимости');
    expect(html).toContain('СП 14.13330.2018');
    expect(html).toContain('Допущения и оценочный характер методики');
    expect(html).toContain('Верификационный эталон');
    expect(html).toContain('предварительного расчёта');

    const docx = readZip(new Uint8Array(await buildCalculationReportDocx(rec.task, [rec.revision], { projectName: 'Тест' }).arrayBuffer()));
    const xml = utf8.decode(docx.get('word/document.xml')!);
    expect(xml).toContain('Статус расчёта (предварительный / сверен с РД)');
    expect(xml).toContain('Нормативные документы и редакции СП');
    expect(xml).toContain('СП 14.13330.2018');
    expect(xml).toContain('Границы применимости и верификация');
    expect(xml).toContain('Вне области применимости');

    const verified = markCalculationVerification(rec.task, {
      state: 'verified-rd', rdCode: 'КЖ-03 л. 12', verifiedBy: 'Петров С.А.',
    });
    const verifiedHtml = buildCalculationReportHtml(verified, [rec.revision], { projectName: 'Тест' });
    expect(verifiedHtml).toContain('Сверен с РД');
    expect(verifiedHtml).toContain('Расчёт сверен с рабочей документацией');
    const verifiedDocx = readZip(new Uint8Array(await buildCalculationReportDocx(verified, [rec.revision], { projectName: 'Тест' }).arrayBuffer()));
    const verifiedXml = utf8.decode(verifiedDocx.get('word/document.xml')!);
    expect(verifiedXml).toContain('Сверен с РД');
    expect(verifiedXml).toContain('КЖ-03 л. 12');

    const exportDocx = readZip(new Uint8Array(await buildCalculationDocx(verified, 'Тест', [rec.revision]).arrayBuffer()));
    const exportXml = utf8.decode(exportDocx.get('word/document.xml')!);
    expect(exportXml).toContain('Границы применимости и верификация');
    expect(exportXml).toContain('СП 14.13330.2018');
    expect(exportXml).toContain('Сверен с РД');
  });

  it('добавляет статус проверок, невыполненные проверки, редакции СП и эталоны в паспорт элемента', async () => {
    const seismic = await createFieldCalculationRecord({
      projectId,
      elementId: 'el-1',
      workspace: 'constructor',
      moduleId: 'designer-seismic-sp14',
      title: 'СП 14 Сейсмика · 20 этажей',
      inputs: [
        { key: 'floors', label: 'Число этажей', value: 20 },
        { key: 'floorHeight', label: 'Высота этажа h, м', value: 3, unitId: 'm' },
      ],
      results: [
        { key: 'T1', label: 'Период основного тона T₁', value: 2.3, unitId: 's' },
        { key: 'passes', label: 'Проходит', value: true },
      ],
      steps: [{ stepTitle: 'Период', formula: 'T₁ = c_T·n', result: '2,0 с', clauseRef: 'СП 14.13330 п. 5.4' }],
    });
    const steel = await createFieldCalculationRecord({
      projectId,
      elementId: 'el-1',
      workspace: 'constructor',
      moduleId: 'designer-steel-buckling',
      title: 'СП 16 Устойчивость стойки',
      inputs: [{ key: 'N', label: 'Сжимающая сила N, кН', value: 400, unitId: 'kN' }],
      results: [
        { key: 'util', label: 'Использование', value: 0.8 },
        { key: 'passes', label: 'Устойчивость обеспечена', value: true },
      ],
      steps: [{ stepTitle: 'Гибкость', formula: 'λ = l_ef/i', result: '120', clauseRef: 'СП 16.13330 п. 7.1.3' }],
    });
    const steelVerified: CalculationTask = markCalculationVerification(steel.task, {
      state: 'verified-rd', rdCode: 'КМ-1', verifiedBy: 'Иванов',
    });

    const passport = buildElementPassport({
      element: column,
      checks: [seismic.task, steelVerified],
      today: '2026-12-25',
      generatedAt: '2026-12-25T09:00:00.000Z',
    });

    expect(passport.summary.checksVerifiedRd).toBe(1);
    expect(passport.summary.checksPreliminary).toBe(1);
    expect(passport.summary.missingChecks).toEqual(expect.arrayContaining([
      'Проверка прочности (сечение, изгиб, срез)',
      'Проверка огнестойкости',
      'Проверка анкеров и узлов',
    ]));
    expect(passport.normEditions.map(e => e.designation)).toEqual(expect.arrayContaining(['СП 14.13330', 'СП 16.13330']));
    expect(passport.summary.scopeWarnings.some(w => w.message.includes('Вне области применимости'))).toBe(true);

    const steelCheck = passport.checks.find(c => c.id === steelVerified.id)!;
    expect(steelCheck.verificationState).toBe('verified-rd');
    expect(steelCheck.verificationLabel).toBe('Сверен с РД');
    expect(steelCheck.benchmarks.map(b => b.id)).toEqual(['ST-01', 'ST-02']);
    expect(steelCheck.benchmarks.every(b => b.passed)).toBe(true);
    expect(steelCheck.scopeWarnings).toEqual([]);

    const html = buildElementPassportPrintHtml({ projectName: 'ЖК Южный', passport, dateLabel: '25.12.2026' });
    expect(html).toContain('Статус проверок: сверено с РД / предварительных');
    expect(html).toContain('Сверен с РД');
    expect(html).toContain('Проверка огнестойкости');
    expect(html).toContain('Нормативные документы и редакции СП');
    expect(html).toContain('СП 14.13330.2018');
    expect(html).toContain('Границы применимости и верификационные эталоны');
    expect(html).toContain('Выход за область применимости');
    expect(html).toContain('ST-01');
  });
});
