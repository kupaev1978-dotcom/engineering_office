import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Download, FileText, Layers, Plus, Trash2, Upload } from 'lucide-react';
import type { ConstructionElement, ElementType } from '../../core/projects/model';
import {
  INSPECTION_STATUS_LABELS,
  type FieldInspectionRecord,
  type InspectionStatus,
  type WorkVolumeItem,
} from '../../core/pto/model';
import type { IfcModelRecord } from '../../core/ifc/model';
import {
  buildInspectionFromIfcElement,
  buildWorkItemFromIfcElement,
  createIfcModelRecord,
  filterIfcModelElements,
  parseIfcBytes,
  summarizeIfcModel,
  toggleIfcElementInspection,
  updateIfcElement,
} from '../../core/ifc/ifcImport';
import { ifcRepository } from '../../infrastructure/database/ifcRepository';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { buildIfcModelBcfZip } from '../../core/ifc/bcfExport';

const stamp = () => new Date().toISOString();

const ELEMENT_TYPE_LABELS: Record<ElementType, string> = {
  column: 'Колонна',
  beam: 'Балка / ригель',
  slab: 'Плита / покрытие',
  wall: 'Стена',
  foundation: 'Фундамент / свая',
  stair: 'Лестница / марш',
  other: 'Прочее',
};

const ELEMENT_TYPES: readonly ElementType[] = ['column', 'beam', 'slab', 'wall', 'foundation', 'stair', 'other'];

const fmt = (value: number | null | undefined, digits = 2): string => (
  typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits })
    : '—'
);

