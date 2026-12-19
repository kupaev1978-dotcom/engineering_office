import { getRebarSectionSpec, type RebarDiameterMm, type RebarGradeId } from './rebar';
import { buildDocx, buildXlsx, type DocxBlock, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';

export type RebarShapeCode = 'straight' | 'l-shape' | 'u-shape' | 'stirrup' | 'chair' | 'crank';

export interface RebarShapeMeta {
  code: RebarShapeCode;
  label: string;
  dimLabels: { a: string; b?: string; c?: string; d?: string };
}

export const REBAR_SHAPE_CATALOG: readonly RebarShapeMeta[] = [
  { code: 'straight', label: 'Прямой стержень', dimLabels: { a: 'Длина A, мм' } },
  { code: 'l-shape', label: 'Г-образный анкер', dimLabels: { a: 'Стержень A, мм', b: 'Загиб B, мм' } },
  { code: 'u-shape', label: 'П-образная скоба', dimLabels: { a: 'Полка A, мм', b: 'Ножки B, мм' } },
  { code: 'stirrup', label: 'Замкнутый хомут', dimLabels: { a: 'Ширина A, мм', b: 'Высота B, мм', c: 'Крюк C, мм' } },
  { code: 'chair', label: 'Поддерживающая лягушка', dimLabels: { a: 'Верх A, мм', b: 'Высота стойки B, мм', c: 'Лапка C, мм' } },
  { code: 'crank', label: 'Отгиб / Z-стержень', dimLabels: { a: 'Участок A, мм', b: 'Участок B, мм', c: 'Гориз. смещ. C, мм', d: 'Перепад D, мм' } },
];

export interface RebarScheduleInput {
  id: string;
  mark: string;
  shape: RebarShapeCode;
  diameterMm: RebarDiameterMm;
  grade: RebarGradeId | 'A240';
  dimAMm: number;
  dimBMm: number;
  dimCMm: number;
  dimDMm: number;
  count: number;
  deductBendAllowance?: boolean;
}

export interface RebarScheduleRow extends RebarScheduleInput {
  cutLengthMm: number;
  unitMassKg: number;
  totalMassKg: number;
  totalLengthM: number;
}

export interface RebarDiameterSummary {
  diameterMm: RebarDiameterMm;
  grade: string;
  totalLengthM: number;
  totalMassKg: number;
  pieceCount: number;
}

export interface CuttingPattern {
  cutsMm: number[];
  wasteMm: number;
  barCount: number;
}

export interface RebarCuttingPlan {
  diameterMm: RebarDiameterMm;
  grade: string;
  stockLengthMm: number;
  totalBarsNeeded: number;
  totalStockLengthM: number;
  usedLengthM: number;
  wasteLengthM: number;
  wastePercent: number;
  oversizePiecesCount: number;
  patterns: CuttingPattern[];
}

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

/** Вычисляет длину заготовки арматурной детали в миллиметрах с опциональной поправкой на радиус гиба. */
export function calculateRebarCutLengthMm(item: RebarScheduleInput): number {
  pos(item.dimAMm, 'Размер A');
  pos(item.count, 'Количество стержней');

  // Приближённая поправка на один 90°-гиб по внешним габаритам (СП 63: оправка D=4d..5d -> ~1.7d на гиб)
  const bend90Deduct = item.deductBendAllowance ? 1.7 * item.diameterMm : 0;

  let raw = 0;
  if (item.shape === 'straight') {
    raw = item.dimAMm;
  } else if (item.shape === 'l-shape') {
    pos(item.dimBMm, 'Размер B');
    raw = item.dimAMm + item.dimBMm - bend90Deduct;
  } else if (item.shape === 'u-shape') {
    pos(item.dimBMm, 'Размер B');
    raw = item.dimAMm + 2 * item.dimBMm - 2 * bend90Deduct;
  } else if (item.shape === 'stirrup') {
    pos(item.dimBMm, 'Размер B');
    const hook = item.dimCMm > 0 ? item.dimCMm : Math.max(80, 10 * item.diameterMm);
    raw = 2 * (item.dimAMm + item.dimBMm) + 2 * hook - 4 * bend90Deduct;
  } else if (item.shape === 'chair') {
    pos(item.dimBMm, 'Высота стойки B');
    pos(item.dimCMm, 'Лапка C');
    raw = item.dimAMm + 2 * item.dimBMm + 2 * item.dimCMm - 4 * bend90Deduct;
  } else {
    pos(item.dimBMm, 'Участок B');
    pos(item.dimCMm, 'Проекция C');
    const d = Math.max(0, item.dimDMm);
    const diag = Math.hypot(item.dimCMm, d);
    raw = item.dimAMm + item.dimBMm + diag - 2 * (bend90Deduct * 0.5);
  }

  return Math.max(50, Math.round(raw));
}

export function evaluateRebarSchedule(items: readonly RebarScheduleInput[]): {
  rows: RebarScheduleRow[];
  byDiameter: RebarDiameterSummary[];
  grandTotalMassKg: number;
  grandTotalLengthM: number;
} {
  const rows: RebarScheduleRow[] = items.map(item => {
    const cutLengthMm = calculateRebarCutLengthMm(item);
    const spec = getRebarSectionSpec(item.diameterMm);
    const totalLengthM = (cutLengthMm / 1000) * item.count;
    const unitMassKg = (cutLengthMm / 1000) * spec.massKgPerM;
    const totalMassKg = totalLengthM * spec.massKgPerM;
    return { ...item, cutLengthMm, unitMassKg, totalMassKg, totalLengthM };
  });

  const groupMap = new Map<string, RebarDiameterSummary>();
  for (const r of rows) {
    const key = `${r.diameterMm}:${r.grade}`;
    const prev = groupMap.get(key) ?? {
      diameterMm: r.diameterMm,
      grade: r.grade,
      totalLengthM: 0,
      totalMassKg: 0,
      pieceCount: 0,
    };
    prev.totalLengthM += r.totalLengthM;
    prev.totalMassKg += r.totalMassKg;
    prev.pieceCount += r.count;
    groupMap.set(key, prev);
  }

  const byDiameter = [...groupMap.values()].sort((a, b) => a.diameterMm - b.diameterMm || a.grade.localeCompare(b.grade));
  const grandTotalMassKg = rows.reduce((s, r) => s + r.totalMassKg, 0);
  const grandTotalLengthM = rows.reduce((s, r) => s + r.totalLengthM, 0);

  return { rows, byDiameter, grandTotalMassKg, grandTotalLengthM };
}

/** Оптимальный линейный раскрой хлыстов арматуры методом First-Fit Decreasing с группировкой карт. */
export function optimizeBarCutting(
  rows: readonly RebarScheduleRow[],
  stockLengthMm = 11700,
  kerfMm = 4,
): RebarCuttingPlan[] {
  pos(stockLengthMm, 'Длина хлыста');
  if (!Number.isFinite(kerfMm) || kerfMm < 0) throw new RangeError('Толщина реза должна быть неотрицательной.');

  const groups = new Map<string, { diameterMm: RebarDiameterMm; grade: string; pieces: number[] }>();
  for (const r of rows) {
    const key = `${r.diameterMm}:${r.grade}`;
    const entry = groups.get(key) ?? { diameterMm: r.diameterMm, grade: r.grade, pieces: [] };
    for (let i = 0; i < r.count; i += 1) entry.pieces.push(r.cutLengthMm);
    groups.set(key, entry);
  }

  const plans: RebarCuttingPlan[] = [];
  for (const g of groups.values()) {
    const sorted = g.pieces.slice().sort((a, b) => b - a);
    const bins: Array<{ cuts: number[]; remaining: number }> = [];
    let oversizePiecesCount = 0;

    for (const piece of sorted) {
      if (piece > stockLengthMm) {
        // Длинномерный стержень: расходует целые хлысты + остаток в общую раскладку (для стыка внахлёст)
        oversizePiecesCount += 1;
        const fullBars = Math.floor(piece / stockLengthMm);
        for (let b = 0; b < fullBars; b += 1) {
          bins.push({ cuts: [stockLengthMm], remaining: 0 });
        }
        const remPiece = piece - fullBars * stockLengthMm;
        if (remPiece > 0) {
          let placed = false;
          for (const bin of bins) {
            const need = bin.cuts.length > 0 ? remPiece + kerfMm : remPiece;
            if (bin.remaining >= need) {
              bin.cuts.push(remPiece);
              bin.remaining -= need;
              placed = true;
              break;
            }
          }
          if (!placed) bins.push({ cuts: [remPiece], remaining: stockLengthMm - remPiece });
        }
        continue;
      }

      // First-fit decreasing (plus best-fit tie-break: pick bin with smallest leftover after fit)
      let bestBinIdx = -1;
      let bestRemainingAfter = Infinity;
      for (let bIdx = 0; bIdx < bins.length; bIdx += 1) {
        const bin = bins[bIdx];
        const need = bin.cuts.length > 0 ? piece + kerfMm : piece;
        if (bin.remaining >= need) {
          const leftAfter = bin.remaining - need;
          if (leftAfter < bestRemainingAfter) {
            bestRemainingAfter = leftAfter;
            bestBinIdx = bIdx;
          }
        }
      }
      if (bestBinIdx >= 0) {
        bins[bestBinIdx].cuts.push(piece);
        bins[bestBinIdx].remaining = bestRemainingAfter;
      } else {
        bins.push({ cuts: [piece], remaining: stockLengthMm - piece });
      }
    }

    const patternMap = new Map<string, CuttingPattern>();
    for (const bin of bins) {
      const cuts = bin.cuts.slice().sort((a, b) => b - a);
      const key = cuts.join('+');
      const existing = patternMap.get(key);
      if (existing) {
        existing.barCount += 1;
      } else {
        patternMap.set(key, { cutsMm: cuts, wasteMm: bin.remaining, barCount: 1 });
      }
    }

    const totalBarsNeeded = bins.length;
    const totalStockLengthM = (totalBarsNeeded * stockLengthMm) / 1000;
    const usedLengthM = g.pieces.reduce((s, p) => s + p, 0) / 1000;
    const wasteLengthM = Math.max(0, totalStockLengthM - usedLengthM);
    const wastePercent = totalStockLengthM > 0 ? (wasteLengthM / totalStockLengthM) * 100 : 0;

    plans.push({
      diameterMm: g.diameterMm,
      grade: g.grade,
      stockLengthMm,
      totalBarsNeeded,
      totalStockLengthM,
      usedLengthM,
      wasteLengthM,
      wastePercent,
      oversizePiecesCount,
      patterns: [...patternMap.values()].sort((a, b) => b.barCount - a.barCount),
    });
  }

  return plans.sort((a, b) => a.diameterMm - b.diameterMm || a.grade.localeCompare(b.grade));
}

export function exportRebarBbsDocx(
  projectName: string,
  summary: ReturnType<typeof evaluateRebarSchedule>,
  cutting: readonly RebarCuttingPlan[],
): Blob {
  const shapeName = (c: RebarShapeCode) => REBAR_SHAPE_CATALOG.find(s => s.code === c)?.label ?? c;
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'АРМАТУРА PRO · ГОСТ Р 21.101-2026', align: 'right', small: true },
    { kind: 'title', text: 'Ведомость деталей (BBS) и раскрой арматуры', subtitle: `Проект: ${projectName}` },
    { kind: 'heading', text: '1. Ведомость деталей стержней', level: 1 },
    {
      kind: 'table',
      headers: ['Поз.', 'Форма', 'Ø / Класс', 'Размеры A/B/C/D, мм', 'Длина заготовки, мм', 'Кол-во', 'Масса общ., кг'],
      colWidthsPct: [9, 20, 14, 21, 14, 10, 12],
      rows: summary.rows.map(r => [
        r.mark,
        shapeName(r.shape),
        `Ø${r.diameterMm} ${r.grade}`,
        `${r.dimAMm}${r.dimBMm ? ` / ${r.dimBMm}` : ''}${r.dimCMm ? ` / ${r.dimCMm}` : ''}${r.dimDMm ? ` / ${r.dimDMm}` : ''}`,
        r.cutLengthMm,
        r.count,
        Number(r.totalMassKg.toFixed(2)),
      ]),
    },
    { kind: 'heading', text: '2. Спецификация стали по диаметрам', level: 1 },
    {
      kind: 'table',
      headers: ['Диаметр / класс', 'Штук', 'Сумм. длина, м', 'Масса, кг'],
      colWidthsPct: [34, 18, 24, 24],
      rows: [
        ...summary.byDiameter.map(d => [`Ø${d.diameterMm} ${d.grade}`, d.pieceCount, Number(d.totalLengthM.toFixed(2)), Number(d.totalMassKg.toFixed(2))]),
        ['ИТОГО', summary.rows.reduce((s, r) => s + r.count, 0), Number(summary.grandTotalLengthM.toFixed(2)), Number(summary.grandTotalMassKg.toFixed(2))],
      ],
    },
    { kind: 'heading', text: '3. Карта линейного раскроя хлыстов', level: 1 },
    {
      kind: 'table',
      headers: ['Ø / Класс', 'Хлыст, м', 'Хлыстов, шт', 'Отход, м (%)', 'Карты резки'],
      colWidthsPct: [16, 12, 13, 18, 41],
      rows: cutting.map(c => [
        `Ø${c.diameterMm} ${c.grade}`,
        c.stockLengthMm / 1000,
        c.totalBarsNeeded,
        `${c.wasteLengthM.toFixed(2)} (${c.wastePercent.toFixed(1)}%)`,
        c.patterns.map(p => `${p.barCount} шт × [${p.cutsMm.join('+')}], ост. ${p.wasteMm} мм`).join('\n'),
      ]),
    },
  ];
  return buildDocx({ blocks });
}

