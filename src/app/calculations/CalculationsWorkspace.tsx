import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, FileSpreadsheet, FileText, GitCompare, Send, ShieldCheck, Trash2 } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { CalculationRevision, CalculationTask } from '../../core/calculations/model';
import { compareCalculationRevisions, createCalculationTask, getCalculationVerificationSummary, markCalculationVerification } from '../../core/calculations/operations';
import { runVerificationBenchmarkSuite, type VerificationBenchmarkSuiteReport } from '../../core/calculations/verificationBenchmarks';
import { buildCalculationDocx, buildCalculationXlsx, buildProjectCalculationsXlsx } from '../../core/calculations/calculationExport';
import { buildCalculationScopeHtml } from '../../core/calculations/calculationReport';
import { findStaleCalculationTasks } from '../../core/pto/operations';
import { PLATFORM_VERSION } from '../../core/identity';
import { formatQuantity } from '../../core/units/model';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';
import { geometryRepository } from '../../infrastructure/database/geometryRepository';
import { solidRepository } from '../../infrastructure/database/solidRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const CALC_MODULE_LABELS: Record<string, string> = {
  geometry: 'Геометрия',
  'geometry-linked': 'Геометрия (связанные данные)',
  'reinforced-concrete': 'Железобетон',
  steel: 'Стальные конструкции',
  'pto-volumes': 'Объёмы работ (ПТО)',
};

function moduleLabel(moduleId: string): string {
  return CALC_MODULE_LABELS[moduleId] ?? moduleId;
}

