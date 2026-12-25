import { EMPTY_PROJECT_REGISTRY } from '../../core/projects/model';
import { STARTER_KITS, getStarterKit } from '../../core/projects/starterKits';
import {
  ACT_SIGNATORY_ROLES,
  ensureActSignatures,
  getActSignatureSummary,
  validateExecutiveAct,
  type ActPartySignatures,
  type ExecutiveActRecord,
} from '../../core/pto/acts';
import { buildActDocx } from '../../core/pto/actExport';
import { buildFullIdPackageZip } from '../../core/pto/idPackage';
import { resolveCustomerDocTemplate } from '../../core/pto/docTemplates';
import { mergeSyncSnapshots } from '../../core/pto/cloudSync';
import { signActByAllParties } from '../../core/pto/signing';
import type { FieldInspectionRecord } from '../../core/pto/model';
import { createTeamMember, emptyProjectTeam } from '../../core/pto/teamAccess';
import {
  buildSelfCheckReport,
  selfCheckStepMeta,
  type SelfCheckReport,
  type SelfCheckStepId,
  type SelfCheckStepResult,
  type SelfCheckStepStatus,
} from '../../core/selfCheck/selfCheck';
import { ReadOnlyAccessError } from '../access/writeGuard';
import { readZip, utf8 } from '../backup/zip';
import { database } from '../database/database';
import { projectRepository } from '../database/projectRepository';
import { ptoRepository } from '../database/ptoRepository';
import { createStarterKitProject } from '../projects/starterKits';
import { applySyncMerge, collectProjectSyncSnapshot } from '../sync/cloudSyncService';
import { TEAM_CHANGED_EVENT, saveProjectTeam } from '../sync/teamStorage';

export interface SelfCheckRunOptions {
  /** Набор для демо-проекта; по умолчанию берётся компактный флагманский ИЖС. */
  kitId?: string;
  /** Уведомление о завершении очередного шага (для живого прогресса на экране). */
  onStep?: (step: SelfCheckStepResult) => void;
}

