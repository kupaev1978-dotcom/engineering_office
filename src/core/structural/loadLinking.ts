export type LoadTransferSource = 'beam-bending' | 'frame-2d' | 'manual';

export interface LoadTransferEntry {
  id: string;
  projectId: string;
  sourceModule: LoadTransferSource;
  sourceTitle: string;
  supportLabel: string;
  axialForceKN: number;
  shearForceKN: number;
  momentKNM: number;
  createdAt: string;
}

const LOAD_TRANSFER_STORAGE_KEY = 'eo-load-transfer-bus-v1';
const LOAD_TRANSFER_EVENT = 'eo:load-transfers-changed';

function readStorage(): LoadTransferEntry[] {
  try {
    const raw = window.localStorage.getItem(LOAD_TRANSFER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as LoadTransferEntry[]) : [];
  } catch {
    return [];
  }
}

export function listLoadTransfers(projectId?: string): LoadTransferEntry[] {
  const all = readStorage();
  if (!projectId) return all;
  return all.filter(item => item.projectId === projectId);
}

export function publishLoadTransfer(entry: Omit<LoadTransferEntry, 'id' | 'createdAt'>): LoadTransferEntry {
  const created: LoadTransferEntry = {
    ...entry,
    id: `lt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  };
  try {
    const existing = readStorage();
    // Keep up to 24 latest transfers per workspace
    const next = [created, ...existing].slice(0, 24);
    window.localStorage.setItem(LOAD_TRANSFER_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(LOAD_TRANSFER_EVENT, { detail: created }));
  } catch {
    // Игнорируем ошибки записи (приватный режим, переполнение, отключённые cookies)
  }
  return created;
}

export function removeLoadTransfer(id: string): void {
  try {
    const next = readStorage().filter(item => item.id !== id);
    window.localStorage.setItem(LOAD_TRANSFER_STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(LOAD_TRANSFER_EVENT, { detail: null }));
  } catch {
    // Игнорируем ошибки записи
  }
}

export function subscribeLoadTransfers(handler: () => void): () => void {
  const listener = () => handler();
  window.addEventListener(LOAD_TRANSFER_EVENT, listener);
  return () => window.removeEventListener(LOAD_TRANSFER_EVENT, listener);
}
