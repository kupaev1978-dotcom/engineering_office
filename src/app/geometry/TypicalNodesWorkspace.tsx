import { useState } from 'react';
import { Layers, Save } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { WorkVolumeItem } from '../../core/pto/model';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import {
  TYPICAL_NODE_TITLES,
  computeColumnFormworkNode,
  computeRoofParapetNode,
  computeSlabOnWallNode,
  computeSteelBoltJointNode,
  type TypicalNodeKind,
  type TypicalNodeResult,
} from '../../core/geometry/typicalNodes';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (value: number, digits = 2) =>
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—';

/** Условная схема типового узла (без масштаба, с подписями параметров). */
function NodeScheme({ kind, caption }: { kind: TypicalNodeKind; caption: string }) {
  return (
    <div className="structural-diagram-card" style={{ marginTop: 12 }}>
      <div className="structural-diagram-bar"><span>{caption}</span></div>
      <svg viewBox="0 0 360 160" role="img" aria-label={caption} style={{ width: '100%', background: '#0b1524', borderRadius: 12 }}>
        {kind === 'slab-on-wall' && (
          <>
            <rect x="70" y="96" width="230" height="46" fill="#334155" stroke="#94a3b8" />
            <rect x="34" y="66" width="300" height="30" fill="#64748b" stroke="#38bdf8" strokeWidth={2} />
            <line x1="70" y1="90" x2="70" y2="104" stroke="#facc15" strokeWidth={2} />
            <text x="180" y="30" textAnchor="middle" fill="#facc15" fontSize="11">Плита опирается на стену: постель 20 мм + гидроизоляция</text>
            <text x="180" y="154" textAnchor="middle" fill="#38bdf8" fontSize="10">Опирание a · торец плиты утепляется</text>
          </>
        )}
        {kind === 'roof-parapet' && (
          <>
            <rect x="40" y="34" width="44" height="96" fill="#334155" stroke="#94a3b8" />
            <rect x="84" y="104" width="250" height="26" fill="#64748b" stroke="#94a3b8" />
            <polyline points="84,102 84,48 40,48" fill="none" stroke="#f97316" strokeWidth={3} />
            <line x1="84" y1="70" x2="280" y2="70" stroke="#38bdf8" strokeDasharray="4 4" />
            <text x="200" y="26" textAnchor="middle" fill="#facc15" fontSize="11">Мембрана с заводом на парапет + полоса 250 мм</text>
            <text x="210" y="152" textAnchor="middle" fill="#38bdf8" fontSize="10">Прижимная планка и герметик по кромке</text>
          </>
        )}
        {kind === 'steel-bolt-joint' && (
          <>
            <rect x="60" y="52" width="240" height="22" fill="#64748b" stroke="#94a3b8" />
            <rect x="60" y="80" width="240" height="22" fill="#64748b" stroke="#94a3b8" />
            <circle cx="110" cy="77" r="7" fill="#f97316" />
            <circle cx="180" cy="77" r="7" fill="#f97316" />
            <circle cx="250" cy="77" r="7" fill="#f97316" />
            <text x="180" y="32" textAnchor="middle" fill="#facc15" fontSize="11">Болты: шаг ≥ 2,5·d, до края ≥ 1,5·d</text>
            <text x="180" y="146" textAnchor="middle" fill="#38bdf8" fontSize="10">Пластина и крепёж передаются в ВОР</text>
          </>
        )}
        {kind === 'column-formwork' && (
          <>
            <rect x="130" y="34" width="100" height="96" fill="#334155" stroke="#38bdf8" strokeWidth={2} />
            <line x1="122" y1="52" x2="238" y2="52" stroke="#f97316" strokeWidth={3} />
            <line x1="122" y1="82" x2="238" y2="82" stroke="#f97316" strokeWidth={3} />
            <line x1="122" y1="112" x2="238" y2="112" stroke="#f97316" strokeWidth={3} />
            <text x="180" y="24" textAnchor="middle" fill="#facc15" fontSize="11">Щиты опалубки и хомуты с шагом s</text>
            <text x="180" y="152" textAnchor="middle" fill="#38bdf8" fontSize="10">Площадь щитов, бетон и хомуты — в ВОР</text>
          </>
        )}
      </svg>
    </div>
  );
}