export function exportRebarBbsXlsx(
  projectName: string,
  summary: ReturnType<typeof evaluateRebarSchedule>,
  cutting: readonly RebarCuttingPlan[],
): Blob {
  const shapeName = (c: RebarShapeCode) => REBAR_SHAPE_CATALOG.find(s => s.code === c)?.label ?? c;
  const bbsRows: XlsxSheetSpec['rows'] = [
    [{ value: `Ведомость деталей арматуры (BBS) · ${projectName}`, style: 'banner' }, '', '', '', '', '', '', ''],
    [
      { value: 'Поз.', style: 'header' },
      { value: 'Форма', style: 'header' },
      { value: 'Диаметр, мм', style: 'header' },
      { value: 'Класс', style: 'header' },
      { value: 'Длина, мм', style: 'header' },
      { value: 'Кол-во', style: 'header' },
      { value: 'Масса 1 шт, кг', style: 'header' },
      { value: 'Масса итого, кг', style: 'header' },
    ],
    ...summary.rows.map(r => [
      r.mark, shapeName(r.shape), r.diameterMm, r.grade, r.cutLengthMm, r.count,
      Number(r.unitMassKg.toFixed(3)), Number(r.totalMassKg.toFixed(2)),
    ]),
  ];

  const specRows: XlsxSheetSpec['rows'] = [
    [{ value: 'Спецификация расхода стали и заказ хлыстов', style: 'banner' }, '', '', '', '', ''],
    [
      { value: 'Диаметр, мм', style: 'header' },
      { value: 'Класс', style: 'header' },
      { value: 'Чистая длина, м', style: 'header' },
      { value: 'Чистая масса, кг', style: 'header' },
      { value: 'Хлыстов к заказу', style: 'header' },
      { value: 'Отход, %', style: 'header' },
    ],
    ...summary.byDiameter.map(d => {
      const cut = cutting.find(c => c.diameterMm === d.diameterMm && c.grade === d.grade);
      return [
        d.diameterMm, d.grade, Number(d.totalLengthM.toFixed(2)), Number(d.totalMassKg.toFixed(2)),
        cut?.totalBarsNeeded ?? 0, cut ? Number(cut.wastePercent.toFixed(1)) : 0,
      ];
    }),
  ];

  const cutRows: XlsxSheetSpec['rows'] = [
    [{ value: 'Карты раскроя по хлыстам', style: 'banner' }, '', '', '', ''],
    [
      { value: 'Ø / Класс', style: 'header' },
      { value: 'Хлыст, мм', style: 'header' },
      { value: 'Число хлыстов', style: 'header' },
      { value: 'Заготовки в хлысте, мм', style: 'header' },
      { value: 'Остаток, мм', style: 'header' },
    ],
  ];
  for (const c of cutting) {
    for (const p of c.patterns) {
      cutRows.push([`Ø${c.diameterMm} ${c.grade}`, c.stockLengthMm, p.barCount, p.cutsMm.join(' + '), p.wasteMm]);
    }
  }

  return buildXlsx([
    { name: 'Ведомость деталей BBS', colWidths: [10, 26, 14, 12, 14, 10, 16, 16], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 7 }], rows: bbsRows },
    { name: 'Спецификация и заказ', colWidths: [14, 12, 18, 18, 18, 14], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 5 }], rows: specRows },
    { name: 'Карты раскроя', colWidths: [16, 14, 16, 44, 14], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }], rows: cutRows },
  ]);
}

