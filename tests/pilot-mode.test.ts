import { describe, expect, it } from 'vitest';
import { buildDayOneProgress, type DayOneFacts } from '../src/core/onboarding/dayOne';
import {
  PILOT_ACTIONS,
  PILOT_READINESS_TITLES,
  buildPilotReadiness,
} from '../src/core/pilot/pilotMode';

const EMPTY: DayOneFacts = {
  projectCount: 0,
  activeProjectId: '',
  workItemCount: 0,
  actCount: 0,
  signedActCount: 0,
  idKitDocumentsCount: 0,
  idTransferSaved: false,
  idKitAssembled: false,
};

describe('пилотный режим главного экрана', () => {
  it('превращает шаги первого дня в чек-лист готовности к сдаче', () => {
    const readiness = buildPilotReadiness(buildDayOneProgress(EMPTY));
    expect(readiness.items).toHaveLength(5);
    expect(readiness.items.map(item => item.title)).toEqual([
      PILOT_READINESS_TITLES.project,
      PILOT_READINESS_TITLES.vor,
      PILOT_READINESS_TITLES.act,
      PILOT_READINESS_TITLES.sign,
      PILOT_READINESS_TITLES['id-kit'],
    ]);
    expect(readiness.completedCount).toBe(0);
    expect(readiness.percent).toBe(0);
    expect(readiness.ready).toBe(false);
    expect(readiness.next?.id).toBe('project');
    expect(readiness.items[0].hint).not.toBe('Выполнено');
  });

  it('подсвечивает следующий шаг по фактическим данным объекта', () => {
    const readiness = buildPilotReadiness(buildDayOneProgress({
      ...EMPTY,
      projectCount: 1,
      activeProjectId: 'p1',
      workItemCount: 2,
    }));
    expect(readiness.completedCount).toBe(2);
    expect(readiness.percent).toBe(40);
    expect(readiness.items.filter(item => item.done).map(item => item.id)).toEqual(['project', 'vor']);
    expect(readiness.next?.id).toBe('act');
    expect(readiness.items.find(item => item.id === 'project')?.hint).toBe('Выполнено');
  });

  it('показывает полную готовность, когда все шаги пройдены', () => {
    const readiness = buildPilotReadiness(buildDayOneProgress({
      ...EMPTY,
      projectCount: 1,
      activeProjectId: 'p1',
      workItemCount: 1,
      actCount: 1,
      signedActCount: 1,
      idKitDocumentsCount: 2,
      idKitAssembled: true,
    }));
    expect(readiness.ready).toBe(true);
    expect(readiness.percent).toBe(100);
    expect(readiness.completedCount).toBe(5);
    expect(readiness.next).toBeNull();
  });

  it('даёт три коротких действия до тома ИД', () => {
    expect(PILOT_ACTIONS.map(action => action.screen)).toEqual(['vor', 'acts', 'id-kit']);
    expect(PILOT_ACTIONS.map(action => action.title)).toEqual(['Добавить ВОР', 'Оформить акт', 'Собрать том ИД']);
  });
});
