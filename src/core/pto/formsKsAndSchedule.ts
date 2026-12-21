import type { ProjectRegistry } from '../projects/model';
import type { ProjectParticipantsTemplate } from './acts';
import type { FieldInspectionRecord, WorkScheduleTask, WorkVolumeItem } from './model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from './workLogs';
import { buildXlsx, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';

export interface EnvelopeTakeoffResult {
  kind: 'masonry' | 'plaster-facade' | 'roof';
  netAreaM2: number;
  volumeOrWeight: number;
  materialNeedLabel: string;
}

export function calculatePtoEnvelopeQuantities(args: {
  kind: 'masonry' | 'plaster-facade' | 'roof';
  grossLengthM: number;
  heightOrWidthM: number;
  openingsAreaM2: number;
  thicknessM: number;
  slopeDeg?: number;
  consumptionPerM2?: number;
}): EnvelopeTakeoffResult {
  if (args.grossLengthM <= 0 || args.heightOrWidthM <= 0) {
    throw new RangeError('Габариты должны быть больше нуля.');
  }
  const baseArea = args.grossLengthM * args.heightOrWidthM;
  const slopeFactor = args.kind === 'roof' ? 1 / Math.max(0.2, Math.cos(((args.slopeDeg ?? 0) * Math.PI) / 180)) : 1;
  const netAreaM2 = Math.max(0, baseArea * slopeFactor - Math.max(0, args.openingsAreaM2));

  if (args.kind === 'masonry') {
    const vol = netAreaM2 * Math.max(0.05, args.thicknessM);
    const mortarM3 = vol * 0.24;
    return {
      kind: 'masonry',
      netAreaM2,
      volumeOrWeight: vol,
      materialNeedLabel: `Кладка ${vol.toFixed(2)} м³ (раствор ≈ ${mortarM3.toFixed(2)} м³)`,
    };
  }
  if (args.kind === 'roof') {
    const coverArea = netAreaM2 * 1.12; // 12% на нахлёсты и подрезку
    return {
      kind: 'roof',
      netAreaM2,
      volumeOrWeight: coverArea,
      materialNeedLabel: `Кровля чистая ${netAreaM2.toFixed(2)} м² (заказ с нахлёстом 12%: ${coverArea.toFixed(2)} м²)`,
    };
  }
  const rate = args.consumptionPerM2 ?? 15; // кг/м2 для штукатурки при ~10мм
  const totalKg = netAreaM2 * rate;
  return {
    kind: 'plaster-facade',
    netAreaM2,
    volumeOrWeight: totalKg,
    materialNeedLabel: `Площадь ${netAreaM2.toFixed(2)} м² (расход смеси ~${totalKg.toFixed(0)} кг)`,
  };
}

export interface KsLineRow {
  code: string;
  name: string;
  unit: string;
  periodQty: number;
  cumulativeQty: number;
  unitPrice: number;
  periodAmount: number;
  cumulativeAmount: number;
}

export function buildKsRowsFromAcceptances(
  workItems: readonly WorkVolumeItem[],
  acceptances: readonly WorkAcceptanceEntry[],
  fromDate?: string,
  toDate?: string,
): KsLineRow[] {
  const rows: KsLineRow[] = [];
  for (const item of workItems) {
    const itemAcc = acceptances.filter(a => a.workItemId === item.id);
    const periodQty = itemAcc.length > 0
      ? itemAcc
          .filter(a => (!fromDate || a.acceptedDate >= fromDate) && (!toDate || a.acceptedDate <= toDate))
          .reduce((s, a) => s + a.quantity, 0)
      : item.completedQuantity;
    const cumulativeQty = itemAcc.length > 0
      ? itemAcc
          .filter(a => !toDate || a.acceptedDate <= toDate)
          .reduce((s, a) => s + a.quantity, 0)
      : item.completedQuantity;

    if (periodQty <= 0 && cumulativeQty <= 0) continue;
    const price = item.unitRateCost ?? 0;
    rows.push({
      code: item.code,
      name: item.name,
      unit: item.unitLabel,
      periodQty: Number(periodQty.toFixed(3)),
      cumulativeQty: Number(cumulativeQty.toFixed(3)),
      unitPrice: price,
      periodAmount: Number((periodQty * price).toFixed(2)),
      cumulativeAmount: Number((cumulativeQty * price).toFixed(2)),
    });
  }
  return rows;
}

/** Официальная форма № КС-2 «Акт о приёмке выполненных работ» в Excel (.xlsx). */
export function buildKs2Xlsx(args: {
  projectName: string;
  actNumber: string;
  actDate: string;
  periodFrom: string;
  periodTo: string;
  participants: ProjectParticipantsTemplate | null;
  rows: readonly KsLineRow[];
  overheadPct?: number;
  profitPct?: number;
  vatPct?: number;
}): Blob {
  const directTotal = args.rows.reduce((s, r) => s + r.periodAmount, 0);
  const overhead = directTotal * ((args.overheadPct ?? 0) / 100);
  const profit = directTotal * ((args.profitPct ?? 0) / 100);
  const subtotal = directTotal + overhead + profit;
  const vat = subtotal * ((args.vatPct ?? 20) / 100);
  const grandTotal = subtotal + vat;

  const sheetRows: XlsxSheetSpec['rows'] = [
    [{ value: `Унифицированная форма № КС-2 · Акт о приёмке выполненных работ № ${args.actNumber} от ${args.actDate}`, style: 'banner' }, '', '', '', '', '', ''],
    ['Инвестор / Заказчик:', args.participants?.developerOrg || 'Не указан', '', '', 'Период с:', args.periodFrom || '—', `по ${args.periodTo || '—'}`],
    ['Подрядчик:', args.participants?.contractorOrg || 'Не указан', '', '', 'Стройка / проект:', args.projectName, ''],
    ['', '', '', '', '', '', ''],
    [
      { value: '№ п/п', style: 'header' },
      { value: 'Шифр / Позиция ВОР', style: 'header' },
      { value: 'Наименование работ', style: 'header' },
      { value: 'Ед. изм.', style: 'header' },
      { value: 'Выполнено кол-во', style: 'header' },
      { value: 'Цена за ед., руб.', style: 'header' },
      { value: 'Стоимость, руб.', style: 'header' },
    ],
    ...args.rows.map((r, i) => [i + 1, r.code, r.name, r.unit, r.periodQty, r.unitPrice, r.periodAmount]),
    ['', '', 'Итого прямые затраты по акту:', '', '', '', Number(directTotal.toFixed(2))],
    ...(overhead > 0 ? [['', '', `Накладные расходы (${args.overheadPct}%):`, '', '', '', Number(overhead.toFixed(2))]] : []),
    ...(profit > 0 ? [['', '', `Сметная прибыль (${args.profitPct}%):`, '', '', '', Number(profit.toFixed(2))]] : []),
    ['', '', 'Всего без НДС:', '', '', '', Number(subtotal.toFixed(2))],
    ['', '', `НДС (${args.vatPct ?? 20}%):`, '', '', '', Number(vat.toFixed(2))],
    ['', '', 'ВСЕГО К ОПЛАТЕ ПО КС-2:', '', '', '', Number(grandTotal.toFixed(2))],
    ['', '', '', '', '', '', ''],
    ['Сдал (Подрядчик):', args.participants?.repContractor || '_____________', '', 'Принял (Заказчик):', args.participants?.repDeveloper || '_____________', '', ''],
  ];

  return buildXlsx([{
    name: 'Форма КС-2',
    colWidths: [8, 16, 42, 10, 16, 16, 18],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 6 }],
    rows: sheetRows,
  }]);
}

