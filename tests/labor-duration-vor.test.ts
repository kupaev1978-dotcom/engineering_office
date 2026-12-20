import { describe, expect, it } from 'vitest';
import {
  VOR_LABOR_NORMS,
  calculateVorLaborAndDuration,
  detectVorWorkKind,
  inclusiveDaysBetween,
  type VorWorkKindId,
} from '../src/core/pto/laborAndDuration';
import type { WorkScheduleTask, WorkVolumeItem } from '../src/core/pto/model';

const ts = '2026-12-20T00:00:00.000Z';

const makeItem = (over: Partial<WorkVolumeItem> & Pick<WorkVolumeItem, 'id' | 'code' | 'name' | 'unitLabel'>): WorkVolumeItem => ({
  projectId: 'p1',
  elementId: null,
  plannedQuantity: 1,
  completedQuantity: 0,
  normativeMaterialQty: 0,
  actualMaterialQty: 0,
  unitRateCost: null,
  sourceSolidId: null,
  sourceSolidRevision: null,
  note: '',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
  ...over,
});

const makeTask = (over: Partial<WorkScheduleTask> & Pick<WorkScheduleTask, 'id' | 'title' | 'startDate' | 'endDate'>): WorkScheduleTask => ({
  projectId: 'p1',
  workItemId: null,
  elementId: null,
  progressPercent: 0,
  laborManHours: 0,
  machineHours: 0,
  assignedCrew: '',
  createdAt: ts,
  updatedAt: ts,
  revision: 1,
  ...over,
});

const items: WorkVolumeItem[] = [
  makeItem({ id: 'w1', code: 'В-1', name: 'Бетон B25', unitLabel: 'м³', plannedQuantity: 100, completedQuantity: 25 }),
  makeItem({ id: 'w2', code: 'ВОР-1', name: 'Бетонирование фундаментов ФМ-1 (B25)', unitLabel: 'м³', plannedQuantity: 12, completedQuantity: 6 }),
];

