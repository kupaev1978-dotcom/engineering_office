import type { ProjectRegistry } from '../projects/model';
import type { WorkVolumeItem } from './model';
import {
  ESTIMATE_BASE_REGION_ID,
  ESTIMATE_SOURCE_NOTE,
  estimateRateStructureAtRate,
  estimateUnitRate,
  findEstimateRate,
  findRegionalIndex,
  roundMoney,
  sanitizeEstimateCoefficient,
  type EstimatedPriceStructure,
  type EstimateRateEntry,
  type RegionalIndexEntry,
} from '../norms/estimateRates';
import { buildXlsx, type XlsxCellSpec, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';

export interface EstimateSettings {
  regionId: string;
  coefficient: number;
}

export const DEFAULT_ESTIMATE_SETTINGS: EstimateSettings = {
  regionId: ESTIMATE_BASE_REGION_ID,
  coefficient: 1,
};

export interface EstimateLine {
  item: WorkVolumeItem;
  rate: EstimateRateEntry | null;
  /** Расценка задана вручную, а не из справочника укрупнённых расценок. */
  manual: boolean;
  regionalIndex: number;
  coefficient: number;
  baseRateRub: number;
  appliedRateRub: number;
  /** Структура цены за единицу; для ручных расценок не задана. */
  unitStructure: EstimatedPriceStructure | null;
  plannedCostRub: number;
  completedCostRub: number;
}

export interface EstimateStructureTotals extends EstimatedPriceStructure {
  /** Стоимость позиций с ручной расценкой (структура по справочнику не задана). */
  manualRub: number;
}

export interface EstimateStructureSharesPct {
  materialsPct: number;
  laborPct: number;
  machineryPct: number;
  overheadPct: number;
  profitPct: number;
  manualPct: number;
}

export interface EstimateSummary {
  region: RegionalIndexEntry;
  coefficient: number;
  lines: EstimateLine[];
  plannedCostRub: number;
  completedCostRub: number;
  structure: EstimateStructureTotals;
  structureSharesPct: EstimateStructureSharesPct;
  pricedItems: number;
  unpricedItems: number;
  baseLinkedItems: number;
  manualItems: number;
}

export interface EstimateObjectSummaryRow {
  objectName: string;
  itemsCount: number;
  plannedCostRub: number;
  completedCostRub: number;
  progressPct: number;
  costSharePct: number;
}

export function calculateEstimateLine(item: WorkVolumeItem, settings: EstimateSettings): EstimateLine {
  const region = findRegionalIndex(settings.regionId);
  const coefficient = sanitizeEstimateCoefficient(settings.coefficient);
  const regionalIndex = region.index;
  const rate = item.rateCode ? findEstimateRate(item.rateCode) ?? null : null;

  if (rate) {
    const appliedRateRub = item.unitRateCost !== null && Number.isFinite(item.unitRateCost) && item.unitRateCost >= 0
      ? roundMoney(item.unitRateCost)
      : estimateUnitRate(rate, regionalIndex, coefficient);
    return {
      item,
      rate,
      manual: false,
      regionalIndex,
      coefficient,
      baseRateRub: rate.baseRateRub,
      appliedRateRub,
      unitStructure: estimateRateStructureAtRate(rate, appliedRateRub),
      plannedCostRub: roundMoney(item.plannedQuantity * appliedRateRub),
      completedCostRub: roundMoney(item.completedQuantity * appliedRateRub),
    };
  }

  if (item.unitRateCost !== null && Number.isFinite(item.unitRateCost) && item.unitRateCost >= 0) {
    const appliedRateRub = item.unitRateCost;
    return {
      item,
      rate: null,
      manual: true,
      regionalIndex,
      coefficient,
      baseRateRub: appliedRateRub,
      appliedRateRub,
      unitStructure: null,
      plannedCostRub: roundMoney(item.plannedQuantity * appliedRateRub),
      completedCostRub: roundMoney(item.completedQuantity * appliedRateRub),
    };
  }

  return {
    item,
    rate: null,
    manual: false,
    regionalIndex,
    coefficient,
    baseRateRub: 0,
    appliedRateRub: 0,
    unitStructure: null,
    plannedCostRub: 0,
    completedCostRub: 0,
  };
}

/** Сметная стоимость, структура цены и сводка по позициям ВОР. */
export function calculateEstimate(
  workItems: readonly WorkVolumeItem[],
  settings: EstimateSettings,
): EstimateSummary {
  const region = findRegionalIndex(settings.regionId);
  const coefficient = sanitizeEstimateCoefficient(settings.coefficient);
  const lines = workItems.map(item => calculateEstimateLine(item, { regionId: region.id, coefficient }));

  let plannedCostRub = 0;
  let completedCostRub = 0;
  let materialsRub = 0;
  let laborRub = 0;
  let machineryRub = 0;
  let overheadRub = 0;
  let profitRub = 0;
  let manualRub = 0;
  let pricedItems = 0;
  let unpricedItems = 0;
  let baseLinkedItems = 0;
  let manualItems = 0;

  for (const line of lines) {
    plannedCostRub += line.plannedCostRub;
    completedCostRub += line.completedCostRub;
    if (line.appliedRateRub > 0) pricedItems += 1;
    else unpricedItems += 1;
    if (line.rate) baseLinkedItems += 1;
    if (line.manual) manualItems += 1;
    if (line.unitStructure) {
      materialsRub += line.unitStructure.materialsRub * line.item.plannedQuantity;
      laborRub += line.unitStructure.laborRub * line.item.plannedQuantity;
      machineryRub += line.unitStructure.machineryRub * line.item.plannedQuantity;
      overheadRub += line.unitStructure.overheadRub * line.item.plannedQuantity;
      profitRub += line.unitStructure.profitRub * line.item.plannedQuantity;
    } else if (line.manual) {
      manualRub += line.plannedCostRub;
    }
  }

  const planned = roundMoney(plannedCostRub);
  const completed = roundMoney(completedCostRub);
  const structure: EstimateStructureTotals = {
    materialsRub: roundMoney(materialsRub),
    laborRub: roundMoney(laborRub),
    machineryRub: roundMoney(machineryRub),
    overheadRub: roundMoney(overheadRub),
    profitRub: roundMoney(profitRub),
    manualRub: roundMoney(manualRub),
  };
  const pct = (value: number) => (planned > 0 ? (value / planned) * 100 : 0);

  return {
    region,
    coefficient,
    lines,
    plannedCostRub: planned,
    completedCostRub: completed,
    structure,
    structureSharesPct: {
      materialsPct: pct(structure.materialsRub),
      laborPct: pct(structure.laborRub),
      machineryPct: pct(structure.machineryRub),
      overheadPct: pct(structure.overheadRub),
      profitPct: pct(structure.profitRub),
      manualPct: pct(structure.manualRub),
    },
    pricedItems,
    unpricedItems,
    baseLinkedItems,
    manualItems,
  };
}

/** Пересчитывает расценки позиций, привязанных к справочнику, по субъекту и коэффициенту. */
export function recalculateWorkItemsForEstimate(
  workItems: readonly WorkVolumeItem[],
  settings: EstimateSettings,
  nowIso = new Date().toISOString(),
): WorkVolumeItem[] {
  const region = findRegionalIndex(settings.regionId);
  const coefficient = sanitizeEstimateCoefficient(settings.coefficient);
  const updated: WorkVolumeItem[] = [];
  for (const item of workItems) {
    if (!item.rateCode) continue;
    const rate = findEstimateRate(item.rateCode);
    if (!rate) continue;
    const nextRate = estimateUnitRate(rate, region.index, coefficient);
    if (item.unitRateCost === nextRate) continue;
    updated.push({
      ...item,
      unitRateCost: nextRate,
      updatedAt: nowIso,
      revision: item.revision + 1,
    });
  }
  return updated;
}

/** Отдельная сводка сметной стоимости по объектам проекта (группировка по объекту строительства). */
export function buildEstimateObjectSummary(
  workItems: readonly WorkVolumeItem[],
  registry?: ProjectRegistry,
  settings: EstimateSettings = DEFAULT_ESTIMATE_SETTINGS,
): EstimateObjectSummaryRow[] {
  const buckets = new Map<string, {
    objectName: string;
    itemsCount: number;
    planned: number;
    completed: number;
  }>();

  for (const item of workItems) {
    let objectName = 'Прочие работы (без привязки к объекту)';
    if (item.elementId && registry) {
      const element = registry.elements.find(el => el.id === item.elementId);
      const level = element ? registry.levels.find(lvl => lvl.id === element.levelId) : undefined;
      const building = level ? registry.buildings.find(bld => bld.id === level.buildingId) : undefined;
      const object = building ? registry.objects.find(obj => obj.id === building.objectId) : undefined;
      if (object) objectName = object.name;
    }
    const bucket = buckets.get(objectName) ?? {
      objectName,
      itemsCount: 0,
      planned: 0,
      completed: 0,
    };
    const line = calculateEstimateLine(item, settings);
    bucket.itemsCount += 1;
    bucket.planned += line.plannedCostRub;
    bucket.completed += line.completedCostRub;
    buckets.set(objectName, bucket);
  }

  const total = [...buckets.values()].reduce((sum, row) => sum + row.planned, 0);
  return [...buckets.values()]
    .map(row => ({
      objectName: row.objectName,
      itemsCount: row.itemsCount,
      plannedCostRub: roundMoney(row.planned),
      completedCostRub: roundMoney(row.completed),
      progressPct: row.planned > 0 ? (row.completed / row.planned) * 100 : 0,
      costSharePct: total > 0 ? (row.planned / total) * 100 : 0,
    }))
    .sort((a, b) => b.plannedCostRub - a.plannedCostRub);
}

export interface EstimateXlsxArgs {
  projectName: string;
  objectName?: string;
  workItems: readonly WorkVolumeItem[];
  settings: EstimateSettings;
  registry?: ProjectRegistry;
  date?: string;
}

/** Выгрузка сметы в Excel: лист сметы, структура цены и отдельная сводка по объекту. */
export function buildEstimateXlsx(args: EstimateXlsxArgs): Blob {
  const summary = calculateEstimate(args.workItems, args.settings);
  const objectRows = buildEstimateObjectSummary(args.workItems, args.registry, args.settings);
  const date = args.date ?? new Date().toISOString().slice(0, 10);
  const region = summary.region;
  const objectLabel = args.objectName?.trim() || args.projectName;
  const mainCols = 14;
  const pad = (cells: Array<string | number | boolean | null | XlsxCellSpec>): Array<string | number | boolean | null | XlsxCellSpec> => {
    const next = [...cells];
    while (next.length < mainCols) next.push(null);
    return next;
  };

  const estimateRows: XlsxSheetSpec['rows'] = [
    pad([{ value: `Смета по объекту · ${objectLabel} · ${date}`, style: 'banner' }]),
    pad(['Проект', args.projectName, 'Объект', objectLabel]),
    pad(['Субъект РФ', region.subject, 'Региональный индекс', region.index, 'Коэффициент условий', summary.coefficient]),
    pad(['Основание расценок', 'Укрупнённый справочник расценок (базовый уровень РФ, без НДС)']),
    pad([]),
    pad([
      { value: '№ п/п', style: 'header' },
      { value: 'Код ВОР', style: 'header' },
      { value: 'Наименование работы', style: 'header' },
      { value: 'Ед.', style: 'header' },
      { value: 'План', style: 'header' },
      { value: 'Факт', style: 'header' },
      { value: 'Код расценки', style: 'header' },
      { value: 'Базовая расценка, ₽', style: 'header' },
      { value: 'Индекс', style: 'header' },
      { value: 'Коэф.', style: 'header' },
      { value: 'Расценка с учётом, ₽', style: 'header' },
      { value: 'План стоимость, ₽', style: 'header' },
      { value: 'Освоено, ₽', style: 'header' },
      { value: 'Примечание', style: 'header' },
    ]),
    ...summary.lines.map((line, index) => pad([
      index + 1,
      line.item.code,
      line.item.name,
      line.item.unitLabel,
      line.item.plannedQuantity,
      line.item.completedQuantity,
      line.rate?.code ?? (line.manual ? 'ручная' : '—'),
      line.baseRateRub,
      line.regionalIndex,
      line.coefficient,
      line.appliedRateRub,
      line.plannedCostRub,
      line.completedCostRub,
      line.rate ? `${line.rate.group} · ${line.rate.name}` : (line.manual ? 'Ручная расценка' : 'Расценка не задана'),
    ])),
    pad([
      '',
      '',
      'ИТОГО по смете',
      '',
      '',
      '',
      '',
      '',
      region.index,
      summary.coefficient,
      '',
      summary.plannedCostRub,
      summary.completedCostRub,
      `Позиций: ${summary.lines.length}; без расценки: ${summary.unpricedItems}`,
    ]),
    pad([{ value: ESTIMATE_SOURCE_NOTE, style: 'text' }]),
  ];

  const structureLabels: Array<[string, number, number]> = [
    ['Материалы', summary.structure.materialsRub, summary.structureSharesPct.materialsPct],
    ['Оплата труда', summary.structure.laborRub, summary.structureSharesPct.laborPct],
    ['Эксплуатация машин и механизмов', summary.structure.machineryRub, summary.structureSharesPct.machineryPct],
    ['Накладные расходы', summary.structure.overheadRub, summary.structureSharesPct.overheadPct],
    ['Сметная прибыль', summary.structure.profitRub, summary.structureSharesPct.profitPct],
    ['Ручные расценки (вне структуры)', summary.structure.manualRub, summary.structureSharesPct.manualPct],
  ];
  const structureRows: XlsxSheetSpec['rows'] = [
    [{ value: `Структура цены сметы · ${objectLabel} · ${date}`, style: 'banner' }, '', ''],
    ['Субъект РФ', region.subject, ''],
    ['Региональный индекс', region.index, ''],
    ['Коэффициент условий работ', summary.coefficient, ''],
    ['', '', ''],
    [
      { value: 'Статья затрат', style: 'header' },
      { value: 'Сумма, ₽', style: 'header' },
      { value: 'Доля, %', style: 'header' },
    ],
    ...structureLabels.map(([label, amount, share]) => [label, roundMoney(amount), Number(share.toFixed(2))]),
    [
      { value: 'ИТОГО сметная стоимость', style: 'header' },
      summary.plannedCostRub,
      summary.plannedCostRub > 0 ? 100 : 0,
    ],
    [ESTIMATE_SOURCE_NOTE, '', ''],
  ];

  const objectSheetRows: XlsxSheetSpec['rows'] = [
    [{ value: `Сводка сметной стоимости по объекту · ${objectLabel} · ${date}`, style: 'banner' }, '', '', '', '', ''],
    ['Субъект РФ', region.subject, 'Индекс', region.index, 'Коэффициент', summary.coefficient],
    ['', '', '', '', '', ''],
    [
      { value: 'Объект', style: 'header' },
      { value: 'Позиций ВОР', style: 'header' },
      { value: 'План, ₽', style: 'header' },
      { value: 'Освоено, ₽', style: 'header' },
      { value: 'Выполнение, %', style: 'header' },
      { value: 'Доля в смете, %', style: 'header' },
    ],
    ...objectRows.map(row => [
      row.objectName,
      row.itemsCount,
      row.plannedCostRub,
      row.completedCostRub,
      Number(row.progressPct.toFixed(1)),
      Number(row.costSharePct.toFixed(2)),
    ]),
    [
      { value: 'ИТОГО', style: 'header' },
      objectRows.reduce((sum, row) => sum + row.itemsCount, 0),
      summary.plannedCostRub,
      summary.completedCostRub,
      summary.plannedCostRub > 0 ? Number(((summary.completedCostRub / summary.plannedCostRub) * 100).toFixed(1)) : 0,
      summary.plannedCostRub > 0 ? 100 : 0,
    ],
    [ESTIMATE_SOURCE_NOTE, '', '', '', '', ''],
  ];

  return buildXlsx([
    {
      name: 'Смета',
      colWidths: [6, 12, 42, 8, 11, 11, 16, 15, 8, 8, 16, 16, 16, 30],
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: mainCols - 1 }],
      rows: estimateRows,
    },
    {
      name: 'Структура цены',
      colWidths: [38, 18, 12],
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 2 }],
      rows: structureRows,
    },
    {
      name: 'Сводка по объекту',
      colWidths: [34, 14, 18, 18, 16, 16],
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 5 }],
      rows: objectSheetRows,
    },
  ]);
}