export interface MeshOrCageSpecResult {
  kind: 'mesh' | 'cage';
  unitMassKg: number;
  massPerM2OrMKg: number;
  longBarsCount: number;
  transBarsCount: number;
  scheduleItems: RebarScheduleInput[];
}

/** Расчёт сварной сетки (ГОСТ 23279) или пространственного арматурного каркаса с генерацией позиций BBS. */
export function calculateMeshOrCageSpec(args: {
  kind: 'mesh' | 'cage';
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  longDiaMm: RebarDiameterMm;
  longStepOrCount: number; // for mesh: step in mm; for cage: total corner+mid bars count
  transDiaMm: RebarDiameterMm;
  transStepMm: number;
  quantity: number;
  markPrefix: string;
}): MeshOrCageSpecResult {
  pos(args.lengthMm, 'Длина изделия');
  pos(args.widthMm, 'Ширина изделия');
  pos(args.transStepMm, 'Шаг поперечной арматуры');
  pos(args.quantity, 'Количество изделий');

  const longSpec = getRebarSectionSpec(args.longDiaMm);
  const transSpec = getRebarSectionSpec(args.transDiaMm);

  if (args.kind === 'mesh') {
    pos(args.longStepOrCount, 'Шаг продольных стержней');
    const longBarsCount = Math.floor(args.widthMm / args.longStepOrCount) + 1;
    const transBarsCount = Math.floor(args.lengthMm / args.transStepMm) + 1;
    const unitMassKg =
      (longBarsCount * (args.lengthMm / 1000) * longSpec.massKgPerM) +
      (transBarsCount * (args.widthMm / 1000) * transSpec.massKgPerM);
    const areaM2 = (args.lengthMm / 1000) * (args.widthMm / 1000);
    const scheduleItems: RebarScheduleInput[] = [
      {
        id: globalThis.crypto.randomUUID(),
        mark: `${args.markPrefix}-прод`,
        shape: 'straight',
        diameterMm: args.longDiaMm,
        grade: 'A500C',
        dimAMm: args.lengthMm,
        dimBMm: 0, dimCMm: 0, dimDMm: 0,
        count: longBarsCount * args.quantity,
      },
      {
        id: globalThis.crypto.randomUUID(),
        mark: `${args.markPrefix}-поп`,
        shape: 'straight',
        diameterMm: args.transDiaMm,
        grade: 'A500C',
        dimAMm: args.widthMm,
        dimBMm: 0, dimCMm: 0, dimDMm: 0,
        count: transBarsCount * args.quantity,
      },
    ];
    return { kind: 'mesh', unitMassKg, massPerM2OrMKg: unitMassKg / Math.max(0.01, areaM2), longBarsCount, transBarsCount, scheduleItems };
  }

  pos(args.heightMm, 'Высота каркаса');
  const longBarsCount = Math.max(4, Math.round(args.longStepOrCount));
  const transBarsCount = Math.floor(args.lengthMm / args.transStepMm) + 1;
  const stirrupDummy: RebarScheduleInput = {
    id: globalThis.crypto.randomUUID(),
    mark: `${args.markPrefix}-хом`,
    shape: 'stirrup',
    diameterMm: args.transDiaMm,
    grade: 'A240',
    dimAMm: args.widthMm,
    dimBMm: args.heightMm,
    dimCMm: Math.max(80, 10 * args.transDiaMm),
    dimDMm: 0,
    count: transBarsCount * args.quantity,
    deductBendAllowance: true,
  };
  const stirrupLenMm = calculateRebarCutLengthMm(stirrupDummy);
  const unitMassKg =
    longBarsCount * (args.lengthMm / 1000) * longSpec.massKgPerM +
    transBarsCount * (stirrupLenMm / 1000) * transSpec.massKgPerM;
  const scheduleItems: RebarScheduleInput[] = [
    {
      id: globalThis.crypto.randomUUID(),
      mark: `${args.markPrefix}-прод`,
      shape: 'straight',
      diameterMm: args.longDiaMm,
      grade: 'A500C',
      dimAMm: args.lengthMm,
      dimBMm: 0, dimCMm: 0, dimDMm: 0,
      count: longBarsCount * args.quantity,
    },
    stirrupDummy,
  ];
  return {
    kind: 'cage',
    unitMassKg,
    massPerM2OrMKg: unitMassKg / (args.lengthMm / 1000),
    longBarsCount,
    transBarsCount,
    scheduleItems,
  };
}

