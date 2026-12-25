import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Boxes, Building2, Check, ChevronRight, Edit3, Layers3, MapPin, Plus, Trash2, X } from 'lucide-react';
import type { Building, ConstructionElement, ConstructionObject, ElementDraft, Level, Project, ProjectRegistry } from '../../core/projects/model';
import { drawingRepository } from '../../infrastructure/database/drawingRepository';
import { sectionRepository } from '../../infrastructure/database/sectionRepository';
import { geometryRepository } from '../../infrastructure/database/geometryRepository';
import { solidRepository } from '../../infrastructure/database/solidRepository';
import { projectRepository } from '../../infrastructure/database/projectRepository';
import { loadRepository } from '../../infrastructure/database/loadRepository';
import { createStarterProjectTemplate } from '../../infrastructure/projects/starterTemplate';
import { StarterKitsGallery } from './StarterKitsGallery';
import type { StarterKitProjectResult } from '../../infrastructure/projects/starterKits';
import { removeEntity, saveBuilding, saveElement, saveLevel, saveObject, saveProject, type RegistryEntity } from '../../core/projects/operations';
import { DomainValidationError } from '../../core/projects/operations';
import { pluralizeRu } from '../../core/units/model';

const elementTypeLabels: Record<ElementDraft['elementType'], string> = {
  column: 'Колонна', beam: 'Балка', slab: 'Плита', wall: 'Стена', foundation: 'Фундамент', stair: 'Лестница', other: 'Другое',
};

type DialogKind = RegistryEntity;
type FormValues = Record<string, string>;

function formDefaults(kind: DialogKind, initial?: Project | ConstructionObject | Building | Level | ConstructionElement): FormValues {
  if (initial) {
    const values: Record<string, unknown> = { ...initial };
    return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === null || value === undefined ? '' : String(value)]));
  }
  if (kind === 'project') return { code: '', name: '', description: '', status: 'active' };
  if (kind === 'object') return { projectId: '', name: '', address: '', description: '', status: 'active' };
  if (kind === 'building') return { projectId: '', objectId: '', name: '', purpose: '' };
  if (kind === 'level') return { projectId: '', buildingId: '', name: '', elevationMm: '', order: '0' };
  return { projectId: '', buildingId: '', levelId: '', code: '', name: '', elementType: 'other' };
}

