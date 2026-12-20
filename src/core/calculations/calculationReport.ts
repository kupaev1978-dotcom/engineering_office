import type { CalculationRevision, CalculationStep, CalculationTask } from './model';
import { getCalculationVerificationSummary } from './operations';
import { formatQuantity } from '../units/model';
import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';

/** Кто и по какому объекту выпускает отчёт — данные титульного листа. */
export interface CalculationReportContext {
  projectName: string;
  objectName?: string;
  organization?: string;
  executor?: string;
  checkedBy?: string;
  city?: string;
  schemeCaption?: string;
  /** Готовая SVG-разметка схемы: попадает в печатную версию и в PDF. */
  schemeSvg?: string;
  /** Ручной вывод; если не задан — собирается из результатов и предупреждений. */
  conclusion?: string;
}

function formatVal(value: number | string | boolean | null, precision = 3): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') return formatQuantity(value, precision);
  return String(value);
}

function reportDate(): string {
  return new Date().toLocaleDateString('ru-RU', { day: '2-digit', month: 'long', year: 'numeric' });
}

/** Вывод по расчёту: что прошло, что нет и на что обратить внимание. */
export function buildReportConclusion(task: CalculationTask, ctx: CalculationReportContext): string[] {
  if (ctx.conclusion && ctx.conclusion.trim()) return [ctx.conclusion.trim()];
  const snap = task.currentSnapshot;
  const out: string[] = [];
  const checks = (snap?.results ?? []).filter(r => typeof r.value === 'boolean');
  const failed = checks.filter(r => r.value === false);
  const passed = checks.filter(r => r.value === true);
  if (checks.length > 0) {
    out.push(`Проверок по нормам выполнено: ${checks.length}; проходит — ${passed.length}, не проходит — ${failed.length}.`);
    for (const r of failed) out.push(`НЕ ПРОХОДИТ: ${r.label}.`);
  }
  const warnings = (snap?.messages ?? []).filter(m => m.severity !== 'info');
  if (warnings.length > 0) {
    out.push(`Инженерные предупреждения (${warnings.length}): ${warnings.map(w => w.message).join('; ')}.`);
  }
  const ver = getCalculationVerificationSummary(task);
  out.push(`Статус расчёта: ${ver.label} (${ver.detail}).`);
  return out;
}

function commonBlocks(task: CalculationTask, ctx: CalculationReportContext): DocxBlock[] {
  const snap = task.currentSnapshot;
  const ver = getCalculationVerificationSummary(task);
  return [
    {
      kind: 'paragraph',
      text: 'РАСЧЁТНАЯ ЗАПИСКА · ИНЖЕНЕРНЫЙ ОФИС PRO · ОФОРМЛЕНИЕ ПО СПДС',
      align: 'right',
      small: true,
    },
    {
      kind: 'table',
      headers: ['Согласовано', 'Утверждаю'],
      colWidthsPct: [50, 50],
      rows: [
        [
          ctx.checkedBy ? `${ctx.checkedBy}\n«___» __________ 20__ г.` : 'Проверил ______________________\n«___» __________ 20__ г.',
          ctx.executor ? `${ctx.executor}\n«___» __________ 20__ г.` : 'Разработал ____________________\n«___» __________ 20__ г.',
        ],
      ],
    },
    { kind: 'title', text: task.title, subtitle: `${ctx.objectName || ctx.projectName} · ${reportDate()}` },
    {
      kind: 'table',
      headers: ['Реквизит', 'Значение'],
      colWidthsPct: [38, 62],
      rows: [
        ['Объект капитального строительства', ctx.objectName || ctx.projectName],
        ['Проект в системе', ctx.projectName],
        ['Организация', ctx.organization || '—'],
        ['Исполнитель расчёта', ctx.executor || '—'],
        ['Проверил', ctx.checkedBy || '—'],
        ['Модуль расчёта', task.moduleId],
        ['Ревизия / дата снимка', `р${task.revision} · ${snap ? new Date(snap.capturedAt).toLocaleString('ru-RU') : 'черновик'}`],
        ['Расчётное ядро', `${task.engineId} v${task.engineVersion}`],
        ['Статус верификации', `${ver.label} (${ver.detail})`],
        ['SHA-256 исходных данных', snap?.inputHash ?? 'Черновик (не рассчитан)'],
      ],
    },
    { kind: 'heading', text: '1. Исходные данные', level: 1 },
    {
      kind: 'table',
      headers: ['Параметр', 'Значение', 'Ед. изм.'],
      colWidthsPct: [52, 30, 18],
      rows: (snap?.inputs ?? task.inputs).length
        ? (snap?.inputs ?? task.inputs).map(i => [i.label, formatVal(i.value), i.unitId ?? '—'])
        : [['Нет зафиксированных исходных данных', '—', '—']],
    },
    { kind: 'heading', text: '2. Расчёт', level: 1 },
  ];
}

