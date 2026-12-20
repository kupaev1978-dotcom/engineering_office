import { useMemo, useState } from 'react';
import { Droplets, FileSpreadsheet, FileText, Plus, Save, Send, Trash2, Zap } from 'lucide-react';
import {
  SITE_POWER_DEFAULTS,
  SITE_POWER_KIND_LABELS,
  SITE_POWER_KINDS,
  SITE_POWER_SOURCE_LABELS,
  WATER_PIPE_DIAMETERS_MM,
  calculateSitePowerLoads,
  calculateSiteWaterDemand,
  type SitePowerKind,
  type SitePowerSourceKind,
} from '../../core/field/sitePlan';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');
const uid = () => crypto.randomUUID();

interface PowerRow {
  id: string;
  name: string;
  kind: SitePowerKind;
  ratedKW: string;
  demandFactor: string;
  cosPhi: string;
}

interface WaterRow {
  id: string;
  name: string;
  shiftLiters: string;
}

const DEFAULT_POWER_ROWS: PowerRow[] = [
  { id: 'pv-crane', name: 'Башенный кран', kind: 'power', ratedKW: '45', demandFactor: String(SITE_POWER_DEFAULTS.power.demandFactor), cosPhi: String(SITE_POWER_DEFAULTS.power.cosPhi) },
  { id: 'pv-weld', name: 'Сварочный трансформатор', kind: 'technological', ratedKW: '25', demandFactor: String(SITE_POWER_DEFAULTS.technological.demandFactor), cosPhi: String(SITE_POWER_DEFAULTS.technological.cosPhi) },
  { id: 'pv-light', name: 'Прожекторы и освещение', kind: 'lighting', ratedKW: '8', demandFactor: String(SITE_POWER_DEFAULTS.lighting.demandFactor), cosPhi: String(SITE_POWER_DEFAULTS.lighting.cosPhi) },
];

const DEFAULT_WATER_ROWS: WaterRow[] = [
  { id: 'pv-concrete', name: 'Полив бетона и уход', shiftLiters: '2500' },
  { id: 'pv-wash', name: 'Промывка и заправка техники', shiftLiters: '800' },
];

