import { PLATFORM_VERSION } from '../identity';

/**
 * Самопроверка приложения в браузере: отчёт по сквозным сценариям
 * на изолированном демо-проекте «пройдено / упало» с деталями по шагам.
 */

export type SelfCheckStepId =
  | 'create-kit'
  | 'act-sign'
  | 'export-word'
  | 'id-kit'
  | 'read-only'
  | 'sync-merge'
  | 'cleanup';

export type SelfCheckStepStatus = 'passed' | 'failed' | 'skipped';

export interface SelfCheckStepMeta {
  id: SelfCheckStepId;
  order: number;
  title: string;
  description: string;
}

export const SELF_CHECK_STEP_META: readonly SelfCheckStepMeta[] = [
  {
    id: 'create-kit',
    order: 1,
    title: 'Создать стартовый набор',
    description: 'Создать изолированный демо-проект из стартового набора: структура объекта, ВОР, акты и журналы.',
  },
  {
    id: 'act-sign',
    order: 2,
    title: 'Оформить и подписать акт',
    description: 'Сохранить новый акт АОСР в демо-проекте и подписать его всеми сторонами.',
  },
  {
    id: 'export-word',
    order: 3,
    title: 'Выгрузить Word',
    description: 'Сформировать официальный бланк акта в .docx и проверить структуру и содержимое документа.',
  },
  {
    id: 'id-kit',
    order: 4,
    title: 'Собрать том ИД',
    description: 'Собрать полный ZIP-том исполнительной документации с описью, актами и сертификатами.',
  },
  {
    id: 'read-only',
    order: 5,
    title: 'Проверить запрет записи для роли «просмотр»',
    description: 'Назначить роль заказчика и убедиться, что изменение акта отклоняется, а данные не меняются.',
  },
  {
    id: 'sync-merge',
    order: 6,
    title: 'Слить снимок синхронизации',
    description: 'Собрать снимок проекта, применить более новую облачную версию и сохранить локальные записи.',
  },
  {
    id: 'cleanup',
    order: 7,
    title: 'Удалить демо-данные',
    description: 'Удалить демо-проект, его вложения и локальные настройки из базы после проверки.',
  },
];

export function selfCheckStepMeta(id: SelfCheckStepId): SelfCheckStepMeta {
  return SELF_CHECK_STEP_META.find(step => step.id === id) ?? {
    id,
    order: SELF_CHECK_STEP_META.length + 1,
    title: id,
    description: '',
  };
}

export interface SelfCheckStepResult {
  id: SelfCheckStepId;
  order: number;
  title: string;
  status: SelfCheckStepStatus;
  detail: string;
  durationMs: number;
}

export interface SelfCheckReport {
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  appVersion: string;
  kitId: string;
  kitName: string;
  steps: SelfCheckStepResult[];
  totalCount: number;
  passedCount: number;
  failedCount: number;
  skippedCount: number;
  ok: boolean;
  summaryLabel: string;
}

export function selfCheckStatusLabel(status: SelfCheckStepStatus): string {
  if (status === 'passed') return 'Пройдено';
  if (status === 'failed') return 'Упало';
  return 'Пропущено';
}

