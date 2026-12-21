import { describe, expect, it } from 'vitest';
import {
  buildKs2Xlsx,
  buildKs3Xlsx,
  buildKs6JournalXlsx,
  buildKsRowsFromAcceptances,
  calculatePtoEnvelopeQuantities,
  evaluateGanttSchedule,
} from '../src/core/pto/formsKsAndSchedule';
import type { WorkScheduleTask, WorkVolumeItem } from '../src/core/pto/model';
import type { WorkAcceptanceEntry } from '../src/core/pto/workLogs';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-12-15T00:00:00.000Z';

describe('KS-2, KS-3, KS-6 Excel books, PTO envelope takeoff, and Gantt schedule', () => {
  it('builds KS-2, KS-3, and KS-6 .xlsx workbooks from VOR rates and KS-6a acceptances', async () => {
    const workItems: WorkVolumeItem[] = [{
      id: 'w1', projectId: 'p1', elementId: 'e1', code: 'ВОР-1',
      name: 'Бетонирование ростверка В25', unitLabel: 'м³', plannedQuantity: 100,
      completedQuantity: 60, normativeMaterialQty: 100, actualMaterialQty: 61, unitRateCost: 10000,
      sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
    }];
    const acceptances: WorkAcceptanceEntry[] = [
      { id: 'a1', projectId: 'p1', workItemId: 'w1', acceptedDate: '2026-11-20', quantity: 25, actRef: 'КС-6а №1', performer: 'Иванов И.И.', note: '', createdAt: ts },
      { id: 'a2', projectId: 'p1', workItemId: 'w1', acceptedDate: '2026-12-10', quantity: 35, actRef: 'КС-6а №2', performer: 'Иванов И.И.', note: '', createdAt: ts },
    ];

    const rows = buildKsRowsFromAcceptances(workItems, acceptances, '2026-12-01', '2026-12-31');
    expect(rows).toHaveLength(1);
    expect(rows[0].periodQty).toBe(35);
    expect(rows[0].cumulativeQty).toBe(60);
    expect(rows[0].periodAmount).toBe(350000);
    expect(rows[0].cumulativeAmount).toBe(600000);

    const ks2 = readZip(new Uint8Array(await buildKs2Xlsx({
      projectName: 'ЖК Север', actNumber: '12', actDate: '2026-12-15',
      periodFrom: '2026-12-01', periodTo: '2026-12-31', participants: null, rows, vatPct: 20,
    }).arrayBuffer()));
    expect(utf8.decode(ks2.get('xl/worksheets/sheet1.xml')!)).toContain('Унифицированная форма № КС-2');
    expect(utf8.decode(ks2.get('xl/worksheets/sheet1.xml')!)).toContain('420000');

    const ks3 = readZip(new Uint8Array(await buildKs3Xlsx({
      projectName: 'ЖК Север', docNumber: '12', docDate: '2026-12-15',
      periodFrom: '2026-12-01', periodTo: '2026-12-31', participants: null, rows, vatPct: 20,
    }).arrayBuffer()));
    expect(utf8.decode(ks3.get('xl/worksheets/sheet1.xml')!)).toContain('Унифицированная форма № КС-3');
    expect(utf8.decode(ks3.get('xl/worksheets/sheet1.xml')!)).toContain('720000'); // 600000 * 1.2 cumulative with VAT

    const ks6 = readZip(new Uint8Array(await buildKs6JournalXlsx({
      projectName: 'ЖК Север', participants: null, workItems, acceptances, inspections: [],
    }).arrayBuffer()));
    expect(ks6.has('xl/worksheets/sheet1.xml')).toBe(true);
    expect(ks6.has('xl/worksheets/sheet2.xml')).toBe(true);
  });

  it('computes envelope masonry/roof quantities and evaluates Gantt delays', () => {
    const masonry = calculatePtoEnvelopeQuantities({
      kind: 'masonry', grossLengthM: 10, heightOrWidthM: 3, openingsAreaM2: 4, thicknessM: 0.25,
    });
    expect(masonry.netAreaM2).toBeCloseTo(26, 4);
    expect(masonry.volumeOrWeight).toBeCloseTo(6.5, 4);

    const roof = calculatePtoEnvelopeQuantities({
      kind: 'roof', grossLengthM: 10, heightOrWidthM: 6, openingsAreaM2: 0, thicknessM: 0.1, slopeDeg: 30,
    });
    expect(roof.netAreaM2).toBeCloseTo(60 / Math.cos(Math.PI / 6), 2);

    const tasks: WorkScheduleTask[] = [
      { id: 't1', projectId: 'p1', workItemId: null, elementId: null, title: 'Котлован', startDate: '2026-12-01', endDate: '2026-12-10', progressPercent: 50, laborManHours: 160, machineHours: 40, assignedCrew: 'Бригада 1', createdAt: ts, updatedAt: ts, revision: 1 },
      { id: 't2', projectId: 'p1', workItemId: null, elementId: null, title: 'Бетонирование', startDate: '2026-12-11', endDate: '2026-12-20', progressPercent: 80, laborManHours: 240, machineHours: 20, assignedCrew: 'Бригада 2', createdAt: ts, updatedAt: ts, revision: 1 },
    ];
    const evalRes = evaluateGanttSchedule(tasks, '2026-12-15');
    expect(evalRes.totalDurationDays).toBe(20);
    expect(evalRes.totalManHours).toBe(400);
    expect(evalRes.delayedCount).toBe(1); // t1 should be 100%, is at 50%
    expect(evalRes.datesRepaired).toBe(0);
  });

  it('survives schedule tasks with empty or broken dates instead of crashing the screen', () => {
    const base = { projectId: 'p1', workItemId: null, elementId: null, assignedCrew: '', createdAt: ts, updatedAt: ts, revision: 1 };
    const tasks: WorkScheduleTask[] = [
      { ...base, id: 'ok', title: 'Кладка', startDate: '2026-12-01', endDate: '2026-12-10', progressPercent: 100, laborManHours: 80, machineHours: 8 },
      { ...base, id: 'no-dates', title: 'Без сроков', startDate: '', endDate: '', progressPercent: 0, laborManHours: 16, machineHours: 0 },
      { ...base, id: 'no-start', title: 'Без начала', startDate: '', endDate: '2026-12-20', progressPercent: 0, laborManHours: 24, machineHours: 0 },
      { ...base, id: 'broken-end', title: 'Битое окончание', startDate: '2026-12-05', endDate: 'не дата', progressPercent: 0, laborManHours: 8, machineHours: 0 },
    ];
    const res = evaluateGanttSchedule(tasks, '2026-12-15');
    // Раньше здесь падало RangeError «Invalid time value» и экран графика не открывался вовсе.
    expect(res.tasks).toHaveLength(4);
    expect(res.datesRepaired).toBe(3);
    expect(res.projectStart).toBe('2026-12-01');
    expect(res.projectEnd).toBe('2026-12-20');
    expect(res.totalManHours).toBe(128);
    const noDates = res.tasks.find(t => t.id === 'no-dates')!;
    expect(noDates.startDate).toBe('2026-12-15');
    expect(noDates.endDate).toBe('2026-12-15');
    expect(noDates.durationDays).toBe(1);
    expect(noDates.datesRepaired).toBe(true);
    const noStart = res.tasks.find(t => t.id === 'no-start')!;
    expect(noStart.startDate).toBe('2026-12-20');
    expect(noStart.endDate).toBe('2026-12-20');
    const brokenEnd = res.tasks.find(t => t.id === 'broken-end')!;
    expect(brokenEnd.startDate).toBe('2026-12-05');
    expect(brokenEnd.endDate).toBe('2026-12-05');
    expect(res.tasks.find(t => t.id === 'ok')!.datesRepaired).toBe(false);
  });

  it('ignores non-numeric hours in imported schedule tasks', () => {
    const ts2 = '2026-12-15T00:00:00.000Z';
    const tasks = [{ id: 'x', projectId: 'p1', workItemId: null, elementId: null, title: 'Импорт', startDate: '2026-12-01', endDate: '2026-12-02', progressPercent: undefined, laborManHours: undefined, machineHours: NaN, assignedCrew: '', createdAt: ts2, updatedAt: ts2, revision: 1 }] as unknown as WorkScheduleTask[];
    const res = evaluateGanttSchedule(tasks, '2026-12-15');
    expect(Number.isFinite(res.totalManHours)).toBe(true);
    expect(res.totalManHours).toBe(0);
    expect(Number.isFinite(res.totalMachineHours)).toBe(true);
    expect(Number.isFinite(res.tasks[0].lagPercent)).toBe(true);
  });
});
