import type { ProjectSearchKind, ProjectSearchRecord } from '../../core/search/projectSearch';
import type { RecordFocusTarget } from '../navigation/recordFocus';

export interface SearchNavigationPlan {
  page: string;
  screen?: string;
  focus: RecordFocusTarget | null;
}

const DIRECT_NAVIGATION: Record<Exclude<ProjectSearchKind, 'attachment'>, { page: string; screen?: string }> = {
  element: { page: 'documents', screen: 'passport' },
  workItem: { page: 'documents', screen: 'vor' },
  inspection: { page: 'documents', screen: 'journal' },
  kokk: { page: 'documents', screen: 'ttk-kokk' },
  act: { page: 'documents', screen: 'acts' },
  testReport: { page: 'documents', screen: 'tests' },
  notice: { page: 'documents', screen: 'notices' },
  welding: { page: 'documents', screen: 'welding' },
  install: { page: 'documents', screen: 'install' },
  geodetic: { page: 'documents', screen: 'geodetic' },
  batch: { page: 'documents', screen: 'batches' },
  pourLog: { page: 'documents', screen: 'curing' },
  schedule: { page: 'documents', screen: 'ks-gantt' },
  calculation: { page: 'calculations' },
};

/** Куда ведёт результат быстрого поиска и какую запись подсветить. */
export function resolveSearchNavigation(record: ProjectSearchRecord): SearchNavigationPlan {
  if (record.kind !== 'attachment') {
    const destination = DIRECT_NAVIGATION[record.kind];
    return {
      page: destination.page,
      screen: destination.screen,
      focus: {
        kind: record.kind,
        id: record.id,
        projectId: record.projectId,
        elementId: record.kind === 'element' ? record.id : record.elementId ?? null,
      },
    };
  }

  const owner = record.attachmentOwner;
  if (!owner) return { page: 'documents', screen: undefined, focus: null };

  switch (owner.kind) {
    case 'inspection':
      return {
        page: 'documents',
        screen: 'journal',
        focus: { kind: 'inspection', id: owner.id, projectId: record.projectId },
      };
    case 'batch':
      return {
        page: 'documents',
        screen: 'batches',
        focus: { kind: 'batch', id: owner.id, projectId: record.projectId },
      };
    case 'act':
      return {
        page: 'documents',
        screen: 'acts',
        focus: { kind: 'act', id: owner.id, projectId: record.projectId },
      };
    case 'element':
      return {
        page: 'documents',
        screen: 'passport',
        focus: { kind: 'element', id: owner.id, projectId: record.projectId, elementId: owner.id },
      };
    case 'drawing':
      return { page: 'geometry', screen: undefined, focus: null };
    case 'photo':
      return { page: 'documents', screen: 'photo', focus: null };
    default:
      return { page: 'documents', screen: undefined, focus: null };
  }
}
