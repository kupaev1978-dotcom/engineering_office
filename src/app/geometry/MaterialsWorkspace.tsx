import { useEffect, useState } from 'react';
import { Boxes, Edit3, Plus, Trash2 } from 'lucide-react';
import type { MaterialDefinition } from '../../core/geometry/solids/model';
import { BUILT_IN_MATERIALS } from '../../core/geometry/solids/operations';
import { solidRepository } from '../../infrastructure/database/solidRepository';

const CATEGORY_LABELS: Record<MaterialDefinition['category'], string> = {
  concrete: 'Бетон',
  steel: 'Сталь',
  masonry: 'Кладка',
  timber: 'Древесина',
  other: 'Другое',
};

export function MaterialsWorkspace({ onNotify }: { onNotify: (message: string) => void }) {
  const [items, setItems] = useState<MaterialDefinition[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [density, setDensity] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState<MaterialDefinition['category']>('other');
  const [source, setSource] = useState('');
  const [version, setVersion] = useState('');

  const refresh = async () => setItems(await solidRepository.listMaterials());
  useEffect(() => { void (async () => { await solidRepository.seedMaterials(BUILT_IN_MATERIALS); await refresh(); })(); }, []);

  const reset = () => {
    setEditingId(null);
    setName(''); setDensity(''); setPrice(''); setCategory('other'); setSource(''); setVersion('');
  };

  const save = async () => {
    const densityValue = Number(density.replace(',', '.'));
    const priceValue = price.trim() ? Number(price.replace(',', '.')) : null;
    if (!name.trim() || !Number.isFinite(densityValue) || densityValue <= 0 || (priceValue !== null && (!Number.isFinite(priceValue) || priceValue < 0))) {
      onNotify('Проверьте название, плотность и цену материала.');
      return;
    }
    const existing = editingId ? items.find(i => i.id === editingId) ?? null : null;
    const timestamp = new Date().toISOString();
    const material: MaterialDefinition = {
      id: existing?.id ?? crypto.randomUUID(),
      name: name.trim(),
      category,
      densityKgM3: densityValue,
      unitPricePerM3: priceValue,
      isBuiltIn: existing?.isBuiltIn ?? false,
      source: source.trim() || existing?.source,
      version: version.trim() || existing?.version,
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    await solidRepository.saveMaterial(material);
    reset();
    await refresh();
    onNotify(existing ? 'Материал обновлён.' : 'Материал сохранён в локальном каталоге.');
  };

  const startEdit = (m: MaterialDefinition) => {
    setEditingId(m.id);
    setName(m.name);
    setCategory(m.category);
    setDensity(String(m.densityKgM3));
    setPrice(m.unitPricePerM3 === null ? '' : String(m.unitPricePerM3));
    setSource(m.source ?? '');
    setVersion(m.version ?? '');
  };

  const remove = async (m: MaterialDefinition) => {
    if (!window.confirm(`Удалить материал «${m.name}»?`)) return;
    try {
      await solidRepository.deleteMaterial(m.id);
      if (editingId === m.id) reset();
      await refresh();
      onNotify('Материал удалён.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить материал.');
    }
  };

  return (
    <>
      <div className="page-heading"><div><div className="breadcrumb">Справочники / Материалы</div><h1>Каталог материалов</h1><p>Плотность и необязательная стоимость для 3D-моделей, ВОР и схем. Значения каталога требуют сверки с паспортом материала.</p></div></div>
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ЛОКАЛЬНЫЙ СПРАВОЧНИК</span><h3>Материалы и расчётные свойства</h3></div><Boxes size={19} /></div>
        <div className="section-editor-grid">
          <div className="section-editor-fields">
            <label className="field-label">Название<input value={name} onChange={e => setName(e.target.value)} placeholder="Название материала" /></label>
            <label className="field-label">Категория<select value={category} onChange={e => setCategory(e.target.value as MaterialDefinition['category'])}>{Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="field-label">Плотность, кг/м³<input value={density} onChange={e => setDensity(e.target.value)} inputMode="decimal" /></label>
            <label className="field-label">Цена за м³ (необязательно)<input value={price} onChange={e => setPrice(e.target.value)} inputMode="decimal" /></label>
            <label className="field-label">Источник (ГОСТ, СП, паспорт, справочник)<input value={source} onChange={e => setSource(e.target.value)} placeholder="СП 63.13330.2018 / паспорт № …" /></label>
            <label className="field-label">Версия / редакция источника<input value={version} onChange={e => setVersion(e.target.value)} placeholder="2018 с изм. 1–4 / от 01.06.2026" /></label>
            <div className="section-actions">
              <button className="primary-button" onClick={() => void save()}><Plus size={16} /> {editingId ? 'Сохранить изменения' : 'Добавить материал'}</button>
              {editingId && <button className="secondary-button" onClick={reset}>Отмена</button>}
            </div>
          </div>
          <div className="section-list">
            <b>Записи каталога ({items.length})</b>
            {items.map(item => (
              <article className="geometry-item" key={item.id}>
                <div className="geometry-item-head">
                  <div><b>{item.name}</b><small>{CATEGORY_LABELS[item.category]} · {item.isBuiltIn ? 'Встроенный ориентир' : 'Пользовательская запись'}</small></div>
                  <div className="section-actions">
                    <button className="mini-icon-button" title="Изменить" aria-label="Изменить материал" onClick={() => startEdit(item)}><Edit3 size={14} /></button>
                    {!item.isBuiltIn && <button className="mini-icon-button danger" title="Удалить" aria-label="Удалить материал" onClick={() => void remove(item)}><Trash2 size={14} /></button>}
                  </div>
                </div>
                <div className="geometry-metrics">
                  <span>Плотность: {item.densityKgM3.toLocaleString('ru-RU')} кг/м³</span>
                  <span>Цена: {item.unitPricePerM3 === null ? 'не задана' : item.unitPricePerM3.toLocaleString('ru-RU')} / м³</span>
                  {item.source && <span>Источник: {item.source}{item.version ? ` · ${item.version}` : ''}</span>}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
