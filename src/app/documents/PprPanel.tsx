import { useEffect, useMemo, useState } from 'react';
import { Calendar, FileText, Plus, Save, Trash2, Users } from 'lucide-react';
import type { WorkScheduleTask, WorkVolumeItem } from '../../core/pto/model';
import type { MaterialBatchRecord } from '../../core/pto/workLogs';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import { BUILTIN_TTK_TEMPLATES, TTK_CATEGORY_LABELS, type CustomTtkTemplate, type KokkInspectionRecord } from '../../core/pto/ttkKokk';
import {
  PPR_KIND_LABELS,
  PPR_SECTIONS,
  buildPprDocx,
  buildPprPrintHtml,
  buildQualityControlProgram,
  calculateMachinesMovement,
  calculateMaterialsArrival,
  calculateWorkforceMovement,
  createPprDocument,
  validatePprDocument,
  type PprDocumentKind,
  type PprDocumentRecord,
  type PprSectionContent,
  type PprSectionId,
  type QualityControlKind,
} from '../../core/pto/ppr';
import { buildTtkCardDocx, buildTtkCardPrintHtml } from '../../core/pto/ttkKokkExport';
import { resolveCustomerDocTemplate } from '../../core/pto/docTemplates';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';

const fmt = (n: number, d = 1) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

