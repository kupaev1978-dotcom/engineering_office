import { useMemo, useState } from 'react';
import { Boxes, Building2, Calendar, Check, ClipboardList, FileText, Search, ShieldCheck, X } from 'lucide-react';
import type { ProjectRegistry } from '../../core/projects/model';
import {
  STARTER_KIT_CATEGORIES,
  STARTER_KIT_CATEGORY_LABELS,
  searchStarterKits,
  starterKitStats,
  type StarterKit,
  type StarterKitCategory,
} from '../../core/projects/starterKits';
import { createStarterKitProject, type StarterKitProjectResult } from '../../infrastructure/projects/starterKits';

const quantityLabel = (count: number, one: string, few: string, many: string) => {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
};

const dateLabel = (days: number) => `${days} ${quantityLabel(days, 'день', 'дня', 'дней')}`;

function costLabel(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн ₽`;
  return `${Math.round(value / 1000).toLocaleString('ru-RU')} тыс. ₽`;
}

export function StarterKitsGallery({
  registry,
  onClose,
  onCreated,
}: {
  registry: ProjectRegistry;
  onClose: () => void;
  onCreated: (result: StarterKitProjectResult) => void;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<StarterKitCategory | 'all'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const kits = useMemo(() => searchStarterKits(query, category), [query, category]);

  const create = async (kit: StarterKit) => {
    setBusyId(kit.id);
    setError('');
    try {
      const result = await createStarterKitProject(registry, kit.id);
      onCreated(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось создать проект из стартового набора.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="project-modal-backdrop"
      role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="project-modal starter-kits-modal" role="dialog" aria-modal="true" aria-labelledby="starter-kits-title">
        <div className="project-modal-head">
          <div>
            <span className="kicker">СТАРТОВЫЕ НАБОРЫ · {STARTER_KIT_CATEGORIES.length} КАТЕГОРИЙ</span>
            <h2 id="starter-kits-title">Стартовые наборы объектов</h2>
          </div>
          <button className="icon-button" type="button" aria-label="Закрыть" onClick={onClose}><X size={18} /></button>
        </div>
        <p className="starter-kits-lead">
          Готовый демо-проект по типу объекта: структура, ВОР, календарный график, карты КОКК с результатами, ТТК,
          ППР с заполненными разделами, исполнительные акты с формулировками, протоколы испытаний, ЖВК,
          извещения и замечания с описанием. Проект создаётся в локальной базе и сразу готов к работе — останется уточнить реквизиты и объёмы.
        </p>
        <div className="starter-kits-toolbar">
          <label className="starter-kits-search">
            <Search size={15} />
            <input
              type="search"
              value={query}
              placeholder="Поиск: школа, ИЖС, кровля, сваи…"
              onChange={event => setQuery(event.target.value)}
            />
          </label>
          <div className="starter-kits-filters" role="tablist" aria-label="Категория объекта">
            <button
              type="button"
              className={`starter-kits-filter ${category === 'all' ? 'active' : ''}`}
              onClick={() => setCategory('all')}
            >
              Все · {searchStarterKits('', 'all').length}
            </button>
            {STARTER_KIT_CATEGORIES.map(item => (
              <button
                key={item.id}
                type="button"
                className={`starter-kits-filter ${category === item.id ? 'active' : ''}`}
                onClick={() => setCategory(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        {error && <div className="project-form-errors" role="alert"><p>{error}</p></div>}
        <div className="starter-kits-count">
          Найдено наборов: <b>{kits.length}</b> из {searchStarterKits('', 'all').length}
        </div>
        <div className="starter-kits-grid">
          {kits.map(kit => {
            const stats = starterKitStats(kit);
            const busy = busyId === kit.id;
            return (
              <article key={kit.id} className="starter-kit-card">
                <div className="starter-kit-head">
                  <span className="starter-kit-code">{kit.code}</span>
                  <span className="starter-kit-type">{STARTER_KIT_CATEGORY_LABELS[kit.category]} · {kit.objectType}</span>
                  {kit.showcase && <span className="status-pill verified" style={{ marginLeft: 'auto' }}>Готов к показу</span>}
                </div>
                <h3>{kit.name}</h3>
                <p>{kit.description}</p>
                <div className="starter-kit-tags">
                  {kit.tags.map(tag => <span key={tag}>{tag}</span>)}
                </div>
                <ul className="starter-kit-facts">
                  <li><ClipboardList size={14} /> ВОР: <b>{stats.works}</b> позиций · смета {costLabel(stats.estimatedCost)}</li>
                  <li><Calendar size={14} /> График: <b>{stats.scheduleTasks}</b> задач на {dateLabel(stats.durationDays)}</li>
                  <li><ShieldCheck size={14} /> КОКК: <b>{stats.kokk}</b> карт · <b>{stats.kokkPoints}</b> проверок с результатами · ТТК: <b>{stats.ttk}</b></li>
                  <li><FileText size={14} /> ППР: <b>{stats.pprDocuments}</b> (разделы заполнены) · акты: <b>{stats.acts}</b> с формулировками</li>
                  <li><FileText size={14} /> Протоколы испытаний: <b>{stats.testReports}</b> · ЖВК: <b>{stats.batches}</b> · извещения: <b>{stats.notices}</b></li>
                  <li><Building2 size={14} /> Элементы: <b>{stats.elements}</b> · уровни: <b>{stats.levels}</b> · замечания с описанием: <b>{stats.remarks}</b></li>
                </ul>
                <div className="starter-kit-actions">
                  <span className="starter-kit-object">{kit.objectName}</span>
                  <button
                    type="button"
                    className="primary-button"
                    disabled={busyId !== null}
                    onClick={() => void create(kit)}
                  >
                    {busy ? 'Создание…' : <><Check size={15} /> Создать проект</>}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
        {kits.length === 0 && (
          <div className="project-mini-empty">
            <Boxes size={24} />
            <b>Подходящих наборов нет</b>
            <span>Измените запрос или выберите другую категорию объекта.</span>
          </div>
        )}
      </section>
    </div>
  );
}