function stepsBlocks(steps: readonly CalculationStep[]): DocxBlock[] {
  if (steps.length === 0) {
    return [{ kind: 'paragraph', text: 'Пошаговый вывод формул для этого модуля не формируется.', small: true }];
  }
  return [{
    kind: 'table',
    headers: ['Шаг', 'Формула и подстановка', 'Результат', 'Норма, пункт'],
    colWidthsPct: [24, 42, 16, 18],
    rows: steps.map(s => [
      s.stepTitle,
      s.substitution ? `${s.formula}\n${s.substitution}` : s.formula,
      s.result,
      s.clauseRef ?? '—',
    ]),
  }];
}

function tailBlocks(task: CalculationTask, ctx: CalculationReportContext, revisions: readonly CalculationRevision[]): DocxBlock[] {
  const snap = task.currentSnapshot;
  const blocks: DocxBlock[] = [
    { kind: 'heading', text: '3. Результаты', level: 1 },
    {
      kind: 'table',
      headers: ['Показатель', 'Значение', 'Ед. изм.', 'Оценка'],
      colWidthsPct: [44, 24, 14, 18],
      rows: (snap?.results ?? []).length
        ? (snap?.results ?? []).map(r => [
          r.label,
          formatVal(r.value, r.precision ?? 3),
          r.unitId ?? '—',
          typeof r.value === 'boolean' ? (r.value ? 'проходит' : 'НЕ ПРОХОДИТ') : '—',
        ])
        : [['Расчётный снимок отсутствует (черновик)', '—', '—', '—']],
    },
  ];

  const docs = snap?.normativeDocuments ?? [];
  if (docs.length > 0) {
    blocks.push({ kind: 'heading', text: '4. Нормативные документы', level: 1 });
    blocks.push({
      kind: 'table',
      headers: ['Обозначение', 'Редакция', 'Проверка'],
      colWidthsPct: [42, 26, 32],
      rows: docs.map(d => [d.designation, d.edition, d.verification]),
    });
  }

  blocks.push({ kind: 'heading', text: '5. Выводы', level: 1 });
  for (const line of buildReportConclusion(task, ctx)) {
    blocks.push({ kind: 'paragraph', text: `— ${line}` });
  }

  if (revisions.length > 1) {
    blocks.push({ kind: 'heading', text: '6. История ревизий', level: 1 });
    blocks.push({
      kind: 'table',
      headers: ['Ревизия', 'Дата', 'SHA-256 (начало)'],
      colWidthsPct: [16, 36, 48],
      rows: revisions.map(rev => [
        `р${rev.revision}`,
        new Date(rev.createdAt).toLocaleString('ru-RU'),
        rev.snapshot.inputHash.slice(0, 24) + '…',
      ]),
    });
  }

  blocks.push({ kind: 'heading', text: 'Подписи', level: 1 });
  blocks.push({
    kind: 'signatures',
    items: [
      { role: 'Разработал (инженер-конструктор)', signer: ctx.executor || '' },
      { role: 'Проверил (ГИП / главный конструктор)', signer: ctx.checkedBy || '' },
      { role: 'Нормоконтроль', signer: '' },
    ],
  });
  blocks.push({
    kind: 'paragraph',
    text: 'Расчёт выполнен по нормативным документам, действующим на дату выпуска. Результаты до сверки с рабочей документацией имеют статус предварительного расчёта.',
    small: true,
    italic: true,
  });
  return blocks;
}

