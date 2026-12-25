import { useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Search } from 'lucide-react';
import {
  NORM_CATALOG,
  NORM_CATALOG_ACTUALITY_LABEL,
  NORM_CATALOG_SOURCE_NOTE,
  filterNormCatalog,
  formatNormAmendments,
  formatNormDate,
  formatNormEdition,
  formatNormStatus,
  getNormCatalogStats,
  isNormEntryEffectiveOn,
  normCatalogToday,
  type NormCatalogEntry,
  type NormCatalogStatus,
} from '../../core/norms/normCatalog';

const STATUS_PILL: Record<NormCatalogStatus, string> = {
  active: 'verified',
  superseded: 'superseded',
  cancelled: 'danger',
};

function statusPillClass(item: NormCatalogEntry): string {
  if (item.status === 'active' && !item.verified) return 'warning';
  return STATUS_PILL[item.status] ?? 'warning';
}

function AmendmentList({ item }: { item: NormCatalogEntry }) {
  if (item.amendments.length === 0) {
    return <p className="muted-copy" style={{ margin: '6px 0 0' }}>Изменения и поправки не вносились (либо сведения о них отсутствуют в источнике).</p>;
  }
  const today = normCatalogToday();
  return (
    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
      {item.amendments.map((a, index) => {
        const future = Boolean(a.effectiveFrom && a.effectiveFrom > today);
        return (
          <li key={`${a.number ?? 'ord'}-${a.date}-${index}`} style={{ marginBottom: 4 }}>
            <b>{a.number ? `Изм. № ${a.number}` : 'Изменение/поправка'}</b>
            {a.date ? ` от ${formatNormDate(a.date)}` : ''}
            {a.order ? ` — ${a.order}` : ''}
            {a.effectiveFrom ? `, вступает в силу ${formatNormDate(a.effectiveFrom)}` : ''}
            {future ? <span className="status-pill warning" style={{ marginLeft: 6 }}>вступает в силу</span> : null}
            {a.clauses ? <div className="muted-copy">Затрагивает: {a.clauses}</div> : null}
            {a.note ? <div className="muted-copy">{a.note}</div> : null}
          </li>
        );
      })}
    </ul>
  );
}

