import { describe, expect, it } from 'vitest';
import {
  PPR_SECTIONS,
  buildPprDocx,
  buildPprPrintHtml,
  buildQualityControlProgram,
  calculateMachinesMovement,
  calculateMaterialsArrival,
  calculateWorkforceMovement,
  createPprDocument,
  enabledPprSections,
  parseCrewSize,
  validatePprDocument,
  type PprExportData,
} from '../src/core/pto/ppr';
import { BUILTIN_TTK_TEMPLATES } from '../src/core/pto/ttkKokk';
import { buildTtkCardDocx, buildTtkCardPrintHtml } from '../src/core/pto/ttkKokkExport';
import type { WorkScheduleTask, WorkVolumeItem } from '../src/core/pto/model';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-10T00:00:00.000Z';

/** Текст так, как он оказывается в XML документа Word (спецсимволы экранируются). */
const xmlText = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function task(over: Partial<WorkScheduleTask>): WorkScheduleTask {
  return {
    id: 't1',
    projectId: 'p-1',
    workItemId: 'w1',
    elementId: null,
    title: 'Бетонирование плиты',
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    progressPercent: 0,
    laborManHours: 96,
    machineHours: 24,
    assignedCrew: 'Звено бетонщиков (4 чел.)',
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
    ...over,
  };
}

const workItem: WorkVolumeItem = {
  id: 'w1',
  projectId: 'p-1',
  elementId: null,
  code: 'ВОР-1',
  name: 'Бетонирование плиты перекрытия',
  unitLabel: 'м³',
  plannedQuantity: 12,
  completedQuantity: 0,
  normativeMaterialQty: 12,
  actualMaterialQty: 0,
  unitRateCost: 8000,
  sourceSolidId: null,
  sourceSolidRevision: null,
  note: '',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
};

const tasks: WorkScheduleTask[] = [
  task({}),
  task({
    id: 't2',
    workItemId: 'w2',
    title: 'Опалубка перекрытия',
    startDate: '2026-12-02',
    endDate: '2026-12-04',
    laborManHours: 144,
    machineHours: 0,
    assignedCrew: 'Плотники',
  }),
];

