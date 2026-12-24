import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Boxes,
  Calculator,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Compass,
  FileText,
  Flame,
  HardHat,
  PackageCheck,
  Paperclip,
  Search,
  Send,
  Thermometer,
  X,
} from 'lucide-react';
import {
  normalizeSearchText,
  searchProjectIndex,
  type ProjectSearchIndex,
  type ProjectSearchKind,
  type ProjectSearchRecord,
} from '../../core/search/projectSearch';
import { loadProjectSearchIndex } from '../../infrastructure/database/projectSearchRepository';

export interface SearchSectionLink {
  id: string;
  label: string;
  group: string;
}

const KIND_ICONS: Record<ProjectSearchKind, typeof FileText> = {
  element: Boxes,
  workItem: ClipboardList,
  inspection: Camera,
  kokk: CheckCircle2,
  act: FileText,
  testReport: ClipboardList,
  notice: Send,
  welding: Flame,
  install: HardHat,
  geodetic: Compass,
  batch: PackageCheck,
  pourLog: Thermometer,
  schedule: Calendar,
  calculation: Calculator,
  attachment: Paperclip,
};

function formatResultDate(raw: string): string {
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : raw;
}

/**
 * Быстрый поиск: разделы приложения, а по введённому запросу — все данные проектов
 * из локальной базы (элементы, ВОР, замечания, КОКК, акты, протоколы, журналы, расчёты, вложения).
 */