function CatalogCard({ item }: { item: NormCatalogEntry }) {
  const amendmentsText = formatNormAmendments(item);
  return (
    <details className="geometry-item" style={{ marginBottom: 10 }}>
      <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
        <div className="geometry-item-head">
          <div>
            <b>{item.key}</b>{' '}
            <span className={`status-pill ${statusPillClass(item)}`}>{formatNormStatus(item)}</span>{' '}
            <span className="status-pill">{item.type === 'SP' ? 'СП' : 'ГОСТ'}</span>
            {!item.verified ? <span className="status-pill warning" style={{ marginLeft: 6 }}>требует сверки</span> : null}
            <div style={{ marginTop: 4 }}>{item.title}</div>
            <small className="muted-copy">
              Редакция: {formatNormEdition(item)}
              {item.effectiveFrom ? ` · введён ${formatNormDate(item.effectiveFrom)}` : ''}
              {item.effectiveTo ? ` · действовал до ${formatNormDate(item.effectiveTo)}` : ''}
              {item.supersededBy ? ` · заменён на ${item.supersededBy}` : ''}
              {item.supersedes ? ` · взамен ${item.supersedes}` : ''}
            </small>
          </div>
        </div>
      </summary>
      <div style={{ marginTop: 10 }}>
        {item.approvalOrder ? <p className="muted-copy" style={{ margin: '0 0 4px' }}>Введён: {item.approvalOrder}</p> : null}
        {item.supersededBy ? <p className="muted-copy" style={{ margin: '0 0 4px' }}>Заменяющий документ: <b>{item.supersededBy}</b></p> : null}
        {item.usedInModules?.length ? <p className="muted-copy" style={{ margin: '0 0 4px' }}>Применяется: {item.usedInModules.join('; ')}</p> : null}
        {item.clauses ? <p className="muted-copy" style={{ margin: '0 0 4px' }}>Пункты и таблицы: {item.clauses}</p> : null}
        {item.notes ? <p className="muted-copy" style={{ margin: '0 0 4px' }}>{item.notes}</p> : null}
        <div style={{ marginTop: 8 }}>
          <b>Перечень изменений</b>
          <AmendmentList item={item} />
        </div>
        {amendmentsText ? (
          <p className="muted-copy" style={{ marginTop: 6 }}>Сводно: {amendmentsText}</p>
        ) : null}
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Актуальность данных: {NORM_CATALOG_ACTUALITY_LABEL} ·{' '}
          <a href={item.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#60a5fa', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            источник <ExternalLink size={12} />
          </a>
        </p>
      </div>
    </details>
  );
}

/** Встроенный каталог нормативных документов: поиск, статусы, изменения и фильтр «действует на дату». */
export function NormCatalogPanel() {
  const [query, setQuery] = useState('');
  const [type, setType] = useState<'all' | 'SP' | 'GOST'>('all');
  const [status, setStatus] = useState<'all' | NormCatalogStatus | 'unverified'>('all');
  const [dateOn, setDateOn] = useState(normCatalogToday());
  const [onlyEffective, setOnlyEffective] = useState(true);

  const stats = useMemo(() => getNormCatalogStats(), []);
  const items = useMemo(() => filterNormCatalog(NORM_CATALOG, {
    query,
    type,
    status: status === 'unverified' ? 'all' : status,
    effectiveOn: onlyEffective ? dateOn : null,
    onlyUnverified: status === 'unverified',
  }), [query, type, status, dateOn, onlyEffective]);

  const onDateCount = useMemo(
    () => NORM_CATALOG.filter(item => isNormEntryEffectiveOn(item, dateOn)).length,
    [dateOn],
  );

  return (
    <>
      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div>
            <span className="kicker">НОРМАТИВНАЯ БАЗА · КАТАЛОГ ОТ {NORM_CATALOG_ACTUALITY_LABEL}</span>
            <h3>Действующие редакции СП и ГОСТ, статусы и перечень изменений</h3>
            <p className="muted-copy">
              Встроенный каталог документов, применяемых приложением: действующая редакция, статус «действует / заменён / отменён»,
              изменения с датами и приказами, ссылка на источник и фильтр «действует на дату». Документы с пометкой «требует сверки»
              проверьте по официальному изданию перед ссылкой в проектной документации.
            </p>
          </div>
          <BookOpen size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Всего документов</span><b>{stats.total}</b><small>СП: {stats.sp} · ГОСТ: {stats.gost}</small></div>
          <div className="metric-card"><span>Действует на {formatNormDate(dateOn)}</span><b>{onDateCount}</b><small>в каталоге отмечено действующими: {stats.active}</small></div>
          <div className="metric-card"><span>Заменено</span><b>{stats.superseded}</b><small>с указанием заменяющего документа</small></div>
          <div className="metric-card"><span>Требует сверки</span><b>{stats.unverified}</b><small>редакция не подтверждена открытым источником</small></div>
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <label>
            Поиск по номеру или названию
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Search size={15} />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Например: 131.13330, СП 63, ГОСТ 34028, Нагрузки" />
            </div>
          </label>
          <label>
            Тип документа
            <select value={type} onChange={e => setType(e.target.value as typeof type)}>
              <option value="all">Все ({stats.total})</option>
              <option value="SP">СП ({stats.sp})</option>
              <option value="GOST">ГОСТ ({stats.gost})</option>
            </select>
          </label>
          <label>
            Статус
            <select value={status} onChange={e => setStatus(e.target.value as typeof status)}>
              <option value="all">Все статусы</option>
              <option value="active">Действует</option>
              <option value="superseded">Заменён</option>
              <option value="cancelled">Отменён</option>
              <option value="unverified">Требует сверки</option>
            </select>
          </label>
          <label>
            Действует на дату
            <input type="date" value={dateOn} onChange={e => setDateOn(e.target.value || normCatalogToday())} />
          </label>
        </div>

        <div className="quick-chip-row" style={{ marginTop: 12 }}>
          <button
            type="button"
            className="quick-chip"
            style={onlyEffective ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
            onClick={() => setOnlyEffective(value => !value)}
          >
            {onlyEffective ? `Показаны действующие на ${formatNormDate(dateOn)} · ${items.length}` : `Показаны все · ${items.length}`}
          </button>
          <button type="button" className="quick-chip" onClick={() => { setQuery(''); setType('all'); setStatus('all'); setDateOn(normCatalogToday()); setOnlyEffective(true); }}>
            Сбросить фильтры
          </button>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>{NORM_CATALOG_SOURCE_NOTE}</p>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">НАЙДЕНО ДОКУМЕНТОВ: {items.length}</span>
            <h3>Каталог редакций и изменений</h3>
          </div>
        </div>
        {items.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>
            По заданным условиям документов не найдено. Очистите поиск или снимите фильтр «действует на дату».
          </p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 12 }}>
            {items.map(item => <CatalogCard key={item.designation} item={item} />)}
          </div>
        )}
      </section>
    </>
  );
}
