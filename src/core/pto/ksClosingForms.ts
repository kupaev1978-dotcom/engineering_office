import { buildDocx, buildXlsx, type DocxBlock, type XlsxCellSpec, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import type { ProjectParticipantsTemplate } from './acts';
import type { FieldInspectionRecord, WorkVolumeItem } from './model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from './workLogs';

export interface KsClosingWorkRow {
  code: string;
  name: string;
  unit: string;
  plannedQty: number;
  completedQty: number;
  unitPrice: number;
  plannedAmount: number;
  completedAmount: number;
  priced: boolean;
}

export interface KsClosingAcceptanceRow {
  id: string;
  acceptedDate: string;
  actRef: string;
  code: string;
  name: string;
  unit: string;
  quantity: number;
  amount: number;
  performer: string;
}

export interface KsClosingSummary {
  projectName: string;
  objectName: string;
  objectAddress: string;
  works: KsClosingWorkRow[];
  acceptances: KsClosingAcceptanceRow[];
  totals: {
    workItemsCount: number;
    worksCount: number;
    completedWorksCount: number;
    acceptancesCount: number;
    plannedCost: number;
    completedCost: number;
    completionByCostPercent: number;
    completionByQtyPercent: number;
  };
  readiness: {
    unpricedCount: number;
    unacceptedCompletedCount: number;
    openDefects: number;
    rejectedBatches: number;
    issues: string[];
    readyToClose: boolean;
  };
  generatedAt: string;
}

export interface KsClosingFormArgs {
  summary: KsClosingSummary;
  actNumber: string;
  actDate: string;
  objectName: string;
  objectAddress: string;
  basis: string;
  projectDocs: string;
  startDate: string;
  endDate: string;
  estimatedCost: number;
  actualCost: number;
  vatPct: number;
  conclusion: string;
  participants: ProjectParticipantsTemplate | null;
}

const fmtMoney = (value: number) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) : '—'
);
const fmtQty = (value: number, digits = 3) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/**
 * Сводка по объекту к сдаче: выполненные работы и их стоимость по КС-2/КС-3,
 * приёмки КС-6а, открытые замечания и замечания к комплектности закрытия объекта.
 */
