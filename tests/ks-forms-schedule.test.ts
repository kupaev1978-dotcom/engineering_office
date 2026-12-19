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
  });
});