/** Официальная форма № КС-3 «Справка о стоимости выполненных работ и затрат» в Excel (.xlsx). */
export function buildKs3Xlsx(args: {
  projectName: string;
  docNumber: string;
  docDate: string;
  periodFrom: string;
  periodTo: string;
  participants: ProjectParticipantsTemplate | null;
  rows: readonly KsLineRow[];
  vatPct?: number;
}): Blob {
  const cumTotal = args.rows.reduce((s, r) => s + r.cumulativeAmount, 0);
  const periodTotal = args.rows.reduce((s, r) => s + r.periodAmount, 0);
  const vatRate = (args.vatPct ?? 20) / 100;

  const sheetRows: XlsxSheetSpec['rows'] = [
    [{ value: `Унифицированная форма № КС-3 · Справка о стоимости выполненных работ № ${args.docNumber} от ${args.docDate}`, style: 'banner' }, '', '', '', ''],
    ['Заказчик:', args.participants?.developerOrg || 'Не указан', 'Подрядчик:', args.participants?.contractorOrg || 'Не указан', ''],
    ['Объект / Проект:', args.projectName, 'Отчётный период:', `${args.periodFrom || '—'} — ${args.periodTo || '—'}`, ''],
    ['', '', '', '', ''],
    [
      { value: '№ п/п', style: 'header' },
      { value: 'Наименование пусковых комплексов / видов работ', style: 'header' },
      { value: 'С начала строительства, руб.', style: 'header' },
      { value: 'С начала года, руб.', style: 'header' },
      { value: 'В т.ч. за отчётный период, руб.', style: 'header' },
    ],
    ...args.rows.map((r, i) => [i + 1, `${r.code} · ${r.name}`, r.cumulativeAmount, r.cumulativeAmount, r.periodAmount]),
    ['', 'Итого работ и затрат (без НДС):', Number(cumTotal.toFixed(2)), Number(cumTotal.toFixed(2)), Number(periodTotal.toFixed(2))],
    ['', `Сумма НДС (${args.vatPct ?? 20}%):`, Number((cumTotal * vatRate).toFixed(2)), Number((cumTotal * vatRate).toFixed(2)), Number((periodTotal * vatRate).toFixed(2))],
    ['', 'ВСЕГО стоимость с учётом НДС:', Number((cumTotal * (1 + vatRate)).toFixed(2)), Number((cumTotal * (1 + vatRate)).toFixed(2)), Number((periodTotal * (1 + vatRate)).toFixed(2))],
    ['', '', '', '', ''],
    ['Подрядчик:', args.participants?.repContractor || '_____________', 'Заказчик:', args.participants?.repDeveloper || '_____________', ''],
  ];

  return buildXlsx([{
    name: 'Форма КС-3',
    colWidths: [8, 44, 22, 22, 24],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }],
    rows: sheetRows,
  }]);
}