export function buildKsClosingSummary(args: {
  projectName: string;
  objectName?: string;
  objectAddress?: string;
  workItems: readonly WorkVolumeItem[];
  acceptances: readonly WorkAcceptanceEntry[];
  batches: readonly MaterialBatchRecord[];
  inspections: readonly FieldInspectionRecord[];
  generatedAt?: string;
}): KsClosingSummary {
  const itemMap = new Map(args.workItems.map(w => [w.id, w] as const));

  const works: KsClosingWorkRow[] = args.workItems.map(item => {
    const itemAcc = args.acceptances.filter(a => a.workItemId === item.id);
    const completedQty = itemAcc.length > 0
      ? itemAcc.reduce((s, a) => s + a.quantity, 0)
      : item.completedQuantity;
    const price = item.unitRateCost ?? 0;
    return {
      code: item.code,
      name: item.name,
      unit: item.unitLabel,
      plannedQty: item.plannedQuantity,
      completedQty: Number(completedQty.toFixed(4)),
      unitPrice: price,
      plannedAmount: Number((item.plannedQuantity * price).toFixed(2)),
      completedAmount: Number((completedQty * price).toFixed(2)),
      priced: item.unitRateCost !== null,
    };
  });
  const executedWorks = works.filter(w => w.completedQty > 1e-9);

  const acceptances: KsClosingAcceptanceRow[] = args.acceptances
    .slice()
    .sort((a, b) => a.acceptedDate.localeCompare(b.acceptedDate))
    .map(a => {
      const item = itemMap.get(a.workItemId);
      const price = item?.unitRateCost ?? 0;
      return {
        id: a.id,
        acceptedDate: a.acceptedDate,
        actRef: a.actRef,
        code: item?.code ?? '—',
        name: item?.name ?? a.workItemId,
        unit: item?.unitLabel ?? '',
        quantity: a.quantity,
        amount: Number((a.quantity * price).toFixed(2)),
        performer: a.performer,
      };
    });

  const plannedCost = works.reduce((s, w) => s + w.plannedAmount, 0);
  const completedCost = works.reduce((s, w) => s + w.completedAmount, 0);
  const completionByCostPercent = plannedCost > 1e-9
    ? Math.min(100, (completedCost / plannedCost) * 100)
    : (completedCost > 0 ? 100 : 0);
  const progressValues = args.workItems
    .filter(w => w.plannedQuantity > 0)
    .map(w => Math.min(100, (w.completedQuantity / w.plannedQuantity) * 100));
  const completionByQtyPercent = progressValues.length > 0
    ? progressValues.reduce((s, v) => s + v, 0) / progressValues.length
    : 0;

  const unpricedCount = args.workItems.filter(w =>
    w.unitRateCost === null && (w.plannedQuantity > 0 || w.completedQuantity > 0) && w.plannedQuantity + w.completedQuantity > 0,
  ).length;
  const unacceptedCompletedCount = args.workItems.filter(w =>
    w.completedQuantity > 0 && !args.acceptances.some(a => a.workItemId === w.id),
  ).length;
  const openDefects = args.inspections.filter(i =>
    i.kind === 'defect' && (i.status === 'open' || i.status === 'in_progress'),
  ).length;
  const rejectedBatches = args.batches.filter(b => b.status === 'rejected').length;

  const issues: string[] = [];
  if (args.workItems.length === 0) {
    issues.push('В ВОР нет позиций — итоговая стоимость и перечень работ для закрытия объекта не сформированы.');
  }
  if (unpricedCount > 0) {
    issues.push(`Не заполнена расценка у позиций ВОР: ${unpricedCount} — итоговая стоимость строительства неполная.`);
  }
  if (unacceptedCompletedCount > 0) {
    issues.push(`По выполненным позициям ВОР нет приёмок КС-6а: ${unacceptedCompletedCount} — не подтверждены объёмы для КС-2.`);
  }
  if (openDefects > 0) {
    issues.push(`Открытые замечания стройконтроля: ${openDefects} — закройте до приёмки объекта.`);
  }
  if (rejectedBatches > 0) {
    issues.push(`Забракованные партии материалов: ${rejectedBatches} — требуют замены или подтверждения качества.`);
  }
  if (args.workItems.length > 0 && completedCost <= 0) {
    issues.push('Нет выполненного объёма со стоимостью — объект к сдаче не предъявлен.');
  }
  if (executedWorks.length > 0 && args.acceptances.length === 0) {
    issues.push('Приёмки КС-6а не зафиксированы — перечень КС-2 и КС-3 пуст.');
  }

  return {
    projectName: args.projectName,
    objectName: args.objectName?.trim() || args.projectName,
    objectAddress: args.objectAddress?.trim() || '',
    works,
    acceptances,
    totals: {
      workItemsCount: args.workItems.length,
      worksCount: works.length,
      completedWorksCount: executedWorks.length,
      acceptancesCount: acceptances.length,
      plannedCost: Number(plannedCost.toFixed(2)),
      completedCost: Number(completedCost.toFixed(2)),
      completionByCostPercent: Number(completionByCostPercent.toFixed(1)),
      completionByQtyPercent: Number(completionByQtyPercent.toFixed(1)),
    },
    readiness: {
      unpricedCount,
      unacceptedCompletedCount,
      openDefects,
      rejectedBatches,
      issues,
      readyToClose: issues.length === 0,
    },
    generatedAt: args.generatedAt ?? new Date().toISOString(),
  };
}

function vatLines(args: KsClosingFormArgs): { estimatedVat: number; estimatedWithVat: number; actualVat: number; actualWithVat: number; rate: number } {
  const rate = Number.isFinite(args.vatPct) && args.vatPct > 0 ? args.vatPct : 0;
  const estimatedVat = args.estimatedCost * (rate / 100);
  const actualVat = args.actualCost * (rate / 100);
  return {
    rate,
    estimatedVat,
    estimatedWithVat: args.estimatedCost + estimatedVat,
    actualVat,
    actualWithVat: args.actualCost + actualVat,
  };
}

function signaturesFor(args: KsClosingFormArgs): Array<{ role: string; signer: string; basis?: string }> {
  const p = args.participants;
  const items: Array<{ role: string; signer: string; basis?: string }> = [
    {
      role: 'Застройщик / технический заказчик',
      signer: p?.repDeveloper || '',
      basis: p?.developerOrg || p?.repDeveloperBasis || undefined,
    },
    {
      role: 'Генподрядчик',
      signer: p?.repContractor || '',
      basis: p?.contractorOrg || p?.repContractorBasis || undefined,
    },
    {
      role: 'Проектная организация',
      signer: p?.repDesigner || '',
      basis: p?.designerOrg || p?.repDesignerBasis || undefined,
    },
  ];
  if (p?.subcontractorOrg || p?.repSubcontractor) {
    items.push({
      role: 'Субподрядчик / исполнитель работ',
      signer: p?.repSubcontractor || '',
      basis: p?.subcontractorOrg || p?.repSubcontractorBasis || undefined,
    });
  }
  return items;
}

