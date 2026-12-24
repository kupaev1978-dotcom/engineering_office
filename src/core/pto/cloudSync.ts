import type { Building, ConstructionElement, ConstructionObject, Level, Project } from '../projects/model';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from './acts';
import type {
  DrawingOverlayMarkup,
  FieldAttachment,
  FieldInspectionRecord,
  WeldingLogEntry,
  WorkScheduleTask,
  WorkVolumeItem,
} from './model';
import type { WorkAcceptanceEntry, MaterialBatchRecord } from './workLogs';
import type { ConcretePourLog } from './concreteMaturity';
import type { GeodeticMeasurement } from './geodeticSurvey';
import type { CustomTtkTemplate, KokkInspectionRecord } from './ttkKokk';
import type { PprDocumentRecord } from './ppr';
import type { IdTransferRecord } from './idTransfer';
import type { ConstructionNoticeRecord } from './notices';
import type { TestReportRecord } from './testReports';
import type { InstallLogEntry } from './installLog';
import { normalizeTeamMember, type TeamMember } from './teamAccess';
import { utf8 } from '../../infrastructure/backup/zip';
import { sha256Hex } from '../../infrastructure/media/imageCompression';

export const CLOUD_SYNC_FORMAT = 'engineering-office-pro-sync';
export const CLOUD_SYNC_SNAPSHOT_FORMAT = 'engineering-office-pro-sync-snapshot';
export const CLOUD_SYNC_VERSION = 1;

export type SyncRecord = Record<string, unknown>;

/** Синхронизируемые данные проекта ПТО. */
export interface SyncCollections {
  objects: ConstructionObject[];
  buildings: Building[];
  levels: Level[];
  elements: ConstructionElement[];
  acts: ExecutiveActRecord[];
  participants: ProjectParticipantsTemplate[];
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  inspections: FieldInspectionRecord[];
  attachments: FieldAttachment[];
  pourLogs: ConcretePourLog[];
  batches: MaterialBatchRecord[];
  geodetic: GeodeticMeasurement[];
  weldingLogs: WeldingLogEntry[];
  schedule: WorkScheduleTask[];
  drawingMarkups: DrawingOverlayMarkup[];
  ttkTemplates: CustomTtkTemplate[];
  kokkInspections: KokkInspectionRecord[];
  pprDocuments: PprDocumentRecord[];
  idTransfers: IdTransferRecord[];
  notices: ConstructionNoticeRecord[];
  testReports: TestReportRecord[];
  installLogs: InstallLogEntry[];
}

export const SYNC_COLLECTION_KEYS = [
  'objects', 'buildings', 'levels', 'elements',
  'acts', 'participants', 'workItems', 'acceptances', 'inspections', 'attachments',
  'pourLogs', 'batches', 'geodetic', 'weldingLogs', 'schedule', 'drawingMarkups',
  'ttkTemplates', 'kokkInspections', 'pprDocuments', 'idTransfers', 'notices', 'testReports', 'installLogs',
] as const;

export type SyncCollectionKey = typeof SYNC_COLLECTION_KEYS[number];

export const SYNC_COLLECTION_LABELS: Record<SyncCollectionKey, string> = {
  objects: 'Объекты строительства',
  buildings: 'Здания и корпуса',
  levels: 'Этажи и отметки',
  elements: 'Конструктивные элементы',
  acts: 'Акты АОСР и АООК',
  participants: 'Участники и реквизиты проекта',
  workItems: 'Позиции ВОР',
  acceptances: 'Приёмки КС-6а',
  inspections: 'Замечания и журнал площадки',
  attachments: 'Фото, сканы и схемы',
  pourLogs: 'Заливки и прогрев бетона',
  batches: 'Входной контроль партий',
  geodetic: 'Геодезические замеры',
  weldingLogs: 'Журнал сварки',
  schedule: 'Календарный график',
  drawingMarkups: 'Отметки на чертежах',
  ttkTemplates: 'Пользовательские ТТК',
  kokkInspections: 'Карты КОКК',
  pprDocuments: 'Документы ППР',
  idTransfers: 'Акт приёма-передачи ИД',
  notices: 'Извещения о работах',
  testReports: 'Протоколы испытаний',
  installLogs: 'Журнал монтажных работ',
};

