import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { ExternalLink, Layers, MapPin, Ruler, Save, Shapes, Trash2, Upload } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { DrawingAnnotationPin, DrawingMeasurement, DrawingOverlayMarkup, FieldAttachment } from '../../core/pto/model';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { base64ToBytes, bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';

type ToolMode = 'calibrate' | 'measure' | 'area' | 'pin';

const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();

function shoelaceAreaNorm(pts: ReadonlyArray<{ xNorm: number; yNorm: number }>): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    sum += a.xNorm * b.yNorm - b.xNorm * a.yNorm;
  }
  return Math.abs(sum) / 2;
}

export function PlanPdfOverlayViewer({
  projects,
  activeProjectId,
  onNotify,
}: {
  projects: Project[];
  activeProjectId?: string;
  onNotify: (msg: string) => void;
}) {
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [drawings, setDrawings] = useState<FieldAttachment[]>([]);
  const [markups, setMarkups] = useState<DrawingOverlayMarkup[]>([]);
  const [activeDrawingId, setActiveDrawingId] = useState('');
  const [compareDrawingId, setCompareDrawingId] = useState('');
  const [compareOpacity, setCompareOpacity] = useState(45);

  const [tool, setTool] = useState<ToolMode>('calibrate');
  const [calibMeters, setCalibMeters] = useState('6.0');
  const [pinText, setPinText] = useState('Замечание / отметка по листу');
  const [pinSeverity, setPinSeverity] = useState<'info' | 'defect'>('defect');
  const [firstPt, setFirstPt] = useState<{ xNorm: number; yNorm: number } | null>(null);
  const [polyPts, setPolyPts] = useState<Array<{ xNorm: number; yNorm: number }>>([]);
  const [pdfObjectUrl, setPdfObjectUrl] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId);
    else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? '');
  }, [activeProjectId, projects, projectId]);

  const refresh = async () => {
    if (!projectId) { setDrawings([]); setMarkups([]); return; }
    const [atts, mks] = await Promise.all([
      ptoRepository.listAttachments(projectId),
      ptoRepository.listDrawingMarkups(projectId),
    ]);
    const sheets = atts.filter(a => a.ownerKind === 'drawing');
    setDrawings(sheets);
    setMarkups(mks);
    setActiveDrawingId(curr => sheets.some(s => s.id === curr) ? curr : sheets[0]?.id ?? '');
  };

  useEffect(() => { void refresh(); }, [projectId]);

  const activeDrawing = drawings.find(d => d.id === activeDrawingId) ?? null;
  const compareDrawing = drawings.find(d => d.id === compareDrawingId) ?? null;
  const isPdf = activeDrawing?.mimeType === 'application/pdf';

  useEffect(() => {
    if (!activeDrawing || !isPdf) {
      setPdfObjectUrl('');
      return;
    }
    const url = URL.createObjectURL(new Blob([base64ToBytes(activeDrawing.dataBase64)], { type: 'application/pdf' }));
    setPdfObjectUrl(url);
    return () => { URL.revokeObjectURL(url); };
  }, [activeDrawing, isPdf]);

  const currentMarkup: DrawingOverlayMarkup | null = useMemo(() => {
    if (!activeDrawing) return null;
    return markups.find(m => m.attachmentId === activeDrawing.id) ?? {
      id: uid(),
      projectId,
      attachmentId: activeDrawing.id,
      title: activeDrawing.fileName,
      pixelsPerMeter: null,
      measurements: [],
      annotations: [],
      createdAt: stamp(),
      updatedAt: stamp(),
      revision: 1,
    };
  }, [activeDrawing, markups, projectId]);

  const activeDataUrl = useMemo(() => {
    if (!activeDrawing || isPdf) return '';
    return `data:${activeDrawing.mimeType};base64,${activeDrawing.dataBase64}`;
  }, [activeDrawing, isPdf]);

  const compareDataUrl = useMemo(() => {
    if (!compareDrawing) return '';
    return `data:${compareDrawing.mimeType};base64,${compareDrawing.dataBase64}`;
  }, [compareDrawing]);

  const onSheetUpload = async (files: FileList | null) => {
    if (!files || !files[0] || !projectId) return;
    const f = files[0];
    try {
      let bytes: Uint8Array;
      let fileName = f.name;
      let mimeType = f.type || 'application/pdf';
      if (f.type.startsWith('image/')) {
        const comp = await compressSiteImage(f);
        bytes = comp.bytes;
        fileName = comp.fileName;
        mimeType = comp.mimeType;
      } else {
        bytes = new Uint8Array(await f.arrayBuffer());
        if (bytes.length > 20 * 1024 * 1024) throw new Error('Файл листа превышает 20 МБ.');
      }
      const att: FieldAttachment = {
        id: uid(),
        projectId,
        ownerKind: 'drawing',
        ownerId: projectId,
        fileName,
        mimeType,
        sizeBytes: bytes.length,
        sha256: await sha256Hex(bytes),
        dataBase64: bytesToBase64(bytes),
        createdAt: stamp(),
      };
      await ptoRepository.saveAttachment(att);
      await refresh();
      setActiveDrawingId(att.id);
      onNotify(`Загружен лист/PDF-подложка: ${fileName}`);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Не удалось загрузить чертёж.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const saveMarkupState = async (next: DrawingOverlayMarkup) => {
    const updated: DrawingOverlayMarkup = { ...next, updatedAt: stamp(), revision: next.revision + 1 };
    await ptoRepository.saveDrawingMarkup(updated);
    await refresh();
  };

  const finishPolygonArea = async () => {
    if (!currentMarkup || polyPts.length < 3) return;
    const scale = currentMarkup.pixelsPerMeter;
    if (!scale || scale <= 0) {
      onNotify('Сначала откалибруйте масштаб по двум точкам известного размера.');
      setPolyPts([]);
      return;
    }
    const areaM2 = shoelaceAreaNorm(polyPts) * ((1000 / scale) ** 2);
    const cx = polyPts.reduce((s, p) => s + p.xNorm, 0) / polyPts.length;
    const cy = polyPts.reduce((s, p) => s + p.yNorm, 0) / polyPts.length;
    const areaPin: DrawingAnnotationPin = {
      id: uid(),
      xNorm: cx,
      yNorm: cy,
      text: `Площадь ≈ ${areaM2.toFixed(2)} м²`,
      severity: 'info',
    };
    await saveMarkupState({ ...currentMarkup, annotations: [...currentMarkup.annotations, areaPin] });
    setPolyPts([]);
    onNotify(`Площадь контура: ${areaM2.toFixed(2)} м².`);
  };

  const onOverlayClick = async (e: PointerEvent<SVGSVGElement>) => {
    if (!currentMarkup) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yNorm = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (tool === 'area') {
      setPolyPts(old => [...old, { xNorm, yNorm }]);
      return;
    }

    if (tool === 'pin') {
      const pin: DrawingAnnotationPin = {
        id: uid(),
        xNorm,
        yNorm,
        text: pinText.trim() || 'Метка',
        severity: pinSeverity,
      };
      await saveMarkupState({ ...currentMarkup, annotations: [...currentMarkup.annotations, pin] });
      onNotify('Метка поставлена на чертёж.');
      return;
    }

    if (!firstPt) {
      setFirstPt({ xNorm, yNorm });
      return;
    }

    const distNorm = Math.hypot(xNorm - firstPt.xNorm, yNorm - firstPt.yNorm);
    if (distNorm <= 1e-4) { setFirstPt(null); return; }

    if (tool === 'calibrate') {
      const meters = Number(calibMeters.replace(',', '.'));
      if (!Number.isFinite(meters) || meters <= 0) {
        onNotify('Введите положительную эталонную длину в метрах.');
        setFirstPt(null);
        return;
      }
      const normUnitsPerMeter = (distNorm * 1000) / meters;
      await saveMarkupState({ ...currentMarkup, pixelsPerMeter: normUnitsPerMeter });
      setFirstPt(null);
      setTool('measure');
      onNotify(`Масштаб откалиброван (${meters} м). Можно замерять расстояния и площади.`);
      return;
    }

    const scale = currentMarkup.pixelsPerMeter;
    if (!scale || scale <= 0) {
      onNotify('Сначала откалибруйте масштаб по двум точкам известного размера.');
      setFirstPt(null);
      return;
    }
    const lengthM = (distNorm * 1000) / scale;
    const meas: DrawingMeasurement = {
      id: uid(),
      label: `${lengthM.toFixed(2)} м`,
      x1Norm: firstPt.xNorm,
      y1Norm: firstPt.yNorm,
      x2Norm: xNorm,
      y2Norm: yNorm,
      lengthM,
    };
    await saveMarkupState({ ...currentMarkup, measurements: [...currentMarkup.measurements, meas] });
    setFirstPt(null);
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">ПРОСМОТРЩИК PDF И ПОДЛОЖЕК ЧЕРТЕЖЕЙ · РАЗМЕТКА И СРАВНЕНИЕ РЕДАКЦИЙ</span>
          <h3>Калибровка масштаба, замеры длин и площадей, метки и наложение листов</h3>
        </div>
        <Layers size={19} />
      </div>

      {projects.length === 0 ? <p className="muted-copy">Сначала создайте проект.</p> : (
        <>
          <div className="form-grid">
            <label>Проект<select value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Активный лист / PDF<select value={activeDrawingId} onChange={e => setActiveDrawingId(e.target.value)}><option value="">— загрузите лист —</option>{drawings.map(d => <option key={d.id} value={d.id}>{d.fileName}</option>)}</select></label>
            <label>Сравнить с редакцией (наложение)<select value={compareDrawingId} onChange={e => setCompareDrawingId(e.target.value)}><option value="">Без наложения</option>{drawings.filter(d => d.id !== activeDrawingId && !d.mimeType.includes('pdf')).map(d => <option key={d.id} value={d.id}>{d.fileName}</option>)}</select></label>
            {compareDrawing && <label>Прозрачность 2-го листа: {compareOpacity}%<input type="range" min={10} max={90} value={compareOpacity} onChange={e => setCompareOpacity(Number(e.target.value))} /></label>}
          </div>

          <div className="section-actions" style={{ marginTop: 12 }}>
            <button className="primary-button" onClick={() => fileInputRef.current?.click()}><Upload size={15} /> Загрузить план (PDF / PNG / JPG)</button>
            <input ref={fileInputRef} type="file" accept=".pdf,application/pdf,image/*" hidden onChange={e => void onSheetUpload(e.target.files)} />
            {activeDrawing && (
              <>
                <button className={`secondary-button compact-button ${tool === 'calibrate' ? 'active' : ''}`} onClick={() => { setTool('calibrate'); setFirstPt(null); setPolyPts([]); }}><Ruler size={14} /> Калибровка</button>
                <button className={`secondary-button compact-button ${tool === 'measure' ? 'active' : ''}`} onClick={() => { setTool('measure'); setFirstPt(null); setPolyPts([]); }}><Save size={14} /> Линия</button>
                <button className={`secondary-button compact-button ${tool === 'area' ? 'active' : ''}`} onClick={() => { setTool('area'); setFirstPt(null); setPolyPts([]); }}><Shapes size={14} /> Площадь</button>
                <button className={`secondary-button compact-button ${tool === 'pin' ? 'active' : ''}`} onClick={() => { setTool('pin'); setFirstPt(null); setPolyPts([]); }}><MapPin size={14} /> Метка</button>
                {isPdf && pdfObjectUrl && (
                  <a className="secondary-button compact-button" href={pdfObjectUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink size={14} /> Открыть PDF во вкладке
                  </a>
                )}
                <button className="mini-icon-button danger" title="Удалить лист" onClick={() => void ptoRepository.deleteAttachment(activeDrawing.id).then(refresh)}><Trash2 size={14} /></button>
              </>
            )}
          </div>

          {activeDrawing && (
            <>
              <div className="form-grid" style={{ marginTop: 10 }}>
                {tool === 'calibrate' && <label>Эталонная длина на чертеже, м<input inputMode="decimal" value={calibMeters} onChange={e => setCalibMeters(e.target.value)} /></label>}
                {tool === 'pin' && (
                  <>
                    <label>Текст заметки<input value={pinText} onChange={e => setPinText(e.target.value)} /></label>
                    <label>Тип<select value={pinSeverity} onChange={e => setPinSeverity(e.target.value as 'info' | 'defect')}><option value="defect">Замечание</option><option value="info">Примечание</option></select></label>
                  </>
                )}
                {tool === 'area' && polyPts.length >= 3 && (
                  <button type="button" className="primary-button compact-button" onClick={() => void finishPolygonArea()}>Замкнуть контур ({polyPts.length} тчк)</button>
                )}
                <div className="status-note">
                  {currentMarkup?.pixelsPerMeter ? 'Масштаб задан.' : 'Масштаб не откалиброван.'} {tool === 'area' ? `Кликайте углы контура (${polyPts.length} точек).` : firstPt ? 'Кликните вторую точку…' : 'Выберите инструмент и кликните по чертежу.'}
                </div>
              </div>

              <div style={{ position: 'relative', width: '100%', marginTop: 12, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border-subtle)', background: '#0f172a' }}>
                {isPdf ? (
                  <object
                    data={pdfObjectUrl || undefined}
                    type="application/pdf"
                    style={{ width: '100%', height: 520, display: 'block', pointerEvents: 'none' }}
                  >
                    <p className="muted-copy" style={{ padding: 16 }}>
                      PDF сохранён ({activeDrawing.fileName}). На iOS Safari встроенное окно показывает только 1-ю страницу — откройте PDF кнопкой выше или загрузите PNG/JPG листа для точных замеров.
                    </p>
                  </object>
                ) : (
                  <img src={activeDataUrl} alt={activeDrawing.fileName} style={{ width: '100%', display: 'block', userSelect: 'none' }} />
                )}

                {compareDrawing && (
                  <img
                    src={compareDataUrl}
                    alt={compareDrawing.fileName}
                    style={{
                      position: 'absolute', inset: 0, width: '100%', height: '100%',
                      objectFit: 'fill', opacity: compareOpacity / 100, pointerEvents: 'none',
                      mixBlendMode: 'screen', filter: 'hue-rotate(170deg)',
                    }}
                  />
                )}

                <svg
                  viewBox="0 0 1000 1000"
                  preserveAspectRatio="none"
                  onPointerDown={e => void onOverlayClick(e)}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'crosshair' }}
                >
                  {firstPt && <circle cx={firstPt.xNorm * 1000} cy={firstPt.yNorm * 1000} r={8} fill="#facc15" />}
                  {polyPts.length > 0 && (
                    <polygon
                      points={polyPts.map(p => `${p.xNorm * 1000},${p.yNorm * 1000}`).join(' ')}
                      fill="#22c55e33"
                      stroke="#22c55e"
                      strokeWidth={3}
                    />
                  )}
                  {currentMarkup?.measurements.map(m => {
                    const x1 = m.x1Norm * 1000, y1 = m.y1Norm * 1000, x2 = m.x2Norm * 1000, y2 = m.y2Norm * 1000;
                    return (
                      <g key={m.id}>
                        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#38bdf8" strokeWidth={4} />
                        <circle cx={x1} cy={y1} r={5} fill="#38bdf8" />
                        <circle cx={x2} cy={y2} r={5} fill="#38bdf8" />
                        <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 10} fill="#facc15" fontSize="22" fontWeight="700" textAnchor="middle">{m.label}</text>
                      </g>
                    );
                  })}
                  {currentMarkup?.annotations.map((pin, idx) => (
                    <g key={pin.id}>
                      <circle cx={pin.xNorm * 1000} cy={pin.yNorm * 1000} r={10} fill={pin.severity === 'defect' ? '#ef4444' : '#22c55e'} stroke="#fff" strokeWidth={2} />
                      <text x={pin.xNorm * 1000 + 14} y={pin.yNorm * 1000 + 6} fill="#ffffff" fontSize="20" fontWeight="700">{idx + 1}. {pin.text}</text>
                    </g>
                  ))}
                </svg>
              </div>

              {currentMarkup && (currentMarkup.measurements.length > 0 || currentMarkup.annotations.length > 0) && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  {currentMarkup.measurements.map(m => (
                    <button
                      key={m.id}
                      type="button"
                      className="secondary-button compact-button"
                      onClick={() => void saveMarkupState({ ...currentMarkup, measurements: currentMarkup.measurements.filter(v => v.id !== m.id) })}
                    >
                      {m.label} ×
                    </button>
                  ))}
                  {currentMarkup.annotations.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      className="secondary-button compact-button"
                      onClick={() => void saveMarkupState({ ...currentMarkup, annotations: currentMarkup.annotations.filter(v => v.id !== p.id) })}
                    >
                      #{idx + 1} {p.text.slice(0, 24)} ×
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
