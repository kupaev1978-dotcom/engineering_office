import {
  Building2,
  Check,
  ChevronRight,
  ClipboardList,
  FileText,
  FolderArchive,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { DayOneStepTarget } from '../../core/onboarding/dayOne';
import {
  PILOT_ACTIONS,
  type PilotActionId,
  type PilotReadiness,
} from '../../core/pilot/pilotMode';

const ACTION_ICONS: Record<PilotActionId, typeof ClipboardList> = {
  vor: ClipboardList,
  act: FileText,
  'id-kit': FolderArchive,
};

/** Упрощённый главный экран объекта: три действия и чек-лист готовности к сдаче. */
export function PilotOverview({
  project,
  projectCount,
  elementCount,
  readiness,
  workItemCount,
  actCount,
  signedActCount,
  idKitDocumentsCount,
  onOpenProjects,
  onOpenDocuments,
  onOpenTarget,
  onShowFull,
}: {
  project: Project | null;
  projectCount: number;
  elementCount: number;
  readiness: PilotReadiness;
  workItemCount: number;
  actCount: number;
  signedActCount: number;
  idKitDocumentsCount: number;
  onOpenProjects: () => void;
  onOpenDocuments: (screen: 'vor' | 'acts' | 'id-kit') => void;
  onOpenTarget: (target: DayOneStepTarget) => void;
  onShowFull: () => void;
}) {
  const nextStepId = readiness.next?.id ?? null;
  const actionDetail = (id: PilotActionId): string => {
    if (id === 'vor') {
      return workItemCount > 0
        ? `Позиций: ${workItemCount} · объёмы, расценки и материалы`
        : 'Пока пусто · объёмы, расценки и материалы';
    }
    if (id === 'act') {
      return actCount > 0
        ? `Актов: ${actCount}${signedActCount > 0 ? `, подписано: ${signedActCount}` : ''} · формы 344/пр`
        : 'Первый акт АОСР, АООК или АОУС';
    }
    return idKitDocumentsCount > 0
      ? `Документов в томе: ${idKitDocumentsCount} · опись и ZIP`
      : 'Опись, акты, сертификаты и ZIP-том';
  };
  const isNextAction = (id: PilotActionId): boolean => {
    if (id === 'vor') return nextStepId === 'vor';
    if (id === 'act') return nextStepId === 'act' || nextStepId === 'sign';
    return nextStepId === 'id-kit';
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">МОЙ ОБЪЕКТ · ПИЛОТНЫЙ РЕЖИМ</span>
            <h3>
              {project
                ? `${project.code} · ${project.name}`
                : projectCount > 0
                  ? 'Выберите объект в шапке экрана'
                  : 'Начните с объекта или стартового набора'}
            </h3>
            <p className="muted-copy">
              {project
                ? `Элементов: ${elementCount} · позиций ВОР: ${workItemCount} · актов: ${actCount} (подписано: ${signedActCount}). Короткий путь: ВОР → акт → подпись → том ИД.`
                : 'Создайте проект вручную или возьмите готовый стартовый набор: в нём уже есть ВОР, акты и шаблоны документов.'}
            </p>
          </div>
          <span className={`status-pill ${readiness.ready ? 'verified' : 'warning'}`}>
            {readiness.ready ? 'Готов к сдаче' : `Готовность ${readiness.percent}%`}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Готовность объекта к сдаче"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(readiness.percent)}
          style={{ height: 8, borderRadius: 4, background: 'var(--border-subtle, #334155)', overflow: 'hidden', margin: '10px 0 4px' }}
        >
          <div style={{ width: `${readiness.percent}%`, height: '100%', background: 'linear-gradient(90deg, #38bdf8, #22c55e)' }} />
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className={project ? 'secondary-button' : 'primary-button'} onClick={onOpenProjects}>
            {project ? <Building2 size={15} /> : <Plus size={16} />}
            {project ? 'Проекты и объекты' : (projectCount > 0 ? 'Перейти к объектам' : 'Создать объект или выбрать набор')}
          </button>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ТРИ ДЕЙСТВИЯ ДЛЯ СТАРТА</span>
            <h3>От ВОР до тома ИД за пять минут</h3>
            <p className="muted-copy">
              {project
                ? 'Нажмите нужное действие — откроется готовый экран с формами и подсказками.'
                : 'Сначала создайте объект: после этого действия станут доступны.'}
            </p>
          </div>
        </div>
        <div className="quick-grid" style={{ marginTop: 8 }}>
          {PILOT_ACTIONS.map(action => {
            const Icon = ACTION_ICONS[action.id];
            const highlighted = isNextAction(action.id);
            return (
              <button
                key={action.id}
                type="button"
                className="quick-action"
                disabled={!project}
                onClick={() => onOpenDocuments(action.screen)}
                style={{
                  borderColor: highlighted ? '#38bdf8' : undefined,
                  opacity: project ? 1 : 0.55,
                  cursor: project ? 'pointer' : 'not-allowed',
                }}
              >
                <span className="quick-icon"><Icon size={19} /></span>
                <span>
                  <b>{action.title}</b>
                  <small>{actionDetail(action.id)}</small>
                  {highlighted && (
                    <em className="status-pill verified" style={{ display: 'inline-block', marginTop: 4, fontStyle: 'normal' }}>
                      Следующий шаг
                    </em>
                  )}
                </span>
                <ChevronRight size={16} />
              </button>
            );
          })}
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЧЕК-ЛИСТ ГОТОВНОСТИ К СДАЧЕ</span>
            <h3>Пройдено {readiness.completedCount} из {readiness.totalCount}</h3>
            <p className="muted-copy">Отметки ставятся автоматически по данным активного объекта.</p>
          </div>
          <ShieldCheck size={19} />
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          {readiness.items.map((item, index) => (
            <div
              key={item.id}
              className="load-case-detail"
              style={{
                marginTop: 0,
                padding: 10,
                borderRadius: 10,
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                borderColor: readiness.next?.id === item.id ? '#38bdf8' : undefined,
              }}
            >
              <span
                className={`status-pill ${item.done ? 'verified' : 'warning'}`}
                style={{ minWidth: 28, justifyContent: 'center', textAlign: 'center' }}
              >
                {item.done ? <Check size={14} /> : index + 1}
              </span>
              <div style={{ flex: 1, minWidth: 190 }}>
                <b>{item.title}</b>
                <small className="muted-copy" style={{ display: 'block' }}>
                  {item.done ? 'Выполнено' : item.hint}
                </small>
              </div>
              <button
                type="button"
                className={`${item.done ? 'secondary-button' : 'primary-button'} compact-button`}
                onClick={() => onOpenTarget(item.target)}
              >
                {item.done ? 'Открыть' : item.actionLabel} <ChevronRight size={14} />
              </button>
            </div>
          ))}
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="secondary-button" onClick={onShowFull}>
            Полный обзор и все инструменты <ChevronRight size={14} />
          </button>
        </div>
      </section>
    </div>
  );
}