export interface SyncTeamSnapshot {
  teamName: string;
  syncRoom: string;
  members: TeamMember[];
}

export interface ProjectSyncSnapshot {
  projectId: string;
  projectCode: string;
  projectName: string;
  exportedAt: string;
  schemaVersion: number;
  project: Project | null;
  collections: SyncCollections;
  team: SyncTeamSnapshot | null;
}

export interface CloudSyncEnvelope {
  format: string;
  version: number;
  room: string;
  projectId: string;
  projectName: string;
  deviceId: string;
  deviceName: string;
  revision: number;
  baseRevision: number;
  updatedAt: string;
  snapshotHash: string;
  snapshot: ProjectSyncSnapshot;
}

export interface SyncMergeStats {
  /** Принято новых записей из облака. */
  added: number;
  /** Обновлено локальных записей более новыми из облака. */
  updated: number;
  /** Расхождения по одной записи, решённые в пользу более новой версии. */
  conflicts: number;
  /** Локальные записи, которых нет в облаке (будут отправлены). */
  keptLocal: number;
  /** Некорректных записей, пропущенных при слиянии. */
  skipped: number;
  localTotal: number;
  remoteTotal: number;
  mergedTotal: number;
}

export interface SyncMergeResult {
  merged: ProjectSyncSnapshot;
  stats: SyncMergeStats;
  /** Записи из облака, которые нужно записать в локальную базу. */
  changed: Partial<Record<SyncCollectionKey, SyncRecord[]>>;
  changedProject: Project | null;
  changedTeam: TeamMember[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function emptySyncCollections(): SyncCollections {
  return {
    objects: [], buildings: [], levels: [], elements: [],
    acts: [], participants: [], workItems: [], acceptances: [], inspections: [], attachments: [],
    pourLogs: [], batches: [], geodetic: [], weldingLogs: [], schedule: [], drawingMarkups: [],
    ttkTemplates: [], kokkInspections: [], pprDocuments: [], idTransfers: [], notices: [], testReports: [], installLogs: [],
  };
}

/** Ключ записи в коллекции: у участников и акта приёма-передачи ИД ключ — projectId. */
export function syncRecordId(collection: SyncCollectionKey | 'teamMembers', record: SyncRecord): string {
  if (collection === 'participants' || collection === 'idTransfers') {
    return typeof record.projectId === 'string' ? record.projectId : '';
  }
  if (typeof record.id === 'string') return record.id;
  if (typeof record.projectId === 'string') return record.projectId;
  return '';
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter(key => record[key] !== undefined).sort();
  return `{${keys.map(key => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(',')}}`;
}

export function isSameSyncRecord(left: SyncRecord, right: SyncRecord): boolean {
  return stableStringify(left) === stableStringify(right);
}

function recordRevision(record: SyncRecord): number | null {
  return typeof record.revision === 'number' && Number.isFinite(record.revision) ? record.revision : null;
}

function recordTime(record: SyncRecord): number {
  for (const key of ['updatedAt', 'createdAt']) {
    const value = record[key];
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

/** Положительное значение — входящая (облачная) запись новее локальной. */
export function isIncomingRecordNewer(localRecord: SyncRecord, incoming: SyncRecord): boolean {
  const localRev = recordRevision(localRecord);
  const incomingRev = recordRevision(incoming);
  if (localRev !== null && incomingRev !== null && localRev !== incomingRev) return incomingRev > localRev;
  return recordTime(incoming) > recordTime(localRecord);
}

function isIncomingProjectNewer(localProject: Project | null, incoming: Project): boolean {
  if (!localProject) return true;
  const localTime = Date.parse(localProject.updatedAt) || 0;
  const incomingTime = Date.parse(incoming.updatedAt) || 0;
  return incomingTime > localTime;
}

/** Слияние локального и облачного снимков: побеждает более новая ревизия или время изменения записи. */
export function mergeSyncSnapshots(local: ProjectSyncSnapshot, remote: ProjectSyncSnapshot): SyncMergeResult {
  const stats: SyncMergeStats = {
    added: 0, updated: 0, conflicts: 0, keptLocal: 0, skipped: 0,
    localTotal: 0, remoteTotal: 0, mergedTotal: 0,
  };
  const changed: Partial<Record<SyncCollectionKey, SyncRecord[]>> = {};
  const mergedCollections = emptySyncCollections();
  const mergedRaw = mergedCollections as unknown as Record<SyncCollectionKey, SyncRecord[]>;
  const localRaw = local.collections as unknown as Record<SyncCollectionKey, SyncRecord[]>;
  const remoteRaw = remote.collections as unknown as Record<SyncCollectionKey, SyncRecord[]>;

  const addChanged = (collection: SyncCollectionKey, record: SyncRecord) => {
    const bucket = changed[collection] ?? [];
    bucket.push(record);
    changed[collection] = bucket;
  };

  for (const collection of SYNC_COLLECTION_KEYS) {
    const localRows = Array.isArray(localRaw[collection]) ? localRaw[collection] : [];
    const remoteRows = Array.isArray(remoteRaw[collection]) ? remoteRaw[collection] : [];
    const localById = new Map<string, SyncRecord>();
    for (const row of localRows) {
      if (!isRecord(row)) { stats.skipped += 1; continue; }
      const id = syncRecordId(collection, row);
      if (!id) { stats.skipped += 1; continue; }
      localById.set(id, row);
    }
    const remoteById = new Map<string, SyncRecord>();
    for (const row of remoteRows) {
      if (!isRecord(row)) { stats.skipped += 1; continue; }
      const id = syncRecordId(collection, row);
      if (!id) { stats.skipped += 1; continue; }
      remoteById.set(id, row);
    }
    stats.localTotal += localRows.length;
    stats.remoteTotal += remoteRows.length;

    const mergedRows: SyncRecord[] = [];
    for (const [id, localRow] of localById) {
      const remoteRow = remoteById.get(id);
      if (!remoteRow) {
        mergedRows.push(localRow);
        stats.keptLocal += 1;
        continue;
      }
      if (isSameSyncRecord(localRow, remoteRow)) {
        mergedRows.push(localRow);
        continue;
      }
      stats.conflicts += 1;
      if (isIncomingRecordNewer(localRow, remoteRow)) {
        mergedRows.push(remoteRow);
        stats.updated += 1;
        addChanged(collection, remoteRow);
      } else {
        mergedRows.push(localRow);
      }
    }
    for (const [id, remoteRow] of remoteById) {
      if (localById.has(id)) continue;
      mergedRows.push(remoteRow);
      stats.added += 1;
      addChanged(collection, remoteRow);
    }
    mergedRaw[collection] = mergedRows;
    stats.mergedTotal += mergedRows.length;
  }

  let mergedProject = local.project;
  let changedProject: Project | null = null;
  if (remote.project) {
    if (local.project && isSameSyncRecord(local.project as unknown as SyncRecord, remote.project as unknown as SyncRecord)) {
      mergedProject = local.project;
    } else if (isIncomingProjectNewer(local.project, remote.project)) {
      mergedProject = remote.project;
      changedProject = remote.project;
      if (local.project) stats.conflicts += 1;
      stats.updated += 1;
    }
  }

  const changedTeam: TeamMember[] = [];
  let mergedTeam: SyncTeamSnapshot | null = local.team ? { ...local.team, members: [...local.team.members] } : null;
  const localMembers = local.team?.members ?? [];
  const remoteMembers = remote.team?.members ?? [];
  stats.localTotal += localMembers.length;
  stats.remoteTotal += remoteMembers.length;
  if (remote.team) {
    if (!mergedTeam) {
      mergedTeam = { teamName: remote.team.teamName, syncRoom: remote.team.syncRoom, members: [] };
    } else {
      if (!mergedTeam.teamName && remote.team.teamName) mergedTeam.teamName = remote.team.teamName;
      if (!mergedTeam.syncRoom && remote.team.syncRoom) mergedTeam.syncRoom = remote.team.syncRoom;
    }
    const byId = new Map(mergedTeam.members.map(member => [member.id, member]));
    for (const remoteMember of remoteMembers) {
      const localMember = localMembers.find(member => member.id === remoteMember.id);
      const existing = byId.get(remoteMember.id);
      if (!existing || !localMember) {
        byId.set(remoteMember.id, remoteMember);
        stats.added += 1;
        changedTeam.push(remoteMember);
        continue;
      }
      if (isSameSyncRecord(localMember as unknown as SyncRecord, remoteMember as unknown as SyncRecord)) continue;
      stats.conflicts += 1;
      const localTime = Date.parse(localMember.createdAt) || 0;
      const remoteTime = Date.parse(remoteMember.createdAt) || 0;
      if (remoteTime > localTime) {
        byId.set(remoteMember.id, remoteMember);
        stats.updated += 1;
        changedTeam.push(remoteMember);
      }
    }
    mergedTeam.members = [...byId.values()];
  }
  stats.mergedTotal += mergedTeam?.members.length ?? 0;

  const merged: ProjectSyncSnapshot = {
    projectId: local.projectId || remote.projectId,
    projectCode: mergedProject?.code ?? (local.projectCode || remote.projectCode),
    projectName: mergedProject?.name ?? (local.projectName || remote.projectName),
    exportedAt: new Date().toISOString(),
    schemaVersion: Math.max(local.schemaVersion || 0, remote.schemaVersion || 0) || local.schemaVersion,
    project: mergedProject,
    collections: mergedCollections,
    team: mergedTeam,
  };

  return {
    merged,
    stats,
    changed,
    changedProject,
    changedTeam,
  };
}

/** Проверка и нормализация снимка синхронизации (из облака или из файла). */
export function normalizeSyncSnapshot(raw: unknown, expectedProjectId?: string): ProjectSyncSnapshot {
  if (!isRecord(raw)) throw new Error('Снимок синхронизации не распознан.');
  const rawProjectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
  const projectId = rawProjectId || (expectedProjectId ?? '');
  if (!projectId) throw new Error('В снимке синхронизации не указан проект.');
  if (expectedProjectId && rawProjectId && rawProjectId !== expectedProjectId) {
    throw new Error('Снимок синхронизации относится к другому проекту.');
  }
  const rawCollections = raw.collections;
  if (!isRecord(rawCollections)) throw new Error('Снимок синхронизации не содержит данных проекта.');
  const collections = emptySyncCollections();
  const collectionsRaw = collections as unknown as Record<SyncCollectionKey, SyncRecord[]>;
  for (const collection of SYNC_COLLECTION_KEYS) {
    const value = rawCollections[collection];
    collectionsRaw[collection] = Array.isArray(value) ? value.filter(isRecord) : [];
  }
  const project = isRecord(raw.project) && typeof raw.project.id === 'string'
    ? raw.project as unknown as Project
    : null;
  let team: SyncTeamSnapshot | null = null;
  if (isRecord(raw.team)) {
    const members: TeamMember[] = [];
    if (Array.isArray(raw.team.members)) {
      for (const item of raw.team.members) {
        const member = normalizeTeamMember(item);
        if (member && !members.some(m => m.id === member.id)) members.push(member);
      }
    }
    team = {
      teamName: typeof raw.team.teamName === 'string' ? raw.team.teamName : '',
      syncRoom: typeof raw.team.syncRoom === 'string' ? raw.team.syncRoom : '',
      members,
    };
  }
  return {
    projectId,
    projectCode: typeof raw.projectCode === 'string' ? raw.projectCode : project?.code ?? '',
    projectName: typeof raw.projectName === 'string' ? raw.projectName : project?.name ?? '',
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : new Date().toISOString(),
    schemaVersion: typeof raw.schemaVersion === 'number' && Number.isFinite(raw.schemaVersion) ? raw.schemaVersion : 1,
    project,
    collections,
    team,
  };
}

/** Проверка и нормализация конверта облачной синхронизации. */
export function normalizeCloudSyncEnvelope(raw: unknown, expectedProjectId?: string): CloudSyncEnvelope {
  if (!isRecord(raw)) throw new Error('Ответ облачного шлюза не распознан.');
  if (raw.format !== CLOUD_SYNC_FORMAT) {
    throw new Error('Формат облачного снимка не распознан (ожидается engineering-office-pro-sync).');
  }
  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version !== CLOUD_SYNC_VERSION) {
    throw new Error(`Версия формата облачной синхронизации ${version} не поддерживается (нужна версия ${CLOUD_SYNC_VERSION}).`);
  }
  const snapshot = normalizeSyncSnapshot(raw.snapshot, expectedProjectId);
  const revision = typeof raw.revision === 'number' && Number.isFinite(raw.revision) && raw.revision > 0 ? Math.floor(raw.revision) : 1;
  return {
    format: CLOUD_SYNC_FORMAT,
    version,
    room: typeof raw.room === 'string' ? raw.room : '',
    projectId: snapshot.projectId,
    projectName: typeof raw.projectName === 'string' ? raw.projectName : snapshot.projectName,
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : '',
    deviceName: typeof raw.deviceName === 'string' ? raw.deviceName : '',
    revision,
    baseRevision: typeof raw.baseRevision === 'number' && Number.isFinite(raw.baseRevision) ? Math.max(0, Math.floor(raw.baseRevision)) : 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    snapshotHash: typeof raw.snapshotHash === 'string' ? raw.snapshotHash : '',
    snapshot,
  };
}

/** Контрольная сумма снимка по стабильной сериализации. */
export async function computeSyncSnapshotHash(snapshot: ProjectSyncSnapshot): Promise<string> {
  return sha256Hex(utf8.encode(stableStringify(snapshot)));
}

export function countSyncSnapshotRecords(snapshot: ProjectSyncSnapshot): number {
  const raw = snapshot.collections as unknown as Record<SyncCollectionKey, SyncRecord[]>;
  let total = 0;
  for (const collection of SYNC_COLLECTION_KEYS) total += Array.isArray(raw[collection]) ? raw[collection].length : 0;
  total += snapshot.team?.members.length ?? 0;
  return total;
}

/** Адрес шлюза синхронизации с параметрами комнаты и проекта. */
export function buildCloudSyncUrl(endpointUrl: string, room: string, projectId: string): string {
  const trimmed = endpointUrl.trim();
  if (!trimmed) throw new Error('Укажите адрес облачного шлюза синхронизации (https).');
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('Адрес облачного шлюза указан неверно.');
  }
  if (url.protocol !== 'https:') throw new Error('Адрес облачного шлюза должен начинаться с https://');
  if (room.trim()) url.searchParams.set('room', room.trim());
  if (projectId.trim()) url.searchParams.set('project', projectId.trim());
  return url.toString();
}

/** Описание протокола облачной синхронизации для скачивания и настройки шлюза. */
export function buildSyncProtocolDescription(): string {
  return `# Облачная синхронизация «Инженерный офис PRO»

Формат: \`${CLOUD_SYNC_FORMAT}\`, версия ${CLOUD_SYNC_VERSION}.
Синхронизируются данные ПТО по проекту: акты, участники, ВОР, приёмки, замечания, фото и сканы,
заливки, партии, геодезия, сварка, график, КК, ППР, извещения, протоколы, журнал монтажа и состав команды.

## Шлюз

Приложение обращается к указанному адресу (только HTTPS) двумя запросами:

- \`GET <адрес>?room=<код_команды>&project=<id_проекта>\` — получить последний снимок.
  Ответ: \`200 OK\` с JSON-конвертом либо \`404 Not Found\`, если снимка проекта в облаке ещё нет.
- \`PUT <адрес>?room=<код_команды>&project=<id_проекта>\` — записать снимок (тело — JSON-конверт).
  Ответ: \`200\` или \`201\` с JSON \`{ "ok": true, "revision": N }\`.
  Если версия на сервере уже изменилась — \`409 Conflict\` (клиент повторит слияние).

Заголовки запросов:

- \`Authorization: Bearer <токен>\` — если в настройках задан токен;
- \`Content-Type: application/json\`;
- \`X-Eo-Sync-Format: ${CLOUD_SYNC_VERSION}\`, \`X-Eo-Sync-Room\`, \`X-Eo-Sync-Device\`;
- \`X-Eo-Sync-Revision\` — ревизия отправляемого снимка, \`X-Eo-Sync-Base-Revision\` — ревизия, на которой основано изменение.

Шлюз должен разрешать CORS для страницы приложения (\`Access-Control-Allow-Origin\`,
\`Access-Control-Allow-Headers: Authorization, Content-Type, X-Eo-Sync-*\`, метод \`PUT\`).

## Конверт

\`\`\`json
{
  "format": "${CLOUD_SYNC_FORMAT}",
  "version": ${CLOUD_SYNC_VERSION},
  "room": "УЧ-01",
  "projectId": "…",
  "deviceId": "…",
  "deviceName": "iPhone прораба",
  "revision": 12,
  "baseRevision": 11,
  "updatedAt": "2026-12-24T09:00:00.000Z",
  "snapshotHash": "sha256 по стабильной JSON-сериализации снимка",
  "snapshot": {
    "projectId": "…",
    "project": { "id": "…", "code": "УЧ-01", "name": "…" },
    "collections": {
      "acts": [], "workItems": [], "inspections": [], "attachments": [],
      "kokkInspections": [], "testReports": [], "installLogs": [], "…": []
    },
    "team": { "teamName": "…", "syncRoom": "УЧ-01", "members": [] }
  }
}
\`\`\`

## Слияние

- Для каждой записи выбирается версия с большей ревизией (\`revision\`), а при равной ревизии — с более
  поздним \`updatedAt\` (для вложений — \`createdAt\`).
- Новые записи из облака добавляются в локальную базу; локальные записи, которых нет в облаке, отправляются на сервер.
- Расхождения по одной и той же записи считаются разрешёнными конфликтами и попадают в статистику синхронизации.
- Перед применением проверяется \`snapshotHash\`; при несовпадении снимок считается повреждённым.
- Удаления, выполненные на одном устройстве, не удаляют записи на других устройствах.

## Пример шлюза (Cloudflare Worker + KV)

\`\`\`js
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const key = \`\${url.searchParams.get('room') || 'default'}:\${url.searchParams.get('project') || 'default'}\`;
    if (request.method === 'GET') {
      const stored = await env.EO_SYNC.get(key);
      return stored ? new Response(stored, { headers: { 'content-type': 'application/json' } })
        : new Response('not found', { status: 404 });
    }
    if (request.method === 'PUT') {
      const body = await request.json();
      const current = await env.EO_SYNC.get(key, 'json');
      if (current && body.baseRevision !== current.revision) {
        return new Response(JSON.stringify(current), { status: 409, headers: { 'content-type': 'application/json' } });
      }
      const revision = (current?.revision || 0) + 1;
      const envelope = { ...body, revision };
      await env.EO_SYNC.put(key, JSON.stringify(envelope));
      return Response.json({ ok: true, revision });
    }
    return new Response('method not allowed', { status: 405 });
  },
};
\`\`\`

## Резервный вариант без шлюза

Снимок синхронизации можно скачать файлом \`.json\`, положить в облачный диск (iCloud Drive, Яндекс.Диск)
и загрузить на другом устройстве — слияние выполняется по тем же правилам.

Токен и адрес шлюза хранятся только в локальном хранилище устройства.
`;
}
