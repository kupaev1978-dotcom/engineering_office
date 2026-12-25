import type { CalculationRevision, CalculationTask } from './model';
import { getCalculationVerificationSummary } from './operations';
import { buildReportScopeSummary } from './reportScope';
import type { FrameAnalysis2DResult } from '../structural/frameSolver2d';
import type { StructuralModel } from '../structural/model';
import { formatQuantity } from '../units/model';
import { buildDocx, buildXlsx, type DocxBlock, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';

function formatVal(value: number | string | boolean | null, precision = 3): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') return formatQuantity(value, precision);
  return String(value);
}

/** Экспортирует расчётную задачу в инженерную записку Microsoft Word (.docx). */
export function buildCalculationDocx(
  task: CalculationTask,
  projectName: string,
  revisions: readonly CalculationRevision[] = [],
  embeddedImages: ReadonlyArray<{ bytes: Uint8Array; mimeType: 'image/jpeg' | 'image/png'; caption?: string }> = [],
): Blob {
  const snap = task.currentSnapshot;
  const inputs = snap?.inputs ?? task.inputs;
  const results = snap?.results ?? [];
  const steps = snap?.steps ?? [];
  const messages = snap?.messages ?? [];

  const ver = getCalculationVerificationSummary(task);
  const scope = buildReportScopeSummary(task);
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'РАСЧЁТНАЯ ЗАПИСКА · ИНЖЕНЕРНЫЙ ОФИС PRO · Оформление по ГОСТ Р 21.101-2026 (СПДС)', align: 'right', small: true },
    { kind: 'title', text: task.title, subtitle: `Проект: ${projectName} · Модуль: ${task.moduleId} · ${ver.label}` },
    {
      kind: 'table',
      headers: ['Параметр паспорта расчёта', 'Значение'],
      colWidthsPct: [40, 60],
      rows: [
        ['Проект', projectName],
        ['Модуль расчёта', task.moduleId],
        ['Статус расчёта (предварительный / сверен с РД)', `${ver.label} — ${ver.detail}`],
        ['Ревизия', `р${task.revision}`],
        ['Расчётное ядро', `${task.engineId} v${task.engineVersion}`],
        ['Дата фиксации', snap ? new Date(snap.capturedAt).toLocaleString('ru-RU') : new Date(task.updatedAt).toLocaleString('ru-RU')],
        ['SHA-256 исходных данных', snap?.inputHash ?? 'Черновик (не рассчитан)'],
      ],
    },
    { kind: 'heading', text: '1. Исходные данные', level: 1 },
    {
      kind: 'table',
      headers: ['Параметр', 'Значение', 'Ед. изм.'],
      colWidthsPct: [52, 30, 18],
      rows: inputs.length
        ? inputs.map(i => [i.label, formatVal(i.value), i.unitId ?? '—'])
        : [['Нет зафиксированных исходных данных', '—', '—']],
    },
    { kind: 'heading', text: '2. Результаты расчёта', level: 1 },
    {
      kind: 'table',
      headers: ['Показатель', 'Значение', 'Ед. изм.'],
      colWidthsPct: [52, 30, 18],
      rows: results.length
        ? results.map(r => [r.label, formatVal(r.value, r.precision ?? 3), r.unitId ?? '—'])
        : [['Расчётный снимок отсутствует (статус черновика)', '—', '—']],
    },
  ];
  let section = 3;

  if (steps.length > 0) {
    blocks.push({ kind: 'heading', text: `${section}. Пошаговое решение, формулы и пункты норм`, level: 1 });
    blocks.push({
      kind: 'table',
      headers: ['Шаг расчёта', 'Формула и подстановка', 'Результат', 'Норма / пункт'],
      colWidthsPct: [26, 40, 16, 18],
      rows: steps.map(s => [
        s.stepTitle,
        s.substitution ? `${s.formula}\n${s.substitution}` : s.formula,
        s.result,
        s.clauseRef ?? '—',
      ]),
    });
    section += 1;
  }

  for (const img of embeddedImages) {
    blocks.push({
      kind: 'image',
      bytes: img.bytes,
      mimeType: img.mimeType,
      caption: img.caption,
      widthMm: 165,
      heightMm: 82,
    });
  }

  if (messages.length > 0) {
    blocks.push({ kind: 'heading', text: `${section}. Предупреждения и инженерные допущения`, level: 1 });
    for (const m of messages) {
      blocks.push({ kind: 'paragraph', text: `[${m.severity.toUpperCase()}] ${m.message}`, small: true });
    }
    section += 1;
  }

  if (scope.normEditions.length > 0) {
    blocks.push({ kind: 'heading', text: `${section}. Нормативные документы и редакции СП`, level: 1 });
    blocks.push({
      kind: 'table',
      headers: ['Обозначение', 'Редакция', 'Пункты (где применён)', 'Статус'],
      colWidthsPct: [18, 30, 30, 22],
      rows: scope.normEditions.map(d => [d.designation, d.edition, d.clauses.join('; ') || d.title || '—', d.status]),
    });
    blocks.push({
      kind: 'paragraph',
      text: 'Редакции приведены с учётом изменений по каталогу нормативной базы (актуальность 25.12.2026); при использовании заменённого документа предупреждение выводится в разделе «Границы применимости».',
      small: true,
      italic: true,
    });
    section += 1;
  }

  blocks.push({ kind: 'heading', text: `${section}. Границы применимости и верификация`, level: 1 });
  blocks.push({
    kind: 'table',
    headers: ['Критерий', 'Значение'],
    colWidthsPct: [32, 68],
    rows: [
      ['Статус расчёта', `${scope.verification.label} — ${scope.verification.detail}`],
      [
        'Выход за область применимости',
        scope.scopeWarnings.length
          ? `предупреждений: ${scope.scopeWarnings.length}`
          : 'не выявлен (параметры в пределах области применимости формул и таблиц)',
      ],
      [
        'Верификационный эталон',
        scope.benchmarks.length
          ? scope.benchmarks.map(b => `${b.id} — ${b.passed ? 'пройден' : 'не пройден'}`).join('; ')
          : 'отдельный эталон для модуля не закреплён',
      ],
    ],
  });
  if (scope.scopeWarnings.length > 0) {
    blocks.push({ kind: 'paragraph', text: 'Предупреждения о выходе за область применимости:', bold: true, small: true });
    for (const warning of scope.scopeWarnings) blocks.push({ kind: 'paragraph', text: `— ${warning}`, small: true });
  }
  if (scope.methodNotes.length > 0) {
    blocks.push({ kind: 'paragraph', text: 'Допущения и оценочный характер методики:', bold: true, small: true });
    for (const note of scope.methodNotes) blocks.push({ kind: 'paragraph', text: `— ${note}`, small: true });
  }
  if (scope.benchmarks.length > 0) {
    blocks.push({
      kind: 'table',
      headers: ['Эталон', 'Проверка', 'Эталонный источник', 'Статус'],
      colWidthsPct: [10, 40, 36, 14],
      rows: scope.benchmarks.map(b => [b.id, b.title, b.referenceSource, b.passed ? 'пройден' : 'не пройден']),
    });
  }
  blocks.push({
    kind: 'paragraph',
    text: 'Библиотека верификационных эталонов и самопроверка расчётных ядер — раздел «Расчёты → Самопроверка ядра».',
    small: true,
    italic: true,
  });
  section += 1;

  if (revisions.length > 1) {
    blocks.push({ kind: 'heading', text: `${section}. История ревизий снимков`, level: 1 });
    blocks.push({
      kind: 'table',
      headers: ['Ревизия', 'Дата', 'SHA-256 (начало)', 'Ключевой результат'],
      colWidthsPct: [14, 28, 24, 34],
      rows: revisions.map(rev => [
        `р${rev.revision}`,
        new Date(rev.createdAt).toLocaleString('ru-RU'),
        rev.snapshot.inputHash.slice(0, 16) + '…',
        rev.snapshot.results[0]
          ? `${rev.snapshot.results[0].label}: ${formatVal(rev.snapshot.results[0].value, rev.snapshot.results[0].precision ?? 3)}`
          : '—',
      ]),
    });
  }

  return buildDocx({ blocks });
}

