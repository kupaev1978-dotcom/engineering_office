import type { Table } from 'dexie';
import { database, DATABASE_SCHEMA_VERSION } from '../database/database';
import { emptyProjectTeam, type ProjectTeam } from '../../core/pto/teamAccess';
import {
  CLOUD_SYNC_FORMAT,
  CLOUD_SYNC_SNAPSHOT_FORMAT,
  CLOUD_SYNC_VERSION,
  buildCloudSyncUrl,
  computeSyncSnapshotHash,
  countSyncSnapshotRecords,
  mergeSyncSnapshots,
  normalizeCloudSyncEnvelope,
  normalizeSyncSnapshot,
  type CloudSyncEnvelope,
  type ProjectSyncSnapshot,
  type SyncMergeResult,
  type SyncMergeStats,
} from '../../core/pto/cloudSync';
import { utf8 } from '../backup/zip';
import { getDeviceId, getDeviceName, loadProjectTeam, saveProjectTeam, type CloudSyncConfig } from './teamStorage';

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Собирает снимок всех данных проекта ПТО для облачной синхронизации. */
export async function collectProjectSyncSnapshot(projectId: string): Promise<ProjectSyncSnapshot> {
  const [
    project,
    objects, buildings, levels, elements,
    acts, participants, workItems, acceptances, inspections, attachments,
    pourLogs, batches, geodetic, weldingLogs, schedule, drawingMarkups,
    ttkTemplates, kokkInspections, pprDocuments, idTransfer, notices, testReports, installLogs,
  ] = await Promise.all([
    database.projects.get(projectId),
    database.objects.where('projectId').equals(projectId).toArray(),
    database.buildings.where('projectId').equals(projectId).toArray(),
    database.levels.where('projectId').equals(projectId).toArray(),
    database.elements.where('projectId').equals(projectId).toArray(),
    database.executiveActs.where('projectId').equals(projectId).toArray(),
    database.projectParticipants.get(projectId),
    database.ptoWorkItems.where('projectId').equals(projectId).toArray(),
    database.workAcceptances.where('projectId').equals(projectId).toArray(),
    database.fieldInspections.where('projectId').equals(projectId).toArray(),
    database.fieldAttachments.where('projectId').equals(projectId).toArray(),
    database.concretePourLogs.where('projectId').equals(projectId).toArray(),
    database.materialBatches.where('projectId').equals(projectId).toArray(),
    database.geodeticMeasurements.where('projectId').equals(projectId).toArray(),
    database.weldingLogs.where('projectId').equals(projectId).toArray(),
    database.ptoScheduleItems.where('projectId').equals(projectId).toArray(),
    database.drawingMarkups.where('projectId').equals(projectId).toArray(),
    database.ttkTemplates.where('projectId').equals(projectId).toArray(),
    database.kokkInspections.where('projectId').equals(projectId).toArray(),
    database.pprDocuments.where('projectId').equals(projectId).toArray(),
    database.idTransferActs.get(projectId),
    database.constructionNotices.where('projectId').equals(projectId).toArray(),
    database.testReports.where('projectId').equals(projectId).toArray(),
    database.installLogs.where('projectId').equals(projectId).toArray(),
  ]);
  const team = loadProjectTeam(projectId);
  return {
    projectId,
    projectCode: project?.code ?? '',
    projectName: project?.name ?? '',
    exportedAt: new Date().toISOString(),
    schemaVersion: DATABASE_SCHEMA_VERSION,
    project: project ?? null,
    collections: {
      objects, buildings, levels, elements,
      acts, participants: participants ? [participants] : [],
      workItems, acceptances, inspections, attachments,
      pourLogs, batches, geodetic, weldingLogs, schedule, drawingMarkups,
      ttkTemplates, kokkInspections, pprDocuments,
      idTransfers: idTransfer ? [idTransfer] : [],
      notices, testReports, installLogs,
    },
    team: team
      ? {
        teamName: team.teamName || project?.name || '',
        syncRoom: team.syncRoom || project?.code || '',
        members: team.members,
      }
      : null,
  };
}

