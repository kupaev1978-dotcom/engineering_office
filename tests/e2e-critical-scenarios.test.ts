import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_PROJECT_REGISTRY } from '../src/core/projects/model';
import { getStarterKit } from '../src/core/projects/starterKits';
import { createStarterKitProject } from '../src/infrastructure/projects/starterKits';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import { projectRepository } from '../src/infrastructure/database/projectRepository';
import { database } from '../src/infrastructure/database/database';
import { createTeamMember, emptyProjectTeam, type ProjectTeam, type TeamRole } from '../src/core/pto/teamAccess';
import { ReadOnlyAccessError, WRITE_DENIED_EVENT, canWriteProjectArea } from '../src/infrastructure/access/writeGuard';
import { getActSignatureSummary, validateExecutiveAct, type ExecutiveActRecord } from '../src/core/pto/acts';
import {
  assignActSigningDeadline,
  buildActSigningQrPayload,
  buildSigningRegister,
  getActSigningLog,
  isActEsignValid,
  resubmitActForSigning,
  returnActToRevision,
  signActByAllParties,
  signActParty,
} from '../src/core/pto/signing';
import { buildActDocx, buildActHtmlForPrint, buildActXlsx } from '../src/core/pto/actExport';
import { buildIdKit, buildIdKitDocx, buildIdKitXlsx } from '../src/core/pto/idKit';
import {
  buildFullIdPackageZip,
  buildIdCompletenessReport,
  exportIdRegistryXlsx,
} from '../src/core/pto/idPackage';
import { createTestReport } from '../src/core/pto/testReports';
import { collectProjectSyncSnapshot, runCloudSync } from '../src/infrastructure/sync/cloudSyncService';
import { computeSyncSnapshotHash, type CloudSyncEnvelope } from '../src/core/pto/cloudSync';
import type { CloudSyncConfig } from '../src/infrastructure/sync/teamStorage';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const TS = '2026-06-20T09:00:00.000Z';

async function seedProject(kitId = 'prom-corpus-steel') {
  const kit = getStarterKit(kitId)!;
  const result = await createStarterKitProject(EMPTY_PROJECT_REGISTRY, kit.id);
  // как это делает приложение: реестр проекта сохраняется в локальную базу
  await projectRepository.replace(result.nextRegistry);
  return { kit, result };
}

function memoryWindow(initialTeam?: ProjectTeam) {
  const store = new Map<string, string>();
  if (initialTeam) store.set(`eo-team:${initialTeam.projectId}`, JSON.stringify(initialTeam));
  const events: string[] = [];
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() { return store.size; },
  };
  class CustomEventStub {
    public readonly detail: unknown;
    constructor(public readonly type: string, init?: { detail?: unknown }) {
      this.detail = init?.detail;
    }
  }
  const win = {
    localStorage: storage,
    dispatchEvent: (event: { type: string }) => { events.push(event.type); return true; },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  vi.stubGlobal('window', win);
  vi.stubGlobal('CustomEvent', CustomEventStub);
  return { storage, events, setTeam: (team: ProjectTeam) => { store.set(`eo-team:${team.projectId}`, JSON.stringify(team)); } };
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await database.delete({ disableAutoOpen: false });
});

