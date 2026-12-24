import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import { KOKK_STAGE_LABELS, summarizeKokkInspection, type KokkInspectionRecord, type TtkTemplate } from './ttkKokk';
import { buildTtkSchematicSvg } from './ttkKokkSchematic';

const STATUS_RU: Record<KokkInspectionRecord['entries'][number]['status'], string> = {
  pending: 'Ожидает',
  passed: 'В допуске',
  defect: 'Замечание',
  fixed: 'Исправлено',
};

export function buildKokkReportDocx(args: {
  kokk: KokkInspectionRecord;
  template?: TtkTemplate;
  projectName: string;
}): Blob {
  const { kokk, template, projectName } = args;
  const stats = summarizeKokkInspection(kokk);

  const blocks: DocxBlock[] = [
    { kind: 'title', text: 'КАРТА ОПЕРАЦИОННОГО КОНТРОЛЯ КАЧЕСТВА (КОКК)', subtitle: `${kokk.ttkCode} · ${kokk.ttkTitle}` },
    { kind: 'field', label: 'Объект', value: projectName },
    { kind: 'field', label: 'Захватка / оси / этаж', value: kokk.locationAxis },
    { kind: 'field', label: 'Дата проверки', value: kokk.inspectionDate },
    { kind: 'field', label: 'Нормативное основание', value: kokk.normRef },
    {
      kind: 'paragraph',
      bold: true,
      text: `Итог контроля: выполнено ${stats.passed + stats.fixed} из ${stats.total} (${stats.completionPct}%), замечаний открыто: ${stats.defects}. Статус: ${stats.readyForAosr ? 'ПРИНЯТО (готово к АОСР)' : 'В РАБОТЕ / ЕСТЬ ЗАМЕЧАНИЯ'}.`,
    },
  ];

  if (template) {
    blocks.push(
      { kind: 'heading', text: '1. Технологические требования (краткая ТТК)' },
      { kind: 'field', label: 'Область применения', value: template.scopeConditions },
      { kind: 'field', label: 'Звено и приборы контроля', value: template.crewAndTools },
      ...template.operations.map((op, i) => ({ kind: 'paragraph' as const, text: `${i + 1}. ${op}` })),
      { kind: 'heading', text: '2. Ключевые требования охраны труда и техники безопасности' },
      ...template.safetyRules.map(rule => ({ kind: 'paragraph' as const, text: `• ${rule}` })),
      ...((template.risksAndViolations?.length ?? 0) > 0
        ? [
            { kind: 'heading' as const, text: '2.1. Риски и типичные нарушения' },
            ...template.risksAndViolations!.map(r => ({ kind: 'paragraph' as const, text: `! ${r}` })),
          ]
        : []),
    );
  }

  blocks.push(
    { kind: 'heading', text: '3. Таблица операционного контроля качества по стадиям' },
    {
      kind: 'table',
      headers: ['Стадия', 'Контролируемый параметр', 'Допуск (норма)', 'Метод и объём', 'Факт. замер', 'Статус', 'Контролёр'],
      rows: kokk.entries.map(e => [
        KOKK_STAGE_LABELS[e.stage],
        e.parameter,
        e.tolerance,
        `${e.methodAndTool} (${e.frequency})`,
        e.actualValue ? `${e.actualValue}${e.unitHint ? ` ${e.unitHint}` : ''}` : '—',
        STATUS_RU[e.status],
        e.responsibleRole,
      ]),
    },
    { kind: 'heading', text: '4. Подписи ответственных лиц' },
    {
      kind: 'signatures',
      items: [
        { role: 'Производитель работ (мастер / прораб)', signer: kokk.masterName || '____________________' },
        { role: 'Представитель строительного контроля', signer: kokk.techSupervisionName || '____________________' },
      ],
    },
    ...(kokk.notes ? [{ kind: 'paragraph' as const, text: `Примечания: ${kokk.notes}` }] : []),
  );

  return buildDocx({ blocks, landscape: true });
}

const escHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function buildKokkPrintHtml(args: {
  kokk: KokkInspectionRecord;
  template?: TtkTemplate;
  projectName: string;
}): string {
  const { kokk, template, projectName } = args;
  const stats = summarizeKokkInspection(kokk);
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>КОКК ${escHtml(kokk.ttkCode)}</title>
  <style>body{font-family:Arial,sans-serif;font-size:12px;color:#111;margin:20px}h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 6px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #333;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f1f5f9}.meta{margin-bottom:10px;line-height:1.45}.scheme{margin:8px 0 12px}.scheme svg{width:100%;height:auto;max-width:760px;display:block}.sign{margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:18px}@media print{@page{size:A4 landscape;margin:12mm}}</style>
  </head><body>
  <h1>КАРТА ОПЕРАЦИОННОГО КОНТРОЛЯ КАЧЕСТВА (${escHtml(kokk.ttkCode)})</h1>
  <div class="meta"><b>${escHtml(kokk.ttkTitle)}</b><br>Объект: ${escHtml(projectName)} · Участок/оси: ${escHtml(kokk.locationAxis)} · Дата: ${escHtml(kokk.inspectionDate)}<br>Нормативы: ${escHtml(kokk.normRef)} · Выполнено: ${stats.passed + stats.fixed}/${stats.total} (${stats.completionPct}%), замечаний: ${stats.defects}</div>
  ${template ? `<h2>Краткая технология и ТБ</h2><p><b>Применение:</b> ${escHtml(template.scopeConditions)}<br><b>Инструмент/приборы:</b> ${escHtml(template.crewAndTools)}</p><ul>${template.safetyRules.map(s => `<li>${escHtml(s)}</li>`).join('')}</ul>${(template.risksAndViolations?.length ?? 0) > 0 ? `<h2>Риски и типичные нарушения</h2><ul>${template.risksAndViolations!.map(r => `<li>${escHtml(r)}</li>`).join('')}</ul>` : ''}` : ''}
  ${template && template.checks.length > 0 ? `<h2>Схема контроля качества (${template.checks.length} точек)</h2><div class="scheme">${buildTtkSchematicSvg(template).svg}</div>` : ''}
  <h2>Контрольные точки (входной / операционный / приёмочный)</h2>
  <table><thead><tr><th>Стадия</th><th>Параметр</th><th>Допуск</th><th>Метод и объём</th><th>Факт</th><th>Статус</th><th>Ответств.</th></tr></thead>
  <tbody>${kokk.entries.map(e => `<tr><td>${escHtml(KOKK_STAGE_LABELS[e.stage])}</td><td>${escHtml(e.parameter)}</td><td>${escHtml(e.tolerance)}</td><td>${escHtml(e.methodAndTool)} (${escHtml(e.frequency)})</td><td><b>${escHtml(e.actualValue || '—')}</b> ${escHtml(e.unitHint)}</td><td>${escHtml(STATUS_RU[e.status])}</td><td>${escHtml(e.responsibleRole)}</td></tr>`).join('')}</tbody></table>
  <div class="sign"><div>Производитель работ (прораб): ________________ / ${escHtml(kokk.masterName || '________')} /</div><div>Строительный контроль: ________________ / ${escHtml(kokk.techSupervisionName || '________')} /</div></div>
  </body></html>`;
}

/** Выгружает саму технологическую карту (ТТК) в Word: операции, допуски, звено и требования безопасности. */
export function buildTtkCardDocx(args: { template: TtkTemplate; projectName: string }): Blob {
  const { template, projectName } = args;
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'ТЕХНОЛОГИЧЕСКАЯ КАРТА · СП 48.13330 / СП 70.13330', align: 'right', small: true },
    { kind: 'title', text: `${template.code} · ${template.title}`, subtitle: `Объект: ${projectName}` },
    { kind: 'field', label: 'Нормативное основание', value: template.normRef },
    { kind: 'field', label: 'Область применения', value: template.scopeConditions },
    { kind: 'field', label: 'Состав звена и инструмент', value: template.crewAndTools },
    { kind: 'heading', text: '1. Технологические операции', level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Операция'],
      colWidthsPct: [8, 92],
      rows: template.operations.map((op, i) => [i + 1, op]),
    },
    { kind: 'heading', text: '2. Контроль качества (входной / операционный / приёмочный)', level: 1 },
    {
      kind: 'table',
      headers: ['Стадия', 'Параметр', 'Допуск', 'Метод и объём', 'Ответственный', 'Фото'],
      rows: template.checks.map(c => [
        KOKK_STAGE_LABELS[c.stage],
        c.parameter,
        c.tolerance,
        `${c.methodAndTool} (${c.frequency})`,
        c.responsibleRole,
        c.photoRequired ? 'да' : '—',
      ]),
    },
    { kind: 'heading', text: '3. Требования охраны труда и техники безопасности', level: 1 },
    ...template.safetyRules.map(rule => ({ kind: 'paragraph' as const, text: `• ${rule}` })),
    ...((template.risksAndViolations?.length ?? 0) > 0
      ? [
          { kind: 'heading' as const, text: '4. Риски и типичные нарушения', level: 1 as const },
          ...template.risksAndViolations!.map(r => ({ kind: 'paragraph' as const, text: `! ${r}` })),
        ]
      : []),
    {
      kind: 'signatures',
      items: [
        { role: 'Разработал', signer: '________________' },
        { role: 'Проверил (ПТО)', signer: '________________' },
      ],
    },
  ];
  return buildDocx({ blocks, landscape: true });
}

/** Печатная форма ТТК для A4. */
export function buildTtkCardPrintHtml(args: { template: TtkTemplate; projectName: string }): string {
  const { template, projectName } = args;
  return `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>ТТК ${escHtml(template.code)}</title>
  <style>body{font-family:Arial,sans-serif;font-size:12px;color:#111;margin:20px}h1{font-size:16px;margin:0 0 4px}h2{font-size:13px;margin:14px 0 6px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #333;padding:5px 7px;text-align:left;vertical-align:top}th{background:#f1f5f9}.meta{margin-bottom:10px;line-height:1.45}.scheme{margin:8px 0 12px}.scheme svg{width:100%;height:auto;max-width:760px;display:block}@media print{@page{size:A4 landscape;margin:12mm}}</style>
  </head><body>
  <h1>ТЕХНОЛОГИЧЕСКАЯ КАРТА: ${escHtml(template.code)} · ${escHtml(template.title)}</h1>
  <div class="meta"><b>Объект:</b> ${escHtml(projectName)}<br><b>Норматив:</b> ${escHtml(template.normRef)}<br><b>Область применения:</b> ${escHtml(template.scopeConditions)}<br><b>Состав звена и инструмент:</b> ${escHtml(template.crewAndTools)}</div>
  <h2>1. Технологические операции</h2>
  <table><thead><tr><th>№</th><th>Операция</th></tr></thead><tbody>${template.operations.map((op, i) => `<tr><td>${i + 1}</td><td>${escHtml(op)}</td></tr>`).join('')}</tbody></table>
  ${template.checks.length > 0 ? `<h2>Схема контроля качества (${template.checks.length} точек)</h2><div class="scheme">${buildTtkSchematicSvg(template).svg}</div>` : ''}
  <h2>2. Контроль качества</h2>
  <table><thead><tr><th>Стадия</th><th>Параметр</th><th>Допуск</th><th>Метод и объём</th><th>Ответственный</th><th>Фото</th></tr></thead><tbody>${template.checks.map(c => `<tr><td>${escHtml(KOKK_STAGE_LABELS[c.stage])}</td><td>${escHtml(c.parameter)}</td><td>${escHtml(c.tolerance)}</td><td>${escHtml(c.methodAndTool)} (${escHtml(c.frequency)})</td><td>${escHtml(c.responsibleRole)}</td><td>${c.photoRequired ? 'да' : '—'}</td></tr>`).join('')}</tbody></table>
  <h2>3. Охрана труда и техника безопасности</h2>
  <ul>${template.safetyRules.map(rule => `<li>${escHtml(rule)}</li>`).join('')}</ul>
  ${(template.risksAndViolations?.length ?? 0) > 0 ? `<h2>4. Риски и типичные нарушения</h2><ul>${template.risksAndViolations!.map(r => `<li>${escHtml(r)}</li>`).join('')}</ul>` : ''}
  <div class="meta" style="margin-top:20px">Разработал: ________________ · Проверил (ПТО): ________________</div>
  </body></html>`;
}