/** Общий журнал работ (КС-6 / РД-11-05-2007): Раздел 3 (выполнение работ) и Раздел 6 (стройконтроль). */
export function buildKs6JournalXlsx(args: {
  projectName: string;
  participants: ProjectParticipantsTemplate | null;
  workItems: readonly WorkVolumeItem[];
  acceptances: readonly WorkAcceptanceEntry[];
  inspections: readonly FieldInspectionRecord[];
}): Blob {
  const itemMap = new Map(args.workItems.map(w => [w.id, w]));
  const sec3Rows: XlsxSheetSpec['rows'] = [
    [{ value: `Общий журнал работ (РД-11-05-2007 / КС-6) · Раздел 3 · ${args.projectName}`, style: 'banner' }, '', '', '', '', ''],
    [
      { value: 'Дата', style: 'header' },
      { value: 'Шифр и наименование работ', style: 'header' },
      { value: 'Ед.', style: 'header' },
      { value: 'Объём за смену/приёмку', style: 'header' },
      { value: 'Документ / акт', style: 'header' },
      { value: 'Исполнитель (должность, ФИО)', style: 'header' },
    ],
    ...args.acceptances
      .slice()
      .sort((a, b) => a.acceptedDate.localeCompare(b.acceptedDate))
      .map(a => {
        const wi = itemMap.get(a.workItemId);
        return [
          a.acceptedDate,
          wi ? `${wi.code} · ${wi.name}` : a.workItemId,
          wi?.unitLabel ?? '—',
          a.quantity,
          a.actRef || '—',
          a.performer || args.participants?.repContractor || '—',
        ];
      }),
  ];

  const sec6Rows: XlsxSheetSpec['rows'] = [
    [{ value: `Общий журнал работ · Раздел 6 (Сведения о строительном контроле) · ${args.projectName}`, style: 'banner' }, '', '', '', ''],
    [
      { value: 'Дата', style: 'header' },
      { value: 'Выявленные отступления / замечание', style: 'header' },
      { value: 'Оси / отметка', style: 'header' },
      { value: 'Срок / норма', style: 'header' },
      { value: 'Статус устранения', style: 'header' },
    ],
    ...args.inspections.map(ins => [
      ins.updatedAt.slice(0, 10),
      `${ins.title}: ${ins.description}`,
      ins.locationAxis || '—',
      `${ins.dueDate || '—'} · ${ins.normativeRef}`,
      ins.status === 'verified' ? 'Принято' : ins.status === 'resolved' ? 'Устранено' : 'В работе',
    ]),
  ];

  return buildXlsx([
    { name: 'Раздел 3 (Работы)', colWidths: [13, 40, 8, 20, 18, 28], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 5 }], rows: sec3Rows },
    { name: 'Раздел 6 (Контроль)', colWidths: [13, 42, 16, 22, 16], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }], rows: sec6Rows },
  ]);
}