describe('e2e: акт — подписание, печать и выгрузка', () => {
  it('проходит путь от черновика акта до подписания всеми сторонами, Word/Excel и QR', async () => {
    const { result, kit } = await seedProject();
    const projectId = result.projectId;
    const acts = await ptoRepository.listActs(projectId);
    expect(acts.length).toBeGreaterThan(0);
    expect(acts[0].status).toBe('draft');

    let act: ExecutiveActRecord = acts[0];
    act = assignActSigningDeadline(act, '2026-07-01', 'Инженер ПТО', TS);
    expect(act.signatures?.developer.dueDate).toBe('2026-07-01');

    act = signActParty(act, 'contractorQuality', { actor: 'Петров П.П.', electronic: true, now: '2026-06-20T10:00:00.000Z' });
    expect(isActEsignValid(act, 'contractorQuality')).toBe(true);
    expect(getActSignatureSummary(act).allSigned).toBe(false);

    const returned = returnActToRevision(act, 'contractorQuality', 'Не приложена исполнительная схема', 'Петров П.П.', '2026-06-20T11:00:00.000Z');
    expect(returned.signing?.status).toBe('returned');
    expect(returned.signatures?.contractorQuality.signed).toBe(false);

    const resubmitted = resubmitActForSigning(returned, 'Иванов И.И.', 'Схема приложена', '2026-06-20T12:00:00.000Z');
    expect(resubmitted.signing?.status).toBe('in_progress');

    let signed = signActByAllParties(resubmitted, { actor: 'Пакетное подписание', signedDate: '2026-06-21', electronic: true, now: '2026-06-21T09:00:00.000Z' });
    const summary = getActSignatureSummary(signed);
    expect(summary.allSigned).toBe(true);
    signed = { ...signed, status: 'signed', updatedAt: '2026-06-21T09:00:00.000Z', revision: signed.revision + 1 };
    await ptoRepository.saveAct(signed);

    const stored = (await ptoRepository.listActs(projectId)).find(item => item.id === signed.id)!;
    expect(stored.status).toBe('signed');
    expect(getActSignatureSummary(stored).allSigned).toBe(true);
    expect(validateExecutiveAct(stored)).toEqual({ valid: true, errors: [] });
    expect(getActSigningLog(stored).length).toBeGreaterThanOrEqual(4);

    const register = buildSigningRegister([stored], '2026-06-21');
    expect(register.acts).toHaveLength(1);
    expect(register.acts[0].status).toBe('completed');

    const qrPayload = buildActSigningQrPayload(stored);
    expect(qrPayload).toContain(stored.actNumber);

    const docx = readZip(new Uint8Array(await buildActDocx(stored).arrayBuffer()));
    const docXml = utf8.decode(docx.get('word/document.xml')!);
    expect(docXml).toContain('АКТ ОСВЕТЕЛЬСТВОВАНИЯ');
    expect(docXml).toContain(stored.actNumber);
    expect(docXml).toContain(stored.locationAxis);

    const xlsx = readZip(new Uint8Array(await buildActXlsx(stored).arrayBuffer()));
    expect(xlsx.has('xl/workbook.xml')).toBe(true);

    const html = buildActHtmlForPrint(stored);
    expect(html).toContain(stored.actNumber);
    expect(html).toContain(kit.objectName);

    const allActs = await ptoRepository.listActs(projectId);
    expect(allActs.some(item => item.id === stored.id && item.status === 'signed')).toBe(true);
  });
});

