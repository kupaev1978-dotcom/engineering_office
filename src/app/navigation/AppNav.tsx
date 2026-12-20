import { createContext, useContext, type ReactNode } from 'react';

/** Навигация приложения: страница рабочего пространства и открытый экран инструмента. */
export type AppNav = {
  page: string;
  screen?: string;
  go: (page: string, screen?: string) => void;
  back: () => void;
};

const noop = () => undefined;

const AppNavContext = createContext<AppNav>({ page: '', screen: undefined, go: noop, back: noop });

export function AppNavProvider({ value, children }: { value: AppNav; children: ReactNode }) {
  return <AppNavContext.Provider value={value}>{children}</AppNavContext.Provider>;
}

/** Доступ к маршруту из рабочего пространства: открыть экран, вернуться назад. */
export function useAppNav(): AppNav {
  return useContext(AppNavContext);
}