describe('ППР по СП 48.13330: разделы, графики по дням, ПК и ТТК', () => {
  it('содержит 14 общих разделов ППР с уникальными идентификаторами', () => {
    expect(PPR_SECTIONS).toHaveLength(14);
    expect(new Set(PPR_SECTIONS.map(s => s.id)).size).toBe(14);
    expect(PPR_SECTIONS.map(s => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(PPR_SECTIONS.find(s => s.id === 'workers')?.title).toBe('График движения рабочих');
    expect(PPR_SECTIONS.find(s => s.id === 'materials')?.title).toBe('График поступления материалов и конструкций');
    expect(PPR_SECTIONS.find(s => s.id === 'quality')?.title).toBe('Программа контроля качества (ПК)');
  });

  it('разбирает численность бригады из строки состава звена', () => {
    expect(parseCrewSize('Звено бетонщиков (4 чел.)')).toBe(4);
    expect(parseCrewSize('Монтажники 12 чел')).toBe(12);
    expect(parseCrewSize('Плотники')).toBe(0);
    expect(parseCrewSize('')).toBe(0);
  });

  it('строит график движения рабочих по дням: пик, средняя численность и состав работ', () => {
    const res = calculateWorkforceMovement({ tasks });
    expect(res.rows).toHaveLength(4);
    // 01.12: 4 чел. (звено); 02.12–03.12: 4 + 6 (Т_чел/(Д·t_см) = 144/(3·8)) = 10; 04.12: 6
    expect(res.rows.map(r => [r.date, r.workers])).toEqual([
      ['2026-12-01', 4],
      ['2026-12-02', 10],
      ['2026-12-03', 10],
      ['2026-12-04', 6],
    ]);
    expect(res.peakWorkers).toBe(10);
    expect(res.peakDate).toBe('2026-12-02');
    expect(res.totalManHours).toBeCloseTo(240, 6);
    expect(res.spanDays).toBe(4);
    expect(res.averageWorkers).toBeCloseTo(7.5, 6);
    expect(res.rows[1].crews.map(c => c.workers)).toEqual([4, 6]);
    expect(res.warnings.some(w => w.includes('Пик рабочих 10 чел.'))).toBe(true);
    expect(res.warnings.some(w => w.includes('оценочно'))).toBe(true);
  });

  it('исключает задачи без сроков и предупреждает о них', () => {
    const res = calculateWorkforceMovement({ tasks: [task({ startDate: '', endDate: '' })] });
    expect(res.rows).toHaveLength(0);
    expect(res.peakWorkers).toBe(0);
    expect(res.warnings.some(w => w.includes('Не вошли в график движения рабочих'))).toBe(true);
    const empty = calculateWorkforceMovement({ tasks: [] });
    expect(empty.warnings.some(w => w.includes('Календарный график пуст'))).toBe(true);
  });

  it('строит график работы машин и механизмов по дням', () => {
    const res = calculateMachinesMovement({ tasks });
    // 24 маш.-ч на 3 дня = 8 маш.-ч/день → 1 машина в смену 8 ч
    expect(res.rows.map(r => [r.date, r.machineHours, r.machines])).toEqual([
      ['2026-12-01', 8, 1],
      ['2026-12-02', 8, 1],
      ['2026-12-03', 8, 1],
    ]);
    expect(res.peakMachines).toBe(1);
    expect(res.totalMachineHours).toBeCloseTo(24, 6);
    const none = calculateMachinesMovement({ tasks: [task({ machineHours: 0 })] });
    expect(none.rows).toHaveLength(0);
    expect(none.warnings.some(w => w.includes('машиночасы'))).toBe(true);
  });

  it('строит график поступления материалов и конструкций по дням из ВОР', () => {
    const res = calculateMaterialsArrival({ tasks, workItems: [workItem] });
    // 12 м³ на 3 дня задачи = 4 м³/день (задача t2 без позиции ВОР пропущена)
    expect(res.rows.map(r => [r.date, r.code, r.qty])).toEqual([
      ['2026-12-01', 'ВОР-1', 4],
      ['2026-12-02', 'ВОР-1', 4],
      ['2026-12-03', 'ВОР-1', 4],
    ]);
    expect(res.totals).toHaveLength(1);
    expect(res.totals[0].totalQty).toBeCloseTo(12, 6);
    expect(res.totalQuantity).toBeCloseTo(12, 6);
    expect(res.spanDays).toBe(3);
    expect(res.warnings.some(w => w.includes('без привязки к ВОР'))).toBe(true);

    const unlinked = calculateMaterialsArrival({ tasks: [task({ workItemId: null })], workItems: [workItem] });
    expect(unlinked.rows).toHaveLength(0);
    expect(unlinked.warnings.some(w => w.includes('не построен'))).toBe(true);
  });

  it('собирает программу контроля качества из ТТК, лаборатории и геодезии', () => {
    const tpl = BUILTIN_TTK_TEMPLATES.find(t => t.checks.length > 0)!;
    const program = buildQualityControlProgram({ templates: [tpl] });
    expect(program.rows).toHaveLength(tpl.checks.length);
    expect(program.rows.every(r => r.templateCode === tpl.code && r.normRef === tpl.normRef)).toBe(true);
    expect(program.rows.every(r => ['incoming', 'operational', 'acceptance'].includes(r.kind))).toBe(true);
    const kinds = program.rows.map(r => r.kind);
    expect(program.countByKind.incoming).toBe(kinds.filter(k => k === 'incoming').length);
    expect(program.countByKind.operational).toBe(kinds.filter(k => k === 'operational').length);
    expect(program.countByKind.acceptance).toBe(kinds.filter(k => k === 'acceptance').length);
    expect(program.rows[0].actForm.length).toBeGreaterThan(0);

    const full = buildQualityControlProgram({ templates: [tpl], hasBatches: true, hasGeodetic: true, hasPourLogs: true });
    expect(full.rows).toHaveLength(tpl.checks.length + 2);
    expect(full.countByKind.lab).toBe(1);
    expect(full.countByKind.geodetic).toBe(1);
    expect(full.rows.some(r => r.kindLabel === 'Лабораторный контроль')).toBe(true);
    expect(full.rows.some(r => r.kindLabel === 'Геодезический контроль')).toBe(true);
    expect(full.rows.find(r => r.id === 'lab-beton')?.normRef).toContain('ГОСТ 18105');

    const empty = buildQualityControlProgram({ templates: [] });
    expect(empty.rows).toHaveLength(0);
    expect(empty.warnings.some(w => w.includes('ТТК не выбраны'))).toBe(true);
  });

  it('создаёт общий ППР и ППР на отдельный вид работ по ТТК с предзаполнением разделов', () => {
    const general = createPprDocument({ projectId: 'p-1', kind: 'general' });
    expect(general.title).toBe('ППР на объект');
    expect(general.sections.ttk.body).toBe('');
    expect(enabledPprSections(general)).toHaveLength(14);
    expect(validatePprDocument(general).valid).toBe(true);

    const tpl = BUILTIN_TTK_TEMPLATES.find(t => t.checks.length > 0)!;
    const workKind = createPprDocument({ projectId: 'p-1', kind: 'work-kind', template: tpl });
    expect(workKind.title).toBe(`ППР: ${tpl.title}`);
    expect(workKind.workKindName).toBe(tpl.title);
    expect(workKind.ttkTemplateIds).toEqual([tpl.id]);
    expect(workKind.sections.characteristics.body).toContain(tpl.scopeConditions);
    expect(workKind.sections.ttk.body).toContain(tpl.operations[0]);
    expect(workKind.sections.safety.body).toContain(tpl.safetyRules[0]);
    expect(workKind.sections.acknowledgement.body).toContain(tpl.crewAndTools);
    expect(validatePprDocument(workKind).valid).toBe(true);
  });

  it('проверяет обязательные поля ППР', () => {
    const doc = createPprDocument({ projectId: 'p-1', kind: 'general' });
    expect(validatePprDocument({ ...doc, title: '  ' }).errors.some(e => e.includes('Укажите название ППР'))).toBe(true);
    const disabled = { ...doc, sections: { ...doc.sections } };
    for (const s of PPR_SECTIONS) disabled.sections[s.id] = { enabled: false, body: '' };
    expect(validatePprDocument(disabled).errors.some(e => e.includes('Включите хотя бы один раздел ППР'))).toBe(true);
    const workKind = createPprDocument({ projectId: 'p-1', kind: 'work-kind' });
    expect(validatePprDocument(workKind).errors.some(e => e.includes('Для ППР на вид работ'))).toBe(true);
    expect(validatePprDocument({ ...doc, revision: 0 }).errors.some(e => e.includes('ревизии ППР'))).toBe(true);
  });

  it('собирает ППР в Word и печатную форму A4 с графиками по дням', async () => {
    const tpl = BUILTIN_TTK_TEMPLATES.find(t => t.checks.length > 0)!;
    const doc = createPprDocument({ projectId: 'p-1', kind: 'general', title: 'ППР на монолитное перекрытие' });
    doc.ttkTemplateIds = [tpl.id];
    doc.sections.transport.body = 'Въезд с северной стороны, одностороннее движение по кольцу.';
    const args: PprExportData = {
      doc,
      projectName: 'ЖК Север',
      participants: null,
      tasks,
      workItems: [workItem],
      templates: [tpl],
      hasBatches: true,
      hasGeodetic: false,
      hasPourLogs: false,
    };

    const zip = readZip(new Uint8Array(await buildPprDocx(args).arrayBuffer()));
    const xml = utf8.decode(zip.get('word/document.xml')!);
    expect(xml).toContain('ПРОЕКТ ПРОИЗВОДСТВА РАБОТ');
    expect(xml).toContain('6. График движения рабочих');
    expect(xml).toContain('Пик рабочих: 10 чел.');
    expect(xml).toContain('8. График поступления материалов и конструкций');
    expect(xml).toContain('ВОР-1');
    expect(xml).toContain('10. Программа контроля качества (ПК)');
    expect(xml).toContain(tpl.code);
    expect(xml).toContain('Примечания и допущения');
    expect(xml).toContain('Приложения');
    expect(xml).toContain('Лист ознакомления');
    expect(xml).toContain('одностороннее движение по кольцу');

    const html = buildPprPrintHtml(args);
    expect(html).toContain('<h2>6. График движения рабочих</h2>');
    expect(html).toContain('Пик рабочих: 10 чел.');
    expect(html).toContain('<h2>8. График поступления материалов и конструкций</h2>');
    expect(html).toContain('ВОР-1');
    expect(html).toContain('одностороннее движение по кольцу');
    expect(html).toContain('@page{size:A4');
  });

  it('выгружает саму ТТК в Word и на печать', async () => {
    const tpl = BUILTIN_TTK_TEMPLATES.find(t => t.checks.length > 0)!;
    const zip = readZip(new Uint8Array(await buildTtkCardDocx({ template: tpl, projectName: 'ЖК Север' }).arrayBuffer()));
    const xml = utf8.decode(zip.get('word/document.xml')!);
    expect(xml).toContain('ТЕХНОЛОГИЧЕСКАЯ КАРТА');
    expect(xml).toContain(tpl.title);
    expect(xml).toContain(tpl.operations[0]);
    expect(xml).toContain(xmlText(tpl.safetyRules[0]));

    const html = buildTtkCardPrintHtml({ template: tpl, projectName: 'ЖК Север' });
    expect(html).toContain('ТЕХНОЛОГИЧЕСКАЯ КАРТА');
    expect(html).toContain(tpl.code);
    expect(html).toContain(tpl.checks[0].parameter);
  });
});