/** Экспортирует расчётную задачу в многолистовую книгу Excel (.xlsx) с числовыми ячейками. */
export function buildCalculationXlsx(
  task: CalculationTask,
  projectName: string,
  revisions: readonly CalculationRevision[] = [],
): Blob {
  const snap = task.currentSnapshot;
  const inputs = snap?.inputs ?? task.inputs;
  const results = snap?.results ?? [];
  const messages = snap?.messages ?? [];

  const ver = getCalculationVerificationSummary(task);
  const scope = buildReportScopeSummary(task);
  const mainRows: XlsxSheetSpec['rows'] = [
    [{ value: task.title, style: 'banner' }, { value: '', style: 'banner' }, { value: '', style: 'banner' }],
    ['Проект', projectName, `Модуль: ${task.moduleId}`],
    ['Ревизия / статус', `р${task.revision} · ${ver.label} (${ver.detail})`, `Ядро: ${task.engineId} v${task.engineVersion}`],
    ['SHA-256 входов', snap?.inputHash ?? '—', snap ? new Date(snap.capturedAt).toLocaleString('ru-RU') : '—'],
    ['Границы применимости', scope.scopeWarnings.length ? scope.scopeWarnings.join('; ') : 'в пределах области применимости', `Предупреждений: ${scope.scopeWarnings.length}`],
    ['Верификационный эталон', scope.benchmarks.length ? scope.benchmarks.map(b => `${b.id} — ${b.passed ? 'пройден' : 'не пройден'}`).join('; ') : 'отдельный эталон для модуля не закреплён', ''],
    ['', '', ''],
    [{ value: 'Исходные данные', style: 'header' }, { value: 'Значение', style: 'header' }, { value: 'Ед. изм.', style: 'header' }],
    ...inputs.map(i => [i.label, i.value, i.unitId ?? '']),
    ['', '', ''],
    [{ value: 'Результаты расчёта', style: 'header' }, { value: 'Значение', style: 'header' }, { value: 'Ед. изм.', style: 'header' }],
    ...results.map(r => [
      r.label,
      typeof r.value === 'number'
        ? { value: r.value, style: 'number' as const }
        : typeof r.value === 'boolean'
          ? { value: r.value ? 'Да' : 'Нет', style: r.value ? ('pass' as const) : ('warn' as const) }
          : r.value,
      r.unitId ?? '',
    ]),
  ];

  if (messages.length > 0) {
    mainRows.push(['', '', '']);
    mainRows.push([{ value: 'Уровень', style: 'header' }, { value: 'Предупреждение / допущение', style: 'header' }, { value: '', style: 'header' }]);
    for (const m of messages) {
      mainRows.push([
        { value: m.severity.toUpperCase(), style: m.severity === 'error' || m.severity === 'warning' ? 'warn' : 'text' },
        m.message,
        '',
      ]);
    }
  }

  if (scope.normEditions.length > 0) {
    mainRows.push(['', '', '']);
    mainRows.push([
      { value: 'Обозначение', style: 'header' },
      { value: 'Редакция', style: 'header' },
      { value: 'Статус / пункты', style: 'header' },
    ]);
    for (const d of scope.normEditions) {
      mainRows.push([d.designation, d.edition, `${d.status}${d.clauses.length ? ` · ${d.clauses.join('; ')}` : ''}`]);
    }
  }

  const sheets: XlsxSheetSpec[] = [
    {
      name: 'Расчётная записка',
      colWidths: [42, 26, 26],
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 2 }],
      rows: mainRows,
    },
  ];

  if ((snap?.steps ?? []).length > 0) {
    sheets.push({
      name: 'Ход расчёта (формулы)',
      colWidths: [28, 36, 36, 18, 22],
      rows: [
        [
          { value: 'Шаг', style: 'header' },
          { value: 'Формула', style: 'header' },
          { value: 'Подстановка', style: 'header' },
          { value: 'Результат', style: 'header' },
          { value: 'Пункт норм', style: 'header' },
        ],
        ...(snap?.steps ?? []).map(s => [
          s.stepTitle,
          s.formula,
          s.substitution ?? '—',
          s.result,
          s.clauseRef ?? '—',
        ]),
      ],
    });
  }

  if (revisions.length > 0) {
    sheets.push({
      name: 'Ревизии',
      colWidths: [12, 24, 24, 34, 20],
      rows: [
        [
          { value: 'Ревизия', style: 'header' },
          { value: 'Дата', style: 'header' },
          { value: 'SHA-256', style: 'header' },
          { value: 'Первый результат', style: 'header' },
          { value: 'Значение', style: 'header' },
        ],
        ...revisions.map(rev => [
          `р${rev.revision}`,
          new Date(rev.createdAt).toLocaleString('ru-RU'),
          rev.snapshot.inputHash.slice(0, 18),
          rev.snapshot.results[0]?.label ?? '—',
          rev.snapshot.results[0]?.value ?? '—',
        ]),
      ],
    });
  }

  return buildXlsx(sheets);
}

