import type { ReactNode } from 'react';

/** Короткая подсказка на пустом экране: что заполнить дальше и куда перейти. */
export function NextStepHint({
  title,
  children,
  actionLabel,
  onAction,
}: {
  title: string;
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="info-banner next-step-hint" style={{ marginTop: 8 }}>
      <b>{title}</b>
      <div className="muted-copy" style={{ marginTop: 4 }}>{children}</div>
      {actionLabel && onAction && (
        <div className="section-actions" style={{ marginTop: 8 }}>
          <button type="button" className="secondary-button compact-button" onClick={onAction}>
            {actionLabel}
          </button>
        </div>
      )}
    </div>
  );
}