/** Записывает в локальную базу записи, принятые из облака при слиянии. */
export async function applySyncMerge(projectId: string, result: SyncMergeResult): Promise<void> {
  const changed = result.changed;
  const putRows = async <T,>(table: Table<T, string>, rows: unknown[] | undefined) => {
    if (rows && rows.length > 0) await table.bulkPut(rows as T[]);
  };
  await database.transaction('rw', [
    database.projects,
    database.objects, database.buildings, database.levels, database.elements,
    database.executiveActs, database.projectParticipants, database.ptoWorkItems, database.workAcceptances,
    database.fieldInspections, database.fieldAttachments, database.concretePourLogs, database.materialBatches,
    database.geodeticMeasurements, database.weldingLogs, database.ptoScheduleItems, database.drawingMarkups,
    database.ttkTemplates, database.kokkInspections, database.pprDocuments, database.idTransferActs,
    database.constructionNotices, database.testReports, database.installLogs,
  ], async () => {
    if (result.changedProject) await database.projects.put(result.changedProject);
    await putRows(database.objects, changed.objects);
    await putRows(database.buildings, changed.buildings);
    await putRows(database.levels, changed.levels);
    await putRows(database.elements, changed.elements);
    await putRows(database.executiveActs, changed.acts);
    await putRows(database.projectParticipants, changed.participants);
    await putRows(database.ptoWorkItems, changed.workItems);
    await putRows(database.workAcceptances, changed.acceptances);
    await putRows(database.fieldInspections, changed.inspections);
    await putRows(database.fieldAttachments, changed.attachments);
    await putRows(database.concretePourLogs, changed.pourLogs);
    await putRows(database.materialBatches, changed.batches);
    await putRows(database.geodeticMeasurements, changed.geodetic);
    await putRows(database.weldingLogs, changed.weldingLogs);
    await putRows(database.ptoScheduleItems, changed.schedule);
    await putRows(database.drawingMarkups, changed.drawingMarkups);
    await putRows(database.ttkTemplates, changed.ttkTemplates);
    await putRows(database.kokkInspections, changed.kokkInspections);
    await putRows(database.pprDocuments, changed.pprDocuments);
    await putRows(database.idTransferActs, changed.idTransfers);
    await putRows(database.constructionNotices, changed.notices);
    await putRows(database.testReports, changed.testReports);
    await putRows(database.installLogs, changed.installLogs);
  });

  const mergedTeam = result.merged.team;
  if (mergedTeam) {
    const localTeam = loadProjectTeam(projectId);
    const hasRemoteTeamData = mergedTeam.members.length > 0 || mergedTeam.teamName.trim() !== '' || mergedTeam.syncRoom.trim() !== '';
    const teamChanged = !localTeam || result.changedTeam.length > 0 || (localTeam.members.length !== mergedTeam.members.length);
    if (teamChanged && hasRemoteTeamData) {
      const base: ProjectTeam = localTeam ?? emptyProjectTeam(projectId);
      saveProjectTeam({
        ...base,
        teamName: base.teamName || mergedTeam.teamName,
        syncRoom: base.syncRoom || mergedTeam.syncRoom,
        members: mergedTeam.members,
      });
    }
  }
}

const REQUEST_TIMEOUT_MS = 20_000;

function authHeaders(config: CloudSyncConfig): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const token = config.token.trim();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function cloudFetch(url: string, init: RequestInit): Promise<Response> {
  if (typeof fetch !== 'function') throw new Error('Браузер не поддерживает сетевые запросы для облачной синхронизации.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Превышено время ожидания ответа облачного шлюза (20 с).');
    }
    throw new Error(error instanceof Error ? `Сетевая ошибка: ${error.message}` : 'Сетевая ошибка облачной синхронизации.');
  } finally {
    clearTimeout(timer);
  }
}

async function errorSnippet(response: Response): Promise<string> {
  try {
    const text = (await response.text()).trim();
    return text ? `: ${text.slice(0, 160)}` : '';
  } catch {
    return '';
  }
}

/** Получает последний снимок проекта из облачного шлюза; null — снимка ещё нет (404). */
export async function fetchRemoteEnvelope(config: CloudSyncConfig, projectId: string): Promise<CloudSyncEnvelope | null> {
  const url = buildCloudSyncUrl(config.endpointUrl, config.room, projectId);
  const response = await cloudFetch(url, { method: 'GET', headers: authHeaders(config) });
  if (response.status === 404) return null;
  if (response.status === 401 || response.status === 403) {
    throw new Error(`Облачный шлюз отклонил доступ (HTTP ${response.status}). Проверьте токен доступа.`);
  }
  if (!response.ok) {
    throw new Error(`Облачный шлюз вернул ошибку HTTP ${response.status}${await errorSnippet(response)}.`);
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error('Облачный шлюз вернул не JSON — проверьте адрес и протокол синхронизации.');
  }
  const envelope = normalizeCloudSyncEnvelope(body, projectId);
  if (envelope.snapshotHash) {
    const actual = await computeSyncSnapshotHash(envelope.snapshot);
    if (actual !== envelope.snapshotHash) {
      throw new Error('Контрольная сумма облачного снимка не совпадает — снимок повреждён или изменён на сервере.');
    }
  }
  return envelope;
}

export interface CloudSyncPushResult {
  revision: number;
  conflict: CloudSyncEnvelope | null;
}