/** Экран «BIM/IFC»: импорт IFC, объёмы и свойства элементов, привязка замечаний и ВОР к модели. */
export function IfcModelPanel({
  projectId,
  projectName,
  elements,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [models, setModels] = useState<IfcModelRecord[]>([]);
  const [inspections, setInspections] = useState<FieldInspectionRecord[]>([]);
  const [workItems, setWorkItems] = useState<WorkVolumeItem[]>([]);
  const [selectedModelId, setSelectedModelId] = useState('');
  const [selectedElementId, setSelectedElementId] = useState('');
  const [modelName, setModelName] = useState('');
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<ElementType | 'all'>('all');
  const [storeyFilter, setStoreyFilter] = useState('all');
  const [onlyQuantities, setOnlyQuantities] = useState(false);
  const [inspTitle, setInspTitle] = useState('');
  const [inspResponsible, setInspResponsible] = useState('');
  const [inspDueDate, setInspDueDate] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = async (): Promise<void> => {
    if (!projectId) {
      setModels([]);
      setInspections([]);
      setWorkItems([]);
      setSelectedModelId('');
      return;
    }
    const [modelRows, inspectionRows, workRows] = await Promise.all([
      ifcRepository.list(projectId),
      ptoRepository.listInspections(projectId),
      ptoRepository.listWorkItems(projectId),
    ]);
    setModels(modelRows);
    setInspections(inspectionRows);
    setWorkItems(workRows);
    setSelectedModelId(current => (modelRows.some(model => model.id === current)
      ? current
      : modelRows[modelRows.length - 1]?.id ?? ''));
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (active) await load();
      } catch {
        if (active) onNotify('Не удалось загрузить модели IFC проекта.');
      }
    })();
    return () => { active = false; };
  }, [projectId]);

  const activeModel = models.find(model => model.id === selectedModelId) ?? null;
  const summary = useMemo(() => summarizeIfcModel(activeModel), [activeModel]);
  const filteredElements = useMemo(
    () => (activeModel
      ? filterIfcModelElements(activeModel, {
        query: search,
        elementType: typeFilter,
        storeyName: storeyFilter,
        onlyQuantities,
      })
      : []),
    [activeModel, search, typeFilter, storeyFilter, onlyQuantities],
  );
  const selectedElement = activeModel?.elements.find(element => element.id === selectedElementId) ?? null;
  const linkedInspections = selectedElement
    ? selectedElement.inspectionIds
      .map(id => inspections.find(record => record.id === id))
      .filter((record): record is FieldInspectionRecord => Boolean(record))
    : [];
  const linkableInspections = selectedElement
    ? inspections.filter(record => !selectedElement.inspectionIds.includes(record.id))
    : [];
  const linkedWorkItem = selectedElement?.workItemId
    ? workItems.find(item => item.id === selectedElement.workItemId) ?? null
    : null;
  const linkedProjectElement = selectedElement?.linkedProjectElementId
    ? elements.find(element => element.id === selectedElement.linkedProjectElementId) ?? null
    : null;

  useEffect(() => {
    if (!selectedElement) {
      setInspTitle('');
      return;
    }
    setInspTitle(`${selectedElement.name}: замечание`);
  }, [selectedElementId]);

  useEffect(() => {
    if (selectedElementId && activeModel && !activeModel.elements.some(element => element.id === selectedElementId)) {
      setSelectedElementId('');
    }
  }, [activeModel, selectedElementId]);

  const saveModel = async (next: IfcModelRecord): Promise<void> => {
    const existing = models.find(model => model.id === next.id);
    const toSave: IfcModelRecord = {
      ...next,
      updatedAt: stamp(),
      revision: existing ? existing.revision + 1 : (next.revision || 1),
    };
    await ifcRepository.save(toSave);
    setModels(previous => previous.map(model => (model.id === toSave.id ? toSave : model)));
    await onChanged?.();
  };

  const importIfc = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (!projectId) {
      onNotify('Сначала выберите проект.');
      return;
    }
    if (file.name.toLowerCase().endsWith('.ifczip')) {
      onNotify('Файл IFCZIP — распакуйте архив и загрузите файл .ifc.');
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = parseIfcBytes(file.name, bytes);
      if (result.elements.length === 0) {
        onNotify(`В IFC не найдено элементов. ${result.warnings.join(' ')}`);
        return;
      }
      const record = createIfcModelRecord({
        projectId,
        fileName: file.name,
        name: modelName.trim() || undefined,
        result,
      });
      await ifcRepository.save(record);
      await load();
      setSelectedModelId(record.id);
      setModelName('');
      setSelectedElementId('');
      await onChanged?.();
      onNotify(`IFC импортирован: элементов ${result.stats.elementCount}, с объёмами ${result.stats.withQuantities}, со свойствами ${result.stats.withProperties}, этажей ${result.stats.storeys}.${result.warnings.length ? ` ${result.warnings[0]}` : ''}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось импортировать IFC.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const deleteModel = async (model: IfcModelRecord): Promise<void> => {
    if (!window.confirm(`Удалить модель IFC «${model.name}» и её привязки?`)) return;
    setBusy(true);
    try {
      await ifcRepository.delete(model.id);
      await load();
      setSelectedElementId('');
      await onChanged?.();
      onNotify('Модель IFC удалена.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить модель IFC.');
    } finally {
      setBusy(false);
    }
  };

  const patchSelectedElement = async (
    patch: Partial<Pick<NonNullable<typeof selectedElement>, 'linkedProjectElementId' | 'workItemId' | 'inspectionIds'>>,
  ): Promise<void> => {
    if (!activeModel || !selectedElement) return;
    const next = updateIfcElement(activeModel, selectedElement.id, patch);
    await saveModel(next);
  };

  const createWorkItem = async (): Promise<void> => {
    if (!activeModel || !selectedElement) return;
    setBusy(true);
    try {
      const item = buildWorkItemFromIfcElement({ element: selectedElement, projectId });
      await ptoRepository.saveWorkItem(item);
      setWorkItems(previous => [...previous.filter(row => row.id !== item.id), item]);
      await saveModel(updateIfcElement(activeModel, selectedElement.id, { workItemId: item.id }));
      onNotify(`Позиция ВОР ${item.code} создана по IFC: ${fmt(item.plannedQuantity, 4)} ${item.unitLabel}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось создать позицию ВОР.');
    } finally {
      setBusy(false);
    }
  };

  const createInspection = async (): Promise<void> => {
    if (!activeModel || !selectedElement) return;
    setBusy(true);
    try {
      const record = buildInspectionFromIfcElement({
        element: selectedElement,
        projectId,
        title: inspTitle,
        responsible: inspResponsible,
        dueDate: inspDueDate || null,
      });
      await ptoRepository.saveInspection(record);
      setInspections(previous => [...previous, record]);
      await saveModel(updateIfcElement(activeModel, selectedElement.id, {
        inspectionIds: [...selectedElement.inspectionIds, record.id],
      }));
      setInspResponsible('');
      setInspDueDate('');
      onNotify(`Замечание «${record.title}» создано и привязано к элементу IFC.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось создать замечание.');
    } finally {
      setBusy(false);
    }
  };

  const changeInspectionStatus = async (record: FieldInspectionRecord, status: InspectionStatus): Promise<void> => {
    const next: FieldInspectionRecord = {
      ...record,
      status,
      updatedAt: stamp(),
      revision: record.revision + 1,
    };
    await ptoRepository.saveInspection(next);
    setInspections(previous => previous.map(item => (item.id === next.id ? next : item)));
    await onChanged?.();
  };

  const exportBcf = async (): Promise<void> => {
    if (!activeModel) return;
    try {
      const result = buildIfcModelBcfZip({ model: activeModel, inspections });
      const outcome = await deliverExportFile(result.blob, result.fileName, false, `BCF · ${activeModel.name}`);
      if (outcome === 'downloaded' || outcome === 'shared') {
        onNotify(`BCF-файл ${result.fileName} (тем: ${result.topicsCount}) сохранён.`);
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить BCF.');
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">BIM / IFC МОДЕЛЬ</span>
            <h3>Импорт IFC и привязка к ВОР и замечаниям</h3>
          </div>
          <Box size={19} />
        </div>
        <p className="muted-copy" style={{ marginTop: 10 }}>
          Выберите проект — модели IFC, привязки к ВОР и замечаниям хранятся по проекту.
        </p>
      </section>
    );
  }

  const storeyOptions = Array.from(new Set(activeModel?.elements.map(element => element.storeyName ?? '') ?? []));
  const shownElements = filteredElements.slice(0, 300);
  const projectElements = elements.filter(element => element.projectId === projectId);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">BIM / IFC · ИМПОРТ МОДЕЛИ</span>
            <h3>Элементы, объёмы и свойства IFC с привязкой к ПТО</h3>
            <p className="muted-copy">
              Проект «{projectName}». Импорт IFC (IFC2x3 / IFC4 STEP) извлекает элементы, этажи, объёмы (IfcElementQuantity:
              NetVolume, NetArea, Length, Weight, Count) и свойства (IfcPropertySet). Геометрия не тесселируется, а
              координаты размещения считаются суммой смещений без поворотов — это указывается честно в предупреждениях и карточке элемента.
            </p>
          </div>
          <Box size={19} />
        </div>
        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label>
            Название модели (необязательно)
            <input value={modelName} onChange={event => setModelName(event.target.value)} placeholder="Из файла .ifc" />
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" disabled={busy} onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> {busy ? 'Обработка…' : 'Импортировать IFC (.ifc)'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".ifc,application/octet-stream,text/plain"
            hidden
            onChange={event => void importIfc(event.target.files?.[0])}
          />
        </div>
        {models.length > 0 && (
          <div className="geometry-list" style={{ marginTop: 12 }}>
            {models.map(model => {
              const modelSummary = summarizeIfcModel(model);
              const active = model.id === selectedModelId;
              return (
                <article
                  key={model.id}
                  className="geometry-item"
                  data-record-id={model.id}
                  style={active ? { borderColor: '#60a5fa' } : undefined}
                >
                  <div className="geometry-item-head">
                    <div>
                      <b>{model.name}</b>
                      <small>
                        {model.fileName} · {model.schema} · элементов {modelSummary.elementsTotal}
                        {modelSummary.linkedWorkItems > 0 ? ` · ВОР: ${modelSummary.linkedWorkItems}` : ''}
                        {modelSummary.linkedInspections > 0 ? ` · замечаний: ${modelSummary.linkedInspections}` : ''}
                        {model.warnings.length > 0 ? ` · предупреждений: ${model.warnings.length}` : ''}
                      </small>
                    </div>
                    <div className="section-actions">
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => {
                          setSelectedModelId(model.id);
                          setSelectedElementId('');
                          setStoreyFilter('all');
                          setTypeFilter('all');
                          setSearch('');
                        }}
                      >
                        {active ? 'Открыта' : 'Открыть'}
                      </button>
                      <button
                        type="button"
                        className="mini-icon-button danger"
                        title="Удалить модель IFC"
                        disabled={busy}
                        onClick={() => void deleteModel(model)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {activeModel && (
        <>
          <div className="metric-grid">
            <div className="metric-card">
              <span>Элементов IFC</span>
              <b>{summary.elementsTotal}</b>
              <small>с объёмами: {summary.elementsWithQuantities} · свойствами: {summary.elementsWithProperties}</small>
            </div>
            <div className="metric-card">
              <span>Объём по IFC</span>
              <b>{fmt(summary.totalVolumeM3, 2)} м³</b>
              <small>площадь: {fmt(summary.totalAreaM2, 2)} м²</small>
            </div>
            <div className="metric-card">
              <span>Привязки к ПТО</span>
              <b>{summary.linkedWorkItems + summary.linkedInspections}</b>
              <small>ВОР: {summary.linkedWorkItems} · замечаний: {summary.linkedInspections}</small>
            </div>
            <div className="metric-card">
              <span>Этажи и координаты</span>
              <b>{summary.storeys.length}</b>
              <small>с размещением: {summary.elementsWithPlacement}</small>
            </div>
          </div>

          {activeModel.warnings.length > 0 && (
            <div className="info-banner">
              <b>Предупреждения импорта IFC ({activeModel.warnings.length}):</b>
              <ul style={{ margin: '6px 0 0 18px' }}>
                {activeModel.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
              </ul>
            </div>
          )}

          <div className="section-actions">
            <button type="button" className="secondary-button" disabled={summary.linkedInspections === 0} onClick={() => void exportBcf()}>
              <Download size={15} /> BCF-экспорт замечаний ({summary.linkedInspections})
            </button>
            <span className="muted-copy">
              BCF 2.1 (.bcfzip): темы замечаний и выделение элементов модели по IfcGuid для Revit / Navisworks / Solibri.
            </span>
          </div>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ЭЛЕМЕНТЫ МОДЕЛИ · {activeModel.name}</span>
                <h3>Объёмы, свойства и привязка к ВОР и замечаниям</h3>
              </div>
              <Layers size={18} />
            </div>
            <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
              <label>
                Поиск по названию, марке, свойствам
                <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Колонна, КЖ-1, B25…" />
              </label>
              <label>
                Тип элемента
                <select value={typeFilter} onChange={event => setTypeFilter(event.target.value as ElementType | 'all')}>
                  <option value="all">Все типы</option>
                  {ELEMENT_TYPES.map(type => (
                    <option key={type} value={type}>{ELEMENT_TYPE_LABELS[type]} ({summary.byType[type]})</option>
                  ))}
                </select>
              </label>
              <label>
                Этаж
                <select value={storeyFilter} onChange={event => setStoreyFilter(event.target.value)}>
                  <option value="all">Все этажи</option>
                  {storeyOptions.map(storey => (
                    <option key={storey || '__none'} value={storey}>{storey || 'Без этажа'}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="checkbox"
                  checked={onlyQuantities}
                  onChange={event => setOnlyQuantities(event.target.checked)}
                  style={{ width: 'auto' }}
                />
                Только элементы с объёмами/количествами
              </label>
            </div>
            <p className="muted-copy" style={{ marginTop: 8 }}>
              Найдено элементов: {filteredElements.length}
              {filteredElements.length > shownElements.length ? ` (показаны первые ${shownElements.length})` : ''}.
              Нажмите строку элемента, чтобы открыть свойства и привязки.
            </p>
            {filteredElements.length === 0 ? (
              <p className="muted-copy">По выбранным фильтрам элементов нет.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Элемент</th>
                      <th>Тип</th>
                      <th>Этаж</th>
                      <th>Объём / площадь</th>
                      <th>Привязки</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownElements.map(element => {
                      const elementWork = element.workItemId ? workItems.find(item => item.id === element.workItemId) : null;
                      const projectElement = element.linkedProjectElementId
                        ? projectElements.find(candidate => candidate.id === element.linkedProjectElementId)
                        : null;
                      const selected = element.id === selectedElementId;
                      return (
                        <tr
                          key={element.id}
                          data-record-id={element.id}
                          onClick={() => setSelectedElementId(element.id)}
                          style={{ cursor: 'pointer', ...(selected ? { outline: '2px solid #60a5fa', outlineOffset: -2 } : {}) }}
                        >
                          <td>
                            <b>{element.name}</b>
                            <small className="muted-copy" style={{ display: 'block' }}>
                              {element.ifcClass}{element.tag ? ` · ${element.tag}` : ''} · {element.globalId.slice(0, 12)}
                            </small>
                          </td>
                          <td>{ELEMENT_TYPE_LABELS[element.elementType]}</td>
                          <td>{element.storeyName || '—'}</td>
                          <td>
                            {element.volumeM3 !== null ? `${fmt(element.volumeM3, 3)} м³` : element.areaM2 !== null ? `${fmt(element.areaM2, 2)} м²` : element.lengthM !== null ? `${fmt(element.lengthM, 2)} м` : '—'}
                          </td>
                          <td>
                            {elementWork ? `ВОР: ${elementWork.code}` : 'ВОР: —'}
                            {projectElement ? ` · элемент: ${projectElement.code}` : ''}
                            {element.inspectionIds.length > 0 ? ` · замечаний: ${element.inspectionIds.length}` : ''}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {selectedElement && (
            <section className="surface-card settings-section">
              <div className="card-title">
                <div>
                  <span className="kicker">ЭЛЕМЕНТ IFC · {selectedElement.ifcClass}</span>
                  <h3>{selectedElement.name}</h3>
                  <p className="muted-copy">
                    GlobalId: {selectedElement.globalId}{selectedElement.tag ? ` · марка ${selectedElement.tag}` : ''}
                    {selectedElement.storeyName ? ` · ${selectedElement.storeyName}` : ''}
                    {selectedElement.storeyElevationM !== null ? ` (${fmt(selectedElement.storeyElevationM, 2)} м)` : ''}
                  </p>
                </div>
                <FileText size={18} />
              </div>

              <div className="form-grid mobile-single-col" style={{ marginTop: 10 }}>
                <label>
                  Объём, м³
                  <input readOnly value={selectedElement.volumeM3 !== null ? fmt(selectedElement.volumeM3, 4) : '—'} />
                </label>
                <label>
                  Площадь, м²
                  <input readOnly value={selectedElement.areaM2 !== null ? fmt(selectedElement.areaM2, 2) : '—'} />
                </label>
                <label>
                  Длина, м / масса, кг
                  <input readOnly value={`${selectedElement.lengthM !== null ? fmt(selectedElement.lengthM, 3) : '—'} / ${selectedElement.weightKg !== null ? fmt(selectedElement.weightKg, 1) : '—'}`} />
                </label>
                <label>
                  Координаты размещения (сумма смещений), м
                  <input
                    readOnly
                    value={selectedElement.placement
                      ? `${fmt(selectedElement.placement.x, 2)}; ${fmt(selectedElement.placement.y, 2)}; ${fmt(selectedElement.placement.z, 2)}`
                      : '—'}
                  />
                </label>
              </div>

              {Object.keys(selectedElement.properties).length === 0 ? (
                <p className="muted-copy" style={{ marginTop: 10 }}>Свойства IfcPropertySet для элемента в файле отсутствуют.</p>
              ) : (
                <div className="table-wrap" style={{ marginTop: 10 }}>
                  <table className="data-table">
                    <thead><tr><th>Свойство</th><th>Значение</th></tr></thead>
                    <tbody>
                      {Object.entries(selectedElement.properties).map(([key, value]) => (
                        <tr key={key}><td>{key}</td><td>{value || '—'}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="form-grid mobile-single-col" style={{ marginTop: 14 }}>
                <label>
                  Привязка к конструктивному элементу проекта
                  <select
                    value={selectedElement.linkedProjectElementId ?? ''}
                    onChange={event => void patchSelectedElement({ linkedProjectElementId: event.target.value || null })}
                  >
                    <option value="">Не привязан</option>
                    {projectElements.map(element => (
                      <option key={element.id} value={element.id}>{element.code} · {element.name}</option>
                    ))}
                  </select>
                </label>
                {linkedProjectElement && (
                  <p className="muted-copy">
                    Привязан элемент: {linkedProjectElement.code} · {linkedProjectElement.name}. Новые замечания по IFC
                    получат этот элемент автоматически.
                  </p>
                )}
                <label>
                  Привязка к позиции ВОР
                  <select
                    value={selectedElement.workItemId ?? ''}
                    onChange={event => void patchSelectedElement({ workItemId: event.target.value || null })}
                  >
                    <option value="">Не привязана</option>
                    {workItems.map(item => (
                      <option key={item.id} value={item.id}>{item.code} · {item.name}</option>
                    ))}
                  </select>
                </label>
                {linkedWorkItem && (
                  <p className="muted-copy">
                    ВОР: {linkedWorkItem.code} · {linkedWorkItem.name} — {fmt(linkedWorkItem.plannedQuantity, 2)} {linkedWorkItem.unitLabel}.
                  </p>
                )}
              </div>
              <div className="section-actions" style={{ marginTop: 10 }}>
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void createWorkItem()}>
                  <Plus size={14} /> Создать позицию ВОР из объёма IFC
                </button>
              </div>

              <div className="info-banner" style={{ marginTop: 14 }}>
                <b>Замечания к элементу модели ({linkedInspections.length})</b>
                {linkedInspections.length === 0 ? (
                  <p className="muted-copy" style={{ marginTop: 4 }}>Замечания ещё не привязаны.</p>
                ) : (
                  <div className="geometry-list" style={{ marginTop: 8 }}>
                    {linkedInspections.map(record => (
                      <article key={record.id} className="geometry-item" data-record-id={record.id}>
                        <div className="geometry-item-head">
                          <div>
                            <b>{record.title}</b>
                            <small>{record.locationAxis || 'Место не указано'}{record.responsible ? ` · ${record.responsible}` : ''}{record.dueDate ? ` · срок ${record.dueDate}` : ''}</small>
                          </div>
                          <div className="section-actions">
                            <select
                              aria-label={`Статус ${record.title}`}
                              value={record.status}
                              onChange={event => void changeInspectionStatus(record, event.target.value as InspectionStatus)}
                            >
                              {Object.entries(INSPECTION_STATUS_LABELS).map(([code, label]) => (
                                <option key={code} value={code}>{label}</option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="mini-icon-button danger"
                              title="Отвязать замечание"
                              onClick={() => void saveModel(toggleIfcElementInspection(activeModel, selectedElement.id, record.id))}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {linkableInspections.length > 0 && (
                  <label style={{ display: 'block', marginTop: 10 }}>
                    Привязать существующее замечание проекта
                    <select
                      value=""
                      onChange={event => {
                        const inspectionId = event.target.value;
                        if (!inspectionId) return;
                        void saveModel(updateIfcElement(activeModel, selectedElement.id, {
                          inspectionIds: [...selectedElement.inspectionIds, inspectionId],
                        }));
                      }}
                    >
                      <option value="">— выберите замечание —</option>
                      {linkableInspections.map(record => (
                        <option key={record.id} value={record.id}>{record.title} · {INSPECTION_STATUS_LABELS[record.status]}</option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="form-grid mobile-single-col" style={{ marginTop: 10 }}>
                  <label className="form-wide">
                    Новое замечание по элементу IFC
                    <input value={inspTitle} onChange={event => setInspTitle(event.target.value)} />
                  </label>
                  <label>
                    Ответственный
                    <input value={inspResponsible} onChange={event => setInspResponsible(event.target.value)} placeholder="Прораб / подрядчик" />
                  </label>
                  <label>
                    Срок устранения
                    <input type="date" value={inspDueDate} onChange={event => setInspDueDate(event.target.value)} />
                  </label>
                </div>
                <div className="section-actions" style={{ marginTop: 8 }}>
                  <button type="button" className="primary-button" disabled={busy} onClick={() => void createInspection()}>
                    <Plus size={14} /> Создать замечание и привязать
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {!activeModel && models.length === 0 && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">МОДЕЛЕЙ IFC ПОКА НЕТ</span>
              <h3>Загрузите .ifc для извлечения элементов, объёмов и свойств</h3>
            </div>
            <Box size={18} />
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            После импорта элементы появятся в таблице с объёмами и свойствами. Их можно связать с конструктивными
            элементами проекта, позициями ВОР и замечаниями журнала — в том числе создать замечание или позицию ВОР
            прямо из карточки элемента IFC.
          </p>
        </section>
      )}
    </div>
  );
}
