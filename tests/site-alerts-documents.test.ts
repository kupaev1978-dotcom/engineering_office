import { describe, expect, it } from 'vitest';
import { buildSiteAlerts } from '../src/core/pto/alerts';

type AlertArgs = Parameters<typeof buildSiteAlerts>[0];

function baseArgs(overrides: Partial<AlertArgs> = {}): AlertArgs {
  return {
    projectId: 'p1',
    todayIso: '2026-03-15',
    inspections: [],
    pourLogs: [],
    workItems: [],
    geodeticPoints: [],
    batches: [],
    acts: [],
    testReports: [],
    acceptances: [],
    batchScanOwnerIds: [],
    ...overrides,
  };
}

function inspection(over: Record<string, unknown>): never {
  return {
    id: 'i1',
    projectId: 'p1',
    elementId: null,
    kind: 'defect',
    title: 'Замечание',
    locationAxis: '',
    description: '',
    normativeRef: '',
    responsible: 'Прораб',
    dueDate: null,
    status: 'open',
    attachmentIds: [],
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    revision: 1,
    ...over,
  } as never;
}

function workItem(over: Record<string, unknown>): never {
  return {
    id: 'w1',
    projectId: 'p1',
    elementId: null,
    code: 'ВОР-1',
    name: 'Бетонирование',
    unitLabel: 'м³',
    plannedQuantity: 10,
    completedQuantity: 0,
    normativeMaterialQty: 10,
    actualMaterialQty: 10,
    unitRateCost: null,
    sourceSolidId: null,
    sourceSolidRevision: null,
    note: '',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    revision: 1,
    ...over,
  } as never;
}

function batch(over: Record<string, unknown>): never {
  return {
    id: 'b1',
    projectId: 'p1',
    elementId: null,
    materialName: 'Бетонная смесь B25',
    supplier: 'ООО Бетон',
    batchNumber: 'П-114',
    invoiceRef: 'ТТН-1',
    deliveryDate: '2026-03-10',
    quantity: 18,
    unitLabel: 'м³',
    strength7dMPa: null,
    strength28dMPa: null,
    targetClass: 'B25',
    status: 'pending',
    note: '',
    createdAt: '2026-03-10T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
    revision: 1,
    ...over,
  } as never;
}

function act(over: Record<string, unknown>): never {
  return {
    id: 'a1',
    projectId: 'p1',
    elementId: null,
    templateId: 'aosr-344',
    actNumber: '7',
    actDate: '2026-03-10',
    objectName: 'ЖК Север',
    locationAxis: 'Ось 2',
    workDescription: 'Армирование плиты перекрытия',
    projectDocsRef: '',
    materialsAndCerts: '',
    testingAndSurveys: '',
    startDate: '2026-03-01',
    endDate: '2026-03-10',
    normComplianceRef: '',
    nextWorkAllowed: '',
    attachmentsNote: '',
    copiesCount: 3,
    developerOrg: '',
    contractorOrg: '',
    subcontractorOrg: '',
    designerOrg: '',
    repDeveloper: '',
    repDeveloperBasis: '',
    repContractor: '',
    repContractorBasis: '',
    repContractorQuality: '',
    repContractorQualityBasis: '',
    repDesigner: '',
    repDesignerBasis: '',
    repSubcontractor: '',
    repSubcontractorBasis: '',
    attachmentIds: [],
    status: 'draft',
    createdAt: '2026-03-10T00:00:00.000Z',
    updatedAt: '2026-03-10T00:00:00.000Z',
    revision: 1,
    ...over,
  } as never;
}

