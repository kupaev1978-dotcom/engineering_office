import { TEAM_ROLE_LABELS, getDocumentAccess, type TeamRole } from '../../core/pto/teamAccess';
import { DOC_TAB_AREA, type DocHubCard, type DocTab } from './documentsConfig';

/** Сетка карточек-разделов на хабе «Документы и ПТО» с учётом прав роли. */
export function DocumentsHubCards({
  cards,
  activeRole,
  onSelect,
  onNotify,
}: {
  cards: readonly DocHubCard[];
  activeRole: TeamRole | null;
  onSelect: (tab: DocTab) => void;
  onNotify: (message: string) => void;
}) {
  return (
    <div className="quick-grid">
      {cards.map(card => {
        const cardAccess = getDocumentAccess(activeRole, DOC_TAB_AREA[card.id]);
        const locked = Boolean(activeRole && cardAccess === 'none');
        const readOnly = Boolean(activeRole && cardAccess === 'read');
        return (
          <button
            key={card.id}
            type="button"
            className={`quick-action ${locked ? 'quick-action-locked' : ''}`}
            onClick={() => {
              if (locked) {
                onNotify(`Раздел «${card.title}» недоступен для роли «${activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}».`);
                return;
              }
              onSelect(card.id);
            }}
          >
            <span className="quick-icon"><card.Icon size={19} /></span>
            <span>
              <b>{card.title}{locked ? ' · нет доступа' : readOnly ? ' · просмотр' : ''}</b>
              <small>{card.detail}</small>
            </span>
          </button>
        );
      })}
    </div>
  );
}
