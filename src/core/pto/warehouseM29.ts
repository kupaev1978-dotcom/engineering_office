import { buildXlsx, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import type { WorkUnitLabel, WorkVolumeItem } from './model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from './workLogs';

export interface WarehouseM29Row {
  workItemId: string;
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  plannedWorkQty: number;
  completedWorkQty: number;
  /** Суммарный норматив материала на весь объём ВОР */
  normativeTotalQty: number;
  /** Положено по норме на фактически принятый объём КС-6а */
  normativeAllowedForCompletedQty: number;
  /** Завезено на склад площадки (принятые партии ЖВК) */
  deliveredByJvkQty: number;
  /** Фактически списано / учтено в ВОР */
  actualWrittenOffQty: number;
  /** Остаток на площадке = Завезено ЖВК − Списано */
  stockOnSiteQty: number;
  /** Перерасход (+) или экономия (−) относительно нормы на принятый КС-6а объём */
  overrunQty: number;
  overrunPct: number;
  /** Сколько нужно ещё дозаказать до 100% закрытия ВОР = max(0, normativeTotalQty − deliveredByJvkQty) */
  needToOrderQty: number;
  matchedBatchCount: number;
  supplyPackHint: string;
}

export interface WarehouseM29Summary {
  rows: WarehouseM29Row[];
  totalItemsCount: number;
  overrunItemsCount: number;
  deficitItemsCount: number;
  totalMatchedDeliveries: number;
}

function tokenizeWords(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .map(w => w.trim())
    .filter(w => w.length >= 3);
}

function computeSupplyPackHint(qty: number, unit: WorkUnitLabel, name: string): string {
  if (qty <= 0) return 'Поставлено 100%';
  const low = name.toLowerCase();
  if (unit === 'кг' && (low.includes('смесь') || low.includes('клей') || low.includes('штукатур') || low.includes('стяжк') || low.includes('шпакл') || low.includes('затирк'))) {
    const bags25 = Math.ceil(qty / 25);
    const pallets = (bags25 / 48).toFixed(1);
    return `~${bags25} мешк. (25 кг) · ${pallets} подд.`;
  }
  if (unit === 'м³' && low.includes('бетон')) {
    return `~${Math.ceil(qty / 8)} миксер(ов) по 8 м³`;
  }
  if (unit === 'м³' && (low.includes('газобетон') || low.includes('блок') || low.includes('утеплит') || low.includes('минват'))) {
    return `~${Math.ceil(qty / 1.44)} подд./пач.`;
  }
  if (unit === 'т' && low.includes('арматур')) {
    return `~${Math.ceil(qty / 20)} шаланд (20 т)`;
  }
  return `${qty.toFixed(2)} ${unit}`;
}

/**
 * Складской баланс М-29: сопоставление прихода материалов из ЖВК (batches) с позициями ВОР и принятыми объёмами КС-6а.
 */
export function buildWarehouseM29Balance(args: {
  workItems: readonly WorkVolumeItem[];
  acceptances: readonly WorkAcceptanceEntry[];
  batches: readonly MaterialBatchRecord[];
  /** Опциональная ручная привязка: batchId -> workItemId */
  manualBatchLinks?: Record<string, string>;
}): WarehouseM29Summary {
  const { workItems, acceptances, batches, manualBatchLinks = {} } = args;
  const acceptedBatches = batches.filter(b => b.status === 'accepted');

  // Суммируем принятые КС-6а работы по workItemId (если пусто — берём completedQuantity)
  const accMap = new Map<string, number>();
  for (const a of acceptances) {
    accMap.set(a.workItemId, (accMap.get(a.workItemId) ?? 0) + a.quantity);
  }

  // Привязываем каждую партию ЖВК ровно к одной наиболее подходящей строке ВОР (чтобы не задвоить приход!)
  const deliveredMap = new Map<string, { qty: number; count: number }>();
  for (const b of acceptedBatches) {
    let targetId = manualBatchLinks[b.id];
    if (!targetId || !workItems.some(w => w.id === targetId)) {
      const bTokens = new Set(tokenizeWords(`${b.materialName} ${b.targetClass}`));
      let bestScore = 0;
      for (const w of workItems) {
        if (w.unitLabel !== b.unitLabel) continue;
        let score = 0;
        if (b.elementId && w.elementId === b.elementId) score += 3;
        const wTokens = tokenizeWords(w.name);
        for (const t of wTokens) {
          if (bTokens.has(t)) score += 2;
        }
        if (score > bestScore) {
          bestScore = score;
          targetId = w.id;
        }
      }
      if (bestScore < 2) targetId = '';
    }
    if (targetId) {
      const prev = deliveredMap.get(targetId) ?? { qty: 0, count: 0 };
      deliveredMap.set(targetId, { qty: prev.qty + b.quantity, count: prev.count + 1 });
    }
  }

  let overrunItemsCount = 0;
  let deficitItemsCount = 0;
  let totalMatchedDeliveries = 0;

  const rows: WarehouseM29Row[] = workItems.map(item => {
    const completed = accMap.has(item.id)
      ? Math.max(item.completedQuantity, accMap.get(item.id)!)
      : item.completedQuantity;
    const progressRatio = item.plannedQuantity > 0 ? completed / item.plannedQuantity : 0;
    const normativeTotalQty = item.normativeMaterialQty;
    const normativeAllowedForCompletedQty = normativeTotalQty * progressRatio;
    const deliv = deliveredMap.get(item.id) ?? { qty: 0, count: 0 };
    const deliveredByJvkQty = deliv.qty;
    totalMatchedDeliveries += deliv.count;

    const actualWrittenOffQty = item.actualMaterialQty;
    const stockOnSiteQty = deliveredByJvkQty - actualWrittenOffQty;
    const overrunQty = actualWrittenOffQty - normativeAllowedForCompletedQty;
    const overrunPct = normativeAllowedForCompletedQty > 1e-6
      ? (overrunQty / normativeAllowedForCompletedQty) * 100
      : (actualWrittenOffQty > 0 ? 100 : 0);
    const needToOrderQty = Math.max(0, normativeTotalQty - deliveredByJvkQty);

    if (overrunQty > 1e-4) overrunItemsCount += 1;
    if (needToOrderQty > 1e-4) deficitItemsCount += 1;

    return {
      workItemId: item.id,
      code: item.code,
      name: item.name,
      unitLabel: item.unitLabel,
      plannedWorkQty: item.plannedQuantity,
      completedWorkQty: completed,
      normativeTotalQty,
      normativeAllowedForCompletedQty,
      deliveredByJvkQty,
      actualWrittenOffQty,
      stockOnSiteQty,
      overrunQty,
      overrunPct,
      needToOrderQty,
      matchedBatchCount: deliv.count,
      supplyPackHint: computeSupplyPackHint(needToOrderQty, item.unitLabel, item.name),
    };
  });

  return {
    rows,
    totalItemsCount: rows.length,
    overrunItemsCount,
    deficitItemsCount,
    totalMatchedDeliveries,
  };
}

/** Формирует Excel (2 листа: Складской баланс М-29 + Заявка на снабжение) по данным ЖВК, ВОР и КС-6а. */
export function buildSupplyRequestAndM29Xlsx(args: {
  projectName: string;
  summary: WarehouseM29Summary;
}): Blob {
  const m29Sheet: XlsxSheetSpec = {
    name: 'Складской баланс М-29',
    colWidths: [14, 38, 8, 13, 14, 14, 14, 14, 14, 12],
    rows: [
      [{ value: `СКЛАДСКОЙ БАЛАНС МАТЕРИАЛОВ М-29 — ${args.projectName}`, style: 'banner' }, null, null, null, null, null, null, null, null, null],
      [
        { value: 'Код', style: 'header' },
        { value: 'Наименование материала / работы', style: 'header' },
        { value: 'Ед.', style: 'header' },
        { value: 'Норма план', style: 'header' },
        { value: 'Норма по КС-6а', style: 'header' },
        { value: 'Приход (ЖВК)', style: 'header' },
        { value: 'Списано (Факт)', style: 'header' },
        { value: 'Остаток на объ.', style: 'header' },
        { value: 'Перерасход', style: 'header' },
        { value: 'Перерасход, %', style: 'header' },
      ],
      ...args.summary.rows.map(r => [
        r.code,
        r.name,
        r.unitLabel,
        Number(r.normativeTotalQty.toFixed(2)),
        Number(r.normativeAllowedForCompletedQty.toFixed(2)),
        Number(r.deliveredByJvkQty.toFixed(2)),
        Number(r.actualWrittenOffQty.toFixed(2)),
        { value: Number(r.stockOnSiteQty.toFixed(2)), style: r.stockOnSiteQty < 0 ? 'warn' : 'pass' } as const,
        { value: Number(r.overrunQty.toFixed(2)), style: r.overrunQty > 0.01 ? 'warn' : 'pass' } as const,
        Number(r.overrunPct.toFixed(1)),
      ]),
    ],
  };

  const deficitRows = args.summary.rows.filter(r => r.needToOrderQty > 1e-4);
  const supplySheet: XlsxSheetSpec = {
    name: 'Заявка на дозаказ',
    colWidths: [14, 42, 8, 14, 14, 14, 28],
    rows: [
      [{ value: `ЗАЯВКА В СНАБЖЕНИЕ НА ДОЗАКАЗ МАТЕРИАЛОВ — ${args.projectName}`, style: 'banner' }, null, null, null, null, null, null],
      [
        { value: 'Код', style: 'header' },
        { value: 'Материал / позиция ВОР', style: 'header' },
        { value: 'Ед.', style: 'header' },
        { value: 'Потребность ВОР', style: 'header' },
        { value: 'Поставлено ЖВК', style: 'header' },
        { value: 'К дозаказу', style: 'header' },
        { value: 'Ориентир в таре / упаковке', style: 'header' },
      ],
      ...(deficitRows.length > 0
        ? deficitRows.map(r => [
            r.code,
            r.name,
            r.unitLabel,
            Number(r.normativeTotalQty.toFixed(2)),
            Number(r.deliveredByJvkQty.toFixed(2)),
            { value: Number(r.needToOrderQty.toFixed(2)), style: 'warn' as const },
            r.supplyPackHint,
          ])
        : [['—', 'Все позиции ВОР обеспечены поставками по ЖВК на 100%', '', 0, 0, 0, 'Дозаказ не требуется']]),
    ],
  };

  return buildXlsx([m29Sheet, supplySheet]);
}

export function buildSupplyRequestPlainText(projectName: string, summary: WarehouseM29Summary): string {
  const need = summary.rows.filter(r => r.needToOrderQty > 1e-4);
  if (need.length === 0) return `Заявка (${projectName}): все позиции ВОР полностью обеспечены поставками ЖВК.`;
  return [
    `ЗАЯВКА НА СНАБЖЕНИЕ — ${projectName} (${new Date().toLocaleDateString('ru-RU')}):`,
    ...need.map((r, i) => `${i + 1}. ${r.name}: ${r.needToOrderQty.toFixed(2)} ${r.unitLabel} (${r.supplyPackHint})`),
  ].join('\n');
}
