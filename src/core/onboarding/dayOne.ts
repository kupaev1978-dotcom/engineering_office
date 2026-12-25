/**
 * Пошаговый сценарий первого дня на «Обзоре»:
 * проект → ВОР → акт → подписание → том ИД. Шаги отмечаются автоматически
 * по данным активного проекта и ведут на нужный экран.
 */

export type DayOneStepId = 'project' | 'vor' | 'act' | 'sign' | 'id-kit';

export type DayOneStepTarget =
  | { page: 'projects' }
  | { page: 'documents'; screen: 'vor' | 'acts' | 'signing' | 'id-kit' };

export interface DayOneFacts {
  projectCount: number;
  activeProjectId: string;
  workItemCount: number;
  actCount: number;
  signedActCount: number;
  idKitDocumentsCount: number;
  idTransferSaved: boolean;
  idKitAssembled: boolean;
}

export interface DayOneStep {
  id: DayOneStepId;
  order: number;
  title: string;
  hint: string;
  done: boolean;
  target: DayOneStepTarget;
  actionLabel: string;
}

export interface DayOneProgress {
  steps: DayOneStep[];
  completedCount: number;
  totalCount: number;
  percent: number;
  allDone: boolean;
  currentStep: DayOneStep | null;
}

export const DAY_ONE_ID_KIT_KEY_PREFIX = 'eo-day-one-id-kit:';

/** Запоминает, что полный том ИД по проекту собран и выгружен (шаг 5). */
export function markIdKitAssembled(projectId: string): void {
  if (!projectId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${DAY_ONE_ID_KIT_KEY_PREFIX}${projectId}`, new Date().toISOString());
  } catch {
    /* хранилище недоступно — шаг останется доступным по данным проекта */
  }
}

/** Собран ли по проекту полный том ИД (локальная отметка действия). */
export function isIdKitAssembled(projectId: string): boolean {
  if (!projectId || typeof window === 'undefined') return false;
  try {
    return Boolean(window.localStorage.getItem(`${DAY_ONE_ID_KIT_KEY_PREFIX}${projectId}`));
  } catch {
    return false;
  }
}

/** Строит шаги первого дня и прогресс по фактическим данным проекта. */
export function buildDayOneProgress(facts: DayOneFacts): DayOneProgress {
  const hasProject = facts.projectCount > 0;
  const hasActiveProject = hasProject && Boolean(facts.activeProjectId);
  const workItemsDone = hasActiveProject && facts.workItemCount > 0;
  const actsDone = hasActiveProject && facts.actCount > 0;
  const signingDone = hasActiveProject && facts.signedActCount > 0;
  const idKitReadyByData = hasActiveProject
    && facts.workItemCount > 0
    && facts.actCount > 0
    && facts.signedActCount >= facts.actCount
    && facts.idKitDocumentsCount > 0;
  const idKitDone = hasActiveProject && (facts.idKitAssembled || facts.idTransferSaved || idKitReadyByData);

  const steps: DayOneStep[] = [
    {
      id: 'project',
      order: 1,
      title: 'Создать проект или выбрать стартовый набор',
      hint: hasProject
        ? 'Проект уже есть — можно переходить к наполнению ВОР.'
        : 'Откройте «Проекты и объекты»: создайте проект вручную или возьмите готовый стартовый набор, где уже есть ВОР, акты и документы.',
      done: hasProject,
      target: { page: 'projects' },
      actionLabel: 'Открыть проекты',
    },
    {
      id: 'vor',
      order: 2,
      title: 'Добавить ВОР',
      hint: !hasActiveProject
        ? 'Сначала создайте проект или выберите стартовый набор.'
        : 'Добавьте первую позицию ведомости объёмов работ вручную или импортируйте объёмы из 3D-модели.',
      done: workItemsDone,
      target: { page: 'documents', screen: 'vor' },
      actionLabel: 'Добавить ВОР',
    },
    {
      id: 'act',
      order: 3,
      title: 'Оформить акт',
      hint: !workItemsDone
        ? 'Сначала добавьте ВОР — акты оформляются по выполненным работам.'
        : 'Выберите бланк СП / РД, заполните работы и сохраните первый акт освидетельствования.',
      done: actsDone,
      target: { page: 'documents', screen: 'acts' },
      actionLabel: 'Оформить акт',
    },
    {
      id: 'sign',
      order: 4,
      title: 'Подписать',
      hint: !actsDone
        ? 'Сначала оформите акт — затем отметьте подписи сторон и даты.'
        : 'Откройте маршрут подписания и отметьте подписи сторон — акт станет «Подписано всеми сторонами».',
      done: signingDone,
      target: { page: 'documents', screen: 'signing' },
      actionLabel: 'Открыть подписание',
    },
    {
      id: 'id-kit',
      order: 5,
      title: 'Собрать том ИД',
      hint: !signingDone
        ? 'Подпишите акт, затем соберите комплект исполнительной документации в один том.'
        : 'Откройте «Комплект ИД» и выгрузите ZIP-том — шаг отметится автоматически.',
      done: idKitDone,
      target: { page: 'documents', screen: 'id-kit' },
      actionLabel: 'Собрать том ИД',
    },
  ];

  const completedCount = steps.filter(step => step.done).length;
  const totalCount = steps.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const currentStep = steps.find(step => !step.done) ?? null;

  return {
    steps,
    completedCount,
    totalCount,
    percent,
    allDone: completedCount === totalCount,
    currentStep,
  };
}
