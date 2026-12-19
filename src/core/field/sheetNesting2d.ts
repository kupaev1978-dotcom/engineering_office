export interface SheetStockPreset {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  category: 'plywood' | 'sandwich-panel' | 'drywall' | 'tile' | 'steel-sheet';
}

export const SHEET_STOCK_PRESETS: readonly SheetStockPreset[] = [
  { id: 'plywood-2440', label: 'Фанера опалубочная 2440×1220 мм (2.98 м²)', widthMm: 2440, heightMm: 1220, category: 'plywood' },
  { id: 'plywood-3000', label: 'Фанера большеформатная 3000×1500 мм (4.50 м²)', widthMm: 3000, heightMm: 1500, category: 'plywood' },
  { id: 'gkl-2500', label: 'Гипсокартон ГКЛ 2500×1200 мм (3.00 м²)', widthMm: 2500, heightMm: 1200, category: 'drywall' },
  { id: 'osb-2500', label: 'Плита ОСП-3 2500×1250 мм (3.13 м²)', widthMm: 2500, heightMm: 1250, category: 'plywood' },
  { id: 'proflist-1150', label: 'Профлист / сэндвич (полезн.) 6000×1150 мм (6.90 м²)', widthMm: 6000, heightMm: 1150, category: 'sandwich-panel' },
  { id: 'steel-sheet', label: 'Лист стальной г/к 6000×1500 мм (9.00 м²)', widthMm: 6000, heightMm: 1500, category: 'steel-sheet' },
];

export interface NestingPartRequest {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
  quantity: number;
}

export interface PlacedSheetPart {
  partId: string;
  label: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotated: boolean;
}

export interface NestedSheetLayout {
  sheetIndex: number;
  parts: PlacedSheetPart[];
  usedAreaM2: number;
  utilizationPct: number;
}

export interface SheetNesting2DResult {
  sheetWidthMm: number;
  sheetHeightMm: number;
  sheetGrossAreaM2: number;
  sheetsNeeded: number;
  totalRequestedParts: number;
  totalNetAreaM2: number;
  totalGrossSheetAreaM2: number;
  overallUtilizationPct: number;
  wastePercent: number;
  layouts: NestedSheetLayout[];
  warnings: string[];
}

interface ShelfBand {
  yMm: number;
  heightMm: number;
  cursorXMm: number;
}

/**
 * 2D-раскрой прямоугольных деталей на стандартные листы (алгоритм Shelf First-Fit Decreasing)
 * с учётом ширины реза kerfMm, технологического отступа кромки и поворота деталей на 90°.
 */
