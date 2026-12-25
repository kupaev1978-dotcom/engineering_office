import { useMemo, useState } from 'react';
import {
  CITY_CLIMATE,
  citySeismicityLabel,
  searchCityClimate,
  type CityClimateRecord,
} from '../../core/norms/cityClimate';

export interface CityClimatePickerProps {
  label: string;
  value?: string;
  options?: readonly CityClimateRecord[];
  onSelect: (city: CityClimateRecord) => void;
  wide?: boolean;
  placeholder?: string;
  emptyText?: string;
  hint?: string;
}

function optionLabel(city: CityClimateRecord): string {
  const parts = [city.name];
  if (city.region) parts.push(`(${city.region})`);
  if (city.t5_092C !== undefined) parts.push(`t₅=${city.t5_092C}°C`);
  if (city.snowRegion) parts.push(`снег ${city.snowRegion}`);
  if (city.windRegion) parts.push(`ветер ${city.windRegion}`);
  return parts.join(' · ');
}

function defaultDetails(city: CityClimateRecord): string {
  const parts: string[] = [];
  if (city.sgKPa !== undefined) parts.push(`Sg=${city.sgKPa} кПа (район ${city.snowRegion})`);
  if (city.w0KPa !== undefined) parts.push(`W0=${city.w0KPa} кПа (район ${city.windRegion})`);
  parts.push(`сейсмичность ${citySeismicityLabel(city.seismicityPoints)} балл.`);
  if (city.t5_092C !== undefined) parts.push(`t₅(0,92)=${city.t5_092C} °C`);
  if (city.zOt8Days !== undefined && city.tOt8C !== undefined) {
    parts.push(`отоп. период ${city.zOt8Days} сут при ${city.tOt8C} °C`);
  }
  if (city.gsop8At20C !== undefined) parts.push(`ГСОП₂₀=${Math.round(city.gsop8At20C)} °C·сут`);
  return parts.join(' · ');
}

/** Выбор города из климатического справочника с поиском; параметры подставляются в расчёт и доступны для ручной правки. */
export function CityClimatePicker({
  label,
  value,
  options = CITY_CLIMATE,
  onSelect,
  wide,
  placeholder = 'Поиск города или региона: Москва, Казань, Якутск…',
  emptyText = 'Город не найден — измените запрос.',
  hint = 'Параметры подставлены по справочнику; поля расчёта можно править вручную.',
}: CityClimatePickerProps) {
  const [query, setQuery] = useState('');
  const selected = value ? options.find(city => city.id === value) ?? null : null;
  const matched = useMemo(() => {
    const found = searchCityClimate(query, options);
    return query.trim() ? found.slice(0, 40) : found;
  }, [options, query]);
  const shown = selected && !matched.some(city => city.id === selected.id) ? [selected, ...matched] : matched;

  return (
    <label className={wide ? 'form-wide' : undefined}>
      {label}
      <input
        value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder={placeholder}
        aria-label={`Поиск города: ${label}`}
      />
      <select
        value={selected ? selected.id : ''}
        onChange={event => {
          const city = options.find(item => item.id === event.target.value);
          if (city) {
            setQuery('');
            onSelect(city);
          }
        }}
        aria-label={label}
      >
        {!selected && <option value="">Выберите город…</option>}
        {shown.length === 0 && <option value="">{emptyText}</option>}
        {shown.map(city => (
          <option key={city.id} value={city.id}>{optionLabel(city)}</option>
        ))}
      </select>
      {selected ? (
        <small className="muted-copy" style={{ display: 'block' }}>{defaultDetails(selected)}</small>
      ) : null}
      <small className="muted-copy" style={{ display: 'block' }}>{hint}</small>
    </label>
  );
}