const WORKS_HEADERS = ['№', 'Шифр', 'Наименование работ', 'Ед.', 'Объём', 'Цена, ₽', 'Стоимость, ₽'];
const WORKS_WIDTHS = [6, 12, 34, 8, 12, 14, 16];

function workDocxRows(summary: KsClosingSummary): Array<Array<string | number>> {
  const rows: Array<Array<string | number>> = summary.works.map((r, idx) => [
    idx + 1,
    r.code,
    r.name,
    r.unit,
    fmtQty(r.completedQty),
    fmtMoney(r.unitPrice),
    fmtMoney(r.completedAmount),
  ]);
  if (rows.length === 0) {
    rows.push(['—', '—', 'Выполненные работы не предъявлены', '—', '—', '—', '—']);
  }
  rows.push(['', '', 'ИТОГО стоимость по актам КС-2 / справкам КС-3', '', '', '', fmtMoney(summary.totals.completedCost)]);
  return rows;
}

const ACCEPTANCE_HEADERS = ['Дата', 'Акт / основание', 'Работы', 'Объём', 'Сумма, ₽'];
const ACCEPTANCE_WIDTHS = [12, 18, 42, 14, 16];

function acceptanceDocxRows(summary: KsClosingSummary): Array<Array<string | number>> {
  if (summary.acceptances.length === 0) {
    return [['—', '—', 'Приёмки КС-6а не зафиксированы', '—', '—']];
  }
  return summary.acceptances.map(a => [
    a.acceptedDate,
    a.actRef || '—',
    `${a.code} · ${a.name}`,
    `${fmtQty(a.quantity)} ${a.unit}`,
    fmtMoney(a.amount),
  ]);
}

function acceptanceXlsxRows(summary: KsClosingSummary): XlsxSheetSpec['rows'] {
  return [
    ...summary.acceptances.map(a => [
      a.acceptedDate,
      a.actRef || '—',
      `${a.code} · ${a.name}`,
      `${fmtQty(a.quantity)} ${a.unit}`,
      a.amount,
      a.performer || '—',
    ]),
  ];
}

function commonDocxFields(args: KsClosingFormArgs): DocxBlock[] {
  const p = args.participants;
  const vat = vatLines(args);
  const s = args.summary;
  const blocks: DocxBlock[] = [
    { kind: 'field', label: 'Номер и дата акта', value: `№ ${args.actNumber} от ${args.actDate}` },
    { kind: 'field', label: 'Объект капитального строительства', value: `${args.objectName}${args.objectAddress ? `, ${args.objectAddress}` : ''}` },
    { kind: 'field', label: 'Застройщик / технический заказчик', value: p?.developerOrg || '—' },
    { kind: 'field', label: 'Генподрядчик (подрядчик)', value: p?.contractorOrg || '—' },
    { kind: 'field', label: 'Проектная организация', value: p?.designerOrg || '—' },
    { kind: 'field', label: 'Основание', value: args.basis.trim() || '—' },
    { kind: 'field', label: 'Проектно-сметная документация', value: args.projectDocs.trim() || '—' },
    { kind: 'field', label: 'Сроки строительства (начало — окончание)', value: `${args.startDate || '—'} — ${args.endDate || '—'}` },
    { kind: 'field', label: 'Стоимость по утверждённой проектно-сметной документации, ₽', value: fmtMoney(args.estimatedCost) },
    { kind: 'field', label: 'Фактическая стоимость строительства, ₽', value: fmtMoney(args.actualCost) },
    ...(vat.rate > 0
      ? [{
        kind: 'field' as const,
        label: `Справочно, НДС ${vat.rate}%`,
        value: `Сметная: ${fmtMoney(vat.estimatedVat)} ₽ (всего ${fmtMoney(vat.estimatedWithVat)} ₽) · фактическая: ${fmtMoney(vat.actualVat)} ₽ (всего ${fmtMoney(vat.actualWithVat)} ₽)`,
      }]
      : []),
    {
      kind: 'field',
      label: 'Состояние объекта к сдаче',
      value: `Готовность по стоимости: ${s.totals.completionByCostPercent}% · выполнено работ: ${s.totals.completedWorksCount} · приёмок КС-6а: ${s.totals.acceptancesCount}${s.readiness.issues.length ? ` · замечаний к сдаче: ${s.readiness.issues.length}` : ' · замечаний к сдаче нет'}`,
    },
  ];
  return blocks;
}