export function calculateSheetNesting2D(args: {
  sheetWidthMm: number;
  sheetHeightMm: number;
  edgeMarginMm?: number;
  kerfMm?: number;
  allowRotate?: boolean;
  parts: readonly NestingPartRequest[];
}): SheetNesting2DResult {
  if (!Number.isFinite(args.sheetWidthMm) || args.sheetWidthMm <= 0 || !Number.isFinite(args.sheetHeightMm) || args.sheetHeightMm <= 0) {
    throw new RangeError('Размеры листа (длина и ширина) должны быть больше нуля.');
  }
  const margin = Math.max(0, args.edgeMarginMm ?? 0);
  const kerf = Math.max(0, args.kerfMm ?? 4);
  const allowRotate = args.allowRotate ?? true;

  const usableW = args.sheetWidthMm - 2 * margin;
  const usableH = args.sheetHeightMm - 2 * margin;
  if (usableW <= 0 || usableH <= 0) {
    throw new RangeError('Отступ от кромки превышает размеры листа.');
  }

  // Разворачиваем детали в плоский список и сортируем по убыванию высоты/площади
  const flat: Array<{ id: string; label: string; w: number; h: number }> = [];
  for (const p of args.parts) {
    if (!Number.isFinite(p.widthMm) || p.widthMm <= 0 || !Number.isFinite(p.heightMm) || p.heightMm <= 0) {
      throw new RangeError(`Деталь «${p.label}»: размеры должны быть больше нуля.`);
    }
    if (!Number.isInteger(p.quantity) || p.quantity < 1) {
      throw new RangeError(`Деталь «${p.label}»: количество должно быть целым положительным.`);
    }
    const fitsDirect = p.widthMm <= usableW && p.heightMm <= usableH;
    const fitsRot = allowRotate && p.heightMm <= usableW && p.widthMm <= usableH;
    if (!fitsDirect && !fitsRot) {
      throw new RangeError(`Деталь «${p.label}» (${p.widthMm}×${p.heightMm} мм) не помещается на лист с учётом кромок (${usableW}×${usableH} мм).`);
    }
    for (let q = 0; q < p.quantity; q++) {
      flat.push({ id: p.id, label: p.label, w: p.widthMm, h: p.heightMm });
    }
  }

  if (flat.length === 0) {
    throw new RangeError('Добавьте хотя бы одну деталь для раскроя.');
  }

  // Ориентируем так, чтобы длинная сторона шла по ширине полки или сортируем по max(w,h) и площади
  flat.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || (b.w * b.h - a.w * a.h));

  interface OpenSheet {
    shelves: ShelfBand[];
    parts: PlacedSheetPart[];
  }
  const sheets: OpenSheet[] = [];

  const createSheet = (): OpenSheet => ({ shelves: [], parts: [] });

  const tryPlaceOnSheet = (sheet: OpenSheet, item: { id: string; label: string; w: number; h: number }): boolean => {
    const candidates: Array<{ w: number; h: number; rotated: boolean }> = [];
    if (item.w <= usableW && item.h <= usableH) candidates.push({ w: item.w, h: item.h, rotated: false });
    if (allowRotate && item.w !== item.h && item.h <= usableW && item.w <= usableH) {
      candidates.push({ w: item.h, h: item.w, rotated: true });
    }
    // Prefer orientation with smaller height for tighter shelves
    candidates.sort((a, b) => a.h - b.h);

    for (const shelf of sheet.shelves) {
      for (const c of candidates) {
        const xStart = shelf.cursorXMm === margin ? margin : shelf.cursorXMm + kerf;
        if (c.h <= shelf.heightMm && xStart + c.w <= margin + usableW) {
          sheet.parts.push({
            partId: item.id,
            label: item.label,
            xMm: xStart,
            yMm: shelf.yMm,
            widthMm: c.w,
            heightMm: c.h,
            rotated: c.rotated,
          });
          shelf.cursorXMm = xStart + c.w;
          return true;
        }
      }
    }

    // Open new shelf if vertical room remains
    const lastShelf = sheet.shelves[sheet.shelves.length - 1];
    const nextY = lastShelf ? lastShelf.yMm + lastShelf.heightMm + kerf : margin;
    for (const c of candidates) {
      if (nextY + c.h <= margin + usableH && margin + c.w <= margin + usableW) {
        const shelf: ShelfBand = { yMm: nextY, heightMm: c.h, cursorXMm: margin + c.w };
        sheet.shelves.push(shelf);
        sheet.parts.push({
          partId: item.id,
          label: item.label,
          xMm: margin,
          yMm: nextY,
          widthMm: c.w,
          heightMm: c.h,
          rotated: c.rotated,
        });
        return true;
      }
    }
    return false;
  };

  for (const item of flat) {
    let placed = false;
    for (const sheet of sheets) {
      if (tryPlaceOnSheet(sheet, item)) {
        placed = true;
        break;
      }
    }
    if (!placed) {
      const fresh = createSheet();
      tryPlaceOnSheet(fresh, item);
      sheets.push(fresh);
    }
  }

  const sheetGrossAreaM2 = (args.sheetWidthMm * args.sheetHeightMm) / 1e6;
  const layouts: NestedSheetLayout[] = sheets.map((s, idx) => {
    const usedAreaM2 = s.parts.reduce((acc, p) => acc + (p.widthMm * p.heightMm) / 1e6, 0);
    return {
      sheetIndex: idx + 1,
      parts: s.parts,
      usedAreaM2,
      utilizationPct: Math.min(100, (usedAreaM2 / sheetGrossAreaM2) * 100),
    };
  });

  const totalNetAreaM2 = layouts.reduce((acc, l) => acc + l.usedAreaM2, 0);
  const totalGrossSheetAreaM2 = layouts.length * sheetGrossAreaM2;
  const overallUtilizationPct = Math.min(100, (totalNetAreaM2 / totalGrossSheetAreaM2) * 100);
  const wastePercent = Math.max(0, 100 - overallUtilizationPct);

  const warnings: string[] = [];
  if (!allowRotate) {
    warnings.push('Поворот на 90° отключён (строгая направленность рисунка / гофры / волокна фанеры).');
  }
  if (overallUtilizationPct < 70) {
    warnings.push(`КИМ ниже 70% (${overallUtilizationPct.toFixed(1)}%): рассмотрите другой формат листа или доборные дорезки из деловых остатков.`);
  }

  return {
    sheetWidthMm: args.sheetWidthMm,
    sheetHeightMm: args.sheetHeightMm,
    sheetGrossAreaM2,
    sheetsNeeded: layouts.length,
    totalRequestedParts: flat.length,
    totalNetAreaM2,
    totalGrossSheetAreaM2,
    overallUtilizationPct,
    wastePercent,
    layouts,
    warnings,
  };
}
