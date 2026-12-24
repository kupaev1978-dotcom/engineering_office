import { useEffect, useMemo, useState } from 'react';
import { Building2, Edit3, FileText, Plus, Printer, Save, Trash2 } from 'lucide-react';
import type { ConstructionElement } from '../../core/projects/model';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import {
  INSTALL_KINDS,
  INSTALL_KIND_LABELS,
  INSTALL_KIND_SHORT_LABELS,
  buildInstallLogDocx,
  buildInstallLogPrintHtml,
  createInstallLogEntry,
  defaultInstallTolerances,
  evaluateInstallLogEntry,
  nextInstallLogNumber,
  sortInstallLogEntries,
  summarizeInstallLog,
  validateInstallLogEntry,
  type InstallKind,
  type InstallLogEntry,
  type InstallLogEvaluation,
  type InstallVerdict,
} from '../../core/pto/installLog';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';

type NumericField =
  | 'slingBranches' | 'slingAngleDeg' | 'elementMassT' | 'slingSafeLoadT'
  | 'designElevationM' | 'actualElevationM' | 'allowedElevationMm'
  | 'planDeviationMm' | 'allowedPlanMm' | 'verticalDeviationMm' | 'allowedVerticalMm';

const NUMERIC_FIELDS: readonly NumericField[] = [
  'slingBranches', 'slingAngleDeg', 'elementMassT', 'slingSafeLoadT',
  'designElevationM', 'actualElevationM', 'allowedElevationMm',
  'planDeviationMm', 'allowedPlanMm', 'verticalDeviationMm', 'allowedVerticalMm',
];

function numericFromRecord(r: InstallLogEntry): Record<NumericField, string> {
  const out = {} as Record<NumericField, string>;
  for (const field of NUMERIC_FIELDS) {
    const v = r[field];
    out[field] = v === null || v === undefined ? '' : String(v);
  }
  return out;
}

