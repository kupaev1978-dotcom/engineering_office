import { useMemo, useState } from 'react';
import { CheckCircle2, FilePlus2, FileSpreadsheet, FileText, Layers, ShieldCheck, TrafficCone } from 'lucide-react';
import type { ConstructionElement } from '../../core/projects/model';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../../core/pto/model';
import type { KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { MaterialBatchRecord } from '../../core/pto/workLogs';
import {
  buildAookFromAosrRecords,
  buildGost70108Inventory,
  buildGost70108InventoryDocx,
  buildGost70108InventoryXlsx,
  buildIdTrafficLightMatrix,
} from '../../core/pto/gost70108Compliance';
import { buildIdCompletenessReport } from '../../core/pto/idPackage';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { IdTransferPanel } from './IdTransferPanel';

export function Pto2026CompliancePanel({
  projectId,
  projectName,
  elements,
  batches,
  kokkList,
  pourLogs,
  weldingLogs,
  geodeticPoints,
  inspections,
  acts,
  workItems,
  attachments,
  participants,
  onNotify,
  onChanged,
  onOpenActsTab,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  batches: MaterialBatchRecord[];
  kokkList: KokkInspectionRecord[];
  pourLogs: ConcretePourLog[];
  weldingLogs: WeldingLogEntry[];
  geodeticPoints: GeodeticMeasurement[];
  inspections: FieldInspectionRecord[];
  acts: ExecutiveActRecord[];
  workItems: WorkVolumeItem[];
  attachments: FieldAttachment[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (msg: string) => void;
  onChanged: () => Promise<void> | void;
  onOpenActsTab: () => void;
}) {
  const [selectedAosrIds, setSelectedAosrIds] = useState<string[]>([]);
  const [aookNum, setAookNum] = useState(() => `АООК-${new Date().toISOString().slice(5, 10)}`);
  const [aookTitle, setAookTitle] = useState('Ответственные конструкции этажа / каркаса');
  const [aookLab, setAookLab] = useState('Протоколы прочности бетона 28 сут (≥ 100% R28)');
  const [busy, setBusy] = useState(false);

  const traffic = useMemo(
    () =>
      buildIdTrafficLightMatrix({
        elements,
        batches,
        kokkList,
        pourLogs,
        weldingLogs,
        geodeticPoints,
        inspections,
        acts,
      }),
    [elements, batches, kokkList, pourLogs, weldingLogs, geodeticPoints, inspections, acts],
  );

  const aosrActs = useMemo(() => acts.filter(a => a.templateId !== 'aook-344'), [acts]);

  const inventory = useMemo(
    () =>
      buildGost70108Inventory({
        acts,
        kokkList,
        batches,
        pourLogs,
        geodeticPoints,
        weldingLogs,
        workItems,
      }),
    [acts, kokkList, batches, pourLogs, geodeticPoints, weldingLogs, workItems],
  );

  const totalPages = useMemo(() => inventory.reduce((s, i) => s + i.pagesEstimate, 0), [inventory]);

  const idReport = useMemo(
    () => buildIdCompletenessReport({
      acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs,
    }),
    [acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs],
  );

  const toggleAosr = (id: string) => {
    setSelectedAosrIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const assembleAook = async () => {
    const picked = aosrActs.filter(a => selectedAosrIds.includes(a.id));
    if (picked.length === 0) {
      onNotify('Отметьте галочками хотя бы 1 оформленный АОСР для сборки АООК.');
      return;
    }
    setBusy(true);
    try {
      const aook = buildAookFromAosrRecords({
        projectId,
        aookNumber: aookNum,
        structureLabel: aookTitle,
        selectedAosrActs: picked,
        geodeticCount: geodeticPoints.length,
        labNote: aookLab,
      });
      await ptoRepository.saveAct(aook);
      await onChanged();
      setSelectedAosrIds([]);
      onNotify(`Сформирован сводный ${aook.actNumber} на основе ${picked.length} АОСР.`);
      onOpenActsTab();
    } finally {
      setBusy(false);
    }
  };

  const exportInventory = async (kind: 'docx' | 'xlsx') => {
    const safeProj = projectName.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'project';
    if (kind === 'docx') {
      const blob = buildGost70108InventoryDocx(projectName, inventory);
      await deliverExportFile(blob, `Опись-ИД-ГОСТ70108-${safeProj}.docx`, false, 'Опись тома ИД');
      onNotify('Опись тома ИД (Word .docx) выгружена.');
    } else {
      const blob = buildGost70108InventoryXlsx(projectName, inventory);
      await deliverExportFile(blob, `Опись-ИД-ГОСТ70108-${safeProj}.xlsx`, false, 'Опись тома ИД Excel');
      onNotify('Реестр ИД по ГОСТ Р 70108-2025 (Excel) выгружен.');
    }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1. СВЕТОФОР КОМПЛЕКТНОСТИ ИД */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ГОСТ Р 70108-2025 · СВЕТОФОР КОМПЛЕКТНОСТИ ИД</span>
            <h3>Готовность конструкций к сдаче ({traffic.overallCompletionPct}%)</h3>
          </div>
          <TrafficCone size={18} />
        </div>

        <div className="metric-grid" style={{ marginTop: 10 }}>
          <div className="metric-card"><span>Готовы 100% 🟢</span><b>{traffic.readyCount}</b><small>Полный комплект ИД</small></div>
          <div className="metric-card"><span>В работе / неполн. 🟡</span><b>{traffic.partialCount}</b><small>Ждут актов / схем</small></div>
          <div className="metric-card"><span>Заблокированы 🔴</span><b>{traffic.blockedCount}</b><small>Есть открытые замечания</small></div>
          <div className="metric-card"><span>Документов в томе ИД</span><b>{inventory.length}</b><small>~{totalPages} листов</small></div>
        </div>

        {traffic.rows.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>
            Добавьте конструктивные элементы в разделе «Проекты и объекты», чтобы отслеживать комплектность сдачи по каждой колонне, плите или перекрытию.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Элемент</th>
                  <th>ЖВК</th>
                  <th>КОКК</th>
                  <th>ЖБР / ВИК</th>
                  <th>Геод.</th>
                  <th>Замеч.</th>
                  <th>АОСР</th>
                  <th>Итог</th>
                </tr>
              </thead>
              <tbody>
                {traffic.rows.map(r => (
                  <tr key={r.elementId}>
                    <td><b>{r.elementCode}</b> · {r.elementName}</td>
                    <td>{r.hasJvkAccepted ? '✓' : '—'}</td>
                    <td>{r.hasKokkPassed ? '✓' : '—'}</td>
                    <td>{r.hasPourOrWeldingDone ? '✓' : '—'}</td>
                    <td>{r.hasGeodeticDone ? '✓' : '—'}</td>
                    <td style={{ color: r.openDefectsCount > 0 ? '#f87171' : '#4ade80' }}>
                      {r.openDefectsCount > 0 ? `✕ (${r.openDefectsCount})` : '0'}
                    </td>
                    <td>{r.hasAosrSigned ? '✓' : '—'}</td>
                    <td>
                      <span className={`status-pill ${r.trafficStatus === 'ready' ? 'verified' : 'warning'}`}>
                        {r.trafficStatus === 'ready' ? '🟢 100%' : r.trafficStatus === 'blocked' ? `🔴 ${r.readinessPct}%` : `🟡 ${r.readinessPct}%`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. АВТОСБОРКА АООК ИЗ ЗАКРЫТЫХ АОСР */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПРИКАЗ № 344/пр · СВОДНЫЙ АКТ</span>
            <h3>Автосборка АООК на основе закрытых АОСР ({aosrActs.length})</h3>
          </div>
          <Layers size={18} />
        </div>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label>Номер АООК<input value={aookNum} onChange={e => setAookNum(e.target.value)} /></label>
          <label className="form-wide">Наименование ответственной конструкции<input value={aookTitle} onChange={e => setAookTitle(e.target.value)} /></label>
          <label className="form-wide">Лабораторные протоколы (R28 / УЗК)<input value={aookLab} onChange={e => setAookLab(e.target.value)} /></label>
        </div>

        {aosrActs.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>Сначала создайте хотя бы один АОСР во вкладке «Акты АОСР (СП / РД)».</p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>Включить</th><th>Номер и дата АОСР</th><th>Работы и оси</th></tr></thead>
              <tbody>
                {aosrActs.map(act => (
                  <tr key={act.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedAosrIds.includes(act.id)}
                        onChange={() => toggleAosr(act.id)}
                        aria-label={`Включить АОСР ${act.actNumber}`}
                      />
                    </td>
                    <td><b>{act.actNumber}</b> от {act.actDate}</td>
                    <td>{act.workDescription} · <small className="muted-copy">{act.locationAxis}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" disabled={busy || selectedAosrIds.length === 0} onClick={() => void assembleAook()}>
            <FilePlus2 size={15} /> Сформировать АООК из выбранных АОСР ({selectedAosrIds.length})
          </button>
        </div>
      </section>

      {/* 3. ОПИСЬ ТОМА ИД ПО ГОСТ Р 70108-2025 */}
      <section className="surface-card settings-section">
        <div className="field-inline-head">
          <div>
            <span className="kicker">РЕЕСТР И ОПИСЬ ТОМА · ГОСТ Р 70108-2025</span>
            <h3>Состав исполнительной документации этапа ({inventory.length} док., ~{totalPages} л.)</h3>
          </div>
          <div className="section-actions">
            <button type="button" className="secondary-button" disabled={inventory.length === 0} onClick={() => void exportInventory('docx')}>
              <FileText size={15} /> Опись Word (.docx)
            </button>
            <button type="button" className="primary-button" disabled={inventory.length === 0} onClick={() => void exportInventory('xlsx')}>
              <FileSpreadsheet size={15} /> Реестр Excel (.xlsx)
            </button>
          </div>
        </div>
        {inventory.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>№</th><th>Вид ИД</th><th>Шифр / №</th><th>Дата</th><th>Содержание</th><th>Л.</th></tr></thead>
              <tbody>
                {inventory.slice(0, 30).map(it => (
                  <tr key={`${it.index}-${it.docNumber}`}>
                    <td>{it.index}</td>
                    <td>{it.category}</td>
                    <td><code>{it.docNumber}</code></td>
                    <td>{it.docDate}</td>
                    <td>{it.title}</td>
                    <td>{it.pagesEstimate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="status-note" style={{ marginTop: 8 }}>
          <ShieldCheck size={13} style={{ verticalAlign: 'text-bottom' }} /> <CheckCircle2 size={13} style={{ verticalAlign: 'text-bottom' }} /> Реестр формируется автоматически по ГОСТ Р 70108-2025 из АОСР, АООК, КОКК, ИГС, ЖБР, ЖСР, ЖВК и ВОР проекта.
        </div>
      </section>

      <IdTransferPanel
        projectId={projectId}
        projectName={projectName}
        report={idReport}
        participants={participants}
        onNotify={onNotify}
        onChanged={onChanged}
      />
    </div>
  );
}
