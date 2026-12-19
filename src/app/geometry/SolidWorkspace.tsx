import { useEffect, useMemo, useState } from 'react';
import { Boxes, History, Plus, Trash2, Weight } from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import type { MaterialDefinition, SolidModel, SolidShape } from '../../core/geometry/solids/model';
import { BUILT_IN_MATERIALS, buildMaterialTakeoff, createSolidModel, reviseSolidModel } from '../../core/geometry/solids/operations';
import { solidRepository } from '../../infrastructure/database/solidRepository';
import { sectionRepository } from '../../infrastructure/database/sectionRepository';
import type { SectionModel } from '../../core/geometry/sections/model';

const fmt = (n: number, digits = 3) => n.toLocaleString('ru-RU', { maximumFractionDigits: digits });
export function SolidWorkspace({ projects, elements, activeProjectId, onNotify }: { projects: Project[]; elements: ConstructionElement[]; activeProjectId?: string; onNotify: (message: string) => void }) {
  const [models, setModels] = useState<SolidModel[]>([]);
  const [materials, setMaterials] = useState<MaterialDefinition[]>([]);
  const [sections, setSections] = useState<SectionModel[]>([]);
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [elementId, setElementId] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<SolidShape['kind']>('box');
  const [materialId, setMaterialId] = useState('material-concrete-general');
  const [a, setA] = useState('4'); const [b, setB] = useState('3'); const [c, setC] = useState('0.2');
  const [sectionId, setSectionId] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [customName, setCustomName] = useState(''); const [customDensity, setCustomDensity] = useState(''); const [customPrice, setCustomPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const refresh = async () => { const [m, mat, sec] = await Promise.all([solidRepository.list(), solidRepository.listMaterials(), sectionRepository.list()]); setModels(m); setMaterials(mat); setSections(sec); };
  useEffect(() => { void (async () => { await solidRepository.seedMaterials(BUILT_IN_MATERIALS); await refresh(); })(); }, []);
  useEffect(() => { if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId); else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? ''); }, [activeProjectId, projects, projectId]);
  useEffect(() => { if (!materials.some(m => m.id === materialId) && materials[0]) setMaterialId(materials[0].id); }, [materials, materialId]);
  const projectSections = useMemo(() => sections.filter(s => s.projectId === projectId), [sections, projectId]);
  useEffect(() => { if (!projectSections.some(s => s.id === sectionId)) setSectionId(projectSections[0]?.id ?? ''); }, [projectSections, sectionId]);
  const selectedMaterial = materials.find(m => m.id === materialId);
  const takeoff = useMemo(() => buildMaterialTakeoff(models, projectId), [models, projectId]);
  const number = (raw: string, label: string) => { const value = Number(raw.replace(',', '.')); if (!Number.isFinite(value) || value <= 0) throw new Error(`${label}: введите число больше нуля.`); return value; };
  const shape = (): SolidShape => {
    if (kind === 'box') return { kind, widthM: number(a, 'Ширина'), heightM: number(b, 'Высота'), depthM: number(c, 'Глубина') };
    if (kind === 'cylinder') return { kind, radiusM: number(a, 'Радиус'), heightM: number(b, 'Высота') };
    const section = projectSections.find(item => item.id === sectionId);
    if (!section) throw new Error('Сначала создайте и сохраните сечение для этого проекта в разделе выше.');
    return { kind, section: section.geometry, lengthM: number(a, 'Длина выдавливания') };
  };
  const save = async () => {
    if (busy) return; setBusy(true);
    try {
      if (!projectId) throw new Error('Сначала создайте проект.');
      if (!selectedMaterial) throw new Error('Выберите материал.');
      const geometry = shape();
      if (elementId && !elements.some(element => element.id === elementId && element.projectId === projectId)) throw new Error('Выбранный конструктивный элемент не принадлежит проекту.');
      if (editing) { const old = models.find(m => m.id === editing); if (!old) throw new Error('Объёмная модель не найдена.'); const result = reviseSolidModel(old, geometry, selectedMaterial, elementId || null, name); await solidRepository.save(result.model, result.revision); onNotify(`Сохранена ревизия объёмной модели ${result.model.revision}.`); }
      else { const model = createSolidModel({ projectId, elementId: elementId || null, name, shape: geometry, material: selectedMaterial }); await solidRepository.save(model, { id: crypto.randomUUID(), solidId: model.id, revision: 1, snapshot: structuredClone(model), createdAt: model.createdAt }); onNotify('Объёмная модель сохранена.'); }
      setEditing(null); setName(''); await refresh();
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось сохранить объёмную модель.'); }
    finally { setBusy(false); }
  };
  const edit = (model: SolidModel) => { setEditing(model.id); setProjectId(model.projectId); setName(model.name); setMaterialId(model.materialId); setElementId(model.elementId ?? ''); setKind(model.shape.kind); if (model.shape.kind === 'box') { setA(String(model.shape.widthM)); setB(String(model.shape.heightM)); setC(String(model.shape.depthM)); } else if (model.shape.kind === 'cylinder') { setA(String(model.shape.radiusM)); setB(String(model.shape.heightM)); } else if (model.shape.kind === 'extruded-section') { setA(String(model.shape.lengthM)); const found = sections.find(s => s.projectId === model.projectId && JSON.stringify(s.geometry) === JSON.stringify(model.shape.kind === 'extruded-section' ? model.shape.section : null)); if (found) setSectionId(found.id); } };
  const addMaterial = async () => { try { const density = number(customDensity, 'Плотность'); const price = customPrice.trim() ? Number(customPrice.replace(',', '.')) : null; if (price !== null && (!Number.isFinite(price) || price < 0)) throw new Error('Цена должна быть неотрицательной.'); if (!customName.trim()) throw new Error('Введите название материала.'); const timestamp = new Date().toISOString(); const material: MaterialDefinition = { id: crypto.randomUUID(), name: customName.trim(), category: 'other', densityKgM3: density, unitPricePerM3: price, isBuiltIn: false, createdAt: timestamp, updatedAt: timestamp }; await solidRepository.saveMaterial(material); setCustomName(''); setCustomDensity(''); setCustomPrice(''); await refresh(); setMaterialId(material.id); onNotify('Материал добавлен в локальный каталог.'); } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось добавить материал.'); } };
  return <section className="surface-card solid-workspace">
    <div className="card-title"><div><span className="kicker">ГЕОМЕТРИЯ PRO · 3D И МАТЕРИАЛЫ</span><h3>Объёмные модели и ведомость материалов</h3></div><Boxes size={19}/></div>
    <p className="geometry-hint">Модуль рассчитывает объём, площадь поверхности, массу по заданной плотности и ориентировочную стоимость. Плотности встроенных материалов являются справочными допущениями, а не нормативными характеристиками конкретной марки или изделия. Перед рабочим расчётом проверьте паспортные данные материала.</p>
    <div className="section-editor-grid">
      <div className="section-editor-fields">
        <label className="field-label">Проект<select value={projectId} onChange={e => { setProjectId(e.target.value); setElementId(''); }}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label className="field-label">Название модели<input value={name} onChange={e => setName(e.target.value)} placeholder="Например, колонна К-1"/></label>
        <label className="field-label">Конструктивный элемент (необязательно)<select value={elementId} onChange={e => setElementId(e.target.value)}><option value="">Без привязки</option>{elements.filter(element => element.projectId === projectId).map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}</select></label>
        <label className="field-label">Геометрия<select value={kind} onChange={e => setKind(e.target.value as SolidShape['kind'])}><option value="box">Параллелепипед</option><option value="cylinder">Цилиндр</option><option value="extruded-section">Выдавливание сечения</option></select></label>
        {kind === 'box' ? <div className="geometry-input-grid"><label className="field-label">Ширина, м<input value={a} onChange={e => setA(e.target.value)}/></label><label className="field-label">Высота, м<input value={b} onChange={e => setB(e.target.value)}/></label><label className="field-label">Глубина, м<input value={c} onChange={e => setC(e.target.value)}/></label></div> : kind === 'cylinder' ? <div className="geometry-input-grid"><label className="field-label">Радиус, м<input value={a} onChange={e => setA(e.target.value)}/></label><label className="field-label">Высота, м<input value={b} onChange={e => setB(e.target.value)}/></label></div> : <><label className="field-label">Сохранённое сечение<select value={sectionId} onChange={e => setSectionId(e.target.value)}>{projectSections.map(s => <option key={s.id} value={s.id}>{s.name} · {fmt(s.metrics.areaM2, 4)} м²</option>)}</select></label><label className="field-label">Длина выдавливания, м<input value={a} onChange={e => setA(e.target.value)}/></label></>}
        <label className="field-label">Материал<select value={materialId} onChange={e => setMaterialId(e.target.value)}>{materials.map(m => <option key={m.id} value={m.id}>{m.name} · {fmt(m.densityKgM3, 0)} кг/м³</option>)}</select></label>
        {selectedMaterial && <div className="geometry-hint">Плотность: {fmt(selectedMaterial.densityKgM3, 1)} кг/м³ · {selectedMaterial.unitPricePerM3 === null ? 'Цена не задана' : `${fmt(selectedMaterial.unitPricePerM3, 2)} за м³`}</div>}
        <div className="section-actions"><button className="primary-button" onClick={() => void save()} disabled={busy || !projects.length}><Plus size={16}/> {busy ? 'Сохранение…' : editing ? 'Сохранить новую ревизию' : 'Сохранить объёмную модель'}</button>{editing && <button className="secondary-button" onClick={() => setEditing(null)}>Отмена</button>}</div>
        <div className="surface-card nested-card"><b>Добавить собственный материал</b><label className="field-label">Название<input value={customName} onChange={e => setCustomName(e.target.value)} placeholder="Например, бетон по паспорту"/></label><div className="geometry-input-grid"><label className="field-label">Плотность, кг/м³<input value={customDensity} onChange={e => setCustomDensity(e.target.value)} inputMode="decimal"/></label><label className="field-label">Цена за м³ (необязательно)<input value={customPrice} onChange={e => setCustomPrice(e.target.value)} inputMode="decimal"/></label></div><button className="secondary-button" onClick={() => void addMaterial()}><Plus size={15}/> Добавить материал</button></div>
      </div>
      <div className="section-list"><b>Сохранённые объёмные модели</b>{models.filter(m => m.projectId === projectId).length === 0 ? <p className="geometry-empty">Для выбранного проекта моделей пока нет.</p> : models.filter(m => m.projectId === projectId).map(model => <article className="geometry-item" key={model.id}><div className="geometry-item-head"><div><b>{model.name}</b><small>{model.materialNameSnapshot} · ревизия {model.revision}</small></div><div className="geometry-actions"><button className="icon-button" title="Новая ревизия" onClick={() => edit(model)}><History size={16}/></button><button className="icon-button" title="Удалить" onClick={() => { if (window.confirm('Удалить объёмную модель и историю ревизий?')) void solidRepository.remove(model.id).then(refresh).then(() => onNotify('Объёмная модель удалена.')); }}><Trash2 size={16}/></button></div></div><div className="geometry-metrics"><span>Объём: {fmt(model.metrics.volumeM3, 5)} м³</span><span>Поверхность: {fmt(model.metrics.surfaceAreaM2, 4)} м²</span><span>Масса: {fmt(model.metrics.massKg, 2)} кг</span>{model.metrics.materialCost !== null && <span>Стоимость: {fmt(model.metrics.materialCost, 2)}</span>}</div></article>)}</div>
    </div>
    <div className="card-title takeoff-heading"><div><span className="kicker">СВОДНАЯ ВЕДОМОСТЬ</span><h3>Объёмы и масса по материалам</h3></div><Weight size={19}/></div>
    {takeoff.length === 0 ? <p className="geometry-empty">Добавьте объёмные модели, чтобы сформировать ведомость.</p> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Материал</th><th>Моделей</th><th>Объём, м³</th><th>Масса, кг</th><th>Стоимость</th></tr></thead><tbody>{takeoff.map(row => <tr key={row.materialId}><td>{row.materialName}</td><td>{row.solidCount}</td><td>{fmt(row.volumeM3, 5)}</td><td>{fmt(row.massKg, 2)}</td><td>{row.estimatedCost === null ? '—' : fmt(row.estimatedCost, 2)}</td></tr>)}</tbody></table></div>}
  </section>;
}
