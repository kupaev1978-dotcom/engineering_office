import type { ReactNode } from 'react';

export interface ToolTabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
}

/**
 * Переключатель подэкранов инструмента: до 4 разделов — компактные вкладки
 * с переносом, больше — выпадающий список, чтобы полоса не уезжала за экран.
 */
export function ToolTabs<T extends string>({
  label,
  items,
  value,
  onChange,
  maxInline = 4,
}: {
  label: string;
  items: readonly ToolTabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  maxInline?: number;
}) {
  if (items.length === 0) return null;
  if (items.length <= maxInline) {
    return (
      <div className="field-tab-bar" style={{ marginTop: 10, flexWrap: 'wrap', overflowX: 'visible' }}>
        {items.map(item => (
          <button
            key={item.id}
            type="button"
            className={`field-tab-btn ${value === item.id ? 'active' : ''}`}
            onClick={() => onChange(item.id)}
          >
            {item.icon}{item.label}
          </button>
        ))}
      </div>
    );
  }
  return (
    <div className="form-grid" style={{ marginTop: 10 }}>
      <label className="form-wide">
        {label}
        <select value={value} onChange={event => onChange(event.target.value as T)}>
          {items.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
    </div>
  );
}