describe('e2e: том ИД — комплект, опись и ZIP', () => {
  it('собирает модель комплекта, проверяет блокеры, выгружает Word/Excel и полный ZIP-том', async () => {
    const { kit, result } = await seedProject('izhs-gas-house');
    const projectId = result.projectId;
    const participants = await ptoRepository.getParticipantsTemplate(projectId);
    expect(participants?.objectFullName).toBe(kit.objectName);

    const [acts, workItems, batches, inspections, geodeticPoints, pourLogs, weldingLogs, kokkList, testReports, notices, installLogs] = await Promise.all([
      ptoRepository.listActs(projectId),
      ptoRepository.listWorkItems(projectId),
      ptoRepository.listBatches(projectId),
      ptoRepository.listInspections(projectId),
      ptoRepository.listGeodetic(projectId),
      ptoRepository.listPourLogs(projectId),
      ptoRepository.listWeldingLogs(projectId),
      ptoRepository.listKokkInspections(projectId),
      ptoRepository.listTestReports(projectId),
      ptoRepository.listNotices(projectId),
      ptoRepository.listInstallLogs(projectId),
    ]);

    // добавляем сканы паспортов всех партий и протокол испытаний, как это делает прораб на площадке
    expect(batches.length).toBeGreaterThan(0);
    for (const [index, item] of batches.entries()) {
      await ptoRepository.saveAttachment({
        id: `att-batch-cert-${index}`, projectId, ownerKind: 'batch', ownerId: item.id,
        fileName: `Паспорт_${item.batchNumber}.pdf`, mimeType: 'application/pdf', sizeBytes: 4, sha256: `sha-test-${index}`,
        dataBase64: 'JVBERg==', createdAt: TS,
      });
    }
    const report = createTestReport({ projectId, projectName: kit.name, objectName: kit.objectName, kind: 'concrete', elements: result.nextRegistry.elements.filter(e => e.projectId === projectId), participants, number: '1', today: '2026-06-20' });
    const readyReport = { ...report, concreteClass: 'B25', strength7dMPa: 18.4, strength28dMPa: 29.8, locationAxis: 'Оси 1–4, фундамент' };
    await ptoRepository.saveTestReport(readyReport);
    testReports.push(readyReport);
    const attachments = await ptoRepository.listAttachments(projectId);
    expect(attachments.some(a => a.id === 'att-batch-cert-0')).toBe(true);

    const elements = result.nextRegistry.elements.filter(e => e.projectId === projectId);
    const model = buildIdKit({
      elements,
      workItems,
      acts,
      batches,
      batchScanOwnerIds: batches.map(item => item.id),
      inspections,
      geodeticPoints,
      pourLogs,
      weldingLogs,
      kokkList,
      testReports,
      notices,
      installLogs,
      today: '2026-06-20',
    });
    expect(model.summary.actsTotal).toBe(acts.length);
    expect(model.summary.actsSigned).toBe(0);
    expect(model.summary.batchScansMissing).toBe(0);
    expect(model.documents.length).toBeGreaterThanOrEqual(acts.length + batches.length + 1);
    expect(model.blockers.some(b => b.code === 'unsigned-act' || b.code === 'notice-draft')).toBe(true);

    const docx = readZip(new Uint8Array(await buildIdKitDocx(kit.name, model, participants).arrayBuffer()));
    const summaryXml = utf8.decode(docx.get('word/document.xml')!);
    expect(summaryXml).toContain('Сводка комплекта ИД к сдаче объекта');
    const xlsx = readZip(new Uint8Array(await buildIdKitXlsx(kit.name, model).arrayBuffer()));
    expect(xlsx.has('xl/workbook.xml')).toBe(true);

    const completeness = buildIdCompletenessReport({ acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs });
    expect(completeness.entries.some(entry => entry.category === 'Акт ИД')).toBe(true);
    expect(completeness.signedActsCount).toBe(0);
    const registryXlsx = readZip(new Uint8Array(await exportIdRegistryXlsx(kit.name, completeness).arrayBuffer()));
    expect(registryXlsx.has('xl/worksheets/sheet2.xml')).toBe(true);

    const fullZipBlob = await buildFullIdPackageZip({
      projectName: kit.name, participants, acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs,
    });
    const fullZip = readZip(new Uint8Array(await fullZipBlob.arrayBuffer()));
    const paths = [...fullZip.keys()];
    expect(paths.some(path => path.startsWith('01_Опись_ИД/'))).toBe(true);
    expect(paths.some(path => path.startsWith('02_Акты_освидетельствования/'))).toBe(true);
    expect(paths.some(path => path.startsWith('03_Сертификаты_и_паспорта/'))).toBe(true);
  });
});

