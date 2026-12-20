import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';

/**
 * Закреплённая шапка экрана инструмента: кнопка возврата, название и действия.
 * Открывается на весь экран вместо содержимого ниже полосы вкладок.
 */
export function ScreenHeader({
  kicker,
  title,
  subtitle,
  onBack,
  actions,
}: {
  kicker?: string;
  title: string;
  subtitle?: string;
  onBack: () => void;
  actions?: ReactNode;
}) {
  return (
    <header className="screen-header">
      <div className="screen-header-main">
        <button type="button" className="screen-back" onClick={onBack} aria-label="Назад">
          <ChevronLeft size={18} />
          <span>Назад</span>
        </button>
        <div className="screen-header-text">
          {kicker && <span className="kicker">{kicker}</span>}
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions && <div className="screen-header-actions">{actions}</div>}
      </div>
    </header>
  );
}
