import { useEffect, useMemo, useState } from 'react';
import { FileText, Plus, Printer, Save, Trash2 } from 'lucide-react';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import {
  PRESCRIPTION_SOURCE_LABELS,
  PRESCRIPTION_STATUSES,
  PRESCRIPTION_STATUS_LABELS,
  SUPERVISION_STATUSES,
  SUPERVISION_STATUS_LABELS,
  buildPrescriptionDocx,
  buildPrescriptionPrintHtml,
  buildPrescriptionsRegisterDocx,
  buildPrescriptionsRegisterPrintHtml,
  buildSupervisionJournalDocx,
  buildSupervisionJournalPrintHtml,
  createPrescription,
  createSupervisionEntry,
  isPrescriptionOverdue,
  isSupervisionEntryOverdue,
  sortPrescriptions,
  sortSupervisionEntries,
  summarizeAuthorSupervision,
  validatePrescription,
  validateSupervisionEntry,
  type PrescriptionRecord,
  type PrescriptionSource,
  type PrescriptionStatus,
  type SupervisionEntry,
  type SupervisionStatus,
} from '../../core/pto/authorSupervision';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';

const todayIso = () => new Date().toISOString().slice(0, 10);

function nextNumber(records: readonly PrescriptionRecord[]): string {
  const numbers = records
    .map(r => Number(String(r.number).replace(',', '.')))
    .filter(n => Number.isFinite(n) && n > 0);
  return String((numbers.length ? Math.max(...numbers) : 0) + 1);
}

