import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  CopyPlus,
  FilePlus2,
  FileText,
  Plus,
  Printer,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { SmartAosrDraft } from '../../core/pto/idPackage';
import type { FieldAttachment } from '../../core/pto/model';
import type { MaterialBatchRecord } from '../../core/pto/workLogs';
import {
  buildAosrDraftFromKokk,
  buildInspectionsFromKokkDefects,
  BUILTIN_TTK_TEMPLATES,
  createKokkFromTemplate,
  getTtkTemplateById,
  KOKK_STAGE_LABELS,
  summarizeKokkInspection,
  TTK_CATEGORY_LABELS,
  type CustomTtkTemplate,
  type KokkCheckEntry,
  type KokkCheckStatus,
  type KokkInspectionRecord,
  type KokkStage,
  type TtkCategoryId,
  type TtkTemplate,
} from '../../core/pto/ttkKokk';
import { buildTtkSchematicSvg } from '../../core/pto/ttkKokkSchematic';
import { buildKokkPrintHtml, buildKokkReportDocx } from '../../core/pto/ttkKokkExport';
import { loadSiteWalkContext } from '../../core/field/siteContext';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';

export function TtkKokkPanel({
  project,
  elements,
  customTemplates,
  kokkList,
  batches,
  geodeticPoints,
  pourLogs,
  attachments,
  onLaunchAosr,
  onNotify,
  onChanged,
}: {
  project?: Project;
  elements: ConstructionElement[];
  customTemplates: CustomTtkTemplate[];
  kokkList: KokkInspectionRecord[];
  batches: MaterialBatchRecord[];
  geodeticPoints: GeodeticMeasurement[];
  pourLogs: ConcretePourLog[];
  attachments: FieldAttachment[];
  onLaunchAosr: (draft: SmartAosrDraft) => void;
  onNotify: (msg: string) => void;
  onChanged: () => Promise<void> | void;
}) {
  const [catFilter, setCatFilter] = useState<'all' | TtkCategoryId>('all');
  const [searchQ, setSearchQ] = useState('');
  const [selectedTplId, setSelectedTplId] = useState<string>(BUILTIN_TTK_TEMPLATES[4].id); // default ТТК-05 Армирование
  const [activeKokkId, setActiveKokkId] = useState<string>(kokkList[0]?.id ?? '');
  const [editingTpl, setEditingTpl] = useState<CustomTtkTemplate | null>(null);
  const [busy, setBusy] = useState(false);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const [photoTarget, setPhotoTarget] = useState<{ kokkId: string; entryId: string } | null>(null);

  const allTemplates: TtkTemplate[] = useMemo(
    () => [...customTemplates, ...BUILTIN_TTK_TEMPLATES],
    [customTemplates],
  );

  const filteredTemplates = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return allTemplates.filter(t => {
      if (catFilter !== 'all' && t.category !== catFilter) return false;
      if (!q) return true;
      return `${t.code} ${t.title} ${t.normRef}`.toLowerCase().includes(q);
    });
  }, [allTemplates, catFilter, searchQ]);

  const selectedTemplate = useMemo(
    () => getTtkTemplateById(selectedTplId, customTemplates) ?? BUILTIN_TTK_TEMPLATES[0],
    [selectedTplId, customTemplates],
  );

  const selectedSchematic = useMemo(() => buildTtkSchematicSvg(selectedTemplate), [selectedTemplate]);

  const activeKokk = useMemo(
    () => kokkList.find(k => k.id === activeKokkId) ?? kokkList[0] ?? null,
    [kokkList, activeKokkId],
  );

  useRecordFocus(
    ['kokk'],
    target => {
      setActiveKokkId(target.id);
      flashRecordElement(target.id);
    },
    { accept: target => target.projectId === project?.id, readyKey: project?.id ?? '' },
  );

  const startKokkFromSelected = async () => {
    if (!project) { onNotify('Сначала создайте проект в «Проектах и объектах» — карта КОКК привязывается к проекту.'); return; }
    setBusy(true);
    try {
      const ctx = loadSiteWalkContext(project.id);
      const loc = [ctx.levelLabel, ctx.axisZone].filter(Boolean).join(' · ') || 'Захватка 1';
      const created = createKokkFromTemplate({
        template: selectedTemplate,
        projectId: project.id,
        elementId: ctx.elementId || null,
        locationAxis: loc,
        masterName: ctx.inspectorName || '',
      });
      await ptoRepository.saveKokkInspection(created);
      await onChanged();
      setActiveKokkId(created.id);
      onNotify(`Открыта карта КОКК по ${selectedTemplate.code} (${loc}).`);
    } finally {
      setBusy(false);
    }
  };

  const updateKokk = async (next: KokkInspectionRecord) => {
    const stats = summarizeKokkInspection(next);
    const overallStatus: KokkInspectionRecord['overallStatus'] =
      stats.defects > 0 ? 'rejected' : stats.readyForAosr ? 'passed' : 'in_progress';
    const updated: KokkInspectionRecord = {
      ...next,
      overallStatus,
      updatedAt: new Date().toISOString(),
      revision: next.revision + 1,
    };
    await ptoRepository.saveKokkInspection(updated);
    await onChanged();
  };

  const updateEntry = (kokk: KokkInspectionRecord, entryId: string, patch: Partial<KokkCheckEntry>) => {
    const now = new Date().toISOString();
    const nextEntries = kokk.entries.map(e => (e.id === entryId ? { ...e, ...patch, checkedAt: now } : e));
    void updateKokk({ ...kokk, entries: nextEntries });
  };

  const handleEntryPhoto = async (files: FileList | null) => {
    if (!files || !files.length || !photoTarget || !activeKokk) return;
    setBusy(true);
    try {
      const addedIds: string[] = [];
      for (const file of Array.from(files)) {
        const packed = await compressSiteImage(file);
        const hash = await sha256Hex(packed.bytes);
        const att: FieldAttachment = {
          id: crypto.randomUUID(),
          projectId: activeKokk.projectId,
          ownerKind: 'inspection',
          ownerId: activeKokk.id,
          fileName: packed.fileName,
          mimeType: packed.mimeType,
          sizeBytes: packed.bytes.length,
          sha256: hash,
          dataBase64: bytesToBase64(packed.bytes),
          createdAt: new Date().toISOString(),
        };
        await ptoRepository.saveAttachment(att);
        addedIds.push(att.id);
      }
      const nextEntries = activeKokk.entries.map(e =>
        e.id === photoTarget.entryId ? { ...e, photoAttachmentIds: [...e.photoAttachmentIds, ...addedIds], checkedAt: new Date().toISOString() } : e,
      );
      await updateKokk({ ...activeKokk, entries: nextEntries });
      onNotify(`Прикреплено фото к пункту КОКК: ${addedIds.length}.`);
    } finally {
      setBusy(false);
      setPhotoTarget(null);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const pushDefectsToJournal = async (kokk: KokkInspectionRecord) => {
    const newRecords = buildInspectionsFromKokkDefects(kokk);
    if (newRecords.length === 0) {
      onNotify('В карте нет открытых пунктов со статусом «Замечание».');
      return;
    }
    setBusy(true);
    try {
      for (const rec of newRecords) await ptoRepository.saveInspection(rec);
      await updateKokk({
        ...kokk,
        linkedInspectionIds: [...kokk.linkedInspectionIds, ...newRecords.map(r => r.id)],
      });
      onNotify(`В журнал замечаний стройконтроля вынесено нарушений: ${newRecords.length}.`);
    } finally {
      setBusy(false);
    }
  };

  const cloneTemplateForEdit = (tpl: TtkTemplate) => {
    const now = new Date().toISOString();
    setEditingTpl({
      ...tpl,
      id: `custom-${crypto.randomUUID().slice(0, 8)}`,
      code: `${tpl.code}-П`,
      title: `${tpl.title} (ред. проекта)`,
      projectId: project?.id ?? '',
      baseTemplateId: tpl.id,
      approvedBy: '',
      createdAt: now,
      updatedAt: now,
      revision: 1,
      checks: tpl.checks.map(c => ({ ...c })),
      operations: [...tpl.operations],
      safetyRules: [...tpl.safetyRules],
      risksAndViolations: [...(tpl.risksAndViolations ?? [])],
    });
  };

  const saveCustomTemplate = async () => {
    if (!editingTpl) return;
    if (!editingTpl.title.trim() || editingTpl.checks.length === 0) {
      onNotify('Укажите название ТТК и хотя бы 1 контрольный пункт.');
      return;
    }
    await ptoRepository.saveTtkTemplate({ ...editingTpl, updatedAt: new Date().toISOString() });
    await onChanged();
    setSelectedTplId(editingTpl.id);
    setEditingTpl(null);
    onNotify(`Пользовательская ТТК «${editingTpl.code}» сохранена в проекте.`);
  };

  const exportDocx = async (kokk: KokkInspectionRecord) => {
    const tpl = getTtkTemplateById(kokk.templateId, customTemplates);
    const blob = buildKokkReportDocx({ kokk, template: tpl, projectName: project?.name ?? 'Проект не выбран' });
    const fname = `KOKK-${kokk.ttkCode}-${kokk.inspectionDate}.docx`.replace(/[^\p{L}\p{N}.-]+/gu, '_');
    const out = await deliverExportFile(blob, fname, false, `КОКК ${kokk.ttkCode}`);
    if (out === 'downloaded' || out === 'shared') onNotify(`Лист КОКК ${fname} выгружен.`);
  };

  const printKokk = (kokk: KokkInspectionRecord) => {
    const tpl = getTtkTemplateById(kokk.templateId, customTemplates);
    const html = buildKokkPrintHtml({ kokk, template: tpl, projectName: project?.name ?? 'Проект не выбран' });
    const win = window.open('', '_blank', 'width=1020,height=720');
    if (!win) { onNotify('Разрешите всплывающие окна для печати КОКК.'); return; }
    win.document.write(html);
    win.document.close();
    win.focus();
    win.print();
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1. БИБЛИОТЕКА ТТК И ВЫБОР КАРТЫ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">БИБЛИОТЕКА ТТК И КАРТ ОПЕРАЦИОННОГО КОНТРОЛЯ (КОКК)</span>
            <h3>Технологические карты площадки ({allTemplates.length}) · Оформлено КОКК: {kokkList.length}</h3>
          </div>
          <BookOpen size={18} />
        </div>

        <div className="thermal-search-box" style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Search size={15} />
            <input
              className="thermal-search-input"
              value={searchQ}
              onChange={e => setSearchQ(e.target.value)}
              placeholder="Поиск карты: бетон, арматура, сваи, сварка, АКЗ, фасад, кровля, сети…"
            />
          </div>
          <div className="section-actions">
            <button type="button" className={catFilter === 'all' ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => setCatFilter('all')}>
              Все ({allTemplates.length})
            </button>
            {(Object.keys(TTK_CATEGORY_LABELS) as TtkCategoryId[]).map(cat => (
              <button
                key={cat}
                type="button"
                className={catFilter === cat ? 'primary-button compact-button' : 'secondary-button compact-button'}
                onClick={() => setCatFilter(cat)}
              >
                {TTK_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>
        </div>

        <div className="quick-chip-row">
          {filteredTemplates.map(tpl => {
            const isCustom = 'projectId' in tpl;
            return (
              <button
                key={tpl.id}
                type="button"
                className={`quick-chip ${selectedTemplate.id === tpl.id ? 'active-chip' : ''}`}
                style={selectedTemplate.id === tpl.id ? { borderColor: '#38bdf8', background: 'rgba(56,189,248,0.18)' } : undefined}
                onClick={() => setSelectedTplId(tpl.id)}
              >
                <b>{tpl.code}</b>{isCustom ? ' ★' : ''} · {tpl.title}
              </button>
            );
          })}
        </div>

        {/* Карточка выбранной ТТК-выжимки */}
        <div className="site-quick-drawer" style={{ marginTop: 8 }}>
          <div className="field-inline-head">
            <div>
              <span className="kicker">{selectedTemplate.code} · {selectedTemplate.normRef}</span>
              <h4 style={{ margin: '2px 0 0' }}>{selectedTemplate.title}</h4>
            </div>
            <div className="section-actions">
              <button type="button" className="secondary-button compact-button" disabled={!project} title={project ? undefined : 'Сначала создайте проект'} onClick={() => cloneTemplateForEdit(selectedTemplate)}>
                <CopyPlus size={14} /> Своя редакция ТТК
              </button>
              <button type="button" className="primary-button compact-button" disabled={busy || !project} title={project ? undefined : 'Сначала создайте проект'} onClick={() => void startKokkFromSelected()}>
                <ClipboardCheck size={14} /> Открыть КОКК по захвату
              </button>
            </div>
          </div>

          <div className="content-grid" style={{ marginTop: 10 }}>
            <div>
              <p className="muted-copy" style={{ margin: '0 0 6px' }}><b>Применение:</b> {selectedTemplate.scopeConditions}</p>
              <p className="muted-copy" style={{ margin: '0 0 6px' }}><b>Приборы и звено:</b> {selectedTemplate.crewAndTools}</p>
              <b style={{ fontSize: 12 }}>Последовательность работ:</b>
              <ol style={{ margin: '4px 0 8px', paddingLeft: 18, fontSize: 12 }}>
                {selectedTemplate.operations.map((op, i) => <li key={i}>{op}</li>)}
              </ol>
              <div className="thermal-zone-note" style={{ marginBottom: 0 }}>
                <b>Охрана труда и главные запреты:</b>
                <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
                  {selectedTemplate.safetyRules.map((s, i) => <li key={i}>{s}</li>)}
                </ul>
              </div>
              {(selectedTemplate.risksAndViolations?.length ?? 0) > 0 && (
                <div className="info-banner" style={{ marginTop: 10 }}>
                  <b>Риски и типичные нарушения:</b>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 16 }}>
                    {selectedTemplate.risksAndViolations!.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
              )}
            </div>
            <div className="structural-diagram-card ttk-schematic-card" style={{ marginTop: 0 }}>
              <div className="structural-diagram-bar"><span>Схема контроля качества · {selectedTemplate.checks.length} контрольных точек</span></div>
              <div className="ttk-schematic-svg" dangerouslySetInnerHTML={{ __html: selectedSchematic.svg }} />
              <ol className="kokk-scheme-legend" aria-label="Контрольные точки схемы контроля качества">
                {selectedTemplate.checks.map((c, i) => (
                  <li key={c.id}>
                    <span className={`kokk-scheme-num stage-${c.stage}`}>{i + 1}</span>
                    <div>
                      <b>{c.parameter}</b>
                      <small>{/^допуск\s/i.test(c.tolerance) ? c.tolerance : `Допуск: ${c.tolerance}`}</small>
                      <small>{KOKK_STAGE_LABELS[c.stage]} · {c.methodAndTool} · {c.frequency} · {c.responsibleRole}</small>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* 2. КОНСТРУКТОР ПОЛЬЗОВАТЕЛЬСКОЙ ТТК (ЕСЛИ ОТКРЫТ) */}
      {editingTpl && (
        <section className="surface-card settings-section" style={{ borderColor: '#38bdf8' }}>
          <div className="field-inline-head">
            <div><span className="kicker">КОНСТРУКТОР ТТК КОМПАНИИ / ППР</span><h3>Редактирование шаблона «{editingTpl.code}»</h3></div>
            <button type="button" className="icon-button" onClick={() => setEditingTpl(null)}><X size={16} /></button>
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label>Шифр ТТК<input value={editingTpl.code} onChange={e => setEditingTpl({ ...editingTpl, code: e.target.value })} /></label>
            <label className="form-wide">Название ТТК<input value={editingTpl.title} onChange={e => setEditingTpl({ ...editingTpl, title: e.target.value })} /></label>
            <label className="form-wide">Нормативные ссылки<input value={editingTpl.normRef} onChange={e => setEditingTpl({ ...editingTpl, normRef: e.target.value })} /></label>
            <label>Утвердил (ГИП / ПТО)<input value={editingTpl.approvedBy} onChange={e => setEditingTpl({ ...editingTpl, approvedBy: e.target.value })} /></label>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>Стадия</th><th>Параметр</th><th>Допуск (РД/ППР)</th><th>Метод / прибор</th><th></th></tr></thead>
              <tbody>
                {editingTpl.checks.map((c, idx) => (
                  <tr key={c.id}>
                    <td>
                      <select
                        value={c.stage}
                        onChange={e => {
                          const next = [...editingTpl.checks];
                          next[idx] = { ...c, stage: e.target.value as KokkStage };
                          setEditingTpl({ ...editingTpl, checks: next });
                        }}
                      >
                        <option value="incoming">Входной</option>
                        <option value="operational">Операционный</option>
                        <option value="acceptance">Приёмочный</option>
                      </select>
                    </td>
                    <td><input value={c.parameter} onChange={e => { const next = [...editingTpl.checks]; next[idx] = { ...c, parameter: e.target.value }; setEditingTpl({ ...editingTpl, checks: next }); }} /></td>
                    <td><input value={c.tolerance} onChange={e => { const next = [...editingTpl.checks]; next[idx] = { ...c, tolerance: e.target.value }; setEditingTpl({ ...editingTpl, checks: next }); }} /></td>
                    <td><input value={c.methodAndTool} onChange={e => { const next = [...editingTpl.checks]; next[idx] = { ...c, methodAndTool: e.target.value }; setEditingTpl({ ...editingTpl, checks: next }); }} /></td>
                    <td><button type="button" className="icon-button" onClick={() => setEditingTpl({ ...editingTpl, checks: editingTpl.checks.filter((_, j) => j !== idx) })}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className="secondary-button"
              onClick={() =>
                setEditingTpl({
                  ...editingTpl,
                  checks: [
                    ...editingTpl.checks,
                    { id: `pt-${Date.now()}`, stage: 'operational', parameter: 'Новый контролируемый параметр', tolerance: 'По РД', methodAndTool: 'Рулетка / осмотр', frequency: '100%', responsibleRole: 'Прораб', unitHint: 'мм', photoRequired: false },
                  ],
                })
              }
            >
              <Plus size={14} /> Добавить контрольную точку
            </button>
            <button type="button" className="primary-button" onClick={() => void saveCustomTemplate()}>
              <Save size={14} /> Сохранить ТТК в проекте
            </button>
          </div>
        </section>
      )}

      {/* 3. ЖИВАЯ КАРТА ОПЕРАЦИОННОГО КОНТРОЛЯ КАЧЕСТВА (КОКК ПО ЗАХВАТУ) */}
      <section className="surface-card settings-section">
        <div className="field-inline-head">
          <div>
            <span className="kicker">КАРТЫ ОПЕРАЦИОННОГО КОНТРОЛЯ ПО ЗАХВАТАМ</span>
            <h3>Проведение контроля и фиксация замеров ({kokkList.length})</h3>
          </div>
          {kokkList.length > 0 && (
            <select aria-label="Активная карта КОКК" value={activeKokk?.id ?? ''} onChange={e => setActiveKokkId(e.target.value)}>
              {kokkList.map(k => (
                <option key={k.id} value={k.id}>
                  {k.ttkCode} · {k.locationAxis} ({k.inspectionDate})
                </option>
              ))}
            </select>
          )}
        </div>

        <input ref={photoInputRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={e => void handleEntryPhoto(e.target.files)} />

        {!activeKokk ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>Выберите нужную технологическую карту выше и нажмите «Открыть КОКК по захвату».</p>
        ) : (() => {
          const stats = summarizeKokkInspection(activeKokk);
          return (
            <div style={{ marginTop: 12 }} data-record-id={activeKokk.id}>
              <div className="metric-grid">
                <div className="metric-card"><span>Выполнение карты</span><b>{stats.completionPct}%</b><small>{stats.passed + stats.fixed} из {stats.total} точек</small></div>
                <div className="metric-card"><span>В допуске / испр.</span><b>{stats.passed + stats.fixed}</b><small>Ожидает: {stats.pending}</small></div>
                <div className="metric-card"><span>Открытых замечаний</span><b>{stats.defects}</b><small>Вынесено в журнал: {activeKokk.linkedInspectionIds.length}</small></div>
                <div className="metric-card"><span>Готовность к АОСР</span><b>{stats.readyForAosr ? 'ГОТОВА' : 'В РАБОТЕ'}</b><small>{activeKokk.ttkCode} · {activeKokk.locationAxis}</small></div>
              </div>

              <div className="form-grid" style={{ marginTop: 10 }}>
                <label>Захватка / оси / этаж<input value={activeKokk.locationAxis} onChange={e => void updateKokk({ ...activeKokk, locationAxis: e.target.value })} /></label>
                <label>Конструкция проекта
                  <select value={activeKokk.elementId ?? ''} onChange={e => void updateKokk({ ...activeKokk, elementId: e.target.value || null })}>
                    <option value="">Весь участок</option>
                    {elements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}
                  </select>
                </label>
                <label>Прораб / мастер<input value={activeKokk.masterName} onChange={e => void updateKokk({ ...activeKokk, masterName: e.target.value })} /></label>
                <label>Инженер стройконтроля<input value={activeKokk.techSupervisionName} onChange={e => void updateKokk({ ...activeKokk, techSupervisionName: e.target.value })} /></label>
              </div>

              {(['incoming', 'operational', 'acceptance'] as KokkStage[]).map(stage => {
                const rows = activeKokk.entries.filter(e => e.stage === stage);
                if (rows.length === 0) return null;
                return (
                  <div key={stage} style={{ marginTop: 14 }}>
                    <h4 style={{ margin: '0 0 8px' }}>{KOKK_STAGE_LABELS[stage]}</h4>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Контролируемый параметр и метод</th>
                            <th>Допуск (норма)</th>
                            <th>Факт. замер</th>
                            <th>Статус контроля</th>
                            <th>Фото / комментарий</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map(entry => {
                            const photos = attachments.filter(a => entry.photoAttachmentIds.includes(a.id));
                            return (
                              <tr key={entry.id}>
                                <td>
                                  <b>{entry.parameter}</b>
                                  <small className="muted-copy" style={{ display: 'block' }}>{entry.methodAndTool} · {entry.frequency} · {entry.responsibleRole}</small>
                                </td>
                                <td><code>{entry.tolerance}</code></td>
                                <td style={{ minWidth: 115 }}>
                                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                    <input
                                      style={{ width: 85 }}
                                      value={entry.actualValue}
                                      placeholder="Факт"
                                      onChange={e => updateEntry(activeKokk, entry.id, { actualValue: e.target.value })}
                                    />
                                    <small>{entry.unitHint}</small>
                                  </div>
                                </td>
                                <td style={{ minWidth: 145 }}>
                                  <select
                                    aria-label={`Статус ${entry.parameter}`}
                                    value={entry.status}
                                    onChange={e => updateEntry(activeKokk, entry.id, { status: e.target.value as KokkCheckStatus })}
                                  >
                                    <option value="pending">Ожидает</option>
                                    <option value="passed">✓ В допуске</option>
                                    <option value="defect">✕ Замечание</option>
                                    <option value="fixed">↺ Исправлено</option>
                                  </select>
                                </td>
                                <td>
                                  <div className="section-actions">
                                    <button
                                      type="button"
                                      className="secondary-button compact-button"
                                      onClick={() => { setPhotoTarget({ kokkId: activeKokk.id, entryId: entry.id }); photoInputRef.current?.click(); }}
                                    >
                                      <Camera size={13} /> {photos.length > 0 ? `(${photos.length})` : ''}
                                    </button>
                                    <input
                                      style={{ width: 130 }}
                                      value={entry.comment}
                                      placeholder="Примечание…"
                                      onChange={e => updateEntry(activeKokk, entry.id, { comment: e.target.value })}
                                    />
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}

              <div className="act-export-bar" style={{ marginTop: 14 }}>
                <button type="button" className="secondary-button" disabled={stats.defects === 0 || busy} onClick={() => void pushDefectsToJournal(activeKokk)}>
                  <AlertTriangle size={15} /> Вынести замечания в Журнал ({stats.defects})
                </button>
                <button type="button" className="secondary-button" onClick={() => void exportDocx(activeKokk)}>
                  <FileText size={15} /> Word (.docx)
                </button>
                <button type="button" className="secondary-button" onClick={() => printKokk(activeKokk)}>
                  <Printer size={15} /> Печать А4
                </button>
                <button
                  type="button"
                  className={stats.readyForAosr ? 'primary-button' : 'secondary-button'}
                  onClick={() => onLaunchAosr(buildAosrDraftFromKokk({ kokk: activeKokk, batches, geodeticPoints, pourLogs }))}
                >
                  <FilePlus2 size={15} /> Создать АОСР по карте КОКК
                </button>
                <button
                  type="button"
                  className="mini-icon-button danger"
                  title="Удалить карту КОКК"
                  onClick={() => { if (window.confirm(`Удалить карту КОКК ${activeKokk.ttkCode}?`)) void ptoRepository.deleteKokkInspection(activeKokk.id).then(onChanged); }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
              <div className="status-note" style={{ marginTop: 8 }}>
                <ShieldCheck size={13} style={{ verticalAlign: 'text-bottom' }} /> <CheckCircle2 size={13} style={{ verticalAlign: 'text-bottom' }} /> Технологические карты приведены в виде редактируемых производственных шаблонов; перед выпуском работ уточняйте допуски по ППР и рабочей документации.
              </div>
            </div>
          );
        })()}
      </section>
    </div>
  );
}
