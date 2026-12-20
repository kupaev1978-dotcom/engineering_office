import { useCallback, useEffect, useState } from 'react';

/**
 * Маршрут приложения: страница рабочего пространства и, если открыт,
 * вложенный экран инструмента (например, «ТТК и КОКК» внутри «Документов и ПТО»).
 */
export type ScreenRoute = { page: string; screen?: string };

/** Последний экран запоминаем: перезагрузка и потеря хэша не выбрасывают на «Обзор». */
const ROUTE_STORAGE_KEY = 'eo-route';

/** Разбирает хэш вида `#/documents/ttk-kokk`. */
export function parseHash(hash: string): ScreenRoute | null {
  const clean = hash.replace(/^#\/?/, '').trim();
  if (!clean) return null;
  const [page, screen] = clean.split('/');
  if (!page) return null;
  return { page: decodeURIComponent(page), screen: screen ? decodeURIComponent(screen) : undefined };
}

/** Собирает хэш маршрута: `#/documents` или `#/documents/ttk-kokk`. */
export function buildHash(page: string, screen?: string): string {
  return screen ? `#/${page}/${encodeURIComponent(screen)}` : `#/${page}`;
}

function readStoredRoute(): ScreenRoute | null {
  try {
    const raw = window.sessionStorage.getItem(ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ScreenRoute;
    return parsed && typeof parsed.page === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

function storeRoute(route: ScreenRoute): void {
  try {
    window.sessionStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(route));
  } catch {
    /* хранилище недоступно — маршрут просто не запомнится */
  }
}

/**
 * Маршрут на основе хэша: системный «назад» и свайп от края экрана
 * возвращают на предыдущий шаг, а не закрывают приложение.
 */
export function useHashRoute(fallbackPage: string) {
  const [route, setRoute] = useState<ScreenRoute>(
    () => parseHash(window.location.hash) ?? readStoredRoute() ?? { page: fallbackPage },
  );

  useEffect(() => {
    storeRoute(route);
  }, [route]);

  useEffect(() => {
    const sync = () => {
      setRoute(parseHash(window.location.hash) ?? { page: fallbackPage });
      // Переход по маршруту (в т.ч. системный «назад») начинается с начала экрана.
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [fallbackPage]);

  // Стартовая запись: прямой вход на экран получает «назад» на страницу-хаб.
  useEffect(() => {
    const restored = parseHash(window.location.hash) ?? readStoredRoute();
    if (!restored) {
      window.history.replaceState({ eo: true }, '', buildHash(fallbackPage));
      return;
    }
    if (restored.screen) {
      window.history.replaceState({ eo: true }, '', buildHash(restored.page));
      window.history.pushState({ eo: true }, '', buildHash(restored.page, restored.screen));
    } else {
      window.history.replaceState({ eo: true }, '', buildHash(restored.page));
    }
  }, [fallbackPage]);

  const go = useCallback((page: string, screen?: string) => {
    const next = buildHash(page, screen);
    if (window.location.hash !== next) window.history.pushState({ eo: true }, '', next);
    setRoute({ page, screen });
    window.scrollTo({ top: 0 });
  }, []);

  const back = useCallback(() => {
    const current = parseHash(window.location.hash);
    if (current?.screen && window.history.state?.eo) {
      window.history.back();
      return;
    }
    const page = current?.page ?? fallbackPage;
    window.history.replaceState({ eo: true }, '', buildHash(page));
    setRoute({ page });
  }, [fallbackPage]);

  return { route, go, back };
}
