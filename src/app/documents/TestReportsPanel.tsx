import { useEffect, useMemo, useState } from 'react';
import { Edit3, FileText, Plus, Printer, Save, Trash2 } from 'lucide-react';
import type { ConstructionElement } from '../../core/projects/model';
import { getActTemplateMeta, type ExecutiveActRecord, type ProjectParticipantsTemplate } from '../../core/pto/acts';
import { resolveCustomerDocTemplate } from '../../core/pto/docTemplates';
import {
  PRESSURE_TEST_KIND_LABELS,
  TEST_REPORT_KINDS,
  TEST_REPORT_KIND_LABELS,
  buildTestReportDocx,
  buildTestReportPrintHtml,
  createTestReport,
  defaultTestReportNormRef,
  evaluateTestReport,
  resolveLinkedActs,
  validateTestReport,
  type PressureTestKind,
  type TestReportRecord,
  type TestReportVerdict,
} from '../../core/pto/testReports';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';

type NumericField =
  | 'sampleCount' | 'strength7dMPa' | 'strength28dMPa'
  | 'testPressureMPa' | 'holdMinutes' | 'pressureDropMPa' | 'allowedDropMPa'
  | 'insulationResistanceMOhm' | 'requiredResistanceMOhm'
  | 'compactionFactor' | 'requiredCompactionFactor';

const NUMERIC_FIELDS: readonly NumericField[] = [
  'sampleCount', 'strength7dMPa', 'strength28dMPa',
  'testPressureMPa', 'holdMinutes', 'pressureDropMPa', 'allowedDropMPa',
  'insulationResistanceMOhm', 'requiredResistanceMOhm',
  'compactionFactor', 'requiredCompactionFactor',
];