/** Выгружает все расчёты проекта в единую сводную книгу Excel (.xlsx). */
export function buildProjectCalculationsXlsx(
  tasks: readonly CalculationTask[],
  projectNamesById: ReadonlyMap<string, string>,
): Blob {
  const summaryRows: XlsxSheetSpec['rows'] = [
    [
      { value: 'Реестр расчётных задач проекта', style: 'banner' },
      { value: '', style: 'banner' },
      { value: '', style: 'banner' },
      { value: '', style: 'banner' },
      { value: '', style: 'banner' },
    ],
    [
      { value: 'Проект', style: 'header' },
      { value: 'Название расчёта', style: 'header' },
      { value: 'Модуль', style: 'header' },
      { value: 'Рев. / Статус', style: 'header' },
      { value: 'SHA-256', style: 'header' },
    ],
    ...tasks.map(t => {
      const ver = getCalculationVerificationSummary(t);
      return [
        projectNamesById.get(t.projectId) ?? t.projectId,
        t.title,
        t.moduleId,
        `р${t.revision} · ${ver.label}`,
        t.currentSnapshot?.inputHash.slice(0, 16) ?? 'черновик',
      ];
    }),
  ];

  const detailRows: XlsxSheetSpec['rows'] = [
    [
      { value: 'Расчёт', style: 'header' },
      { value: 'Раздел', style: 'header' },
      { value: 'Параметр / показатель', style: 'header' },
      { value: 'Значение', style: 'header' },
      { value: 'Ед.', style: 'header' },
    ],
  ];

  for (const t of tasks) {
    const snap = t.currentSnapshot;
    for (const i of snap?.inputs ?? t.inputs) {
      detailRows.push([t.title, 'Вход', i.label, i.value, i.unitId ?? '']);
    }
    for (const r of snap?.results ?? []) {
      detailRows.push([t.title, 'Результат', r.label, r.value, r.unitId ?? '']);
    }
  }

  return buildXlsx([
    { name: 'Сводка расчётов', colWidths: [28, 38, 22, 18, 22], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }], rows: summaryRows },
    { name: 'Входы и результаты', colWidths: [32, 14, 38, 20, 12], rows: detailRows },
  ]);
}

