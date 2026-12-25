import {
  canEditArea,
  DOCUMENT_AREA_LABELS,
  TEAM_ROLE_LABELS,
  type DocumentArea,
} from '../../core/pto/teamAccess';
import { loadCurrentTeamMember } from '../sync/teamStorage';

/** Событие для глобального уведомления о попытке изменения в режиме просмотра. */
export const WRITE_DENIED_EVENT = 'eo-write-denied';

/** Ошибка запрета записи: роль активного участника имеет доступ «просмотр». */
export class ReadOnlyAccessError extends Error {
  constructor(
    public readonly area: DocumentArea,
    public readonly roleLabel: string,
    message: string,
  ) {
    super(message);
    this.name = 'ReadOnlyAccessError';
  }
}

/** Может ли активный участник проекта изменять раздел (без участника ограничения не действуют). */
export function canWriteProjectArea(projectId: string | null | undefined, area: DocumentArea): boolean {
  if (!projectId) return true;
  const member = loadCurrentTeamMember(projectId);
  if (!member) return true;
  return canEditArea(member.role, area);
}

/** Текст запрета записи для раздела; пустая строка, если запись разрешена. */
export function projectAreaWriteDeniedMessage(projectId: string | null | undefined, area: DocumentArea): string {
  if (!projectId) return '';
  const member = loadCurrentTeamMember(projectId);
  if (!member || canEditArea(member.role, area)) return '';
  return `Режим просмотра: роль «${TEAM_ROLE_LABELS[member.role]}» не может изменять раздел «${DOCUMENT_AREA_LABELS[area]}».`;
}

function notifyDenied(message: string): void {
  if (typeof window === 'undefined') return;
  try {
    const EventCtor = (globalThis as unknown as { CustomEvent?: typeof CustomEvent }).CustomEvent;
    if (typeof window.dispatchEvent === 'function' && typeof EventCtor === 'function') {
      window.dispatchEvent(new EventCtor(WRITE_DENIED_EVENT, { detail: message }));
    }
  } catch {
    /* уведомление не критично для запрета записи */
  }
}

/**
 * Проверяет право на изменение раздела перед записью в локальную базу.
 * При доступе «просмотр» выбрасывает ReadOnlyAccessError и оповещает интерфейс.
 */
export function assertProjectAreaWritable(projectId: string | null | undefined, area: DocumentArea): void {
  if (!projectId) return;
  const member = loadCurrentTeamMember(projectId);
  if (!member || canEditArea(member.role, area)) return;
  const message = `Режим просмотра: роль «${TEAM_ROLE_LABELS[member.role]}» не может изменять раздел «${DOCUMENT_AREA_LABELS[area]}».`;
  notifyDenied(message);
  throw new ReadOnlyAccessError(area, TEAM_ROLE_LABELS[member.role], message);
}