/** Отправляет снимок в облачный шлюз. При 409 возвращает актуальный облачный конверт для повторного слияния. */
export async function pushRemoteEnvelope(config: CloudSyncConfig, envelope: CloudSyncEnvelope): Promise<CloudSyncPushResult> {
  const url = buildCloudSyncUrl(config.endpointUrl, config.room, envelope.projectId);
  const headers: Record<string, string> = {
    ...authHeaders(config),
    'Content-Type': 'application/json',
    'X-Eo-Sync-Format': String(CLOUD_SYNC_VERSION),
    'X-Eo-Sync-Room': envelope.room,
    'X-Eo-Sync-Device': envelope.deviceName,
    'X-Eo-Sync-Revision': String(envelope.revision),
    'X-Eo-Sync-Base-Revision': String(envelope.baseRevision),
  };
  const response = await cloudFetch(url, { method: 'PUT', headers, body: JSON.stringify(envelope) });
  if (response.status === 409) {
    let conflict: CloudSyncEnvelope | null = null;
    try {
      const body = await response.json() as unknown;
      const raw = isRecordLike(body) && isRecordLike(body.envelope) ? body.envelope : body;
      conflict = normalizeCloudSyncEnvelope(raw, envelope.projectId);
    } catch {
      conflict = null;
    }
    return { revision: envelope.revision, conflict };
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(`Облачный шлюз отклонил запись (HTTP ${response.status}). Проверьте токен доступа.`);
  }
  if (!response.ok) {
    throw new Error(`Облачный шлюз не принял снимок (HTTP ${response.status}${await errorSnippet(response)}).`);
  }
  let revision = envelope.revision;
  try {
    const body = await response.json() as unknown;
    if (isRecordLike(body) && typeof body.revision === 'number' && Number.isFinite(body.revision)) {
      revision = Math.floor(body.revision);
    }
  } catch {
    /* пустой ответ — оставляем ревизию отправленного конверта */
  }
  return { revision, conflict: null };
}

export type CloudSyncDirection = 'both' | 'pull' | 'push';

export interface CloudSyncRunResult {
  ok: boolean;
  at: string;
  direction: CloudSyncDirection;
  message: string;
  stats: SyncMergeStats | null;
  revision: number;
  pushed: boolean;
  pulled: boolean;
}

async function buildEnvelope(
  snapshot: ProjectSyncSnapshot,
  config: CloudSyncConfig,
  revision: number,
  baseRevision: number,
): Promise<CloudSyncEnvelope> {
  const room = config.room.trim() || snapshot.team?.syncRoom || snapshot.projectCode || snapshot.projectId.slice(0, 8);
  return {
    format: CLOUD_SYNC_FORMAT,
    version: CLOUD_SYNC_VERSION,
    room,
    projectId: snapshot.projectId,
    projectName: snapshot.projectName,
    deviceId: getDeviceId(),
    deviceName: getDeviceName(),
    revision,
    baseRevision,
    updatedAt: new Date().toISOString(),
    snapshotHash: await computeSyncSnapshotHash(snapshot),
    snapshot,
  };
}

function buildMergeMessage(prefix: string, stats: SyncMergeStats): string {
  return `${prefix}: добавлено ${stats.added}, обновлено ${stats.updated}, конфликтов решено ${stats.conflicts}, локальных записей вне облака ${stats.keptLocal}.`;
}

