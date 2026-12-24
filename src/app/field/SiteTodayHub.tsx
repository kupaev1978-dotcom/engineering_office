import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Eraser,
  FileCheck2,
  Flame,
  HardHat,
  MapPin,
  PackageCheck,
  Ruler,
  Save,
  X,
} from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import {
  loadSiteWalkContext,
  saveSiteWalkContext,
  subscribeSiteWalkContext,
  type SiteWalkContext,
} from '../../core/field/siteContext';
import { calculateLevelingElevation } from '../../core/field/materialNorms';
import { CONCRETE_RBT_MPA, type ConcreteClassId } from '../../core/field/rebar';
import type { FieldAttachment, FieldInspectionRecord, WorkUnitLabel } from '../../core/pto/model';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { MaterialBatchRecord, MaterialBatchStatus } from '../../core/pto/workLogs';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';
import { BUILTIN_TTK_TEMPLATES, createKokkFromTemplate } from '../../core/pto/ttkKokk';
import { ToleranceQuickCard } from './ToleranceQuickCard';

type QuickPanel = 'none' | 'defect' | 'leveling' | 'concrete' | 'batch' | 'kokk';
const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));

export function SiteTodayHub({
  projects,
  elements,
  activeProjectId,
  onSelectProject,
  onNavigate,
  onDataChanged,
  onNotify,
}: {
  projects: Project[];
  elements: ConstructionElement[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onNavigate: (page: 'field' | 'documents' | 'geometry' | 'loads') => void;
  onDataChanged: () => void;
  onNotify: (msg: string) => void;
}) {
  const effectiveProjectId = projects.some(p => p.id === activeProjectId) ? activeProjectId : (projects[0]?.id ?? '');
  const activeProject = projects.find(p => p.id === effectiveProjectId) ?? null;
  const projectElements = elements.filter(e => e.projectId === effectiveProjectId);

  const [ctx, setCtx] = useState<SiteWalkContext>(() => loadSiteWalkContext(effectiveProjectId));
  const [panel, setPanel] = useState<QuickPanel>('none');
  const [busy, setBusy] = useState(false);

  // Sync context when active project changes
  useEffect(() => {
    setCtx(loadSiteWalkContext(effectiveProjectId));
    return subscribeSiteWalkContext(next => {
      if (next.projectId === effectiveProjectId) setCtx(next);
    });
  }, [effectiveProjectId]);

  const updateCtx = (patch: Partial<SiteWalkContext>) => {
    const updated = saveSiteWalkContext({ ...ctx, projectId: effectiveProjectId, ...patch });
    setCtx(updated);
  };

  // --- 1. Дефект / замечание с фото-аннотацией и водяным штампом ---
  const [defTitle, setDefTitle] = useState('');
  const [defDesc, setDefDesc] = useState('');
  const [defNorm, setDefNorm] = useState('СП 70.13330.2012');
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [drawingActive, setDrawingActive] = useState(false);
  const photoFileRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const strokesRef = useRef<Array<Array<{ x: number; y: number }>>>([]);
  const currentStrokeRef = useRef<Array<{ x: number; y: number }>>([]);

  const redrawAnnotatedCanvas = () => {
    const canvas = canvasRef.current;
    const img = baseImgRef.current;
    if (!canvas || !img) return;
    const c2d = canvas.getContext('2d');
    if (!c2d) return;
    c2d.clearRect(0, 0, canvas.width, canvas.height);
    c2d.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Draw user red markup lines
    c2d.strokeStyle = '#ef4444';
    c2d.lineWidth = Math.max(4, canvas.width * 0.008);
    c2d.lineCap = 'round';
    c2d.lineJoin = 'round';
    for (const stroke of [...strokesRef.current, currentStrokeRef.current]) {
      if (stroke.length < 2) continue;
      c2d.beginPath();
      c2d.moveTo(stroke[0].x, stroke[0].y);
      for (let i = 1; i < stroke.length; i++) c2d.lineTo(stroke[i].x, stroke[i].y);
      c2d.stroke();
    }

    // Automatic site stamp (date, time, project, level/axis, author)
    const barH = Math.max(38, Math.round(canvas.height * 0.085));
    c2d.fillStyle = 'rgba(15, 23, 42, 0.78)';
    c2d.fillRect(0, canvas.height - barH, canvas.width, barH);
    c2d.fillStyle = '#f8fafc';
    const fontSize = Math.max(13, Math.round(barH * 0.34));
    c2d.font = `600 ${fontSize}px sans-serif`;
    const dt = new Date().toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
    const line1 = `${dt} · ${activeProject?.code || 'Объект'} · ${ctx.levelLabel || 'Этаж'} · ${ctx.axisZone || 'Оси'}`;
    const line2 = ctx.inspectorName ? `Инженер: ${ctx.inspectorName}` : 'Инженерный офис PRO · Контроль площадки';
    c2d.fillText(line1, 12, canvas.height - barH + fontSize + 5, canvas.width - 24);
    c2d.font = `400 ${Math.max(11, Math.round(fontSize * 0.85))}px sans-serif`;
    c2d.fillStyle = '#cbd5e1';
    c2d.fillText(line2, 12, canvas.height - 8, canvas.width - 24);
  };

  const handlePhotoFile = async (file?: File) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
        el.src = url;
      });
      baseImgRef.current = img;
      strokesRef.current = [];
      currentStrokeRef.current = [];
      const canvas = canvasRef.current;
      if (canvas) {
        const maxSide = 1100;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
        canvas.width = Math.max(320, Math.round(img.width * scale));
        canvas.height = Math.max(240, Math.round(img.height * scale));
        redrawAnnotatedCanvas();
        setPhotoLoaded(true);
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  };

  const getCanvasPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * canvas.width,
      y: ((clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const saveQuickDefect = async () => {
    if (!effectiveProjectId) { onNotify('Сначала создайте или выберите проект.'); return; }
    if (!defTitle.trim()) { onNotify('Укажите заголовок замечания.'); return; }
    setBusy(true);
    try {
      const now = new Date().toISOString();
      const inspId = crypto.randomUUID();
      const attachmentIds: string[] = [];

      if (photoLoaded && canvasRef.current) {
        const blob = await new Promise<Blob | null>(res => canvasRef.current?.toBlob(res, 'image/jpeg', 0.82));
        if (blob) {
          const rawFile = new File([blob], `site-photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
          const packed = await compressSiteImage(rawFile);
          const hash = await sha256Hex(packed.bytes);
          const attId = crypto.randomUUID();
          const att: FieldAttachment = {
            id: attId,
            projectId: effectiveProjectId,
            ownerKind: 'inspection',
            ownerId: inspId,
            fileName: packed.fileName,
            mimeType: packed.mimeType,
            sizeBytes: packed.bytes.length,
            sha256: hash,
            dataBase64: bytesToBase64(packed.bytes),
            createdAt: now,
          };
          await ptoRepository.saveAttachment(att);
          attachmentIds.push(attId);
        }
      }

      const loc = [ctx.levelLabel, ctx.axisZone].filter(Boolean).join(' · ') || 'Площадка';
      const rec: FieldInspectionRecord = {
        id: inspId,
        projectId: effectiveProjectId,
        elementId: ctx.elementId || null,
        kind: 'defect',
        title: defTitle.trim(),
        locationAxis: loc,
        description: defDesc.trim(),
        normativeRef: defNorm.trim(),
        responsible: ctx.inspectorName.trim() || 'Прораб участка',
        dueDate: null,
        status: 'open',
        attachmentIds,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await ptoRepository.saveInspection(rec);
      setDefTitle('');
      setDefDesc('');
      setPhotoLoaded(false);
      strokesRef.current = [];
      onDataChanged();
      onNotify('Замечание и фото со штампом сохранены в журнал ПТО.');
      setPanel('none');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Не удалось сохранить замечание — проверьте свободное место в памяти устройства.');
    } finally {
      setBusy(false);
    }
  };

  // --- 2. Отметка нивелира ---
  const [lvBench, setLvBench] = useState('100.000');
  const [lvBack, setLvBack] = useState('1420');
  const [lvFore, setLvFore] = useState('1398');
  const [lvDesign, setLvDesign] = useState('100.020');
  const [lvAllow, setLvAllow] = useState('15');

  const saveQuickLeveling = async () => {
    if (!effectiveProjectId) { onNotify('Сначала выберите проект.'); return; }
    setBusy(true);
    try {
      const res = calculateLevelingElevation({
        benchmarkElevationM: parseNum(lvBench),
        backsightMm: parseNum(lvBack),
        foresightMm: parseNum(lvFore),
        designElevationM: parseNum(lvDesign),
        allowedDeviationMm: parseNum(lvAllow),
      });
      const now = new Date().toISOString();
      const point: GeodeticMeasurement = {
        id: crypto.randomUUID(),
        projectId: effectiveProjectId,
        elementId: ctx.elementId || null,
        axisLabel: [ctx.levelLabel, ctx.axisZone].filter(Boolean).join(' · ') || 'Пикет 1',
        designXM: 0,
        designYM: 0,
        dxMm: 0,
        dyMm: 0,
        dhMm: Number(res.deviationMm.toFixed(1)),
        allowedPlanMm: 15,
        allowedElevMm: parseNum(lvAllow),
        measuredDate: now.slice(0, 10),
        note: `ГИ=${res.instrumentHorizonM.toFixed(4)} м, H_факт=${res.actualElevationM.toFixed(4)} м (проект ${lvDesign} м)`,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await ptoRepository.saveGeodetic(point);
      onDataChanged();
      onNotify(`Нивелировка сохранена: Δh = ${res.deviationMm > 0 ? '+' : ''}${res.deviationMm.toFixed(1)} мм (${res.passesTolerance ? 'в допуске' : 'ПРЕВЫШЕНИЕ'}).`);
      setPanel('none');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Проверьте отсчёты нивелира.');
    } finally {
      setBusy(false);
    }
  };

  // --- 3. Быстрая запись заливки / прогрева бетона ---
  const [pourClass, setPourClass] = useState<ConcreteClassId>('B25');
  const [pourVol, setPourVol] = useState('24');
  const [pourTempC, setPourTempC] = useState('22');
  const [pourHours, setPourHours] = useState('24');

  const saveQuickPour = async () => {
    if (!effectiveProjectId) { onNotify('Сначала выберите проект.'); return; }
    setBusy(true);
    try {
      const vol = parseNum(pourVol);
      const tC = parseNum(pourTempC);
      const hrs = parseNum(pourHours);
      if (!(vol > 0) || !Number.isFinite(tC) || hrs < 0) throw new Error('Некорректные значения объёма/температуры.');
      const now = new Date().toISOString();
      const elName = projectElements.find(e => e.id === ctx.elementId)?.name;
      const log: ConcretePourLog = {
        id: crypto.randomUUID(),
        projectId: effectiveProjectId,
        elementId: ctx.elementId || null,
        structureName: [elName, ctx.levelLabel, ctx.axisZone].filter(Boolean).join(' · ') || 'Захватка бетонирования',
        pourDate: now.slice(0, 10),
        concreteClass: pourClass,
        volumeM3: vol,
        targetStrengthPercent: 70,
        datumTempC: -10,
        readings: [
          { id: crypto.randomUUID(), hoursFromPour: 0, tempC: tC, note: 'Укладка смеси' },
          ...(hrs > 0 ? [{ id: crypto.randomUUID(), hoursFromPour: hrs, tempC: tC, note: 'Контроль площадки' }] : []),
        ],
        note: ctx.inspectorName ? `Инженер: ${ctx.inspectorName}` : 'Быстрая фиксация с площадки',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await ptoRepository.savePourLog(log);
      onDataChanged();
      onNotify(`Запись прогрева/заливки (${vol} м³ ${pourClass}) добавлена в ЖБР.`);
      setPanel('none');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Ошибка записи заливки.');
    } finally {
      setBusy(false);
    }
  };

  // --- 4. Приёмка партии ЖВК ---
  const [jvkMat, setJvkMat] = useState('Бетонная смесь B25 П4 F150 W6');
  const [jvkSupplier, setJvkSupplier] = useState('РБУ № 1');
  const [jvkDoc, setJvkDoc] = useState('ТТН / Паспорт №');
  const [jvkQty, setJvkQty] = useState('16');
  const [jvkUnit, setJvkUnit] = useState<WorkUnitLabel>('м³');
  const [jvkStatus, setJvkStatus] = useState<MaterialBatchStatus>('accepted');

  const saveQuickBatch = async () => {
    if (!effectiveProjectId) { onNotify('Сначала выберите проект.'); return; }
    setBusy(true);
    try {
      const qty = parseNum(jvkQty);
      if (!(qty > 0) || !jvkMat.trim()) throw new Error('Укажите материал и количество.');
      const now = new Date().toISOString();
      const batch: MaterialBatchRecord = {
        id: crypto.randomUUID(),
        projectId: effectiveProjectId,
        elementId: ctx.elementId || null,
        materialName: jvkMat.trim(),
        supplier: jvkSupplier.trim(),
        batchNumber: `${now.slice(5, 10).replace('-', '')}`,
        invoiceRef: jvkDoc.trim(),
        deliveryDate: now.slice(0, 10),
        quantity: qty,
        unitLabel: jvkUnit,
        strength7dMPa: null,
        strength28dMPa: null,
        targetClass: [ctx.levelLabel, ctx.axisZone].filter(Boolean).join(', '),
        status: jvkStatus,
        note: ctx.inspectorName ? `Принял: ${ctx.inspectorName}` : '',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      };
      await ptoRepository.saveBatch(batch);
      onDataChanged();
      onNotify(`Партия «${batch.materialName}» зафиксирована в ЖВК.`);
      setPanel('none');
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Проверьте данные партии ЖВК.');
    } finally {
      setBusy(false);
    }
  };

  // --- 5. Быстрый запуск ТТК / КОКК по текущему контексту ---
  const [quickTtkId, setQuickTtkId] = useState(BUILTIN_TTK_TEMPLATES[4].id);

  const launchQuickKokk = async () => {
    if (!effectiveProjectId) { onNotify('Сначала выберите или создайте проект.'); return; }
    const tpl = BUILTIN_TTK_TEMPLATES.find(t => t.id === quickTtkId) ?? BUILTIN_TTK_TEMPLATES[0];
    setBusy(true);
    try {
      const loc = [ctx.levelLabel, ctx.axisZone].filter(Boolean).join(' · ') || 'Захватка 1';
      const kokk = createKokkFromTemplate({
        template: tpl,
        projectId: effectiveProjectId,
        elementId: ctx.elementId || null,
        locationAxis: loc,
        masterName: ctx.inspectorName || '',
      });
      await ptoRepository.saveKokkInspection(kokk);
      onDataChanged();
      try { window.localStorage.setItem('eo-doc-target-tab', 'ttk-kokk'); } catch { /* ignore */ }
      onNotify(`Создана карта ${tpl.code} для участка «${loc}».`);
      onNavigate('documents');
      window.setTimeout(() => window.dispatchEvent(new CustomEvent('eo-doc-tab', { detail: 'ttk-kokk' })), 60);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Не удалось создать карту КОКК.');
    } finally {
      setBusy(false);
    }
  };

  // --- 6. Быстрый переход к отчёту прораба за смену ---
  const openShiftReport = () => {
    try { window.localStorage.setItem('eo-doc-target-tab', 'shift-report'); } catch { /* ignore */ }
    onNavigate('documents');
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('eo-doc-tab', { detail: 'shift-report' })), 60);
  };

  return (
    <section className="surface-card site-today-hub">
      <div className="card-title">
        <div>
          <span className="kicker">MOBILE-FIRST · БЫСТРЫЙ СТАРТ НА ПЛОЩАДКЕ</span>
          <h3>На объекте сегодня</h3>
        </div>
        <MapPin size={18} />
      </div>

      {/* Единый запоминаемый контекст обхода */}
      <div className="site-context-bar">
        <label>Объект
          <select value={effectiveProjectId} onChange={e => onSelectProject(e.target.value)}>
            {projects.length === 0 ? <option value="">Нет проектов</option> : projects.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
          </select>
        </label>
        <label>Этаж / ярус
          <input value={ctx.levelLabel} onChange={e => updateCtx({ levelLabel: e.target.value })} placeholder="Этаж 3" />
        </label>
        <label>Оси / участок
          <input value={ctx.axisZone} onChange={e => updateCtx({ axisZone: e.target.value })} placeholder="А–Г / 1–4" />
        </label>
        <label>Конструкция
          <select value={ctx.elementId} onChange={e => updateCtx({ elementId: e.target.value })}>
            <option value="">Весь участок</option>
            {projectElements.map(el => <option key={el.id} value={el.id}>{el.name}</option>)}
          </select>
        </label>
        <label>Инженер / прораб
          <input value={ctx.inspectorName} onChange={e => updateCtx({ inspectorName: e.target.value })} placeholder="Фамилия И.О." />
        </label>
      </div>

      {/* 5 крупных кнопок в 1–2 тапа под одну руку */}
      <div className="site-today-actions">
        <button type="button" className={`site-tap-btn ${panel === 'defect' ? 'active' : ''}`} onClick={() => setPanel(p => (p === 'defect' ? 'none' : 'defect'))}>
          <Camera size={22} />
          <span><b>Замечание с фото</b><small>Стрелка поверх фото + автоштамп</small></span>
        </button>
        <button type="button" className={`site-tap-btn ${panel === 'leveling' ? 'active' : ''}`} onClick={() => setPanel(p => (p === 'leveling' ? 'none' : 'leveling'))}>
          <Ruler size={22} />
          <span><b>Отметка нивелира</b><small>ГИ + рейка + допуск СП 70</small></span>
        </button>
        <button type="button" className={`site-tap-btn ${panel === 'concrete' ? 'active' : ''}`} onClick={() => setPanel(p => (p === 'concrete' ? 'none' : 'concrete'))}>
          <Flame size={22} />
          <span><b>Заливка / прогрев</b><small>Быстрая запись в журнал бетона</small></span>
        </button>
        <button type="button" className={`site-tap-btn ${panel === 'batch' ? 'active' : ''}`} onClick={() => setPanel(p => (p === 'batch' ? 'none' : 'batch'))}>
          <PackageCheck size={22} />
          <span><b>Принять партию (ЖВК)</b><small>Паспорт / ТТН в 2 касания</small></span>
        </button>
        <button type="button" className="site-tap-btn" onClick={() => onNavigate('field')}>
          <HardHat size={22} />
          <span><b>Калькулятор расхода / бетона</b><small>Бетон, арматура, нормы → ВОР</small></span>
        </button>
        <button type="button" className={`site-tap-btn ${panel === 'kokk' ? 'active' : ''}`} onClick={() => setPanel(p => (p === 'kokk' ? 'none' : 'kokk'))}>
          <ClipboardCheck size={22} />
          <span><b>Карта КОКК ({BUILTIN_TTK_TEMPLATES.length} ТТК)</b><small>Входной / операц. / приёмоч. → АОСР</small></span>
        </button>
        <button type="button" className="site-tap-btn" onClick={openShiftReport}>
          <FileCheck2 size={22} />
          <span><b>Отчёт за смену</b><small>Работы, КС-6а, бетон, замечания → Word/PDF</small></span>
        </button>
      </div>

      {/* Встроенные одноэкранные панели */}
      {panel === 'defect' && (
        <div className="site-quick-drawer">
          <div className="field-inline-head">
            <h4>Быстрая фиксация замечания ({ctx.levelLabel} · {ctx.axisZone})</h4>
            <div className="section-actions">
              <ToleranceQuickCard topic="all" />
              <button type="button" className="icon-button" onClick={() => setPanel('none')}><X size={16} /></button>
            </div>
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label className="form-wide">Суть замечания<input value={defTitle} onChange={e => setDefTitle(e.target.value)} placeholder="Например: недостаточный защитный слой нижней сетки" /></label>
            <label>Норматив<input value={defNorm} onChange={e => setDefNorm(e.target.value)} /></label>
            <label>Комментарий<input value={defDesc} onChange={e => setDefDesc(e.target.value)} placeholder="Требование и срок устранения" /></label>
          </div>
          <div className="section-actions" style={{ marginTop: 8 }}>
            <button type="button" className="secondary-button" onClick={() => photoFileRef.current?.click()}><Camera size={15} /> Снять / выбрать фото</button>
            {photoLoaded && (
              <button type="button" className="secondary-button" onClick={() => { strokesRef.current = []; redrawAnnotatedCanvas(); }}><Eraser size={15} /> Очистить разметку</button>
            )}
            <input ref={photoFileRef} type="file" accept="image/*" capture="environment" hidden onChange={e => void handlePhotoFile(e.target.files?.[0])} />
          </div>
          <div style={{ marginTop: 8, display: photoLoaded ? 'block' : 'none' }}>
            <small className="status-note">Проведите пальцем или мышью по фото, чтобы обвести дефект красной линией; штамп даты, осей и инженера добавляется автоматически.</small>
            <canvas
              ref={canvasRef}
              style={{ width: '100%', maxWidth: 520, borderRadius: 8, border: '1px solid rgba(148,163,184,0.45)', touchAction: 'none', marginTop: 6 }}
              onPointerDown={e => {
                setDrawingActive(true);
                currentStrokeRef.current = [getCanvasPoint(e.clientX, e.clientY)];
              }}
              onPointerMove={e => {
                if (!drawingActive) return;
                currentStrokeRef.current.push(getCanvasPoint(e.clientX, e.clientY));
                redrawAnnotatedCanvas();
              }}
              onPointerUp={() => {
                if (!drawingActive) return;
                setDrawingActive(false);
                if (currentStrokeRef.current.length > 1) strokesRef.current.push(currentStrokeRef.current);
                currentStrokeRef.current = [];
                redrawAnnotatedCanvas();
              }}
              onPointerLeave={() => {
                if (!drawingActive) return;
                setDrawingActive(false);
                if (currentStrokeRef.current.length > 1) strokesRef.current.push(currentStrokeRef.current);
                currentStrokeRef.current = [];
              }}
            />
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void saveQuickDefect()}>
              <Save size={15} /> {busy ? 'Сохранение…' : 'Сохранить замечание в журнал'}
            </button>
          </div>
        </div>
      )}

      {panel === 'leveling' && (
        <div className="site-quick-drawer">
          <div className="field-inline-head">
            <h4>Быстрая запись нивелировки ({ctx.levelLabel} · {ctx.axisZone})</h4>
            <div className="section-actions">
              <ToleranceQuickCard topic="geodesy" />
              <button type="button" className="icon-button" onClick={() => setPanel('none')}><X size={16} /></button>
            </div>
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label>Отметка репера H_реп, м<input inputMode="decimal" value={lvBench} onChange={e => setLvBench(e.target.value)} /></label>
            <label>Задний отсчёт a, мм<input inputMode="decimal" value={lvBack} onChange={e => setLvBack(e.target.value)} /></label>
            <label>Отсчёт конструкции b, мм<input inputMode="decimal" value={lvFore} onChange={e => setLvFore(e.target.value)} /></label>
            <label>Проектная H_пр, м<input inputMode="decimal" value={lvDesign} onChange={e => setLvDesign(e.target.value)} /></label>
            <label>Допуск СП 70, ±мм<input inputMode="decimal" value={lvAllow} onChange={e => setLvAllow(e.target.value)} /></label>
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void saveQuickLeveling()}>
              <CheckCircle2 size={15} /> {busy ? 'Запись…' : 'Рассчитать и записать в геодезию'}
            </button>
          </div>
        </div>
      )}

      {panel === 'concrete' && (
        <div className="site-quick-drawer">
          <div className="field-inline-head">
            <h4>Быстрая запись заливки / прогрева ({ctx.levelLabel} · {ctx.axisZone})</h4>
            <div className="section-actions">
              <ToleranceQuickCard topic="concrete" />
              <button type="button" className="icon-button" onClick={() => setPanel('none')}><X size={16} /></button>
            </div>
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label>Класс бетона
              <select value={pourClass} onChange={e => setPourClass(e.target.value as ConcreteClassId)}>
                {(Object.keys(CONCRETE_RBT_MPA) as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label>Объём укладки, м³<input inputMode="decimal" value={pourVol} onChange={e => setPourVol(e.target.value)} /></label>
            <label>Температура в теле / смеси, °C<input inputMode="decimal" value={pourTempC} onChange={e => setPourTempC(e.target.value)} /></label>
            <label>Время выдерживания, ч<input inputMode="decimal" value={pourHours} onChange={e => setPourHours(e.target.value)} /></label>
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void saveQuickPour()}>
              <Flame size={15} /> {busy ? 'Сохранение…' : 'Записать в журнал бетонирования'}
            </button>
          </div>
        </div>
      )}

      {panel === 'kokk' && (
        <div className="site-quick-drawer">
          <div className="field-inline-head">
            <h4>Быстрый запуск КОКК по захвату ({ctx.levelLabel} · {ctx.axisZone})</h4>
            <button type="button" className="icon-button" onClick={() => setPanel('none')}><X size={16} /></button>
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label className="form-wide">Технологическая карта (ТТК + КОКК)
              <select value={quickTtkId} onChange={e => setQuickTtkId(e.target.value)}>
                {BUILTIN_TTK_TEMPLATES.map(t => (
                  <option key={t.id} value={t.id}>{t.code} · {t.title} ({t.checks.length} точек)</option>
                ))}
              </select>
            </label>
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void launchQuickKokk()}>
              <ClipboardCheck size={15} /> {busy ? 'Открытие…' : 'Начать проверку КОКК по захвату'}
            </button>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                try { window.localStorage.setItem('eo-doc-target-tab', 'ttk-kokk'); } catch { /* ignore */ }
                onNavigate('documents');
                window.setTimeout(() => window.dispatchEvent(new CustomEvent('eo-doc-tab', { detail: 'ttk-kokk' })), 60);
              }}
            >
              Открыть все карты ТТК и КОКК
            </button>
          </div>
        </div>
      )}

      {panel === 'batch' && (
        <div className="site-quick-drawer">
          <div className="field-inline-head">
            <h4>Быстрый входной контроль (ЖВК)</h4>
            <button type="button" className="icon-button" onClick={() => setPanel('none')}><X size={16} /></button>
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label className="form-wide">Материал / изделие<input value={jvkMat} onChange={e => setJvkMat(e.target.value)} /></label>
            <label>Поставщик<input value={jvkSupplier} onChange={e => setJvkSupplier(e.target.value)} /></label>
            <label>Паспорт / ТТН<input value={jvkDoc} onChange={e => setJvkDoc(e.target.value)} /></label>
            <label>Количество<input inputMode="decimal" value={jvkQty} onChange={e => setJvkQty(e.target.value)} /></label>
            <label>Ед. изм.
              <select value={jvkUnit} onChange={e => setJvkUnit(e.target.value as WorkUnitLabel)}>
                {(['м³', 'м²', 'м', 'т', 'кг', 'шт'] as WorkUnitLabel[]).map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </label>
            <label>Решение контроля
              <select value={jvkStatus} onChange={e => setJvkStatus(e.target.value as MaterialBatchStatus)}>
                <option value="accepted">Принято в работу</option>
                <option value="pending">Ожидает лаб. проверки</option>
                <option value="rejected">Забраковано (отказ)</option>
              </select>
            </label>
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void saveQuickBatch()}>
              <ClipboardCheck size={15} /> {busy ? 'Запись…' : 'Сохранить партию в ЖВК'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