export function TypicalNodesWorkspace({
  projects,
  activeProjectId,
  onNotify,
}: {
  projects: Project[];
  activeProjectId?: string;
  onNotify: (message: string) => void;
}) {
  const projectId = activeProjectId || projects[0]?.id || '';
  const [kind, setKind] = useState<TypicalNodeKind>('slab-on-wall');
  const [sending, setSending] = useState(false);

  // 1. Опирание плиты перекрытия на стену
  const [swH, setSwH] = useState('200'), [swA, setSwA] = useState('200'), [swB, setSwB] = useState('300'), [swL, setSwL] = useState('6');
  // 2. Примыкание плоской кровли к парапету
  const [rpUp, setRpUp] = useState('300'), [rpL, setRpL] = useState('10'), [rpT, setRpT] = useState('150');
  // 3. Узел КМ: болтовое соединение
  const [bjD, setBjD] = useState('20'), [bjN, setBjN] = useState('4'), [bjT, setBjT] = useState('10');
  const [bjB, setBjB] = useState('150'), [bjL, setBjL] = useState('200');
  // 4. Опалубка монолитной колонны
  const [cfA, setCfA] = useState('400'), [cfB, setCfB] = useState('400');
  const [cfH, setCfH] = useState('3.0'), [cfStep, setCfStep] = useState('500');

  let computed: { ok: true; res: TypicalNodeResult } | { ok: false; error: string };
  try {
    if (kind === 'slab-on-wall') {
      computed = {
        ok: true,
        res: computeSlabOnWallNode({
          slabThicknessMm: parseNum(swH), bearingDepthMm: parseNum(swA), wallThicknessMm: parseNum(swB), lengthM: parseNum(swL),
        }),
      };
    } else if (kind === 'roof-parapet') {
      computed = {
        ok: true,
        res: computeRoofParapetNode({
          upstandHeightMm: parseNum(rpUp), runLengthM: parseNum(rpL), insulationThicknessMm: parseNum(rpT),
        }),
      };
    } else if (kind === 'steel-bolt-joint') {
      computed = {
        ok: true,
        res: computeSteelBoltJointNode({
          boltDiameterMm: parseNum(bjD), boltCount: parseNum(bjN), plateThicknessMm: parseNum(bjT),
          plateWidthMm: parseNum(bjB), plateLengthMm: parseNum(bjL),
        }),
      };
    } else {
      computed = {
        ok: true,
        res: computeColumnFormworkNode({
          sectionAMm: parseNum(cfA), sectionBMm: parseNum(cfB), columnHeightM: parseNum(cfH), clampStepMm: parseNum(cfStep),
        }),
      };
    }
  } catch (error) {
    computed = { ok: false, error: error instanceof Error ? error.message : 'Проверьте размеры узла.' };
  }

  const sendToVor = async () => {
    if (!computed.ok) return;
    const res = computed.res;
    if (!projectId) { onNotify('Сначала создайте проект.'); return; }
    setSending(true);
    try {
      const existing = await ptoRepository.listWorkItems(projectId);
      const nowIso = new Date().toISOString();
      const baseIdx = existing.length;
      const rows: WorkVolumeItem[] = res.spec.map((item, i) => ({
        id: crypto.randomUUID(),
        projectId,
        elementId: null,
        code: `${item.code}-${baseIdx + i + 1}`,
        name: `${res.title}: ${item.name}`,
        unitLabel: item.unitLabel,
        plannedQuantity: item.quantity,
        completedQuantity: 0,
        normativeMaterialQty: item.quantity,
        actualMaterialQty: 0,
        unitRateCost: null,
        sourceSolidId: null,
        sourceSolidRevision: null,
        note: item.note,
        createdAt: nowIso,
        updatedAt: nowIso,
        revision: 1,
      }));
      await ptoRepository.bulkSaveWorkItems(rows);
      onNotify(`Типовой узел передан в ВОР / ПТО: позиций ${rows.length}.`);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Не удалось передать позиции в ВОР.');
    } finally { setSending(false); }
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">БИБЛИОТЕКА ТИПОВЫХ РЕШЕНИЙ</span>
          <h3>Типовые узлы и примыкания</h3>
          <p className="muted-copy">Выберите шаблон, задайте размеры — получите схему, спецификацию материалов и передайте её в ВОР.</p>
        </div>
        <Layers size={19} />
      </div>

      <div className="form-grid">
        <label>Типовой узел
          <select value={kind} onChange={e => setKind(e.target.value as TypicalNodeKind)}>
            {(Object.keys(TYPICAL_NODE_TITLES) as TypicalNodeKind[]).map(k => (
              <option key={k} value={k}>{TYPICAL_NODE_TITLES[k]}</option>
            ))}
          </select>
        </label>
      </div>

      {kind === 'slab-on-wall' && (
        <div className="form-grid">
          <label>Толщина плиты h, мм<input inputMode="decimal" value={swH} onChange={e => setSwH(e.target.value)} /></label>
          <label>Глубина опирания a, мм<input inputMode="decimal" value={swA} onChange={e => setSwA(e.target.value)} /></label>
          <label>Толщина стены b, мм<input inputMode="decimal" value={swB} onChange={e => setSwB(e.target.value)} /></label>
          <label>Длина участка L, м<input inputMode="decimal" value={swL} onChange={e => setSwL(e.target.value)} /></label>
        </div>
      )}

      {kind === 'roof-parapet' && (
        <div className="form-grid">
          <label>Заведение на парапет H, мм<input inputMode="decimal" value={rpUp} onChange={e => setRpUp(e.target.value)} /></label>
          <label>Длина примыкания L, м<input inputMode="decimal" value={rpL} onChange={e => setRpL(e.target.value)} /></label>
          <label>Толщина утеплителя t, мм<input inputMode="decimal" value={rpT} onChange={e => setRpT(e.target.value)} /></label>
        </div>
      )}

      {kind === 'steel-bolt-joint' && (
        <div className="form-grid">
          <label>Диаметр болта d, мм<input inputMode="decimal" value={bjD} onChange={e => setBjD(e.target.value)} /></label>
          <label>Количество болтов n, шт<input inputMode="decimal" value={bjN} onChange={e => setBjN(e.target.value)} /></label>
          <label>Толщина пластины t, мм<input inputMode="decimal" value={bjT} onChange={e => setBjT(e.target.value)} /></label>
          <label>Ширина пластины b, мм<input inputMode="decimal" value={bjB} onChange={e => setBjB(e.target.value)} /></label>
          <label>Длина пластины l, мм<input inputMode="decimal" value={bjL} onChange={e => setBjL(e.target.value)} /></label>
        </div>
      )}

      {kind === 'column-formwork' && (
        <div className="form-grid">
          <label>Сечение a, мм<input inputMode="decimal" value={cfA} onChange={e => setCfA(e.target.value)} /></label>
          <label>Сечение b, мм<input inputMode="decimal" value={cfB} onChange={e => setCfB(e.target.value)} /></label>
          <label>Высота колонны H, м<input inputMode="decimal" value={cfH} onChange={e => setCfH(e.target.value)} /></label>
          <label>Шаг хомутов s, мм<input inputMode="decimal" value={cfStep} onChange={e => setCfStep(e.target.value)} /></label>
        </div>
      )}

      {!computed.ok ? (
        <div className="project-form-errors" style={{ marginTop: 14 }}><p>{computed.error}</p></div>
      ) : (
        <>
          <div className="thermal-zone-note" style={{ marginTop: 12 }}><b>{computed.res.title}.</b> {computed.res.summary}</div>

          <NodeScheme kind={computed.res.kind} caption={`Схема узла: ${computed.res.title}`} />

          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Позиция</th><th>Ед.</th><th>Кол-во</th><th>Примечание</th></tr></thead>
              <tbody>
                {computed.res.spec.map(item => (
                  <tr key={item.code}>
                    <td>{item.name}</td>
                    <td>{item.unitLabel}</td>
                    <td><b>{fmt(item.quantity, 3)}</b></td>
                    <td><small className="muted-copy">{item.note}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Подстановка</th><th>Результат</th></tr></thead>
              <tbody>
                {computed.res.steps.map((s, idx) => (
                  <tr key={idx}>
                    <td>{s.title}</td>
                    <td><code>{s.formula}</code></td>
                    <td><small className="muted-copy">{s.substitution}</small></td>
                    <td><b>{s.result}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {computed.res.notes.length > 0 && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              <b>Примечания:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {computed.res.notes.map((note, i) => <li key={i}>{note}</li>)}
              </ul>
            </div>
          )}

          <div className="section-actions" style={{ marginTop: 12 }}>
            <button className="primary-button" disabled={sending || !projectId} onClick={() => void sendToVor()}>
              <Save size={15} /> {sending ? 'Передача…' : 'Передать спецификацию в ВОР / ПТО'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
