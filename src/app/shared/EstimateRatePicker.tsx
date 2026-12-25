import { useMemo, useState } from 'react';
import {
  estimateRateStructure,
  estimateUnitRate,
  findEstimateRate,
  searchEstimateRates,
  type EstimateRateEntry,
} from '../../core/norms/estimateRates';

export interface EstimateRatePickerProps {
  label: string;
  value?: string;
  regionIndex: number;
  coefficient: number;
  onSelect: (rate: EstimateRateEntry | null) => void;
  wide?: boolean;
  placeholder?: string;
  hint?: string;
}

const money = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 });

function optionLabel(rate: EstimateRateEntry, regionIndex: number, coefficient: number): string {
  const applied = estimateUnitRate(rate, regionIndex, coefficient);
  return `${rate.code} · ${rate.name} · ${rate.unit} · ${money(rate.baseRateRub)} ₽ (с учётом: ${money(applied)} ₽)`;
}

/** Подбор укрупнённой расценки из справочника с поиском и предпросмотром структуры цены. */
export function EstimateRatePicker({
  label,
  value,
  regionIndex,
  coefficient,
  onSelect,
  wide,
  placeholder = 'Поиск расценки: бетонирование, кладка, кровля, кабель…',
  hint = 'Расценка подставлена с учётом выбранного субъекта и коэффициента; цену можно поправить вручную.',
}: EstimateRatePickerProps) {
  const [query, setQuery] = useState('');
  const selected = value ? findEstimateRate(value) : undefined;
  const matched = useMemo(() => {
    const found = searchEstimateRates(query);
    return query.trim() ? found.slice(0, 60) : found;
  }, [query]);
  const shown = selected && !matched.some(rate => rate.id === selected.id) ? [selected, ...matched] : matched;
  const applied = selected ? estimateUnitRate(selected, regionIndex, coefficient) : 0;
  const structure = selected ? estimateRateStructure(selected, regionIndex, coefficient) : null;

  return (
    <label className={wide ? 'form-wide' : undefined}>
      {label}
      <input
        value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder={placeholder}
        aria-label={`Поиск расценки: ${label}`}
      />
      <select
        value={selected ? selected.id : ''}
        onChange={event => {
          const next = event.target.value ? findEstimateRate(event.target.value) ?? null : null;
          setQuery('');
          onSelect(next);
        }}
        aria-label={label}
      >
        <option value="">Ручная расценка / без привязки к справочнику</option>
        {shown.length === 0 && <option value="">По запросу расценок не найдено</option>}
        {shown.map(rate => (
          <option key={rate.id} value={rate.id}>{optionLabel(rate, regionIndex, coefficient)}</option>
        ))}
      </select>
      {selected && structure ? (
        <small className="muted-copy" style={{ display: 'block' }}>
          {selected.code} · база {money(selected.baseRateRub)} ₽ → с индексом {money(applied)} ₽/{selected.unit} · структура: материалы {selected.shares.materialsPct}%, оплата труда {selected.shares.laborPct}%, механизмы {selected.shares.machineryPct}%, накладные {selected.shares.overheadPct}%, прибыль {selected.shares.profitPct}%.
        </small>
      ) : null}
      <small className="muted-copy" style={{ display: 'block' }}>{hint}</small>
    </label>
  );
}