export function GlobalSearchPalette({
  open,
  sections,
  preferredProjectId,
  onClose,
  onOpenSection,
  onOpenRecord,
}: {
  open: boolean;
  sections: SearchSectionLink[];
  preferredProjectId?: string;
  onClose: () => void;
  onOpenSection: (pageId: string) => void;
  onOpenRecord: (record: ProjectSearchRecord) => void;
}) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [index, setIndex] = useState<ProjectSearchIndex | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setDebouncedQuery('');
      setIndex(null);
      setLoading(false);
      setError('');
      setActiveIndex(0);
      return;
    }
    setActiveIndex(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 60);
    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      setLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setDebouncedQuery(trimmed), 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!open || !debouncedQuery.trim() || index) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    loadProjectSearchIndex()
      .then(next => {
        if (cancelled) return;
        setIndex(next);
        setLoading(false);
      })
      .catch(cause => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : 'Не удалось прочитать локальную базу данных.');
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, debouncedQuery, index, reloadTick]);

  const trimmedQuery = query.trim();
  const emptyQuery = trimmedQuery.length === 0;
  const pendingSearch = !emptyQuery && trimmedQuery !== debouncedQuery;

  useEffect(() => {
    setActiveIndex(0);
  }, [trimmedQuery, debouncedQuery]);

  const sectionMatches = useMemo(() => {
    if (emptyQuery) return [];
    const tokens = normalizeSearchText(trimmedQuery).split(' ').filter(Boolean);
    if (tokens.length === 0) return [];
    return sections.filter(section => {
      const haystack = normalizeSearchText(`${section.label} ${section.group}`);
      return tokens.every(token => haystack.includes(token));
    });
  }, [sections, emptyQuery, trimmedQuery]);

  const groups = useMemo(() => {
    if (!index || !debouncedQuery.trim()) return [];
    return searchProjectIndex(index, debouncedQuery, {
      preferredProjectId,
      perKindLimit: 5,
      totalLimit: 40,
    });
  }, [index, debouncedQuery, preferredProjectId]);

  const flatRecords = useMemo(() => groups.flatMap(group => group.items), [groups]);

  const groupBlocks = useMemo(() => {
    let offset = 0;
    return groups.map(group => {
      const startIndex = sectionMatches.length + offset;
      offset += group.items.length;
      return { group, startIndex };
    });
  }, [groups, sectionMatches.length]);

  const totalItems = emptyQuery ? sections.length : sectionMatches.length + flatRecords.length;

  const openSection = (section: SearchSectionLink) => {
    onOpenSection(section.id);
  };

  const openRecord = (record: ProjectSearchRecord) => {
    onOpenRecord(record);
  };

  const activateItem = (position: number) => {
    if (emptyQuery) {
      const section = sections[position];
      if (section) openSection(section);
      return;
    }
    if (position < sectionMatches.length) {
      const section = sectionMatches[position];
      if (section) openSection(section);
      return;
    }
    const record = flatRecords[position - sectionMatches.length];
    if (record) openRecord(record);
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex(current => (totalItems > 0 ? (current + 1) % totalItems : 0));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex(current => (totalItems > 0 ? (current - 1 + totalItems) % totalItems : 0));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      activateItem(activeIndex);
    }
  };

  if (!open) return null;

  const renderSectionLink = (section: SearchSectionLink, position: number, showGroup: boolean) => (
    <Fragment key={section.id}>
      {showGroup && <span className="search-group-label">{section.group}</span>}
      <button
        type="button"
        className={`search-result search-section-link ${activeIndex === position ? 'active' : ''}`}
        onMouseEnter={() => setActiveIndex(position)}
        onClick={() => openSection(section)}
      >
        <span className="search-result-icon"><ChevronRight size={16} /></span>
        <span className="search-result-body"><b>{section.label}</b></span>
      </button>
    </Fragment>
  );

  const renderRecord = (record: ProjectSearchRecord, position: number) => {
    const Icon = KIND_ICONS[record.kind];
    const meta = [record.projectLabel, formatResultDate(record.date)].filter(Boolean);
    return (
      <button
        key={`${record.kind}:${record.id}`}
        type="button"
        className={`search-result ${activeIndex === position ? 'active' : ''}`}
        onMouseEnter={() => setActiveIndex(position)}
        onClick={() => openRecord(record)}
      >
        <span className="search-result-icon"><Icon size={16} /></span>
        <span className="search-result-body">
          <b>{record.title}</b>
          {record.subtitle && <small>{record.subtitle}</small>}
        </span>
        {meta.length > 0 && (
          <span className="search-result-meta">
            {record.projectLabel && <em>{record.projectLabel}</em>}
            {record.date && <time>{formatResultDate(record.date)}</time>}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      className="search-palette-backdrop"
      role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section className="search-palette" role="dialog" aria-modal="true" aria-label="Быстрый поиск по проекту">
        <div className="search-palette-head">
          <Search size={18} />
          <input
            ref={inputRef}
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Раздел, элемент, документ, номер…"
            aria-label="Быстрый поиск по разделам и данным проекта"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="search-palette-clear"
              aria-label="Очистить запрос"
              onClick={() => { setQuery(''); inputRef.current?.focus(); }}
            >
              <X size={15} />
            </button>
          )}
          <button type="button" className="search-palette-close" aria-label="Закрыть поиск" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="search-palette-body">
          {emptyQuery ? (
            <>
              <div className="search-palette-intro">
                <span className="kicker">БЫСТРЫЙ ПЕРЕХОД</span>
                <p>
                  Начните вводить название, код или номер — поиск пройдёт по элементам, ВОР,
                  замечаниям, КОКК, актам, протоколам, извещениям, журналам, расчётам и вложениям.
                </p>
              </div>
              {sections.map((section, position) => renderSectionLink(
                section,
                position,
                position === 0 || sections[position - 1].group !== section.group,
              ))}
              {sections.length === 0 && <div className="search-empty">Разделы не найдены.</div>}
            </>
          ) : (
            <>
              {sectionMatches.length > 0 && (
                <div className="search-group">
                  <div className="search-group-head"><span>Разделы</span><small>{sectionMatches.length}</small></div>
                  {sectionMatches.map((section, position) => renderSectionLink(section, position, false))}
                </div>
              )}

              {loading && !index && (
                <div className="search-palette-note">Ищем по всем данным проекта…</div>
              )}

              {error && (
                <div className="search-error">
                  <b>Не удалось выполнить поиск по данным проекта.</b>
                  <small>{error}</small>
                  <button
                    type="button"
                    className="secondary-button compact-button"
                    onClick={() => { setError(''); setReloadTick(value => value + 1); }}
                  >
                    Повторить
                  </button>
                </div>
              )}

              {groupBlocks.map(({ group, startIndex }) => (
                <div className="search-group" key={group.kind}>
                  <div className="search-group-head">
                    <span>{group.label}</span>
                    <small>
                      {group.total > group.items.length
                        ? `Первые ${group.items.length} из ${group.total}`
                        : group.total}
                    </small>
                  </div>
                  {group.items.map((record, position) => renderRecord(record, startIndex + position))}
                </div>
              ))}

              {pendingSearch && !loading && (
                <div className="search-palette-note">Ищем…</div>
              )}

              {!loading && !error && index && !pendingSearch && groups.length === 0 && sectionMatches.length === 0 && (
                <div className="search-empty">
                  <b>Ничего не найдено по запросу «{trimmedQuery}».</b>
                  <span>Проверьте раскладку или уточните название, код либо номер записи.</span>
                </div>
              )}
            </>
          )}
        </div>

        <div className="search-palette-foot">
          <span>Локальная база · работает без сети</span>
          <span><kbd>↑↓</kbd> выбрать · <kbd>Enter</kbd> открыть · <kbd>Esc</kbd> закрыть</span>
        </div>
      </section>
    </div>
  );
}