function formatCalcValue(value: number | string | boolean | null, precision = 3): string {
  if (value === null) return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') return formatQuantity(value, precision);
  return String(value);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

export function CalculationsWorkspace({
  projects,
  activeProjectId,
  onNotify,
  onTasksChanged,
}: {
  projects: Project[];
  activeProjectId?: string;
  onNotify: (message: string) => void;
  onTasksChanged?: () => void;
}) {
  const [tasks, setTasks] = useState<CalculationTask[]>([]);
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [title, setTitle] = useState('Новая расчётная задача');
  const [moduleId, setModuleId] = useState('geometry');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [revisions, setRevisions] = useState<CalculationRevision[]>([]);
  const [staleTaskMap, setStaleTaskMap] = useState<Map<string, string>>(new Map());
  const [leftRevNum, setLeftRevNum] = useState<number>(0);
  const [rightRevNum, setRightRevNum] = useState<number>(0);
  const [rdCodeInput, setRdCodeInput] = useState('');
  const [verifiedByInput, setVerifiedByInput] = useState('');
  const [verifyNoteInput, setVerifyNoteInput] = useState('');
  const [benchmarkReport, setBenchmarkReport] = useState<VerificationBenchmarkSuiteReport | null>(null);
  const [busy, setBusy] = useState(false);

  useRecordFocus(['calculation'], target => {
    setSelectedTaskId(target.id);
    flashRecordElement(target.id);
  });

  const refresh = async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [rows, geometries, solids] = await Promise.all([
          calculationRepository.list(),
          geometryRepository.list(),
          solidRepository.list(),
        ]);
        setTasks(rows);
        setSelectedTaskId(curr => (rows.some(r => r.id === curr) ? curr : rows[0]?.id ?? ''));
        const stale = findStaleCalculationTasks(rows, geometries, solids);
        setStaleTaskMap(new Map(stale.map(s => [s.task.id, `Модель «${s.sourceName}» р${s.referencedRevision} → р${s.latestRevision}`])));
        return;
      } catch (error) {
        // При холодном старте IndexedDB иногда отвечает с задержкой — одна повторная попытка без пугающего тоста.
        if (attempt === 0) {
          await new Promise(resolve => window.setTimeout(resolve, 250));
          continue;
        }
        onNotify(error instanceof Error ? `Не удалось загрузить расчётные задачи: ${error.message}` : 'Не удалось загрузить расчётные задачи.');
      }
    }
  };

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId);
    else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? '');
  }, [activeProjectId, projects, projectId]);

  useEffect(() => {
    if (!selectedTaskId) {
      setRevisions([]);
      return;
    }
    void calculationRepository.revisions(selectedTaskId).then(revs => {
      setRevisions(revs);
      if (revs.length >= 2) {
        setLeftRevNum(revs[revs.length - 2].revision);
        setRightRevNum(revs[revs.length - 1].revision);
      } else if (revs.length === 1) {
        setLeftRevNum(revs[0].revision);
        setRightRevNum(revs[0].revision);
      }
    }).catch(() => setRevisions([]));
  }, [selectedTaskId, tasks.length]);

  const create = async () => {
    if (!projectId || !title.trim()) { onNotify('Выберите проект и укажите название задачи.'); return; }
    setBusy(true);
    try {
      const task = createCalculationTask({ projectId, workspace: 'constructor', moduleId, title, engineId: 'engineering-office.core', engineVersion: PLATFORM_VERSION });
      await calculationRepository.save(task);
      setTitle('');
      await refresh();
      setSelectedTaskId(task.id);
      onTasksChanged?.();
      onNotify('Черновик расчётной задачи сохранён.');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось создать задачу.'); }
    finally { setBusy(false); }
  };

  const removeTask = async (task: CalculationTask) => {
    if (!window.confirm(`Удалить расчёт «${task.title}» и его ревизии?`)) return;
    try {
      await calculationRepository.remove(task.id);
      await refresh();
      onTasksChanged?.();
      onNotify('Расчётная задача удалена.');
    } catch {
      onNotify('Не удалось удалить расчётную задачу.');
    }
  };

  const selected = tasks.find(t => t.id === selectedTaskId) ?? null;

  useEffect(() => {
    setRdCodeInput(selected?.verificationMeta?.rdCode ?? '');
    setVerifiedByInput(selected?.verificationMeta?.verifiedBy ?? '');
    setVerifyNoteInput(selected?.verificationMeta?.note ?? '');
  }, [selected?.id, selected?.verificationMeta?.rdCode, selected?.verificationMeta?.verifiedBy, selected?.verificationMeta?.note]);

  const applyVerification = async (state: 'preliminary' | 'verified-rd') => {
    if (!selected) return;
    try {
      const updated = markCalculationVerification(selected, {
        state,
        rdCode: rdCodeInput,
        verifiedBy: verifiedByInput,
        note: verifyNoteInput,
      });
      await calculationRepository.save(updated);
      await refresh();
      onTasksChanged?.();
      onNotify(state === 'verified-rd' ? 'Расчёт переведён в статус «Сверен с РД».' : 'Расчёт переведён в статус «Предварительный расчёт».');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось обновить статус сверки.');
    }
  };

  const revisionDiff = useMemo(() => {
    if (revisions.length < 2) return null;
    const left = revisions.find(r => r.revision === leftRevNum);
    const right = revisions.find(r => r.revision === rightRevNum);
    if (!left || !right || left.id === right.id) return null;
    return compareCalculationRevisions(left, right);
  }, [revisions, leftRevNum, rightRevNum]);

  const exportTask = async (task: CalculationTask, format: 'docx' | 'xlsx', share: boolean) => {
    const projectName = projects.find(p => p.id === task.projectId)?.name ?? 'Проект';
    const taskRevs = task.id === selectedTaskId ? revisions : await calculationRepository.revisions(task.id);
    const blob = format === 'docx'
      ? buildCalculationDocx(task, projectName, taskRevs)
      : buildCalculationXlsx(task, projectName, taskRevs);
    const safeTitle = task.title.replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 48) || 'calculation';
    const fileName = `${safeTitle}-r${task.revision}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, task.title);
    if (outcome === 'shared') onNotify(`Расчёт «${task.title}» отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} сохранён.`);
  };

  const exportAllExcel = async (share: boolean) => {
    if (tasks.length === 0) return;
    const map = new Map(projects.map(p => [p.id, p.name]));
    const blob = buildProjectCalculationsXlsx(tasks, map);
    const fileName = `calculations-registry-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const outcome = await deliverExportFile(blob, fileName, share, 'Реестр расчётов Excel');
    if (outcome === 'shared') onNotify('Сводная книга Excel отправлена.');
    else if (outcome === 'downloaded') onNotify(`Скачана сводная книга ${fileName}.`);
  };

  const printReport = (task: CalculationTask) => {
    const snap = task.currentSnapshot;
    const ver = getCalculationVerificationSummary(task);
    const projectName = projects.find(p => p.id === task.projectId)?.name ?? 'Проект';
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати отчёта.'); return; }
    const inputRows = (snap?.inputs ?? task.inputs).map(i => `<tr><td>${escapeHtml(i.label)}</td><td>${escapeHtml(formatCalcValue(i.value))} ${escapeHtml(i.unitId ?? '')}</td></tr>`).join('');
    const resultRows = (snap?.results ?? []).map(r => `<tr><td>${escapeHtml(r.label)}</td><td><b>${escapeHtml(formatCalcValue(r.value, r.precision ?? 3))}</b> ${escapeHtml(r.unitId ?? '')}</td></tr>`).join('');
    const stepRows = (snap?.steps ?? []).map(s => `<tr><td>${escapeHtml(s.stepTitle)}</td><td><code>${escapeHtml(s.formula)}</code>${s.substitution ? `<br/><small>${escapeHtml(s.substitution)}</small>` : ''}</td><td><b>${escapeHtml(s.result)}</b></td><td>${escapeHtml(s.clauseRef ?? '—')}</td></tr>`).join('');
    const messages = (snap?.messages ?? []).map(m => `<li>[${escapeHtml(m.severity.toUpperCase())}] ${escapeHtml(m.message)}</li>`).join('');
    const scopeHtml = buildCalculationScopeHtml(task);
    w.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(task.title)}</title><style>@page{size:A4;margin:14mm}body{font-family:Arial,sans-serif;color:#111;font-size:11pt;line-height:1.45}h1{font-size:15pt;margin:0 0 6px}h2{font-size:12pt;margin:16px 0 6px;border-bottom:1px solid #ccc;padding-bottom:3px}.meta{color:#444;font-size:9.5pt;margin-bottom:10px}.ver-box{padding:7px 10px;border-radius:4px;font-size:9.5pt;margin-bottom:12px;border:1px solid ${ver.state === 'verified-rd' ? '#16a34a' : '#d97706'};background:${ver.state === 'verified-rd' ? '#f0fdf4' : '#fffbeb'}}table{width:100%;border-collapse:collapse;margin-top:6px}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left}th{background:#f3f5f8}.hash{font-family:monospace;font-size:8.5pt;word-break:break-all;color:#555}</style></head><body><h1>${escapeHtml(task.title)}</h1><div class="meta">ГОСТ Р 21.101-2026 (СПДС) · Проект: ${escapeHtml(projectName)} · Модуль: ${escapeHtml(moduleLabel(task.moduleId))} · Ядро: ${escapeHtml(task.engineId)} v${escapeHtml(task.engineVersion)} · Ревизия: ${task.revision}${snap ? ` · Снимок: ${new Date(snap.capturedAt).toLocaleString('ru-RU')}` : ''}</div><div class="ver-box"><b>Статус: ${escapeHtml(ver.label)}.</b> ${escapeHtml(ver.detail)}</div><h2>Исходные данные</h2><table><thead><tr><th>Параметр</th><th>Значение</th></tr></thead><tbody>${inputRows || '<tr><td colspan="2">Нет зафиксированных входов</td></tr>'}</tbody></table>${snap ? `<h2>Результаты расчёта</h2><table><thead><tr><th>Показатель</th><th>Значение</th></tr></thead><tbody>${resultRows || '<tr><td colspan="2">Нет результатов</td></tr>'}</tbody></table>` : '<p>Задача находится в статусе черновика и ещё не рассчитана.</p>'}${stepRows ? `<h2>Пошаговое решение и ссылки на нормы</h2><table><thead><tr><th>Шаг</th><th>Формула</th><th>Итог</th><th>Норма</th></tr></thead><tbody>${stepRows}</tbody></table>` : ''}${scopeHtml}${messages ? `<h2>Предупреждения и допущения</h2><ul>${messages}</ul>` : ''}${snap ? `<p class="hash">SHA-256 исходных данных: ${escapeHtml(snap.inputHash)}</p>` : ''}<script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="breadcrumb">Конструктор / Инструменты</div>
          <h1>Расчётные задачи</h1>
          <p>Реестр задач, сравнение ревизий, выгрузка расчётов в Word (.docx) и Excel (.xlsx) на ноутбук и печать отчётов.</p>
        </div>
      </div>
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">НОВАЯ ЗАДАЧА</span><h3>Создать расчётный черновик</h3></div></div>
        {projects.length === 0 ? <p>Сначала создайте проект в разделе «Проекты и объекты».</p> : (
          <div className="form-grid">
            <label>Проект<select value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Модуль<select value={moduleId} onChange={e => setModuleId(e.target.value)}><option value="geometry">Геометрия</option><option value="reinforced-concrete">Железобетон</option><option value="steel">Стальные конструкции</option><option value="pto-volumes">Объёмы работ (ПТО)</option></select></label>
            <label className="form-wide">Название<input value={title} onChange={e => setTitle(e.target.value)} placeholder="Например, проверка балки Б-1" /></label>
            <button className="primary-button" disabled={busy} onClick={() => void create()}>Создать черновик</button>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div><span className="kicker">ЛОКАЛЬНЫЙ РЕЕСТР</span><h3>Расчётные задачи · {tasks.length}</h3></div>
          <div className="section-actions">
            <button className="secondary-button" disabled={tasks.length === 0} onClick={() => void exportAllExcel(false)}><FileSpreadsheet size={15} /> Всё в Excel</button>
            <button className="secondary-button" disabled={tasks.length === 0} onClick={() => void exportAllExcel(true)}><Send size={15} /> Реестр на ноутбук</button>
          </div>
        </div>
        {tasks.length === 0 ? <p className="muted-copy">Пока нет сохранённых задач. Создайте черновик или сохраните расчёт из модулей.</p> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Название</th><th>Модуль</th><th>Статус</th><th>Ядро</th><th>Рев.</th><th></th></tr></thead>
              <tbody>
                {tasks.map(task => {
                  const ver = getCalculationVerificationSummary(task);
                  return (
                  <tr key={task.id} className={selectedTaskId === task.id ? 'selected-row' : ''} data-record-id={task.id} onClick={() => setSelectedTaskId(task.id)}>
                    <td>{task.title}{staleTaskMap.has(task.id) && <small style={{ display: 'block', color: '#f59e0b' }}>⚠ {staleTaskMap.get(task.id)}</small>}</td>
                    <td>{moduleLabel(task.moduleId)}</td>
                    <td><span className={`status-pill ${ver.badgeClass}`} title={ver.detail}>{ver.label}</span></td>
                    <td>{task.engineId} · {task.engineVersion}</td>
                    <td>{task.revision}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button className="mini-icon-button" title="Открыть" onClick={e => { e.stopPropagation(); setSelectedTaskId(task.id); }}><Eye size={14} /></button>
                      <button className="mini-icon-button" title="Word (.docx)" onClick={e => { e.stopPropagation(); void exportTask(task, 'docx', false); }}><FileText size={14} /></button>
                      <button className="mini-icon-button" title="Excel (.xlsx)" onClick={e => { e.stopPropagation(); void exportTask(task, 'xlsx', false); }}><FileSpreadsheet size={14} /></button>
                      <button className="mini-icon-button danger" title="Удалить" onClick={e => { e.stopPropagation(); void removeTask(task); }}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">СНИМОК ЗАДАЧИ · РЕВ. {selected.revision}</span>
              <h3>{selected.title}</h3>
              <p className="muted-copy">
                Проект задачи: {projects.find(p => p.id === selected.projectId)?.name ?? 'Проект'} · {moduleLabel(selected.moduleId)} · {selected.engineId} v{selected.engineVersion}
              </p>
            </div>
            <div className="section-actions">
              <button className="secondary-button" onClick={() => void exportTask(selected, 'docx', false)}><FileText size={15} /> Word (.docx)</button>
              <button className="secondary-button" onClick={() => void exportTask(selected, 'xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
              <button className="primary-button" onClick={() => void exportTask(selected, 'docx', true)}><Send size={15} /> На ноутбук (Word)</button>
              <button className="secondary-button" onClick={() => printReport(selected)}><FileText size={15} /> Печать / PDF</button>
            </div>
          </div>
          {selected.currentSnapshot ? (() => {
            const ver = getCalculationVerificationSummary(selected);
            return (
            <>
              <div className={ver.state === 'verified-rd' ? 'info-banner' : 'thermal-zone-note'} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className={`status-pill ${ver.badgeClass}`}>{ver.label}</span>{' '}
                    <span style={{ fontSize: 12.5 }}>{ver.detail}</span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Снимок: {new Date(selected.currentSnapshot.capturedAt).toLocaleString('ru-RU')} · SHA-256: <code>{selected.currentSnapshot.inputHash.slice(0, 16)}…</code>
                  </span>
                </div>
                <div className="form-grid" style={{ marginTop: 10 }}>
                  <label>Шифр документа РД<input value={rdCodeInput} onChange={e => setRdCodeInput(e.target.value)} placeholder="Напр., КЖ-04-12 / АР-02" /></label>
                  <label>Инженер (кто сверил)<input value={verifiedByInput} onChange={e => setVerifiedByInput(e.target.value)} placeholder="Иванов И.И." /></label>
                  <label className="form-wide">Примечание к сверке<input value={verifyNoteInput} onChange={e => setVerifyNoteInput(e.target.value)} placeholder="Сверено с узлами/нагрузками РД" /></label>
                </div>
                <div className="section-actions" style={{ marginTop: 8 }}>
                  <button className="primary-button" onClick={() => void applyVerification('verified-rd')}><CheckCircle2 size={15} /> Подтвердить: сверен с РД</button>
                  {ver.state === 'verified-rd' && (
                    <button className="secondary-button" onClick={() => void applyVerification('preliminary')}>Вернуть в «Предварительный расчёт»</button>
                  )}
                </div>
              </div>
              <h4>Исходные данные</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Параметр</th><th>Значение</th></tr></thead><tbody>{selected.currentSnapshot.inputs.map(i => <tr key={i.key}><td>{i.label}</td><td>{formatCalcValue(i.value)} {i.unitId ?? ''}</td></tr>)}</tbody></table></div>
              <h4>Результаты</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Показатель</th><th>Значение</th></tr></thead><tbody>{selected.currentSnapshot.results.map(r => <tr key={r.key}><td>{r.label}</td><td><b>{formatCalcValue(r.value, r.precision ?? 3)}</b> {r.unitId ?? ''}</td></tr>)}</tbody></table></div>
              {(selected.currentSnapshot.steps ?? []).length > 0 && (
                <>
                  <h4>Пошаговое решение и формулы</h4>
                  <div className="table-wrap"><table className="data-table"><thead><tr><th>Шаг</th><th>Формула и подстановка</th><th>Итог</th><th>Норма</th></tr></thead><tbody>{(selected.currentSnapshot.steps ?? []).map((s, idx) => <tr key={idx}><td>{s.stepTitle}</td><td><code>{s.formula}</code>{s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td><td><b>{s.result}</b></td><td>{s.clauseRef ?? '—'}</td></tr>)}</tbody></table></div>
                </>
              )}
              {selected.currentSnapshot.messages.length > 0 && (
                <div className="info-banner">
                  <b>Допущения и предупреждения:</b>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                    {selected.currentSnapshot.messages.map((m, idx) => <li key={idx}>{m.message}</li>)}
                  </ul>
                </div>
              )}
            </>
            );
          })() : (
            <>
              <p className="muted-copy">Черновик ещё не содержит рассчитанного снимка.</p>
              {selected.inputs.length > 0 && (
                <div className="table-wrap"><table className="data-table"><thead><tr><th>Параметр</th><th>Значение</th></tr></thead><tbody>{selected.inputs.map(i => <tr key={i.key}><td>{i.label}</td><td>{formatCalcValue(i.value)} {i.unitId ?? ''}</td></tr>)}</tbody></table></div>
              )}
              {selected.geometryReferences && selected.geometryReferences.length > 0 && (
                <div className="info-banner">Связанных геометрических снимков: {selected.geometryReferences.length} ({selected.geometryReferences.map(r => `${r.sourceName} р${r.revision}`).join(', ')}).</div>
              )}
            </>
          )}

          {revisions.length >= 2 && (
            <div className="load-case-detail">
              <div className="card-title" style={{ marginBottom: 12 }}>
                <div><span className="kicker">ИСТОРИЯ РЕВИЗИЙ</span><h4>Сравнение ревизий расчёта ({revisions.length})</h4></div>
                <GitCompare size={17} />
              </div>
              <div className="form-grid">
                <label>Базовая ревизия<select value={leftRevNum} onChange={e => setLeftRevNum(Number(e.target.value))}>{revisions.map(r => <option key={r.id} value={r.revision}>р{r.revision} · {new Date(r.createdAt).toLocaleString('ru-RU')}</option>)}</select></label>
                <label>Сравниваемая ревизия<select value={rightRevNum} onChange={e => setRightRevNum(Number(e.target.value))}>{revisions.map(r => <option key={r.id} value={r.revision}>р{r.revision} · {new Date(r.createdAt).toLocaleString('ru-RU')}</option>)}</select></label>
              </div>
              {revisionDiff && (
                <>
                  <p className="geometry-hint" style={{ marginTop: 10 }}>
                    Контрольная сумма входов: {revisionDiff.inputHashChanged ? 'изменилась' : 'совпадает'}.
                  </p>
                  <div className="table-wrap" style={{ marginTop: 8 }}>
                    <table className="data-table">
                      <thead><tr><th>Показатель</th><th>р{leftRevNum}</th><th>р{rightRevNum}</th><th>Разница</th></tr></thead>
                      <tbody>
                        {[...revisionDiff.inputDiffs, ...revisionDiff.resultDiffs].filter(d => d.changed).map(d => (
                          <tr key={d.key}>
                            <td>{d.label}</td>
                            <td>{d.before}</td>
                            <td><b>{d.after}</b></td>
                            <td>{d.deltaNumeric !== null ? `${d.deltaNumeric > 0 ? '+' : ''}${d.deltaNumeric.toFixed(3)}` : 'изменено'}</td>
                          </tr>
                        ))}
                        {[...revisionDiff.inputDiffs, ...revisionDiff.resultDiffs].every(d => !d.changed) && (
                          <tr><td colSpan={4}>Изменений значений между выбранными ревизиями не обнаружено.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ВЕРИФИКАЦИЯ ЯДРА · НАБОР ЭТАЛОНОВ 2.9.0</span>
            <h3>Эталонные контрольные примеры (СП 50/60, балки, МКЭ рамы и фермы, СП 63, СП 15, СП 22, СП 16, СП 2.13130)</h3>
          </div>
          <button
            className="secondary-button"
            onClick={() => {
              const rep = runVerificationBenchmarkSuite();
              setBenchmarkReport(rep);
              onNotify(`Эталонные проверки: пройдено ${rep.passedCount} из ${rep.total}.`);
            }}
          >
            <ShieldCheck size={15} /> Запустить самопроверку ядра
          </button>
        </div>
        {benchmarkReport ? (
          <>
            <div className={benchmarkReport.allPassed ? 'info-banner' : 'thermal-zone-note'} style={{ marginBottom: 10 }}>
              <b>Итог контрольных примеров ({benchmarkReport.suiteVersion}):</b> пройдено <b>{benchmarkReport.passedCount}</b> из <b>{benchmarkReport.total}</b>. Эталонная проверка подтверждает точность вычислительных ядер; допущения и границы применимости для конкретного объекта контролирует инженер.
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Код</th><th>Эталонная задача</th><th>Эталон</th><th>Расчёт</th><th>Погрешность</th><th>Статус</th></tr></thead>
                <tbody>
                  {benchmarkReport.cases.map(c => (
                    <tr key={c.id}>
                      <td><code>{c.id}</code></td>
                      <td><b>{c.title}</b><small className="muted-copy" style={{ display: 'block' }}>{c.referenceSource}{c.notes ? ` · ${c.notes}` : ''}</small></td>
                      <td>{c.expectedValue.toFixed(4)} {c.unit}</td>
                      <td>{c.actualValue.toFixed(4)} {c.unit}</td>
                      <td>{c.absError.toExponential(2)}</td>
                      <td><span className={`status-pill ${c.passed ? 'verified' : 'warning'}`}>{c.passed ? 'Пройдено' : 'Отклонение'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="muted-copy">Нажмите «Запустить самопроверку ядра» для прогона встроенной библиотеки аналитических и нормативных эталонов непосредственно на устройстве.</p>
        )}
      </section>
    </>
  );
}
