import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, FileSpreadsheet, FileText, Printer, Save } from 'lucide-react';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { IdCompletenessReport } from '../../core/pto/idPackage';
import {
  ID_TRANSFER_STATUS_LABELS,
  ID_TRANSFER_STATUS_ORDER,
  applyParticipantsToIdTransfer,
  buildIdTransferDocx,
  buildIdTransferPrintHtml,
  buildIdTransferView,
  buildIdTransferXlsx,
  createIdTransferRecord,
  setAllDocumentsStatus,
  setDocumentField,
  setDocumentTransferStatus,
  validateIdTransferRecord,
  type IdTransferRecord,
  type IdTransferStatus,
} from '../../core/pto/idTransfer';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';

const todayIso = () => new Date().toISOString().slice(0, 10);

/** Акт приёма-передачи исполнительной документации заказчику: реестр, статусы, подписи и выгрузки. */
export function IdTransferPanel({
  projectId,
  projectName,
  report,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  report: IdCompletenessReport;
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [record, setRecord] = useState<IdTransferRecord>(() => createIdTransferRecord({ projectId, projectName, participants }));
  const [hasSaved, setHasSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void ptoRepository.getIdTransfer(projectId).then(saved => {
      if (!active) return;
      if (saved) {
        setRecord(saved);
        setHasSaved(true);
      } else {
        setRecord(createIdTransferRecord({ projectId, projectName, participants }));
        setHasSaved(false);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [projectId]);

  const view = useMemo(() => buildIdTransferView({ report, record }), [report, record]);
  const s = view.summary;
  const today = todayIso();

  const patch = (partial: Partial<IdTransferRecord>) => setRecord(prev => ({ ...prev, ...partial }));

  const save = async () => {
    const v = validateIdTransferRecord(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const next: IdTransferRecord = {
        ...record,
        updatedAt: now,
        createdAt: hasSaved ? record.createdAt : now,
        revision: hasSaved ? record.revision + 1 : 1,
      };
      await ptoRepository.saveIdTransfer(next);
      setRecord(next);
      setHasSaved(true);
      await onChanged?.();
      const nextSummary = buildIdTransferView({ report, record: next }).summary;
      if (nextSummary.notTransferred.length > 0) {
        onNotify(`Акт приёма-передачи сохранён. Не передано документов: ${nextSummary.notTransferred.length}.`);
      } else if (nextSummary.transferredCount > 0) {
        onNotify(`Акт сохранён. Передано, но не принято заказчиком: ${nextSummary.transferredCount}.`);
      } else {
        onNotify('Акт приёма-передачи сохранён: комплект передан и принят заказчиком.');
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить акт приёма-передачи.');
    } finally {
      setBusy(false);
    }
  };

  const exportFile = async (format: 'docx' | 'xlsx') => {
    const v = validateIdTransferRecord(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      const blob = format === 'docx'
        ? buildIdTransferDocx({ projectName, record, view })
        : buildIdTransferXlsx({ projectName, record, view });
      const safe = projectName.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'project';
      const safeNum = record.actNumber.replace(/[^\p{L}\p{N}-]+/gu, '_') || '1';
      const fileName = `akt-peredachi-ID-${safe}-N${safeNum}.${format}`;
      const outcome = await deliverExportFile(blob, fileName, false, `Акт приёма-передачи ИД № ${record.actNumber}`);
      if (outcome === 'downloaded' || outcome === 'shared') onNotify(`Файл ${fileName} сохранён.`);
    } finally {
      setBusy(false);
    }
  };

  const printPdf = () => {
    const v = validateIdTransferRecord(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    const ok = printHtmlDocument(buildIdTransferPrintHtml({ projectName, record, view }));
    if (!ok) onNotify('Не удалось открыть печать акта приёма-передачи в этом браузере.');
  };

  const allKeys = view.rows.map(r => r.key);

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">ПРИЁМ-ПЕРЕДАЧА ИД · ЗАКАЗЧИКУ И ТЕХНАДЗОРУ</span>
          <h3>Акт приёма-передачи исполнительной документации</h3>
          <p className="muted-copy">
            Реестр документов описи со статусами «готов / передан / принят заказчиком», датами и подписями сторон.
            Непереданные документы попадают в сводку «что не передано» и в оперативные сигналы площадки.
          </p>
        </div>
        <FileText size={19} />
      </div>

      <div className="metric-grid" style={{ marginTop: 12 }}>
        <div className="metric-card"><span>Документов в описи</span><b>{s.total}</b><small>Акты, паспорта, журналы</small></div>
        <div className="metric-card"><span>Принято заказчиком</span><b>{s.acceptedCount}</b><small>{s.completedPercent}% комплекта</small></div>
        <div className="metric-card"><span>Не передано</span><b>{s.readyCount}</b><small>Статус «Готов»</small></div>
        <div className="metric-card"><span>Передано, не принято</span><b>{s.transferredCount}</b><small>Ждут приёмки заказчиком</small></div>
      </div>

      {s.alerts.length > 0 ? (
        <div className="info-banner" style={{ marginTop: 10 }}>
          <b>Оповещение по непереданным документам:</b>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {s.alerts.map((alert, idx) => <li key={idx}>{alert}</li>)}
          </ul>
        </div>
      ) : s.total > 0 ? (
        <div className="info-banner" style={{ marginTop: 10 }}>
          <b>Комплект передан полностью:</b> все документы описи приняты заказчиком.
        </div>
      ) : (
        <p className="muted-copy" style={{ marginTop: 10 }}>
          В описи пока нет документов — добавьте акты АОСР, партии входного контроля или журналы, и реестр передачи сформируется автоматически.
        </p>
      )}

      <div className="form-grid" style={{ marginTop: 12 }}>
        <label>Номер акта<input value={record.actNumber} onChange={e => patch({ actNumber: e.target.value })} placeholder="1" /></label>
        <label>Дата акта<input type="date" value={record.actDate} onChange={e => patch({ actDate: e.target.value })} /></label>
        <label className="form-wide">Объект капитального строительства<input value={record.objectName} onChange={e => patch({ objectName: e.target.value })} /></label>
        <label>Сдал: сторона / должность<input value={record.handedByRole} onChange={e => patch({ handedByRole: e.target.value })} /></label>
        <label>Сдал: Ф.И.О.<input value={record.handedByName} onChange={e => patch({ handedByName: e.target.value })} placeholder="Представитель генподрядчика / ПТО" /></label>
        <label className="form-wide">Основание сдавшего (приказ, доверенность, НРС)<input value={record.handedByBasis} onChange={e => patch({ handedByBasis: e.target.value })} /></label>
        <label>Принял: сторона / должность<input value={record.acceptedByRole} onChange={e => patch({ acceptedByRole: e.target.value })} /></label>
        <label>Принял: Ф.И.О.<input value={record.acceptedByName} onChange={e => patch({ acceptedByName: e.target.value })} placeholder="Представитель заказчика / технадзор" /></label>
        <label className="form-wide">Основание принявшего (приказ, доверенность, НРС)<input value={record.acceptedByBasis} onChange={e => patch({ acceptedByBasis: e.target.value })} /></label>
        <label>Дата передачи документов<input type="date" value={record.handedDate ?? ''} onChange={e => patch({ handedDate: e.target.value || null })} /></label>
        <label>Дата приёмки заказчиком<input type="date" value={record.acceptedDate ?? ''} onChange={e => patch({ acceptedDate: e.target.value || null })} /></label>
        <label className="form-wide">Примечания к акту<input value={record.note} onChange={e => patch({ note: e.target.value })} placeholder="Например: том ИД передан в 3 экземплярах, электронная копия направлена по ЭДО" /></label>
      </div>

      <div className="section-actions" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="secondary-button compact-button"
          disabled={!participants}
          onClick={() => {
            setRecord(prev => applyParticipantsToIdTransfer(prev, participants));
            onNotify('Подписи и объект подставлены из реквизитов участников проекта.');
          }}
        >
          Взять подписи из реквизитов
        </button>
        <button
          type="button"
          className="secondary-button compact-button"
          disabled={allKeys.length === 0}
          onClick={() => {
            setRecord(prev => setAllDocumentsStatus(prev, allKeys, 'transferred', record.handedDate || today));
            onNotify(`Все документы описи (${allKeys.length}) отмечены как переданные.`);
          }}
        >
          <CheckSquare size={14} /> Отметить все переданными
        </button>
        <button
          type="button"
          className="secondary-button compact-button"
          disabled={allKeys.length === 0}
          onClick={() => {
            setRecord(prev => setAllDocumentsStatus(prev, allKeys, 'accepted', record.acceptedDate || today));
            onNotify(`Все документы описи (${allKeys.length}) приняты заказчиком.`);
          }}
        >
          <CheckSquare size={14} /> Принять все заказчиком
        </button>
        <button type="button" className="primary-button compact-button" disabled={busy} onClick={() => void save()}>
          <Save size={15} /> {busy ? 'Сохранение…' : 'Сохранить акт'}
        </button>
      </div>

      {view.rows.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>№</th>
                <th>Документ описи</th>
                <th>Статус</th>
                <th>Передан</th>
                <th>Принят</th>
                <th>Примечание</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map(row => (
                <tr key={row.key}>
                  <td>{row.index}</td>
                  <td>
                    <b>{row.numberAndDate}</b>
                    <small className="muted-copy" style={{ display: 'block' }}>{row.category} · {row.title}</small>
                    <small className="muted-copy" style={{ display: 'block' }}>В описи: {row.registryStatusLabel}</small>
                  </td>
                  <td>
                    <select
                      aria-label={`Статус ${row.title}`}
                      value={row.status}
                      onChange={e => setRecord(prev => setDocumentTransferStatus(prev, row.key, e.target.value as IdTransferStatus))}
                    >
                      {ID_TRANSFER_STATUS_ORDER.map(st => (
                        <option key={st} value={st}>{ID_TRANSFER_STATUS_LABELS[st]}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      type="date"
                      aria-label={`Дата передачи ${row.title}`}
                      value={row.transferredDate ?? ''}
                      disabled={row.status === 'ready'}
                      onChange={e => setRecord(prev => setDocumentField(prev, row.key, 'transferredDate', e.target.value || null))}
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      aria-label={`Дата приёмки ${row.title}`}
                      value={row.acceptedDate ?? ''}
                      disabled={row.status !== 'accepted'}
                      onChange={e => setRecord(prev => setDocumentField(prev, row.key, 'acceptedDate', e.target.value || null))}
                    />
                  </td>
                  <td>
                    <input
                      aria-label={`Примечание ${row.title}`}
                      value={row.note}
                      onChange={e => setRecord(prev => setDocumentField(prev, row.key, 'note', e.target.value))}
                      placeholder="—"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="section-actions" style={{ marginTop: 12 }}>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void exportFile('docx')}>
          <FileText size={15} /> Акт Word (.docx)
        </button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void exportFile('xlsx')}>
          <FileSpreadsheet size={15} /> Реестр Excel (.xlsx)
        </button>
        <button type="button" className="primary-button" disabled={busy} onClick={printPdf}>
          <Printer size={15} /> Акт PDF / Печать A4
        </button>
      </div>
    </section>
  );
}