const DEFAULT_SELF_CHECK_KIT_ID = 'izhs-gas-house';

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${Math.round(bytes)} Б`;
}

function removeStorageKey(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) window.localStorage.removeItem(key);
  } catch {
    /* локальное хранилище недоступно — очищать нечего */
  }
}

function notifyTeamChanged(): void {
  try {
    if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
    const EventCtor = (globalThis as unknown as { CustomEvent?: typeof CustomEvent }).CustomEvent;
    if (typeof EventCtor === 'function') window.dispatchEvent(new EventCtor(TEAM_CHANGED_EVENT));
  } catch {
    /* событие не критично для очистки */
  }
}

/**
 * Запускает самопроверку приложения на изолированном демо-проекте:
 * создание набора, акт и подпись, Word, том ИД, запрет записи, слияние снимка.
 * Демо-данные удаляются в конце, даже если какой-то шаг упал.
 */
export async function runSelfCheck(options: SelfCheckRunOptions = {}): Promise<SelfCheckReport> {
  const startedAt = new Date().toISOString();
  const kit = (options.kitId ? getStarterKit(options.kitId) : getStarterKit(DEFAULT_SELF_CHECK_KIT_ID))
    ?? STARTER_KITS.find(item => item.showcase)
    ?? STARTER_KITS[0]
    ?? null;
  const steps: SelfCheckStepResult[] = [];

  let projectId = '';
  let projectCode = '';
  let projectName = '';
  let signedAct: ExecutiveActRecord | null = null;

  const recordStep = (id: SelfCheckStepId, status: SelfCheckStepStatus, detail: string, durationMs: number) => {
    const meta = selfCheckStepMeta(id);
    const result: SelfCheckStepResult = {
      id,
      order: meta.order,
      title: meta.title,
      status,
      detail,
      durationMs: Math.max(0, Math.round(durationMs)),
    };
    steps.push(result);
    options.onStep?.(result);
    return result;
  };

  const runStep = async (id: SelfCheckStepId, action: () => Promise<string>): Promise<void> => {
    const started = Date.now();
    try {
      const detail = await action();
      recordStep(id, 'passed', detail, Date.now() - started);
    } catch (error) {
      recordStep(id, 'failed', error instanceof Error ? error.message : String(error), Date.now() - started);
    }
  };

  const skipStep = (id: SelfCheckStepId, reason: string) => {
    recordStep(id, 'skipped', reason, 0);
  };

  // 1. Создать стартовый набор в изолированном демо-проекте.
  if (!kit) {
    recordStep('create-kit', 'failed', 'В приложении не найден ни один стартовый набор.', 0);
  } else {
    await runStep('create-kit', async () => {
      const result = await createStarterKitProject(EMPTY_PROJECT_REGISTRY, kit.id);
      projectId = result.projectId;
      const demoProject = result.nextRegistry.projects[0];
      projectCode = demoProject?.code ?? kit.code;
      projectName = demoProject?.name ?? kit.name;
      await projectRepository.upsertRegistryRows(result.nextRegistry);
      const [workItems, acts, elements] = await Promise.all([
        ptoRepository.listWorkItems(projectId),
        ptoRepository.listActs(projectId),
        database.elements.where('projectId').equals(projectId).toArray(),
      ]);
      if (elements.length === 0) throw new Error('В стартовом наборе нет конструктивных элементов — сценарий невозможен.');
      if (workItems.length === 0) throw new Error('В стартовом наборе нет позиций ВОР — сценарий невозможен.');
      if (acts.length === 0) throw new Error('В стартовом наборе нет актов — сценарий невозможен.');
      return `Демо-проект «${projectName}» создан из набора «${kit.name}»: элементов ${elements.length}, позиций ВОР ${workItems.length}, актов ${acts.length}.`;
    });
  }

  // 2. Оформить новый акт и подписать его всеми сторонами.
  if (!projectId) {
    skipStep('act-sign', 'Пропущено: демо-проект не создан.');
  } else {
    await runStep('act-sign', async () => {
      const kitActs = await ptoRepository.listActs(projectId);
      const base = kitActs[0];
      if (!base) throw new Error('В демо-проекте нет акта-основы.');
      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const baseSignatures = ensureActSignatures(base);
      const unsignedSignatures = ACT_SIGNATORY_ROLES.reduce<Partial<ActPartySignatures>>((acc, role) => {
        acc[role] = {
          ...baseSignatures[role],
          signed: false,
          signedDate: null,
          originalReceived: false,
          esignCode: null,
        };
        return acc;
      }, {}) as ActPartySignatures;
      const draft: ExecutiveActRecord = {
        ...base,
        id: crypto.randomUUID(),
        actNumber: `${base.actNumber}-СП`,
        actDate: today,
        startDate: today,
        endDate: today,
        workDescription: `${base.workDescription} (самопроверка)`,
        status: 'draft',
        signatures: unsignedSignatures,
        signing: undefined,
        attachmentIds: [],
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      const validation = validateExecutiveAct(draft);
      if (!validation.valid) throw new Error(`Новый акт не прошёл проверку: ${validation.errors.join(' ')}`);
      await ptoRepository.saveAct(draft);
      const signed = signActByAllParties(draft, { actor: 'Самопроверка', signedDate: today, electronic: true, now });
      const finalized: ExecutiveActRecord = {
        ...signed,
        status: 'signed',
        updatedAt: now,
        revision: signed.revision + 1,
      };
      await ptoRepository.saveAct(finalized);
      const stored = (await ptoRepository.listActs(projectId)).find(act => act.id === finalized.id);
      if (!stored) throw new Error('Подписанный акт не найден в базе после сохранения.');
      const summary = getActSignatureSummary(stored);
      if (!summary.allSigned || stored.status !== 'signed') {
        throw new Error('Акт не отмечен подписанным всеми сторонами.');
      }
      if (!validateExecutiveAct(stored).valid) throw new Error('Сохранённый акт не прошёл проверку.');
      signedAct = stored;
      return `Новый акт № ${stored.actNumber} оформлен и подписан всеми сторонами (${summary.signedCount} из ${summary.totalCount}).`;
    });
  }

  // 3. Выгрузить официальный бланк акта в Word и проверить содержимое .docx.
  if (!signedAct) {
    skipStep('export-word', 'Пропущено: нет подписанного акта.');
  } else {
    await runStep('export-word', async () => {
      const act = signedAct as ExecutiveActRecord;
      const blob = buildActDocx(act);
      if (!blob || blob.size <= 0) throw new Error('Документ Word получился пустым.');
      const zip = readZip(new Uint8Array(await blob.arrayBuffer()));
      const documentXml = zip.get('word/document.xml');
      if (!documentXml) throw new Error('В DOCX не найден word/document.xml.');
      const xml = utf8.decode(documentXml);
      if (!xml.includes(act.actNumber)) throw new Error('В документе Word не найден номер акта.');
      return `Бланк акта в Word сформирован: ${formatSize(blob.size)}, структура DOCX и номер акта проверены.`;
    });
  }

  // 4. Собрать полный ZIP-том исполнительной документации.
  if (!projectId) {
    skipStep('id-kit', 'Пропущено: демо-проект не создан.');
  } else {
    await runStep('id-kit', async () => {
      const [acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs, participants] = await Promise.all([
        ptoRepository.listActs(projectId),
        ptoRepository.listWorkItems(projectId),
        ptoRepository.listBatches(projectId),
        ptoRepository.listAttachments(projectId),
        ptoRepository.listInspections(projectId),
        ptoRepository.listGeodetic(projectId),
        ptoRepository.listPourLogs(projectId),
        ptoRepository.listWeldingLogs(projectId),
        ptoRepository.getParticipantsTemplate(projectId),
      ]);
      if (acts.length === 0) throw new Error('В демо-проекте нет актов для тома ИД.');
      const participantsTemplate = participants ?? null;
      const blob = await buildFullIdPackageZip({
        projectName: projectName || kit?.name || 'Демо-проект',
        participants: participantsTemplate,
        acts,
        workItems,
        batches,
        attachments,
        inspections,
        geodeticPoints,
        pourLogs,
        weldingLogs,
        docTemplate: resolveCustomerDocTemplate(participantsTemplate),
      });
      const zip = readZip(new Uint8Array(await blob.arrayBuffer()));
      const paths = [...zip.keys()];
      if (!paths.includes('01_Опись_ИД/Опись_ИД.docx') || !paths.includes('01_Опись_ИД/Опись_ИД.xlsx')) {
        throw new Error('В томе ИД отсутствует опись.');
      }
      if (!paths.some(path => path.startsWith('02_Акты_освидетельствования/'))) {
        throw new Error('В томе ИД отсутствуют акты освидетельствования.');
      }
      return `Том ИД собран: ZIP ${formatSize(blob.size)}, файлов ${zip.size}; опись и акты внутри.`;
    });
  }

  // 5. Роль «просмотр»: запись должна быть отклонена, данные не меняются.
  if (!projectId || !signedAct) {
    skipStep('read-only', 'Пропущено: нет демо-проекта или подписанного акта.');
  } else {
    await runStep('read-only', async () => {
      const act = signedAct as ExecutiveActRecord;
      const member = createTeamMember({ name: 'Самопроверка (заказчик)', role: 'customer' }, new Date().toISOString());
      saveProjectTeam({
        ...emptyProjectTeam(projectId, projectCode),
        members: [member],
        currentMemberId: member.id,
      });
      const originalNumber = act.actNumber;
      let deniedMessage = '';
      let denied = false;
      try {
        await ptoRepository.saveAct({
          ...act,
          actNumber: `${originalNumber}-ИЗМ`,
          updatedAt: new Date().toISOString(),
          revision: act.revision + 1,
        });
      } catch (error) {
        if (!(error instanceof ReadOnlyAccessError)) throw error;
        denied = true;
        deniedMessage = error.message;
      }
      const stored = (await ptoRepository.listActs(projectId)).find(item => item.id === act.id);
      if (!denied) throw new Error('Запись акта для роли «просмотр» не была отклонена.');
      if (!stored || stored.actNumber !== originalNumber) {
        throw new Error('Данные акта изменились несмотря на запрет записи.');
      }
      if (!/просмотр/i.test(deniedMessage)) {
        throw new Error(`Неожиданная ошибка запрета записи: ${deniedMessage}`);
      }
      return 'Роль «Заказчик / технадзор» получила отказ записи (режим просмотра), акт в базе не изменился.';
    });
    // Снимаем демо-роль сразу после проверки, чтобы следующие шаги шли без ограничений.
    removeStorageKey(`eo-team:${projectId}`);
    notifyTeamChanged();
  }

  // 6. Слияние снимка синхронизации: облачное обновление применяется, локальная запись сохраняется.
  if (!projectId) {
    skipStep('sync-merge', 'Пропущено: демо-проект не создан.');
  } else {
    await runStep('sync-merge', async () => {
      const baseline = await collectProjectSyncSnapshot(projectId);
      const baseAct = baseline.collections.acts[0];
      if (!baseAct) throw new Error('В снимке синхронизации нет актов.');
      const remote = JSON.parse(JSON.stringify(baseline)) as typeof baseline;
      const remoteStamp = new Date(Date.now() + 60_000).toISOString();
      const remoteDescription = `${baseAct.workDescription} · слияние из облака`;
      remote.collections.acts = remote.collections.acts.map(act => (
        act.id === baseAct.id
          ? { ...act, revision: act.revision + 5, updatedAt: remoteStamp, workDescription: remoteDescription }
          : act
      ));
      const remoteInspection: FieldInspectionRecord = {
        id: crypto.randomUUID(),
        projectId,
        elementId: null,
        kind: 'defect',
        title: 'Облачное замечание самопроверки',
        locationAxis: 'Ось 1',
        description: 'Проверка слияния снимка синхронизации',
        normativeRef: 'СП 70.13330.2012',
        responsible: 'Самопроверка',
        dueDate: null,
        status: 'open',
        attachmentIds: [],
        createdAt: remoteStamp,
        updatedAt: remoteStamp,
        revision: 1,
      };
      remote.collections.inspections = [...remote.collections.inspections, remoteInspection];

      const localStamp = new Date().toISOString();
      const localInspection: FieldInspectionRecord = {
        id: crypto.randomUUID(),
        projectId,
        elementId: null,
        kind: 'defect',
        title: 'Локальное замечание самопроверки',
        locationAxis: 'Ось 2',
        description: 'Локальная запись должна сохраниться после слияния',
        normativeRef: 'СП 70.13330.2012',
        responsible: 'Самопроверка',
        dueDate: null,
        status: 'open',
        attachmentIds: [],
        createdAt: localStamp,
        updatedAt: localStamp,
        revision: 1,
      };
      await ptoRepository.saveInspection(localInspection);
      const local = await collectProjectSyncSnapshot(projectId);
      const merge = mergeSyncSnapshots(local, remote);
      await applySyncMerge(projectId, merge);
      const storedAct = (await ptoRepository.listActs(projectId)).find(act => act.id === baseAct.id);
      if (!storedAct || storedAct.workDescription !== remoteDescription) {
        throw new Error('Более новая облачная версия акта не применилась при слиянии.');
      }
      const inspections = await ptoRepository.listInspections(projectId);
      if (!inspections.some(item => item.id === localInspection.id)) {
        throw new Error('Локальная запись пропала после слияния снимка.');
      }
      if (!inspections.some(item => item.id === remoteInspection.id)) {
        throw new Error('Облачная запись не добавилась после слияния снимка.');
      }
      return `Снимок слит: добавлено ${merge.stats.added}, обновлено ${merge.stats.updated}, сохранено локальных ${merge.stats.keptLocal}; локальная и облачная записи на месте.`;
    });
  }

  // 7. Удалить демо-данные и локальные настройки.
  {
    const cleanupStarted = Date.now();
    try {
      if (!projectId) {
        recordStep('cleanup', 'passed', 'Демо-проект не создавался — очищать нечего.', Date.now() - cleanupStarted);
      } else {
        removeStorageKey(`eo-team:${projectId}`);
        removeStorageKey(`eo-cloud-sync-config:${projectId}`);
        removeStorageKey(`eo-cloud-sync-state:${projectId}`);
        removeStorageKey(`eo-cloud-sync-log:${projectId}`);
        notifyTeamChanged();
        await projectRepository.deleteProjectData(projectId);
        await projectRepository.deleteRegistryRows(projectId);
        const leftoverProject = await database.projects.get(projectId);
        const leftoverActs = await ptoRepository.listActs(projectId);
        const leftoverAttachments = await ptoRepository.listAttachments(projectId);
        if (leftoverProject || leftoverActs.length > 0 || leftoverAttachments.length > 0) {
          throw new Error('После очистки в базе остались демо-данные.');
        }
        recordStep('cleanup', 'passed', 'Демо-проект, его вложения и локальные настройки удалены из базы.', Date.now() - cleanupStarted);
      }
    } catch (error) {
      recordStep('cleanup', 'failed', error instanceof Error ? error.message : 'Не удалось удалить демо-данные.', Date.now() - cleanupStarted);
    }
  }

  return buildSelfCheckReport({
    startedAt,
    finishedAt: new Date().toISOString(),
    kitId: kit?.id ?? '',
    kitName: kit?.name ?? '',
    steps,
  });
}
