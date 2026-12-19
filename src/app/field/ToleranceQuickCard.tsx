import { useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { filterSiteTolerances, type ToleranceTopic } from '../../core/field/tolerancesGuide';

export function ToleranceQuickCard({
  topic = 'all',
  buttonLabel = 'Допуски СП 70 / ГОСТ',
}: {
  topic?: ToleranceTopic;
  buttonLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeTopic, setActiveTopic] = useState<ToleranceTopic>(topic);
  const rules = filterSiteTolerances(activeTopic);

  return (
    <div style={{ display: 'inline-block', position: 'relative' }}>
      <button
        type="button"
        className="secondary-button compact-button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        title="Быстрая шпаргалка предельных отклонений по СП 70.13330 и ГОСТ"
      >
        <HelpCircle size={14} /> {buttonLabel}
      </button>
      {open && (
        <div className="tolerance-popover surface-card" role="dialog" aria-label="Шпаргалка допусков СП 70 и ГОСТ">
          <div className="field-inline-head" style={{ marginBottom: 8 }}>
            <div>
              <span className="kicker">СПРАВОЧНИК ПЛОЩАДКИ</span>
              <h4 style={{ margin: '2px 0 0' }}>Допуски СП 70.13330 / СП 63 / ГОСТ</h4>
            </div>
            <button type="button" className="icon-button" onClick={() => setOpen(false)} aria-label="Закрыть шпаргалку"><X size={16} /></button>
          </div>
          <div className="section-actions" style={{ marginBottom: 8 }}>
            {[
              { id: 'all', lbl: 'Все' },
              { id: 'geodesy', lbl: 'Геодезия / нивелир' },
              { id: 'rebar', lbl: 'Арматура' },
              { id: 'concrete', lbl: 'Бетон' },
              { id: 'welding', lbl: 'Сварка' },
              { id: 'masonry', lbl: 'Кладка' },
            ].map(item => (
              <button
                key={item.id}
                type="button"
                className={activeTopic === item.id ? 'primary-button compact-button' : 'secondary-button compact-button'}
                onClick={() => setActiveTopic(item.id as ToleranceTopic)}
              >
                {item.lbl}
              </button>
            ))}
          </div>
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>Контролируемый параметр</th><th>Допуск</th><th>Норматив / примечание</th></tr></thead>
              <tbody>
                {rules.map(r => (
                  <tr key={r.id}>
                    <td><b>{r.parameter}</b></td>
                    <td><code>{r.limitValue}</code></td>
                    <td>{r.clauseRef}<br /><small style={{ opacity: 0.8 }}>{r.fieldCheckHint}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="status-note" style={{ marginTop: 6 }}>
            При более строгих допусках в проекте РД приоритет имеет рабочая документация.
          </div>
        </div>
      )}
    </div>
  );
}