function closingXlsx(args: KsClosingFormArgs, formTitle: string, sheetTitle: string): Blob {
  const s = args.summary;
  const vat = vatLines(args);
  const p = args.participants;
  const cellHeader = (value: string): XlsxCellSpec => ({ value, style: 'header' });
  const cellBanner = (value: string): XlsxCellSpec => ({ value, style: 'banner' });
  const formRows: XlsxSheetSpec['rows'] = [
    [cellBanner(`${formTitle} · № ${args.actNumber} от ${args.actDate}`), '', '', '', '', '', ''],
    ['Объект капитального строительства:', `${args.objectName}${args.objectAddress ? `, ${args.objectAddress}` : ''}`, '', '', '', '', ''],
    ['Застройщик / технический заказчик:', p?.developerOrg || '—', '', 'Генподрядчик:', p?.contractorOrg || '—', '', ''],
    ['Проектная организация:', p?.designerOrg || '—', '', 'Основание:', args.basis.trim() || '—', '', ''],
    ['Проектно-сметная документация:', args.projectDocs.trim() || '—', '', 'Сроки строительства:', `${args.startDate || '—'} — ${args.endDate || '—'}`, '', ''],
    ['Стоимость по ПСД, ₽:', args.estimatedCost, '', 'Фактическая стоимость, ₽:', args.actualCost, '', ''],
    ...(vat.rate > 0
      ? [['НДС, %:', vat.rate, '', 'Сметная с НДС, ₽:', vat.estimatedWithVat, 'Фактическая с НДС, ₽:', vat.actualWithVat]]
      : []),
    ['Готовность по стоимости, %:', s.totals.completionByCostPercent, '', 'Позиций ВОР:', s.totals.workItemsCount, 'Приёмок КС-6а:', s.totals.acceptancesCount],
    [],
    [
      cellHeader('№'),
      cellHeader('Шифр'),
      cellHeader('Наименование работ'),
      cellHeader('Ед.'),
      cellHeader('Объём'),
      cellHeader('Цена, ₽'),
      cellHeader('Стоимость, ₽'),
    ],
    ...(s.works.length > 0
      ? s.works.map((r, i) => [i + 1, r.code, r.name, r.unit, r.completedQty, r.unitPrice, r.completedAmount])
      : [['—', '', 'Выполненные работы не предъявлены', '', 0, 0, 0]]),
    ['', '', 'ИТОГО стоимость по актам КС-2 / справкам КС-3:', '', '', '', s.totals.completedCost],
    [],
    ['Заключение приёмочной комиссии:', args.conclusion, '', '', '', '', ''],
    [],
    ['Сдал (подрядчик):', p?.repContractor || '_____________', '', 'Принял (заказчик):', p?.repDeveloper || '_____________', '', ''],
    ['Проектировщик:', p?.repDesigner || '_____________', '', '', '', '', ''],
    ...(s.readiness.issues.length > 0
      ? [
        [],
        [cellHeader('Замечания к сдаче объекта'), '', '', '', '', '', ''],
        ...s.readiness.issues.map((issue, i) => [`${i + 1}. ${issue}`, '', '', '', '', '', '']),
      ]
      : []),
  ];

  const registryRows: XlsxSheetSpec['rows'] = [
    [cellBanner(`Реестр приёмок КС-6а и оснований к актам КС-2 / КС-3 · ${args.objectName}`), '', '', '', '', ''],
    [
      cellHeader('Дата'),
      cellHeader('Акт / основание'),
      cellHeader('Работы'),
      cellHeader('Объём'),
      cellHeader('Сумма, ₽'),
      cellHeader('Исполнитель'),
    ],
    ...(s.acceptances.length > 0
      ? acceptanceXlsxRows(s)
      : [['—', '—', 'Приёмки КС-6а не зафиксированы', '—', 0, '—']]),
    ['', '', 'ИТОГО', '', s.totals.completedCost, ''],
  ];

  return buildXlsx([
    { name: sheetTitle, colWidths: [7, 30, 36, 12, 16, 14, 18], rows: formRows },
    { name: 'КС-2 и КС-3', colWidths: [12, 18, 42, 14, 16, 22], rows: registryRows },
  ]);
}

