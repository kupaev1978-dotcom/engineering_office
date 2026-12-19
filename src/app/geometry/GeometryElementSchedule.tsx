import { useEffect, useMemo, useState } from 'react';
import { Calculator, Link2, RefreshCw } from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import type { GeometryModel } from '../../core/geometry/model';
import type { SolidModel } from '../../core/geometry/solids/model';
import type { CalculationGeometryReference, CalculationValue } from '../../core/calculations/model';
import type { Drawing2D } from '../../core/geometry/editor/model';
import type { SectionModel } from '../../core/geometry/sections/model';
import { compareNumericMetrics } from '../../core/geometry/revisionComparison';
import { drawingRepository } from '../../infrastructure/database/drawingRepository';
import { sectionRepository } from '../../infrastructure/database/sectionRepository';
import { createCalculationTask } from '../../core/calculations/operations';
import { geometryRepository } from '../../infrastructure/database/geometryRepository';
import { solidRepository } from '../../infrastructure/database/solidRepository';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';

const fmt = (value: number, digits = 3) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });

export function GeometryElementSchedule({ projects, elements, activeProjectId, onNotify }: { projects: Project[]; elements: ConstructionElement[]; activeProjectId?: string; onNotify: (message: string) => void }) {
  const [geometry, setGeometry] = useState<GeometryModel[]>([]);
  const [solids, setSolids] = useState<SolidModel[]>([]);
  const [drawings, setDrawings] = useState<Drawing2D[]>([]);
  const [sections, setSections] = useState<SectionModel[]>([]);
  const [compareText, setCompareText] = useState('');
  const [selectedProject, setSelectedProject] = useState(activeProjectId || projects[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    const [g, s, d, sec] = await Promise.all([geometryRepository.list(), solidRepository.list(), drawingRepository.list(), sectionRepository.list()]);
    setGeometry(g); setSolids(s); setDrawings(d); setSections(sec);
  };
  useEffect(() => { void refresh(); }, []);
  useEffect(() => { if (activeProjectId && projects.some(p => p.id === activeProjectId)) setSelectedProject(activeProjectId); else if (!projects.some(p => p.id === selectedProject)) setSelectedProject(projects[0]?.id ?? ''); }, [activeProjectId, projects, selectedProject]);

  const projectElements = elements.filter(element => element.projectId === selectedProject);
  const projectGeometry = geometry.filter(model => model.projectId === selectedProject);
  const projectSolids = solids.filter(model => model.projectId === selectedProject);
  const projectDrawings = drawings.filter(model => model.projectId === selectedProject);
  const projectSections = sections.filter(model => model.projectId === selectedProject);
  const updateGeometryLink = async (model: GeometryModel, elementId: string) => {
    const element = elements.find(item => item.id === elementId);
    if (elementId && (!element || element.projectId !== model.projectId)) { onNotify('Нельзя связать модель с элементом другого проекта.'); return; }
    const updated: GeometryModel = { ...model, elementId: elementId || null, revision: model.revision + 1, updatedAt: new Date().toISOString() };
    await geometryRepository.save(updated, { id: crypto.randomUUID(), modelId: model.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: updated.updatedAt });
    await refresh(); onNotify('Связь геометрической модели обновлена. Создана новая ревизия.');
  };
  const updateSolidLink = async (model: SolidModel, elementId: string) => {
    const element = elements.find(item => item.id === elementId);
    if (elementId && (!element || element.projectId !== model.projectId)) { onNotify('Нельзя связать модель с элементом другого проекта.'); return; }
    const updated: SolidModel = { ...model, elementId: elementId || null, revision: model.revision + 1, updatedAt: new Date().toISOString() };
    await solidRepository.save(updated, { id: crypto.randomUUID(), solidId: model.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: updated.updatedAt });
    await refresh(); onNotify('Связь объёмной модели обновлена. Создана новая ревизия.');
  };
  const updateDrawingLink = async (model: Drawing2D, elementId: string) => {
    const element = elements.find(item => item.id === elementId);
    if (elementId && (!element || element.projectId !== model.projectId)) { onNotify('Чертёж и конструктивный элемент должны принадлежать одному проекту.'); return; }
    const updated: Drawing2D = { ...model, elementId: elementId || null, revision: model.revision + 1, updatedAt: new Date().toISOString() };
    await drawingRepository.save(updated, { id: crypto.randomUUID(), drawingId: model.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: updated.updatedAt });
    await refresh(); onNotify('Связь чертежа обновлена; сохранена новая ревизия.');
  };
  const updateSectionLink = async (model: SectionModel, elementId: string) => {
    const element = elements.find(item => item.id === elementId);
    if (elementId && (!element || element.projectId !== model.projectId)) { onNotify('Сечение и конструктивный элемент должны принадлежать одному проекту.'); return; }
    const updated: SectionModel = { ...model, elementId: elementId || null, revision: model.revision + 1, updatedAt: new Date().toISOString() };
    await sectionRepository.save(updated, { id: crypto.randomUUID(), sectionId: model.id, revision: updated.revision, snapshot: structuredClone(updated), createdAt: updated.updatedAt });
    await refresh(); onNotify('Связь сечения обновлена; сохранена новая ревизия.');
  };
  const compareDrawing = async (model: Drawing2D) => {
    const rows = await drawingRepository.revisions(model.id);
    if (rows.length < 2) { onNotify('Для сравнения нужны минимум две сохранённые ревизии чертежа.'); return; }
    const a = rows[rows.length - 2].snapshot, b = rows[rows.length - 1].snapshot;
    const metrics = (v: Drawing2D) => ({ objectCount: v.entities.length, pointCount: v.entities.filter(e => e.kind === 'point').length, segmentCount: v.entities.filter(e => e.kind === 'segment').length, polylineCount: v.entities.filter(e => e.kind === 'polyline').length, dimensionCount: v.entities.filter(e => e.kind === 'dimension').length, totalSegmentLengthM: v.entities.reduce((sum,e) => sum + (e.kind === 'segment' ? Math.hypot(e.end.x-e.start.x,e.end.y-e.start.y) : 0),0) });
    const changes = compareNumericMetrics(metrics(a), metrics(b));
    setCompareText(`${model.name}: ревизии ${a.revision} → ${b.revision}\n` + changes.map(c => `${c.key}: ${c.before ?? '—'} → ${c.after ?? '—'} (Δ ${c.delta === null ? '—' : c.delta.toLocaleString('ru-RU')})`).join('\n'));
  };
  const compareSection = async (model: SectionModel) => {
    const rows = await sectionRepository.revisions(model.id);
    if (rows.length < 2) { onNotify('Для сравнения нужны минимум две сохранённые ревизии сечения.'); return; }
    const a = rows[rows.length - 2].snapshot, b = rows[rows.length - 1].snapshot;
    const changes = compareNumericMetrics({ areaM2:a.metrics.areaM2, perimeterM:a.metrics.perimeterM, centroidX:a.metrics.centroid.x, centroidY:a.metrics.centroid.y, componentCount:a.metrics.componentCount, holeCount:a.metrics.holeCount }, { areaM2:b.metrics.areaM2, perimeterM:b.metrics.perimeterM, centroidX:b.metrics.centroid.x, centroidY:b.metrics.centroid.y, componentCount:b.metrics.componentCount, holeCount:b.metrics.holeCount });
    setCompareText(`${model.name}: ревизии ${a.revision} → ${b.revision}\n` + changes.map(c => `${c.key}: ${c.before ?? '—'} → ${c.after ?? '—'} (Δ ${c.delta === null ? '—' : c.delta.toLocaleString('ru-RU')})`).join('\n'));
  };
  const summaries = useMemo(() => projectElements.map(element => {
    const gm = projectGeometry.filter(model => model.elementId === element.id);
    const sm = projectSolids.filter(model => model.elementId === element.id);
    return { element, gm, sm, volume: sm.reduce((sum, item) => sum + item.metrics.volumeM3, 0), primitiveVolume: gm.reduce((sum, item) => sum + (item.metrics.volumeM3 ?? 0), 0), mass: sm.reduce((sum, item) => sum + item.metrics.massKg, 0), area: gm.reduce((sum, item) => sum + (item.metrics.areaM2 ?? 0), 0) };
  }), [projectElements, projectGeometry, projectSolids]);

  const createTask = async (elementId: string) => {
    const element = projectElements.find(item => item.id === elementId);
    if (!element) return;
    const gm = projectGeometry.filter(model => model.elementId === elementId);
    const sm = projectSolids.filter(model => model.elementId === elementId);
    if (!gm.length && !sm.length) { onNotify('У элемента пока нет связанных геометрических моделей.'); return; }
    setBusy(true);
    try {
      const references: CalculationGeometryReference[] = [
        ...gm.map(model => ({ sourceKind: 'geometry' as const, sourceId: model.id, sourceName: model.name, revision: model.revision, projectId: model.projectId, elementId, metrics: Object.fromEntries(Object.entries(model.metrics).filter((entry): entry is [string, number] => typeof entry[1] === 'number')) })),
        ...sm.map(model => ({ sourceKind: 'solid' as const, sourceId: model.id, sourceName: model.name, revision: model.revision, projectId: model.projectId, elementId, metrics: { volumeM3: model.metrics.volumeM3, surfaceAreaM2: model.metrics.surfaceAreaM2, massKg: model.metrics.massKg, ...(model.metrics.materialCost === null ? {} : { materialCost: model.metrics.materialCost }) }, materialName: model.materialNameSnapshot, densityKgM3: model.densityKgM3Snapshot })),
      ];
      const inputs: CalculationValue[] = [
        { key: 'element.code', label: 'Код конструктивного элемента', value: element.code },
        { key: 'geometry.modelCount', label: 'Количество геометрических моделей', value: references.length, unitId: 'pcs' },
        { key: 'geometry.solidVolumeM3', label: 'Суммарный объём объёмных моделей', value: sm.reduce((sum, item) => sum + item.metrics.volumeM3, 0), unitId: 'm3' },
        { key: 'geometry.primitiveVolumeM3', label: 'Суммарный объём параметрических примитивов', value: gm.reduce((sum, item) => sum + (item.metrics.volumeM3 ?? 0), 0), unitId: 'm3' },
        { key: 'geometry.massKg', label: 'Суммарная масса связанных тел', value: sm.reduce((sum, item) => sum + item.metrics.massKg, 0), unitId: 'kg' },
        { key: 'geometry.areaM2', label: 'Сумма площадей 2D-моделей (не площадь поверхности тела)', value: gm.reduce((sum, item) => sum + (item.metrics.areaM2 ?? 0), 0), unitId: 'm2' },
      ];
      const task = createCalculationTask({ projectId: selectedProject, elementId, workspace: 'constructor', moduleId: 'geometry-linked', title: `Геометрические данные · ${element.code} · ${element.name}`, engineId: 'engineering-office.geometry-transfer', engineVersion: '1.0.0', inputs, geometryReferences: references });
      await calculationRepository.save(task); onNotify(`Создан черновик расчётной задачи с ${references.length} геометрическими снимками.`);
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось создать расчётную задачу.'); }
    finally { setBusy(false); }
  };

  return <section className="surface-card settings-section geometry-element-schedule">
    <div className="card-title"><div><span className="kicker">ИНТЕГРАЦИЯ ПРОЕКТА</span><h3>Связи геометрии и ведомость элементов</h3></div><Link2 size={19}/></div>
    <p className="geometry-hint">Связывайте параметрические модели и объёмные тела с конструктивными элементами. При передаче в расчётную задачу фиксируются идентификаторы и ревизии источников, метрики и характеристики материала. Изменение исходной модели не переписывает уже созданный черновик.</p>
    <label className="field-label">Проект<select value={selectedProject} onChange={event => setSelectedProject(event.target.value)}>{projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
    {!selectedProject ? <p className="muted-copy">Сначала создайте проект.</p> : <>
      <div className="geometry-link-list">
        <h4>Параметрические модели · {projectGeometry.length}</h4>
        {projectGeometry.length === 0 ? <p className="muted-copy">Нет параметрических моделей.</p> : projectGeometry.map(model => <div className="geometry-link-row" key={model.id}><div><b>{model.name}</b><small>Ревизия {model.revision} · {model.kind}</small></div><select aria-label={`Конструктивный элемент для ${model.name}`} value={model.elementId ?? ''} onChange={event => void updateGeometryLink(model, event.target.value)}><option value="">Не привязан</option>{projectElements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}</select></div>)}
      </div>
      <div className="geometry-link-list">
        <h4>Объёмные модели · {projectSolids.length}</h4>
        {projectSolids.length === 0 ? <p className="muted-copy">Нет объёмных моделей.</p> : projectSolids.map(model => <div className="geometry-link-row" key={model.id}><div><b>{model.name}</b><small>Ревизия {model.revision} · {fmt(model.metrics.volumeM3)} м³ · {model.materialNameSnapshot}</small></div><select aria-label={`Конструктивный элемент для ${model.name}`} value={model.elementId ?? ''} onChange={event => void updateSolidLink(model, event.target.value)}><option value="">Не привязан</option>{projectElements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}</select></div>)}
      </div>
      <div className="geometry-link-list"><h4>Чертежи · {projectDrawings.length}</h4>
        {projectDrawings.length === 0 ? <p className="muted-copy">Нет сохранённых чертежей.</p> : projectDrawings.map(model => <div className="geometry-link-row" key={model.id}><div><b>{model.name}</b><small>Ревизия {model.revision} · {model.entities.length} объектов</small></div><select aria-label={`Элемент для чертежа ${model.name}`} value={model.elementId ?? ''} onChange={event => void updateDrawingLink(model,event.target.value)}><option value="">Не привязан</option>{projectElements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}</select><button className="secondary-button compact-button" onClick={() => void compareDrawing(model)}>Сравнить ревизии</button></div>)}
      </div>
      <div className="geometry-link-list"><h4>Сечения · {projectSections.length}</h4>
        {projectSections.length === 0 ? <p className="muted-copy">Нет сохранённых сечений.</p> : projectSections.map(model => <div className="geometry-link-row" key={model.id}><div><b>{model.name}</b><small>Ревизия {model.revision} · {fmt(model.metrics.areaM2,5)} м² · отверстий {model.metrics.holeCount}</small></div><select aria-label={`Элемент для сечения ${model.name}`} value={model.elementId ?? ''} onChange={event => void updateSectionLink(model,event.target.value)}><option value="">Не привязано</option>{projectElements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}</select><button className="secondary-button compact-button" onClick={() => void compareSection(model)}>Сравнить ревизии</button></div>)}
      </div>
      {compareText && <div className="info-banner"><b>Сравнение последних двух ревизий</b><pre style={{whiteSpace:'pre-wrap',margin:'8px 0 0'}}>{compareText}</pre><button className="secondary-button compact-button" onClick={() => setCompareText('')}>Закрыть сравнение</button></div>}
      <div className="table-wrap"><table className="data-table"><thead><tr><th>Элемент</th><th>Модели</th><th>Объём тел, м³</th><th>Объём примитивов, м³</th><th>Масса тел, кг</th><th>Площадь 2D, м²</th><th/></tr></thead><tbody>{summaries.map(row => <tr key={row.element.id}><td><b>{row.element.code}</b><small>{row.element.name}</small></td><td>{row.gm.length + row.sm.length}</td><td>{fmt(row.volume)}</td><td>{fmt(row.primitiveVolume)}</td><td>{fmt(row.mass, 1)}</td><td>{fmt(row.area)}</td><td><button className="secondary-button compact-button" disabled={busy || (!row.gm.length && !row.sm.length)} onClick={() => void createTask(row.element.id)}><Calculator size={14}/> В расчёт</button></td></tr>)}</tbody></table></div>
      <button className="secondary-button" onClick={() => void refresh()}><RefreshCw size={14}/> Обновить ведомость</button>
    </>}
    <div className="info-banner">Объёмы 3D-тел и параметрических примитивов показываются раздельно, чтобы не скрывать возможное дублирование моделей. Площадь 2D-моделей также суммируется отдельно и не прибавляется к площади поверхности 3D-тел. Суммирование объёмов и масс корректно только для непересекающихся тел; автоматическое выявление геометрических пересечений между разными моделями пока не выполняется. Чертежи и сечения можно привязывать к элементам проекта; их геометрические метрики пока не суммируются с объёмами тел и не передаются в расчётный снимок автоматически.</div>
  </section>;
}