/** Экран «ППР»: разделы по СП 48.13330, графики движения рабочих, машин и поступления материалов по дням, ПК и ТТК. */
export function PprPanel({
  projectId,
  projectName,
  workItems,
  customTemplates,
  kokkList,
  batches,
  geodeticPoints,
  pourLogs,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  workItems: WorkVolumeItem[];
  customTemplates: CustomTtkTemplate[];
  kokkList: KokkInspectionRecord[];
  batches: MaterialBatchRecord[];
  geodeticPoints: GeodeticMeasurement[];
  pourLogs: ConcretePourLog[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (msg: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [docs, setDocs] = useState<PprDocumentRecord[]>([]);
  const [tasks, setTasks] = useState<WorkScheduleTask[]>([]);
  const [draft, setDraft] = useState<PprDocumentRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [newKind, setNewKind] = useState<PprDocumentKind>('general');
  const [workTemplateId, setWorkTemplateId] = useState('');

  const allTemplates = useMemo(() => [...BUILTIN_TTK_TEMPLATES, ...customTemplates], [customTemplates]);
  const docTemplate = useMemo(() => resolveCustomerDocTemplate(participants), [participants]);

  const refresh = async () => {
    if (!projectId) { setDocs([]); setTasks([]); return; }
    const [saved, schedule] = await Promise.all([
      ptoRepository.listPprDocs(projectId),
      ptoRepository.listSchedule(projectId),
    ]);
    setDocs(saved.filter(doc => doc.kind !== 'shift-report').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    setTasks(schedule.sort((a, b) => a.startDate.localeCompare(b.startDate)));
  };

  useEffect(() => { void refresh(); }, [projectId]);

  useEffect(() => {
    if (docs.length > 0 && (!draft || draft.projectId !== projectId)) {
      setDraft(structuredClone(docs[0]));
    } else if (docs.length === 0 && draft && draft.projectId !== projectId) {
      setDraft(null);
    }
  }, [docs, projectId]);

  const selectedTemplates = useMemo(() => {
    if (!draft) return [];
    const ids = new Set(draft.ttkTemplateIds);
    if (draft.kind === 'work-kind' && draft.ttkTemplateId) ids.add(draft.ttkTemplateId);
    return allTemplates.filter(t => ids.has(t.id));
  }, [allTemplates, draft]);

  const workforce = useMemo(() => calculateWorkforceMovement({ tasks }), [tasks]);
  const machines = useMemo(() => calculateMachinesMovement({ tasks }), [tasks]);
  const materials = useMemo(() => calculateMaterialsArrival({ tasks, workItems }), [tasks, workItems]);
  const quality = useMemo(() => buildQualityControlProgramSafe({
    templates: selectedTemplates,
    hasBatches: batches.length > 0,
    hasGeodetic: geodeticPoints.length > 0,
    hasPourLogs: pourLogs.length > 0,
  }), [selectedTemplates, batches.length, geodeticPoints.length, pourLogs.length]);

  const enabledSections = useMemo(
    () => (draft ? PPR_SECTIONS.filter(s => draft.sections[s.id]?.enabled) : []),
    [draft],
  );

  const sectionHasData = (id: PprSectionId): boolean => {
    if (!draft) return false;
    if ((draft.sections[id]?.body ?? '').trim().length > 0) return true;
    switch (id) {
      case 'schedule': return tasks.length > 0;
      case 'workers': return workforce.rows.length > 0;
      case 'machines': return machines.rows.length > 0;
      case 'materials': return materials.rows.length > 0;
      case 'ttk': return selectedTemplates.length > 0;
      case 'quality': return quality.rows.length > 0;
      case 'safety': return selectedTemplates.some(t => t.safetyRules.length > 0);
      case 'transport': return false;
      default: return true;
    }
  };
  const filledSections = enabledSections.filter(s => sectionHasData(s.id)).length;

  const warnings = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const w of [...workforce.warnings, ...machines.warnings, ...materials.warnings, ...quality.warnings]) {
      if (!seen.has(w)) { seen.add(w); out.push(w); }
    }
    return out;
  }, [workforce, machines, materials, quality]);

  const workersChart = useMemo(() => {
    const rows = workforce.rows;
    if (rows.length === 0) return null;
    const W = 820, H = 170, padL = 30, padR = 6, padT = 10, padB = 24;
    const plotH = H - padT - padB;
    const plotW = W - padL - padR;
    const peak = Math.max(1, workforce.peakWorkers);
    const step = plotW / rows.length;
    const barW = Math.max(1, Math.min(16, step - 1));
    const y = (v: number) => padT + plotH * (1 - v / peak);
    const ticks = [rows[0]?.date, rows[Math.floor((rows.length - 1) / 2)]?.date, rows[rows.length - 1]?.date].filter(Boolean) as string[];
    return (
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="График движения рабочих по дням">
        <line x1={padL} y1={padT + plotH} x2={W - padR} y2={padT + plotH} stroke="#8a94a6" strokeWidth="1" />
        <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#8a94a6" strokeWidth="1" />
        <line x1={padL} y1={y(peak)} x2={W - padR} y2={y(peak)} stroke="#8a94a6" strokeDasharray="4 4" strokeWidth="1" />
        <text x={padL - 4} y={y(peak) + 4} textAnchor="end" fontSize="11" fill="#8a94a6">{peak}</text>
        <text x={padL - 4} y={padT + plotH + 4} textAnchor="end" fontSize="11" fill="#8a94a6">0</text>
        {rows.map((row, index) => {
          const barH = Math.max(1, (row.workers / peak) * plotH);
          return (
            <rect
              key={row.date}
              x={padL + index * step + (step - barW) / 2}
              y={padT + plotH - barH}
              width={barW}
              height={barH}
              fill={row.workers >= peak ? '#ff8e86' : '#5aa9e6'}
            >
              <title>{`${row.date}: ${row.workers} чел., ${fmt(row.manHours, 1)} чел.-ч`}</title>
            </rect>
          );
        })}
        {ticks.map((date, index) => (
          <text
            key={`${date}-${index}`}
            x={index === 0 ? padL : index === 1 ? padL + plotW / 2 : W - padR}
            y={H - 6}
            textAnchor={index === 0 ? 'start' : index === 1 ? 'middle' : 'end'}
            fontSize="11"
            fill="#8a94a6"
          >
            {date}
          </text>
        ))}
      </svg>
    );
  }, [workforce]);

  const updateDraft = (patch: Partial<PprDocumentRecord>) => setDraft(prev => (prev ? { ...prev, ...patch } : prev));
  const updateSection = (id: PprSectionId, patch: Partial<PprSectionContent>) =>
    setDraft(prev => (prev ? { ...prev, sections: { ...prev.sections, [id]: { ...prev.sections[id], ...patch } } } : prev));
  const toggleTemplate = (id: string) =>
    setDraft(prev => {
      if (!prev) return prev;
      const has = prev.ttkTemplateIds.includes(id);
      return { ...prev, ttkTemplateIds: has ? prev.ttkTemplateIds.filter(x => x !== id) : [...prev.ttkTemplateIds, id] };
    });

  const createDoc = () => {
    if (!projectId) { onNotify('Сначала выберите проект.'); return; }
    const template = newKind === 'work-kind' ? allTemplates.find(t => t.id === workTemplateId) : undefined;
    if (newKind === 'work-kind' && !template) {
      onNotify('Выберите технологическую карту (ТТК) — по ней соберётся ППР на отдельный вид работ.');
      return;
    }
    const doc = createPprDocument({ projectId, kind: newKind, template });
    setDraft(doc);
    onNotify(`Черновик ППР создан (${PPR_KIND_LABELS[newKind]}). Отметьте разделы, допишите текст и нажмите «Сохранить ППР».`);
  };

  const openDoc = (id: string) => {
    const doc = docs.find(d => d.id === id);
    if (doc) setDraft(structuredClone(doc));
  };

  const saveDoc = async () => {
    if (!draft) return;
    if (!projectId) { onNotify('Сначала выберите проект.'); return; }
    const existing = docs.find(d => d.id === draft.id);
    const next: PprDocumentRecord = {
      ...draft,
      projectId,
      updatedAt: new Date().toISOString(),
      revision: existing ? Math.max(existing.revision, draft.revision) + 1 : Math.max(1, draft.revision),
    };
    const v = validatePprDocument(next);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.savePprDoc(next);
      setDraft(next);
      await refresh();
      await onChanged?.();
      onNotify(`ППР сохранён: ревизия ${next.revision}, разделов ${enabledSections.length}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить ППР.');
    } finally {
      setBusy(false);
    }
  };

  const removeDoc = async () => {
    if (!draft) return;
    const existing = docs.find(d => d.id === draft.id);
    if (!existing) { setDraft(null); onNotify('Несохранённый черновик закрыт.'); return; }
    if (!window.confirm(`Удалить ППР «${existing.title}» (р${existing.revision})?`)) return;
    setBusy(true);
    try {
      await ptoRepository.deletePprDoc(existing.id);
      setDraft(null);
      await refresh();
      await onChanged?.();
      onNotify('ППР удалён.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить ППР.');
    } finally {
      setBusy(false);
    }
  };

  const exportArgs = () => (draft ? {
    doc: draft,
    projectName,
    participants,
    tasks,
    workItems,
    templates: selectedTemplates,
    hasBatches: batches.length > 0,
    hasGeodetic: geodeticPoints.length > 0,
    hasPourLogs: pourLogs.length > 0,
    docTemplate,
  } : null);

  const exportDocx = async () => {
    const args = exportArgs();
    if (!args) { onNotify('Сначала создайте или откройте ППР.'); return; }
    const v = validatePprDocument(args.doc);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      const blob = buildPprDocx(args);
      const safe = (args.doc.title || 'ППР').replace(/[^\p{L}\p{N}.-]+/gu, '_').slice(0, 40);
      await deliverExportFile(blob, `ППР-${safe}.docx`, false, 'Проект производства работ');
      onNotify('ППР выгружен в Word (.docx): разделы, графики по дням, ПК и ТТК.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить ППР в Word.');
    } finally {
      setBusy(false);
    }
  };

  const printPdf = () => {
    const args = exportArgs();
    if (!args) { onNotify('Сначала создайте или откройте ППР.'); return; }
    if (!printHtmlDocument(buildPprPrintHtml(args))) {
      onNotify('Не удалось открыть печать ППР в этом браузере.');
    }
  };

  const ttkForExport = selectedTemplates[0] ?? allTemplates.find(t => t.id === workTemplateId) ?? null;

  const exportTtkDocx = async () => {
    if (!ttkForExport) { onNotify('Отметьте ТТК в разделе 9 или выберите ТТК для ППР на вид работ.'); return; }
    setBusy(true);
    try {
      const blob = buildTtkCardDocx({ template: ttkForExport, projectName });
      await deliverExportFile(blob, `ТТК-${ttkForExport.code.replace(/[^\p{L}\p{N}.-]+/gu, '_')}.docx`, false, `ТТК ${ttkForExport.code}`);
      onNotify(`ТТК ${ttkForExport.code} выгружена в Word (.docx).`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить ТТК в Word.');
    } finally {
      setBusy(false);
    }
  };

  const printTtk = () => {
    if (!ttkForExport) { onNotify('Отметьте ТТК в разделе 9 или выберите ТТК для ППР на вид работ.'); return; }
    if (!printHtmlDocument(buildTtkCardPrintHtml({ template: ttkForExport, projectName }))) {
      onNotify('Не удалось открыть печать ТТК в этом браузере.');
    }
  };

  const kindCounts = quality.rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.kindLabel] = (acc[row.kindLabel] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ППР · СП 48.13330.2019 · РАЗДЕЛЫ, ГРАФИКИ И КОНТРОЛЬ</span>
            <h3>Проект производства работ</h3>
            <p className="muted-copy">
              14 разделов ППР общие для любого объекта: титул, состав, характеристика, календарный план, стройгенплан, графики движения рабочих, машин и поступления материалов по дням, ТТК, программа контроля качества, охрана труда и ПБ, транспорт, приложения и лист ознакомления. Каждый раздел можно включить, отключить и дописать своим текстом; ППР на отдельный вид работ собирается по выбранной ТТК.
            </p>
          </div>
          <FileText size={19} />
        </div>

        <div className="form-grid">
          <label>Вид ППР
            <select value={newKind} onChange={e => setNewKind(e.target.value as PprDocumentKind)}>
              <option value="general">{PPR_KIND_LABELS.general}</option>
              <option value="work-kind">{PPR_KIND_LABELS['work-kind']}</option>
            </select>
          </label>
          {newKind === 'work-kind' && (
            <label>Технологическая карта — основа ППР
              <select value={workTemplateId} onChange={e => setWorkTemplateId(e.target.value)}>
                <option value="">— выберите ТТК —</option>
                {allTemplates.map(tpl => (
                  <option key={tpl.id} value={tpl.id}>{tpl.code} · {tpl.title}</option>
                ))}
              </select>
            </label>
          )}
          <label>Сохранённые ППР
            <select value={draft && docs.some(d => d.id === draft.id) ? draft.id : ''} onChange={e => openDoc(e.target.value)}>
              <option value="">— новый / черновик —</option>
              {docs.map(doc => (
                <option key={doc.id} value={doc.id}>{doc.title} · р{doc.revision} · {PPR_KIND_LABELS[doc.kind]}</option>
              ))}
            </select>
          </label>
          <div className="form-wide section-actions" style={{ alignItems: 'end' }}>
            <button className="primary-button" onClick={createDoc}><Plus size={15} /> Новый ППР</button>
            {draft && (
              <>
                <button className="primary-button" disabled={busy} onClick={() => void saveDoc()}><Save size={15} /> {busy ? 'Сохранение…' : 'Сохранить ППР'}</button>
                <button className="secondary-button" disabled={busy} onClick={() => void exportDocx()}><FileText size={15} /> ППР Word</button>
                <button className="secondary-button" disabled={busy} onClick={printPdf}><FileText size={15} /> ППР PDF</button>
                <button className="secondary-button" disabled={busy || !ttkForExport} onClick={() => void exportTtkDocx()}><FileText size={15} /> ТТК Word</button>
                <button className="secondary-button" disabled={busy || !ttkForExport} onClick={printTtk}><FileText size={15} /> ТТК PDF</button>
                <button className="secondary-button" disabled={busy} onClick={() => void removeDoc()}><Trash2 size={15} /> Удалить</button>
              </>
            )}
          </div>
        </div>

        {draft ? (
          <>
            <div className="form-grid" style={{ marginTop: 12 }}>
              <label className="form-wide">Название ППР
                <input value={draft.title} onChange={e => updateDraft({ title: e.target.value })} placeholder="ППР на устройство монолитных перекрытий" />
              </label>
              <label>Вид работ (для ППР на вид работ)
                <input value={draft.workKindName} onChange={e => updateDraft({ workKindName: e.target.value })} placeholder="Бетонирование перекрытий" />
              </label>
              <label>Ревизия
                <input readOnly value={`р${draft.revision}`} />
              </label>
            </div>

            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Разделов включено</span><b>{enabledSections.length} из {PPR_SECTIONS.length}</b><small>С данными: {filledSections}</small></div>
              <div className="metric-card"><span>График движения рабочих</span><b>{workforce.peakWorkers} чел. в пике</b><small>Средняя {fmt(workforce.averageWorkers, 1)} чел. · дней: {workforce.rows.length}</small></div>
              <div className="metric-card"><span>Поступление материалов</span><b>{materials.totals.length} позиций</b><small>Период: {materials.spanDays} дн. · задач в графике: {tasks.length}</small></div>
              <div className="metric-card"><span>Программа контроля качества</span><b>{quality.rows.length} точек</b><small>{selectedTemplates.length} ТТК · КОКК: {kokkList.length}</small></div>
            </div>
          </>
        ) : (
          <p className="muted-copy" style={{ marginTop: 12 }}>
            ППР ещё не создан. Выберите вид ППР (общий или на отдельный вид работ по ТТК) и нажмите «Новый ППР» — разделы, графики по дням и программа контроля качества соберутся по данным проекта.
          </p>
        )}
      </section>

      {draft && (
        <>
          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">СОСТАВ ППР · 14 РАЗДЕЛОВ</span>
                <h3>Разделы и редактор текста</h3>
                <p className="muted-copy">Галочка включает раздел в документ. Поле под разделом — свой текст (раздел Г): он попадёт в Word и PDF после автоматических данных раздела.</p>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
              {PPR_SECTIONS.map(section => {
                const content = draft.sections[section.id];
                const auto = sectionHasData(section.id) && (content?.body ?? '').trim().length === 0;
                return (
                  <div key={section.id} className="load-case-detail" style={{ padding: 10, borderRadius: 10 }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'start', flexWrap: 'wrap' }}>
                      <input
                        type="checkbox"
                        aria-label={`Включить раздел ${section.title}`}
                        checked={content?.enabled ?? false}
                        onChange={e => updateSection(section.id, { enabled: e.target.checked })}
                        style={{ marginTop: 4 }}
                      />
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <b>{section.number}. {section.title}</b>
                        <small className="muted-copy" style={{ display: 'block' }}>{section.hint}</small>
                      </div>
                      <span className={`status-pill ${!content?.enabled ? 'warning' : auto ? 'verified' : (content?.body ?? '').trim() ? 'verified' : 'warning'}`}>
                        {!content?.enabled ? 'выключен' : auto ? 'авто по данным' : (content?.body ?? '').trim() ? 'свой текст' : 'нет текста'}
                      </span>
                    </div>
                    <textarea
                      aria-label={`Текст раздела ${section.title}`}
                      placeholder="Свой текст раздела (необязательно): попадёт в ППР после автоматических данных"
                      value={content?.body ?? ''}
                      onChange={e => updateSection(section.id, { body: e.target.value })}
                      rows={2}
                      style={{ width: '100%', marginTop: 8 }}
                    />
                  </div>
                );
              })}
            </div>
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ГРАФИК ДВИЖЕНИЯ РАБОЧИХ ПО ДНЯМ · СП 48 / ППР</span>
                <h3>Численность рабочих по календарному графику</h3>
                <p className="muted-copy">Численность за день берётся из состава звена задачи или по трудозатратам (Т_чел/(Д·t_см)); ниже — таблица по дням для бытовок, сетей и планёрки.</p>
              </div>
              <Users size={19} />
            </div>
            <div className="metric-grid" style={{ marginTop: 10 }}>
              <div className="metric-card"><span>Пик рабочих</span><b>{workforce.peakWorkers} чел.</b><small>{workforce.peakDate || '—'}</small></div>
              <div className="metric-card"><span>Средняя численность</span><b>{fmt(workforce.averageWorkers, 1)} чел.</b><small>Период: {workforce.spanDays} дн.</small></div>
              <div className="metric-card"><span>Трудозатраты</span><b>{fmt(workforce.totalManHours, 1)} чел.-ч</b><small>Дней с работами: {workforce.rows.length}</small></div>
              <div className="metric-card"><span>Сверка со стройгенпланом</span><b>{workforce.peakWorkers} / {fmt(workforce.averageWorkers, 1)}</b><small>Бытовки и сети — на пик и среднюю</small></div>
            </div>
            {workersChart && <div style={{ marginTop: 12 }}>{workersChart}</div>}
            {workforce.rows.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>График не построен: добавьте задачи календарного графика с датами и трудозатратами (или составом звена) — дни и численность появятся автоматически.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Дата</th><th>Рабочих, чел.</th><th>чел.-ч за день</th><th>Работы и бригады</th></tr></thead>
                  <tbody>
                    {workforce.rows.map(row => (
                      <tr key={row.date}>
                        <td>{row.date}</td>
                        <td><b style={{ color: row.workers >= workforce.peakWorkers ? '#ff8e86' : undefined }}>{row.workers}</b></td>
                        <td>{fmt(row.manHours, 1)}</td>
                        <td>{row.crews.map(c => `${c.title} (${c.workers})`).join('; ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ГРАФИК РАБОТЫ МАШИН И МЕХАНИЗМОВ ПО ДНЯМ · ППР</span>
                <h3>Машиночасы и число машин по датам</h3>
              </div>
              <Calendar size={19} />
            </div>
            {machines.rows.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>Машиночасы в задачах графика не заданы — таблица по дням пуста.</p>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 10 }}>
                  <div className="metric-card"><span>Пик машин</span><b>{machines.peakMachines} ед.</b><small>{machines.peakDate || '—'}</small></div>
                  <div className="metric-card"><span>Машиночасы</span><b>{fmt(machines.totalMachineHours, 1)} маш.-ч</b><small>Дней: {machines.rows.length}</small></div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Дата</th><th>Машиночасы за день</th><th>Машин, ед.</th></tr></thead>
                    <tbody>
                      {machines.rows.map(row => (
                        <tr key={row.date}>
                          <td>{row.date}</td>
                          <td>{fmt(row.machineHours, 1)}</td>
                          <td><b>{row.machines}</b></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ГРАФИК ПОСТУПЛЕНИЯ МАТЕРИАЛОВ И КОНСТРУКЦИЙ ПО ДНЯМ · М-29 / ВОР</span>
                <h3>Потребность материалов на даты календарного графика</h3>
                <p className="muted-copy">Норма расхода материала из позиций ВОР разносится равномерно на сроки связанных задач графика. Дата поставки и партии уточняются по договорам.</p>
              </div>
            </div>
            {materials.rows.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>График не построен: привяжите задачи графика к позициям ВОР с нормой расхода материала.</p>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 10 }}>
                  <div className="metric-card"><span>Позиций материалов</span><b>{materials.totals.length}</b><small>Всего: {fmt(materials.totalQuantity, 2)} ед.</small></div>
                  <div className="metric-card"><span>Период поступления</span><b>{materials.spanDays} дн.</b><small>Строк по дням: {materials.rows.length}</small></div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Код</th><th>Материал / конструкция</th><th>Всего</th><th>Сроки</th></tr></thead>
                    <tbody>
                      {materials.totals.map(total => (
                        <tr key={total.workItemId}>
                          <td>{total.code}</td>
                          <td>{total.name}</td>
                          <td><b>{fmt(total.totalQty, 2)} {total.unitLabel}</b></td>
                          <td>{total.fromDate} → {total.toDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Дата</th><th>Код</th><th>Материал / конструкция</th><th>Ед.</th><th>Кол-во за день</th></tr></thead>
                    <tbody>
                      {materials.rows.map(row => (
                        <tr key={`${row.date}-${row.workItemId}`}>
                          <td>{row.date}</td>
                          <td>{row.code}</td>
                          <td>{row.name}</td>
                          <td>{row.unitLabel}</td>
                          <td>{fmt(row.qty, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ТЕХНОЛОГИЧЕСКИЕ КАРТЫ (ТТК) · РАЗДЕЛ 9 ППР</span>
                <h3>Выбор ТТК для ППР и программы контроля качества ({selectedTemplates.length} шт.)</h3>
                <p className="muted-copy">Отмеченные ТТК попадают в раздел 9, их контрольные точки — в программу контроля качества (раздел 10), а требования безопасности — в раздел 11.</p>
              </div>
            </div>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead><tr><th></th><th>ТТК</th><th>Категория</th><th>Операций</th><th>Точек контроля</th></tr></thead>
                <tbody>
                  {allTemplates.map(tpl => {
                    const checked = draft.ttkTemplateIds.includes(tpl.id) || (draft.kind === 'work-kind' && draft.ttkTemplateId === tpl.id);
                    return (
                      <tr key={tpl.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Включить ТТК ${tpl.code}`}
                            checked={checked}
                            onChange={() => toggleTemplate(tpl.id)}
                          />
                        </td>
                        <td>
                          <b>{tpl.code}</b> · {tpl.title}
                          <small className="muted-copy" style={{ display: 'block' }}>{tpl.normRef}</small>
                        </td>
                        <td>{TTK_CATEGORY_LABELS[tpl.category] ?? tpl.category}</td>
                        <td>{tpl.operations.length}</td>
                        <td>{tpl.checks.length}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ПРОГРАММА КОНТРОЛЯ КАЧЕСТВА (ПК) · РАЗДЕЛ 10 ППР</span>
                <h3>Контрольные точки ТТК, КОКК, лаборатории и геодезии ({quality.rows.length})</h3>
                <p className="muted-copy">
                  {Object.keys(kindCounts).length > 0
                    ? Object.entries(kindCounts).map(([label, count]) => `${label}: ${count}`).join(' · ')
                    : 'Контрольные точки не заданы'}
                </p>
              </div>
            </div>
            {quality.rows.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>Отметьте ТТК выше или добавьте партии входного контроля и геодезические замеры — программа контроля соберётся автоматически.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table className="data-table">
                  <thead><tr><th>Вид контроля</th><th>ТТК</th><th>Параметр</th><th>Допуск</th><th>Метод и объём</th><th>Ответственный</th><th>Норматив</th><th>Форма акта</th></tr></thead>
                  <tbody>
                    {quality.rows.map(row => (
                      <tr key={row.id}>
                        <td><b>{row.kindLabel}</b></td>
                        <td>{row.templateCode}</td>
                        <td>{row.parameter}</td>
                        <td>{row.tolerance}</td>
                        <td>{row.method}</td>
                        <td>{row.responsible}</td>
                        <td>{row.normRef}</td>
                        <td>{row.actForm}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {warnings.length > 0 && (
            <div className="info-banner">
              <b>Примечания и допущения:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {warnings.map((w, index) => <li key={index}>{w}</li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Обёртка над ПК: ошибки расчёта не должны ронять экран ППР. */
function buildQualityControlProgramSafe(args: Parameters<typeof buildQualityControlProgram>[0]) {
  try {
    return buildQualityControlProgram(args);
  } catch {
    return {
      rows: [],
      countByKind: { incoming: 0, operational: 0, acceptance: 0, lab: 0, geodetic: 0 } as Record<QualityControlKind, number>,
      warnings: [] as string[],
    };
  }
}
