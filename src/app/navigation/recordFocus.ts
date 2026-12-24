import { useEffect, useRef } from 'react';
import type { ProjectSearchKind } from '../../core/search/projectSearch';

/** Запись, которую нужно показать после выбора результата поиска. */
export interface RecordFocusTarget {
  kind: ProjectSearchKind;
  id: string;
  projectId: string;
  elementId?: string | null;
}

export const RECORD_FOCUS_EVENT = 'eo:focus-record';

let pendingFocus: RecordFocusTarget | null = null;
let clearTimer: number | undefined;

function clearPendingFocusTimer(): void {
  if (clearTimer !== undefined && typeof window !== 'undefined') {
    window.clearTimeout(clearTimer);
  }
  clearTimer = undefined;
}

/** Запоминает запись-цель и сообщает открытому экрану, что её надо подсветить. */
export function requestRecordFocus(target: RecordFocusTarget): void {
  pendingFocus = target;
  clearPendingFocusTimer();
  if (typeof window === 'undefined') return;
  clearTimer = window.setTimeout(() => {
    if (pendingFocus === target) pendingFocus = null;
    clearTimer = undefined;
  }, 5000);
  window.dispatchEvent(new CustomEvent<RecordFocusTarget>(RECORD_FOCUS_EVENT, { detail: target }));
}

/** Забирает ожидающую цель, если она подходит экрану; иначе оставляет до следующего раза. */
export function takeRecordFocus(match: (target: RecordFocusTarget) => boolean): RecordFocusTarget | null {
  if (!pendingFocus || !match(pendingFocus)) return null;
  const target = pendingFocus;
  pendingFocus = null;
  clearPendingFocusTimer();
  return target;
}

const FOCUS_CLASS = 'record-focus-flash';

/**
 * Прокручивает к записи с data-record-id и подсвечивает её.
 * Повторяет попытки, пока экран догружает данные из локальной базы.
 */
export function flashRecordElement(id: string, attempts = 30): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  let remaining = attempts;
  const seek = () => {
    const nodes = document.querySelectorAll<HTMLElement>('[data-record-id]');
    let target: HTMLElement | null = null;
    for (const node of Array.from(nodes)) {
      if (node.dataset.recordId === id) {
        target = node;
        break;
      }
    }
    if (!target) {
      remaining -= 1;
      if (remaining > 0) window.setTimeout(seek, 150);
      return;
    }
    const element = target;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    element.classList.add(FOCUS_CLASS);
    window.setTimeout(() => element.classList.remove(FOCUS_CLASS), 2800);
  };
  window.setTimeout(seek, 120);
}

/**
 * Экран подписывается на запись-цель: срабатывает и при открытии экрана после выбора
 * в поиске, и когда экран уже открыт. accept и readyKey позволяют дождаться нужного проекта.
 */
export function useRecordFocus(
  kinds: readonly ProjectSearchKind[],
  onFocus: (target: RecordFocusTarget) => void,
  options?: { accept?: (target: RecordFocusTarget) => boolean; readyKey?: string },
): void {
  const handlerRef = useRef(onFocus);
  handlerRef.current = onFocus;
  const acceptRef = useRef(options?.accept);
  acceptRef.current = options?.accept;
  const kindsKey = kinds.join(',');
  const readyKey = options?.readyKey ?? '';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const kindList = kindsKey.split(',').filter(Boolean) as ProjectSearchKind[];
    const consume = () => {
      const accept = acceptRef.current;
      const target = takeRecordFocus(candidate => kindList.includes(candidate.kind) && (!accept || accept(candidate)));
      if (target) handlerRef.current(target);
    };
    consume();
    window.addEventListener(RECORD_FOCUS_EVENT, consume);
    return () => window.removeEventListener(RECORD_FOCUS_EVENT, consume);
  }, [kindsKey, readyKey]);
}