function testReport(over: Record<string, unknown>): never {
  return {
    id: 't1',
    projectId: 'p1',
    kind: 'concrete',
    protocolNumber: '45',
    protocolDate: '2026-03-12',
    objectName: 'ЖК Север',
    elementId: null,
    actId: null,
    locationAxis: 'Плита Пм-1',
    normRef: 'ГОСТ 18105',
    labName: 'Лаборатория',
    performer: '',
    conclusion: '',
    note: '',
    concreteClass: 'B25',
    batchNumber: '',
    sampleCount: 3,
    strength7dMPa: null,
    strength28dMPa: null,
    pressureKind: 'hydraulic',
    testPressureMPa: null,
    holdMinutes: null,
    pressureDropMPa: null,
    allowedDropMPa: null,
    insulationResistanceMOhm: null,
    requiredResistanceMOhm: null,
    compactionFactor: null,
    requiredCompactionFactor: null,
    createdAt: '2026-03-12T00:00:00.000Z',
    updatedAt: '2026-03-12T00:00:00.000Z',
    revision: 1,
    ...over,
  } as never;
}

function acceptance(over: Record<string, unknown>): never {
  return {
    id: 'acc1',
    projectId: 'p1',
    workItemId: 'w1',
    acceptedDate: '2026-03-15',
    quantity: 1,
    actRef: '',
    performer: '',
    note: '',
    createdAt: '2026-03-15T00:00:00.000Z',
    ...over,
  } as never;
}

