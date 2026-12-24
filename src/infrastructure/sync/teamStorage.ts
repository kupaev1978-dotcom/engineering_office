import {
  emptyProjectTeam,
  normalizeProjectTeam,
  resolveCurrentMember,
  type ProjectTeam,
  type TeamMember,
  type TeamRole,
} from '../../core/pto/teamAccess';
import type { SyncMergeStats } from '../../core/pto/cloudSync';

const TEAM_PREFIX = 'eo-team:';
const SYNC_CONFIG_PREFIX = 'eo-cloud-sync-config:';
const SYNC_STATE_PREFIX = 'eo-cloud-sync-state:';
const SYNC_LOG_PREFIX = 'eo-cloud-sync-log:';
const DEVICE_ID_KEY = 'eo-sync-device-id';
const DEVICE_NAME_KEY = 'eo-sync-device-name';

export const TEAM_CHANGED_EVENT = 'eo-team-changed';

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function readJson<T>(key: string): T | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    return raw ? JSON.parse(raw) as T : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    /* переполнение или запрет хранилища — не прерываем работу экрана */
  }
}

function notifyTeamChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(TEAM_CHANGED_EVENT));
  } catch {
    /* ignore */
  }
}

export function loadProjectTeam(projectId: string): ProjectTeam | null {
  if (!projectId) return null;
  const raw = readJson<unknown>(`${TEAM_PREFIX}${projectId}`);
  if (!raw) return null;
  return normalizeProjectTeam(raw, projectId);
}

export function saveProjectTeam(team: ProjectTeam): void {
  if (!team.projectId) return;
  writeJson(`${TEAM_PREFIX}${team.projectId}`, { ...team, updatedAt: new Date().toISOString() });
  notifyTeamChanged();
}

export function ensureProjectTeam(projectId: string, projectCode = ''): ProjectTeam {
  const existing = loadProjectTeam(projectId);
  if (existing) return existing;
  return emptyProjectTeam(projectId, projectCode);
}

export function loadCurrentTeamMember(projectId: string): TeamMember | null {
  const team = loadProjectTeam(projectId);
  return team ? resolveCurrentMember(team, team.currentMemberId) : null;
}

export function loadCurrentTeamRole(projectId: string): TeamRole | null {
  return loadCurrentTeamMember(projectId)?.role ?? null;
}

export interface CloudSyncConfig {
  endpointUrl: string;
  token: string;
  room: string;
  autoSync: boolean;
  intervalSec: number;
}

export const DEFAULT_SYNC_CONFIG: CloudSyncConfig = {
  endpointUrl: '',
  token: '',
  room: '',
  autoSync: false,
  intervalSec: 60,
};

export const SYNC_INTERVAL_OPTIONS: readonly number[] = [30, 60, 300];

export function loadSyncConfig(projectId: string): CloudSyncConfig {
  if (!projectId) return { ...DEFAULT_SYNC_CONFIG };
  const raw = readJson<Partial<CloudSyncConfig>>(`${SYNC_CONFIG_PREFIX}${projectId}`);
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SYNC_CONFIG };
  const interval = typeof raw.intervalSec === 'number' && SYNC_INTERVAL_OPTIONS.includes(raw.intervalSec) ? raw.intervalSec : 60;
  return {
    endpointUrl: typeof raw.endpointUrl === 'string' ? raw.endpointUrl : '',
    token: typeof raw.token === 'string' ? raw.token : '',
    room: typeof raw.room === 'string' ? raw.room : '',
    autoSync: raw.autoSync === true,
    intervalSec: interval,
  };
}

export function saveSyncConfig(projectId: string, config: CloudSyncConfig): void {
  if (!projectId) return;
  writeJson(`${SYNC_CONFIG_PREFIX}${projectId}`, config);
}

export interface CloudSyncState {
  lastSyncAt: string | null;
  lastRevision: number;
  lastStatus: 'idle' | 'ok' | 'error';
  lastMessage: string;
  lastStats: SyncMergeStats | null;
}

export function loadSyncState(projectId: string): CloudSyncState {
  const raw = projectId ? readJson<Partial<CloudSyncState>>(`${SYNC_STATE_PREFIX}${projectId}`) : null;
  return {
    lastSyncAt: typeof raw?.lastSyncAt === 'string' ? raw.lastSyncAt : null,
    lastRevision: typeof raw?.lastRevision === 'number' && Number.isFinite(raw.lastRevision) ? raw.lastRevision : 0,
    lastStatus: raw?.lastStatus === 'ok' || raw?.lastStatus === 'error' ? raw.lastStatus : 'idle',
    lastMessage: typeof raw?.lastMessage === 'string' ? raw.lastMessage : '',
    lastStats: raw?.lastStats && typeof raw.lastStats === 'object' ? raw.lastStats : null,
  };
}

export function saveSyncState(projectId: string, state: CloudSyncState): void {
  if (!projectId) return;
  writeJson(`${SYNC_STATE_PREFIX}${projectId}`, state);
}

export type CloudSyncLogDirection = 'both' | 'pull' | 'push' | 'check' | 'file-export' | 'file-import';

export interface CloudSyncLogEntry {
  id: string;
  at: string;
  direction: CloudSyncLogDirection;
  ok: boolean;
  message: string;
  stats?: SyncMergeStats | null;
}

export const CLOUD_SYNC_DIRECTION_LABELS: Record<CloudSyncLogDirection, string> = {
  both: 'Синхронизация',
  pull: 'Получение из облака',
  push: 'Отправка в облако',
  check: 'Проверка соединения',
  'file-export': 'Выгрузка снимка',
  'file-import': 'Загрузка снимка',
};

export function loadSyncLog(projectId: string): CloudSyncLogEntry[] {
  const list = projectId ? readJson<CloudSyncLogEntry[]>(`${SYNC_LOG_PREFIX}${projectId}`) : null;
  if (!Array.isArray(list)) return [];
  return list.filter(entry => entry && typeof entry === 'object').slice(0, 12);
}

export function appendSyncLog(projectId: string, entry: CloudSyncLogEntry): CloudSyncLogEntry[] {
  if (!projectId) return [];
  const next = [entry, ...loadSyncLog(projectId)].slice(0, 12);
  writeJson(`${SYNC_LOG_PREFIX}${projectId}`, next);
  return next;
}

export function getDeviceId(): string {
  const store = storage();
  if (!store) return 'device-local';
  try {
    let id = store.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      store.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'device-local';
  }
}

export function getDeviceName(): string {
  const store = storage();
  if (!store) return 'Моё устройство';
  try {
    return store.getItem(DEVICE_NAME_KEY)?.trim() || 'Моё устройство';
  } catch {
    return 'Моё устройство';
  }
}

export function setDeviceName(name: string): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(DEVICE_NAME_KEY, name.trim() || 'Моё устройство');
  } catch {
    /* ignore */
  }
}
