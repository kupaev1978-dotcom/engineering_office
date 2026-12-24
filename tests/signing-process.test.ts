import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  emptyParticipantsTemplate,
  ensureActSignatures,
  getActSignatureSummary,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../src/core/pto/acts';
import {
  ACT_SIGNING_STATUS_LABELS,
  assignActSigningDeadline,
  buildActSigningQrPayload,
  buildActSigningView,
  buildSigningRegister,
  isActEsignValid,
  resubmitActForSigning,
  returnActToRevision,
  signActByAllParties,
  signActParty,
  updateActSigningParty,
} from '../src/core/pto/signing';
import { buildSiteAlerts } from '../src/core/pto/alerts';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

const DATE = '2026-03-15';
const TS = '2026-03-15T10:00:00.000Z';

function participants(): ProjectParticipantsTemplate {
  return {
    ...emptyParticipantsTemplate('p1', 'ЖК Север'),
    developerOrg: 'ООО Застройщик',
    contractorOrg: 'ООО Генподрядчик',
    repDeveloper: 'Директор Иванов И.И.',
    repDeveloperBasis: 'Приказ № 1',
    repContractor: 'Прораб Петров П.П.',
    repContractorBasis: 'Приказ № 2',
    repContractorQuality: 'Инженер Сидоров С.С.',
    repContractorQualityBasis: 'Приказ № 3',
    repDesigner: 'ГАП Кузнецов К.К.',
    repDesignerBasis: 'Приказ № 4',
    repSubcontractor: 'Мастер Смирнов А.А.',
    repSubcontractorBasis: 'Приказ № 5',
  };
}

function makeAct(over: Partial<ExecutiveActRecord> = {}): ExecutiveActRecord {
  const tpl = participants();
  return {
    id: 'act1',
    projectId: 'p1',
    elementId: null,
    templateId: 'aosr-344',
    actNumber: '12',
    actDate: '2026-03-10',
    objectName: 'ЖК Север',
    locationAxis: 'Ось 2',
    workDescription: 'Армирование плиты перекрытия',
    projectDocsRef: 'КЖ-1',
    materialsAndCerts: 'А500С',
    testingAndSurveys: 'Схема № 1',
    startDate: '2026-03-08',
    endDate: '2026-03-10',
    normComplianceRef: 'СП 63.13330',
    nextWorkAllowed: 'Бетонирование',
    attachmentsNote: 'Схема',
    copiesCount: 3,
    developerOrg: tpl.developerOrg,
    contractorOrg: tpl.contractorOrg,
    subcontractorOrg: tpl.subcontractorOrg,
    designerOrg: tpl.designerOrg,
    repDeveloper: tpl.repDeveloper,
    repDeveloperBasis: tpl.repDeveloperBasis,
    repContractor: tpl.repContractor,
    repContractorBasis: tpl.repContractorBasis,
    repContractorQuality: tpl.repContractorQuality,
    repContractorQualityBasis: tpl.repContractorQualityBasis,
    repDesigner: tpl.repDesigner,
    repDesignerBasis: tpl.repDesignerBasis,
    repSubcontractor: tpl.repSubcontractor,
    repSubcontractorBasis: tpl.repSubcontractorBasis,
    attachmentIds: [],
    status: 'draft',
    signatures: ensureActSignatures(tpl),
    createdAt: TS,
    updatedAt: TS,
    revision: 1,
    ...over,
  };
}