function parseNumOrNull(raw: string): number | null {
  const text = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

const numFmt = (v: number, d = 2) => v.toLocaleString('ru-RU', { maximumFractionDigits: d });

const VERDICT_PILL: Record<InstallVerdict, string> = {
  pass: 'verified',
  fail: 'warning',
  info: '',
};

/** Экран «Журнал монтажных работ»: сборные ЖБ и стальные конструкции, строповка, закрепление, допуски СП 70. */
export function InstallLogPanel({
  projectId,
  projectName,
  objectName,
  elements,
  geodeticPoints,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  objectName?: string;
  elements: ConstructionElement[];
  geodeticPoints: GeodeticMeasurement[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [entries, setEntries] = useState<InstallLogEntry[]>([]);
  const [form, setForm] = useState<InstallLogEntry>(() => createInstallLogEntry({
    projectId, projectName, objectName, elements, participants, kind: 'slab',
  }));
  const [numeric, setNumeric] = useState<Record<NumericField, string>>(() => numericFromRecord(createInstallLogEntry({
    projectId, projectName, objectName, elements, participants, kind: 'slab',
  })));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useRecordFocus(
    ['install'],
    target => flashRecordElement(target.id),
    { accept: target => target.projectId === projectId, readyKey: projectId },
  );

  const makeDraft = (rows: readonly InstallLogEntry[], kind: InstallKind): InstallLogEntry =>
    createInstallLogEntry({
      projectId, projectName, objectName, elements, participants,
      kind, number: nextInstallLogNumber(rows),
    });

  useEffect(() => {
    let active = true;
    void (projectId ? ptoRepository.listInstallLogs(projectId) : Promise.resolve([])).then(rows => {
      if (!active) return;
      const sorted = sortInstallLogEntries(rows);
      setEntries(sorted);
      setEditingId(null);
      const draft = createInstallLogEntry({
        projectId, projectName, objectName, elements, participants,
        kind: 'slab', number: nextInstallLogNumber(sorted),
      });
      setForm(draft);
      setNumeric(numericFromRecord(draft));
    }).catch(() => onNotify('Не удалось загрузить журнал монтажных работ.'));
    return () => { active = false; };
  }, [projectId]);

  const patch = (partial: Partial<InstallLogEntry>) => setForm(prev => ({ ...prev, ...partial }));
  const setNum = (field: NumericField, raw: string) => setNumeric(prev => ({ ...prev, [field]: raw }));

  const buildRecord = (base: InstallLogEntry): InstallLogEntry => ({
    ...base,
    slingBranches: parseNumOrNull(numeric.slingBranches),
    slingAngleDeg: parseNumOrNull(numeric.slingAngleDeg),
    elementMassT: parseNumOrNull(numeric.elementMassT),
    slingSafeLoadT: parseNumOrNull(numeric.slingSafeLoadT),
    designElevationM: parseNumOrNull(numeric.designElevationM),
    actualElevationM: parseNumOrNull(numeric.actualElevationM),
    allowedElevationMm: parseNumOrNull(numeric.allowedElevationMm),
    planDeviationMm: parseNumOrNull(numeric.planDeviationMm),
    allowedPlanMm: parseNumOrNull(numeric.allowedPlanMm),
    verticalDeviationMm: parseNumOrNull(numeric.verticalDeviationMm),
    allowedVerticalMm: parseNumOrNull(numeric.allowedVerticalMm),
  });

  const currentEntry = useMemo(() => buildRecord(form), [form, numeric]);

  const evaluations = useMemo(() => {
    const map = new Map<string, InstallLogEvaluation>();
    for (const rec of entries) {
      map.set(rec.id, evaluateInstallLogEntry({ entry: rec, geodeticPoints }));
    }
    return map;
  }, [entries, geodeticPoints]);

  const formEvaluation = useMemo(
    () => evaluateInstallLogEntry({ entry: currentEntry, geodeticPoints }),
    [currentEntry, geodeticPoints],
  );

  const summary = useMemo(() => summarizeInstallLog(entries, geodeticPoints), [entries, geodeticPoints]);
  const displayEntries = useMemo(() => sortInstallLogEntries(entries).reverse(), [entries]);

  const startNew = (kind: InstallKind = form.kind) => {
    const draft = makeDraft(entries, kind);
    setEditingId(null);
    setForm(draft);
    setNumeric(numericFromRecord(draft));
  };

  const changeKind = (kind: InstallKind) => {
    const tol = defaultInstallTolerances(kind);
    setForm(prev => ({
      ...prev,
      kind,
      allowedElevationMm: tol.allowedElevationMm,
      allowedPlanMm: tol.allowedPlanMm,
      allowedVerticalMm: tol.allowedVerticalMm,
      verticalDeviationMm: kind === 'panel' ? prev.verticalDeviationMm : null,
    }));
    setNumeric(prev => ({
      ...prev,
      allowedElevationMm: String(tol.allowedElevationMm),
      allowedPlanMm: String(tol.allowedPlanMm),
      allowedVerticalMm: tol.allowedVerticalMm === null ? '' : String(tol.allowedVerticalMm),
      verticalDeviationMm: kind === 'panel' ? prev.verticalDeviationMm : '',
    }));
  };

  const changeElement = (elementId: string) => {
    const el = elements.find(item => item.id === elementId);
    setForm(prev => ({
      ...prev,
      elementId: elementId || null,
      elementMark: el ? el.code : prev.elementMark,
    }));
  };

  const save = async () => {
    const now = new Date().toISOString();
    const existing = editingId ? entries.find(r => r.id === editingId) ?? null : null;
    const base = buildRecord(form);
    const record: InstallLogEntry = {
      ...base,
      id: existing?.id ?? base.id,
      projectId,
      createdAt: existing?.createdAt ?? base.createdAt,
      updatedAt: now,
      revision: existing ? existing.revision + 1 : 1,
    };
    const v = validateInstallLogEntry(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.saveInstallLog(record);
      const rows = sortInstallLogEntries(await ptoRepository.listInstallLogs(projectId));
      setEntries(rows);
      setEditingId(null);
      const draft = makeDraft(rows, record.kind);
      setForm(draft);
      setNumeric(numericFromRecord(draft));
      await onChanged?.();
      onNotify(existing
        ? `Запись № ${record.logNumber} журнала монтажных работ обновлена.`
        : `Запись № ${record.logNumber} добавлена в журнал монтажных работ.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить запись журнала монтажных работ.');
    } finally {
      setBusy(false);
    }
  };

  const editEntry = (record: InstallLogEntry) => {
    setEditingId(record.id);
    setForm({ ...record });
    setNumeric(numericFromRecord(record));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeEntry = async (record: InstallLogEntry) => {
    if (!window.confirm(`Удалить запись № ${record.logNumber} журнала монтажных работ?`)) return;
    await ptoRepository.deleteInstallLog(record.id);
    const rows = sortInstallLogEntries(await ptoRepository.listInstallLogs(projectId));
    setEntries(rows);
    if (editingId === record.id) {
      setEditingId(null);
      const draft = makeDraft(rows, record.kind);
      setForm(draft);
      setNumeric(numericFromRecord(draft));
    }
    onNotify('Запись журнала монтажных работ удалена.');
  };

  const journalObjectName = entries[0]?.objectName?.trim() || (objectName ?? '').trim() || projectName;

  const exportJournalDocx = async () => {
    const sorted = sortInstallLogEntries(entries);
    if (sorted.length === 0) { onNotify('В журнале пока нет записей для выгрузки.'); return; }
    const blob = buildInstallLogDocx({
      projectName,
      objectName: journalObjectName,
      entries: sorted,
      geodeticPoints,
      participants,
    });
    const fileName = `zhurnal-montazhnyh-rabot-${sorted[0].installDate || new Date().toISOString().slice(0, 10)}.docx`;
    const outcome = await deliverExportFile(blob, fileName, false, 'Журнал монтажных работ');
    if (outcome === 'downloaded' || outcome === 'shared') onNotify(`Файл ${fileName} сохранён.`);
  };

  const printJournal = () => {
    const sorted = sortInstallLogEntries(entries);
    if (sorted.length === 0) { onNotify('В журнале пока нет записей для печати.'); return; }
    const ok = printHtmlDocument(buildInstallLogPrintHtml({
      projectName,
      objectName: journalObjectName,
      entries: sorted,
      geodeticPoints,
      participants,
    }));
    if (!ok) onNotify('Не удалось открыть печать журнала в этом браузере.');
  };

  const exportEntryDocx = async (record: InstallLogEntry) => {
    const blob = buildInstallLogDocx({
      projectName,
      objectName: record.objectName.trim() || journalObjectName,
      entries: [record],
      geodeticPoints,
      participants,
    });
    const safeNum = record.logNumber.replace(/[^\p{L}\p{N}-]+/gu, '_') || '1';
    const fileName = `montazh-zapis-${safeNum}.docx`;
    const outcome = await deliverExportFile(blob, fileName, false, `Журнал монтажных работ · запись № ${record.logNumber}`);
    if (outcome === 'downloaded' || outcome === 'shared') onNotify(`Файл ${fileName} сохранён.`);
  };

  const printEntry = (record: InstallLogEntry) => {
    const ok = printHtmlDocument(buildInstallLogPrintHtml({
      projectName,
      objectName: record.objectName.trim() || journalObjectName,
      entries: [record],
      geodeticPoints,
      participants,
    }));
    if (!ok) onNotify('Не удалось открыть печать записи журнала в этом браузере.');
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЖУРНАЛ МОНТАЖНЫХ РАБОТ · СП 70.13330.2012 · СБОРНЫЙ ЖБ И СТАЛЬ</span>
            <h3>{editingId ? `Редактирование записи № ${form.logNumber}` : 'Новая запись журнала монтажных работ'}</h3>
            <p className="muted-copy">
              Монтаж плит, панелей, лестничных маршей, ферм и балок: строповка и проверка усилия в ветви,
              временное закрепление, отметки и допуски по СП 70, геодезический контроль. Word, PDF и печать A4.
            </p>
          </div>
          <Building2 size={19} />
        </div>

        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label className="form-wide">
            Вид конструкции
            <select value={form.kind} onChange={e => changeKind(e.target.value as InstallKind)}>
              {INSTALL_KINDS.map(kind => <option key={kind} value={kind}>{INSTALL_KIND_LABELS[kind]}</option>)}
            </select>
          </label>
          <label>Номер записи<input value={form.logNumber} onChange={e => patch({ logNumber: e.target.value })} placeholder="1" /></label>
          <label>Дата монтажа<input type="date" value={form.installDate} onChange={e => patch({ installDate: e.target.value })} /></label>
          <label className="form-wide">Объект капитального строительства<input value={form.objectName} onChange={e => patch({ objectName: e.target.value })} /></label>
          <label>Элемент проекта
            <select value={form.elementId ?? ''} onChange={e => changeElement(e.target.value)}>
              <option value="">Без привязки к элементу</option>
              {elements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}
            </select>
          </label>
          <label>Марка элемента<input value={form.elementMark} onChange={e => patch({ elementMark: e.target.value })} placeholder="ПК 60.15-4 / Б-1" /></label>
          <label className="form-wide">Захватка / оси / этаж<input value={form.locationAxis} onChange={e => patch({ locationAxis: e.target.value })} placeholder="Оси Б–В, ось 2, этаж 3, отм. +6,300" /></label>
        </div>

        <h4 style={{ margin: '14px 0 6px' }}>Строповка и временное закрепление</h4>
        <div className="form-grid mobile-single-col">
          <label>Схема строповки<input value={form.slingScheme} onChange={e => patch({ slingScheme: e.target.value })} placeholder="2СЦ, траверса, захват" /></label>
          <label>Число ветвей стропа<input inputMode="numeric" value={numeric.slingBranches} onChange={e => setNum('slingBranches', e.target.value)} /></label>
          <label>Угол ветви к вертикали, °<input inputMode="decimal" value={numeric.slingAngleDeg} onChange={e => setNum('slingAngleDeg', e.target.value)} /></label>
          <label>Масса элемента, т<input inputMode="decimal" value={numeric.elementMassT} onChange={e => setNum('elementMassT', e.target.value)} placeholder="например, 2,85" /></label>
          <label>Допускаемая нагрузка на ветвь, т<input inputMode="decimal" value={numeric.slingSafeLoadT} onChange={e => setNum('slingSafeLoadT', e.target.value)} placeholder="по паспорту стропа" /></label>
          <label className="form-wide">Способ временного закрепления<input value={form.tempFixMethod} onChange={e => patch({ tempFixMethod: e.target.value })} placeholder="Инвентарные подкосы, связи, приварка, болты" /></label>
          <label className="checkbox-inline form-wide">
            <input type="checkbox" checked={form.tempFixChecked} onChange={e => patch({ tempFixChecked: e.target.checked })} /> Временное закрепление выполнено и проверено
          </label>
        </div>

        <h4 style={{ margin: '14px 0 6px' }}>Отметки и допуски по СП 70</h4>
        <div className="form-grid mobile-single-col">
          <label>Проектная отметка, м<input inputMode="decimal" value={numeric.designElevationM} onChange={e => setNum('designElevationM', e.target.value)} placeholder="6,300" /></label>
          <label>Фактическая отметка, м<input inputMode="decimal" value={numeric.actualElevationM} onChange={e => setNum('actualElevationM', e.target.value)} /></label>
          <label>Допуск по отметке ±, мм<input inputMode="decimal" value={numeric.allowedElevationMm} onChange={e => setNum('allowedElevationMm', e.target.value)} /></label>
          <label>Смещение в плане, мм<input inputMode="decimal" value={numeric.planDeviationMm} onChange={e => setNum('planDeviationMm', e.target.value)} /></label>
          <label>Допуск в плане, мм<input inputMode="decimal" value={numeric.allowedPlanMm} onChange={e => setNum('allowedPlanMm', e.target.value)} /></label>
          {form.kind === 'panel' && (
            <>
              <label>Отклонение от вертикали, мм<input inputMode="decimal" value={numeric.verticalDeviationMm} onChange={e => setNum('verticalDeviationMm', e.target.value)} /></label>
              <label>Допуск по вертикали, мм<input inputMode="decimal" value={numeric.allowedVerticalMm} onChange={e => setNum('allowedVerticalMm', e.target.value)} /></label>
            </>
          )}
          <p className="muted-copy form-wide">
            Допуски по умолчанию — оценочно по СП 70.13330.2012 (табл. 4.1 — стальные конструкции, табл. 5.12 — сборные ЖБ):
            отметки ±10 мм, план 10 мм, вертикаль панелей 10 мм. Уточняйте по проекту, рабочей документации и ППР.
          </p>
        </div>

        <h4 style={{ margin: '14px 0 6px' }}>Геодезический контроль и исполнитель</h4>
        <div className="form-grid mobile-single-col">
          <label className="checkbox-inline">
            <input type="checkbox" checked={form.geodeticChecked} onChange={e => patch({ geodeticChecked: e.target.checked })} /> Геодезический контроль выполнен
          </label>
          <label>Исполнительная схема № / дата<input value={form.geodeticRef} onChange={e => patch({ geodeticRef: e.target.value })} placeholder="Схема № 12 от 2026-12-20" /></label>
          <label>Звено / исполнитель<input value={form.installer} onChange={e => patch({ installer: e.target.value })} /></label>
          <label className="form-wide">Примечание<input value={form.note} onChange={e => patch({ note: e.target.value })} /></label>
        </div>

        <div className="info-banner" style={{ marginTop: 10 }}>
          <b>Предварительная оценка:</b>{' '}
          <span className={`status-pill ${VERDICT_PILL[formEvaluation.verdict]}`}>{formEvaluation.verdictLabel}</span>{' '}
          {formEvaluation.headline}
          {formEvaluation.warnings.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {formEvaluation.warnings.map((w, idx) => <li key={idx}>{w}</li>)}
            </ul>
          )}
        </div>

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" disabled={busy} onClick={() => void save()}>
            <Save size={15} /> {busy ? 'Сохранение…' : editingId ? 'Сохранить изменения' : 'Сохранить в журнал'}
          </button>
          <button type="button" className="secondary-button" onClick={() => startNew(form.kind)}>
            <Plus size={15} /> Новая запись
          </button>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РЕЕСТР ЖУРНАЛА МОНТАЖНЫХ РАБОТ</span>
            <h3>Записи монтажа · {entries.length}</h3>
            <p className="muted-copy">
              Строповка, временное закрепление, отметки и допуски СП 70, геодезический контроль.
              Выгрузка журнала в Word, PDF и печать A4 — из этого блока и из строки записи.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="secondary-button compact-button" disabled={entries.length === 0} onClick={() => void exportJournalDocx()}>
              <FileText size={14} /> Журнал Word
            </button>
            <button type="button" className="secondary-button compact-button" disabled={entries.length === 0} onClick={printJournal}>
              <Printer size={14} /> Журнал PDF / Печать
            </button>
          </div>
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Всего записей</span><b>{summary.total}</b><small>По выбранному проекту</small></div>
          <div className="metric-card"><span>Проходит</span><b>{summary.passed}</b><small>Отметки и допуски в норме</small></div>
          <div className="metric-card"><span>Не проходит</span><b>{summary.failed}</b><small>Превышение допусков / строповка</small></div>
          <div className="metric-card"><span>Справочно / нет замеров</span><b>{summary.info}</b><small>Без геодезического контроля: {summary.withoutGeodetic}</small></div>
        </div>

        {displayEntries.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 12 }}>
            Записей журнала пока нет. Заполните форму выше — запись появится в журнале с оценкой строповки,
            допусков СП 70 и геодезического контроля.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Запись</th>
                  <th>Конструкция / место</th>
                  <th>Строповка и закрепление</th>
                  <th>Отметки и допуски</th>
                  <th>Геодезия</th>
                  <th>Вердикт</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {displayEntries.map(rec => {
                  const ev = evaluations.get(rec.id) ?? evaluateInstallLogEntry({ entry: rec, geodeticPoints });
                  return (
                    <tr key={rec.id} data-record-id={rec.id}>
                      <td>
                        <b>№ {rec.logNumber} · {rec.installDate}</b>
                        <small className="muted-copy" style={{ display: 'block' }}>{INSTALL_KIND_LABELS[rec.kind]}</small>
                      </td>
                      <td>
                        <b>{rec.elementMark || '—'}</b>
                        {rec.locationAxis.trim() ? <small className="muted-copy" style={{ display: 'block' }}>{rec.locationAxis}</small> : null}
                      </td>
                      <td>
                        {rec.slingScheme.trim() || '—'}
                        <small className="muted-copy" style={{ display: 'block' }}>
                          {ev.slingBranchLoadT !== null
                            ? `На ветвь: ${numFmt(ev.slingBranchLoadT, 2)} т${rec.slingSafeLoadT !== null ? ` ≤ ${numFmt(rec.slingSafeLoadT, 2)} т` : ''}${ev.slingPasses === false ? ' — превышение' : ''}`
                            : 'Усилие в ветви не рассчитано'}
                        </small>
                        <small className="muted-copy" style={{ display: 'block' }}>
                          {rec.tempFixMethod.trim() || '—'} · {rec.tempFixChecked ? 'проверено' : 'не проверено'}
                        </small>
                      </td>
                      <td>
                        <b>{ev.headline}</b>
                        {ev.warnings.length > 0 && (
                          <small className="muted-copy" style={{ display: 'block' }}>Предупреждение: {ev.warnings[0]}</small>
                        )}
                      </td>
                      <td>
                        {ev.linkedGeodeticCount > 0 && (
                          <small className="muted-copy" style={{ display: 'block' }}>
                            Замеры: {ev.linkedGeodeticCount}{ev.linkedGeodeticFailing ? ` · не проходят ${ev.linkedGeodeticFailing}` : ' · в норме'}
                          </small>
                        )}
                        <small className="muted-copy" style={{ display: 'block' }}>
                          {rec.geodeticChecked
                            ? `Выполнен${rec.geodeticRef.trim() ? ` · ${rec.geodeticRef.trim()}` : ''}`
                            : ev.linkedGeodeticCount > 0 ? 'По замерам элемента' : 'Не отмечен'}
                        </small>
                      </td>
                      <td>
                        <span className={`status-pill ${VERDICT_PILL[ev.verdict]}`}>{ev.verdictLabel}</span>
                        <small className="muted-copy" style={{ display: 'block' }}>{INSTALL_KIND_SHORT_LABELS[rec.kind]}</small>
                      </td>
                      <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="secondary-button compact-button" onClick={() => void exportEntryDocx(rec)}>
                          <FileText size={14} /> Word
                        </button>
                        <button type="button" className="secondary-button compact-button" onClick={() => printEntry(rec)}>
                          <Printer size={14} /> PDF
                        </button>
                        <button type="button" className="secondary-button compact-button" onClick={() => editEntry(rec)} title="Изменить">
                          <Edit3 size={14} />
                        </button>
                        <button type="button" className="mini-icon-button danger" title="Удалить" onClick={() => void removeEntry(rec)}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
