import { useEffect, useMemo, useState } from 'react';
import { Calendar, FileSpreadsheet, Plus, Send, Trash2 } from 'lucide-react';
import type { ConstructionElement, ProjectRegistry } from '../../core/projects/model';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { FieldInspectionRecord, WorkScheduleTask, WorkVolumeItem } from '../../core/pto/model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import {
  buildKs2Xlsx,
  buildKs3Xlsx,
  buildKs6JournalXlsx,
  buildKsRowsFromAcceptances,
  buildMaterialRequisitionRows,
  buildMaterialRequisitionXlsx,
  buildVorByLevelSummary,
  calculatePtoEnvelopeQuantities,
  evaluateGanttSchedule,
} from '../../core/pto/formsKsAndSchedule';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function PtoScheduleAndKsPanel({
  projectId,
  projectName,
  elements,
  registry,
  workItems,
  acceptances,
  batches,
  inspections,
  participants,
  onNotify,
  onWorkAdded,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  registry?: ProjectRegistry;
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  batches: MaterialBatchRecord[];
  inspections: FieldInspectionRecord[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (msg: string) => void;
  onWorkAdded?: () => Promise<void> | void;
}) {
  // КС-2 / КС-3 / КС-6 parameters
  const [ksNum, setKsNum] = useState('1');
  const [ksDate, setKsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [overheadPct, setOverheadPct] = useState('12');
  const [profitPct, setProfitPct] = useState('8');
  const [vatPct, setVatPct] = useState('20');

  // Envelope calculator (masonry / plaster / roof)
  const [envKind, setEnvKind] = useState<'masonry' | 'plaster-facade' | 'roof'>('masonry');
  const [envLen, setEnvLen] = useState('12');
  const [envHeight, setEnvHeight] = useState('3.2');
  const [envOpenings, setEnvOpenings] = useState('4.8');
  const [envThick, setEnvThick] = useState('0.25');
  const [envSlope, setEnvSlope] = useState('18');

  // Gantt schedule tasks
  const [scheduleTasks, setScheduleTasks] = useState<WorkScheduleTask[]>([]);
  const [gTitle, setGTitle] = useState('Устройство перекрытия 2 этажа');
  const [gWorkId, setGWorkId] = useState('');
  const [gStart, setGStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [gEnd, setGEnd] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [gProg, setGProg] = useState('35');
  const [gManHours, setGManHours] = useState('320');
  const [gMachHours, setGMachHours] = useState('24');
  const [gCrew, setGCrew] = useState('Звено бетонщиков (4 чел.)');

  const refreshSchedule = async () => {
    if (!projectId) { setScheduleTasks([]); return; }
    const rows = await ptoRepository.listSchedule(projectId);
    setScheduleTasks(rows.sort((a, b) => a.startDate.localeCompare(b.startDate)));
  };

  useEffect(() => { void refreshSchedule(); }, [projectId]);

  const ksRows = useMemo(
    () => buildKsRowsFromAcceptances(workItems, acceptances, periodFrom || undefined, periodTo || undefined),
    [workItems, acceptances, periodFrom, periodTo],
  );

  const envPreview = useMemo(() => {
    try {
      return calculatePtoEnvelopeQuantities({
        kind: envKind,
        grossLengthM: Number(envLen.replace(',', '.')),
        heightOrWidthM: Number(envHeight.replace(',', '.')),
        openingsAreaM2: Number(envOpenings.replace(',', '.')) || 0,
        thicknessM: Number(envThick.replace(',', '.')) || 0.25,
        slopeDeg: Number(envSlope.replace(',', '.')) || 0,
      });
    } catch {
      return null;
    }
  }, [envKind, envLen, envHeight, envOpenings, envThick, envSlope]);

  const gantt = useMemo(() => evaluateGanttSchedule(scheduleTasks), [scheduleTasks]);
  const levelRows = useMemo(() => buildVorByLevelSummary(workItems, registry), [workItems, registry]);
  const requisitionRows = useMemo(() => buildMaterialRequisitionRows(workItems, batches), [workItems, batches]);

  const exportRequisition = async (share: boolean) => {
    const blob = buildMaterialRequisitionXlsx({ projectName, requisitionRows, levelRows });
    const fileName = `zayavka-etazhi-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const outcome = await deliverExportFile(blob, fileName, share, `Заявка и сводка ВОР по этажам`);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportKs = async (kind: 'ks2' | 'ks3' | 'ks6', share: boolean) => {
    const blob = kind === 'ks2'
      ? buildKs2Xlsx({
          projectName,
          actNumber: ksNum || '1',
          actDate: ksDate,
          periodFrom,
          periodTo,
          participants,
          rows: ksRows,
          overheadPct: Number(overheadPct) || 0,
          profitPct: Number(profitPct) || 0,
          vatPct: Number(vatPct) || 20,
        })
      : kind === 'ks3'
        ? buildKs3Xlsx({
            projectName,
            docNumber: ksNum || '1',
            docDate: ksDate,
            periodFrom,
            periodTo,
            participants,
            rows: ksRows,
            vatPct: Number(vatPct) || 20,
          })
        : buildKs6JournalXlsx({
            projectName,
            participants,
            workItems,
            acceptances,
            inspections,
          });
    const fileName = `${kind}-${projectName.replace(/[^\p{L}\p{N}-]+/gu, '_')}-${ksDate}.xlsx`;
    const res = await deliverExportFile(blob, fileName, share, `ПТО ${kind.toUpperCase()}`);
    if (res === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (res === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const pushEnvelopeToVor = async () => {
    if (!projectId || !envPreview) return;
    const now = new Date().toISOString();
    const isMasonry = envPreview.kind === 'masonry';
    const item: WorkVolumeItem = {
      id: crypto.randomUUID(),
      projectId,
      elementId: elements[0]?.id ?? null,
      code: `ВОР-${workItems.length + 1}`,
      name: isMasonry ? `Кирпичная / блочная кладка (${envLen}×${envHeight} м)` : envPreview.kind === 'roof' ? `Устройство кровли (${envLen}×${envHeight} м)` : `Штукатурка / фасад (${envLen}×${envHeight} м)`,
      unitLabel: isMasonry ? 'м³' : 'м²',
      plannedQuantity: Number((isMasonry ? envPreview.volumeOrWeight : envPreview.netAreaM2).toFixed(2)),
      completedQuantity: 0,
      normativeMaterialQty: Number(envPreview.volumeOrWeight.toFixed(2)),
      actualMaterialQty: 0,
      unitRateCost: null,
      sourceSolidId: null,
      sourceSolidRevision: null,
      note: envPreview.materialNeedLabel,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    await ptoRepository.saveWorkItem(item);
    await onWorkAdded?.();
    onNotify('Позиция отделки/кладки добавлена в ВОР.');
  };

  const addGanttTask = async () => {
    if (!projectId || !gTitle.trim()) { onNotify('Укажите название работы для графика.'); return; }
    const now = new Date().toISOString();
    const task: WorkScheduleTask = {
      id: crypto.randomUUID(),
      projectId,
      workItemId: gWorkId || null,
      elementId: null,
      title: gTitle.trim(),
      startDate: gStart,
      endDate: gEnd < gStart ? gStart : gEnd,
      progressPercent: Math.max(0, Math.min(100, Number(gProg) || 0)),
      laborManHours: Math.max(0, Number(gManHours) || 0),
      machineHours: Math.max(0, Number(gMachHours) || 0),
      assignedCrew: gCrew.trim(),
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    await ptoRepository.saveSchedule(task);
    await refreshSchedule();
    onNotify('Задача добавлена в календарный график.');
  };

  return (
    <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СМЕТЫ И ОФИЦИАЛЬНЫЕ ФОРМЫ EXCEL (.XLSX)</span>
            <h3>КС-2, КС-3 и Общий журнал работ КС-6 (РД-11-05-2007)</h3>
            <p className="muted-copy">Автоматическая сборка из приёмок КС-6а и расценок ВОР (строк за период: {ksRows.length}).</p>
          </div>
          <FileSpreadsheet size={19} />
        </div>
        <div className="form-grid">
          <label>Номер документа<input value={ksNum} onChange={e => setKsNum(e.target.value)} /></label>
          <label>Дата акта / справки<input type="date" value={ksDate} onChange={e => setKsDate(e.target.value)} /></label>
          <label>Период с<input type="date" value={periodFrom} onChange={e => setPeriodFrom(e.target.value)} /></label>
          <label>Период по<input type="date" value={periodTo} onChange={e => setPeriodTo(e.target.value)} /></label>
          <label>Накладные расходы, %<input inputMode="decimal" value={overheadPct} onChange={e => setOverheadPct(e.target.value)} /></label>
          <label>Сметная прибыль, %<input inputMode="decimal" value={profitPct} onChange={e => setProfitPct(e.target.value)} /></label>
          <label>НДС, %<input inputMode="decimal" value={vatPct} onChange={e => setVatPct(e.target.value)} /></label>
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="primary-button" disabled={ksRows.length === 0} onClick={() => void exportKs('ks2', false)}><FileSpreadsheet size={15} /> КС-2 (.xlsx)</button>
          <button className="primary-button" disabled={ksRows.length === 0} onClick={() => void exportKs('ks3', false)}><FileSpreadsheet size={15} /> КС-3 (.xlsx)</button>
          <button className="secondary-button" disabled={workItems.length === 0 && acceptances.length === 0} onClick={() => void exportKs('ks6', false)}><FileSpreadsheet size={15} /> Общий журнал КС-6 (.xlsx)</button>
          <button className="secondary-button" disabled={workItems.length === 0} onClick={() => void exportRequisition(false)}><FileSpreadsheet size={15} /> Сводка по этажам и Заявка (.xlsx)</button>
          <button className="secondary-button" disabled={ksRows.length === 0} onClick={() => void exportKs('ks2', true)}><Send size={15} /> КС-2 на ноутбук</button>
        </div>
        {levelRows.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Объект / Этаж</th><th>Поз. ВОР</th><th>Выполнение</th><th>План / Освоено, ₽</th></tr></thead>
              <tbody>
                {levelRows.map(l => (
                  <tr key={l.levelId}>
                    <td><b>{l.levelName}</b><small className="muted-copy">{l.objectName} · {l.buildingName}</small></td>
                    <td>{l.itemCount}</td>
                    <td>{fmt(l.avgProgressPercent, 1)}%</td>
                    <td>{fmt(l.plannedCost, 0)} / {fmt(l.completedCost, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div><span className="kicker">ОБЪЁМЫ КЛАДКИ, ОТДЕЛКИ, ФАСАДА И КРОВЛИ</span><h3>Калькулятор ПТО с добавлением в ВОР</h3></div>
        </div>
        <div className="form-grid">
          <label>Вид работ<select value={envKind} onChange={e => setEnvKind(e.target.value as typeof envKind)}><option value="masonry">Кладка стен (м³)</option><option value="plaster-facade">Штукатурка / фасад (м²)</option><option value="roof">Кровля с уклоном (м²)</option></select></label>
          <label>Длина / пролёт, м<input inputMode="decimal" value={envLen} onChange={e => setEnvLen(e.target.value)} /></label>
          <label>Высота / ширина, м<input inputMode="decimal" value={envHeight} onChange={e => setEnvHeight(e.target.value)} /></label>
          <label>Вычет проёмов, м²<input inputMode="decimal" value={envOpenings} onChange={e => setEnvOpenings(e.target.value)} /></label>
          {envKind === 'masonry' && <label>Толщина стены, м<input inputMode="decimal" value={envThick} onChange={e => setEnvThick(e.target.value)} /></label>}
          {envKind === 'roof' && <label>Уклон ската, °<input inputMode="decimal" value={envSlope} onChange={e => setEnvSlope(e.target.value)} /></label>}
        </div>
        {envPreview && (
          <div className="section-actions" style={{ marginTop: 10 }}>
            <span className="status-pill verified">{envPreview.materialNeedLabel}</span>
            <button className="secondary-button" onClick={() => void pushEnvelopeToVor()}><Plus size={15} /> Записать в ВОР</button>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div><span className="kicker">КАЛЕНДАРНЫЙ ГРАФИК (ГАНТ) И ТРУДОЗАТРАТЫ</span><h3>Сроки, чел.-часы, маш.-часы и отставания</h3></div>
          <Calendar size={19} />
        </div>
        <div className="metric-grid" style={{ marginBottom: 14 }}>
          <div className="metric-card"><span>Длительность графика</span><b>{gantt.totalDurationDays} дн.</b><small>{gantt.projectStart ?? '—'} → {gantt.projectEnd ?? '—'}</small></div>
          <div className="metric-card"><span>Трудоёмкость / техника</span><b>{fmt(gantt.totalManHours, 0)} чел.-ч</b><small>{fmt(gantt.totalMachineHours, 0)} маш.-ч</small></div>
          <div className="metric-card"><span>Отставание от плана</span><b>{gantt.delayedCount}</b><small>Задач с опозданием &gt; 5%</small></div>
        </div>
        <div className="form-grid">
          <label className="form-wide">Работа в графике<input value={gTitle} onChange={e => setGTitle(e.target.value)} /></label>
          <label>Позиция ВОР (опц.)<select value={gWorkId} onChange={e => setGWorkId(e.target.value)}><option value="">Не привязана</option>{workItems.map(w => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}</select></label>
          <label>Начало<input type="date" value={gStart} onChange={e => setGStart(e.target.value)} /></label>
          <label>Окончание<input type="date" value={gEnd} onChange={e => setGEnd(e.target.value)} /></label>
          <label>Готовность факт, %<input inputMode="numeric" value={gProg} onChange={e => setGProg(e.target.value)} /></label>
          <label>Трудозатраты, чел.-ч<input inputMode="decimal" value={gManHours} onChange={e => setGManHours(e.target.value)} /></label>
          <label>Маш.-часы<input inputMode="decimal" value={gMachHours} onChange={e => setGMachHours(e.target.value)} /></label>
          <label>Бригада / звено<input value={gCrew} onChange={e => setGCrew(e.target.value)} /></label>
          <button className="primary-button" onClick={() => void addGanttTask()}><Plus size={15} /> Добавить в график</button>
        </div>

        {gantt.tasks.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data-table">
              <thead><tr><th>Работа</th><th>Сроки</th><th>План / Факт</th><th>Ресурсы</th><th>Статус</th><th></th></tr></thead>
              <tbody>
                {gantt.tasks.map(t => (
                  <tr key={t.id}>
                    <td><b>{t.title}</b><small className="muted-copy">{t.assignedCrew || '—'}</small></td>
                    <td>{t.startDate} → {t.endDate}<small className="muted-copy">{t.durationDays} дн.</small></td>
                    <td style={{ minWidth: 160 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input
                          aria-label={`Прогресс ${t.title}`}
                          type="number"
                          min={0}
                          max={100}
                          value={t.progressPercent}
                          onChange={e => void ptoRepository.saveSchedule({ ...t, progressPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)), updatedAt: new Date().toISOString(), revision: t.revision + 1 }).then(refreshSchedule)}
                          style={{ width: 64 }}
                        />%
                      </div>
                      <div style={{ height: 6, background: '#1e293b', borderRadius: 3, marginTop: 4, overflow: 'hidden' }}>
                        <div style={{ width: `${t.progressPercent}%`, height: '100%', background: t.isDelayed ? '#f97316' : '#22c55e' }} />
                      </div>
                    </td>
                    <td>{fmt(t.laborManHours, 0)} чел.-ч ({t.crewsNeeded} чел./см.)<small className="muted-copy">{fmt(t.machineHours, 0)} маш.-ч</small></td>
                    <td><span className={`status-pill ${t.isDelayed ? 'superseded' : 'verified'}`}>{t.isDelayed ? `Отставание ${t.lagPercent}%` : 'В графике'}</span></td>
                    <td><button className="mini-icon-button danger" onClick={() => void ptoRepository.deleteSchedule(t.id).then(refreshSchedule)}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