describe('e2e: синхронизация между устройствами', () => {
  it('отправляет снимок, сливает изменения второго устройства и сохраняет локальные записи', async () => {
    const { result, kit } = await seedProject();
    const projectId = result.projectId;
    const project = result.nextRegistry.projects[0];
    let cloud: CloudSyncEnvelope | null = null;
    const jsonResponse = (data: unknown, status = 200) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => data,
      text: async () => JSON.stringify(data),
    } as unknown as Response);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET') return cloud ? jsonResponse(cloud) : jsonResponse({ message: 'not found' }, 404);
      if (method === 'PUT') {
        const incoming = JSON.parse(String(init?.body)) as CloudSyncEnvelope;
        cloud = { ...incoming, revision: incoming.revision };
        return jsonResponse({ revision: incoming.revision });
      }
      return jsonResponse({}, 405);
    });
    vi.stubGlobal('fetch', fetchMock);
    const config: CloudSyncConfig = { endpointUrl: 'https://sync.example.test', token: '', room: project.code, autoSync: false, intervalSec: 60 };

    const first = await runCloudSync(projectId, config, 'both');
    expect(first.ok).toBe(true);
    expect(first.pushed).toBe(true);
    expect(cloud).not.toBeNull();
    expect(cloud!.snapshot.collections.acts.length).toBe((await ptoRepository.listActs(projectId)).length);

    // Второе устройство подписало акт и отправило более новую ревизию в облако.
    const remoteSnapshot = JSON.parse(JSON.stringify(cloud!.snapshot)) as CloudSyncEnvelope['snapshot'];
    const remoteAct = remoteSnapshot.collections.acts[0];
    const originalRevision = Number(remoteAct.revision ?? 1);
    remoteSnapshot.collections.acts = remoteSnapshot.collections.acts.map((item, index) => (
      index === 0
        ? { ...item, revision: originalRevision + 5, updatedAt: '2026-07-01T10:00:00.000Z', status: 'signed', workDescription: 'Подписано на площадке (устройство 2)' }
        : item
    ));
    const remoteHash = await computeSyncSnapshotHash(remoteSnapshot);
    cloud = {
      ...cloud!,
      revision: cloud!.revision + 1,
      updatedAt: '2026-07-01T10:00:00.000Z',
      snapshotHash: remoteHash,
      snapshot: remoteSnapshot,
    };

    // На этом устройстве прораб добавил замечание в журнал — оно должно сохраниться при слиянии.
    const localInspection = {
      id: 'local-inspection-1', projectId, elementId: null, kind: 'defect' as const, title: 'Локальное замечание устройства 1',
      locationAxis: 'Ось 2', description: 'Проверить толщину шва', normativeRef: 'СП 70.13330.2012', responsible: 'Прораб',
      dueDate: '2026-07-05', status: 'open' as const, attachmentIds: [], createdAt: TS, updatedAt: TS, revision: 1,
    };
    await ptoRepository.saveInspection(localInspection);

    const second = await runCloudSync(projectId, config, 'both');
    expect(second.ok).toBe(true);
    expect(second.pulled).toBe(true);
    expect(second.pushed).toBe(true);
    expect(second.stats?.updated).toBeGreaterThanOrEqual(1);
    expect(cloud!.revision).toBeGreaterThan(2);

    const mergedActs = await ptoRepository.listActs(projectId);
    const merged = mergedActs.find(item => item.id === remoteAct.id)!;
    expect(merged.revision).toBe(originalRevision + 5);
    expect(merged.status).toBe('signed');
    expect(merged.workDescription).toBe('Подписано на площадке (устройство 2)');

    const inspections = await ptoRepository.listInspections(projectId);
    expect(inspections.some(item => item.id === localInspection.id)).toBe(true);

    // снимок из базы после слияния содержит и облачную, и локальную записи
    const snapshot = await collectProjectSyncSnapshot(projectId);
    expect(snapshot.collections.acts.some(item => item.id === remoteAct.id)).toBe(true);
    expect(snapshot.collections.inspections.some(item => item.id === localInspection.id)).toBe(true);
  });
});