/** Экран «Стройгенплан»: электро- и водоснабжение стройплощадки (ПОС / ППР). */
export function SitePlanWorkspace({
  projectId,
  elementId,
  projectName,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  projectName?: string;
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sub, setSub] = useState<'power' | 'water'>('power');
  const [saving, setSaving] = useState(false);

  // Электроснабжение
  const [sourceKind, setSourceKind] = useState<SitePowerSourceKind>('transformer');
  const [reserveFactor, setReserveFactor] = useState('1.1');
  const [powerRows, setPowerRows] = useState<PowerRow[]>(DEFAULT_POWER_ROWS);

  // Водоснабжение
  const [waterRows, setWaterRows] = useState<WaterRow[]>(DEFAULT_WATER_ROWS);
  const [workers, setWorkers] = useState('30');
  const [householdNorm, setHouseholdNorm] = useState('25');
  const [demandFactor, setDemandFactor] = useState('1.5');
  const [fireFlow, setFireFlow] = useState('10');
  const [shiftHours, setShiftHours] = useState('8');
  const [waterVelocity, setWaterVelocity] = useState('1.5');

  const power = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSitePowerLoads({
          consumers: powerRows.map(r => ({
            id: r.id, name: r.name, kind: r.kind,
            ratedPowerKW: parseNum(r.ratedKW), demandFactor: parseNum(r.demandFactor), cosPhi: parseNum(r.cosPhi),
          })),
          sourceKind,
          reserveFactor: parseNum(reserveFactor),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры электроснабжения.' };
    }
  }, [powerRows, sourceKind, reserveFactor]);

  const water = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSiteWaterDemand({
          production: waterRows.map(r => ({ id: r.id, name: r.name, shiftLiters: parseNum(r.shiftLiters) })),
          workers: parseNum(workers),
          householdNormLPerPerson: parseNum(householdNorm),
          demandFactor: parseNum(demandFactor),
          fireFlowLPerSec: parseNum(fireFlow),
          shiftHours: parseNum(shiftHours),
          velocityMS: parseNum(waterVelocity),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры водоснабжения.' };
    }
  }, [waterRows, workers, householdNorm, demandFactor, fireFlow, shiftHours, waterVelocity]);

  const patchPowerRow = (id: string, patch: Partial<PowerRow>) => {
    setPowerRows(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };
  const addPowerRow = () => {
    const d = SITE_POWER_DEFAULTS.power;
    setPowerRows(rows => [...rows, { id: uid(), name: 'Новый потребитель', kind: 'power', ratedKW: '10', demandFactor: String(d.demandFactor), cosPhi: String(d.cosPhi) }]);
  };
  const removePowerRow = (id: string) => setPowerRows(rows => rows.filter(r => r.id !== id));

  const patchWaterRow = (id: string, patch: Partial<WaterRow>) => {
    setWaterRows(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  };
  const addWaterRow = () => setWaterRows(rows => [...rows, { id: uid(), name: 'Новый потребитель', shiftLiters: '500' }]);
  const removeWaterRow = (id: string) => setWaterRows(rows => rows.filter(r => r.id !== id));

  const buildRecord = async (projId: string) => {
    if (sub === 'power') {
      if (!power.ok) return null;
      const res = power.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'site-plan-power',
        title: `Электроснабжение стройплощадки · ${fmt(res.requiredKVA, 1)} кВА`,
        inputs: [
          { key: 'sourceKind', label: 'Источник электроснабжения', value: SITE_POWER_SOURCE_LABELS[res.sourceKind] },
          { key: 'reserveFactor', label: 'Коэффициент запаса (сети и пуск)', value: res.reserveFactor },
          ...powerRows.map(r => ({ key: `p-${r.id}`, label: `${r.name.trim() || 'Потребитель'} (кВт · k_с · cosφ)`, value: `${r.ratedKW} · ${r.demandFactor} · ${r.cosPhi}` })),
        ],
        results: [
          { key: 'totalRated', label: 'Установленная мощность ΣP_уст', value: res.totalRatedKW, unitId: 'кВт', precision: 1 },
          { key: 'totalActive', label: 'Расчётная активная мощность ΣP', value: res.totalActiveKW, unitId: 'кВт', precision: 1 },
          { key: 'totalReactive', label: 'Расчётная реактивная мощность ΣQ', value: res.totalReactiveKvar, unitId: 'квар', precision: 1 },
          { key: 'totalFull', label: 'Полная расчётная мощность S', value: res.totalFullKVA, unitId: 'кВА', precision: 1 },
          { key: 'cosPhi', label: 'Средневзвешенный cosφ', value: res.averageCosPhi, precision: 3 },
          { key: 'required', label: 'Требуемая мощность источника S_тр', value: res.requiredKVA, unitId: 'кВА', precision: 1 },
          { key: 'selected', label: res.sourceKind === 'generator' ? 'Принятый дизель-генератор' : 'Принятый трансформатор (КТП)', value: res.selectedKVA, unitId: 'кВА', precision: 0 },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (!water.ok) return null;
    const res = water.res;
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: 'site-plan-water',
      title: `Временное водоснабжение стройплощадки · ${fmt(res.totalFlowLPerSec, 2)} л/с`,
      inputs: [
        { key: 'workers', label: 'Численность работающих в смену', value: parseNum(workers) },
        { key: 'householdNorm', label: 'Норма хозяйственно-бытовых нужд, л/чел·смену', value: parseNum(householdNorm) },
        { key: 'demandFactor', label: 'Коэффициент неравномерности', value: res.demandFactor },
        { key: 'fireFlow', label: 'Расход на пожаротушение, л/с', value: res.fireFlowLPerSec },
        { key: 'shiftHours', label: 'Продолжительность смены, ч', value: res.shiftHours },
        { key: 'velocity', label: 'Расчётная скорость воды, м/с', value: res.velocityMS },
        ...waterRows.map(r => ({ key: `w-${r.id}`, label: `${r.name.trim() || 'Потребитель'} · расход в смену, л`, value: r.shiftLiters })),
      ],
      results: [
        { key: 'qProd', label: 'Производственные нужды Q_пр', value: res.productionFlowLPerSec, unitId: 'л/с', precision: 3 },
        { key: 'qHouse', label: 'Хозяйственно-бытовые нужды Q_хоз', value: res.householdFlowLPerSec, unitId: 'л/с', precision: 3 },
        { key: 'qFire', label: 'Противопожарные нужды Q_пож', value: res.fireFlowLPerSec, unitId: 'л/с', precision: 1 },
        { key: 'qTotal', label: 'Полный расход воды Q', value: res.totalFlowLPerSec, unitId: 'л/с', precision: 3 },
        { key: 'dDesign', label: 'Расчётный диаметр ввода', value: res.designDiameterMm, unitId: 'мм', precision: 1 },
        { key: 'dAdopted', label: 'Принятый диаметр ввода', value: res.adoptedDiameterMm, unitId: 'мм', precision: 0 },
        { key: 'vAdopted', label: 'Скорость воды в принятом диаметре', value: res.adoptedVelocityMS, unitId: 'м/с', precision: 2 },
        { key: 'vPasses', label: 'Скорость воды в пределах 2,0 м/с', value: res.velocityPasses },
      ],
      steps: res.steps,
      warnings: res.warnings,
    });
  };

  const saveCalc = async () => {
    if (!projectId) { onNotify('Выберите проект для сохранения снимка.'); return; }
    const rec = await buildRecord(projectId);
    if (!rec) return;
    setSaving(true);
    try {
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт стройгенплана сохранён в журнал «Расчёты».');
    } finally {
      setSaving(false);
    }
  };

  const exportCalc = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, projectName ?? 'Стройгенплан', [rec.revision])
      : buildCalculationXlsx(rec.task, projectName ?? 'Стройгенплан', [rec.revision]);
    const fileName = `${rec.task.moduleId}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: { projectName: projectName ?? 'Стройгенпланировочный расчёт' },
      onNotify,
    });
  };

  const stepsBlock = (res: { steps: Array<{ stepTitle: string; formula: string; substitution?: string; result: string; clauseRef?: string }> }) => (
    <div className="table-wrap" style={{ marginTop: 12 }}>
      <table className="data-table">
        <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
        <tbody>
          {res.steps.map((s, idx) => (
            <tr key={idx}>
              <td>{s.stepTitle}</td>
              <td><code>{s.formula}</code>{s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td>
              <td><b>{s.result}</b></td>
              <td>{s.clauseRef ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СТРОЙГЕНПЛАН · ПОС / ППР</span>
            <h3>Временное электро- и водоснабжение стройплощадки</h3>
            <p className="muted-copy">
              Потребители вводятся строками — добавляйте и удаляйте их; расчёт даёт мощность источника и диаметр вводной трубы.
            </p>
          </div>
        </div>

        <div className="field-tab-bar" style={{ marginTop: 10 }}>
          <button className={`field-tab-btn ${sub === 'power' ? 'active' : ''}`} onClick={() => setSub('power')}><Zap size={15} /> Электроснабжение</button>
          <button className={`field-tab-btn ${sub === 'water' ? 'active' : ''}`} onClick={() => setSub('water')}><Droplets size={15} /> Водоснабжение</button>
        </div>

        {sub === 'power' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Источник электроснабжения
                <select value={sourceKind} onChange={e => setSourceKind(e.target.value as SitePowerSourceKind)}>
                  {(Object.keys(SITE_POWER_SOURCE_LABELS) as SitePowerSourceKind[]).map(k => (
                    <option key={k} value={k}>{SITE_POWER_SOURCE_LABELS[k]}</option>
                  ))}
                </select>
              </label>
              <label>Коэффициент запаса (сети и пуск)<input inputMode="decimal" value={reserveFactor} onChange={e => setReserveFactor(e.target.value)} /></label>
            </div>

            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead>
                  <tr><th>Потребитель</th><th>Вид</th><th>P_уст, кВт</th><th>k_с</th><th>cosφ</th><th /></tr>
                </thead>
                <tbody>
                  {powerRows.map(row => (
                    <tr key={row.id}>
                      <td><input style={{ minWidth: 140 }} aria-label="Наименование потребителя" value={row.name} onChange={e => patchPowerRow(row.id, { name: e.target.value })} /></td>
                      <td>
                        <select
                          aria-label="Вид потребителя"
                          value={row.kind}
                          onChange={e => {
                            const kind = e.target.value as SitePowerKind;
                            const d = SITE_POWER_DEFAULTS[kind];
                            patchPowerRow(row.id, { kind, demandFactor: String(d.demandFactor), cosPhi: String(d.cosPhi) });
                          }}
                        >
                          {SITE_POWER_KINDS.map(k => <option key={k} value={k}>{SITE_POWER_KIND_LABELS[k]}</option>)}
                        </select>
                      </td>
                      <td><input inputMode="decimal" style={{ width: 78 }} aria-label="Установленная мощность, кВт" value={row.ratedKW} onChange={e => patchPowerRow(row.id, { ratedKW: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="Коэффициент спроса" value={row.demandFactor} onChange={e => patchPowerRow(row.id, { demandFactor: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="cosφ" value={row.cosPhi} onChange={e => patchPowerRow(row.id, { cosPhi: e.target.value })} /></td>
                      <td>
                        <button type="button" className="secondary-button compact-button" onClick={() => removePowerRow(row.id)} aria-label={`Удалить ${row.name}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addPowerRow}><Plus size={15} /> Добавить потребителя</button>
            </div>

            {!power.ok ? (
              <div className="project-form-errors" role="alert" style={{ marginTop: 12 }}><p>{power.error}</p></div>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Расчётная активная мощность ΣP</span><b>{fmt(power.res.totalActiveKW, 1)} кВт</b><small>Установленная: {fmt(power.res.totalRatedKW, 1)} кВт</small></div>
                  <div className="metric-card"><span>Полная расчётная мощность S</span><b>{fmt(power.res.totalFullKVA, 1)} кВА</b><small>ΣQ = {fmt(power.res.totalReactiveKvar, 1)} квар · cosφср = {fmt(power.res.averageCosPhi, 2)}</small></div>
                  <div className="metric-card"><span>Требуемая мощность источника</span><b>{fmt(power.res.requiredKVA, 1)} кВА</b><small>Запас ×{fmt(power.res.reserveFactor, 2)}</small></div>
                  <div className="metric-card"><span>{power.res.sourceKind === 'generator' ? 'Дизель-генератор' : 'Трансформатор (КТП)'}</span><b>{fmt(power.res.selectedKVA, 0)} кВА</b><small>Запас {fmt(power.res.reservePercent, 0)} % · ряд {power.res.ratingsKVA[0]}…{power.res.ratingsKVA[power.res.ratingsKVA.length - 1]} кВА</small></div>
                </div>
                {stepsBlock(power.res)}
                {power.res.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {power.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Численность работающих в смену, чел<input inputMode="decimal" value={workers} onChange={e => setWorkers(e.target.value)} /></label>
              <label>Норма хозяйственно-бытовых нужд, л/чел·смену<input inputMode="decimal" value={householdNorm} onChange={e => setHouseholdNorm(e.target.value)} /></label>
              <label>Коэффициент неравномерности k_н<input inputMode="decimal" value={demandFactor} onChange={e => setDemandFactor(e.target.value)} /></label>
              <label>Расход на пожаротушение, л/с<input inputMode="decimal" value={fireFlow} onChange={e => setFireFlow(e.target.value)} /></label>
              <label>Продолжительность смены, ч<input inputMode="decimal" value={shiftHours} onChange={e => setShiftHours(e.target.value)} /></label>
              <label>Расчётная скорость воды, м/с<input inputMode="decimal" value={waterVelocity} onChange={e => setWaterVelocity(e.target.value)} /></label>
            </div>

            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead>
                  <tr><th>Производственный потребитель</th><th>Расход в смену, л</th><th /></tr>
                </thead>
                <tbody>
                  {waterRows.map(row => (
                    <tr key={row.id}>
                      <td><input style={{ minWidth: 160 }} aria-label="Наименование потребителя воды" value={row.name} onChange={e => patchWaterRow(row.id, { name: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 96 }} aria-label="Расход в смену, л" value={row.shiftLiters} onChange={e => patchWaterRow(row.id, { shiftLiters: e.target.value })} /></td>
                      <td>
                        <button type="button" className="secondary-button compact-button" onClick={() => removeWaterRow(row.id)} aria-label={`Удалить ${row.name}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addWaterRow}><Plus size={15} /> Добавить потребителя</button>
            </div>

            {!water.ok ? (
              <div className="project-form-errors" role="alert" style={{ marginTop: 12 }}><p>{water.error}</p></div>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Полный расход воды Q</span><b>{fmt(water.res.totalFlowLPerSec, 2)} л/с</b><small>Q_пр {fmt(water.res.productionFlowLPerSec, 2)} · Q_хоз {fmt(water.res.householdFlowLPerSec, 2)} · Q_пож {fmt(water.res.fireFlowLPerSec, 1)} л/с</small></div>
                  <div className="metric-card"><span>Расчётный диаметр ввода</span><b>{fmt(water.res.designDiameterMm, 1)} мм</b><small>При скорости {fmt(water.res.velocityMS, 2)} м/с</small></div>
                  <div className="metric-card"><span>Принятый диаметр</span><b>Ø{fmt(water.res.adoptedDiameterMm, 0)} мм</b><small>Ряд: {WATER_PIPE_DIAMETERS_MM[0]}…{WATER_PIPE_DIAMETERS_MM[WATER_PIPE_DIAMETERS_MM.length - 1]} мм</small></div>
                  <div className="metric-card"><span>Скорость воды в трубе</span><b>{fmt(water.res.adoptedVelocityMS, 2)} м/с</b><small>{water.res.velocityPasses ? 'в пределах 2,0 м/с' : 'выше 2,0 м/с'}</small></div>
                </div>
                {stepsBlock(water.res)}
                {water.res.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {water.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </section>

      <div className="section-actions" style={{ marginTop: 14 }}>
        <button className="secondary-button" disabled={sub === 'power' ? !power.ok : !water.ok} onClick={() => void exportCalc('docx', false)}>
          <FileText size={15} /> Word
        </button>
        <button className="secondary-button" disabled={sub === 'power' ? !power.ok : !water.ok} onClick={() => void exportCalc('xlsx', false)}>
          <FileSpreadsheet size={15} /> Excel
        </button>
        <button className="secondary-button" disabled={sub === 'power' ? !power.ok : !water.ok} onClick={() => void exportReport('docx')}>
          <FileText size={15} /> Отчёт
        </button>
        <button className="secondary-button" disabled={sub === 'power' ? !power.ok : !water.ok} onClick={() => void exportReport('pdf')}>
          <FileText size={15} /> Отчёт PDF
        </button>
        <button className="secondary-button" disabled={sub === 'power' ? !power.ok : !water.ok} onClick={() => void exportCalc('docx', true)}>
          <Send size={15} /> На ноутбук
        </button>
        <button className="primary-button" disabled={saving || (sub === 'power' ? !power.ok : !water.ok)} onClick={() => void saveCalc()}>
          <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
        </button>
      </div>
    </>
  );
}