/** Полная расчётная записка в Word: титул, исходные данные, формулы, результаты, выводы, подписи. */
export function buildCalculationReportDocx(
  task: CalculationTask,
  revisions: readonly CalculationRevision[],
  ctx: CalculationReportContext,
): Blob {
  const snap = task.currentSnapshot;
  const blocks: DocxBlock[] = [
    ...commonBlocks(task, ctx),
    ...stepsBlocks(snap?.steps ?? []),
    ...tailBlocks(task, ctx, revisions),
  ];
  return buildDocx({ blocks });
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

/** Печатная версия записки: A4, схема из SVG, таблицы и подписи — печать в PDF из браузера. */
export function buildCalculationReportHtml(
  task: CalculationTask,
  revisions: readonly CalculationRevision[],
  ctx: CalculationReportContext,
): string {
  const snap = task.currentSnapshot;
  const ver = getCalculationVerificationSummary(task);
  const rows = (cells: string[], tag = 'td') => `<tr>${cells.map(c => `<${tag}>${esc(c)}</${tag}>`).join('')}</tr>`;

  const inputs = (snap?.inputs ?? task.inputs);
  const results = snap?.results ?? [];
  const steps = snap?.steps ?? [];
  const docs = snap?.normativeDocuments ?? [];

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(task.title)}</title>
<style>
@page { size: A4; margin: 15mm 15mm 15mm 20mm; }
body { font-family: "Times New Roman", serif; font-size: 12pt; color: #111; margin: 0; }
.head { display: flex; justify-content: space-between; font-size: 10pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 4px; margin-bottom: 14px; }
h1 { font-size: 16pt; text-align: center; margin: 8px 0 4px; }
.sub { text-align: center; font-size: 11pt; color: #333; margin-bottom: 16px; }
h2 { font-size: 13pt; margin: 16px 0 8px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 10px; font-size: 10.5pt; }
th, td { border: 1px solid #777; padding: 4px 6px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
.scheme { margin: 10px 0; border: 1px solid #999; padding: 6px; }
.scheme svg { width: 100%; height: auto; }
.sign { display: flex; justify-content: space-between; margin-top: 24px; font-size: 11pt; }
.sign div { width: 46%; }
.line { border-bottom: 1px solid #333; height: 18px; margin-bottom: 4px; }
.note { font-size: 9.5pt; color: #555; margin-top: 10px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint" style="padding:8px 0">
  <button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button>
</div>
<div class="head"><span>Инженерный офис PRO · расчётная записка</span><span>${esc(reportDate())}</span></div>
<h1>${esc(task.title)}</h1>
<div class="sub">${esc(ctx.objectName || ctx.projectName)} · ${esc(ctx.projectName)}</div>

<h2>Общие данные</h2>
<table>
${rows(['Объект капитального строительства', ctx.objectName || ctx.projectName])}
${rows(['Организация', ctx.organization || '—'])}
${rows(['Исполнитель', ctx.executor || '—'])}
${rows(['Проверил', ctx.checkedBy || '—'])}
${rows(['Модуль расчёта', task.moduleId])}
${rows(['Ревизия и дата снимка', `р${task.revision} · ${snap ? new Date(snap.capturedAt).toLocaleString('ru-RU') : 'черновик'}`])}
${rows(['Расчётное ядро', `${task.engineId} v${task.engineVersion}`])}
${rows(['Статус верификации', `${ver.label} (${ver.detail})`])}
${rows(['SHA-256 исходных данных', snap?.inputHash ?? '—'])}
</table>

<h2>1. Исходные данные</h2>
<table><thead><tr><th>Параметр</th><th>Значение</th><th>Ед. изм.</th></tr></thead><tbody>
${inputs.length ? inputs.map(i => rows([i.label, formatVal(i.value), i.unitId ?? '—'])).join('') : rows(['Нет данных', '—', '—'])}
</tbody></table>

<h2>2. Расчёт</h2>
${steps.length
    ? `<table><thead><tr><th>Шаг</th><th>Формула и подстановка</th><th>Результат</th><th>Норма</th></tr></thead><tbody>
${steps.map(s => rows([s.stepTitle, s.substitution ? `${s.formula} · ${s.substitution}` : s.formula, s.result, s.clauseRef ?? '—'])).join('')}
</tbody></table>`
    : '<p>Пошаговый вывод формул для этого модуля не формируется.</p>'}
${ctx.schemeSvg ? `<div class="scheme">${ctx.schemeSvg}<div class="note">${esc(ctx.schemeCaption || 'Расчётная схема')}</div></div>` : ''}

<h2>3. Результаты</h2>
<table><thead><tr><th>Показатель</th><th>Значение</th><th>Ед. изм.</th><th>Оценка</th></tr></thead><tbody>
${results.length
    ? results.map(r => rows([r.label, formatVal(r.value, r.precision ?? 3), r.unitId ?? '—', typeof r.value === 'boolean' ? (r.value ? 'проходит' : 'НЕ ПРОХОДИТ') : '—'])).join('')
    : rows(['Расчётный снимок отсутствует (черновик)', '—', '—', '—'])}
</tbody></table>

${docs.length ? `<h2>4. Нормативные документы</h2><table><thead><tr><th>Обозначение</th><th>Редакция</th><th>Проверка</th></tr></thead><tbody>
${docs.map(d => rows([d.designation, d.edition, d.verification])).join('')}
</tbody></table>` : ''}

<h2>5. Выводы</h2>
${buildReportConclusion(task, ctx).map(line => `<p>— ${esc(line)}</p>`).join('')}

${revisions.length > 1 ? `<h2>6. История ревизий</h2><table><thead><tr><th>Ревизия</th><th>Дата</th><th>SHA-256</th></tr></thead><tbody>
${revisions.map(rev => rows([`р${rev.revision}`, new Date(rev.createdAt).toLocaleString('ru-RU'), rev.snapshot.inputHash.slice(0, 24) + '…'])).join('')}
</tbody></table>` : ''}

<div class="sign">
  <div><div class="line"></div>Разработал: ${esc(ctx.executor || '________________')}</div>
  <div><div class="line"></div>Проверил: ${esc(ctx.checkedBy || '________________')}</div>
</div>
<p class="note">Расчёт выполнен по нормативным документам, действующим на дату выпуска. Результаты до сверки с рабочей документацией имеют статус предварительного расчёта.</p>
</body></html>`;
}