export interface EvaluatedGanttTask extends WorkScheduleTask {
  durationDays: number;
  expectedPercentToday: number;
  lagPercent: number;
  isDelayed: boolean;
  crewsNeeded: number;
  /** Сроки задачи были пустыми или некорректными и восстановлены, чтобы график не падал. */
  datesRepaired: boolean;
}

/** Разбирает дату графика: пустая или битая строка даёт null, а не NaN (иначе падает весь экран). */
function parseScheduleDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  const ms = Date.parse(text.length === 10 ? `${text}T00:00:00Z` : text);
  return Number.isFinite(ms) ? ms : null;
}

/** Числовые поля старых ревизий и импортированных задач могут быть пустыми — считаем их нулём. */
function safeNumber(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function evaluateGanttSchedule(
  tasks: readonly WorkScheduleTask[],
  todayIso = new Date().toISOString().slice(0, 10),
): {
  tasks: EvaluatedGanttTask[];
  projectStart: string | null;
  projectEnd: string | null;
  totalDurationDays: number;
  totalManHours: number;
  totalMachineHours: number;
  delayedCount: number;
  /** Сколько задач пришлось исправить из-за пустых или неверных сроков. */
  datesRepaired: number;
} {
  if (tasks.length === 0) {
    return { tasks: [], projectStart: null, projectEnd: null, totalDurationDays: 0, totalManHours: 0, totalMachineHours: 0, delayedCount: 0, datesRepaired: 0 };
  }
  const dayMs = 86_400_000;
  const todayMs = parseScheduleDate(todayIso) ?? parseScheduleDate(new Date().toISOString().slice(0, 10)) ?? 0;
  let minStart = Infinity;
  let maxEnd = -Infinity;
  let totalManHours = 0;
  let totalMachineHours = 0;
  let delayedCount = 0;
  let datesRepaired = 0;

  const evaluated: EvaluatedGanttTask[] = tasks.map(t => {
    const startParsed = parseScheduleDate(t.startDate);
    const endParsed = parseScheduleDate(t.endDate);
    const repaired = startParsed === null || endParsed === null;
    if (repaired) datesRepaired += 1;
    // Пустой или битый срок не должен ронять экран: берём вторую дату задачи, а если нет и её — сегодня.
    const sMs = startParsed ?? endParsed ?? todayMs;
    const eMs = Math.max(sMs, endParsed ?? startParsed ?? todayMs);
    minStart = Math.min(minStart, sMs);
    maxEnd = Math.max(maxEnd, eMs);
    const durationDays = Math.max(1, Math.round((eMs - sMs) / dayMs) + 1);
    const expected = todayMs <= sMs
      ? 0
      : todayMs >= eMs
        ? 100
        : ((todayMs - sMs) / Math.max(dayMs, eMs - sMs)) * 100;
    const progressPercent = Math.min(100, Math.max(0, safeNumber(t.progressPercent)));
    const lagPercent = Number((expected - progressPercent).toFixed(1));
    const isDelayed = lagPercent > 5 && progressPercent < 100;
    if (isDelayed) delayedCount += 1;
    const laborManHours = safeNumber(t.laborManHours);
    totalManHours += laborManHours;
    totalMachineHours += safeNumber(t.machineHours);
    const crewsNeeded = Math.max(1, Math.ceil(laborManHours / (durationDays * 8)));
    return {
      ...t,
      startDate: isoDay(sMs),
      endDate: isoDay(eMs),
      durationDays,
      expectedPercentToday: Number(expected.toFixed(1)),
      lagPercent,
      isDelayed,
      crewsNeeded,
      datesRepaired: repaired,
    };
  });

  const projectStart = isoDay(minStart);
  const projectEnd = isoDay(maxEnd);
  const totalDurationDays = Math.max(1, Math.round((maxEnd - minStart) / dayMs) + 1);

  return { tasks: evaluated, projectStart, projectEnd, totalDurationDays, totalManHours, totalMachineHours, delayedCount, datesRepaired };
}

export interface VorByLevelRow {
  levelId: string;
  objectName: string;
  buildingName: string;
  levelName: string;
  itemCount: number;
  plannedCost: number;
  completedCost: number;
  avgProgressPercent: number;
}

/** Сводная ведомость ВОР по этажам и объектам (итерация 4.8). */
export function buildVorByLevelSummary(
  workItems: readonly WorkVolumeItem[],
  registry?: ProjectRegistry,
): VorByLevelRow[] {
  const buckets = new Map<string, {
    levelId: string;
    objectName: string;
    buildingName: string;
    levelName: string;
    itemCount: number;
    plannedCost: number;
    completedCost: number;
    progressSum: number;
  }>();

  for (const w of workItems) {
    let levelId = 'unassigned';
    let objectName = 'Общепроектные работы';
    let buildingName = '—';
    let levelName = 'Без привязки к этажу';

    if (w.elementId && registry) {
      const elem = registry.elements.find(e => e.id === w.elementId);
      const lvl = elem ? registry.levels.find(l => l.id === elem.levelId) : undefined;
      const bld = lvl ? registry.buildings.find(b => b.id === lvl.buildingId) : undefined;
      const obj = bld ? registry.objects.find(o => o.id === bld.objectId) : undefined;
      if (lvl) {
        levelId = lvl.id;
        const elevM = lvl.elevationMm !== null ? lvl.elevationMm / 1000 : null;
        levelName = elevM !== null ? `${lvl.name} (${elevM >= 0 ? '+' : ''}${elevM.toFixed(2)} м)` : lvl.name;
        buildingName = bld?.name ?? 'Здание';
        objectName = obj?.name ?? 'Объект';
      } else if (elem) {
        levelId = `elem:${elem.id}`;
        levelName = elem.name;
      }
    }

    const row = buckets.get(levelId) ?? {
      levelId, objectName, buildingName, levelName,
      itemCount: 0, plannedCost: 0, completedCost: 0, progressSum: 0,
    };
    row.itemCount += 1;
    const rate = w.unitRateCost ?? 0;
    row.plannedCost += w.plannedQuantity * rate;
    row.completedCost += w.completedQuantity * rate;
    const prog = w.plannedQuantity > 0 ? Math.min(100, (w.completedQuantity / w.plannedQuantity) * 100) : 0;
    row.progressSum += prog;
    buckets.set(levelId, row);
  }

  return [...buckets.values()].map(b => ({
    levelId: b.levelId,
    objectName: b.objectName,
    buildingName: b.buildingName,
    levelName: b.levelName,
    itemCount: b.itemCount,
    plannedCost: b.plannedCost,
    completedCost: b.completedCost,
    avgProgressPercent: b.itemCount > 0 ? b.progressSum / b.itemCount : 0,
  }));
}

export interface MaterialRequisitionRow {
  workCode: string;
  materialOrWorkName: string;
  unitLabel: string;
  normativeNeedQty: number;
  deliveredBatchQty: number;
  actualSpentQty: number;
  toOrderQty: number;
  overrunQty: number;
}

/** Расчёт потребности и заявки на комплектацию материалов (итерации 4.10–4.13). */
export function buildMaterialRequisitionRows(
  workItems: readonly WorkVolumeItem[],
  batches: readonly MaterialBatchRecord[],
): MaterialRequisitionRow[] {
  return workItems.map(w => {
    const matchedBatches = batches.filter(b =>
      (w.elementId && b.elementId === w.elementId) ||
      b.materialName.toLowerCase().includes(w.name.toLowerCase().slice(0, 8)),
    );
    const deliveredBatchQty = matchedBatches.reduce((s, b) => s + b.quantity, 0);
    const toOrderQty = Math.max(0, w.normativeMaterialQty - deliveredBatchQty);
    const overrunQty = Math.max(0, w.actualMaterialQty - w.normativeMaterialQty);
    return {
      workCode: w.code,
      materialOrWorkName: w.name,
      unitLabel: w.unitLabel,
      normativeNeedQty: w.normativeMaterialQty,
      deliveredBatchQty,
      actualSpentQty: w.actualMaterialQty,
      toOrderQty,
      overrunQty,
    };
  });
}

export function buildMaterialRequisitionXlsx(args: {
  projectName: string;
  requisitionRows: readonly MaterialRequisitionRow[];
  levelRows: readonly VorByLevelRow[];
}): Blob {
  const reqSheet: XlsxSheetSpec['rows'] = [
    [{ value: `Заявка на комплектацию и сравнение расхода · ${args.projectName}`, style: 'banner' }, '', '', '', '', '', '', ''],
    [
      { value: 'Код ВОР', style: 'header' },
      { value: 'Наименование работы / ресурса', style: 'header' },
      { value: 'Ед.', style: 'header' },
      { value: 'Потребность (норма)', style: 'header' },
      { value: 'Поступило (вх. контр.)', style: 'header' },
      { value: 'К заказу (дефицит)', style: 'header' },
      { value: 'Факт списания', style: 'header' },
      { value: 'Перерасход', style: 'header' },
    ],
    ...args.requisitionRows.map(r => [
      r.workCode,
      r.materialOrWorkName,
      r.unitLabel,
      Number(r.normativeNeedQty.toFixed(2)),
      Number(r.deliveredBatchQty.toFixed(2)),
      Number(r.toOrderQty.toFixed(2)),
      Number(r.actualSpentQty.toFixed(2)),
      Number(r.overrunQty.toFixed(2)),
    ]),
  ];

  const levelSheet: XlsxSheetSpec['rows'] = [
    [{ value: `Сводная ведомость ВОР по этажам и объектам · ${args.projectName}`, style: 'banner' }, '', '', '', '', '', ''],
    [
      { value: 'Объект', style: 'header' },
      { value: 'Здание', style: 'header' },
      { value: 'Этаж / отметка', style: 'header' },
      { value: 'Позиций ВОР', style: 'header' },
      { value: 'Выполнение, %', style: 'header' },
      { value: 'План стоимость, ₽', style: 'header' },
      { value: 'Освоено, ₽', style: 'header' },
    ],
    ...args.levelRows.map(l => [
      l.objectName, l.buildingName, l.levelName, l.itemCount,
      Number(l.avgProgressPercent.toFixed(1)),
      Number(l.plannedCost.toFixed(2)),
      Number(l.completedCost.toFixed(2)),
    ]),
  ];

  return buildXlsx([
    { name: 'Заявка на комплектацию', colWidths: [12, 34, 8, 16, 18, 16, 15, 13], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 7 }], rows: reqSheet },
    { name: 'Сводка по этажам', colWidths: [24, 20, 26, 14, 15, 18, 18], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 6 }], rows: levelSheet },
  ]);
}

