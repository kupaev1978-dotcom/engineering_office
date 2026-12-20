import { useMemo, useState } from 'react';
import { LayoutGrid, Printer } from 'lucide-react';
import type { ConstructionElement, Level } from '../../core/projects/model';
import type { ExecutiveActRecord } from '../../core/pto/acts';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../../core/pto/model';
import type { CustomTtkTemplate, KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import {
  READINESS_STATUS_LABELS,
  buildObjectReadinessBoard,
  buildReadinessPrintHtml,
  type ReadinessCellStatus,
  type ReadinessColumnId,
} from '../../core/pto/objectReadiness';
import { printHtmlDocument } from '../../infrastructure/export/print';

const CELL_MARK: Record<ReadinessCellStatus, string> = {
  done: '✓',
  partial: '•',
  blocked: '!',
  empty: '—',
};

const fmt = (value: number, digits = 1) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/** Экран «Готовность объекта»: шахматка «оси × этажи × виды работ» и сводка для планёрки. */
export function ObjectReadinessPanel({
  projectName,
  elements,
  levels,
  kokkList,
  acts,
  inspections,
  geodeticPoints,
  pourLogs,
  weldingLogs,
  batches,
  workItems,
  acceptances,
  customTemplates,
  onNotify,
}: {
  projectName: string;
  elements: ConstructionElement[];
  levels: Level[];
  kokkList: KokkInspectionRecord[];
  acts: ExecutiveActRecord[];
  inspections: FieldInspectionRecord[];
  geodeticPoints: GeodeticMeasurement[];
  pourLogs: ConcretePourLog[];
  weldingLogs: WeldingLogEntry[];
  batches: MaterialBatchRecord[];
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  customTemplates: CustomTtkTemplate[];
  onNotify: (message: string) => void;
}) {
  const board = useMemo(
    () =>
      buildObjectReadinessBoard({
        elements,
        levels,
        kokkList,
        acts,
        inspections,
        geodeticPoints,
        pourLogs,
        weldingLogs,
        batches,
        workItems,
        acceptances,
        customTemplates,
      }),
    [elements, levels, kokkList, acts, inspections, geodeticPoints, pourLogs, weldingLogs, batches, workItems, acceptances, customTemplates],
  );

  const [floor, setFloor] = useState('all');
  const [selected, setSelected] = useState<{ rowKey: string; columnId: ReadinessColumnId } | null>(null);

  const visibleRows = floor === 'all' ? board.rows : board.rows.filter(r => r.floorLabel === floor);
  const selectedRow = selected ? board.rows.find(r => r.key === selected.rowKey) ?? null : null;
  const selectedCell = selectedRow && selected ? selectedRow.cells[selected.columnId] : null;
  const selectedColumn = selected ? board.columns.find(c => c.id === selected.columnId) : undefined;
  const s = board.summary;

  const printPdf = () => {
    const ok = printHtmlDocument(buildReadinessPrintHtml({ projectName, board }));
    if (!ok) onNotify('Не удалось открыть печать сводки в этом браузере.');
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПЛАНЁРКА · ГОТОВНОСТЬ ОБЪЕКТА</span>
            <h3>Шахматка «оси и этажи × виды работ»</h3>
            <p className="muted-copy">
              Клетки собираются из КОКК, АОСР, замечаний и геодезии. Нажмите на клетку — ниже откроются связанные карточки.
            </p>
          </div>
          <LayoutGrid size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Готовность ИД</span><b>{s.idReadinessPct}%</b><small>Готовых ячеек {s.matrixReadyPct}%</small></div>
          <div className="metric-card"><span>Ячейки: готово / в работе</span><b>{s.cellsDone} / {s.cellsPartial}</b><small>Блокируют: {s.cellsBlocked} · пусто: {s.cellsEmpty}</small></div>
          <div className="metric-card"><span>Открытые замечания</span><b>{s.openDefectsCount}</b><small>Просрочено: {s.overdueDefectsCount}</small></div>
          <div className="metric-card"><span>Дефицит материалов</span><b>{s.materialDeficit.length}</b><small>Позиций ВОР к дозаказу</small></div>
        </div>

        {board.rows.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>
            Пока нет данных для шахматки: создайте КОКК, АОСР, замечание или геодезический замер — клетки заполнятся автоматически.
            Этаж берётся из элемента справочника или из привязки вида «Захватка 1, этаж 2».
          </p>
        ) : (
          <>
            {board.floors.length > 1 && (
              <div className="form-grid" style={{ marginTop: 10 }}>
                <label>
                  Этаж
                  <select value={floor} onChange={e => setFloor(e.target.value)}>
                    <option value="all">Все этажи ({board.rows.length} строк)</option>
                    {board.floors.map(f => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table readiness-matrix">
                <thead>
                  <tr>
                    <th>Оси / захватка · этаж</th>
                    {board.columns.map(col => (
                      <th key={col.id} title={col.label}>{col.short}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map(row => (
                    <tr key={row.key}>
                      <td>
                        <b>{row.axisLabel}</b>
                        <small className="muted-copy" style={{ display: 'block' }}>{row.floorLabel}</small>
                      </td>
                      {board.columns.map(col => {
                        const cell = row.cells[col.id];
                        const active = selected !== null && selected.rowKey === row.key && selected.columnId === col.id;
                        return (
                          <td key={col.id}>
                            <button
                              type="button"
                              className={`readiness-cell readiness-${cell.status}${active ? ' active' : ''}`}
                              onClick={() => setSelected({ rowKey: row.key, columnId: col.id })}
                              aria-label={`${row.axisLabel}, ${row.floorLabel}, ${col.label}: ${READINESS_STATUS_LABELS[cell.status]}`}
                              title={`${col.label}: ${READINESS_STATUS_LABELS[cell.status]} · КОКК ${cell.kokkPassed}/${cell.kokkTotal} · АОСР ${cell.actsSigned}/${cell.actsTotal} · замечаний ${cell.openDefects} · геодезия ${cell.geoTotal}`}
                            >
                              {CELL_MARK[cell.status]}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="readiness-legend">
              {(['done', 'partial', 'blocked', 'empty'] as const).map(st => (
                <span key={st}><i className={`readiness-swatch readiness-${st}`} /> {READINESS_STATUS_LABELS[st]}</span>
              ))}
            </div>
          </>
        )}

        {selected && selectedRow && selectedCell && (
          <div style={{ marginTop: 14 }}>
            <div className="field-inline-head">
              <div>
                <span className="kicker">ЯЧЕЙКА МАТРИЦЫ</span>
                <h3>{selectedRow.axisLabel} · {selectedRow.floorLabel} · {selectedColumn?.label ?? selected.columnId}</h3>
                <p className="muted-copy">
                  Статус: {READINESS_STATUS_LABELS[selectedCell.status]} · КОКК {selectedCell.kokkPassed}/{selectedCell.kokkTotal} ·
                  АОСР {selectedCell.actsSigned}/{selectedCell.actsTotal} · открытых замечаний {selectedCell.openDefects} · геодезия {selectedCell.geoTotal}
                </p>
              </div>
              <button className="secondary-button" type="button" onClick={() => setSelected(null)}>Закрыть</button>
            </div>
            {selectedCell.cards.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 8 }}>Связанных карточек по этой клетке нет.</p>
            ) : (
              <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                {selectedCell.cards.map(card => (
                  <div key={`${card.kind}-${card.id}`} className="readiness-card">
                    <span className={`status-pill ${card.tone === 'ok' ? 'verified' : 'warning'}`}>{card.statusLabel}</span>
                    <div>
                      <b>{card.title}</b>
                      <small className="muted-copy">{card.subtitle}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СВОДКА ДЛЯ ПЛАНЁРКИ</span>
            <h3>Что готово и что блокирует сдачу</h3>
            <p className="muted-copy">Процент готовности ИД, открытые и просроченные замечания, дефицит материалов и перечень блокеров.</p>
          </div>
        </div>

        {s.blockers.length > 0 ? (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Что блокирует сдачу ({s.blockers.length}):</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {s.blockers.map((b, i) => <li key={i}>{b.text}</li>)}
            </ul>
          </div>
        ) : (
          <p className="muted-copy" style={{ marginTop: 10 }}>
            Блокеров нет — открытых замечаний и превышений допусков не зафиксировано.
          </p>
        )}

        {s.overdueDefects.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>Просроченные замечания</th><th>Оси / зона</th><th>Срок</th></tr></thead>
              <tbody>
                {s.overdueDefects.map(d => (
                  <tr key={d.id}>
                    <td><b>{d.title}</b></td>
                    <td>{d.locationAxis || '—'}</td>
                    <td>{d.dueDate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {s.materialDeficit.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>Позиция ВОР</th><th>Наименование</th><th>Заказать</th><th>Поставка</th></tr></thead>
              <tbody>
                {s.materialDeficit.map(m => (
                  <tr key={m.workItemId}>
                    <td><b>{m.code}</b></td>
                    <td>{m.name}</td>
                    <td>{fmt(m.needToOrderQty)} {m.unitLabel}</td>
                    <td><small>{m.supplyPackHint}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" onClick={printPdf}>
            <Printer size={15} /> PDF для планёрки
          </button>
        </div>
      </section>
    </div>
  );
}
