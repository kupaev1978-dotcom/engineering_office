import { useMemo, useState } from 'react';

export interface AssortmentPickerOption {
  id: string;
  label: string;
  details?: string;
  statusLabel?: string;
  statusTone?: 'verified' | 'warning' | 'danger' | '';
}

export interface AssortmentPickerProps {
  label: string;
  value: string;
  options: AssortmentPickerOption[];
  onChange: (id: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  wide?: boolean;
  recommendedLabel?: string;
  onPickRecommended?: () => void;
}

const compact = (value: string) => value.toLowerCase().replace(/[\s.\-–—×*]/g, '');

/**
 * Выпадающий выбор марки из сортамента с поиском по обозначению,
 * показом характеристик и результата проверки по прочности.
 */
export function AssortmentPicker({
  label,
  value,
  options,
  onChange,
  placeholder = 'Поиск марки по сортаменту…',
  searchPlaceholder,
  emptyText = 'По запросу марок не найдено — измените поиск.',
  wide,
  recommendedLabel,
  onPickRecommended,
}: AssortmentPickerProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = compact(query.trim());
    if (!q) return options;
    return options.filter(option => compact(`${option.label} ${option.id} ${option.details ?? ''}`).includes(q));
  }, [options, query]);

  const selected = options.find(option => option.id === value) ?? null;
  const shown = selected && !filtered.some(option => option.id === value) ? [selected, ...filtered] : filtered;

  return (
    <label className={wide ? 'form-wide' : undefined}>
      {label}
      <input
        value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder={searchPlaceholder ?? placeholder}
        aria-label={`Поиск: ${label}`}
      />
      <select
        value={selected ? value : ''}
        onChange={event => onChange(event.target.value)}
        aria-label={label}
      >
        {shown.length === 0 && <option value="">{emptyText}</option>}
        {shown.map(option => (
          <option key={option.id} value={option.id}>
            {option.label}{option.statusLabel ? ` — ${option.statusLabel}` : ''}
          </option>
        ))}
      </select>
      {selected && (selected.details || selected.statusLabel) ? (
        <small className="muted-copy" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          {selected.details ? <span>{selected.details}</span> : null}
          {selected.statusLabel ? (
            <span className={`status-pill ${selected.statusTone ?? ''}`}>{selected.statusLabel}</span>
          ) : null}
        </small>
      ) : null}
      {onPickRecommended && recommendedLabel ? (
        <button
          type="button"
          className="secondary-button compact-button"
          style={{ marginTop: 4, alignSelf: 'flex-start' }}
          onClick={event => { event.preventDefault(); onPickRecommended(); }}
        >
          {recommendedLabel}
        </button>
      ) : null}
    </label>
  );
}
