import { useMemo, useState } from 'react';
import { Copy, FileSpreadsheet, PackageCheck, ShoppingCart } from 'lucide-react';
import type { WorkVolumeItem } from '../../core/pto/model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import {
  buildSupplyRequestAndM29Xlsx,
  buildSupplyRequestPlainText,
  buildWarehouseM29Balance,
} from '../../core/pto/warehouseM29';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function WarehouseM29Panel({
  projectName,
  workItems,
  acceptances,
  batches,
  onNotify,
}: {
  projectName: string;
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  batches: MaterialBatchRecord[];
  onNotify: (msg: string) => void;
}) {
  const [manualLinks, setManualLinks] = useState<Record<string, string>>({});

  const summary = useMemo(
    () => buildWarehouseM29Balance({ workItems, acceptances, batches, manualBatchLinks: manualLinks }),
    [workItems, acceptances, batches, manualLinks],
  );

  const acceptedBatches = useMemo(() => batches.filter(b => b.status === 'accepted'), [batches]);

  const exportExcel = async (share: boolean) => {
    const blob = buildSupplyRequestAndM29Xlsx({ projectName, summary });
    const fileName = `M29-Заявка-${projectName.replace(/[^\p{L}\p{N}-]+/gu, '_')}.xlsx`;
    const out = await deliverExportFile(blob, fileName, share, `Склад М-29 и Заявка (${projectName})`);
    if (out === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (out === 'downloaded') onNotify(`Excel ведомость М-29 и заявка на дозаказ (${fileName}) скачана.`);
  };

  const copySupplyText = async () => {
    const txt = buildSupplyRequestPlainText(projectName, summary);
    try {
      await navigator.clipboard.writeText(txt);
      onNotify('Текст заявки на дозаказ скопирован в буфер обмена.');
    } catch {
      onNotify(txt);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="metric-grid">
        <div className="metric-card"><span>Позиций в балансе М-29</span><b>{summary.totalItemsCount}</b><small>Привязано поставок ЖВК: {summary.totalMatchedDeliveries}</small></div>
        <div className="metric-card"><span>Принятых партий ЖВК</span><b>{acceptedBatches.length}</b><small>Всего в журнале: {batches.length}</small></div>
        <div className="metric-card"><span>Позиций с перерасходом</span><b>{summary.overrunItemsCount}</b><small>Факт выше нормы КС-6а</small></div>
        <div className="metric-card"><span>Требуют дозаказа</span><b>{summary.deficitItemsCount}</b><small>Дефицит до 100% ВОР</small></div>
      </div>

      <section className="surface-card settings-section">
        <div className="field-inline-head">
          <div>
            <span className="kicker">СКЛАДСКОЙ БАЛАНС ПЛОЩАДКИ М-29 (ЖВК ↔ КС-6а ↔ ВОР)</span>
            <h3>Приход, нормативное списание, остаток и заявка в снабжение</h3>
          </div>
          <div className="section-actions">
            <button type="button" className="secondary-button" disabled={summary.rows.length === 0} onClick={() => void copySupplyText()}>
              <Copy size={15} /> Скопировать заявку
            </button>
            <button type="button" className="primary-button" disabled={summary.rows.length === 0} onClick={() => void exportExcel(false)}>
              <FileSpreadsheet size={15} /> Excel: М-29 + Заявка (.xlsx)
            </button>
          </div>
        </div>

        {summary.rows.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>
            Добавьте позиции в ВОР (или передайте расчёты из ТеплоРасчёта, Армирования или Норм расхода) и зафиксируйте поступления в ЖВК.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Код / Материал</th>
                  <th>Норма план</th>
                  <th>Положено (КС-6а)</th>
                  <th>Завезено (ЖВК)</th>
                  <th>Списано факт</th>
                  <th>Остаток на объ.</th>
                  <th>Перерасход</th>
                  <th>К дозаказу (тара)</th>
                </tr>
              </thead>
              <tbody>
                {summary.rows.map(r => (
                  <tr key={r.workItemId}>
                    <td><code>{r.code}</code> <b>{r.name}</b></td>
                    <td>{fmt(r.normativeTotalQty, 2)} {r.unitLabel}</td>
                    <td>{fmt(r.normativeAllowedForCompletedQty, 2)}</td>
                    <td><b>{fmt(r.deliveredByJvkQty, 2)}</b> <small className="muted-copy">({r.matchedBatchCount})</small></td>
                    <td>{fmt(r.actualWrittenOffQty, 2)}</td>
                    <td style={{ color: r.stockOnSiteQty < -1e-4 ? '#f87171' : '#4ade80' }}>
                      <b>{fmt(r.stockOnSiteQty, 2)} {r.unitLabel}</b>
                    </td>
                    <td style={{ color: r.overrunQty > 1e-4 ? '#f97316' : '#4ade80' }}>
                      {r.overrunQty > 0 ? `+${fmt(r.overrunQty, 2)} (+${fmt(r.overrunPct, 0)}%)` : `${fmt(r.overrunQty, 2)}`}
                    </td>
                    <td>
                      {r.needToOrderQty > 1e-4 ? (
                        <span className="status-pill warning"><ShoppingCart size={12} style={{ marginRight: 4 }} /> {fmt(r.needToOrderQty, 2)} {r.unitLabel} ({r.supplyPackHint})</span>
                      ) : (
                        <span className="status-pill verified">Обеспечено</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {acceptedBatches.length > 0 && workItems.length > 0 && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">РУЧНАЯ ПРИВЯЗКА НАКЛАДНЫХ ЖВК К СТРОКАМ ВОР</span>
              <h3>Уточнение соответствия поставок ({acceptedBatches.length})</h3>
            </div>
            <PackageCheck size={18} />
          </div>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>Дата</th><th>Партия ЖВК</th><th>Объём</th><th>Привязанная строка ВОР</th></tr></thead>
              <tbody>
                {acceptedBatches.map(b => (
                  <tr key={b.id}>
                    <td>{b.deliveryDate}</td>
                    <td><b>{b.materialName}</b> <small className="muted-copy">({b.invoiceRef || b.batchNumber || '—'})</small></td>
                    <td>{fmt(b.quantity, 2)} {b.unitLabel}</td>
                    <td>
                      <select
                        aria-label={`Привязка партии ${b.materialName}`}
                        value={manualLinks[b.id] ?? ''}
                        onChange={e => setManualLinks(prev => ({ ...prev, [b.id]: e.target.value }))}
                      >
                        <option value="">Автоматический подбор по названию и ед.</option>
                        {workItems.filter(w => w.unitLabel === b.unitLabel).map(w => (
                          <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