/** Выгружает подробный расчёт 2D рамы (перемещения, реакции, усилия N/Q/M) в Excel (.xlsx). */
export function buildFrameAnalysisXlsx(args: {
  model: StructuralModel;
  sourceName: string;
  result: FrameAnalysis2DResult;
}): Blob {
  const nodeName = (id: string) => args.model.nodes.find(n => n.id === id)?.name ?? id;
  const memberName = (id: string) => args.model.members.find(m => m.id === id)?.name ?? id;

  return buildXlsx([
    {
      name: 'Перемещения и реакции',
      colWidths: [24, 16, 16, 18, 16, 16, 16],
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 6 }],
      rows: [
        [{ value: `2D рама: ${args.model.name} (${args.sourceName})`, style: 'banner' }, '', '', '', '', '', ''],
        [
          { value: 'Узел', style: 'header' },
          { value: 'UX, мм', style: 'header' },
          { value: 'UY, мм', style: 'header' },
          { value: 'θz, мрад', style: 'header' },
          { value: 'Rx, кН', style: 'header' },
          { value: 'Ry, кН', style: 'header' },
          { value: 'Mz, кН·м', style: 'header' },
        ],
        ...args.result.displacements.map(d => {
          const r = args.result.reactions.find(x => x.nodeId === d.nodeId);
          return [
            nodeName(d.nodeId),
            Number(d.uxMm.toFixed(4)),
            Number(d.uyMm.toFixed(4)),
            Number((d.rzRad * 1000).toFixed(4)),
            r ? Number(r.rxKN.toFixed(3)) : 0,
            r ? Number(r.ryKN.toFixed(3)) : 0,
            r ? Number(r.mzKNM.toFixed(3)) : 0,
          ];
        }),
      ],
    },
    {
      name: 'Усилия N, Q, M',
      colWidths: [26, 14, 16, 16, 16, 16, 16],
      rows: [
        [
          { value: 'Стержень', style: 'header' },
          { value: 'Тип', style: 'header' },
          { value: 'Длина, м', style: 'header' },
          { value: '|N|max, кН', style: 'header' },
          { value: '|Q|max, кН', style: 'header' },
          { value: 'M нач, кН·м', style: 'header' },
          { value: '|M|max, кН·м', style: 'header' },
        ],
        ...args.result.memberDiagrams.map(m => [
          memberName(m.memberId),
          m.kind === 'bar' ? 'Ферма' : 'Рама',
          Number(m.lengthM.toFixed(3)),
          Number(m.maxAbsAxialKN.toFixed(3)),
          Number(m.maxAbsShearKN.toFixed(3)),
          Number(m.momentStartKNM.toFixed(3)),
          Number(m.maxAbsMomentKNM.toFixed(3)),
        ]),
      ],
    },
  ]);
}
