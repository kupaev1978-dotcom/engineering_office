import { useEffect, useState } from 'react';
import { Calculator, ChevronRight, FileText, History, Layers, Plus, Ruler, Trash2 } from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import type { GeometryModel, GeometryParameters } from '../../core/geometry/model';
import { createGeometryModel, reviseGeometryModel } from '../../core/geometry/operations';
import { geometryRepository } from '../../infrastructure/database/geometryRepository';
import { DrawingEditor } from './DrawingEditor';
import { PlanPdfOverlayViewer } from './PlanPdfOverlayViewer';
import { SectionWorkspace } from './SectionWorkspace';
import { SolidWorkspace } from './SolidWorkspace';
import { GeometryElementSchedule } from './GeometryElementSchedule';
import { TypicalNodesWorkspace } from './TypicalNodesWorkspace';
import { useAppNav } from '../navigation/AppNav';
import { ScreenHeader } from '../navigation/ScreenHeader';

/** Экраны раздела «Геометрия PRO»: хаб с карточками вместо простыни из блоков. */
const GEOMETRY_SCREENS = [
  { id: 'drawing', title: 'Чертёж и ГОСТ', detail: '2D-редактор, слои, размеры, рамка и штамп', Icon: Ruler },
  { id: 'pdf', title: 'Подложка PDF', detail: 'Загрузка плана, разметка и наложения', Icon: FileText },
  { id: 'sections', title: 'Сечения', detail: 'Контуры, площадь, центр тяжести, ревизии', Icon: Layers },
  { id: 'solids', title: '3D-тела', detail: 'Объёмы, массы, спецификация материалов', Icon: Calculator },
  { id: 'nodes', title: 'Типовые узлы', detail: 'Опирание плиты, кровля, узел КМ, опалубка', Icon: Layers },
  { id: 'models', title: 'Модели и ведомость', detail: 'Примитивы, библиотека моделей, сводка', Icon: Calculator },
  { id: 'schedule', title: 'Ведомость по элементам', detail: 'Площади, объёмы и массы по конструкциям', Icon: FileText },
] as const;

type GeometryScreen = typeof GEOMETRY_SCREENS[number]['id'];

const kinds = [
  { id: 'rectangle', label: 'Прямоугольник' },
  { id: 'triangle', label: 'Треугольник (по 3 сторонам)' },
  { id: 'trapezoid', label: 'Трапеция' },
  { id: 'circle', label: 'Круг' },
  { id: 'opening-subtraction', label: 'Площадь с вычетом проёмов' },
  { id: 'segment', label: 'Отрезок' },
  { id: 'rectangular-prism', label: 'Прямоугольный параллелепипед' },
  { id: 'cylinder', label: 'Цилиндр' },
  { id: 'section-prismoid', label: 'Объём между сечениями (A1, A2, L)' },
] as const;
type Kind = typeof kinds[number]['id'];

