import { useEffect, useRef, useState, type PointerEvent, type MouseEvent } from 'react';
import { Crosshair, Grid, MousePointer2, Plus, Save, Square, ZoomIn, ZoomOut, Move, Trash2, Undo2, Redo2, Download, Layers, Eye, EyeOff, Lock, Unlock, FileText, Hand, Upload, Maximize2 } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { Coordinate2D, Drawing2D, DrawingEntity, DrawingLayer } from '../../core/geometry/editor/model';
import { createDrawing, distance, drawingToSvg, reviseDrawing, snapAdvanced } from '../../core/geometry/editor/operations';
import { drawingToDxf, parseDxfDocument } from '../../core/geometry/editor/dxf';
import { buildGostSheetSvg, type GostSheetFormat, type GostTitleBlockForm } from '../../core/geometry/gostSheet';
import { drawingRepository } from '../../infrastructure/database/drawingRepository';

type Tool = 'select' | 'pan' | 'point' | 'segment' | 'polyline' | 'rect' | 'dimension';
const fmt = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 });
const defaultLayers = (): DrawingLayer[] => [
  { id: 'layer-main', name: 'Основной', color: '#70b7a0', visible: true, locked: false, order: 0 },
  { id: 'layer-dim', name: 'Размеры', color: '#e09a63', visible: true, locked: false, order: 1 },
  { id: 'layer-aux', name: 'Вспомогательный', color: '#76a9d8', visible: true, locked: false, order: 2 },
];
const clone = (v: DrawingEntity[]) => structuredClone(v);

