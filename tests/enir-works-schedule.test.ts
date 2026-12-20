import { describe, expect, it } from 'vitest';
import {
  ENIR_STAGES,
  ENIR_WORKS,
  calculateEnirSchedule,
  findEnirWork,
} from '../src/core/pto/enirWorks';

describe('Подробный график производства работ по ЕНиР', () => {
  it('каталог: 54 операции по 10 этапам, у каждой §, нормы, звено и типовой объём', () => {
    expect(ENIR_WORKS).toHaveLength(54);
    expect(ENIR_STAGES).toHaveLength(10);
    expect(new Set(ENIR_WORKS.map(w => w.id)).size).toBe(ENIR_WORKS.length);
    expect(new Set(ENIR_WORKS.map(w => w.title)).size).toBe(ENIR_WORKS.length);
    for (const w of ENIR_WORKS) {
      expect(w.paragraph.startsWith('§')).toBe(true);
      expect(w.enir.startsWith('ЕНиР')).toBe(true);
      expect(ENIR_STAGES).toContain(w.stage);
      expect(w.laborNorm).toBeGreaterThan(0);
      expect(w.machineNorm).toBeGreaterThanOrEqual(0);
      expect(w.crewSize).toBeGreaterThanOrEqual(1);
      expect(w.crew.length).toBeGreaterThan(0);
      expect(w.defaultQuantity).toBeGreaterThan(0);
      expect(w.unit.length).toBeGreaterThan(0);
    }
    // В каждом этапе есть операции, а ключевые параграфы ЕНиР присутствуют.
    for (const stage of ENIR_STAGES) {
      expect(ENIR_WORKS.filter(w => w.stage === stage).length).toBeGreaterThanOrEqual(2);
    }
    expect(ENIR_WORKS.map(w => w.paragraph)).toEqual(expect.arrayContaining([
      '§ Е2-1-11', '§ Е2-1-58', '§ Е3-3', '§ Е4-1-34', '§ Е4-1-44', '§ Е4-1-46', '§ Е4-1-49', '§ Е4-1-49, табл. 7',
    ]));
    expect(findEnirWork('m-08')?.title).toContain('бетононасосом');
    expect(findEnirWork('m-08')?.laborNorm).toBeCloseTo(19.5, 6);
    expect(findEnirWork('m-08')?.crewSize).toBe(3);
    expect(findEnirWork('m-02')?.laborNorm).toBeCloseTo(0.51, 6);
    expect(findEnirWork('m-05')?.laborNorm).toBeCloseTo(0.13, 6);
    expect(findEnirWork('k-01')?.laborNorm).toBeCloseTo(2.2, 6);
    expect(findEnirWork('m-09')?.laborNorm).toBeCloseTo(0.11, 6);
    expect(findEnirWork('unknown')).toBeUndefined();
  });

  it('расчёт по выбранным операциям: трудозатраты, длительность и последовательные даты', () => {
    const res = calculateEnirSchedule({
      items: [
        { workId: 'm-01', quantity: 6 },   // бетонная подготовка: 6·0,25 = 1,5 чел.-ч
        { workId: 'm-02', quantity: 96 },  // опалубка: 96·0,51 = 48,96 чел.-ч, 2 чел.
      ],
      startDate: '2026-12-21',
    });

    expect(res.rows).toHaveLength(2);
    const first = res.rows[0];
    expect(first.workId).toBe('m-01');
    expect(first.stage).toBe('Монолитные ЖБ конструкции');
    expect(first.paragraph).toBe('§ Е4-1-49');
    expect(first.laborManHours).toBeCloseTo(1.5, 6);
    expect(first.machineHours).toBeCloseTo(0.3, 6);
    expect(first.workers).toBe(2);
    expect(first.durationShifts).toBe(1);
    expect(first.durationDays).toBe(1);
    expect(first.startDate).toBe('2026-12-21');
    expect(first.endDate).toBe('2026-12-21');

    const second = res.rows[1];
    expect(second.laborManHours).toBeCloseTo(48.96, 6);
    expect(second.machineHours).toBeCloseTo(1.92, 6);
    expect(second.durationShifts).toBe(4); // 48,96/(2·8) = 3,06 → 4 смены
    expect(second.durationDays).toBe(4);
    expect(second.startDate).toBe('2026-12-22');
    expect(second.endDate).toBe('2026-12-25');

    expect(res.totalLaborManHours).toBeCloseTo(50.46, 6);
    expect(res.totalMachineHours).toBeCloseTo(2.22, 6);
    expect(res.totalDurationShifts).toBe(5);
    expect(res.totalDurationDays).toBe(5);
    expect(res.stageTotals).toHaveLength(1);
    expect(res.stageTotals[0].stage).toBe('Монолитные ЖБ конструкции');
    expect(res.stageTotals[0].count).toBe(2);
    expect(res.stageTotals[0].durationDays).toBe(5);

    expect(res.warnings.some(w => w.includes('ЕНиР'))).toBe(true);
    expect(res.steps).toHaveLength(3);
    expect(res.steps.map(s => s.stepTitle)).toEqual([
      'Трудозатраты по операциям ЕНиР',
      'Длительность операций и даты графика',
      'Итоги по этапам работ',
    ]);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].result).toContain('50.5 чел.-ч');
    expect(res.steps[2].substitution).toContain('Монолитные ЖБ конструкции: 2 опер.');
  });

  it('бетононасос: темп ограничен машиной (2 смены на 100 м³ при звене 3 чел.)', () => {
    const res = calculateEnirSchedule({
      items: [{ workId: 'm-08', quantity: 1.28 }],
      startDate: '2026-12-21',
    });
    expect(res.rows[0].laborManHours).toBeCloseTo(24.96, 6);
    expect(res.rows[0].machineHours).toBeCloseTo(10.24, 6);
    expect(res.rows[0].workers).toBe(3);
    expect(res.rows[0].durationShifts).toBe(2);
    expect(res.rows[0].durationDays).toBe(2);
  });

  it('число рабочих, сменность и смена: влияние на длительность', () => {
    const base = calculateEnirSchedule({
      items: [{ workId: 'o-01', quantity: 480 }], // штукатурка: 480·0,28 = 134,4 чел.-ч, звено 2 чел.
      startDate: '2026-12-21',
    });
    expect(base.rows[0].laborManHours).toBeCloseTo(134.4, 6);
    expect(base.rows[0].durationShifts).toBe(9); // 134,4/(2·8) = 8,4 → 9 смен
    expect(base.rows[0].durationDays).toBe(9);

    const moreWorkers = calculateEnirSchedule({
      items: [{ workId: 'o-01', quantity: 480 }],
      workersOverride: 4,
      startDate: '2026-12-21',
    });
    expect(moreWorkers.rows[0].workers).toBe(4);
    expect(moreWorkers.rows[0].durationShifts).toBe(5); // 134,4/(4·8) = 4,2 → 5 смен
    expect(moreWorkers.rows[0].durationDays).toBe(5);
    expect(moreWorkers.warnings.some(w => w.includes('Число рабочих принято единым'))).toBe(true);

    const twoShifts = calculateEnirSchedule({
      items: [{ workId: 'o-01', quantity: 480 }],
      shiftsPerDay: 2,
      startDate: '2026-12-21',
    });
    expect(twoShifts.rows[0].durationShifts).toBe(9);
    expect(twoShifts.rows[0].durationDays).toBe(5); // 9 смен / 2 = 4,5 → 5 дней
    expect(twoShifts.warnings.some(w => w.includes('2 смены в сутки'))).toBe(true);
  });

  it('типовой набор из всех 54 операций: итоги по этапам и монотонные даты', () => {
    const items = ENIR_WORKS.map(w => ({ workId: w.id, quantity: w.defaultQuantity }));
    const res = calculateEnirSchedule({ items, startDate: '2026-12-21' });

    expect(res.rows).toHaveLength(ENIR_WORKS.length);
    expect(res.totalLaborManHours).toBeGreaterThan(500);
    expect(res.totalDurationDays).toBeGreaterThan(100);
    expect(res.stageTotals).toHaveLength(ENIR_STAGES.length);
    expect(res.stageTotals.reduce((sum, t) => sum + t.count, 0)).toBe(ENIR_WORKS.length);
    expect(res.stageTotals.every(t => t.laborManHours > 0 && t.durationDays > 0)).toBe(true);
    for (let i = 1; i < res.rows.length; i += 1) {
      expect(res.rows[i].startDate > res.rows[i - 1].endDate).toBe(true);
    }
    expect(res.rows[res.rows.length - 1].endDate >= res.startDate).toBe(true);
  });

  it('нулевые объёмы и неизвестные работы пропускаются, пустой набор даёт предупреждение', () => {
    const res = calculateEnirSchedule({
      items: [
        { workId: 'm-01', quantity: 0 },
        { workId: 'unknown', quantity: 10 },
        { workId: 'm-02', quantity: 12 },
      ],
      startDate: '2026-12-21',
    });
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0].workId).toBe('m-02');

    const empty = calculateEnirSchedule({ items: [], startDate: '2026-12-21' });
    expect(empty.rows).toHaveLength(0);
    expect(empty.totalLaborManHours).toBe(0);
    expect(empty.totalDurationDays).toBe(0);
    expect(empty.warnings.some(w => w.includes('Не выбрано ни одной работы'))).toBe(true);
  });

  it('валидация параметров подробного графика', () => {
    const items = [{ workId: 'm-01', quantity: 1 }];
    expect(() => calculateEnirSchedule({ items, shiftHours: 0 }))
      .toThrow('Продолжительность смены, ч: значение должно быть больше нуля и не более 24.');
    expect(() => calculateEnirSchedule({ items, shiftHours: 25 }))
      .toThrow('Продолжительность смены, ч: значение должно быть больше нуля и не более 24.');
    expect(() => calculateEnirSchedule({ items, shiftsPerDay: 0 }))
      .toThrow('Число смен в сутки должно быть целым от 1 до 3.');
    expect(() => calculateEnirSchedule({ items, shiftsPerDay: 4 }))
      .toThrow('Число смен в сутки должно быть целым от 1 до 3.');
    expect(() => calculateEnirSchedule({ items, workersOverride: -1 }))
      .toThrow('Число рабочих: значение не может быть отрицательным.');
    expect(() => calculateEnirSchedule({ items, startDate: 'не-дата' }))
      .toThrow('Дата начала работ для графика указана неверно.');
  });
});