/** Унифицированная форма № КС-11 «Акт приёмки законченного строительством объекта» — Word (.docx). */
export function buildKs11Docx(args: KsClosingFormArgs): Blob {
  const blocks: DocxBlock[] = [
    { kind: 'title', text: 'АКТ ПРИЁМКИ ЗАКОНЧЕННОГО СТРОИТЕЛЬСТВОМ ОБЪЕКТА', subtitle: 'Унифицированная форма № КС-11 · утв. Постановлением Госкомстата России от 11.11.1999 № 100' },
    ...commonDocxFields(args),
    { kind: 'heading', text: '1. Перечень выполненных работ (акты КС-2, справки КС-3)', level: 1 },
    {
      kind: 'table',
      headers: WORKS_HEADERS,
      colWidthsPct: WORKS_WIDTHS,
      rows: workDocxRows(args.summary),
    },
    { kind: 'heading', text: `2. Реестр приёмок КС-6а и оснований КС-2 / КС-3 (${args.summary.acceptances.length})`, level: 1 },
    {
      kind: 'table',
      headers: ACCEPTANCE_HEADERS,
      colWidthsPct: ACCEPTANCE_WIDTHS,
      rows: acceptanceDocxRows(args.summary),
    },
    { kind: 'heading', text: '3. Заключение приёмочной комиссии', level: 1 },
    { kind: 'paragraph', text: args.conclusion.trim() || 'Заключение приёмочной комиссии не заполнено.' },
    ...(args.summary.readiness.issues.length > 0
      ? [
        { kind: 'heading' as const, text: `4. Замечания к сдаче объекта (${args.summary.readiness.issues.length})`, level: 1 as const },
        ...args.summary.readiness.issues.map((issue, idx) => ({ kind: 'paragraph' as const, text: `${idx + 1}. ${issue}` })),
      ]
      : []),
    { kind: 'signatures', items: signaturesFor(args) },
  ];
  return buildDocx({ blocks });
}

/** Форма № КС-11 в Excel (.xlsx): форма акта и реестр КС-2 / КС-3. */
export function buildKs11Xlsx(args: KsClosingFormArgs): Blob {
  return closingXlsx(args, 'Унифицированная форма № КС-11 · Акт приёмки законченного строительством объекта', 'Форма КС-11');
}

/** Унифицированная форма № КС-14 «Акт приёмки объекта в эксплуатацию» — Word (.docx). */
export function buildKs14Docx(args: KsClosingFormArgs): Blob {
  const s = args.summary;
  const blocks: DocxBlock[] = [
    { kind: 'title', text: 'АКТ ПРИЁМКИ ОБЪЕКТА В ЭКСПЛУАТАЦИЮ', subtitle: 'Унифицированная форма № КС-14 · утв. Постановлением Госкомстата России от 30.10.1997 № 71а' },
    ...commonDocxFields(args),
    { kind: 'heading', text: '1. Перечень принятых в эксплуатацию работ и затрат (КС-2 / КС-3)', level: 1 },
    {
      kind: 'table',
      headers: WORKS_HEADERS,
      colWidthsPct: WORKS_WIDTHS,
      rows: workDocxRows(args.summary),
    },
    { kind: 'heading', text: '2. Приложения к акту', level: 1 },
    {
      kind: 'paragraph',
      text: `1. Акт приёмки законченного строительством объекта (КС-11). 2. Акты о приёмке выполненных работ (КС-2) и справки о стоимости (КС-3): выполнено позиций — ${s.totals.completedWorksCount}, приёмок КС-6а — ${s.totals.acceptancesCount}. 3. Исполнительная документация по объекту.`,
    },
    { kind: 'heading', text: `3. Заключение приёмочной комиссии`, level: 1 },
    { kind: 'paragraph', text: args.conclusion.trim() || 'Заключение приёмочной комиссии не заполнено.' },
    ...(s.readiness.issues.length > 0
      ? [
        { kind: 'heading' as const, text: `4. Замечания к сдаче объекта (${s.readiness.issues.length})`, level: 1 as const },
        ...s.readiness.issues.map((issue, idx) => ({ kind: 'paragraph' as const, text: `${idx + 1}. ${issue}` })),
      ]
      : []),
    { kind: 'signatures', items: signaturesFor(args) },
  ];
  return buildDocx({ blocks });
}

/** Форма № КС-14 в Excel (.xlsx): акт приёмки в эксплуатацию и реестр КС-2 / КС-3. */
export function buildKs14Xlsx(args: KsClosingFormArgs): Blob {
  return closingXlsx(args, 'Унифицированная форма № КС-14 · Акт приёмки объекта в эксплуатацию', 'Форма КС-14');
}
