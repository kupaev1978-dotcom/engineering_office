import { useEffect, useState } from 'react';
import { Edit3, FileText, Plus, Printer, Save, Send, Trash2 } from 'lucide-react';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import {
  NOTICE_KIND_LABELS,
  NOTICE_KINDS,
  NOTICE_STATUSES,
  NOTICE_STATUS_LABELS,
  applyParticipantsToNotice,
  buildNoticeDocx,
  buildNoticePrintHtml,
  createConstructionNotice,
  defaultNoticeAttachments,
  noticeEventDateLabel,
  validateConstructionNotice,
  type ConstructionNoticeRecord,
  type NoticeKind,
  type NoticeSendStatus,
} from '../../core/pto/notices';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';

function nextNoticeNumber(rows: readonly ConstructionNoticeRecord[]): string {
  const numbers = rows
    .map(r => Number(String(r.number).replace(',', '.')))
    .filter(n => Number.isFinite(n) && n > 0);
  return String((numbers.length ? Math.max(...numbers) : 0) + 1);
}

function sortNotices(rows: ConstructionNoticeRecord[]): ConstructionNoticeRecord[] {
  return rows.slice().sort((a, b) =>
    b.noticeDate.localeCompare(a.noticeDate) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

/** Экран «Извещения»: реестр извещений и уведомлений по СП 48.13330.2019 п. 6.2.3. */
export function NoticesPanel({
  projectId,
  projectName,
  objectName,
  objectAddress,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  objectName?: string;
  objectAddress?: string;
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [notices, setNotices] = useState<ConstructionNoticeRecord[]>([]);
  const [form, setForm] = useState<ConstructionNoticeRecord>(() =>
    createConstructionNotice({ projectId, projectName, objectName, objectAddress, participants, kind: 'start' }),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useRecordFocus(
    ['notice'],
    target => flashRecordElement(target.id),
    { accept: target => target.projectId === projectId, readyKey: projectId },
  );

  useEffect(() => {
    let active = true;
    void (projectId ? ptoRepository.listNotices(projectId) : Promise.resolve([])).then(rows => {
      if (!active) return;
      const sorted = sortNotices(rows);
      setNotices(sorted);
      setEditingId(null);
      setForm(createConstructionNotice({
        projectId, projectName, objectName, objectAddress, participants,
        kind: 'start', number: nextNoticeNumber(sorted),
      }));
    }).catch(() => onNotify('Не удалось загрузить реестр извещений.'));
    return () => { active = false; };
  }, [projectId]);

  const patch = (partial: Partial<ConstructionNoticeRecord>) => setForm(prev => ({ ...prev, ...partial }));

  const startNew = (kind: NoticeKind = form.kind) => {
    setEditingId(null);
    setForm(createConstructionNotice({
      projectId, projectName, objectName, objectAddress, participants,
      kind, number: nextNoticeNumber(notices),
    }));
  };

  const changeKind = (kind: NoticeKind) => {
    setForm(prev => {
      const oldDefault = defaultNoticeAttachments(prev.kind);
      const attachments = (!prev.attachments.trim() || prev.attachments === oldDefault)
        ? defaultNoticeAttachments(kind)
        : prev.attachments;
      return { ...prev, kind, attachments };
    });
  };

  const changeStatus = (status: NoticeSendStatus) => {
    const today = new Date().toISOString().slice(0, 10);
    setForm(prev => {
      if (status === 'draft') return { ...prev, status, sentDate: null, deliveryDate: null };
      if (status === 'sent') return { ...prev, status, sentDate: prev.sentDate || today, deliveryDate: null };
      return { ...prev, status, sentDate: prev.sentDate || today, deliveryDate: prev.deliveryDate || today };
    });
  };

  const save = async () => {
    const now = new Date().toISOString();
    const existing = editingId ? notices.find(n => n.id === editingId) ?? null : null;
    const record: ConstructionNoticeRecord = {
      ...form,
      id: existing?.id ?? form.id,
      projectId,
      createdAt: existing?.createdAt ?? form.createdAt,
      updatedAt: now,
      revision: existing ? existing.revision + 1 : 1,
    };
    const v = validateConstructionNotice(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.saveNotice(record);
      const rows = sortNotices(await ptoRepository.listNotices(projectId));
      setNotices(rows);
      setEditingId(null);
      setForm(createConstructionNotice({
        projectId, projectName, objectName, objectAddress, participants,
        kind: record.kind, number: nextNoticeNumber(rows),
      }));
      await onChanged?.();
      onNotify(existing ? `Извещение № ${record.number} обновлено.` : `Извещение № ${record.number} сохранено в реестр.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить извещение.');
    } finally {
      setBusy(false);
    }
  };

  const editNotice = (record: ConstructionNoticeRecord) => {
    setEditingId(record.id);
    setForm({ ...record });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeNotice = async (record: ConstructionNoticeRecord) => {
    if (!window.confirm(`Удалить извещение № ${record.number}?`)) return;
    await ptoRepository.deleteNotice(record.id);
    const rows = sortNotices(await ptoRepository.listNotices(projectId));
    setNotices(rows);
    if (editingId === record.id) {
      setEditingId(null);
      setForm(createConstructionNotice({
        projectId, projectName, objectName, objectAddress, participants,
        kind: record.kind, number: nextNoticeNumber(rows),
      }));
    }
    onNotify('Извещение удалено из реестра.');
  };

  const exportDocx = async (record: ConstructionNoticeRecord) => {
    const blob = buildNoticeDocx(record);
    const safeNum = record.number.replace(/[^\p{L}\p{N}-]+/gu, '_') || '1';
    const fileName = `${record.kind}-${safeNum}.docx`;
    const outcome = await deliverExportFile(blob, fileName, false, NOTICE_KIND_LABELS[record.kind]);
    if (outcome === 'downloaded' || outcome === 'shared') onNotify(`Файл ${fileName} сохранён.`);
  };

  const printPdf = (record: ConstructionNoticeRecord) => {
    const ok = printHtmlDocument(buildNoticePrintHtml(record));
    if (!ok) onNotify('Не удалось открыть печать извещения в этом браузере.');
  };

  const draftCount = notices.filter(n => n.status === 'draft').length;
  const sentCount = notices.filter(n => n.status === 'sent').length;
  const deliveredCount = notices.filter(n => n.status === 'delivered').length;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ИЗВЕЩЕНИЯ И УВЕДОМЛЕНИЯ · СП 48.13330.2019 П. 6.2.3</span>
            <h3>{editingId ? `Редактирование извещения № ${form.number}` : 'Новое извещение или уведомление'}</h3>
            <p className="muted-copy">
              Извещение о начале строительства, уведомление об окончании работ, извещения о приостановке и возобновлении.
              Поля: дата, адресат, вложение, способ направления и статус отправки. Выгрузка в Word, PDF и печать A4.
            </p>
          </div>
          <Send size={19} />
        </div>

        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label className="form-wide">
            Вид извещения
            <select value={form.kind} onChange={e => changeKind(e.target.value as NoticeKind)}>
              {NOTICE_KINDS.map(kind => <option key={kind} value={kind}>{NOTICE_KIND_LABELS[kind]}</option>)}
            </select>
          </label>
          <label>Номер<input value={form.number} onChange={e => patch({ number: e.target.value })} placeholder="1" /></label>
          <label>Дата извещения<input type="date" value={form.noticeDate} onChange={e => patch({ noticeDate: e.target.value })} /></label>
          <label>Статус отправки
            <select value={form.status} onChange={e => changeStatus(e.target.value as NoticeSendStatus)}>
              {NOTICE_STATUSES.map(status => <option key={status} value={status}>{NOTICE_STATUS_LABELS[status]}</option>)}
            </select>
          </label>
          <label className="form-wide">Объект капитального строительства<input value={form.objectName} onChange={e => patch({ objectName: e.target.value })} /></label>
          <label className="form-wide">Адрес объекта<input value={form.objectAddress} onChange={e => patch({ objectAddress: e.target.value })} placeholder="Город, улица, № участка" /></label>
          <label className="form-wide">Основание (разрешение на строительство, договор подряда)<input value={form.basis} onChange={e => patch({ basis: e.target.value })} /></label>
          <label>Заявитель (организация)<input value={form.senderOrg} onChange={e => patch({ senderOrg: e.target.value })} /></label>
          <label>Подписант (должность, Ф.И.О.)<input value={form.senderName} onChange={e => patch({ senderName: e.target.value })} /></label>
          <label>Основание полномочий<input value={form.senderBasis} onChange={e => patch({ senderBasis: e.target.value })} placeholder="Приказ / доверенность / НРС" /></label>
          <label className="form-wide">Адресат (орган госстройнадзора / организация)<input value={form.addresseeOrg} onChange={e => patch({ addresseeOrg: e.target.value })} /></label>
          <label>Должность, Ф.И.О. адресата<input value={form.addresseeName} onChange={e => patch({ addresseeName: e.target.value })} /></label>
          <label>Адрес адресата<input value={form.addresseeAddress} onChange={e => patch({ addresseeAddress: e.target.value })} /></label>
          <label>{noticeEventDateLabel(form.kind)}<input type="date" value={form.eventDate ?? ''} onChange={e => patch({ eventDate: e.target.value || null })} /></label>
          <label>Способ направления<input value={form.deliveryMethod} onChange={e => patch({ deliveryMethod: e.target.value })} /></label>
          {form.status !== 'draft' && (
            <label>Дата отправки<input type="date" value={form.sentDate ?? ''} onChange={e => patch({ sentDate: e.target.value || null })} /></label>
          )}
          {form.status === 'delivered' && (
            <label>Дата доставки / получения<input type="date" value={form.deliveryDate ?? ''} onChange={e => patch({ deliveryDate: e.target.value || null })} /></label>
          )}
          <label className="form-wide">Предмет извещения / краткое описание работ<input value={form.workScope} onChange={e => patch({ workScope: e.target.value })} /></label>
          <label className="form-wide">Примечание / причина приостановки<input value={form.note} onChange={e => patch({ note: e.target.value })} /></label>
          <label className="form-wide">
            Вложение (перечень приложений, каждое с новой строки)
            <textarea rows={4} value={form.attachments} onChange={e => patch({ attachments: e.target.value })} />
          </label>
        </div>

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="secondary-button compact-button"
            onClick={() => {
              setForm(prev => applyParticipantsToNotice(prev, participants, objectName, objectAddress));
              onNotify('Реквизиты заявителя и объекта подставлены из проекта.');
            }}
          >
            Подставить реквизиты
          </button>
          <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>
            <Save size={15} /> {busy ? 'Сохранение…' : editingId ? 'Сохранить изменения' : 'Сохранить в реестр'}
          </button>
          <button type="button" className="secondary-button" onClick={() => startNew(form.kind)}>
            <Plus size={15} /> Новое извещение
          </button>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РЕЕСТР ИЗВЕЩЕНИЙ И УВЕДОМЛЕНИЙ</span>
            <h3>Отправка и вручение · {notices.length}</h3>
            <p className="muted-copy">Контроль статуса отправки и вложений по каждому извещению. Word, PDF и печать A4 — из строки реестра.</p>
          </div>
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Всего извещений</span><b>{notices.length}</b><small>По выбранному проекту</small></div>
          <div className="metric-card"><span>Подготовлено</span><b>{draftCount}</b><small>Черновики к отправке</small></div>
          <div className="metric-card"><span>Отправлено</span><b>{sentCount}</b><small>Ожидают доставки</small></div>
          <div className="metric-card"><span>Доставлено / получено</span><b>{deliveredCount}</b><small>Вручено адресату</small></div>
        </div>

        {notices.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 12 }}>
            Извещений пока нет. Заполните форму выше и сохраните первое извещение (например, о начале строительства) —
            оно появится в реестре с кнопками выгрузки и печати.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Вид и номер</th>
                  <th>Дата</th>
                  <th>Адресат</th>
                  <th>Вложение</th>
                  <th>Статус отправки</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {notices.map(rec => (
                  <tr key={rec.id} data-record-id={rec.id}>
                    <td>
                      <b>{NOTICE_KIND_LABELS[rec.kind]}</b>
                      <small className="muted-copy" style={{ display: 'block' }}>
                        № {rec.number}{rec.eventDate ? ` · ${noticeEventDateLabel(rec.kind)}: ${rec.eventDate}` : ''}
                      </small>
                    </td>
                    <td>{rec.noticeDate}</td>
                    <td>
                      {rec.addresseeOrg}
                      {rec.addresseeName ? <small className="muted-copy" style={{ display: 'block' }}>{rec.addresseeName}</small> : null}
                      {rec.addresseeAddress ? <small className="muted-copy" style={{ display: 'block' }}>{rec.addresseeAddress}</small> : null}
                    </td>
                    <td>
                      <small className="muted-copy" style={{ whiteSpace: 'pre-wrap' }} title={rec.attachments}>
                        {rec.attachments.split('\n')[0] || '—'}
                      </small>
                    </td>
                    <td>
                      <span className={`status-pill ${rec.status === 'delivered' ? 'verified' : rec.status === 'sent' ? 'warning' : ''}`}>
                        {NOTICE_STATUS_LABELS[rec.status]}
                      </span>
                      {rec.sentDate && <small className="muted-copy" style={{ display: 'block' }}>отпр. {rec.sentDate}</small>}
                      {rec.deliveryDate && <small className="muted-copy" style={{ display: 'block' }}>дост. {rec.deliveryDate}</small>}
                    </td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="secondary-button compact-button" onClick={() => void exportDocx(rec)}>
                        <FileText size={14} /> Word
                      </button>
                      <button type="button" className="secondary-button compact-button" onClick={() => printPdf(rec)}>
                        <Printer size={14} /> PDF / Печать
                      </button>
                      <button type="button" className="secondary-button compact-button" onClick={() => editNotice(rec)} title="Изменить">
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="mini-icon-button danger" title="Удалить" onClick={() => void removeNotice(rec)}>
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