export function buildSelfCheckReport(input: {
  startedAt: string;
  finishedAt: string;
  kitId: string;
  kitName: string;
  steps: readonly SelfCheckStepResult[];
}): SelfCheckReport {
  const steps = [...input.steps].sort((a, b) => a.order - b.order);
  const passedCount = steps.filter(step => step.status === 'passed').length;
  const failedCount = steps.filter(step => step.status === 'failed').length;
  const skippedCount = steps.filter(step => step.status === 'skipped').length;
  const totalCount = steps.length;
  const startedMs = Date.parse(input.startedAt);
  const finishedMs = Date.parse(input.finishedAt);
  const durationMs = Number.isFinite(startedMs) && Number.isFinite(finishedMs) && finishedMs >= startedMs
    ? finishedMs - startedMs
    : 0;
  const ok = totalCount > 0 && failedCount === 0 && skippedCount === 0;
  const failedPart = failedCount > 0 ? ` · упало ${failedCount}` : '';
  const skippedPart = skippedCount > 0 ? ` · пропущено ${skippedCount}` : '';
  const summaryLabel = ok
    ? `Пройдено ${passedCount} из ${totalCount} шагов`
    : `Пройдено ${passedCount} из ${totalCount}${failedPart}${skippedPart}`;
  return {
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    durationMs,
    appVersion: PLATFORM_VERSION,
    kitId: input.kitId,
    kitName: input.kitName,
    steps,
    totalCount,
    passedCount,
    failedCount,
    skippedCount,
    ok,
    summaryLabel,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, char => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] ?? char
  ));
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} мс`;
  return `${(ms / 1000).toFixed(1)} с`;
}

function formatReportDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** Имя файла отчёта самопроверки. */
export function buildSelfCheckReportFileName(report: Pick<SelfCheckReport, 'finishedAt'>): string {
  const stamp = (report.finishedAt || new Date().toISOString())
    .replace(/[^\dT]/g, '')
    .slice(0, 15);
  return `samoproverka-${stamp || 'report'}.html`;
}

/** Автономный HTML-отчёт самопроверки для сохранения в файл и печати. */
export function buildSelfCheckReportHtml(report: SelfCheckReport): string {
  const rows = report.steps.map(step => {
    const tone = step.status === 'passed' ? 'ok' : step.status === 'failed' ? 'fail' : 'skip';
    return `<tr>
      <td class="num">${escapeHtml(step.order)}</td>
      <td><b>${escapeHtml(step.title)}</b><div class="detail">${escapeHtml(step.detail)}</div></td>
      <td><span class="pill ${tone}">${escapeHtml(selfCheckStatusLabel(step.status))}</span></td>
      <td class="num">${escapeHtml(formatDuration(step.durationMs))}</td>
    </tr>`;
  }).join('\n');

  const statusLabel = report.ok ? 'Проверка пройдена' : 'Проверка выявила проблемы';
  const statusClass = report.ok ? 'ok' : 'fail';
  const summary = `Пройдено: ${report.passedCount} из ${report.totalCount} · Упало: ${report.failedCount} · Пропущено: ${report.skippedCount}`;

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Самопроверка · Инженерный офис PRO</title>
<style>
  body { margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #e2e8f0; line-height: 1.5; }
  main { max-width: 900px; margin: 0 auto; }
  h1 { margin: 0 0 4px; font-size: 22px; }
  .muted { color: #94a3b8; font-size: 13px; }
  .card { margin-top: 16px; padding: 16px; border: 1px solid #334155; border-radius: 12px; background: #111c2f; }
  .summary { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; justify-content: space-between; }
  .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; white-space: nowrap; }
  .pill.ok { background: #123a2c; color: #86efac; }
  .pill.fail { background: #421c24; color: #fca5a5; }
  .pill.skip { background: #3d3115; color: #fcd34d; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #263449; vertical-align: top; font-size: 13px; }
  th { color: #94a3b8; font-weight: 600; font-size: 12px; }
  td.num { white-space: nowrap; color: #94a3b8; width: 1%; }
  .detail { margin-top: 4px; color: #a8b8ca; font-size: 12px; word-break: break-word; }
  .footer { margin-top: 18px; font-size: 12px; color: #7f93a8; }
  @media (max-width: 560px) { body { padding: 14px; } th, td { padding: 8px 5px; } }
</style>
</head>
<body>
<main>
  <h1>Самопроверка приложения</h1>
  <div class="muted">Инженерный офис PRO · версия ${escapeHtml(report.appVersion)}</div>
  <section class="card">
    <div class="summary">
      <div>
        <b>${escapeHtml(statusLabel)}</b>
        <div class="muted">${escapeHtml(summary)}</div>
      </div>
      <span class="pill ${statusClass}">${report.ok ? 'Пройдено' : 'Упало'}</span>
    </div>
    <div class="muted" style="margin-top:10px">
      Демо-набор: ${escapeHtml(report.kitName || '—')} · запуск ${escapeHtml(formatReportDate(report.startedAt))} · длительность ${escapeHtml(formatDuration(report.durationMs))}
    </div>
  </section>
  <section class="card">
    <table>
      <thead><tr><th>№</th><th>Шаг и детали</th><th>Статус</th><th>Время</th></tr></thead>
      <tbody>
${rows}
      </tbody>
    </table>
  </section>
  <div class="footer">Проверка выполнялась на изолированном демо-проекте. Демо-данные после проверки удалены из локальной базы.</div>
</main>
</body>
</html>`;
}