function EntityDialog({ kind, initial, projectId, objectId, buildingId, registry, onClose, onSave }: {
  kind: DialogKind; initial?: Project | ConstructionObject | Building | Level | ConstructionElement;
  projectId?: string; objectId?: string; buildingId?: string; registry: ProjectRegistry;
  onClose: () => void; onSave: (values: FormValues, id?: string) => void;
}) {
  const [values, setValues] = useState<FormValues>(() => ({ ...formDefaults(kind, initial), ...(projectId ? { projectId } : {}), ...(objectId ? { objectId } : {}), ...(buildingId ? { buildingId } : {}) }));
  const [errors, setErrors] = useState<string[]>([]);
  const title = `${initial ? 'Редактировать' : 'Создать'} ${({ project: 'проект', object: 'объект', building: 'здание', level: 'этаж / уровень', element: 'элемент конструкции' } as const)[kind]}`;
  const set = (key: string, value: string) => setValues(current => ({ ...current, [key]: value }));
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try { onSave(values, initial?.id); } catch (error) { setErrors(error instanceof DomainValidationError ? error.issues : ['Не удалось проверить данные.']); }
  };
  const field = (label: string, key: string, placeholder: string, required = false, type = 'text') => <label className="project-field"><span>{label}{required && <i> *</i>}</span><input type={type} value={values[key] ?? ''} placeholder={placeholder} required={required} onChange={event => set(key, event.target.value)}/></label>;
  const select = (label: string, key: string, options: { value: string; label: string }[], required = false, disabled = false) => <label className="project-field"><span>{label}{required && <i> *</i>}</span><select value={values[key] ?? ''} required={required} disabled={disabled} onChange={event => { set(key, event.target.value); if (key === 'projectId') { set('objectId', ''); set('buildingId', ''); set('levelId', ''); } if (key === 'objectId') { set('buildingId', ''); set('levelId', ''); } if (key === 'buildingId') set('levelId', ''); }}><option value="">Не выбрано</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
  const objects = registry.objects.filter(item => item.projectId === values.projectId);
  const buildings = registry.buildings.filter(item => item.projectId === values.projectId && (!values.objectId || item.objectId === values.objectId));
  const levels = registry.levels.filter(item => item.projectId === values.projectId && (!values.buildingId || item.buildingId === values.buildingId));
  return <div className="project-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><section className="project-modal" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title"><div className="project-modal-head"><div><span className="kicker">КАРТОЧКА ДАННЫХ</span><h2 id="project-dialog-title">{title}</h2></div><button className="icon-button" type="button" aria-label="Закрыть" onClick={onClose}><X size={18}/></button></div><form onSubmit={submit}>
    {kind === 'project' && <>{field('Название проекта', 'name', 'Например, Жилой комплекс «Северный»', true)}{field('Шифр проекта', 'code', 'Например, ЖК-СЕВ-01')}{field('Описание', 'description', 'Краткое описание проекта')}{select('Статус', 'status', [{ value: 'active', label: 'В работе' }, { value: 'archived', label: 'В архиве' }])}</>}
    {kind === 'object' && <>{select('Проект', 'projectId', registry.projects.map(item => ({ value: item.id, label: item.name })), true)}{field('Название объекта', 'name', 'Например, Корпус 1', true)}{field('Адрес', 'address', 'Адрес строительной площадки')}{field('Описание', 'description', 'Назначение и особенности объекта')}{select('Статус', 'status', [{ value: 'active', label: 'В работе' }, { value: 'archived', label: 'В архиве' }])}</>}
    {kind === 'building' && <>{select('Проект', 'projectId', registry.projects.map(item => ({ value: item.id, label: item.name })), true)}{select('Объект строительства', 'objectId', objects.map(item => ({ value: item.id, label: item.name })), true)}{field('Название здания / сооружения', 'name', 'Например, Корпус А', true)}{field('Назначение', 'purpose', 'Жилое, административное, производственное…')}</>}
    {kind === 'level' && <>{select('Проект', 'projectId', registry.projects.map(item => ({ value: item.id, label: item.name })), true)}{select('Здание', 'buildingId', buildings.map(item => ({ value: item.id, label: item.name })), true)}{field('Название уровня', 'name', 'Например, 1 этаж / 0.000', true)}{field('Отметка, мм', 'elevationMm', 'Например, 0 или 3300', false, 'number')}{field('Порядок сортировки', 'order', '0', true, 'number')}</>}
    {kind === 'element' && <>{select('Проект', 'projectId', registry.projects.map(item => ({ value: item.id, label: item.name })), true)}{select('Здание (необязательно)', 'buildingId', buildings.map(item => ({ value: item.id, label: item.name })))}{select('Этаж / уровень (необязательно)', 'levelId', values.buildingId ? levels.filter(item => item.buildingId === values.buildingId).map(item => ({ value: item.id, label: item.name })) : [], false, !values.buildingId)}{field('Марка / код', 'code', 'Например, КЖ-1.1', true)}{field('Наименование', 'name', 'Например, Колонна оси А/1', true)}{select('Тип конструкции', 'elementType', Object.entries(elementTypeLabels).map(([value, label]) => ({ value, label })), true)}</>}
    {errors.length > 0 && <div className="project-form-errors" role="alert">{errors.map(error => <p key={error}>{error}</p>)}</div>}
    <div className="project-modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Отмена</button><button type="submit" className="primary-button"><Check size={16}/> {initial ? 'Сохранить изменения' : 'Создать'}</button></div>
  </form></section></div>;
}

function EntityRow({ title, subtitle, selected, onSelect, onEdit, onDelete }: { title: string; subtitle?: string; selected?: boolean; onSelect?: () => void; onEdit: () => void; onDelete: () => void }) {
  return <div className={`project-entity-row ${selected ? 'selected' : ''}`}><button className="project-entity-main" onClick={onSelect} disabled={!onSelect}><b>{title}</b>{subtitle && <small>{subtitle}</small>}</button><button className="mini-icon-button" aria-label={`Изменить: ${title}`} onClick={onEdit}><Edit3 size={14}/></button><button className="mini-icon-button danger" aria-label={`Удалить: ${title}`} onClick={onDelete}><Trash2 size={14}/></button></div>;
}

