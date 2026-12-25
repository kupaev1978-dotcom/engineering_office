import { useState } from 'react';
import { Check, ChevronRight, Download, Play, ShieldCheck, X } from 'lucide-react';
import {
  SELF_CHECK_STEP_META,
  buildSelfCheckReportFileName,
  buildSelfCheckReportHtml,
  selfCheckStatusLabel,
  type SelfCheckReport,
  type SelfCheckStepResult,
  type SelfCheckStepStatus,
} from '../../core/selfCheck/selfCheck';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { runSelfCheck } from '../../infrastructure/selfCheck/selfCheckService';

function statusPillClass(status: SelfCheckStepStatus): string {
  if (status === 'passed') return 'verified';
  if (status === 'failed') return 'danger';
  return 'warning';
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} мс`;
  return `${(ms / 1000).toFixed(1)} с`;
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('ru-RU');
}

/** Экран «Самопроверка»: сквозные сценарии на изолированном демо-проекте и отчёт по шагам. */
export function SelfCheckWorkspace({
  onNotify,
  onDataChanged,
}: {
  onNotify: (message: string) => void;
  onDataChanged?: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [liveSteps, setLiveSteps] = useState<SelfCheckStepResult[]>([]);
  const [report, setReport] = useState<SelfCheckReport | null>(null);

  const run = async () => {
    if (running) return;
    setRunning(true);
    setLiveSteps([]);
    setReport(null);
    try {
      const next = await runSelfCheck({
        onStep: step => setLiveSteps(prev => (
          [...prev.filter(item => item.id !== step.id), step].sort((a, b) => a.order - b.order)
        )),
      });
      setReport(next);
      onNotify(next.ok
        ? 'Самопроверка пройдена: все шаги выполнены, демо-данные удалены.'
        : `Самопроверка выявила проблемы: ${next.summaryLabel}.`);
      onDataChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выполнить самопроверку.');
    } finally {
      setRunning(false);
    }
  };

  const saveReport = async () => {
    if (!report) return;
    try {
      const html = buildSelfCheckReportHtml(report);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const fileName = buildSelfCheckReportFileName(report);
      const outcome = await deliverExportFile(blob, fileName, false, 'Отчёт самопроверки');
      onNotify(outcome === 'cancelled'
        ? 'Сохранение отчёта отменено.'
        : `Отчёт самопроверки сохранён: ${fileName}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить отчёт самопроверки.');
    }
  };

  const liveById = new Map(liveSteps.map(step => [step.id, step] as const));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="page-heading">
        <div>
          <div className="breadcrumb">Справочники <ChevronRight size={13} /> Самопроверка</div>
          <h1>Самопроверка</h1>
          <p>Сквозные сценарии на изолированном демо-проекте: набор, акт и подпись, Word, том ИД, запрет записи и слияние синхронизации.</p>
        </div>
        <button type="button" className="primary-button" disabled={running} onClick={() => void run()}>
          <Play size={15} /> {running ? 'Идёт проверка…' : (report ? 'Проверить снова' : 'Запустить проверку')}
        </button>
      </div>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ИЗОЛИРОВАННЫЙ ДЕМО-ПРОЕКТ</span>
            <h3>Что проверяется — {SELF_CHECK_STEP_META.length} шагов</h3>
            <p className="muted-copy">
              Проверка создаёт отдельный демо-проект из стартового набора и не меняет ваши объекты, ВОР и акты.
              После завершения демо-данные удаляются из локальной базы.
            </p>
          </div>
          <ShieldCheck size={19} />
        </div>
        <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
          {SELF_CHECK_STEP_META.map(meta => {
            const live = liveById.get(meta.id);
            return (
              <div
                key={meta.id}
                className="load-case-detail"
                style={{
                  padding: 10,
                  borderRadius: 10,
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  borderColor: live?.status === 'failed' ? '#ef4444' : live?.status === 'passed' ? '#22c55e' : undefined,
                }}
              >
                <span className={`status-pill ${live ? statusPillClass(live.status) : 'warning'}`} style={{ minWidth: 28, justifyContent: 'center', textAlign: 'center' }}>
                  {live ? (live.status === 'passed' ? <Check size={14} /> : live.status === 'failed' ? <X size={14} /> : meta.order) : meta.order}
                </span>
                <div style={{ flex: 1, minWidth: 190 }}>
                  <b>{meta.title}</b>
                  <small className="muted-copy" style={{ display: 'block' }}>
                    {meta.description}
                  </small>
                  {live && (
                    <small className="muted-copy" style={{ display: 'block', marginTop: 4 }}>
                      {selfCheckStatusLabel(live.status)} · {formatDuration(live.durationMs)}
                    </small>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {running && (
        <div className="surface-card storage-loading">
          Идёт самопроверка… Выполнено шагов: {liveSteps.length} из {SELF_CHECK_STEP_META.length}.
        </div>
      )}

      {report && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">ОТЧЁТ САМОПРОВЕРКИ</span>
              <h3>{report.summaryLabel}</h3>
              <p className="muted-copy">
                Демо-набор: {report.kitName || '—'} · запуск {formatDate(report.startedAt)} · длительность {formatDuration(report.durationMs)}
              </p>
            </div>
            <span className={`status-pill ${report.ok ? 'verified' : 'danger'}`}>
              {report.ok ? <Check size={14} /> : <X size={14} />} {report.ok ? 'Пройдено' : 'Упало'}
            </span>
          </div>
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="secondary-button" onClick={() => void saveReport()}>
              <Download size={15} /> Сохранить отчёт
            </button>
          </div>
          <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
            {report.steps.map(step => (
              <div
                key={step.id}
                className="load-case-detail"
                style={{
                  padding: 10,
                  borderRadius: 10,
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  borderColor: step.status === 'failed' ? '#ef4444' : step.status === 'passed' ? '#22c55e' : undefined,
                }}
              >
                <span className={`status-pill ${statusPillClass(step.status)}`} style={{ minWidth: 28, justifyContent: 'center', textAlign: 'center' }}>
                  {step.status === 'passed' ? <Check size={14} /> : step.status === 'failed' ? <X size={14} /> : step.order}
                </span>
                <div style={{ flex: 1, minWidth: 190 }}>
                  <b>{step.order}. {step.title}</b>
                  <small className="muted-copy" style={{ display: 'block' }}>
                    {step.detail}
                  </small>
                  <small className="muted-copy" style={{ display: 'block', marginTop: 4 }}>
                    {selfCheckStatusLabel(step.status)} · {formatDuration(step.durationMs)}
                  </small>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