describe('e2e: права ролей — реальный запрет редактирования', () => {
  it('роль «просмотр» не может менять документы, но маршрут подписания и разрешённые разделы работают', async () => {
    const { result } = await seedProject();
    const projectId = result.projectId;
    const acts = await ptoRepository.listActs(projectId);
    const act = acts[0];
    const workItems = await ptoRepository.listWorkItems(projectId);
    const workItem = workItems[0];

    const customer = createTeamMember({ name: 'Сидоров С.С.', role: 'customer' }, TS);
    const customerTeam: ProjectTeam = { ...emptyProjectTeam(projectId, 'PRM-01'), members: [customer], currentMemberId: customer.id };
    const win = memoryWindow(customerTeam);

    expect(canWriteProjectArea(projectId, 'acts')).toBe(false);
    expect(canWriteProjectArea(projectId, 'journals')).toBe(false);

    // Создание/изменение акта заказчиком блокируется, данные в базе не меняются
    await expect(ptoRepository.saveAct({ ...act, actNumber: '99' })).rejects.toBeInstanceOf(ReadOnlyAccessError);
    await expect(ptoRepository.saveAct({ ...act, actNumber: '99' })).rejects.toThrow(/Режим просмотра/);
    expect(win.events).toContain(WRITE_DENIED_EVENT);
    expect((await ptoRepository.listActs(projectId)).find(item => item.id === act.id)?.actNumber).toBe(act.actNumber);

    // Заказчик не может менять протоколы испытаний и ВОР
    const report = createTestReport({ projectId, projectName: 'Объект', elements: [], today: '2026-06-20' });
    await expect(ptoRepository.saveTestReport({ ...report, protocolNumber: '77' })).rejects.toThrow(/Режим просмотра/);
    await expect(ptoRepository.saveWorkItem({ ...workItem, updatedAt: TS, revision: workItem.revision + 1 })).rejects.toThrow(/Режим просмотра/);

    // Маршрут подписания (SigningPanel) сохраняет акт с allowReadOnly: подпись застройщика проходит
    const signedByCustomer = signActParty(act, 'developer', { actor: 'Сидоров С.С.', now: '2026-06-21T09:00:00.000Z' });
    await ptoRepository.saveAct(signedByCustomer, { allowReadOnly: true });
    const afterSign = (await ptoRepository.listActs(projectId)).find(item => item.id === act.id)!;
    expect(afterSign.signatures?.developer.signed).toBe(true);

    // Роль «Прораб»: журналы и ВОР редактируются, акты — только просмотр
    const foreman = createTeamMember({ name: 'Иванов И.И.', role: 'foreman' }, TS);
    const foremanTeam: ProjectTeam = { ...emptyProjectTeam(projectId, 'PRM-01'), members: [foreman], currentMemberId: foreman.id };
    win.setTeam(foremanTeam);
    expect(canWriteProjectArea(projectId, 'journals')).toBe(true);
    expect(canWriteProjectArea(projectId, 'vor')).toBe(true);
    expect(canWriteProjectArea(projectId, 'acts')).toBe(false);

    await expect(ptoRepository.saveWorkItem({ ...workItem, updatedAt: TS, revision: workItem.revision + 1 })).resolves.toBeDefined();
    await expect(ptoRepository.saveAct({ ...signActParty(acts[1], 'developer', { actor: 'Сидоров С.С.' }) })).rejects.toThrow(/Режим просмотра/);

    // Инженер ПТО может всё
    const engineer = createTeamMember({ name: 'Кузнецов К.К.', role: 'ptoEngineer' }, TS);
    win.setTeam({ ...emptyProjectTeam(projectId, 'PRM-01'), members: [engineer], currentMemberId: engineer.id });
    expect(canWriteProjectArea(projectId, 'acts')).toBe(true);
    await expect(ptoRepository.saveAct({ ...act, updatedAt: TS, revision: act.revision + 1 })).resolves.toBeDefined();

    // Без выбранного участника ограничения сняты
    const roles: TeamRole[] = ['customer', 'foreman', 'qualityControl', 'ptoEngineer'];
    for (const role of roles) {
      const member = createTeamMember({ name: 'Тест', role }, TS);
      win.setTeam({ ...emptyProjectTeam(projectId, 'PRM-01'), members: [member], currentMemberId: member.id });
      expect(canWriteProjectArea(projectId, 'idKit')).toBe(role === 'ptoEngineer');
    }
    win.setTeam({ ...emptyProjectTeam(projectId, 'PRM-01'), members: [], currentMemberId: null });
    expect(canWriteProjectArea(projectId, 'idKit')).toBe(true);
  });
});