export function ProjectsWorkspace({ registry, onChange }: { registry: ProjectRegistry; onChange: (next: ProjectRegistry) => void }) {
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedObjectId, setSelectedObjectId] = useState('');
  const [selectedBuildingId, setSelectedBuildingId] = useState('');
  const [dialog, setDialog] = useState<{ kind: DialogKind; entity?: Project | ConstructionObject | Building | Level | ConstructionElement } | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [kitsOpen, setKitsOpen] = useState(false);
  const [kitSummary, setKitSummary] = useState('');
  const selectedProject = registry.projects.find(item => item.id === selectedProjectId) ?? registry.projects[0];
  const objects = useMemo(() => registry.objects.filter(item => item.projectId === selectedProject?.id), [registry.objects, selectedProject?.id]);
  const selectedObject = objects.find(item => item.id === selectedObjectId) ?? objects[0];
  const buildings = registry.buildings.filter(item => item.objectId === selectedObject?.id);
  const selectedBuilding = buildings.find(item => item.id === selectedBuildingId) ?? buildings[0];
  const levels = registry.levels.filter(item => item.buildingId === selectedBuilding?.id).sort((a, b) => a.order - b.order);
  const elements = registry.elements.filter(item => item.projectId === selectedProject?.id);

  const save = (values: FormValues, existingId?: string) => {
    let next = registry;
    if (dialog?.kind === 'project') next = saveProject(registry, { code: values.code ?? '', name: values.name ?? '', description: values.description ?? '', status: (values.status === 'archived' ? 'archived' : 'active') }, existingId);
    if (dialog?.kind === 'object') next = saveObject(registry, { projectId: values.projectId, name: values.name ?? '', address: values.address ?? '', description: values.description ?? '', status: (values.status === 'archived' ? 'archived' : 'active') }, existingId);
    if (dialog?.kind === 'building') next = saveBuilding(registry, { projectId: values.projectId, objectId: values.objectId, name: values.name ?? '', purpose: values.purpose ?? '' }, existingId);
    if (dialog?.kind === 'level') next = saveLevel(registry, { projectId: values.projectId, buildingId: values.buildingId, name: values.name ?? '', elevationMm: values.elevationMm.trim() === '' ? null : Number(values.elevationMm), order: Number(values.order) }, existingId);
    if (dialog?.kind === 'element') next = saveElement(registry, { projectId: values.projectId, buildingId: values.buildingId || null, levelId: values.levelId || null, code: values.code ?? '', name: values.name ?? '', elementType: (values.elementType || 'other') as ElementDraft['elementType'] }, existingId);
    onChange(next);
    if (dialog?.kind === 'project' && !existingId) setSelectedProjectId(next.projects[next.projects.length - 1].id);
    if (dialog?.kind === 'object' && !existingId) setSelectedObjectId(next.objects[next.objects.length - 1].id);
    if (dialog?.kind === 'building' && !existingId) setSelectedBuildingId(next.buildings[next.buildings.length - 1].id);
    setDialog(null);

  };
  const remove = async (kind: RegistryEntity, id: string, name: string) => {
    let linkedWarning = '';
    if (kind === 'element') {
      const [drawings, sections, geometry, solids, loadActions] = await Promise.all([drawingRepository.list(), sectionRepository.list(), geometryRepository.list(), solidRepository.list(), loadRepository.listActions()]);
      const linked = [drawings.filter(v => v.elementId === id).length, sections.filter(v => v.elementId === id).length, geometry.filter(v => v.elementId === id).length, solids.filter(v => v.elementId === id).length, loadActions.filter(v => v.elementId === id).length];
      const total = linked.reduce((a,b)=>a+b,0);
      if (total) linkedWarning = `\n\nВНИМАНИЕ: к элементу привязано ${total} записей: чертежей — ${linked[0]}, сечений — ${linked[1]}, геометрических моделей — ${linked[2]}, объёмных тел — ${linked[3]}, нагрузок — ${linked[4]}. Они останутся в проекте, а привязка к удалённому элементу будет снята.`;
    }
    const dependentMessage = kind === 'project' ? 'Будут удалены связанные объекты, здания, этажи, элементы, чертежи, модели, нагрузки и расчёты проекта.' : kind === 'object' ? 'Будут удалены здания, этажи и элементы этого объекта.' : kind === 'building' ? 'Будут удалены этажи и связанные элементы.' : kind === 'level' ? 'Связанные элементы останутся, но потеряют привязку к уровню.' : 'Элемент будет удалён.';
    if (!window.confirm(`Удалить «${name}»?\n${dependentMessage}${linkedWarning}`)) return;
    const next = removeEntity(registry, kind, id);
    if (kind === 'project') {
      await projectRepository.deleteProjectData(id);
    } else {
      const remainingIds = new Set(next.elements.map(item => item.id));
      const removedElementIds = registry.elements.filter(item => !remainingIds.has(item.id)).map(item => item.id);
      if (removedElementIds.length) await projectRepository.unlinkDeletedElements(removedElementIds);
    }
    onChange(next);
    if (kind === 'project') { setSelectedProjectId(''); setSelectedObjectId(''); setSelectedBuildingId(''); }
    if (kind === 'object') { setSelectedObjectId(''); setSelectedBuildingId(''); }
    if (kind === 'building') setSelectedBuildingId('');

  };

  return <div className="projects-workspace">
    <div className="page-heading"><div><div className="breadcrumb">Рабочее пространство <ChevronRight size={13}/> Проекты</div><h1>Проекты и объекты</h1><p>Структура строительных проектов, зданий, уровней и конструктивных элементов.</p></div><div className="section-actions"><button className="secondary-button" onClick={() => setKitsOpen(true)}><Boxes size={16}/> Стартовые наборы</button><button className="secondary-button" disabled={templateBusy} onClick={() => { setTemplateBusy(true); void createStarterProjectTemplate(registry).then(res => { onChange(res.nextRegistry); setSelectedProjectId(res.projectId); }).finally(() => setTemplateBusy(false)); }}><Layers3 size={16}/> {templateBusy ? 'Создание…' : 'Учебный шаблон'}</button><button className="primary-button" onClick={() => setDialog({ kind: 'project' })}><Plus size={17}/> Новый проект</button></div></div>
    <div className="project-data-notice saved"><span className="notice-dot"/><div><b>Локальное сохранение включено</b><span>Изменения записываются в IndexedDB этого браузера. Для переноса данных на другое устройство используйте ZIP-резервную копию в настройках.</span></div></div>
    {kitSummary && <div className="starter-kit-created" role="status"><Check size={16}/><span><b>Проект создан из стартового набора.</b> {kitSummary}</span><button className="mini-icon-button" type="button" aria-label="Скрыть сообщение" onClick={() => setKitSummary('')}><X size={14}/></button></div>}
    <div className="project-workspace-grid">
      <section className="surface-card project-column project-list-column"><div className="project-section-head"><div><span className="kicker">РЕЕСТР</span><h3>Проекты <em>{registry.projects.length}</em></h3></div><button className="round-add" aria-label="Добавить проект" onClick={() => setDialog({ kind: 'project' })}><Plus size={16}/></button></div>
        {registry.projects.length === 0 ? <div className="project-mini-empty"><Building2 size={24}/><b>Проектов пока нет</b><span>Создайте первый проект, чтобы начать формировать структуру, или возьмите готовый стартовый набор по типу объекта.</span><div className="starter-empty-actions"><button className="secondary-button" onClick={() => setDialog({ kind: 'project' })}><Plus size={15}/> Создать проект</button><button className="secondary-button" onClick={() => setKitsOpen(true)}><Boxes size={15}/> Из стартового набора</button></div></div> : registry.projects.map(project => <EntityRow key={project.id} title={project.name} subtitle={project.code || (project.status === 'archived' ? 'В архиве' : 'Без шифра')} selected={selectedProject?.id === project.id} onSelect={() => { setSelectedProjectId(project.id); setSelectedObjectId(''); setSelectedBuildingId(''); }} onEdit={() => setDialog({ kind: 'project', entity: project })} onDelete={() => remove('project', project.id, project.name)}/>) }
      </section>
      <section className="surface-card project-column"><div className="project-section-head"><div><span className="kicker">СОСТАВ ПРОЕКТА</span><h3>Объекты <em>{objects.length}</em></h3></div><button className="round-add" aria-label="Добавить объект" disabled={!selectedProject} onClick={() => setDialog({ kind: 'object' })}><Plus size={16}/></button></div>
        {!selectedProject ? <div className="project-column-hint">Выберите или создайте проект.</div> : objects.length === 0 ? <div className="project-column-hint">В проекте пока нет объектов. Добавьте площадку или объект строительства.</div> : objects.map(object => <EntityRow key={object.id} title={object.name} subtitle={object.address || 'Адрес не указан'} selected={selectedObject?.id === object.id} onSelect={() => { setSelectedObjectId(object.id); setSelectedBuildingId(''); }} onEdit={() => setDialog({ kind: 'object', entity: object })} onDelete={() => remove('object', object.id, object.name)}/>) }
        <div className="project-section-head subhead"><div><span className="kicker">ОБЪЕКТ</span><h3>Здания <em>{buildings.length}</em></h3></div><button className="round-add" aria-label="Добавить здание" disabled={!selectedObject} onClick={() => setDialog({ kind: 'building' })}><Plus size={16}/></button></div>
        {!selectedObject ? <div className="project-column-hint">Выберите объект строительства.</div> : buildings.length === 0 ? <div className="project-column-hint">Добавьте здание или сооружение.</div> : buildings.map(building => <EntityRow key={building.id} title={building.name} subtitle={building.purpose || 'Назначение не указано'} selected={selectedBuilding?.id === building.id} onSelect={() => setSelectedBuildingId(building.id)} onEdit={() => setDialog({ kind: 'building', entity: building })} onDelete={() => remove('building', building.id, building.name)}/>) }
      </section>
      <section className="surface-card project-column"><div className="project-section-head"><div><span className="kicker">ВЫБРАННОЕ ЗДАНИЕ</span><h3>Этажи и уровни <em>{levels.length}</em></h3></div><button className="round-add" aria-label="Добавить этаж" disabled={!selectedBuilding} onClick={() => setDialog({ kind: 'level' })}><Plus size={16}/></button></div>
        {!selectedBuilding ? <div className="project-column-hint">Выберите здание, чтобы управлять его этажами.</div> : levels.length === 0 ? <div className="project-column-hint">Добавьте этажи, отметки и уровни здания.</div> : levels.map(level => <EntityRow key={level.id} title={level.name} subtitle={`${level.elevationMm === null ? 'Отметка не задана' : `${level.elevationMm} мм`} · порядок ${level.order}`} onEdit={() => setDialog({ kind: 'level', entity: level })} onDelete={() => remove('level', level.id, level.name)}/>) }
        <div className="project-section-head subhead"><div><span className="kicker">КОНСТРУКТИВНАЯ МОДЕЛЬ</span><h3>Элементы <em>{elements.length}</em></h3></div><button className="round-add" aria-label="Добавить конструктивный элемент" disabled={!selectedProject} onClick={() => setDialog({ kind: 'element' })}><Plus size={16}/></button></div>
        {!selectedProject || elements.length === 0 ? <div className="project-column-hint">Здесь будут колонны, балки, плиты, стены и другие элементы проекта.</div> : <div className="element-list">{elements.map(element => { const building = registry.buildings.find(item => item.id === element.buildingId); const level = registry.levels.find(item => item.id === element.levelId); return <EntityRow key={element.id} title={`${element.code} · ${element.name}`} subtitle={`${elementTypeLabels[element.elementType]}${building ? ` · ${building.name}` : ''}${level ? ` · ${level.name}` : ''}`} onEdit={() => setDialog({ kind: 'element', entity: element })} onDelete={() => remove('element', element.id, element.code)}/>; })}</div> }
      </section>
    </div>
    <div className="project-summary-strip"><div><Layers3 size={17}/><span><b>{registry.projects.length}</b> {pluralizeRu(registry.projects.length, 'проект', 'проекта', 'проектов')}</span></div><div><Building2 size={17}/><span><b>{registry.objects.length}</b> {pluralizeRu(registry.objects.length, 'объект', 'объекта', 'объектов')}</span></div><div><MapPin size={17}/><span><b>{registry.buildings.length}</b> {pluralizeRu(registry.buildings.length, 'здание', 'здания', 'зданий')}</span></div><div><Layers3 size={17}/><span><b>{registry.levels.length}</b> {pluralizeRu(registry.levels.length, 'уровень', 'уровня', 'уровней')}</span></div><div><Check size={17}/><span><b>{registry.elements.length}</b> {pluralizeRu(registry.elements.length, 'элемент', 'элемента', 'элементов')}</span></div></div>
    {dialog && <EntityDialog kind={dialog.kind} initial={dialog.entity} projectId={selectedProject?.id} objectId={selectedObject?.id} buildingId={selectedBuilding?.id} registry={registry} onClose={() => setDialog(null)} onSave={save}/>}
    {kitsOpen && <StarterKitsGallery registry={registry} onClose={() => setKitsOpen(false)} onCreated={(result: StarterKitProjectResult) => { onChange(result.nextRegistry); setSelectedProjectId(result.projectId); setSelectedObjectId(''); setSelectedBuildingId(''); setKitsOpen(false); setKitSummary(result.summary); }} />}
  </div>;
}
