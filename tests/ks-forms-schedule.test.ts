import { describe, expect, it } from 'vitest';
import {
  buildKs2Xlsx,
  buildKs3Xlsx,
  buildKs6JournalXlsx,
  buildKsRowsFromAcceptances,
  calculatePtoEnvelopeQuantities,
  evaluateGanttSchedule,
} from '../src/core/pto/formsKsAndSchedule';
import type { FieldInspectionRecord, WeldingLogEntry, WorkScheduleTask, WorkVolumeItem } from '../src/core/pto/model';
import type { ProjectParticipantsTemplate } from '../src/core/pto/acts';
import type { GeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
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
    for (let n = 1; n <= 7; n += 1) {
      expect(ks6.has(`xl/worksheets/sheet${n}.xml`)).toBe(true);
    }
    const book = utf8.decode(ks6.get('xl/workbook.xml')!);
    expect(book).toContain('Раздел 1 (Титул)');
    expect(book).toContain('Раздел 7 (Замечания)');
  });

  it('assembles all 7 sections of the RD 11-05-2007 general work journal from subsystems', async () => {
    const participants: ProjectParticipantsTemplate = {
      projectId: 'p1', objectFullName: 'Жилой дом, корпус 2', developerOrg: 'ООО Застройщик',
      contractorOrg: 'ООО Генподряд', subcontractorOrg: 'ООО Субподряд', designerOrg: 'АО Проектировщик',
      repDeveloper: 'Петров П.П.', repDeveloperBasis: 'Приказ № 15 от 01.02.2026',
      repContractor: 'Иванов И.И.', repContractorBasis: 'Приказ № 3 от 10.01.2026',
      repContractorQuality: 'Сидоров С.С.', repContractorQualityBasis: 'Приказ № 4 от 10.01.2026',
      repDesigner: 'Кузнецов К.К.', repDesignerBasis: 'Договор № 7 от 01.12.2025',
      repSubcontractor: 'Орлов О.О.', repSubcontractorBasis: 'Договор субподряда № 2',
      updatedAt: ts, revision: 1,
    };
    const workItems: WorkVolumeItem[] = [{
      id: 'w1', projectId: 'p1', elementId: 'e1', code: 'ВОР-1',
      name: 'Бетонирование ростверка В25', unitLabel: 'м³', plannedQuantity: 100,
      completedQuantity: 60, normativeMaterialQty: 100, actualMaterialQty: 61, unitRateCost: 10000,
      sourceSolidId: null, sourceSolidRevision: null, note: '', createdAt: ts, updatedAt: ts, revision: 1,
    }];
    const acceptances: WorkAcceptanceEntry[] = [
      { id: 'a1', projectId: 'p1', workItemId: 'w1', acceptedDate: '2026-12-10', quantity: 35, actRef: 'КС-6а №2', performer: 'Иванов И.И.', note: '', createdAt: ts },
    ];
    const weldingLogs: WeldingLogEntry[] = [
      {
        id: 'weld1', projectId: 'p1', elementId: 'e1', weldDate: '2026-12-12', jointLocation: 'Стык 3',
        steelGrade: 'С255', electrodeOrWire: 'Э46', welderStamp: 'СВ-7', inspectionMethod: 'ВИК + УЗК',
        result: 'accepted', note: 'Без замечаний', createdAt: ts, updatedAt: ts, revision: 1,
      },
      {
        id: 'weld2', projectId: 'p1', elementId: null, weldDate: '2026-12-13', jointLocation: 'Стык 4',
        steelGrade: 'С345', electrodeOrWire: 'Э50', welderStamp: 'СВ-9', inspectionMethod: 'УЗК',
        result: 'rework', note: 'Пора включений', createdAt: ts, updatedAt: ts, revision: 1,
      },
    ];
    const geodeticPoints: GeodeticMeasurement[] = [
      {
        id: 'g1', projectId: 'p1', elementId: 'e1', axisLabel: 'Ось А/1', designXM: 10, designYM: 20,
        dxMm: 4, dyMm: 3, dhMm: 5, allowedPlanMm: 10, allowedElevMm: 10, measuredDate: '2026-12-11',
        note: '', createdAt: ts, updatedAt: ts, revision: 1,
      },
      {
        id: 'g2', projectId: 'p1', elementId: null, axisLabel: 'Ось Б/2', designXM: 12, designYM: 24,
        dxMm: 14, dyMm: 2, dhMm: 12, allowedPlanMm: 10, allowedElevMm: 10, measuredDate: '2026-12-14',
        note: 'Смещение по оси', createdAt: ts, updatedAt: ts, revision: 1,
      },
    ];
    const inspections: FieldInspectionRecord[] = [
      {
        id: 'i1', projectId: 'p1', elementId: 'e1', kind: 'defect', title: 'Трещина в бетоне',
        locationAxis: 'Ось А/1', description: 'Раскрытие 0,3 мм', normativeRef: 'СП 70.13330',
        responsible: 'Иванов И.И.', dueDate: '2026-12-01', status: 'open', attachmentIds: [],
        createdAt: '2026-11-20T08:00:00.000Z', updatedAt: '2026-11-25T08:00:00.000Z', revision: 1,
      },
      {
        id: 'i2', projectId: 'p1', elementId: null, kind: 'aosr', title: 'Освидетельствование армирования',
        locationAxis: 'Ось Б/2', description: '', normativeRef: 'РД 11-02-2006', responsible: '',
        dueDate: null, status: 'verified', attachmentIds: [],
        createdAt: '2026-12-05T08:00:00.000Z', updatedAt: '2026-12-06T08:00:00.000Z', revision: 1,
      },
    ];

    const ks6 = readZip(new Uint8Array(await buildKs6JournalXlsx({
      projectName: 'ЖК Север',
      participants,
      workItems,
      acceptances,
      inspections,
      geodeticPoints,
      weldingLogs,
      elements: [{ id: 'e1', code: 'К-1', name: 'Стойка' }],
      journalNumber: '5',
      objectAddress: 'г. Тверь, ул. Строителей, 1',
      buildingPermit: '№ 12-РС от 01.02.2026',
      journalIssuedDate: '2026-02-02',
      today: '2026-12-15',
    }).arrayBuffer()));

    const sheet = (n: number) => utf8.decode(ks6.get(`xl/worksheets/sheet${n}.xml`)!);
    expect(sheet(1)).toContain('ОБЩИЙ ЖУРНАЛ РАБОТ № 5');
    expect(sheet(1)).toContain('г. Тверь, ул. Строителей, 1');
    expect(sheet(1)).toContain('№ 12-РС от 01.02.2026');
    expect(sheet(1)).toContain('ООО Застройщик');
    expect(sheet(1)).toContain('ООО Генподряд');
    expect(sheet(1)).toContain('2026-11-20'); // дата начала по данным журнала
    expect(sheet(1)).toContain('2026-12-14'); // дата окончания по данным журнала

    expect(sheet(2)).toContain('Иванов И.И.');
    expect(sheet(2)).toContain('Сидоров С.С.');
    expect(sheet(2)).toContain('ООО Генподряд');
    expect(sheet(2)).toContain('Приказ № 3 от 10.01.2026');

    expect(sheet(3)).toContain('ВОР-1 · Бетонирование ростверка В25');
    expect(sheet(3)).toContain('КС-6а №2');

    expect(sheet(4)).toContain('СВ-7');
    expect(sheet(4)).toContain('С255');
    expect(sheet(4)).toContain('Принято');
    expect(sheet(4)).toContain('На исправление');
    expect(sheet(4)).toContain('К-1 · Стойка · Стык 3');

    expect(sheet(5)).toContain('Проходит');
    expect(sheet(5)).toContain('Не проходит');
    expect(sheet(5)).toContain('Точек: 2');
    expect(sheet(5)).toContain('не проходит: 1');
    expect(sheet(5)).toContain('Ось Б/2');
    expect(sheet(5)).toContain('Смещение по оси');

    expect(sheet(6)).toContain('Трещина в бетоне');
    expect(sheet(6)).toContain('Освидетельствование армирования');

    expect(sheet(7)).toContain('Трещина в бетоне');
    expect(sheet(7)).toContain('просрочено');
    expect(sheet(7)).toContain('СП 70.13330');
    expect(sheet(7)).toContain('Замечаний и предписаний: 1');
    expect(sheet(7)).not.toContain('Освидетельствование армирования'); // раздел 6, но не раздел 7 (kind = aosr)
    expect(sheet(7).split('Трещина в бетоне').length - 1).toBe(1);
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