describe('Оперативные сигналы о незакрытых документах', () => {
  it('сигналит о неподписанных актах старше 3 дней, но не о свежих и подписанных', () => {
    const alerts = buildSiteAlerts(baseArgs({
      acts: [
        act({ id: 'a-old', actNumber: '12', actDate: '2026-03-10' }),
        act({ id: 'a-3d', actNumber: '13', actDate: '2026-03-12' }),
        act({ id: 'a-fresh', actNumber: '14', actDate: '2026-03-14' }),
        act({ id: 'a-signed', actNumber: '15', actDate: '2026-03-01', status: 'signed' }),
        act({ id: 'a-other', projectId: 'p2', actNumber: '16', actDate: '2026-03-01' }),
      ],
    }));
    const unsigned = alerts.filter(a => a.id.startsWith('act-unsigned-'));
    expect(unsigned.map(a => a.id)).toEqual(['act-unsigned-a-old']);
    expect(unsigned[0]).toMatchObject({
      severity: 'warning',
      overdue: true,
      screen: 'acts',
      focus: { kind: 'act', id: 'a-old' },
    });
    expect(unsigned[0].title).toContain('№ 12');
    expect(unsigned[0].detail).toContain('5 дн.');
  });

  it('сигналит о партиях без скана паспорта и не дублирует забракованные', () => {
    const alerts = buildSiteAlerts(baseArgs({
      batches: [
        batch({ id: 'b-missing', materialName: 'Арматура А500С', batchNumber: 'П-1' }),
        batch({ id: 'b-scanned', materialName: 'Бетон B25', status: 'accepted' }),
        batch({ id: 'b-rejected', materialName: 'Щебень', status: 'rejected' }),
        batch({ id: 'b-other', projectId: 'p2', materialName: 'Песок' }),
      ],
      batchScanOwnerIds: ['b-scanned'],
    }));
    const noScan = alerts.filter(a => a.id.startsWith('batch-no-scan-'));
    expect(noScan.map(a => a.id)).toEqual(['batch-no-scan-b-missing']);
    expect(noScan[0]).toMatchObject({
      severity: 'warning',
      screen: 'batches',
      focus: { kind: 'batch', id: 'b-missing' },
    });
    expect(noScan[0].title).toContain('Арматура А500С');
    const rejected = alerts.find(a => a.id === 'batch-rej-b-rejected');
    expect(rejected).toMatchObject({ severity: 'critical', screen: 'batches', focus: { kind: 'batch', id: 'b-rejected' } });
    expect(alerts.some(a => a.id === 'batch-no-scan-b-rejected')).toBe(false);
  });

  it('сигналит о выполненных позициях ВОР без АОСР (по элементу или шифру в акте)', () => {
    const alerts = buildSiteAlerts(baseArgs({
      acts: [
        act({ id: 'a-e1', elementId: 'e1', workDescription: 'Армирование плиты' }),
        act({ id: 'a-text', elementId: null, workDescription: 'Бетонирование (шифр ВОР-7, выполнено 2 м³)' }),
      ],
      workItems: [
        workItem({ id: 'w-ok', code: 'ВОР-2', elementId: 'e1', completedQuantity: 5 }),
        workItem({ id: 'w-missing', code: 'ВОР-3', elementId: 'e2', completedQuantity: 3 }),
        workItem({ id: 'w-text', code: 'ВОР-7', elementId: null, completedQuantity: 2 }),
        workItem({ id: 'w-zero', code: 'ВОР-4', elementId: 'e3', completedQuantity: 0 }),
        workItem({ id: 'w-other', projectId: 'p2', code: 'ВОР-5', elementId: 'e9', completedQuantity: 4 }),
      ],
    }));
    const noAct = alerts.filter(a => a.id.startsWith('vor-no-act-'));
    expect(noAct.map(a => a.id)).toEqual(['vor-no-act-w-missing']);
    expect(noAct[0]).toMatchObject({
      severity: 'warning',
      screen: 'vor',
      focus: { kind: 'workItem', id: 'w-missing' },
    });
    expect(noAct[0].title).toContain('ВОР-3');
    expect(noAct[0].detail).toContain('факт 3 м³');
  });

  it('сигналит о замечаниях с истекающим сроком за 2 дня, не дублируя просроченные', () => {
    const alerts = buildSiteAlerts(baseArgs({
      inspections: [
        inspection({ id: 'i-today', title: 'Сегодня', dueDate: '2026-03-15' }),
        inspection({ id: 'i-2d', title: 'Через два дня', status: 'in_progress', dueDate: '2026-03-17' }),
        inspection({ id: 'i-3d', title: 'Через три дня', dueDate: '2026-03-18' }),
        inspection({ id: 'i-past', title: 'Просрочено', dueDate: '2026-03-14' }),
        inspection({ id: 'i-done', title: 'Закрыто', status: 'resolved', dueDate: '2026-03-16' }),
      ],
    }));
    const soon = alerts.filter(a => a.id.startsWith('insp-due-soon-'));
    expect(soon.map(a => a.id).sort()).toEqual(['insp-due-soon-i-2d', 'insp-due-soon-i-today']);
    const todayAlert = soon.find(a => a.id === 'insp-due-soon-i-today');
    expect(todayAlert?.detail).toContain('сегодня');
    expect(todayAlert).toMatchObject({ severity: 'warning', screen: 'journal', focus: { kind: 'inspection', id: 'i-today' } });
    const inTwoDays = soon.find(a => a.id === 'insp-due-soon-i-2d');
    expect(inTwoDays?.detail).toContain('через 2 дн.');
    const overdue = alerts.find(a => a.id === 'insp-overdue-i-past');
    expect(overdue).toMatchObject({ severity: 'critical', overdue: true, screen: 'journal', focus: { kind: 'inspection', id: 'i-past' } });
    expect(alerts.some(a => a.id === 'insp-due-soon-i-past')).toBe(false);
  });

  it('сигналит о протоколах испытаний без привязки к АОСР', () => {
    const alerts = buildSiteAlerts(baseArgs({
      acts: [act({ id: 'a-e1', elementId: 'e1', templateId: 'aosr-344', status: 'signed' })],
      testReports: [
        testReport({ id: 't-auto', elementId: 'e1' }),
        testReport({ id: 't-none', protocolNumber: '77', elementId: 'e2', kind: 'pressure' }),
        testReport({ id: 't-explicit', elementId: 'e2', actId: 'a-e1' }),
        testReport({ id: 't-other', projectId: 'p2', elementId: 'e9' }),
      ],
    }));
    const unlinked = alerts.filter(a => a.id.startsWith('test-no-act-'));
    expect(unlinked.map(a => a.id)).toEqual(['test-no-act-t-none']);
    expect(unlinked[0]).toMatchObject({
      severity: 'warning',
      screen: 'tests',
      focus: { kind: 'testReport', id: 't-none' },
    });
    expect(unlinked[0].title).toContain('№ 77');
    expect(unlinked[0].detail).toContain('Гидравлическое');
  });

  it('сигналит об отсутствии приёмки КС-6а по выполненным за смену работам', () => {
    const alerts = buildSiteAlerts(baseArgs({
      workItems: [
        workItem({ id: 'w-today', code: 'ВОР-1', completedQuantity: 5, updatedAt: '2026-03-15T09:00:00.000Z' }),
        workItem({ id: 'w-accepted', code: 'ВОР-2', completedQuantity: 4, updatedAt: '2026-03-15T10:00:00.000Z' }),
        workItem({ id: 'w-yesterday', code: 'ВОР-3', completedQuantity: 5, updatedAt: '2026-03-14T09:00:00.000Z' }),
        workItem({ id: 'w-old-accept', code: 'ВОР-4', completedQuantity: 6, updatedAt: '2026-03-15T11:00:00.000Z' }),
      ],
      acceptances: [
        acceptance({ id: 'acc-today', workItemId: 'w-accepted', acceptedDate: '2026-03-15', quantity: 4 }),
        acceptance({ id: 'acc-old', workItemId: 'w-old-accept', acceptedDate: '2026-03-14', quantity: 2 }),
      ],
    }));
    const noKs6 = alerts.filter(a => a.id.startsWith('vor-no-ks6-'));
    expect(noKs6.map(a => a.id).sort()).toEqual(['vor-no-ks6-w-old-accept', 'vor-no-ks6-w-today']);
    const todayAlert = noKs6.find(a => a.id === 'vor-no-ks6-w-today');
    expect(todayAlert).toMatchObject({
      severity: 'warning',
      screen: 'vor',
      focus: { kind: 'workItem', id: 'w-today' },
    });
    expect(todayAlert?.detail).toContain('не принято 5 м³');
    const oldAccept = noKs6.find(a => a.id === 'vor-no-ks6-w-old-accept');
    expect(oldAccept?.detail).toContain('не принято 4 м³');
  });

  it('ставит просроченные сигналы первыми и даёт каждому переход к записи', () => {
    const alerts = buildSiteAlerts(baseArgs({
      inspections: [inspection({ id: 'i-over', title: 'Просрочено', dueDate: '2026-03-10' })],
      acts: [act({ id: 'a-old', actNumber: '12', actDate: '2026-03-10' })],
      batches: [batch({ id: 'b-rej', status: 'rejected', materialName: 'Щебень' })],
      geodeticPoints: [{
        id: 'g1',
        projectId: 'p1',
        elementId: null,
        axisLabel: 'А/1',
        designXM: 0,
        designYM: 0,
        dxMm: 25,
        dyMm: 0,
        dhMm: 0,
        allowedPlanMm: 10,
        allowedElevMm: 10,
        measuredDate: '2026-03-14',
        note: '',
        createdAt: '2026-03-14T00:00:00.000Z',
        updatedAt: '2026-03-14T00:00:00.000Z',
        revision: 1,
      } as never],
      workItems: [workItem({ id: 'w-over', code: 'ВОР-9', completedQuantity: 0, normativeMaterialQty: 5, actualMaterialQty: 9, elementId: 'e1' })],
    }));

    expect(alerts[0]).toMatchObject({ id: 'insp-overdue-i-over', overdue: true, severity: 'critical' });
    expect(alerts[1]).toMatchObject({ id: 'act-unsigned-a-old', overdue: true, severity: 'warning' });
    expect(alerts[2]).toMatchObject({ id: 'batch-rej-b-rej', severity: 'critical' });
    expect(alerts.findIndex(a => a.id === 'geo-fail-g1')).toBeGreaterThan(2);
    expect(alerts.findIndex(a => a.id === 'vor-over-w-over')).toBeGreaterThan(2);
    for (const alert of alerts) {
      expect(alert.focus, alert.id).toBeDefined();
      expect(alert.screen, alert.id).toBeTruthy();
    }
  });
});