function numericFromRecord(r: TestReportRecord): Record<NumericField, string> {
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

function nextReportNumber(rows: readonly TestReportRecord[]): string {
  const numbers = rows
    .map(r => Number(String(r.protocolNumber).replace(',', '.')))
    .filter(n => Number.isFinite(n) && n > 0);
  return String((numbers.length ? Math.max(...numbers) : 0) + 1);
}

function sortReports(rows: TestReportRecord[]): TestReportRecord[] {
  return rows.slice().sort((a, b) =>
    b.protocolDate.localeCompare(a.protocolDate) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

const VERDICT_PILL: Record<TestReportVerdict, string> = {
  pass: 'verified',
  fail: 'warning',
  info: '',
};

/** Экран «Протоколы испытаний»: бетон по ГОСТ 18105, гидро/пневмоиспытания, изоляция, уплотнение грунта. */
export function TestReportsPanel({
  projectId,
  projectName,
  elements,
  acts,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  acts: ExecutiveActRecord[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [reports, setReports] = useState<TestReportRecord[]>([]);
  const [form, setForm] = useState<TestReportRecord>(() => {
    const draft = createTestReport({ projectId, projectName, elements, participants, kind: 'concrete' });
    const auto = resolveLinkedActs(draft, acts)[0];
    return auto ? { ...draft, actId: auto.id } : draft;
  });
  const [numeric, setNumeric] = useState<Record<NumericField, string>>(() =>
    numericFromRecord(createTestReport({ projectId, projectName, elements, participants, kind: 'concrete' })),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useRecordFocus(
    ['testReport'],
    target => flashRecordElement(target.id),
    { accept: target => target.projectId === projectId, readyKey: projectId },
  );

  useEffect(() => {
    let active = true;
    void (projectId ? ptoRepository.listTestReports(projectId) : Promise.resolve([])).then(rows => {
      if (!active) return;
      const sorted = sortReports(rows);
      setReports(sorted);
      setEditingId(null);
      const draft = createTestReport({
        projectId, projectName, elements, participants,
        kind: 'concrete', number: nextReportNumber(sorted),
      });
      const auto = resolveLinkedActs(draft, acts)[0];
      const withAct = auto ? { ...draft, actId: auto.id } : draft;
      setForm(withAct);
      setNumeric(numericFromRecord(withAct));
    }).catch(() => onNotify('Не удалось загрузить реестр протоколов испытаний.'));
    return () => { active = false; };
  }, [projectId]);

  const patch = (partial: Partial<TestReportRecord>) => setForm(prev => ({ ...prev, ...partial }));
  const setNum = (field: NumericField, raw: string) => setNumeric(prev => ({ ...prev, [field]: raw }));

  const buildRecord = (base: TestReportRecord): TestReportRecord => ({
    ...base,
    sampleCount: parseNumOrNull(numeric.sampleCount),
    strength7dMPa: parseNumOrNull(numeric.strength7dMPa),
    strength28dMPa: parseNumOrNull(numeric.strength28dMPa),
    testPressureMPa: parseNumOrNull(numeric.testPressureMPa),
    holdMinutes: parseNumOrNull(numeric.holdMinutes),
    pressureDropMPa: parseNumOrNull(numeric.pressureDropMPa),
    allowedDropMPa: parseNumOrNull(numeric.allowedDropMPa),
    insulationResistanceMOhm: parseNumOrNull(numeric.insulationResistanceMOhm),
    requiredResistanceMOhm: parseNumOrNull(numeric.requiredResistanceMOhm),
    compactionFactor: parseNumOrNull(numeric.compactionFactor),
    requiredCompactionFactor: parseNumOrNull(numeric.requiredCompactionFactor),
  });

  const currentRecord = useMemo(() => buildRecord(form), [form, numeric]);

  const evaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateTestReport>>();
    for (const rec of reports) {
      map.set(rec.id, evaluateTestReport({ record: rec, allReports: reports, acts }));
    }
    return map;
  }, [reports, acts]);

  const formEvaluation = useMemo(
    () => evaluateTestReport({ record: currentRecord, allReports: [...reports, currentRecord], acts }),
    [currentRecord, reports, acts],
  );

  const startNew = (kind = form.kind) => {
    const draft = createTestReport({
      projectId, projectName, elements, participants,
      kind, number: nextReportNumber(reports),
    });
    const auto = resolveLinkedActs(draft, acts)[0];
    const withAct = auto ? { ...draft, actId: auto.id } : draft;
    setEditingId(null);
    setForm(withAct);
    setNumeric(numericFromRecord(withAct));
  };

  const changeKind = (kind: TestReportRecord['kind']) => {
    setForm(prev => ({
      ...prev,
      kind,
      normRef: (!prev.normRef.trim() || prev.normRef === defaultTestReportNormRef(prev.kind))
        ? defaultTestReportNormRef(kind)
        : prev.normRef,
    }));
  };

  const changeElement = (elementId: string) => {
    const element = elements.find(e => e.id === elementId);
    const auto = resolveLinkedActs({ actId: null, elementId: elementId || null }, acts)[0];
    setForm(prev => ({
      ...prev,
      elementId: elementId || null,
      actId: auto?.id ?? '',
      locationAxis: element ? `${element.code} · ${element.name}` : prev.locationAxis,
    }));
  };

  const changeAct = (actId: string) => {
    const act = acts.find(a => a.id === actId);
    setForm(prev => ({
      ...prev,
      actId,
      elementId: act?.elementId || prev.elementId,
      locationAxis: prev.locationAxis.trim() || act?.locationAxis || '',
    }));
  };

  const save = async () => {
    const now = new Date().toISOString();
    const existing = editingId ? reports.find(r => r.id === editingId) ?? null : null;
    const base = buildRecord(form);
    const record: TestReportRecord = {
      ...base,
      id: existing?.id ?? base.id,
      projectId,
      conclusion: base.conclusion.trim() || `${formEvaluation.verdictLabel}. ${formEvaluation.headline}`,
      createdAt: existing?.createdAt ?? base.createdAt,
      updatedAt: now,
      revision: existing ? existing.revision + 1 : 1,
    };
    const v = validateTestReport(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.saveTestReport(record);
      const rows = sortReports(await ptoRepository.listTestReports(projectId));
      setReports(rows);
      setEditingId(null);
      const draft = createTestReport({
        projectId, projectName, elements, participants,
        kind: record.kind, number: nextReportNumber(rows),
      });
      const auto = resolveLinkedActs(draft, acts)[0];
      const withAct = auto ? { ...draft, actId: auto.id } : draft;
      setForm(withAct);
      setNumeric(numericFromRecord(withAct));
      await onChanged?.();
      onNotify(existing ? `Протокол № ${record.protocolNumber} обновлён.` : `Протокол № ${record.protocolNumber} сохранён в реестр.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить протокол испытаний.');
    } finally {
      setBusy(false);
    }
  };

  const editReport = (record: TestReportRecord) => {
    setEditingId(record.id);
    setForm({ ...record });
    setNumeric(numericFromRecord(record));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const removeReport = async (record: TestReportRecord) => {
    if (!window.confirm(`Удалить протокол № ${record.protocolNumber}?`)) return;
    await ptoRepository.deleteTestReport(record.id);
    const rows = sortReports(await ptoRepository.listTestReports(projectId));
    setReports(rows);
    if (editingId === record.id) {
      setEditingId(null);
      const draft = createTestReport({
        projectId, projectName, elements, participants,
        kind: record.kind, number: nextReportNumber(rows),
      });
      setForm(draft);
      setNumeric(numericFromRecord(draft));
    }
    onNotify('Протокол испытаний удалён из реестра.');
  };

  const exportDocx = async (record: TestReportRecord) => {
    const evaluation = evaluations.get(record.id) ?? evaluateTestReport({ record, allReports: reports, acts });
    const blob = buildTestReportDocx({
      record,
      evaluation,
      linkedActs: resolveLinkedActs(record, acts),
      participants,
      docTemplate: resolveCustomerDocTemplate(participants),
    });
    const safeNum = record.protocolNumber.replace(/[^\p{L}\p{N}-]+/gu, '_') || '1';
    const fileName = `protokol-${record.kind}-${safeNum}.docx`;
    const outcome = await deliverExportFile(blob, fileName, false, `Протокол испытаний № ${record.protocolNumber}`);
    if (outcome === 'downloaded' || outcome === 'shared') onNotify(`Файл ${fileName} сохранён.`);
  };

  const printPdf = (record: TestReportRecord) => {
    const evaluation = evaluations.get(record.id) ?? evaluateTestReport({ record, allReports: reports, acts });
    const ok = printHtmlDocument(buildTestReportPrintHtml({
      record,
      evaluation,
      linkedActs: resolveLinkedActs(record, acts),
      docTemplate: resolveCustomerDocTemplate(participants),
    }));
    if (!ok) onNotify('Не удалось открыть печать протокола в этом браузере.');
  };

  const passed = reports.filter(r => evaluations.get(r.id)?.verdict === 'pass').length;
  const failed = reports.filter(r => evaluations.get(r.id)?.verdict === 'fail').length;
  const info = reports.length - passed - failed;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПРОТОКОЛЫ ИСПЫТАНИЙ · ГОСТ 18105 · ГИДРО/ПНЕВМО · ИЗОЛЯЦИЯ · ГРУНТ</span>
            <h3>{editingId ? `Редактирование протокола № ${form.protocolNumber}` : 'Новый протокол испытаний'}</h3>
            <p className="muted-copy">
              Серии контрольных образцов бетона (7 и 28 сут, оценка по скользящему среднему), гидравлические и пневматические
              испытания (давление, выдержка, падение), сопротивление изоляции и коэффициент уплотнения грунта.
              Авто-привязка к АОСР и АОУС по элементу, Word, PDF и печать A4.
            </p>
          </div>
          <FileText size={19} />
        </div>

        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label className="form-wide">
            Вид испытания
            <select value={form.kind} onChange={e => changeKind(e.target.value as TestReportRecord['kind'])}>
              {TEST_REPORT_KINDS.map(kind => <option key={kind} value={kind}>{TEST_REPORT_KIND_LABELS[kind]}</option>)}
            </select>
          </label>
          <label>Номер протокола<input value={form.protocolNumber} onChange={e => patch({ protocolNumber: e.target.value })} placeholder="1" /></label>
          <label>Дата протокола<input type="date" value={form.protocolDate} onChange={e => patch({ protocolDate: e.target.value })} /></label>
          <label className="form-wide">Объект капитального строительства<input value={form.objectName} onChange={e => patch({ objectName: e.target.value })} /></label>
          <label>Элемент проекта
            <select value={form.elementId ?? ''} onChange={e => changeElement(e.target.value)}>
              <option value="">Без привязки к элементу</option>
              {elements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}
            </select>
          </label>
          <label>Привязка к АОСР / АОУС
            <select value={form.actId ?? ''} onChange={e => changeAct(e.target.value)}>
              <option value="">Авто по элементу</option>
              {acts.map(act => (
                <option key={act.id} value={act.id}>
                  {getActTemplateMeta(act.templateId).shortName} № {act.actNumber} от {act.actDate}{act.locationAxis ? ` · ${act.locationAxis}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="form-wide">Конструкция / захватка / оси<input value={form.locationAxis} onChange={e => patch({ locationAxis: e.target.value })} placeholder="Оси А–Б / 1–4, плита Пм-1" /></label>
          <label>Лаборатория<input value={form.labName} onChange={e => patch({ labName: e.target.value })} /></label>
          <label>Исполнитель испытаний / лаборант<input value={form.performer} onChange={e => patch({ performer: e.target.value })} /></label>
          <label className="form-wide">Нормативное основание<input value={form.normRef} onChange={e => patch({ normRef: e.target.value })} /></label>

          {form.kind === 'concrete' && (
            <>
              <label>Класс бетона<input value={form.concreteClass} onChange={e => patch({ concreteClass: e.target.value })} placeholder="B25" /></label>
              <label>Партия / замес<input value={form.batchNumber} onChange={e => patch({ batchNumber: e.target.value })} placeholder="П-114" /></label>
              <label>Контрольных образцов (кубиков), шт.<input inputMode="numeric" value={numeric.sampleCount} onChange={e => setNum('sampleCount', e.target.value)} /></label>
              <label>Фактическая прочность на 7 сут, МПа<input inputMode="decimal" value={numeric.strength7dMPa} onChange={e => setNum('strength7dMPa', e.target.value)} placeholder="информационно" /></label>
              <label>Фактическая прочность на 28 сут, МПа<input inputMode="decimal" value={numeric.strength28dMPa} onChange={e => setNum('strength28dMPa', e.target.value)} placeholder="проектный возраст" /></label>
              <p className="muted-copy form-wide">
                Оценка по ГОСТ 18105 (оценочно): скользящее среднее последних трёх серий одного класса — не ниже R_норм класса
                (B25 = 25 МПа), прочность серии — не ниже 0,85·R_норм. Уточняйте по коэффициенту вариации партии.
              </p>
            </>
          )}

          {form.kind === 'pressure' && (
            <>
              <label>Вид испытания
                <select value={form.pressureKind} onChange={e => patch({ pressureKind: e.target.value as PressureTestKind })}>
                  <option value="hydraulic">{PRESSURE_TEST_KIND_LABELS.hydraulic}</option>
                  <option value="pneumatic">{PRESSURE_TEST_KIND_LABELS.pneumatic}</option>
                </select>
              </label>
              <label>Испытательное давление, МПа<input inputMode="decimal" value={numeric.testPressureMPa} onChange={e => setNum('testPressureMPa', e.target.value)} /></label>
              <label>Выдержка под давлением, мин<input inputMode="decimal" value={numeric.holdMinutes} onChange={e => setNum('holdMinutes', e.target.value)} /></label>
              <label>Фактическое падение давления, МПа<input inputMode="decimal" value={numeric.pressureDropMPa} onChange={e => setNum('pressureDropMPa', e.target.value)} /></label>
              <label>Допустимое падение давления, МПа<input inputMode="decimal" value={numeric.allowedDropMPa} onChange={e => setNum('allowedDropMPa', e.target.value)} /></label>
            </>
          )}

          {form.kind === 'insulation' && (
            <>
              <label>Фактическое сопротивление изоляции, МОм<input inputMode="decimal" value={numeric.insulationResistanceMOhm} onChange={e => setNum('insulationResistanceMOhm', e.target.value)} /></label>
              <label>Требуемое сопротивление изоляции, МОм<input inputMode="decimal" value={numeric.requiredResistanceMOhm} onChange={e => setNum('requiredResistanceMOhm', e.target.value)} /></label>
            </>
          )}

          {form.kind === 'soil' && (
            <>
              <label>Фактический коэффициент уплотнения K_упл<input inputMode="decimal" value={numeric.compactionFactor} onChange={e => setNum('compactionFactor', e.target.value)} /></label>
              <label>Требуемый коэффициент уплотнения<input inputMode="decimal" value={numeric.requiredCompactionFactor} onChange={e => setNum('requiredCompactionFactor', e.target.value)} /></label>
            </>
          )}

          <label className="form-wide">Заключение по протоколу (если пусто — подставится из оценки)<textarea rows={2} value={form.conclusion} onChange={e => patch({ conclusion: e.target.value })} /></label>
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
            <Save size={15} /> {busy ? 'Сохранение…' : editingId ? 'Сохранить изменения' : 'Сохранить в реестр'}
          </button>
          <button type="button" className="secondary-button" onClick={() => startNew(form.kind)}>
            <Plus size={15} /> Новый протокол
          </button>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РЕЕСТР ПРОТОКОЛОВ ИСПЫТАНИЙ</span>
            <h3>Протоколы и привязка к АОСР / АОУС · {reports.length}</h3>
            <p className="muted-copy">Авто-привязка к актам освидетельствования по элементу; Word, PDF и печать A4 — из строки реестра.</p>
          </div>
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Всего протоколов</span><b>{reports.length}</b><small>По выбранному проекту</small></div>
          <div className="metric-card"><span>Проходит</span><b>{passed}</b><small>Требования выполнены</small></div>
          <div className="metric-card"><span>Не проходит</span><b>{failed}</b><small>Требуется решение</small></div>
          <div className="metric-card"><span>Справочно / ожидает</span><b>{info}</b><small>7 сут, нет 28 сут и др.</small></div>
        </div>

        {reports.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 12 }}>
            Протоколов пока нет. Заполните форму выше — протокол появится в реестре с оценкой, привязкой к АОСР/АОУС и выгрузкой.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Протокол</th>
                  <th>Объект / конструкция</th>
                  <th>Результат</th>
                  <th>Вердикт</th>
                  <th>АОСР / АОУС</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {reports.map(rec => {
                  const evaluation = evaluations.get(rec.id) ?? evaluateTestReport({ record: rec, allReports: reports, acts });
                  const linked = resolveLinkedActs(rec, acts);
                  return (
                    <tr key={rec.id} data-record-id={rec.id}>
                      <td>
                        <b>{TEST_REPORT_KIND_LABELS[rec.kind]}</b>
                        <small className="muted-copy" style={{ display: 'block' }}>№ {rec.protocolNumber} от {rec.protocolDate}</small>
                      </td>
                      <td>
                        {rec.objectName}
                        {rec.locationAxis ? <small className="muted-copy" style={{ display: 'block' }}>{rec.locationAxis}</small> : null}
                      </td>
                      <td>
                        <b>{evaluation.headline}</b>
                        {evaluation.metrics.length > 0 && (
                          <small className="muted-copy" style={{ display: 'block' }}>
                            {evaluation.metrics.slice(0, 3).map(m => `${m.label}: ${m.value}`).join('; ')}
                          </small>
                        )}
                        {evaluation.warnings.length > 0 && (
                          <small className="muted-copy" style={{ display: 'block' }}>Предупреждение: {evaluation.warnings[0]}</small>
                        )}
                      </td>
                      <td>
                        <span className={`status-pill ${VERDICT_PILL[evaluation.verdict]}`}>{evaluation.verdictLabel}</span>
                      </td>
                      <td>
                        {linked.length > 0 ? (
                          linked.map(a => (
                            <small key={a.id} className="muted-copy" style={{ display: 'block' }}>
                              {getActTemplateMeta(a.templateId).shortName} № {a.actNumber} от {a.actDate}
                              {!rec.actId ? ' · авто' : ''}
                            </small>
                          ))
                        ) : (
                          <small className="muted-copy">—</small>
                        )}
                      </td>
                      <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="secondary-button compact-button" onClick={() => void exportDocx(rec)}>
                          <FileText size={14} /> Word
                        </button>
                        <button type="button" className="secondary-button compact-button" onClick={() => printPdf(rec)}>
                          <Printer size={14} /> PDF / Печать
                        </button>
                        <button type="button" className="secondary-button compact-button" onClick={() => editReport(rec)} title="Изменить">
                          <Edit3 size={14} />
                        </button>
                        <button type="button" className="mini-icon-button danger" title="Удалить" onClick={() => void removeReport(rec)}>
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