export function DrawingEditor({ projects, activeProjectId, onNotify }: { projects: Project[]; activeProjectId?: string; onNotify: (message: string) => void }) {
  const [drawings, setDrawings] = useState<Drawing2D[]>([]);
  const [drawingId, setDrawingId] = useState('');
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [name, setName] = useState('Новый чертёж');
  const [tool, setTool] = useState<Tool>('point');
  const [entities, setEntities] = useState<DrawingEntity[]>([]);
  const [draft, setDraft] = useState<Coordinate2D[]>([]);
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const [snap, setSnap] = useState(true);
  const [gridSnap, setGridSnap] = useState(true);
  const [ortho, setOrtho] = useState(false);
  const [gridStep, setGridStep] = useState('0,5');
  const [hoverSnap, setHoverSnap] = useState<{ point: Coordinate2D; mode: string } | null>(null);
  const [scale, setScale] = useState(48);
  const [offset, setOffset] = useState({ x: 500, y: 325 });
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [layers, setLayers] = useState<DrawingLayer[]>(defaultLayers);
  const [activeLayer, setActiveLayer] = useState('layer-main');
  const [history, setHistory] = useState<DrawingEntity[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);

  // Оформление листа по ГОСТ 2.104
  const [gostFormat, setGostFormat] = useState<GostSheetFormat>('A4');
  const [gostBlock, setGostBlock] = useState<GostTitleBlockForm>('form1');
  const [gostScale, setGostScale] = useState('auto');
  const [gostDesignation, setGostDesignation] = useState('');
  const [gostOrganization, setGostOrganization] = useState('');
  const [gostStage, setGostStage] = useState('Р');
  const [gostSheet, setGostSheet] = useState('1');
  const [gostSheets, setGostSheets] = useState('1');
  const [gostDeveloper, setGostDeveloper] = useState('');
  const [gostChecker, setGostChecker] = useState('');
  const [gostDate, setGostDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [gostLayerColors, setGostLayerColors] = useState(false);

  const svgRef = useRef<SVGSVGElement>(null);
  const dxfRef = useRef<HTMLInputElement>(null);
  const pan = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null);
  const drag = useRef<{ id: string; start: Coordinate2D; original: DrawingEntity; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const refresh = async () => setDrawings(await drawingRepository.list());
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId);
    else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? '');
  }, [activeProjectId, projects, projectId]);

  const active = drawings.find(d => d.id === drawingId);
  const commit = (next: DrawingEntity[]) => {
    setEntities(next);
    setHistory(old => [...old.slice(0, historyIndex + 1), clone(next)].slice(-80));
    setHistoryIndex(i => Math.min(i + 1, 79));
  };
  const undo = () => { if (historyIndex <= 0) return; const i = historyIndex - 1; setHistoryIndex(i); setEntities(clone(history[i])); setSelected(null); };
  const redo = () => { if (historyIndex >= history.length - 1) return; const i = historyIndex + 1; setHistoryIndex(i); setEntities(clone(history[i])); setSelected(null); };
  const toCanvas = (clientX: number, clientY: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: (clientX - r.left) * 1000 / r.width, y: (clientY - r.top) * 650 / r.height };
  };
  const toWorld = (clientX: number, clientY: number): Coordinate2D => {
    const p = toCanvas(clientX, clientY);
    return { x: (p.x - offset.x) / scale, y: (offset.y - p.y) / scale };
  };
  const layerFor = (id?: string) => layers.find(l => l.id === id);
  const addEntity = (entity: DrawingEntity) => {
    const l = layerFor(activeLayer);
    if (l?.locked) { onNotify('Активный слой заблокирован.'); return; }
    commit([...entities, { ...entity, layerId: activeLayer }]);
  };

  const fitView = () => {
    const pts: Coordinate2D[] = [];
    for (const e of entities) {
      if (e.kind === 'point') pts.push(e.position);
      else if (e.kind === 'segment' || e.kind === 'dimension') pts.push(e.start, e.end);
      else pts.push(...e.points);
    }
    if (!pts.length) { setScale(48); setOffset({ x: 500, y: 325 }); return; }
    const minX = Math.min(...pts.map(p => p.x)), maxX = Math.max(...pts.map(p => p.x));
    const minY = Math.min(...pts.map(p => p.y)), maxY = Math.max(...pts.map(p => p.y));
    const spanX = Math.max(maxX - minX, 1), spanY = Math.max(maxY - minY, 1);
    const nextScale = Math.max(8, Math.min(200, Math.min(820 / spanX, 500 / spanY)));
    setScale(nextScale);
    setOffset({ x: 500 - ((minX + maxX) / 2) * nextScale, y: 325 + ((minY + maxY) / 2) * nextScale });
  };

  const resolveCursorPoint = (clientX: number, clientY: number): { point: Coordinate2D; mode: string } => {
    const raw = toWorld(clientX, clientY);
    const step = Number(gridStep.replace(',', '.'));
    const res = snap
      ? snapAdvanced(raw, entities, 0.18, gridSnap && step > 0 ? step : undefined)
      : gridSnap && step > 0
        ? { point: { x: Math.round(raw.x / step) * step, y: Math.round(raw.y / step) * step }, kind: 'grid' as const }
        : { point: raw, kind: 'none' as const };
    let pt = res.point;
    if (ortho && draft.length > 0 && (tool === 'segment' || tool === 'polyline' || tool === 'dimension')) {
      const anchor = draft[draft.length - 1];
      pt = Math.abs(pt.x - anchor.x) >= Math.abs(pt.y - anchor.y) ? { x: pt.x, y: anchor.y } : { x: anchor.x, y: pt.y };
    }
    return { point: pt, mode: res.kind };
  };

  const onCanvas = (e: MouseEvent<SVGSVGElement>) => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (pan.current || drag.current || tool === 'pan') return;
    const snapped = resolveCursorPoint(e.clientX, e.clientY).point;
    setX(String(Number(snapped.x.toFixed(4))));
    setY(String(Number(snapped.y.toFixed(4))));

    if (tool === 'select') {
      const target = e.target as SVGElement;
      const id = target.closest('[data-entity]')?.getAttribute('data-entity');
      setSelected(id || null);
      return;
    }
    if (tool === 'point') {
      addEntity({ id: crypto.randomUUID(), kind: 'point', name: `Точка ${entities.filter(v => v.kind === 'point').length + 1}`, position: snapped });
      return;
    }
    if (tool === 'segment') {
      const next = [...draft, snapped];
      if (next.length === 2) {
        if (distance(next[0], next[1]) <= 1e-9) { onNotify('Начало и конец отрезка совпадают.'); setDraft([]); return; }
        addEntity({ id: crypto.randomUUID(), kind: 'segment', name: `Отрезок ${entities.filter(v => v.kind === 'segment').length + 1}`, start: next[0], end: next[1] });
        setDraft([]);
      } else setDraft(next);
      return;
    }
    if (tool === 'rect') {
      const next = [...draft, snapped];
      if (next.length === 2) {
        const [a, b] = next;
        if (Math.abs(b.x - a.x) <= 1e-6 || Math.abs(b.y - a.y) <= 1e-6) { onNotify('Ширина и высота прямоугольника должны быть больше 0.'); setDraft([]); return; }
        const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        addEntity({
          id: crypto.randomUUID(),
          kind: 'polyline',
          name: `Контур ${fmt(w)}×${fmt(h)} м (${fmt(w * h)} м²)`,
          points: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }],
          closed: true,
        });
        setDraft([]);
      } else setDraft(next);
      return;
    }
    if (tool === 'polyline') {
      if (draft.length && distance(draft[draft.length - 1], snapped) <= 1e-9) { onNotify('Следующая вершина совпадает с предыдущей.'); return; }
      setDraft(old => [...old, snapped]);
      return;
    }
    if (tool === 'dimension') {
      const next = [...draft, snapped];
      if (next.length === 3) {
        const a = next[0], b = next[1], p = next[2], len = distance(a, b);
        if (len <= 1e-9) { onNotify('Точки размера не должны совпадать.'); setDraft([]); return; }
        const dimOffset = ((p.x - a.x) * (-(b.y - a.y)) + (p.y - a.y) * (b.x - a.x)) / len;
        addEntity({ id: crypto.randomUUID(), kind: 'dimension', name: `Размер ${entities.filter(v => v.kind === 'dimension').length + 1}`, start: a, end: b, offset: dimOffset });
        setDraft([]);
      } else setDraft(next);
    }
  };

  const addConstructionAxesGrid = () => {
    const stepX = Math.max(1, Number(gridStep.replace(',', '.')) * 12 || 6); // 6 м шаг осей по умолчанию
    const countX = 4;
    const countY = 3;
    const wTot = (countX - 1) * stepX;
    const hTot = (countY - 1) * stepX;
    let axesLayer = layers.find(l => l.name === 'Оси');
    const nextLayers = axesLayer ? layers : [...layers, { id: 'layer-axes', name: 'Оси', color: '#f59e0b', visible: true, locked: false, order: layers.length }];
    if (!axesLayer) { axesLayer = nextLayers[nextLayers.length - 1]; setLayers(nextLayers); }
    const added: DrawingEntity[] = [];
    for (let i = 0; i < countX; i++) {
      const ax = i * stepX;
      added.push({ id: crypto.randomUUID(), kind: 'segment', name: `Ось ${i + 1}`, layerId: axesLayer.id, start: { x: ax, y: -1.5 }, end: { x: ax, y: hTot + 1.5 } });
    }
    const letters = ['А', 'Б', 'В', 'Г', 'Д'];
    for (let j = 0; j < countY; j++) {
      const ay = j * stepX;
      added.push({ id: crypto.randomUUID(), kind: 'segment', name: `Ось ${letters[j] ?? j + 1}`, layerId: axesLayer.id, start: { x: -1.5, y: ay }, end: { x: wTot + 1.5, y: ay } });
    }
    commit([...entities, ...added]);
    onNotify(`Добавлена разбивочная сетка осей 1–${countX} / А–${letters[countY - 1]} с шагом ${fmt(stepX)} м.`);
  };

  const addManualPoint = () => {
    const px = Number(x.replace(',', '.')), py = Number(y.replace(',', '.'));
    if (!Number.isFinite(px) || !Number.isFinite(py)) { onNotify('Введите конечные координаты X и Y.'); return; }
    const raw = { x: px, y: py }, step = Number(gridStep.replace(',', '.'));
    const p = snap ? snapAdvanced(raw, entities, .18, gridSnap && step > 0 ? step : undefined).point : raw;
    addEntity({ id: crypto.randomUUID(), kind: 'point', name: `Точка ${entities.filter(v => v.kind === 'point').length + 1}`, position: p });
  };

  const finishPolyline = (closed = false) => {
    if (draft.length < (closed ? 3 : 2)) { onNotify(closed ? 'Для замкнутого контура нужно минимум три точки.' : 'Для полилинии нужно минимум две точки.'); return; }
    addEntity({ id: crypto.randomUUID(), kind: 'polyline', name: `Полилиния ${entities.filter(v => v.kind === 'polyline').length + 1}`, points: draft, closed });
    setDraft([]);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!projectId) throw new Error('Сначала создайте проект.');
      if (!active) {
        const d = { ...createDrawing({ projectId, name, entities }), layers: structuredClone(layers) };
        await drawingRepository.save(d, { id: crypto.randomUUID(), drawingId: d.id, revision: 1, snapshot: structuredClone(d), createdAt: d.createdAt });
        setDrawingId(d.id);
        onNotify('Чертёж сохранён.');
      } else {
        const nextName = name.trim() || active.name;
        const next = reviseDrawing({ ...active, name: nextName, layers: structuredClone(layers) }, entities);
        await drawingRepository.save({ ...next.drawing, name: nextName, layers: structuredClone(layers) }, next.revision);
        onNotify(`Сохранена ревизия ${next.drawing.revision}.`);
      }
      await refresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось сохранить чертёж.');
    } finally { setBusy(false); }
  };

  const openDrawing = (d: Drawing2D) => {
    setDrawingId(d.id); setProjectId(d.projectId); setName(d.name);
    setEntities(clone(d.entities));
    setLayers(d.layers?.length ? structuredClone(d.layers) : defaultLayers());
    setActiveLayer(d.layers?.[0]?.id ?? 'layer-main');
    setDraft([]); setSelected(null);
    setHistory([clone(d.entities)]); setHistoryIndex(0);
  };

  const deleteSelected = () => {
    if (!selected) return;
    const target = entities.find(e => e.id === selected);
    if (target && layerFor(target.layerId)?.locked) { onNotify('Объект находится на заблокированном слое.'); return; }
    commit(entities.filter(e => e.id !== selected));
    setSelected(null);
  };

  const pointerDown = (e: PointerEvent<SVGSVGElement>) => {
    const p = toCanvas(e.clientX, e.clientY);
    if (tool === 'pan' || e.button === 1 || e.shiftKey) {
      pan.current = { x: p.x, y: p.y, ox: offset.x, oy: offset.y, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (tool === 'select') {
      const target = e.target as SVGElement, id = target.closest('[data-entity]')?.getAttribute('data-entity');
      const entity = entities.find(v => v.id === id);
      if (entity && !layerFor(entity.layerId)?.locked) {
        setSelected(id ?? null);
        drag.current = { id: id!, start: toWorld(e.clientX, e.clientY), original: structuredClone(entity), moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
  };

  const pointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (pan.current) {
      const p = toCanvas(e.clientX, e.clientY);
      if (Math.hypot(p.x - pan.current.x, p.y - pan.current.y) > 2) pan.current.moved = true;
      setOffset({ x: pan.current.ox + p.x - pan.current.x, y: pan.current.oy + p.y - pan.current.y });
      return;
    }
    if (drag.current) {
      const p = toWorld(e.clientX, e.clientY);
      const dx = p.x - drag.current.start.x, dy = p.y - drag.current.start.y;
      if (Math.hypot(dx, dy) > 1e-4) drag.current.moved = true;
      const original = drag.current.original;
      const moved: DrawingEntity = original.kind === 'point'
        ? { ...original, position: { x: original.position.x + dx, y: original.position.y + dy } }
        : (original.kind === 'segment' || original.kind === 'dimension')
          ? { ...original, start: { x: original.start.x + dx, y: original.start.y + dy }, end: { x: original.end.x + dx, y: original.end.y + dy } }
          : { ...original, points: original.points.map(v => ({ x: v.x + dx, y: v.y + dy })) };
      setEntities(old => old.map(v => v.id === moved.id ? moved : v));
      return;
    }
    if (tool !== 'pan') {
      setHoverSnap(resolveCursorPoint(e.clientX, e.clientY));
    }
  };

  const pointerUp = () => {
    if (drag.current) {
      if (drag.current.moved) {
        const changed = entities;
        setHistory(old => [...old.slice(0, historyIndex + 1), clone(changed)].slice(-80));
        setHistoryIndex(i => Math.min(i + 1, 79));
        suppressClick.current = true;
      }
      drag.current = null;
    }
    if (pan.current) { if (pan.current.moved) suppressClick.current = true; pan.current = null; }
  };

  const buildSnapshot = (): Drawing2D => ({
    id: drawingId || 'draft', projectId, name, unit: 'm', entities, layers,
    revision: active?.revision ?? 1, createdAt: active?.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString(),
  });

  const exportSvg = () => {
    const blob = new Blob([drawingToSvg(buildSnapshot())], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `${name.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'drawing'}.svg`; a.click(); URL.revokeObjectURL(url);
  };

  const exportDxf = () => {
    const blob = new Blob([drawingToDxf(buildSnapshot())], { type: 'application/dxf;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `${name.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'drawing'}.dxf`; a.click(); URL.revokeObjectURL(url);
  };

  const importDxf = async (file?: File) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseDxfDocument(text);
      if (parsed.entities.length === 0) {
        onNotify(`В DXF-файле не найдено примитивов (POINT/LINE/LWPOLYLINE/CIRCLE/DIMENSION).${parsed.warnings.length ? ` ${parsed.warnings[0]}` : ''}`);
        return;
      }
      const nextLayers = [...layers];
      const layerIdMap = new Map<string, string>();
      for (const layer of parsed.layers) {
        const existing = nextLayers.find(item => item.name.trim().toLowerCase() === layer.name.trim().toLowerCase());
        if (existing) {
          layerIdMap.set(layer.id, existing.id);
        } else {
          const id = crypto.randomUUID();
          layerIdMap.set(layer.id, id);
          nextLayers.push({ ...layer, id, order: nextLayers.length });
        }
      }
      if (nextLayers.length !== layers.length) setLayers(nextLayers);
      const mapped = parsed.entities.map(entity => ({
        ...entity,
        layerId: entity.layerId ? (layerIdMap.get(entity.layerId) ?? activeLayer) : activeLayer,
      }));
      commit([...entities, ...mapped]);
      onNotify(`Импортировано объектов DXF: ${mapped.length}; слоёв: ${parsed.layers.length}, блоков: ${parsed.blocks}, вставок: ${parsed.inserts}, размеров: ${parsed.dimensions}${parsed.warnings.length ? `. ${parsed.warnings[0]}` : ''}`);
    } catch {
      onNotify('Не удалось прочитать DXF-файл.');
    } finally {
      if (dxfRef.current) dxfRef.current.value = '';
    }
  };

  const printPdf = () => {
    const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const svg = drawingToSvg(buildSnapshot());
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати в PDF.'); return; }
    w.document.write(`<html><head><title>${esc(name)}</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif}h2{font-size:14pt}svg{width:100%;height:auto;max-height:180mm}</style></head><body><h2>${esc(name)}</h2>${svg}<script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  const gostProject = projects.find(p => p.id === projectId);

  const buildGostSheet = () => buildGostSheetSvg(buildSnapshot(), {
    format: gostFormat,
    titleBlock: gostBlock,
    scale: gostScale === 'auto' ? 'auto' : Number(gostScale),
    useLayerColors: gostLayerColors,
    titleBlockData: {
      designation: gostDesignation.trim() || gostProject?.code || '—',
      name: name.trim() || 'Чертёж',
      organization: gostOrganization.trim(),
      stage: gostStage.trim(),
      sheet: Math.max(1, Math.round(Number(gostSheet) || 1)),
      sheetCount: Math.max(1, Math.round(Number(gostSheets) || 1)),
      developer: gostDeveloper.trim(),
      checker: gostChecker.trim(),
      date: gostDate.trim(),
    },
  });

  const exportGostSvg = () => {
    const result = buildGostSheet();
    const blob = new Blob([result.svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'drawing'}_ГОСТ_${gostFormat}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Лист по ГОСТ ${gostFormat} · масштаб 1:${result.scaleDenominator} — SVG сохранён.`);
    if (!result.fits) onNotify('Масштаб не помещается в поле листа — изображение обрезано рамкой поля.');
  };

  const printGostPdf = () => {
    const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const result = buildGostSheet();
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати в PDF.'); return; }
    const legend = result.positions.length
      ? `<h3>Экспликация позиций</h3><table>${result.positions.map(p => `<tr><td>${p.number}</td><td>${esc(p.name)}</td></tr>`).join('')}</table>`
      : '';
    const page = gostFormat === 'A4' ? 'A4 landscape' : 'A3 landscape';
    w.document.write(
      `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(name)} — ГОСТ</title><style>@page{size:${page};margin:0}html,body{margin:0;padding:0}body{font-family:Arial,sans-serif}svg{display:block;width:100%;height:auto}h3{font-size:12pt;margin:12mm 20mm 4mm}table{border-collapse:collapse;margin:0 20mm;font-size:10pt}td,th{border:1px solid #000;padding:4px 8px}td:first-child{text-align:center;width:12mm}</style></head><body>${result.svg}${legend}<script>window.onload=()=>window.print()<\/script></body></html>`,
    );
    w.document.close();
    if (!result.fits) onNotify('Масштаб не помещается в поле листа — изображение обрезано рамкой поля. Выберите «Авто» или меньший масштаб.');
  };

  const updateLayer = (id: string, patch: Partial<DrawingLayer>) => setLayers(old => old.map(l => l.id === id ? { ...l, ...patch } : l));

  return (
    <section className="surface-card drawing-editor">
      <div className="card-title"><div><span className="kicker">ГЕОМЕТРИЯ PRO · 2D / DXF</span><h3>Чертёжный редактор</h3></div><Crosshair size={19} /></div>
      <div className="drawing-toolbar">
        <label className="field-label">Чертёж<select value={drawingId} onChange={e => { const d = drawings.find(v => v.id === e.target.value); if (d) openDrawing(d); else { setDrawingId(''); setEntities([]); setName('Новый чертёж'); setLayers(defaultLayers()); setHistory([[]]); setHistoryIndex(0); } }}><option value="">Новый чертёж</option>{drawings.map(d => <option key={d.id} value={d.id}>{d.name} · р{d.revision}</option>)}</select></label>
        <label className="field-label">Название<input value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="field-label">Проект<select value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      </div>
      <div className="drawing-tools">
        <button className={tool === 'select' ? 'active' : ''} onClick={() => setTool('select')}><MousePointer2 size={15} /> Выбор</button>
        <button className={tool === 'pan' ? 'active' : ''} onClick={() => setTool('pan')} title="Перетаскивание поля рукой (удобно на телефоне)"><Hand size={15} /> Рука</button>
        <button className={tool === 'point' ? 'active' : ''} onClick={() => setTool('point')}><Plus size={15} /> Точка</button>
        <button className={tool === 'segment' ? 'active' : ''} onClick={() => { setTool('segment'); setDraft([]); }}>Отрезок</button>
        <button className={tool === 'polyline' ? 'active' : ''} onClick={() => { setTool('polyline'); setDraft([]); }}>Полилиния</button>
        <button className={tool === 'rect' ? 'active' : ''} onClick={() => { setTool('rect'); setDraft([]); }} title="Прямоугольный контур за 2 клика"><Square size={14} /> Контур</button>
        <button className={tool === 'dimension' ? 'active' : ''} onClick={() => { setTool('dimension'); setDraft([]); }}>Размер</button>
        <button onClick={addConstructionAxesGrid} title="Создать сетку строительных осей 1–4 / А–В"><Grid size={14} /> Оси</button>
        <span className="drawing-tool-spacer" />
        <button title="Отменить" disabled={historyIndex === 0} onClick={undo}><Undo2 size={16} /></button>
        <button title="Повторить" disabled={historyIndex >= history.length - 1} onClick={redo}><Redo2 size={16} /></button>
        <label className="snap-toggle"><input type="checkbox" checked={ortho} onChange={e => setOrtho(e.target.checked)} /> Орто 90°</label>
        <label className="snap-toggle"><input type="checkbox" checked={snap} onChange={e => setSnap(e.target.checked)} /> Узлы</label>
        <label className="snap-toggle"><input type="checkbox" checked={gridSnap} onChange={e => setGridSnap(e.target.checked)} /> Сетка</label>
        <input className="grid-step-input" aria-label="Шаг сетки в метрах" value={gridStep} onChange={e => setGridStep(e.target.value)} title="Шаг сетки, м" />
        <button title="Уменьшить" onClick={() => setScale(v => Math.max(8, v / 1.25))}><ZoomOut size={16} /></button>
        <button title="Увеличить" onClick={() => setScale(v => Math.min(240, v * 1.25))}><ZoomIn size={16} /></button>
        <button title="Подогнать вид" onClick={fitView}><Maximize2 size={16} /></button>
        <button title="Сбросить вид" onClick={() => { setScale(48); setOffset({ x: 500, y: 325 }); }}><Move size={16} /></button>
      </div>
      <div className="drawing-canvas-wrap">
        <svg
          ref={svgRef}
          viewBox="0 0 1000 650"
          role="img"
          aria-label="Двумерная координатная рабочая область"
          style={{ cursor: tool === 'pan' ? 'grab' : 'crosshair' }}
          onClick={onCanvas}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          onWheel={e => { e.preventDefault(); setScale(v => Math.max(8, Math.min(240, v * (e.deltaY < 0 ? 1.12 : .89)))); }}
        >
          <defs>
            {(() => {
              const rawStep = Number(gridStep.replace(',', '.'));
              const cellM = Number.isFinite(rawStep) && rawStep > 0 ? rawStep : 0.5;
              const smallPx = Math.max(8, cellM * scale);
              const largePx = smallPx * 5;
              return (
                <>
                  <pattern id="drawing-grid-small" width={smallPx} height={smallPx} patternUnits="userSpaceOnUse" patternTransform={`translate(${offset.x} ${offset.y})`}><path d={`M ${smallPx} 0 L 0 0 0 ${smallPx}`} fill="none" stroke="currentColor" strokeOpacity=".13" strokeWidth="1" /></pattern>
                  <pattern id="drawing-grid-large" width={largePx} height={largePx} patternUnits="userSpaceOnUse" patternTransform={`translate(${offset.x} ${offset.y})`}><path d={`M ${largePx} 0 L 0 0 0 ${largePx}`} fill="none" stroke="currentColor" strokeOpacity=".26" strokeWidth="1.35" /></pattern>
                </>
              );
            })()}
          </defs>
          <rect width="1000" height="650" fill="url(#drawing-grid-small)" /><rect width="1000" height="650" fill="url(#drawing-grid-large)" />
          <line x1="0" x2="1000" y1={offset.y} y2={offset.y} stroke="#e08c54" strokeOpacity=".65" /><line y1="0" y2="650" x1={offset.x} x2={offset.x} stroke="#65a9d8" strokeOpacity=".65" />
          {entities.map(entity => {
            const l = layerFor(entity.layerId);
            if (l && !l.visible) return null;
            const color = l?.color ?? '#70b7a0';
            if (entity.kind === 'segment') {
              return (
                <g key={entity.id} data-entity={entity.id}>
                  <line x1={offset.x + entity.start.x * scale} y1={offset.y - entity.start.y * scale} x2={offset.x + entity.end.x * scale} y2={offset.y - entity.end.y * scale} stroke={selected === entity.id ? '#e08c54' : color} strokeWidth={selected === entity.id ? 4 : 2.3} />
                  <text x={offset.x + (entity.start.x + entity.end.x) / 2 * scale + 5} y={offset.y - (entity.start.y + entity.end.y) / 2 * scale - 6} fill="currentColor" fontSize="11">{fmt(distance(entity.start, entity.end))} м</text>
                  <line x1={offset.x + entity.start.x * scale} y1={offset.y - entity.start.y * scale} x2={offset.x + entity.end.x * scale} y2={offset.y - entity.end.y * scale} stroke="transparent" strokeWidth="14" />
                </g>
              );
            }
            if (entity.kind === 'dimension') {
              const rawLen = distance(entity.start, entity.end);
              const dimLen = Math.max(rawLen, 1e-9);
              const nx = -(entity.end.y - entity.start.y) / dimLen * entity.offset;
              const ny = (entity.end.x - entity.start.x) / dimLen * entity.offset;
              return (
                <g key={entity.id} data-entity={entity.id}>
                  <line x1={offset.x + entity.start.x * scale} y1={offset.y - entity.start.y * scale} x2={offset.x + entity.end.x * scale} y2={offset.y - entity.end.y * scale} stroke={color} strokeOpacity=".35" strokeDasharray="3 3" />
                  <line x1={offset.x + entity.start.x * scale} y1={offset.y - entity.start.y * scale} x2={offset.x + (entity.start.x + nx) * scale} y2={offset.y - (entity.start.y + ny) * scale} stroke={color} strokeWidth="1.5" />
                  <line x1={offset.x + entity.end.x * scale} y1={offset.y - entity.end.y * scale} x2={offset.x + (entity.end.x + nx) * scale} y2={offset.y - (entity.end.y + ny) * scale} stroke={color} strokeWidth="1.5" />
                  <text x={offset.x + ((entity.start.x + entity.end.x) / 2 + nx) * scale} y={offset.y - ((entity.start.y + entity.end.y) / 2 + ny) * scale - 6} fill={color} fontSize="12" textAnchor="middle">{fmt(rawLen)} м</text>
                  <line x1={offset.x + (entity.start.x + nx) * scale} y1={offset.y - (entity.start.y + ny) * scale} x2={offset.x + (entity.end.x + nx) * scale} y2={offset.y - (entity.end.y + ny) * scale} stroke={selected === entity.id ? '#e08c54' : color} strokeWidth={selected === entity.id ? 4 : 1.5} />
                </g>
              );
            }
            return entity.kind === 'point' ? (
              <g key={entity.id} data-entity={entity.id}>
                <circle cx={offset.x + entity.position.x * scale} cy={offset.y - entity.position.y * scale} r={selected === entity.id ? 6 : 4} fill={selected === entity.id ? '#e08c54' : color} />
                <text x={offset.x + entity.position.x * scale + 8} y={offset.y - entity.position.y * scale - 8} fill="currentColor" fontSize="11">{entity.name} ({fmt(entity.position.x)}; {fmt(entity.position.y)})</text>
                <circle cx={offset.x + entity.position.x * scale} cy={offset.y - entity.position.y * scale} r="11" fill="transparent" />
              </g>
            ) : (
              <g key={entity.id} data-entity={entity.id}>
                <polyline points={entity.points.map(p => `${offset.x + p.x * scale},${offset.y - p.y * scale}`).join(' ') + (entity.closed && entity.points.length ? ` ${offset.x + entity.points[0].x * scale},${offset.y - entity.points[0].y * scale}` : '')} fill={entity.closed ? 'rgba(112,183,160,.08)' : 'none'} stroke={selected === entity.id ? '#e08c54' : color} strokeWidth={selected === entity.id ? 4 : 2.3} />
              </g>
            );
          })}
          {draft.map((p, i) => <circle key={i} cx={offset.x + p.x * scale} cy={offset.y - p.y * scale} r="4" fill="#e08c54" />)}
          {hoverSnap && (
            <g pointerEvents="none">
              <circle cx={offset.x + hoverSnap.point.x * scale} cy={offset.y - hoverSnap.point.y * scale} r={5} fill="none" stroke={hoverSnap.mode !== 'none' ? '#22c55e' : '#38bdf8'} strokeWidth={1.6} />
              {draft.length > 0 && (tool === 'segment' || tool === 'polyline' || tool === 'dimension') && (() => {
                const a = draft[draft.length - 1];
                const b = hoverSnap.point;
                const d = distance(a, b);
                const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
                return (
                  <>
                    <line x1={offset.x + a.x * scale} y1={offset.y - a.y * scale} x2={offset.x + b.x * scale} y2={offset.y - b.y * scale} stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1.6} />
                    <text x={offset.x + ((a.x + b.x) / 2) * scale + 6} y={offset.y - ((a.y + b.y) / 2) * scale - 6} fill="#f59e0b" fontSize="11">{fmt(d)} м ({ang.toFixed(0)}°)</text>
                  </>
                );
              })()}
              {draft.length === 1 && tool === 'rect' && (() => {
                const a = draft[0];
                const b = hoverSnap.point;
                const xMin = Math.min(a.x, b.x), xMax = Math.max(a.x, b.x);
                const yMin = Math.min(a.y, b.y), yMax = Math.max(a.y, b.y);
                return (
                  <>
                    <rect x={offset.x + xMin * scale} y={offset.y - yMax * scale} width={(xMax - xMin) * scale} height={(yMax - yMin) * scale} fill="rgba(245,158,11,0.12)" stroke="#f59e0b" strokeDasharray="4 3" strokeWidth={1.6} />
                    <text x={offset.x + b.x * scale + 8} y={offset.y - b.y * scale - 8} fill="#f59e0b" fontSize="11">{fmt(xMax - xMin)}×{fmt(yMax - yMin)} м ({fmt((xMax - xMin) * (yMax - yMin))} м²)</text>
                  </>
                );
              })()}
            </g>
          )}
        </svg>
        <div className="drawing-coordinate-readout">
          Координаты · м · сетка {gridStep} м · {hoverSnap ? `(${fmt(hoverSnap.point.x)}; ${fmt(hoverSnap.point.y)}) [${hoverSnap.mode}]` : ''} · {entities.length} объектов
        </div>
      </div>
      <div className="drawing-layer-panel">
        <div className="layer-panel-title"><Layers size={15} /> Слои чертежа <button className="layer-add" onClick={() => { const layer: DrawingLayer = { id: crypto.randomUUID(), name: `Слой ${layers.length + 1}`, color: '#b6a0d8', visible: true, locked: false, order: layers.length }; setLayers(old => [...old, layer]); setActiveLayer(layer.id); }}>+ Добавить</button></div>
        {layers.slice().sort((a, b) => a.order - b.order).map(l => (
          <div className={`drawing-layer-row ${activeLayer === l.id ? 'active' : ''}`} key={l.id}>
            <button className="layer-visibility" title={l.visible ? 'Скрыть слой' : 'Показать слой'} onClick={() => updateLayer(l.id, { visible: !l.visible })}>{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
            <input type="color" value={l.color} onChange={e => updateLayer(l.id, { color: e.target.value })} aria-label={`Цвет слоя ${l.name}`} />
            <button className="layer-name" onClick={() => setActiveLayer(l.id)}>{l.name}</button>
            <button className="layer-lock" title={l.locked ? 'Разблокировать' : 'Заблокировать'} onClick={() => updateLayer(l.id, { locked: !l.locked })}>{l.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
          </div>
        ))}
      </div>
      <div className="drawing-bottom">
        <div className="drawing-coordinate-input"><b>Точные координаты точки</b><label>X <input value={x} onChange={e => setX(e.target.value)} inputMode="decimal" /></label><label>Y <input value={y} onChange={e => setY(e.target.value)} inputMode="decimal" /></label><button className="secondary-button" onClick={addManualPoint}><Plus size={14} /> Добавить точку</button></div>
        <div className="drawing-bottom-actions">
          {tool === 'polyline' && <><button className="secondary-button" onClick={() => finishPolyline(false)}>Завершить линию</button><button className="secondary-button" onClick={() => finishPolyline(true)}>Замкнуть контур</button></>}
          {tool === 'dimension' && <span className="geometry-hint">Укажите начало, конец и смещение размерной линии (3 щелчка).</span>}
          {selected && <button className="secondary-button" onClick={deleteSelected}><Trash2 size={14} /> Удалить</button>}
          <button className="secondary-button" onClick={() => dxfRef.current?.click()}><Upload size={14} /> Импорт DXF</button>
          <input ref={dxfRef} type="file" accept=".dxf,text/plain" hidden onChange={e => void importDxf(e.target.files?.[0])} />
          <button className="secondary-button" onClick={exportDxf}><Download size={14} /> DXF</button>
          <button className="secondary-button" onClick={exportSvg}><Download size={14} /> SVG</button>
          <button className="secondary-button" onClick={printPdf}><FileText size={14} /> Печать / PDF</button>
          <button className="primary-button" onClick={() => void save()} disabled={busy || !projects.length}><Save size={15} />{busy ? 'Сохранение…' : active ? `Сохранить р${active.revision + 1}` : 'Сохранить чертёж'}</button>
        </div>
      </div>
      <div className="surface-card settings-section" style={{ marginTop: 12 }}>
        <div className="card-title">
          <div>
            <span className="kicker">ОФОРМЛЕНИЕ ЧЕРТЕЖА · ГОСТ 2.104 / 2.301</span>
            <h3>Лист с рамкой, основной надписью и выносками</h3>
            <p className="muted-copy">Рамка с полями 20/5 мм, штамп по форме 1 (185×55) или 2а (185×15), выноски с номерами позиций для точечных объектов. Штамп заполняется данными проекта и чертежа.</p>
          </div>
          <FileText size={19} />
        </div>
        <div className="form-grid">
          <label>Формат листа
            <select value={gostFormat} onChange={e => setGostFormat(e.target.value as GostSheetFormat)}>
              <option value="A4">A4 (297×210) — альбомный</option>
              <option value="A3">A3 (420×297) — альбомный</option>
            </select>
          </label>
          <label>Основная надпись
            <select value={gostBlock} onChange={e => setGostBlock(e.target.value as GostTitleBlockForm)}>
              <option value="form1">Форма 1 — 185×55 мм</option>
              <option value="form2a">Форма 2а — 185×15 мм</option>
            </select>
          </label>
          <label>Масштаб
            <select value={gostScale} onChange={e => setGostScale(e.target.value)}>
              <option value="auto">Авто (по габаритам чертежа)</option>
              <option value="20">1:20</option>
              <option value="25">1:25</option>
              <option value="50">1:50</option>
              <option value="100">1:100</option>
              <option value="200">1:200</option>
              <option value="500">1:500</option>
              <option value="1000">1:1000</option>
            </select>
          </label>
          <label>Обозначение документа
            <input value={gostDesignation} onChange={e => setGostDesignation(e.target.value)} placeholder={gostProject?.code || 'ЭО-01-КЖ'} />
          </label>
          <label>Организация
            <input value={gostOrganization} onChange={e => setGostOrganization(e.target.value)} placeholder="ООО «Проект»" />
          </label>
          <label>Стадия
            <select value={gostStage} onChange={e => setGostStage(e.target.value)}>
              <option value="">—</option>
              <option value="П">П</option>
              <option value="Р">Р</option>
              <option value="И">И</option>
            </select>
          </label>
          <label>Лист
            <input inputMode="numeric" value={gostSheet} onChange={e => setGostSheet(e.target.value)} />
          </label>
          <label>Листов
            <input inputMode="numeric" value={gostSheets} onChange={e => setGostSheets(e.target.value)} />
          </label>
          <label>Разработал
            <input value={gostDeveloper} onChange={e => setGostDeveloper(e.target.value)} placeholder="Фамилия" />
          </label>
          <label>Проверил
            <input value={gostChecker} onChange={e => setGostChecker(e.target.value)} placeholder="Фамилия" />
          </label>
          <label>Дата
            <input value={gostDate} onChange={e => setGostDate(e.target.value)} placeholder="дд.мм.гггг" />
          </label>
          <label className="snap-toggle" style={{ alignSelf: 'end' }}>
            <input type="checkbox" checked={gostLayerColors} onChange={e => setGostLayerColors(e.target.checked)} /> Цвета слоёв (по умолчанию монохром)
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button className="secondary-button" onClick={printGostPdf}><FileText size={14} /> Печать / PDF по ГОСТ</button>
          <button className="secondary-button" onClick={exportGostSvg}><Download size={14} /> Скачать SVG (ГОСТ)</button>
        </div>
      </div>

      <p className="geometry-hint">Инструмент «Рука» или Shift + перетаскивание перемещают холст (удобно на телефоне). Поддерживается импорт и экспорт ASCII DXF (POINT, LINE, LWPOLYLINE). Координаты в метрах.</p>
    </section>
  );
}
