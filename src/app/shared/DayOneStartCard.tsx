import { Check, ChevronRight } from 'lucide-react';
import type { DayOneProgress, DayOneStep } from '../../core/onboarding/dayOne';

/** Блок «Пошаговый старт первого дня» на «Обзоре»: прогресс, шаги и переходы на нужные экраны. */
export function DayOneStartCard({
  progress,
  onOpenStep,
}: {
  progress: DayOneProgress;
  onOpenStep: (step: DayOneStep) => void;
}) {
  if (progress.allDone) return null;

  return (
    <section className="surface-card settings-section day-one-card">
      <div className="card-title">
        <div>
          <span className="kicker">ПОШАГОВЫЙ СТАРТ ПЕРВОГО ДНЯ</span>
          <h3>От проекта до тома ИД — {progress.completedCount} из {progress.totalCount} шагов</h3>
          <p className="muted-copy">
            Шаги отмечаются автоматически по данным проекта и ведут на нужный экран. Когда все шаги пройдены,
            блок исчезнет с «Обзора».
          </p>
        </div>
        <span className={`status-pill ${progress.allDone ? 'verified' : 'warning'}`}>{progress.percent}%</span>
      </div>

      <div
        role="progressbar"
        aria-label="Прогресс первого дня"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
        style={{ height: 8, borderRadius: 4, background: 'var(--border-subtle, #334155)', overflow: 'hidden', margin: '10px 0 12px' }}
      >
        <div style={{ width: `${progress.percent}%`, height: '100%', background: 'linear-gradient(90deg, #38bdf8, #22c55e)' }} />
      </div>

      <div style={{ display: 'grid', gap: 8 }}>
        {progress.steps.map(step => (
          <div
            key={step.id}
            data-day-one-step={step.id}
            className="load-case-detail"
            style={{
              padding: 10,
              borderRadius: 10,
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
              flexWrap: 'wrap',
              borderColor: progress.currentStep?.id === step.id ? '#38bdf8' : undefined,
            }}
          >
            <span
              className={`status-pill ${step.done ? 'verified' : 'warning'}`}
              style={{ minWidth: 28, justifyContent: 'center', textAlign: 'center' }}
            >
              {step.done ? <Check size={14} /> : step.order}
            </span>
            <div style={{ flex: 1, minWidth: 210 }}>
              <b>{step.title}</b>
              <small className="muted-copy" style={{ display: 'block' }}>
                {step.done ? 'Шаг выполнен' : step.hint}
              </small>
            </div>
            <button
              type="button"
              className={`${step.done ? 'secondary-button' : 'primary-button'} compact-button`}
              onClick={() => onOpenStep(step)}
            >
              {step.done ? 'Открыть' : step.actionLabel} <ChevronRight size={14} />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
