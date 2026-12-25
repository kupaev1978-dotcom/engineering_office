import { Edit3, FileSpreadsheet, FileText, Send, Share2, Trash2 } from 'lucide-react';
import { getActTemplateMeta, type ActSignatureSummary, type ExecutiveActRecord } from '../../core/pto/acts';

/** Карточка акта в реестре «Акты АОСР»: статус подписания, выгрузки Word/Excel/XML, печать и действия. */
export function ExecutiveActCard({
  act,
  photosCount,
  checked,
  signature,
  onToggle,
  onExport,
  onExportXml,
  onPrint,
  onSigning,
  onEdit,
  onDelete,
}: {
  act: ExecutiveActRecord;
  photosCount: number;
  checked: boolean;
  signature: ActSignatureSummary;
  onToggle: () => void;
  onExport: (format: 'docx' | 'xlsx', share: boolean) => void;
  onExportXml: () => void;
  onPrint: () => void;
  onSigning: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const tMeta = getActTemplateMeta(act.templateId);
  return (
    <article className="geometry-item" data-record-id={act.id}>
      <div className="geometry-item-head">
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={checked} onChange={onToggle} style={{ width: 20, height: 20, marginTop: 2 }} aria-label={`Выбрать акт ${act.actNumber}`} />
          <div>
            <b>{tMeta.shortName} № {act.actNumber} · {act.workDescription}</b>
            <small>
              {act.actDate} · {act.locationAxis || 'Оси не указаны'} · Файлов: {photosCount} ·{' '}
              <span className={`status-pill ${signature.allSigned ? 'verified' : 'warning'}`}>{signature.statusLabel}</span>
              {' '}· Оригиналы: {signature.originalsReceivedCount}/{signature.totalCount}
            </small>
            {act.signing?.status === 'returned' && !signature.allSigned && (
              <small style={{ display: 'block' }}>
                <span className="status-pill danger">Возвращён на доработку</span>
                {act.signing.returnComment ? ` ${act.signing.returnComment}` : ''}
              </small>
            )}
            {!signature.allSigned && (
              <small className="muted-copy" style={{ display: 'block' }}>{signature.missingLabel}</small>
            )}
          </div>
        </div>
      </div>
      <div className="act-export-bar">
        <button className="secondary-button compact-button" onClick={() => onExport('docx', false)}>
          <FileText size={15} /> Word (.docx)
        </button>
        <button className="secondary-button compact-button" onClick={() => onExport('xlsx', false)}>
          <FileSpreadsheet size={15} /> Excel (.xlsx)
        </button>
        <button className="secondary-button compact-button" onClick={onExportXml} title="Экспорт XML по структуре Приказа Минстроя № 344/пр">
          <FileText size={15} /> XML (№ 344/пр)
        </button>
        <button className="primary-button compact-button" onClick={() => onExport('docx', true)}>
          <Send size={15} /> На ноутбук (Word)
        </button>
        <button className="primary-button compact-button" onClick={() => onExport('xlsx', true)}>
          <Share2 size={15} /> На ноутбук (Excel)
        </button>
        <button className="secondary-button compact-button" onClick={onPrint}>
          <FileText size={15} /> Печать А4
        </button>
        <button className="secondary-button compact-button" title="Открыть маршрут подписания и согласования" onClick={onSigning}>
          <Edit3 size={15} /> Подписание
        </button>
        <button className="secondary-button compact-button" onClick={onEdit}>
          Изменить
        </button>
        <button className="mini-icon-button danger" title="Удалить" onClick={onDelete}>
          <Trash2 size={14} />
        </button>
      </div>
    </article>
  );
}
