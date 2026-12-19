import { useMemo, useState } from 'react';
import { Grid, Plus, Save, Trash2 } from 'lucide-react';
import {
  calculateSheetNesting2D,
  SHEET_STOCK_PRESETS,
  type NestingPartRequest,
} from '../../core/field/sheetNesting2d';
import type { WorkVolumeItem } from '../../core/pto/model';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

const PART_COLORS = ['#2563eb', '#059669', '#d97706', '#7c3aed', '#0891b2', '#dc2626', '#4f46e5'];

export function SheetNesting2dWorkspace({
  projectId,
  elementId,
  onNotify,
}: {
  projectId: string;
  elementId?: string;
  onNotify: (msg: string) => void;
}) {
  const [presetId, setPresetId] = useState<string>('plywood-2440');
  const [sheetW, setSheetW] = useState('2440');
  const [sheetH, setSheetH] = useState('1220');
  const [kerfMm, setKerfMm] = useState('4');
  const [marginMm, setMarginMm] = useState('5');
  const [allowRotate, setAllowRotate] = useState(true);

  const [parts, setParts] = useState<NestingPartRequest[]>([
    { id: 'pt-1', label: 'Щит С-1', widthMm: 1200, heightMm: 600, quantity: 6 },
    { id: 'pt-2', label: 'Добор Д-2', widthMm: 900, heightMm: 450, quantity: 8 },
    { id: 'pt-3', label: 'Заглушка З-3', widthMm: 400, heightMm: 300, quantity: 10 },
  ]);
  const [newLabel, setNewLabel] = useState('Деталь П-4');
  const [newW, setNewW] = useState('800');
  const [newH, setNewH] = useState('500');
  const [newQty, setNewQty] = useState('4');
  const [sendingVor, setSendingVor] = useState(false);

  const handlePreset = (id: string) => {
    setPresetId(id);
    const found = SHEET_STOCK_PRESETS.find(p => p.id === id);
    if (found) {
      setSheetW(String(found.widthMm));
      setSheetH(String(found.heightMm));
    }
  };

  const addPart = () => {
    const w = parseNum(newW);
    const h = parseNum(newH);
    const q = Math.round(parseNum(newQty));
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0 || q < 1) {
      onNotify('Введите корректные размеры (мм) и количество деталей.');
      return;
    }
    setParts(prev => [...prev, { id: `pt-${Date.now()}`, label: newLabel.trim() || `Деталь ${prev.length + 1}`, widthMm: w, heightMm: h, quantity: q }]);
  };

  const nesting = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSheetNesting2D({
          sheetWidthMm: parseNum(sheetW),
          sheetHeightMm: parseNum(sheetH),
          edgeMarginMm: parseNum(marginMm || '0'),
          kerfMm: parseNum(kerfMm || '0'),
          allowRotate,
          parts,
        }),
      };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Ошибка 2D-раскроя.' };
    }
  }, [sheetW, sheetH, marginMm, kerfMm, allowRotate, parts]);

  const sendToVor = async () => {
    if (!projectId || !nesting.ok) return;
    setSendingVor(true);
    try {
      const existing = await ptoRepository.listWorkItems(projectId);
      const nowIso = new Date().toISOString();
      const presetName = SHEET_STOCK_PRESETS.find(p => p.id === presetId)?.label ?? `Лист ${sheetW}×${sheetH} мм`;
      const row: WorkVolumeItem = {
        id: crypto.randomUUID(),
        projectId,
        elementId: elementId || null,
        code: `РАСКР2D-${existing.length + 1}`,
        name: `Листовой материал (2D-раскрой): ${presetName}`,
        unitLabel: 'шт',
        plannedQuantity: nesting.res.sheetsNeeded,
        completedQuantity: 0,
        normativeMaterialQty: Number(nesting.res.totalGrossSheetAreaM2.toFixed(2)),
        actualMaterialQty: 0,
        unitRateCost: null,
        sourceSolidId: null,
        sourceSolidRevision: null,
        note: `Деталей ${nesting.res.totalRequestedParts} шт (чисто ${nesting.res.totalNetAreaM2.toFixed(2)} м², КИМ ${nesting.res.overallUtilizationPct.toFixed(1)}%)`,
        createdAt: nowIso,
        updatedAt: nowIso,
        revision: 1,
      };
      await ptoRepository.saveWorkItem(row);
      onNotify(`В ВОР передано: ${nesting.res.sheetsNeeded} листов (${presetName}).`);
    } finally {
      setSendingVor(false);
    }
  };

  const partColorMap = useMemo(() => {
    const map = new Map<string, string>();
    parts.forEach((p, idx) => map.set(p.id, PART_COLORS[idx % PART_COLORS.length]));
    return map;
  }, [parts]);

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">2D-РАСКРОЙ ЛИСТОВЫХ И ФАСАДНЫХ МАТЕРИАЛОВ</span>
          <h3>Оптимальный раскрой фанеры опалубки, профлиста, ГКЛ и сэндвич-панелей</h3>
        </div>
        <Grid size={18} />
      </div>

      <div className="form-grid" style={{ marginTop: 10 }}>
        <label className="form-wide">Формат листа / панели
          <select value={presetId} onChange={e => handlePreset(e.target.value)}>
            {SHEET_STOCK_PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            <option value="custom">Свой формат листа</option>
          </select>
        </label>
        <label>Длина листа, мм<input inputMode="numeric" value={sheetW} onChange={e => { setPresetId('custom'); setSheetW(e.target.value); }} /></label>
        <label>Ширина листа, мм<input inputMode="numeric" value={sheetH} onChange={e => { setPresetId('custom'); setSheetH(e.target.value); }} /></label>
        <label>Ширина реза (пропил), мм<input inputMode="decimal" value={kerfMm} onChange={e => setKerfMm(e.target.value)} /></label>
        <label>Отступ от кромки, мм<input inputMode="decimal" value={marginMm} onChange={e => setMarginMm(e.target.value)} /></label>
        <label className="checkbox-inline"><input type="checkbox" checked={allowRotate} onChange={e => setAllowRotate(e.target.checked)} /> Разрешить поворот деталей на 90°</label>
      </div>

      <div className="thermal-search-box" style={{ marginTop: 10 }}>
        <span className="kicker">СПЕЦИФИКАЦИЯ ДЕТАЛЕЙ</span>
        <div className="form-grid" style={{ marginTop: 6 }}>
          <label>Марка детали<input value={newLabel} onChange={e => setNewLabel(e.target.value)} /></label>
          <label>Длина, мм<input inputMode="numeric" value={newW} onChange={e => setNewW(e.target.value)} /></label>
          <label>Ширина, мм<input inputMode="numeric" value={newH} onChange={e => setNewH(e.target.value)} /></label>
          <label>Количество, шт<input inputMode="numeric" value={newQty} onChange={e => setNewQty(e.target.value)} /></label>
        </div>
        <div className="section-actions" style={{ marginTop: 6 }}>
          <button type="button" className="secondary-button compact-button" onClick={addPart}><Plus size={14} /> Добавить деталь</button>
        </div>
        <div className="table-wrap" style={{ marginTop: 8 }}>
          <table className="data-table">
            <thead><tr><th>Марка</th><th>Размеры (мм)</th><th>Кол-во</th><th></th></tr></thead>
            <tbody>
              {parts.map((p, idx) => (
                <tr key={p.id}>
                  <td><span className="swatch-dot" style={{ background: PART_COLORS[idx % PART_COLORS.length], display: 'inline-block', width: 10, height: 10, borderRadius: 2, marginRight: 6 }} /><b>{p.label}</b></td>
                  <td>{p.widthMm} × {p.heightMm}</td>
                  <td>{p.quantity} шт</td>
                  <td><button type="button" className="icon-button" onClick={() => setParts(prev => prev.filter(x => x.id !== p.id))} aria-label="Удалить деталь"><Trash2 size={14} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {!nesting.ok ? (
        <div className="project-form-errors" style={{ marginTop: 12 }}><p>{nesting.error}</p></div>
      ) : (
        <>
          <div className="metric-grid" style={{ marginTop: 12 }}>
            <div className="metric-card"><span>Листов к заказу</span><b>{nesting.res.sheetsNeeded} шт</b><small>Формат {nesting.res.sheetWidthMm}×{nesting.res.sheetHeightMm} мм</small></div>
            <div className="metric-card"><span>Полезная площадь деталей</span><b>{fmt(nesting.res.totalNetAreaM2, 2)} м²</b><small>{nesting.res.totalRequestedParts} деталей</small></div>
            <div className="metric-card"><span>Общая площадь листов</span><b>{fmt(nesting.res.totalGrossSheetAreaM2, 2)} м²</b><small>1 лист = {fmt(nesting.res.sheetGrossAreaM2, 2)} м²</small></div>
            <div className="metric-card"><span>Выход материала (КИМ)</span><b>{fmt(nesting.res.overallUtilizationPct, 1)}%</b><small>Отходы: {fmt(nesting.res.wastePercent, 1)}%</small></div>
          </div>

          {nesting.res.warnings.length > 0 && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              {nesting.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
            </div>
          )}

          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button compact-button" disabled={!projectId || sendingVor} onClick={() => void sendToVor()}>
              <Save size={14} /> {sendingVor ? 'Передача…' : `Передать ${nesting.res.sheetsNeeded} лист. в ВОР / ПТО`}
            </button>
          </div>

          <div className="nesting-sheets-grid" style={{ marginTop: 12 }}>
            {nesting.res.layouts.map(layout => (
              <div key={layout.sheetIndex} className="surface-card" style={{ padding: 10 }}>
                <div className="field-inline-head" style={{ marginBottom: 6 }}>
                  <b>Лист № {layout.sheetIndex}</b>
                  <span className="pill-tag">КИМ {layout.utilizationPct.toFixed(1)}% · {layout.parts.length} дет.</span>
                </div>
                <svg
                  viewBox={`0 0 ${nesting.res.sheetWidthMm} ${nesting.res.sheetHeightMm}`}
                  style={{ width: '100%', height: 'auto', maxHeight: 220, background: 'rgba(148,163,184,0.12)', border: '1px solid rgba(148,163,184,0.45)', borderRadius: 6 }}
                >
                  {layout.parts.map((pt, i) => {
                    const fill = partColorMap.get(pt.partId) ?? '#2563eb';
                    const fontSize = Math.max(36, Math.min(pt.widthMm, pt.heightMm) * 0.22);
                    return (
                      <g key={`${pt.partId}-${i}`}>
                        <rect
                          x={pt.xMm}
                          y={pt.yMm}
                          width={pt.widthMm}
                          height={pt.heightMm}
                          fill={fill}
                          fillOpacity={0.78}
                          stroke="#ffffff"
                          strokeWidth={Math.max(4, nesting.res.sheetWidthMm * 0.0025)}
                        />
                        <text
                          x={pt.xMm + pt.widthMm / 2}
                          y={pt.yMm + pt.heightMm / 2}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fill="#ffffff"
                          fontSize={fontSize}
                          fontWeight="700"
                        >
                          {pt.label}{pt.rotated ? ' ↻' : ''}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