describe('Трудоёмкость и длительность по ВОР', () => {
  it('подбор вида работ по наименованию позиции ВОР', () => {
    expect(detectVorWorkKind('Бетон B25')).toBe('concrete');
    expect(detectVorWorkKind('Армирование ростверка')).toBe('rebar');
    expect(detectVorWorkKind('Установка опалубки перекрытия')).toBe('formwork');
    expect(detectVorWorkKind('Кирпичная кладка стен')).toBe('masonry');
    expect(detectVorWorkKind('Штукатурка фасада')).toBe('plaster');
    expect(detectVorWorkKind('Устройство кровли')).toBe('roofing');
    expect(detectVorWorkKind('Облицовка плиткой')).toBe('tiling');
    expect(detectVorWorkKind('Окраска стен')).toBe('painting');
    expect(detectVorWorkKind('Монтаж металлоконструкций')).toBe('steel');
    expect(detectVorWorkKind('Разработка грунта в котловане')).toBe('earthworks');
    expect(detectVorWorkKind('Изоляция трубопроводов')).toBe('insulation');
    expect(detectVorWorkKind('Прокладка труб водопровода')).toBe('pipes');
    expect(detectVorWorkKind('Прочие работы')).toBe('generic');
    expect(VOR_LABOR_NORMS.concrete.crewSize).toBe(4);
    expect(VOR_LABOR_NORMS.formwork.unit).toBe('м²');
  });

  it('по умолчанию: бетон 100 + 12 м³ — 35,8 чел.-ч, 9 маш.-ч, 2 смены, 2 дня последовательно', () => {
    const res = calculateVorLaborAndDuration({ workItems: items, startDate: '2026-12-21' });

    expect(res.rows).toHaveLength(2);
    expect(res.startDate).toBe('2026-12-21');
    expect(res.shiftHours).toBe(8);
    expect(res.shiftsPerDay).toBe(1);

    const first = res.rows[0];
    expect(first.kind).toBe('concrete');
    expect(first.kindAuto).toBe(true);
    expect(first.unitMatches).toBe(true);
    expect(first.quantity).toBe(100);
    expect(first.quantitySource).toBe('planned');
    expect(first.laborNormPerUnit).toBeCloseTo(0.32, 6);
    expect(first.machineNormPerUnit).toBeCloseTo(0.08, 6);
    expect(first.laborManHours).toBeCloseTo(32, 6);
    expect(first.machineHours).toBeCloseTo(8, 6);
    expect(first.workers).toBe(4);
    expect(first.durationShifts).toBe(1);
    expect(first.durationDays).toBe(1);
    expect(first.plannedStartDate).toBe('2026-12-21');
    expect(first.plannedEndDate).toBe('2026-12-21');
    expect(first.scheduleCovered).toBeNull();

    const second = res.rows[1];
    expect(second.laborManHours).toBeCloseTo(3.84, 6);
    expect(second.machineHours).toBeCloseTo(0.96, 6);
    expect(second.durationShifts).toBe(1);
    expect(second.durationDays).toBe(1);
    expect(second.plannedStartDate).toBe('2026-12-22');
    expect(second.plannedEndDate).toBe('2026-12-22');

    expect(res.totalLaborManHours).toBeCloseTo(35.84, 6);
    expect(res.totalMachineHours).toBeCloseTo(8.96, 6);
    expect(res.totalDurationShifts).toBe(2);
    expect(res.totalDurationDays).toBe(2);
    expect(res.maxItemDurationDays).toBe(1);
    expect(res.scheduleLinkedCount).toBe(0);
    expect(res.scheduleUnlinkedCount).toBe(2);
    expect(res.warnings.some(w => w.includes('Расчёт оценочный и упрощённый') || w.includes('укрупнённым ориентировочным нормам'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Календарный график пуст'))).toBe(true);
    expect(res.steps).toHaveLength(3);
    expect(res.steps.map(s => s.stepTitle)).toEqual([
      'Трудозатраты по укрупнённым нормам',
      'Длительность при заданном числе рабочих и смен',
      'Сверка с календарным графиком',
    ]);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].result).toContain('35.8 чел.-ч');
    expect(res.steps[1].result).toContain('ΣТ_дн = 2 дн');
  });

  it('длительность при заданном числе рабочих и смен: опалубка 1000 м² — 50 смен, 8 рабочих — 19 смен, 2 смены в сутки — 25 дней', () => {
    const big = [makeItem({ id: 'w1', code: 'О-1', name: 'Опалубка перекрытия', unitLabel: 'м²', plannedQuantity: 1000 })];

    const base = calculateVorLaborAndDuration({ workItems: big, startDate: '2026-12-21' });
    expect(base.totalLaborManHours).toBeCloseTo(1200, 6);
    expect(base.totalMachineHours).toBeCloseTo(150, 6);
    expect(base.totalDurationShifts).toBe(50);
    expect(base.totalDurationDays).toBe(50);
    expect(base.rows[0].plannedEndDate).toBe('2027-02-08');

    const eight = calculateVorLaborAndDuration({ workItems: big, workersOverride: 8, startDate: '2026-12-21' });
    expect(eight.rows[0].workers).toBe(8);
    // 8 рабочих: 1200/(8·8) = 18,75 → 19 смен; машина (150 маш.-ч / 8 ч) — тоже 19 смен.
    expect(eight.rows[0].durationShifts).toBe(19);
    expect(eight.rows[0].durationDays).toBe(19);
    expect(eight.steps[1].substitution).toContain('8 чел. (задано)');

    const twoShifts = calculateVorLaborAndDuration({ workItems: big, shiftsPerDay: 2, startDate: '2026-12-21' });
    expect(twoShifts.rows[0].durationShifts).toBe(50);
    expect(twoShifts.rows[0].durationDays).toBe(25);
    expect(twoShifts.warnings.some(w => w.includes('2 смены в сутки'))).toBe(true);

    // Для бетона темп задаёт бетононасос (0,08 маш.-ч/м³): 1000 м³ — 80 маш.-ч = 10 смен даже при 8 рабочих.
    const concrete = [makeItem({ id: 'w2', code: 'В-1', name: 'Бетонирование плиты', unitLabel: 'м³', plannedQuantity: 1000 })];
    const concreteMoreWorkers = calculateVorLaborAndDuration({ workItems: concrete, workersOverride: 8, startDate: '2026-12-21' });
    expect(concreteMoreWorkers.rows[0].durationShifts).toBe(10);
    expect(concreteMoreWorkers.rows[0].durationDays).toBe(10);
  });

  it('сверка с календарным графиком: обеспечено, дефицит дней и трудозатрат, задачи без привязки', () => {
    const tasksOk = [
      makeTask({ id: 't1', workItemId: 'w1', title: 'Бетон B25', startDate: '2026-12-21', endDate: '2026-12-21', laborManHours: 32, machineHours: 8 }),
    ];
    const linked = calculateVorLaborAndDuration({ workItems: items, scheduleTasks: tasksOk, startDate: '2026-12-21' });
    expect(linked.rows[0].scheduleTaskId).toBe('t1');
    expect(linked.rows[0].scheduleDurationDays).toBe(1);
    expect(linked.rows[0].scheduleLaborManHours).toBe(32);
    expect(linked.rows[0].scheduleCovered).toBe(true);
    expect(linked.rows[1].scheduleCovered).toBeNull();
    expect(linked.scheduleLinkedCount).toBe(1);
    expect(linked.scheduleCoveredCount).toBe(1);
    expect(linked.scheduleUnderprovidedCount).toBe(0);
    expect(linked.scheduleUnlinkedCount).toBe(1);
    expect(linked.warnings.some(w => w.includes('нет задач по позициям ВОР: ВОР-1'))).toBe(true);

    const tasksLowLabor = [
      makeTask({ id: 't1', workItemId: 'w1', title: 'Бетон B25', startDate: '2026-12-21', endDate: '2026-12-21', laborManHours: 10, machineHours: 8 }),
    ];
    const lowLabor = calculateVorLaborAndDuration({ workItems: [items[0]], scheduleTasks: tasksLowLabor, startDate: '2026-12-21' });
    expect(lowLabor.rows[0].scheduleCovered).toBe(false);
    expect(lowLabor.rows[0].deficitDays).toBe(0);
    expect(lowLabor.rows[0].deficitManHours).toBeCloseTo(22, 6);
    expect(lowLabor.scheduleUnderprovidedCount).toBe(1);
    expect(lowLabor.warnings.some(w => w.includes('не обеспечивает трудоёмкость по позициям: В-1'))).toBe(true);

    const bigItem = [makeItem({ id: 'w3', code: 'В-3', name: 'Бетонирование ростверка', unitLabel: 'м³', plannedQuantity: 1000 })];
    const tasksShort = [
      makeTask({ id: 't3', workItemId: 'w3', title: 'Ростверк', startDate: '2026-12-21', endDate: '2026-12-22', laborManHours: 320, machineHours: 80 }),
    ];
    const shortDays = calculateVorLaborAndDuration({ workItems: bigItem, scheduleTasks: tasksShort, startDate: '2026-12-21' });
    expect(shortDays.rows[0].scheduleDurationDays).toBe(2);
    expect(shortDays.rows[0].durationDays).toBe(10);
    expect(shortDays.rows[0].deficitDays).toBe(8);
    expect(shortDays.rows[0].scheduleCovered).toBe(false);
    expect(shortDays.scheduleTotalDurationDays).toBe(2);
  });

  it('ручной выбор вида работ, несовпадение единиц и нераспознанная норма', () => {
    const formworkOverride: Record<string, VorWorkKindId> = { w1: 'formwork' };
    const res = calculateVorLaborAndDuration({ workItems: [items[0]], kindOverrides: formworkOverride, startDate: '2026-12-21' });
    expect(res.rows[0].kind).toBe('formwork');
    expect(res.rows[0].kindAuto).toBe(false);
    expect(res.rows[0].unitMatches).toBe(false);
    expect(res.rows[0].laborNormPerUnit).toBeCloseTo(1.2, 6);
    expect(res.rows[0].laborManHours).toBeCloseTo(120, 6);
    expect(res.rows[0].workers).toBe(3);
    expect(res.rows[0].durationShifts).toBe(5);
    expect(res.warnings.some(w => w.includes('Единица измерения позиций не совпадает'))).toBe(true);
    expect(res.steps[1].substitution).toContain('нормы выбраны вручную');

    const genericItem = [makeItem({ id: 'w4', code: 'ПР-1', name: 'Прочие работы', unitLabel: 'шт', plannedQuantity: 20 })];
    const generic = calculateVorLaborAndDuration({ workItems: genericItem, startDate: '2026-12-21' });
    expect(generic.rows[0].kind).toBe('generic');
    expect(generic.rows[0].laborManHours).toBeCloseTo(10, 6);
    expect(generic.warnings.some(w => w.includes('Вид работ не распознан'))).toBe(true);
  });

  it('объём по факту при нулевом плане и исключение позиций без объёма', () => {
    const mixed = [
      makeItem({ id: 'w5', code: 'Ф-1', name: 'Армирование ростверка', unitLabel: 'т', plannedQuantity: 0, completedQuantity: 2 }),
      makeItem({ id: 'w6', code: 'Ф-2', name: 'Опалубка ростверка', unitLabel: 'м²', plannedQuantity: 0, completedQuantity: 0 }),
    ];
    const res = calculateVorLaborAndDuration({ workItems: mixed, startDate: '2026-12-21' });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].kind).toBe('rebar');
    expect(res.rows[0].quantitySource).toBe('completed');
    expect(res.rows[0].quantity).toBe(2);
    expect(res.rows[0].laborManHours).toBeCloseTo(24, 6);
    expect(res.rows[0].machineHours).toBeCloseTo(1, 6);
    expect(res.skippedCodes).toEqual(['Ф-2']);
    expect(res.warnings.some(w => w.includes('без объёма'))).toBe(true);
  });

  it('служебные функции дат и валидация параметров', () => {
    expect(inclusiveDaysBetween('2026-12-01', '2026-12-10')).toBe(10);
    expect(inclusiveDaysBetween('2026-12-21', '2026-12-21')).toBe(1);
    expect(inclusiveDaysBetween('2026-12-10', '2026-12-01')).toBe(1);

    expect(() => calculateVorLaborAndDuration({ workItems: items, shiftHours: 0 }))
      .toThrow('Продолжительность смены, ч: значение должно быть больше нуля и не более 24.');
    expect(() => calculateVorLaborAndDuration({ workItems: items, shiftHours: 25 }))
      .toThrow('Продолжительность смены, ч: значение должно быть больше нуля и не более 24.');
    expect(() => calculateVorLaborAndDuration({ workItems: items, shiftsPerDay: 0 }))
      .toThrow('Число смен в сутки должно быть целым от 1 до 3.');
    expect(() => calculateVorLaborAndDuration({ workItems: items, shiftsPerDay: 4 }))
      .toThrow('Число смен в сутки должно быть целым от 1 до 3.');
    expect(() => calculateVorLaborAndDuration({ workItems: items, shiftsPerDay: 1.5 }))
      .toThrow('Число смен в сутки должно быть целым от 1 до 3.');
    expect(() => calculateVorLaborAndDuration({ workItems: items, workersOverride: -1 }))
      .toThrow('Число рабочих: значение не может быть отрицательным.');
    expect(() => calculateVorLaborAndDuration({ workItems: items, startDate: 'не-дата' }))
      .toThrow('Дата начала работ для графика указана неверно.');
  });
});
