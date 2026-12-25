import type { DayOneProgress, DayOneStepId, DayOneStepTarget } from '../onboarding/dayOne';

/**
 * Пилотный режим главного экрана: короткий путь от ВОР до акта и тома ИД
 * и наглядный чек-лист готовности объекта к сдаче.
 */

export interface PilotReadinessItem {
  id: DayOneStepId;
  title: string;
  done: boolean;
  hint: string;
  actionLabel: string;
  target: DayOneStepTarget;
}

export interface PilotReadiness {
  items: PilotReadinessItem[];
  completedCount: number;
  totalCount: number;
  percent: number;
  next: PilotReadinessItem | null;
  ready: boolean;
}

export const PILOT_READINESS_TITLES: Record<DayOneStepId, string> = {
  project: 'Объект создан',
  vor: 'ВОР заполнен',
  act: 'Акт оформлен',
  sign: 'Акт подписан всеми сторонами',
  'id-kit': 'Том ИД готов к выгрузке',
};

/** Превращает шаги первого дня в чек-лист готовности к сдаче для пилотного экрана. */
export function buildPilotReadiness(progress: DayOneProgress): PilotReadiness {
  const items: PilotReadinessItem[] = progress.steps.map(step => ({
    id: step.id,
    title: PILOT_READINESS_TITLES[step.id] ?? step.title,
    done: step.done,
    hint: step.done ? 'Выполнено' : step.hint,
    actionLabel: step.actionLabel,
    target: step.target,
  }));
  const next = items.find(item => !item.done) ?? null;
  return {
    items,
    completedCount: progress.completedCount,
    totalCount: progress.totalCount,
    percent: progress.percent,
    next,
    ready: progress.allDone,
  };
}

export type PilotActionId = 'vor' | 'act' | 'id-kit';

export interface PilotActionMeta {
  id: PilotActionId;
  screen: 'vor' | 'acts' | 'id-kit';
  title: string;
  description: string;
}

export const PILOT_ACTIONS: readonly PilotActionMeta[] = [
  {
    id: 'vor',
    screen: 'vor',
    title: 'Добавить ВОР',
    description: 'Объёмы работ, расценки и материалы',
  },
  {
    id: 'act',
    screen: 'acts',
    title: 'Оформить акт',
    description: 'АОСР, АООК и АОУС по формам 344/пр',
  },
  {
    id: 'id-kit',
    screen: 'id-kit',
    title: 'Собрать том ИД',
    description: 'Опись, акты, сертификаты и ZIP-том',
  },
];
