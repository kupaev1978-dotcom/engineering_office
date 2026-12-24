import { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Plus, Save, Scissors, Send, Trash2 } from 'lucide-react';
import { REBAR_DIAMETERS_MM, type RebarDiameterMm, type RebarGradeId } from '../../core/field/rebar';
import {
  calculateMeshOrCageSpec,
  calculateRebarCutLengthMm,
  evaluateRebarSchedule,
  exportRebarBbsDocx,
  exportRebarBbsXlsx,
  optimizeBarCutting,
  REBAR_SHAPE_CATALOG,
  type RebarScheduleInput,
  type RebarShapeCode,
} from '../../core/field/rebarSchedule';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

function renderShapeSvg(shape: RebarShapeCode, a: number, b: number, c: number, d: number) {
  const stroke = '#38bdf8';
  let path = 'M 40,85 L 260,85';
  let labels: Array<{ x: number; y: number; text: string }> = [{ x: 150, y: 74, text: `A=${a}` }];

  if (shape === 'l-shape') {
    path = 'M 45,35 L 45,105 L 255,105';
    labels = [
      { x: 150, y: 95, text: `A=${a}` },
      { x: 64, y: 70, text: `B=${b}` },
    ];
  } else if (shape === 'u-shape') {
    path = 'M 55,35 L 55,105 L 245,105 L 245,35';
    labels = [
      { x: 150, y: 95, text: `A=${a}` },
      { x: 75, y: 70, text: `B=${b}` },
    ];
  } else if (shape === 'stirrup') {
    path = 'M 75,45 L 90,28 L 225,28 L 225,112 L 75,112 L 75,28 L 98,52';
    labels = [
      { x: 150, y: 20, text: `A=${a}` },
      { x: 245, y: 72, text: `B=${b}` },
      { x: 105, y: 60, text: `C=${c}` },
    ];
  } else if (shape === 'chair') {
    path = 'M 30,105 L 80,105 L 95,35 L 205,35 L 220,105 L 270,105';
    labels = [
      { x: 150, y: 25, text: `A=${a}` },
      { x: 112, y: 75, text: `B=${b}` },
      { x: 52, y: 96, text: `C=${c}` },
    ];
  } else if (shape === 'crank') {
    path = 'M 35,95 L 110,95 L 170,45 L 265,45';
    labels = [
      { x: 72, y: 86, text: `A=${a}` },
      { x: 215, y: 36, text: `B=${b}` },
      { x: 145, y: 115, text: `C=${c}, D=${d}` },
    ];
  }

  return (
    <svg viewBox="0 0 300 135" className="structural-svg" style={{ maxHeight: 160 }} role="img" aria-label="Схема гиба арматурного стержня">
      <path d={path} fill="none" stroke={stroke} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
      {labels.map((l, idx) => (
        <text key={idx} x={l.x} y={l.y} textAnchor="middle" fontSize="11.5" fontWeight="600" fill="currentColor">
          {l.text}
        </text>
      ))}
    </svg>
  );
}

