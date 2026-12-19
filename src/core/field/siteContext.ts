export interface SiteWalkContext {
  projectId: string;
  levelLabel: string;
  axisZone: string;
  elementId: string;
  inspectorName: string;
  updatedAt: string;
}

const SITE_CONTEXT_STORAGE_KEY = 'eo-site-walk-context-v1';
const SITE_CONTEXT_EVENT = 'eo:site-context-changed';

function defaultContext(projectId = ''): SiteWalkContext {
  return {
    projectId,
    levelLabel: 'Этаж 1',
    axisZone: 'Оси А–Г / 1–4',
    elementId: '',
    inspectorName: '',
    updatedAt: new Date().toISOString(),
  };
}

function readAllContexts(): Record<string, SiteWalkContext> {
  try {
    const raw = window.localStorage.getItem(SITE_CONTEXT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SiteWalkContext>) : {};
  } catch {
    // В приватном режиме / при переполнении localStorage возвращаем пустой объект
    return {};
  }
}

export function loadSiteWalkContext(projectId: string): SiteWalkContext {
  if (!projectId) return defaultContext('');
  const map = readAllContexts();
  return map[projectId] ? { ...defaultContext(projectId), ...map[projectId], projectId } : defaultContext(projectId);
}

export function saveSiteWalkContext(ctx: SiteWalkContext): SiteWalkContext {
  const next: SiteWalkContext = {
    ...ctx,
    updatedAt: new Date().toISOString(),
  };
  try {
    const map = readAllContexts();
    const key = next.projectId || '__default__';
    map[key] = next;
    window.localStorage.setItem(SITE_CONTEXT_STORAGE_KEY, JSON.stringify(map));
    window.dispatchEvent(new CustomEvent(SITE_CONTEXT_EVENT, { detail: next }));
  } catch {
    // Игнорируем ошибки записи (приватный режим, переполнение, отключённые cookies)
  }
  return next;
}

export function subscribeSiteWalkContext(handler: (ctx: SiteWalkContext) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<SiteWalkContext>).detail;
    if (detail) handler(detail);
  };
  window.addEventListener(SITE_CONTEXT_EVENT, listener);
  return () => window.removeEventListener(SITE_CONTEXT_EVENT, listener);
}