function alertArgs(overrides: Partial<Parameters<typeof buildSiteAlerts>[0]> = {}): Parameters<typeof buildSiteAlerts>[0] {
  return {
    projectId: 'p1',
    todayIso: DATE,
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

afterEach(async () => {
  const saved = await ptoRepository.listActs('pr-signing');
  for (const act of saved) await ptoRepository.deleteAct(act.id);
});

describe('Маршрут подписания и согласования актов', () => {
  it('назначает сроки ответственным и показывает просрочку в карточке акта', () => {
    const start = makeAct();
    const withDeadline = updateActSigningParty(start, 'developer', { dueDate: '2026-03-10' }, 'Инженер ПТО', TS);
    expect(withDeadline.id).toBe(start.id);
    expect(withDeadline.revision).toBe(start.revision + 1);
    expect(withDeadline.signatures?.developer?.dueDate).toBe('2026-03-10');
    const logEntry = withDeadline.signing?.log?.[0];
    expect(logEntry).toMatchObject({ action: 'deadline', role: 'developer', actor: 'Инженер ПТО' });
    expect(logEntry?.comment).toContain('срок: 2026-03-10');

    const view = buildActSigningView(withDeadline, DATE);
    const developer = view.parties.find(party => party.role === 'developer');
    expect(developer?.overdue).toBe(true);
    expect(developer?.daysLeft).toBe(-5);
    expect(view.overdueCount).toBe(1);
    expect(view.status).toBe('in_progress');
    expect(view.statusLabel).toBe(ACT_SIGNING_STATUS_LABELS.in_progress);

    const register = buildSigningRegister([withDeadline], DATE);
    expect(register.summary.overdueParties).toBe(1);
    expect(register.summary.overdueActs).toBe(1);
    expect(register.reminders[0]).toMatchObject({
      actId: withDeadline.id,
      role: 'developer',
      dueDate: '2026-03-10',
      overdue: true,
    });

    const assignedAll = assignActSigningDeadline(withDeadline, '2026-03-20', 'Инженер ПТО', TS);
    expect(assignedAll.signatures?.contractor?.dueDate).toBe('2026-03-20');
    expect(assignedAll.signatures?.developer?.dueDate).toBe('2026-03-20');
    expect(assignedAll.signing?.log?.some(entry => entry.action === 'deadline' && entry.role === null)).toBe(true);
    // Повторное назначение того же срока не создаёт лишнюю запись
    expect(assignActSigningDeadline(assignedAll, '2026-03-20', 'Инженер ПТО', TS)).toBe(assignedAll);

    const soonView = buildActSigningView(assignedAll, '2026-03-19');
    expect(soonView.dueSoonCount).toBe(5);
    expect(soonView.overdueCount).toBe(0);
  });

  it('подписывает электронной подписью, проверяет код ЭП и завершает маршрут', () => {
    const act = makeAct();
    const signed = signActParty(act, 'developer', {
      actor: 'Инженер ПТО',
      electronic: true,
      now: TS,
    });
    expect(signed.signatures?.developer?.signed).toBe(true);
    expect(signed.signatures?.developer?.signedDate).toBe(DATE);
    const esignCode = signed.signatures?.developer?.esignCode ?? '';
    expect(esignCode).toMatch(/^ЭП-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(isActEsignValid(signed, 'developer')).toBe(true);
    expect(isActEsignValid(signed, 'contractor')).toBe(false);
    expect(isActEsignValid({ ...signed, actNumber: '999' }, 'developer')).toBe(false);

    const signedLog = signed.signing?.log?.[signed.signing.log.length - 1];
    expect(signedLog).toMatchObject({ action: 'signed', role: 'developer', signedDate: DATE, esignCode });
    expect(signed.status).toBe('draft');

    // Повторное подписание уже подписавшей стороны ничего не меняет
    expect(signActParty(signed, 'developer', { actor: 'Инженер ПТО', electronic: true, now: TS })).toBe(signed);

    const codeBefore = buildActSigningView(signed, DATE).verifyCode;
    const completed = signActByAllParties(signed, { actor: 'Пакетное подписание', signedDate: DATE, now: TS });
    const summary = getActSignatureSummary(completed);
    expect(summary.allSigned).toBe(true);
    expect(completed.status).toBe('signed');
    expect(completed.signing?.log?.filter(entry => entry.action === 'signed').length).toBe(5);
    expect(completed.signatures?.contractor?.signed).toBe(true);

    const completedView = buildActSigningView(completed, DATE);
    expect(completedView.status).toBe('completed');
    expect(completedView.statusLabel).toBe('Подписано всеми сторонами');
    expect(completedView.waitingCount).toBe(0);
    expect(completedView.verifyCode).not.toBe(codeBefore);
    expect(completedView.qrPayload).toContain('EOP-ACT');
    expect(completedView.qrPayload).toContain('N12');
    expect(completedView.qrPayload).toContain('signed 5/5');
    expect(completedView.qrPayload).toContain(completedView.verifyCode);
    expect(new TextEncoder().encode(completedView.qrPayload).length).toBeLessThan(458);
    expect(buildActSigningQrPayload(completed)).toBe(completedView.qrPayload);
  });

  it('возвращает акт на доработку, снимает подпись стороны и ведёт журнал действий', () => {
    const act = signActParty(makeAct(), 'developer', { actor: 'Инженер ПТО', electronic: true, now: TS });
    const returned = returnActToRevision(act, 'developer', 'Неверные оси в п. 2', 'Стройконтроль', TS);
    expect(returned.signatures?.developer?.signed).toBe(false);
    expect(returned.signatures?.developer?.signedDate).toBeNull();
    expect(returned.signatures?.developer?.esignCode).toBeNull();
    expect(returned.status).toBe('draft');
    expect(returned.signing?.status).toBe('returned');
    expect(returned.signing?.returnedBy).toBe('developer');
    expect(returned.signing?.returnComment).toBe('Неверные оси в п. 2');
    const lastLog = returned.signing?.log?.[returned.signing.log.length - 1];
    expect(lastLog).toMatchObject({
      action: 'returned',
      role: 'developer',
      actor: 'Стройконтроль',
      comment: 'Неверные оси в п. 2',
    });

    const returnedView = buildActSigningView(returned, DATE);
    expect(returnedView.status).toBe('returned');
    expect(returnedView.statusLabel).toBe('Возвращено на доработку');
    expect(returnedView.returnedByLabel).toContain('Застройщик');

    const resubmitted = resubmitActForSigning(returned, 'Инженер ПТО', 'Оси исправлены', TS);
    expect(resubmitted.signing?.status).toBe('in_progress');
    expect(resubmitted.signing?.returnedBy).toBeNull();
    expect(resubmitted.signing?.returnComment).toBe('');
    const resubmitLog = resubmitted.signing?.log?.[resubmitted.signing.log.length - 1];
    expect(resubmitLog).toMatchObject({ action: 'resubmitted', role: null, comment: 'Оси исправлены' });
    expect(buildActSigningView(resubmitted, DATE).status).toBe('in_progress');
    // Повторное направление на подписание для акта не в статусе возврата — без изменений
    expect(resubmitActForSigning(resubmitted, 'Инженер ПТО', undefined, TS)).toBe(resubmitted);
  });

  it('напоминает о просроченных подписях, скором сроке и возврате на доработку', () => {
    const overdueAct = updateActSigningParty(makeAct({ id: 'a-over' }), 'developer', { dueDate: '2026-03-10' }, 'Инженер', TS);
    const soonAct = updateActSigningParty(makeAct({ id: 'a-soon' }), 'contractor', { dueDate: '2026-03-16' }, 'Инженер', TS);
    const returnedAct = returnActToRevision(makeAct({ id: 'a-ret' }), 'designer', 'Нет ссылки на СП', 'Инженер', TS);
    const plainOldAct = makeAct({ id: 'a-old', actDate: '2026-03-01' });

    const alerts = buildSiteAlerts(alertArgs({ acts: [overdueAct, soonAct, returnedAct, plainOldAct] }));

    const overdue = alerts.find(alert => alert.id === 'act-sign-overdue-a-over');
    expect(overdue).toMatchObject({
      severity: 'critical',
      overdue: true,
      screen: 'signing',
      focus: { kind: 'act', id: 'a-over' },
    });
    expect(overdue?.title).toContain('№ 12');
    expect(alerts.some(alert => alert.id === 'act-unsigned-a-over')).toBe(false);

    const soon = alerts.find(alert => alert.id === 'act-sign-soon-a-soon');
    expect(soon).toMatchObject({ severity: 'warning', screen: 'signing', focus: { kind: 'act', id: 'a-soon' } });
    expect(soon?.detail).toContain('2026-03-16');
    expect(soon?.detail).toContain('через 1 день');

    const returned = alerts.find(alert => alert.id === 'act-returned-a-ret');
    expect(returned).toMatchObject({ severity: 'critical', screen: 'signing', focus: { kind: 'act', id: 'a-ret' } });
    expect(returned?.detail).toContain('Нет ссылки на СП');

    const plain = alerts.find(alert => alert.id === 'act-unsigned-a-old');
    expect(plain).toMatchObject({ severity: 'warning', overdue: true, screen: 'acts' });

    // Подписанный акт не попадает в напоминания
    const completed = signActByAllParties(makeAct({ id: 'a-done' }), { actor: 'Инженер', now: TS });
    const alertsAfter = buildSiteAlerts(alertArgs({ acts: [completed] }));
    expect(alertsAfter.some(alert => alert.id.includes('a-done'))).toBe(false);
  });

  it('сохраняет маршрут подписания и сроки в локальной базе', async () => {
    const act = makeAct({ id: 'act-sign', projectId: 'pr-signing' });
    const updated = updateActSigningParty(act, 'contractorQuality', { dueDate: '2026-03-18' }, 'Инженер', TS);
    const signed = signActParty(updated, 'contractorQuality', { actor: 'Инженер', electronic: true, now: TS });
    expect(signed.signing?.log?.length).toBe(2);
    await ptoRepository.saveAct(signed);
    const [loaded] = await ptoRepository.listActs('pr-signing');
    expect(loaded.signatures?.contractorQuality?.dueDate).toBe('2026-03-18');
    expect(loaded.signatures?.contractorQuality?.esignCode).toBe(signed.signatures?.contractorQuality?.esignCode);
    expect(loaded.signing?.log?.length).toBe(2);
    expect(buildActSigningView(loaded, DATE).signedCount).toBe(1);
  });
});