export function RebarProWorkspace({
  projectId,
  projectName,
  elementId,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  projectName: string;
  elementId?: string;
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [items, setItems] = useState<RebarScheduleInput[]>([
    {
      id: 'init-1',
      mark: 'Поз. 1',
      shape: 'u-shape',
      diameterMm: 12,
      grade: 'A500C',
      dimAMm: 220,
      dimBMm: 450,
      dimCMm: 0,
      dimDMm: 0,
      count: 24,
      deductBendAllowance: true,
    },
  ]);

  const [mark, setMark] = useState('Поз. 2');
  const [shape, setShape] = useState<RebarShapeCode>('stirrup');
  const [diameterMm, setDiameterMm] = useState<RebarDiameterMm>(8);
  const [grade, setGrade] = useState<RebarGradeId | 'A240'>('A240');
  const [dimA, setDimA] = useState('220');
  const [dimB, setDimB] = useState('420');
  const [dimC, setDimC] = useState('90');
  const [dimD, setDimD] = useState('120');
  const [count, setCount] = useState('40');
  const [deductBend, setDeductBend] = useState(true);
  const [stockLenMm, setStockLenMm] = useState('11700');
  const [kerfMm, setKerfMm] = useState('4');
  const [saving, setSaving] = useState(false);

  // Welded mesh (GOST 23279) / Spatial cage generator
  const [assyKind, setAssyKind] = useState<'mesh' | 'cage'>('mesh');
  const [assyPrefix, setAssyPrefix] = useState('С1');
  const [assyLenMm, setAssyLenMm] = useState('6000');
  const [assyWidMm, setAssyWidMm] = useState('2000');
  const [assyHgtMm, setAssyHgtMm] = useState('400');
  const [assyLongDia, setAssyLongDia] = useState<RebarDiameterMm>(12);
  const [assyLongStepOrCnt, setAssyLongStepOrCnt] = useState('200');
  const [assyTransDia, setAssyTransDia] = useState<RebarDiameterMm>(8);
  const [assyTransStep, setAssyTransStep] = useState('200');
  const [assyQty, setAssyQty] = useState('4');

  const assySpec = useMemo(() => {
    try {
      return calculateMeshOrCageSpec({
        kind: assyKind,
        lengthMm: Number(assyLenMm),
        widthMm: Number(assyWidMm),
        heightMm: Number(assyHgtMm),
        longDiaMm: assyLongDia,
        longStepOrCount: Number(assyLongStepOrCnt),
        transDiaMm: assyTransDia,
        transStepMm: Number(assyTransStep),
        quantity: Number(assyQty),
        markPrefix: assyPrefix.trim() || 'К1',
      });
    } catch { return null; }
  }, [assyKind, assyLenMm, assyWidMm, assyHgtMm, assyLongDia, assyLongStepOrCnt, assyTransDia, assyTransStep, assyQty, assyPrefix]);

  const shapeMeta = REBAR_SHAPE_CATALOG.find(s => s.code === shape) ?? REBAR_SHAPE_CATALOG[0];

  const previewLength = useMemo(() => {
    try {
      return calculateRebarCutLengthMm({
        id: 'preview',
        mark,
        shape,
        diameterMm,
        grade,
        dimAMm: Number(dimA.replace(',', '.')),
        dimBMm: Number(dimB.replace(',', '.')),
        dimCMm: Number(dimC.replace(',', '.')),
        dimDMm: Number(dimD.replace(',', '.')),
        count: 1,
        deductBendAllowance: deductBend,
      });
    } catch {
      return null;
    }
  }, [mark, shape, diameterMm, grade, dimA, dimB, dimC, dimD, deductBend]);

  const addItem = () => {
    try {
      const candidate: RebarScheduleInput = {
        id: crypto.randomUUID(),
        mark: mark.trim() || `Поз. ${items.length + 1}`,
        shape,
        diameterMm,
        grade,
        dimAMm: Number(dimA.replace(',', '.')),
        dimBMm: Number(dimB.replace(',', '.')),
        dimCMm: Number(dimC.replace(',', '.')),
        dimDMm: Number(dimD.replace(',', '.')),
        count: Math.round(Number(count.replace(',', '.'))),
        deductBendAllowance: deductBend,
      };
      calculateRebarCutLengthMm(candidate);
      setItems(old => [...old, candidate]);
      setMark(`Поз. ${items.length + 2}`);
      onNotify(`Добавлена позиция ${candidate.mark}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Проверьте размеры детали.');
    }
  };

  const evaluated = useMemo(() => evaluateRebarSchedule(items), [items]);
  const cuttingPlans = useMemo(() => {
    try {
      return optimizeBarCutting(evaluated.rows, Number(stockLenMm.replace(',', '.')), Number(kerfMm.replace(',', '.')));
    } catch {
      return [];
    }
  }, [evaluated.rows, stockLenMm, kerfMm]);

  const exportBbs = async (format: 'docx' | 'xlsx', share: boolean) => {
    if (evaluated.rows.length === 0) return;
    const blob = format === 'docx'
      ? exportRebarBbsDocx(projectName, evaluated, cuttingPlans)
      : exportRebarBbsXlsx(projectName, evaluated, cuttingPlans);
    const fileName = `rebar-bbs-${new Date().toISOString().slice(0, 10)}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, 'Ведомость арматуры и раскрой');
    if (outcome === 'shared') onNotify(`Ведомость ${fileName} отправлена.`);
    else if (outcome === 'downloaded') onNotify(`Ведомость ${fileName} скачана.`);
  };

  const saveToCalcs = async () => {
    if (!projectId) { onNotify('Для сохранения снимка выберите или создайте проект.'); return; }
    setSaving(true);
    try {
      const rec = await createFieldCalculationRecord({
        projectId,
        elementId: elementId || null,
        moduleId: 'rebar-bbs',
        title: `Арматура PRO · ${evaluated.rows.length} поз. (${fmt(evaluated.grandTotalMassKg, 1)} кг)`,
        inputs: [
          { key: 'stockLen', label: 'Длина хлыста закупки', value: Number(stockLenMm), unitId: 'mm' },
          { key: 'posCount', label: 'Позиций в BBS', value: evaluated.rows.length },
        ],
        results: [
          { key: 'mass', label: 'Чистая масса арматуры', value: evaluated.grandTotalMassKg, unitId: 'kg', precision: 2 },
          { key: 'len', label: 'Суммарная длина деталей', value: evaluated.grandTotalLengthM, unitId: 'm', precision: 2 },
          { key: 'bars', label: 'Хлыстов к заказу', value: cuttingPlans.reduce((s, p) => s + p.totalBarsNeeded, 0) },
        ],
        steps: evaluated.byDiameter.map(d => {
          const cut = cuttingPlans.find(c => c.diameterMm === d.diameterMm && c.grade === d.grade);
          return {
            stepTitle: `Сталь Ø${d.diameterMm} ${d.grade}`,
            formula: 'L_сум = Σ(L_заг · n);  хлыстов = FirstFitDecreasing(L_хл)',
            substitution: `${d.pieceCount} дет., длина ${d.totalLengthM.toFixed(2)} м`,
            result: `${d.totalMassKg.toFixed(1)} кг (${cut?.totalBarsNeeded ?? 0} хл., отход ${cut?.wastePercent.toFixed(1) ?? 0}%)`,
          };
        }),
      });
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Ведомость деталей и раскрой сохранены в «Расчёты».');
    } finally { setSaving(false); }
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">АРМАТУРА PRO · ВИЗУАЛЬНЫЙ РЕДАКТОР И РАСКРОЙ</span>
          <h3>Ведомость деталей (BBS) и карты резки хлыстов</h3>
          <p className="muted-copy">Выберите типовую форму, задайте габариты в мм, получите длину заготовки, массу и оптимальный раскрой под хлысты 11.7 м.</p>
        </div>
        <Scissors size={19} />
      </div>

      <div className="section-editor-grid">
        <div className="section-editor-fields">
          <div className="form-grid">
            <label>Позиция<input value={mark} onChange={e => setMark(e.target.value)} /></label>
            <label>Форма стержня
              <select value={shape} onChange={e => setShape(e.target.value as RebarShapeCode)}>
                {REBAR_SHAPE_CATALOG.map(s => <option key={s.code} value={s.code}>{s.label}</option>)}
              </select>
            </label>
            <label>Диаметр, мм
              <select value={diameterMm} onChange={e => setDiameterMm(Number(e.target.value) as RebarDiameterMm)}>
                {REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d}</option>)}
              </select>
            </label>
            <label>Класс арматуры
              <select value={grade} onChange={e => setGrade(e.target.value as RebarGradeId | 'A240')}>
                <option value="A500C">A500C</option>
                <option value="A400">A400</option>
                <option value="A240">A240 (гладкая)</option>
              </select>
            </label>
            <label>{shapeMeta.dimLabels.a}<input inputMode="numeric" value={dimA} onChange={e => setDimA(e.target.value)} /></label>
            {shapeMeta.dimLabels.b && <label>{shapeMeta.dimLabels.b}<input inputMode="numeric" value={dimB} onChange={e => setDimB(e.target.value)} /></label>}
            {shapeMeta.dimLabels.c && <label>{shapeMeta.dimLabels.c}<input inputMode="numeric" value={dimC} onChange={e => setDimC(e.target.value)} /></label>}
            {shapeMeta.dimLabels.d && <label>{shapeMeta.dimLabels.d}<input inputMode="numeric" value={dimD} onChange={e => setDimD(e.target.value)} /></label>}
            <label>Количество, шт<input inputMode="numeric" value={count} onChange={e => setCount(e.target.value)} /></label>
            <label className="snap-toggle" style={{ alignSelf: 'end' }}>
              <input type="checkbox" checked={deductBend} onChange={e => setDeductBend(e.target.checked)} /> Учёт поправки на гиб (1.7d)
            </label>
          </div>
          <div className="section-actions" style={{ marginTop: 12 }}>
            <button className="primary-button" onClick={addItem}><Plus size={16} /> Добавить в ведомость</button>
            {previewLength !== null && <span className="status-pill verified">Заготовка: {previewLength} мм</span>}
          </div>
        </div>

        <div className="structural-diagram-card" style={{ marginTop: 0 }}>
          <div className="structural-diagram-bar"><span>Эскиз детали · {shapeMeta.label}</span></div>
          {renderShapeSvg(
            shape,
            Number(dimA) || 0,
            Number(dimB) || 0,
            Number(dimC) || 0,
            Number(dimD) || 0,
          )}
        </div>
      </div>

      <div className="info-banner" style={{ marginTop: 18 }}>
        <b>Генератор сварных сеток (ГОСТ 23279) и пространственных каркасов (п. 3.3)</b>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label>Тип изделия<select value={assyKind} onChange={e => { const v = e.target.value as 'mesh' | 'cage'; setAssyKind(v); setAssyLongStepOrCnt(v === 'mesh' ? '200' : '6'); setAssyPrefix(v === 'mesh' ? 'С1' : 'КП1'); }}><option value="mesh">Сварная сетка</option><option value="cage">Пространственный каркас</option></select></label>
          <label>Марка<input value={assyPrefix} onChange={e => setAssyPrefix(e.target.value)} /></label>
          <label>Длина L, мм<input inputMode="numeric" value={assyLenMm} onChange={e => setAssyLenMm(e.target.value)} /></label>
          <label>Ширина B, мм<input inputMode="numeric" value={assyWidMm} onChange={e => setAssyWidMm(e.target.value)} /></label>
          {assyKind === 'cage' && <label>Высота H, мм<input inputMode="numeric" value={assyHgtMm} onChange={e => setAssyHgtMm(e.target.value)} /></label>}
          <label>Прод. арматура Ø<select value={assyLongDia} onChange={e => setAssyLongDia(Number(e.target.value) as RebarDiameterMm)}>{REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d}</option>)}</select></label>
          <label>{assyKind === 'mesh' ? 'Шаг прод., мм' : 'Кол-во прод., шт'}<input inputMode="numeric" value={assyLongStepOrCnt} onChange={e => setAssyLongStepOrCnt(e.target.value)} /></label>
          <label>Поп. арматура / хомут Ø<select value={assyTransDia} onChange={e => setAssyTransDia(Number(e.target.value) as RebarDiameterMm)}>{REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d}</option>)}</select></label>
          <label>Шаг попереч., мм<input inputMode="numeric" value={assyTransStep} onChange={e => setAssyTransStep(e.target.value)} /></label>
          <label>Кол-во изделий, шт<input inputMode="numeric" value={assyQty} onChange={e => setAssyQty(e.target.value)} /></label>
        </div>
        {assySpec && (
          <div className="section-actions" style={{ marginTop: 10 }}>
            <span className="status-pill verified">1 шт = {fmt(assySpec.unitMassKg, 2)} кг ({fmt(assySpec.massPerM2OrMKg, 2)} {assyKind === 'mesh' ? 'кг/м²' : 'кг/м'}) · {assySpec.longBarsCount} прод. + {assySpec.transBarsCount} поп.</span>
            <button className="secondary-button" onClick={() => { setItems(old => [...old, ...assySpec.scheduleItems]); onNotify(`Стержни ${assyPrefix} добавлены в ведомость BBS.`); }}>
              <Plus size={14} /> Вставить стержни в BBS и раскрой
            </button>
          </div>
        )}
      </div>

      <h4 style={{ marginTop: 18 }}>Ведомость деталей арматуры · {evaluated.rows.length} поз.</h4>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Поз.</th><th>Форма</th><th>Ø / Класс</th><th>Заготовка, мм</th><th>Шт</th><th>Масса, кг</th><th></th></tr></thead>
          <tbody>
            {evaluated.rows.map(r => (
              <tr key={r.id}>
                <td><b>{r.mark}</b></td>
                <td>{REBAR_SHAPE_CATALOG.find(s => s.code === r.shape)?.label}</td>
                <td>Ø{r.diameterMm} {r.grade}</td>
                <td>{r.cutLengthMm} мм</td>
                <td>{r.count}</td>
                <td><b>{fmt(r.totalMassKg, 2)}</b></td>
                <td><button className="mini-icon-button danger" title="Удалить позицию" aria-label="Удалить позицию" onClick={() => setItems(old => old.filter(x => x.id !== r.id))}><Trash2 size={14} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="metric-grid" style={{ marginTop: 14 }}>
        <div className="metric-card"><span>Общая масса деталей</span><b>{fmt(evaluated.grandTotalMassKg, 2)} кг</b><small>{fmt(evaluated.grandTotalLengthM, 1)} пог. м</small></div>
        <div className="metric-card"><span>Хлыстов к заказу</span><b>{cuttingPlans.reduce((s, p) => s + p.totalBarsNeeded, 0)} шт</b><small>По {Number(stockLenMm) / 1000} м</small></div>
        <div className="metric-card"><span>Закупочная длина / отход</span><b>{fmt(cuttingPlans.reduce((s, p) => s + p.totalStockLengthM, 0), 1)} м</b><small>Отходы: {fmt(cuttingPlans.reduce((s, p) => s + p.wasteLengthM, 0), 1)} м</small></div>
      </div>

      <div className="form-grid" style={{ marginTop: 14 }}>
        <label>Длина товарного хлыста, мм<input inputMode="numeric" value={stockLenMm} onChange={e => setStockLenMm(e.target.value)} /></label>
        <label>Потери на рез, мм<input inputMode="numeric" value={kerfMm} onChange={e => setKerfMm(e.target.value)} /></label>
      </div>

      <h4 style={{ marginTop: 14 }}>Спецификация и оптимальный раскрой хлыстов</h4>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Ø / Класс</th><th>Чистая масса, кг</th><th>Хлыстов, шт</th><th>Отход, %</th><th>Карты резки</th></tr></thead>
          <tbody>
            {cuttingPlans.map(c => {
              const diam = evaluated.byDiameter.find(d => d.diameterMm === c.diameterMm && d.grade === c.grade);
              return (
                <tr key={`${c.diameterMm}:${c.grade}`}>
                  <td><b>Ø{c.diameterMm} {c.grade}</b></td>
                  <td>{fmt(diam?.totalMassKg ?? 0, 2)}</td>
                  <td><b>{c.totalBarsNeeded}</b></td>
                  <td>{fmt(c.wastePercent, 1)}%</td>
                  <td>{c.patterns.map((p, idx) => <div key={idx}>{p.barCount} хл. × [{p.cutsMm.join(' + ')}] → ост. {p.wasteMm} мм</div>)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="section-actions" style={{ marginTop: 14 }}>
        <button className="secondary-button" disabled={evaluated.rows.length === 0} onClick={() => void exportBbs('docx', false)}><FileText size={15} /> Word (.docx)</button>
        <button className="secondary-button" disabled={evaluated.rows.length === 0} onClick={() => void exportBbs('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
        <button className="secondary-button" disabled={evaluated.rows.length === 0} onClick={() => void exportBbs('xlsx', true)}><Send size={15} /> На ноутбук</button>
        <button className="primary-button" disabled={saving || !projectId || evaluated.rows.length === 0} onClick={() => void saveToCalcs()}>
          <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
        </button>
      </div>
    </section>
  );
}
