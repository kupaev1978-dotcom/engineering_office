import { describe, expect, it } from 'vitest';
import {
  buildDayOneProgress,
  isIdKitAssembled,
  markIdKitAssembled,
  type DayOneFacts,
} from '../src/core/onboarding/dayOne';

const EMPTY_FACTS: DayOneFacts = {
  projectCount: 0,
  activeProjectId: '',
  workItemCount: 0,
  actCount: 0,
  signedActCount: 0,
  idKitDocumentsCount: 0,
  idTransferSaved: false,
  idKitAssembled: false,
};

describe('пошаговый старт первого дня', () => {
  it('на пустом проекте все шаги впереди и текущий — создание проекта', () => {
    const progress = buildDayOneProgress(EMPTY_FACTS);
    expect(progress.totalCount).toBe(5);
    expect(progress.completedCount).toBe(0);
    expect(progress.percent).toBe(0);
    expect(progress.allDone).toBe(false);
    expect(progress.currentStep?.id).toBe('project');
    expect(progress.steps[0].target).toEqual({ page: 'projects' });
  });

  it('проект и ВОР отмечают два шага и ведут к оформлению акта', () => {
    const progress = buildDayOneProgress({
      ...EMPTY_FACTS,
      projectCount: 1,
      activeProjectId: 'p1',
      workItemCount: 3,
    });
    expect(progress.completedCount).toBe(2);
    expect(progress.steps.find(s => s.id === 'project')?.done).toBe(true);
    expect(progress.steps.find(s => s.id === 'vor')?.done).toBe(true);
    expect(progress.currentStep?.id).toBe('act');
    expect(progress.steps.find(s => s.id === 'vor')?.target).toEqual({ page: 'documents', screen: 'vor' });
  });

  it('оформленный и подписанный акт оставляют только сборку тома ИД', () => {
    const progress = buildDayOneProgress({
      ...EMPTY_FACTS,
      projectCount: 1,
      activeProjectId: 'p1',
      workItemCount: 1,
      actCount: 1,
      signedActCount: 1,
    });
    expect(progress.completedCount).toBe(4);
    expect(progress.currentStep?.id).toBe('id-kit');
    expect(progress.steps.find(s => s.id === 'sign')?.done).toBe(true);
  });

  it('собранный том ИД или сохранённый акт приёма-передачи завершают сценарий', () => {
    const base: DayOneFacts = {
      ...EMPTY_FACTS,
      projectCount: 1,
      activeProjectId: 'p1',
      workItemCount: 1,
      actCount: 1,
      signedActCount: 1,
    };
    const assembled = buildDayOneProgress({ ...base, idKitAssembled: true });
    expect(assembled.allDone).toBe(true);
    expect(assembled.percent).toBe(100);
    expect(assembled.currentStep).toBeNull();

    const transferred = buildDayOneProgress({ ...base, idTransferSaved: true });
    expect(transferred.allDone).toBe(true);
  });

  it('полностью подписанные акты при наличии документов описи тоже завершают сценарий', () => {
    const progress = buildDayOneProgress({
      ...EMPTY_FACTS,
      projectCount: 1,
      activeProjectId: 'p1',
      workItemCount: 1,
      actCount: 2,
      signedActCount: 2,
      idKitDocumentsCount: 4,
    });
    expect(progress.allDone).toBe(true);
  });

  it('без активного проекта шаги по документам не отмечаются', () => {
    const progress = buildDayOneProgress({
      ...EMPTY_FACTS,
      projectCount: 1,
      workItemCount: 5,
      actCount: 5,
      signedActCount: 5,
      idKitDocumentsCount: 5,
      idKitAssembled: true,
    });
    expect(progress.completedCount).toBe(1);
    expect(progress.currentStep?.id).toBe('vor');
  });

  it('помнит собранный том ИД по проекту в локальном хранилище', () => {
    const store = new Map<string, string>();
    const previousWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => { store.set(key, value); },
      },
    };
    try {
      expect(isIdKitAssembled('p1')).toBe(false);
      markIdKitAssembled('p1');
      expect(isIdKitAssembled('p1')).toBe(true);
      expect(isIdKitAssembled('p2')).toBe(false);
    } finally {
      if (previousWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = previousWindow;
    }
  });
});