export function GeometryWorkspace({ projects, elements, activeProjectId, onNotify }: { projects: Project[]; elements: ConstructionElement[]; activeProjectId?: string; onNotify: (message: string) => void }) {
  const nav = useAppNav();
  const screen = (nav.screen ?? '') as GeometryScreen | '';
  const [models, setModels] = useState<GeometryModel[]>([]), [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || ''), [name, setName] = useState(''), [kind, setKind] = useState<Kind>('rectangle');
  const [elementId, setElementId] = useState('');
  const [a, setA] = useState('4'), [b, setB] = useState('3'), [c, setC] = useState('2'), [editing, setEditing] = useState<string | null>(null), [busy, setBusy] = useState(false);

  const refresh = async () => setModels(await geometryRepository.list());
  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId);
    else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? '');
  }, [activeProjectId, projects, projectId]);

  const numeric = (v: string, label: string, allowZero = false) => {
    const n = Number(v.replace(',', '.'));
    if (!Number.isFinite(n) || (allowZero ? n < 0 : n <= 0)) throw new Error(`${label}: введите корректное число.`);
    return n;
  };

  const parameters = (): GeometryParameters => {
    if (kind === 'rectangle') return { kind, width: numeric(a, 'Ширина'), height: numeric(b, 'Высота') };
    if (kind === 'triangle') return { kind, sideA: numeric(a, 'Сторона a'), sideB: numeric(b, 'Сторона b'), sideC: numeric(c, 'Сторона c') };
    if (kind === 'trapezoid') return { kind, baseA: numeric(a, 'Нижнее основание a'), baseB: numeric(b, 'Верхнее основание b'), height: numeric(c, 'Высота h') };
    if (kind === 'circle') return { kind, radius: numeric(a, 'Радиус') };
    if (kind === 'opening-subtraction') return { kind, outerAreaM2: numeric(a, 'Общая площадь'), openingAreaM2: numeric(b, 'Площадь проёма', true), openingCount: Math.round(numeric(c, 'Количество проёмов', true)) };
    if (kind === 'segment') return { kind, start: { x: 0, y: 0 }, end: { x: numeric(a, 'Длина'), y: 0 } };
    if (kind === 'rectangular-prism') return { kind, width: numeric(a, 'Ширина'), height: numeric(b, 'Высота'), depth: numeric(c, 'Глубина') };
    if (kind === 'section-prismoid') return { kind, area1M2: numeric(a, 'Сечение A1'), area2M2: numeric(b, 'Сечение A2'), lengthM: numeric(c, 'Длина участка L') };
    return { kind, radius: numeric(a, 'Радиус'), height: numeric(b, 'Высота') };
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!projectId) throw new Error('Сначала создайте проект.');
      const params = parameters();
      if (elementId && !elements.some(element => element.id === elementId && element.projectId === projectId)) throw new Error('Элемент не принадлежит выбранному проекту.');
      if (editing) {
        const old = models.find(m => m.id === editing);
        if (!old) throw new Error('Модель уже не найдена.');
        if (!name.trim()) throw new Error('Название геометрической модели обязательно.');
        const result = reviseGeometryModel(old, params);
        result.model.name = name.trim();
        result.model.elementId = elementId || null;
        result.revision.snapshot.name = result.model.name;
        result.revision.snapshot.elementId = result.model.elementId;
        await geometryRepository.save(result.model, result.revision);
        onNotify('Новая ревизия геометрии сохранена.');
      } else {
        const model = createGeometryModel({ projectId, elementId: elementId || null, name, parameters: params });
        await geometryRepository.save(model);
        onNotify('Геометрическая модель сохранена.');
      }
      setName(''); setElementId(''); setEditing(null); await refresh();
    } catch (e) { onNotify(e instanceof Error ? e.message : 'Не удалось сохранить модель.'); }
    finally { setBusy(false); }
  };

  const edit = (model: GeometryModel) => {
    setEditing(model.id); setName(model.name); setProjectId(model.projectId); setElementId(model.elementId ?? '');
    setKind(model.kind as Kind);
    const p = model.parameters;
    if (p.kind === 'rectangle') { setA(String(p.width)); setB(String(p.height)); }
    else if (p.kind === 'triangle') { setA(String(p.sideA)); setB(String(p.sideB)); setC(String(p.sideC)); }
    else if (p.kind === 'trapezoid') { setA(String(p.baseA)); setB(String(p.baseB)); setC(String(p.height)); }
    else if (p.kind === 'circle') { setA(String(p.radius)); }
    else if (p.kind === 'opening-subtraction') { setA(String(p.outerAreaM2)); setB(String(p.openingAreaM2)); setC(String(p.openingCount)); }
    else if (p.kind === 'segment') { setA(String(Math.hypot(p.end.x - p.start.x, p.end.y - p.start.y))); }
    else if (p.kind === 'rectangular-prism') { setA(String(p.width)); setB(String(p.height)); setC(String(p.depth)); }
    else if (p.kind === 'section-prismoid') { setA(String(p.area1M2)); setB(String(p.area2M2)); setC(String(p.lengthM)); }
    else if (p.kind === 'cylinder') { setA(String(p.radius)); setB(String(p.height)); }
  };

  const labelA = kind === 'circle' || kind === 'cylinder' ? 'Радиус (м)' : kind === 'segment' ? 'Длина (м)' : kind === 'triangle' ? 'Сторона a (м)' : kind === 'trapezoid' ? 'Основание a (м)' : kind === 'opening-subtraction' ? 'Общая площадь (м²)' : kind === 'section-prismoid' ? 'Площадь сечения A1 (м²)' : 'Ширина (м)';
  const labelB = kind === 'triangle' ? 'Сторона b (м)' : kind === 'trapezoid' ? 'Основание b (м)' : kind === 'opening-subtraction' ? 'Площадь 1 проёма (м²)' : kind === 'section-prismoid' ? 'Площадь сечения A2 (м²)' : 'Высота (м)';
  const labelC = kind === 'triangle' ? 'Сторона c (м)' : kind === 'trapezoid' ? 'Высота h (м)' : kind === 'opening-subtraction' ? 'Число проёмов (шт)' : kind === 'section-prismoid' ? 'Длина участка L (м)' : 'Глубина (м)';
  const showB = kind !== 'circle' && kind !== 'segment';
  const showC = kind === 'rectangular-prism' || kind === 'triangle' || kind === 'trapezoid' || kind === 'opening-subtraction' || kind === 'section-prismoid';

  return <>
    {screen ? (
      <ScreenHeader
        kicker="Конструктор · Геометрия"
        title={GEOMETRY_SCREENS.find(s => s.id === screen)?.title ?? 'Геометрия PRO'}
        subtitle={GEOMETRY_SCREENS.find(s => s.id === screen)?.detail}
        onBack={() => nav.back()}
      />
    ) : (
      <div className="page-heading"><div><div className="breadcrumb">Конструктор / Инструменты</div><h1>Геометрия PRO</h1><p>Параметрические примитивы, треугольники/трапеции, вычитание проёмов, сечения и 3D-объёмы</p></div></div>
    )}

    {!screen && (
      <div className="quick-grid">
        {GEOMETRY_SCREENS.map(card => (
          <button key={card.id} type="button" className="quick-action" onClick={() => nav.go('geometry', card.id)}>
            <span className="quick-icon"><card.Icon size={19} /></span>
            <span>
              <b>{card.title}</b>
              <small>{card.detail}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    )}

    {screen === 'drawing' && <DrawingEditor projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} />}
    {screen === 'pdf' && <PlanPdfOverlayViewer projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} />}
    {screen === 'sections' && <SectionWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} />}
    {screen === 'solids' && <SolidWorkspace projects={projects} elements={elements} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} />}
    {screen === 'nodes' && <TypicalNodesWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} />}
    {screen === 'schedule' && <GeometryElementSchedule projects={projects} elements={elements} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} />}

    {screen === 'models' && <div className="geometry-layout"><section className="surface-card geometry-form"><div className="card-title"><div><span className="kicker">ГЕОМЕТРИЧЕСКАЯ МОДЕЛЬ</span><h3>{editing ? 'Новая ревизия' : 'Создать модель'}</h3></div><Ruler size={19} /></div>
      <label className="field-label">Проект<select value={projectId} onChange={e => { setProjectId(e.target.value); setElementId(''); }}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label className="field-label">Конструктивный элемент<select value={elementId} onChange={e => setElementId(e.target.value)}><option value="">Не привязан</option>{elements.filter(el => el.projectId === projectId).map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
      <label className="field-label">Название<input value={name} onChange={e => setName(e.target.value)} placeholder="Например, откос, плита с проёмом…" /></label>
      <label className="field-label">Тип примитива<select value={kind} onChange={e => setKind(e.target.value as Kind)}>{kinds.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
      <div className="geometry-input-grid">
        <label className="field-label">{labelA}<input inputMode="decimal" value={a} onChange={e => setA(e.target.value)} /></label>
        {showB && <label className="field-label">{labelB}<input inputMode="decimal" value={b} onChange={e => setB(e.target.value)} /></label>}
        {showC && <label className="field-label">{labelC}<input inputMode="decimal" value={c} onChange={e => setC(e.target.value)} /></label>}
      </div>
      <button className="primary-button" onClick={() => void save()} disabled={busy || !projects.length}><Plus size={16} />{busy ? 'Сохранение…' : editing ? 'Сохранить ревизию' : 'Добавить геометрию'}</button>
      {editing && <button className="secondary-button" onClick={() => { setEditing(null); setName(''); setElementId(''); }}>Отменить редактирование</button>}
      <p className="geometry-hint">Линейные размеры в м, площади в м², объём между сечениями по формуле призмы V = L·(A1+A2)/2.</p></section>
      <section className="surface-card"><div className="card-title"><div><span className="kicker">ЛОКАЛЬНАЯ БИБЛИОТЕКА</span><h3>Сохранённые модели</h3></div><Calculator size={19} /></div>{models.length === 0 ? <div className="geometry-empty">{projects.length ? 'Здесь появятся созданные геометрические модели.' : 'Сначала создайте проект в разделе «Проекты и объекты».'}</div> : <div className="geometry-list">{models.map(m => <article className="geometry-item" key={m.id}><div className="geometry-item-head"><div><b>{m.name}</b><small>{projects.find(p => p.id === m.projectId)?.name ?? 'Проект не найден'} · {elements.find(e => e.id === m.elementId)?.code ?? 'Без элемента'} · ревизия {m.revision}</small></div><div className="geometry-actions"><button className="icon-button" title="Создать ревизию" onClick={() => edit(m)}><History size={16} /></button><button className="icon-button" title="Удалить" onClick={() => { if (window.confirm('Удалить модель и её историю ревизий?')) void geometryRepository.remove(m.id).then(refresh).then(() => onNotify('Модель удалена.')); }}><Trash2 size={16} /></button></div></div><div className="geometry-metrics">{m.metrics.lengthM !== undefined && <span>Длина: {m.metrics.lengthM.toLocaleString('ru-RU', { maximumFractionDigits: 4 })} м</span>}{m.metrics.perimeterM !== undefined && <span>Периметр: {m.metrics.perimeterM.toLocaleString('ru-RU', { maximumFractionDigits: 4 })} м</span>}{m.metrics.areaM2 !== undefined && <span>Площадь: {m.metrics.areaM2.toLocaleString('ru-RU', { maximumFractionDigits: 4 })} м²</span>}{m.metrics.volumeM3 !== undefined && <span>Объём: {m.metrics.volumeM3.toLocaleString('ru-RU', { maximumFractionDigits: 4 })} м³</span>}</div></article>)}</div>}</section></div>}
  </>;
}