/** Полная или односторонняя синхронизация проекта с облачным шлюзом. */
export async function runCloudSync(
  projectId: string,
  config: CloudSyncConfig,
  direction: CloudSyncDirection,
): Promise<CloudSyncRunResult> {
  const nowIso = () => new Date().toISOString();
  if (!projectId) throw new Error('Проект не выбран.');
  if (!config.endpointUrl.trim()) throw new Error('Укажите адрес облачного шлюза синхронизации (https).');

  const localSnapshot = await collectProjectSyncSnapshot(projectId);
  const remote = await fetchRemoteEnvelope(config, projectId);

  if (!remote) {
    if (direction === 'pull') {
      return {
        ok: true,
        at: nowIso(),
        direction,
        message: 'В облаке ещё нет снимка этого проекта — отправьте данные с устройства.',
        stats: null,
        revision: 0,
        pushed: false,
        pulled: false,
      };
    }
    const envelope = await buildEnvelope(localSnapshot, config, 1, 0);
    const push = await pushRemoteEnvelope(config, envelope);
    if (push.conflict) throw new Error('На сервере уже есть снимок проекта — выполните полную синхронизацию.');
    const records = countSyncSnapshotRecords(localSnapshot);
    return {
      ok: true,
      at: nowIso(),
      direction,
      message: `Снимок проекта отправлен в облако (записей: ${records}, ревизия ${push.revision}).`,
      stats: null,
      revision: push.revision,
      pushed: true,
      pulled: false,
    };
  }

  if (direction === 'push') {
    const envelope = await buildEnvelope(localSnapshot, config, remote.revision + 1, remote.revision);
    const push = await pushRemoteEnvelope(config, envelope);
    if (push.conflict) throw new Error('На сервере уже есть более новая версия — выполните полную синхронизацию.');
    const records = countSyncSnapshotRecords(localSnapshot);
    return {
      ok: true,
      at: nowIso(),
      direction,
      message: `Данные устройства отправлены в облако (записей: ${records}, ревизия ${push.revision}).`,
      stats: null,
      revision: push.revision,
      pushed: true,
      pulled: false,
    };
  }

  let baseSnapshot = localSnapshot;
  let baseRemote = remote;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const merge = mergeSyncSnapshots(baseSnapshot, baseRemote.snapshot);
    await applySyncMerge(projectId, merge);
    if (direction === 'pull') {
      return {
        ok: true,
        at: nowIso(),
        direction,
        message: buildMergeMessage('Получено из облака', merge.stats),
        stats: merge.stats,
        revision: baseRemote.revision,
        pushed: false,
        pulled: true,
      };
    }
    const envelope = await buildEnvelope(merge.merged, config, baseRemote.revision + 1, baseRemote.revision);
    const push = await pushRemoteEnvelope(config, envelope);
    if (!push.conflict) {
      return {
        ok: true,
        at: nowIso(),
        direction,
        message: buildMergeMessage('Синхронизировано с облаком', merge.stats),
        stats: merge.stats,
        revision: push.revision,
        pushed: true,
        pulled: true,
      };
    }
    baseSnapshot = await collectProjectSyncSnapshot(projectId);
    const fresh = await fetchRemoteEnvelope(config, projectId);
    if (!fresh) {
      const retryEnvelope = await buildEnvelope(merge.merged, config, 1, 0);
      const retryPush = await pushRemoteEnvelope(config, retryEnvelope);
      if (retryPush.conflict) continue;
      return {
        ok: true,
        at: nowIso(),
        direction,
        message: buildMergeMessage('Синхронизировано с облаком', merge.stats),
        stats: merge.stats,
        revision: retryPush.revision,
        pushed: true,
        pulled: true,
      };
    }
    baseRemote = fresh;
  }
  throw new Error('Не удалось согласовать версии с облачным шлюзом за 3 попытки (конфликт ревизий).');
}

/** Сохраняет снимок синхронизации файлом (для облачного диска и переноса между устройствами). */
export async function exportSyncSnapshotFile(projectId: string): Promise<{ fileName: string; blob: Blob }> {
  const snapshot = await collectProjectSyncSnapshot(projectId);
  const safeCode = (snapshot.projectCode || 'project').replace(/[^\p{L}\p{N}-]+/gu, '_');
  const today = new Date().toISOString().slice(0, 10);
  const doc = {
    format: CLOUD_SYNC_SNAPSHOT_FORMAT,
    version: CLOUD_SYNC_VERSION,
    exportedAt: new Date().toISOString(),
    snapshot,
  };
  return {
    fileName: `sync-${safeCode}-${today}.json`,
    blob: new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json;charset=utf-8' }),
  };
}

/** Загружает снимок синхронизации из файла и сливает с локальными данными проекта. */
export async function importSyncSnapshotFile(projectId: string, file: Blob): Promise<SyncMergeStats> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let parsed: unknown;
  try {
    parsed = JSON.parse(utf8.decode(bytes));
  } catch {
    throw new Error('Файл снимка синхронизации не является корректным JSON.');
  }
  if (!isRecordLike(parsed)) throw new Error('Файл снимка синхронизации не распознан.');
  let remote: ProjectSyncSnapshot;
  if (parsed.format === CLOUD_SYNC_FORMAT) {
    remote = normalizeCloudSyncEnvelope(parsed, projectId).snapshot;
  } else if (parsed.format === CLOUD_SYNC_SNAPSHOT_FORMAT && 'snapshot' in parsed) {
    remote = normalizeSyncSnapshot(parsed.snapshot, projectId);
  } else if ('collections' in parsed) {
    remote = normalizeSyncSnapshot(parsed, projectId);
  } else {
    throw new Error('Формат файла снимка не поддерживается (ожидается engineering-office-pro-sync-snapshot).');
  }
  const local = await collectProjectSyncSnapshot(projectId);
  const merge = mergeSyncSnapshots(local, remote);
  await applySyncMerge(projectId, merge);
  return merge.stats;
}