/** Экран «Авторский надзор»: журнал записей и реестр предписаний с выгрузкой Word/PDF. */
export function AuthorSupervisionPanel({
  projectId,
  projectName,
  objectName,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  objectName?: string;
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [mode, setMode] = useState<'journal' | 'prescriptions'>('journal');
  const [entries, setEntries] = useState<SupervisionEntry[]>([]);
  const [prescriptions, setPrescriptions] = useState<PrescriptionRecord[]>([]);
  const [entryForm, setEntryForm] = useState<SupervisionEntry>(() =>
    createSupervisionEntry({ projectId, projectName, objectName, authorOrg: participants?.designerOrg ?? '', authorName: participants?.repDesigner ?? '' }),
  );
  const [entryEditingId, setEntryEditingId] = useState<string | null>(null);
  const [prescriptionForm, setPrescriptionForm] = useState<PrescriptionRecord>(() =>
    createPrescription({ projectId, projectName, objectName, issuedByOrg: participants?.designerOrg ?? '', issuedByName: participants?.repDesigner ?? '' }),
  );
  const [prescriptionEditingId, setPrescriptionEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!projectId) { if (active) { setEntries([]); setPrescriptions([]); } return; }
      try {
        const [entryRows, rxRows] = await Promise.all([
          ptoRepository.listSupervisionEntries(projectId),
          ptoRepository.listPrescriptions(projectId),
        ]);
        if (!active) return;
        const sortedEntries = sortSupervisionEntries(entryRows);
        const sortedRx = sortPrescriptions(rxRows);
        setEntries(sortedEntries);
        setPrescriptions(sortedRx);
        setEntryEditingId(null);
        setPrescriptionEditingId(null);
        setEntryForm(createSupervisionEntry({ projectId, projectName, objectName, authorOrg: participants?.designerOrg ?? '', authorName: participants?.repDesigner ?? '' }));
        setPrescriptionForm(createPrescription({ projectId, projectName, objectName, issuedByOrg: participants?.designerOrg ?? '', issuedByName: participants?.repDesigner ?? '', number: nextNumber(sortedRx) }));
      } catch {
        if (active) onNotify('Не удалось загрузить журнал авторского надзора.');
      }
    })();
    return () => { active = false; };
  }, [projectId]);

  const summary = useMemo(() => summarizeAuthorSupervision(entries, prescriptions, todayIso()), [entries, prescriptions]);

  const patchEntry = (partial: Partial<SupervisionEntry>) => setEntryForm(prev => ({ ...prev, ...partial }));
  const patchRx = (partial: Partial<PrescriptionRecord>) => setPrescriptionForm(prev => ({ ...prev, ...partial }));

  const startNewEntry = () => {
    setEntryEditingId(null);
    setEntryForm(createSupervisionEntry({ projectId, projectName, objectName, authorOrg: participants?.designerOrg ?? '', authorName: participants?.repDesigner ?? '' }));
  };

  const startNewRx = () => {
    setPrescriptionEditingId(null);
    setPrescriptionForm(createPrescription({ projectId, projectName, objectName, issuedByOrg: participants?.designerOrg ?? '', issuedByName: participants?.repDesigner ?? '', number: nextNumber(prescriptions) }));
  };

  const saveEntry = async () => {
    const now = new Date().toISOString();
    const existing = entryEditingId ? entries.find(e => e.id === entryEditingId) ?? null : null;
    const record: SupervisionEntry = {
      ...entryForm,
      id: existing?.id ?? entryForm.id,
      projectId,
      createdAt: existing?.createdAt ?? entryForm.createdAt,
      updatedAt: now,
      revision: existing ? existing.revision + 1 : 1,
    };
    const check = validateSupervisionEntry(record);
    if (!check.valid) { onNotify(check.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.saveSupervisionEntry(record);
      const rows = sortSupervisionEntries(await ptoRepository.listSupervisionEntries(projectId));
      setEntries(rows);
      setEntryEditingId(null);
      setEntryForm(createSupervisionEntry({ projectId, projectName, objectName, authorOrg: participants?.designerOrg ?? '', authorName: participants?.repDesigner ?? '' }));
      await onChanged?.();
      onNotify(existing ? 'Запись журнала авторского надзора обновлена.' : 'Запись журнала авторского надзора сохранена.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить запись журнала.');
    } finally {
      setBusy(false);
    }
  };

  const editEntry = (record: SupervisionEntry) => {
    setMode('journal');
    setEntryEditingId(record.id);
    setEntryForm({ ...record });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeEntry = async (record: SupervisionEntry) => {
    if (!window.confirm(`Удалить запись журнала авторского надзора от ${record.entryDate}?`)) return;
    await ptoRepository.deleteSupervisionEntry(record.id);
    setEntries(sortSupervisionEntries(await ptoRepository.listSupervisionEntries(projectId)));
    if (entryEditingId === record.id) startNewEntry();
    onNotify('Запись журнала авторского надзора удалена.');
  };

  const setEntryStatus = async (record: SupervisionEntry, status: SupervisionStatus) => {
    await ptoRepository.saveSupervisionEntry({ ...record, status, updatedAt: new Date().toISOString(), revision: record.revision + 1 });
    setEntries(sortSupervisionEntries(await ptoRepository.listSupervisionEntries(projectId)));
  };

  const saveRx = async () => {
    const now = new Date().toISOString();
    const existing = prescriptionEditingId ? prescriptions.find(p => p.id === prescriptionEditingId) ?? null : null;
    const record: PrescriptionRecord = {
      ...prescriptionForm,
      id: existing?.id ?? prescriptionForm.id,
      projectId,
      createdAt: existing?.createdAt ?? prescriptionForm.createdAt,
      updatedAt: now,
      revision: existing ? existing.revision + 1 : 1,
    };
    const check = validatePrescription(record);
    if (!check.valid) { onNotify(check.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.savePrescription(record);
      const rows = sortPrescriptions(await ptoRepository.listPrescriptions(projectId));
      setPrescriptions(rows);
      setPrescriptionEditingId(null);
      setPrescriptionForm(createPrescription({ projectId, projectName, objectName, issuedByOrg: participants?.designerOrg ?? '', issuedByName: participants?.repDesigner ?? '', number: nextNumber(rows) }));
      await onChanged?.();
      onNotify(existing ? `Предписание № ${record.number} обновлено.` : `Предписание № ${record.number} сохранено в реестр.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить предписание.');
    } finally {
      setBusy(false);
    }
  };

  const editRx = (record: PrescriptionRecord) => {
    setMode('prescriptions');
    setPrescriptionEditingId(record.id);
    setPrescriptionForm({ ...record });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeRx = async (record: PrescriptionRecord) => {
    if (!window.confirm(`Удалить предписание № ${record.number}?`)) return;
    await ptoRepository.deletePrescription(record.id);
    const rows = sortPrescriptions(await ptoRepository.listPrescriptions(projectId));
    setPrescriptions(rows);
    if (prescriptionEditingId === record.id) {
      setPrescriptionEditingId(null);
      setPrescriptionForm(createPrescription({ projectId, projectName, objectName, issuedByOrg: participants?.designerOrg ?? '', issuedByName: participants?.repDesigner ?? '', number: nextNumber(rows) }));
    }
    onNotify('Предписание удалено из реестра.');
  };

  const setRxStatus = async (record: PrescriptionRecord, status: PrescriptionStatus) => {
    const today = todayIso();
    const next: PrescriptionRecord = {
      ...record,
      status,
      resolvedDate: status === 'resolved' ? (record.resolvedDate || today) : record.resolvedDate,
      verifiedDate: status === 'verified' ? (record.verifiedDate || today) : (status === 'issued' ? null : record.verifiedDate),
      updatedAt: new Date().toISOString(),
      revision: record.revision + 1,
    };
    await ptoRepository.savePrescription(next);
    setPrescriptions(sortPrescriptions(await ptoRepository.listPrescriptions(projectId)));
  };

  const exportDocx = async (kind: 'journal' | 'prescription' | 'register', record?: PrescriptionRecord) => {
    const blob = kind === 'journal'
      ? buildSupervisionJournalDocx(projectName, entries)
      : kind === 'prescription' && record
        ? buildPrescriptionDocx(record, projectName)
        : buildPrescriptionsRegisterDocx(projectName, prescriptions);
    const fileName = kind === 'journal'
      ? `zhurnal-avtorskogo-nadzora.docx`
      : kind === 'prescription' && record
        ? `predpisanie-${record.number.replace(/[^\p{L}\p{N}-]+/gu, '_') || '1'}.docx`
        : `reestr-predpisanij.docx`;
    const outcome = await deliverExportFile(blob, fileName, false, kind === 'journal' ? 'Журнал авторского надзора' : kind === 'prescription' ? 'Предписание' : 'Реестр предписаний');
    if (outcome === 'downloaded' || outcome === 'shared') onNotify(`Файл ${fileName} сохранён.`);
  };

  const printJournal = () => {
    if (!printHtmlDocument(buildSupervisionJournalPrintHtml(projectName, entries))) onNotify('Не удалось открыть печать журнала в этом браузере.');
  };
  const printRx = (record: PrescriptionRecord) => {
    if (!printHtmlDocument(buildPrescriptionPrintHtml(record, projectName))) onNotify('Не удалось открыть печать предписания в этом браузере.');
  };
  const printRegister = () => {
    if (!printHtmlDocument(buildPrescriptionsRegisterPrintHtml(projectName, prescriptions))) onNotify('Не удалось открыть печать реестра в этом браузере.');
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">АВТОРСКИЙ НАДЗОР</span><h3>Журнал и предписания</h3></div><FileText size={19} /></div>
        <p className="muted-copy" style={{ marginTop: 10 }}>Выберите проект — журнал авторского надзора и реестр предписаний ведутся по проекту.</p>
      </section>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">АВТОРСКИЙ НАДЗОР · ЖУРНАЛ И ПРЕДПИСАНИЯ</span>
            <h3>Журнал авторского надзора и реестр предписаний</h3>
            <p className="muted-copy">
              Записи авторского надзора и предписания застройщика, надзора и госстройнадзора со сроками и статусами «выдано / устранено / проверено».
              Просроченные записи выделяются; журнал, предписание и реестр выгружаются в Word и PDF (печать A4).
            </p>
          </div>
          <FileText size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Записи журнала</span><b>{summary.entriesTotal}</b><small>открыто: {summary.entriesOpen} · принято: {summary.entriesVerified}</small></div>
          <div className="metric-card"><span>Предписания</span><b>{summary.prescriptionsTotal}</b><small>выдано: {summary.prescriptionsIssued} · проверено: {summary.prescriptionsVerified}</small></div>
          <div className="metric-card"><span>Просрочено</span><b>{summary.entriesOverdue + summary.prescriptionsOverdue}</b><small>журнал: {summary.entriesOverdue} · предписания: {summary.prescriptionsOverdue}</small></div>
        </div>

        <div className="quick-chip-row" style={{ marginTop: 12 }}>
          <button type="button" className="quick-chip" style={mode === 'journal' ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined} onClick={() => setMode('journal')}>
            Журнал авторского надзора · {entries.length}
          </button>
          <button type="button" className="quick-chip" style={mode === 'prescriptions' ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined} onClick={() => setMode('prescriptions')}>
            Реестр предписаний · {prescriptions.length}
          </button>
        </div>

        <div className="section-actions" style={{ marginTop: 10 }}>
          {mode === 'journal' ? (
            <>
              <button className="primary-button" disabled={busy || entries.length === 0} onClick={() => void exportDocx('journal')}><FileText size={15} /> Журнал Word</button>
              <button className="secondary-button" disabled={entries.length === 0} onClick={printJournal}><Printer size={15} /> Журнал PDF / печать</button>
              <button className="secondary-button" onClick={startNewEntry}><Plus size={15} /> Новая запись</button>
            </>
          ) : (
            <>
              <button className="primary-button" disabled={busy || prescriptions.length === 0} onClick={() => void exportDocx('register')}><FileText size={15} /> Реестр Word</button>
              <button className="secondary-button" disabled={prescriptions.length === 0} onClick={printRegister}><Printer size={15} /> Реестр PDF / печать</button>
              <button className="secondary-button" onClick={startNewRx}><Plus size={15} /> Новое предписание</button>
            </>
          )}
        </div>
      </section>

      {mode === 'journal' && (
        <>
          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ЗАПИСЬ ЖУРНАЛА</span>
                <h3>{entryEditingId ? 'Редактирование записи авторского надзора' : 'Новая запись авторского надзора'}</h3>
              </div>
            </div>
            <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
              <label>Дата записи<input type="date" value={entryForm.entryDate} onChange={e => patchEntry({ entryDate: e.target.value })} /></label>
              <label>Срок устранения<input type="date" value={entryForm.dueDate ?? ''} onChange={e => patchEntry({ dueDate: e.target.value || null })} /></label>
              <label>Статус
                <select value={entryForm.status} onChange={e => patchEntry({ status: e.target.value as SupervisionStatus })}>
                  {SUPERVISION_STATUSES.map(s => <option key={s} value={s}>{SUPERVISION_STATUS_LABELS[s]}</option>)}
                </select>
              </label>
              <label>Автор записи (Ф.И.О.)<input value={entryForm.authorName} onChange={e => patchEntry({ authorName: e.target.value })} placeholder="Петров П.П." /></label>
              <label>Организация автора<input value={entryForm.authorOrg} onChange={e => patchEntry({ authorOrg: e.target.value })} placeholder="Проектная организация" /></label>
              <label>Роль / должность<input value={entryForm.authorRole} onChange={e => patchEntry({ authorRole: e.target.value })} /></label>
              <label className="form-wide">Объект<input value={entryForm.objectName} onChange={e => patchEntry({ objectName: e.target.value })} /></label>
              <label>Место (оси, этаж, захватка)<input value={entryForm.locationAxis} onChange={e => patchEntry({ locationAxis: e.target.value })} placeholder="Оси 1–4 / А–Г, этаж 3" /></label>
              <label>Наименование работ / конструкции<input value={entryForm.workDescription} onChange={e => patchEntry({ workDescription: e.target.value })} /></label>
              <label className="form-wide">Замечание, отклонение<textarea rows={2} value={entryForm.remark} onChange={e => patchEntry({ remark: e.target.value })} /></label>
              <label className="form-wide">Требование по устранению<textarea rows={2} value={entryForm.requirement} onChange={e => patchEntry({ requirement: e.target.value })} /></label>
              <label className="form-wide">Вложения (фото, схемы, протоколы)<input value={entryForm.attachmentsNote} onChange={e => patchEntry({ attachmentsNote: e.target.value })} placeholder="Фото № 1–3, исполнительная схема" /></label>
              <label className="form-wide">Примечание<input value={entryForm.note} onChange={e => patchEntry({ note: e.target.value })} /></label>
            </div>
            <div className="act-export-bar" style={{ marginTop: 14 }}>
              <button className="primary-button" disabled={busy} onClick={() => void saveEntry()}><Save size={15} /> Сохранить запись</button>
              {entryEditingId && <button className="secondary-button" onClick={startNewEntry}><Plus size={15} /> Новая запись</button>}
            </div>
          </section>

          <section className="surface-card settings-section">
            <div className="card-title"><div><span className="kicker">ЖУРНАЛ АВТОРСКОГО НАДЗОРА</span><h3>Записи журнала · {entries.length}</h3></div></div>
            {entries.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>Записей нет. Добавьте первую запись авторского надзора.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Дата</th><th>Автор и место</th><th>Замечание и требование</th><th>Срок / статус</th><th></th></tr></thead>
                  <tbody>
                    {entries.map(entry => {
                      const overdue = isSupervisionEntryOverdue(entry, todayIso());
                      return (
                        <tr key={entry.id}>
                          <td>{entry.entryDate}</td>
                          <td>
                            <b>{entry.authorName || '—'}</b>
                            <small className="muted-copy" style={{ display: 'block' }}>{entry.authorOrg}</small>
                            <small className="muted-copy" style={{ display: 'block' }}>{[entry.locationAxis, entry.workDescription].filter(Boolean).join(' · ')}</small>
                          </td>
                          <td>
                            {entry.remark}
                            {entry.requirement ? <small className="muted-copy" style={{ display: 'block' }}>Требование: {entry.requirement}</small> : null}
                          </td>
                          <td>
                            {entry.dueDate || '—'}
                            <span className={`status-pill ${entry.status === 'verified' ? 'verified' : overdue ? 'warning' : ''}`} style={{ marginLeft: 6 }}>
                              {overdue ? 'Просрочено' : SUPERVISION_STATUS_LABELS[entry.status]}
                            </span>
                          </td>
                          <td>
                            <div className="section-actions">
                              {entry.status !== 'resolved' && entry.status !== 'verified' && (
                                <button className="secondary-button compact-button" onClick={() => void setEntryStatus(entry, 'resolved')}>Устранено</button>
                              )}
                              {entry.status !== 'verified' && (
                                <button className="secondary-button compact-button" onClick={() => void setEntryStatus(entry, 'verified')}>Принято</button>
                              )}
                              <button className="secondary-button compact-button" onClick={() => editEntry(entry)}>Изменить</button>
                              <button className="secondary-button compact-button" onClick={() => void removeEntry(entry)}><Trash2 size={14} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {mode === 'prescriptions' && (
        <>
          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ПРЕДПИСАНИЕ</span>
                <h3>{prescriptionEditingId ? `Редактирование предписания № ${prescriptionForm.number}` : 'Новое предписание'}</h3>
              </div>
            </div>
            <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
              <label>Источник предписания
                <select value={prescriptionForm.source} onChange={e => {
                  const source = e.target.value as PrescriptionSource;
                  patchRx({ source, issuedByOrg: prescriptionForm.issuedByOrg || (source === 'author' ? 'Проектная организация (авторский надзор)' : '') });
                }}>
                  {(['author', 'customer', 'gosstroynadzor'] as const).map(s => <option key={s} value={s}>{PRESCRIPTION_SOURCE_LABELS[s]}</option>)}
                </select>
              </label>
              <label>Номер<input value={prescriptionForm.number} onChange={e => patchRx({ number: e.target.value })} /></label>
              <label>Дата выдачи<input type="date" value={prescriptionForm.issueDate} onChange={e => patchRx({ issueDate: e.target.value })} /></label>
              <label>Срок устранения<input type="date" value={prescriptionForm.dueDate} onChange={e => patchRx({ dueDate: e.target.value })} /></label>
              <label>Статус
                <select value={prescriptionForm.status} onChange={e => patchRx({ status: e.target.value as PrescriptionStatus })}>
                  {PRESCRIPTION_STATUSES.map(s => <option key={s} value={s}>{PRESCRIPTION_STATUS_LABELS[s]}</option>)}
                </select>
              </label>
              <label>Кто выдал (организация)<input value={prescriptionForm.issuedByOrg} onChange={e => patchRx({ issuedByOrg: e.target.value })} /></label>
              <label>Подписант (Ф.И.О.)<input value={prescriptionForm.issuedByName} onChange={e => patchRx({ issuedByName: e.target.value })} /></label>
              <label>Основание полномочий<input value={prescriptionForm.issuedByBasis} onChange={e => patchRx({ issuedByBasis: e.target.value })} placeholder="Приказ / доверенность" /></label>
              <label>Кому выдано (организация)<input value={prescriptionForm.addresseeOrg} onChange={e => patchRx({ addresseeOrg: e.target.value })} /></label>
              <label>Представитель адресата<input value={prescriptionForm.addresseeName} onChange={e => patchRx({ addresseeName: e.target.value })} /></label>
              <label className="form-wide">Объект<input value={prescriptionForm.objectName} onChange={e => patchRx({ objectName: e.target.value })} /></label>
              <label className="form-wide">Место выявления (оси, этаж, захватка)<input value={prescriptionForm.locationAxis} onChange={e => patchRx({ locationAxis: e.target.value })} /></label>
              <label className="form-wide">Выявленное нарушение<textarea rows={2} value={prescriptionForm.violation} onChange={e => patchRx({ violation: e.target.value })} /></label>
              <label className="form-wide">Требование по устранению<textarea rows={2} value={prescriptionForm.requirement} onChange={e => patchRx({ requirement: e.target.value })} /></label>
              <label className="form-wide">Отметка об устранении<input value={prescriptionForm.resolutionNote} onChange={e => patchRx({ resolutionNote: e.target.value })} /></label>
              <label>Дата устранения<input type="date" value={prescriptionForm.resolvedDate ?? ''} onChange={e => patchRx({ resolvedDate: e.target.value || null })} /></label>
              <label>Дата проверки<input type="date" value={prescriptionForm.verifiedDate ?? ''} onChange={e => patchRx({ verifiedDate: e.target.value || null })} /></label>
            </div>
            <div className="act-export-bar" style={{ marginTop: 14 }}>
              <button className="primary-button" disabled={busy} onClick={() => void saveRx()}><Save size={15} /> Сохранить предписание</button>
              {prescriptionEditingId && <button className="secondary-button" onClick={startNewRx}><Plus size={15} /> Новое предписание</button>}
            </div>
          </section>

          <section className="surface-card settings-section">
            <div className="card-title"><div><span className="kicker">РЕЕСТР ПРЕДПИСАНИЙ</span><h3>Предписания · {prescriptions.length}</h3></div></div>
            {prescriptions.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>Предписаний нет.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>№ / дата</th><th>Источник и адресат</th><th>Нарушение и требование</th><th>Срок / статус</th><th></th></tr></thead>
                  <tbody>
                    {prescriptions.map(record => {
                      const overdue = isPrescriptionOverdue(record, todayIso());
                      return (
                        <tr key={record.id}>
                          <td><b>№ {record.number}</b><small className="muted-copy" style={{ display: 'block' }}>{record.issueDate}</small></td>
                          <td>
                            {PRESCRIPTION_SOURCE_LABELS[record.source]}
                            <small className="muted-copy" style={{ display: 'block' }}>{record.addresseeOrg || '—'}</small>
                            <small className="muted-copy" style={{ display: 'block' }}>{record.locationAxis}</small>
                          </td>
                          <td>
                            {record.violation}
                            {record.requirement ? <small className="muted-copy" style={{ display: 'block' }}>Требование: {record.requirement}</small> : null}
                          </td>
                          <td>
                            {record.dueDate}
                            <span className={`status-pill ${record.status === 'verified' ? 'verified' : overdue ? 'warning' : ''}`} style={{ marginLeft: 6 }}>
                              {overdue ? 'Просрочено' : PRESCRIPTION_STATUS_LABELS[record.status]}
                            </span>
                          </td>
                          <td>
                            <div className="section-actions">
                              <button className="secondary-button compact-button" onClick={() => void exportDocx('prescription', record)}><FileText size={14} /> Word</button>
                              <button className="secondary-button compact-button" onClick={() => printRx(record)}><Printer size={14} /></button>
                              {record.status === 'issued' && <button className="secondary-button compact-button" onClick={() => void setRxStatus(record, 'resolved')}>Устранено</button>}
                              {record.status !== 'verified' && <button className="secondary-button compact-button" onClick={() => void setRxStatus(record, 'verified')}>Проверено</button>}
                              <button className="secondary-button compact-button" onClick={() => editRx(record)}>Изменить</button>
                              <button className="secondary-button compact-button" onClick={() => void removeRx(record)}><Trash2 size={14} /></button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
