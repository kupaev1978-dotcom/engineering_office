import type { Coordinate2D, Drawing2D, DrawingEntity } from './editor/model';
import { distance } from './editor/operations';

export type GostSheetFormat = 'A4' | 'A3';
export type GostTitleBlockForm = 'form1' | 'form2a';

export interface GostTitleBlockData {
  /** Обозначение документа (например «ЭО-01-КЖ1»). */
  designation: string;
  /** Наименование документа / чертежа. */
  name: string;
  organization: string;
  /** Стадия: П / Р / И. */
  stage: string;
  sheet: number;
  sheetCount: number;
  developer: string;
  checker: string;
  date: string;
}

export interface GostSheetOptions {
  format: GostSheetFormat;
  titleBlock: GostTitleBlockForm;
  /** Знаменатель масштаба (100 → 1:100) или 'auto' — подобрать по габаритам чертежа. */
  scale: number | 'auto';
  titleBlockData: GostTitleBlockData;
  /** Печатать цвета слоёв (по умолчанию — монохром по ГОСТ). */
  useLayerColors?: boolean;
}

export interface GostSheetResult {
  svg: string;
  scaleDenominator: number;
  scaleAuto: boolean;
  /** false, если при заданном масштабе изображение не помещается в поле чертежа (обрезано рамкой поля). */
  fits: boolean;
  /** Точечные объекты чертежа — позиции для выносок. */
  positions: Array<{ number: number; name: string }>;
}

const SHEET_SIZES: Record<GostSheetFormat, { w: number; h: number }> = {
  A4: { w: 297, h: 210 },
  A3: { w: 420, h: 297 },
};

/** Рамка по ГОСТ 2.301: слева 20 мм, сверху, справа и снизу по 5 мм. */
const FRAME_LEFT = 20;
const FRAME_OTHER = 5;

/** Основная надпись по ГОСТ 2.104: форма 1 — 185×55 мм, форма 2а — 185×15 мм. */
const TITLE_BLOCK_SIZES: Record<GostTitleBlockForm, { w: number; h: number }> = {
  form1: { w: 185, h: 55 },
  form2a: { w: 185, h: 15 },
};

const SCALE_DENOMINATORS = [20, 25, 50, 100, 200, 500, 1000];

const esc = (v: string) => v.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const num = (v: number, digits = 3) => String(Number(v.toFixed(digits)));

function drawingBounds(entities: readonly DrawingEntity[]): { minX: number; maxX: number; minY: number; maxY: number } {
  const pts: Coordinate2D[] = [];
  for (const e of entities) {
    if (e.kind === 'point') pts.push(e.position);
    else if (e.kind === 'segment') pts.push(e.start, e.end);
    else if (e.kind === 'dimension') {
      pts.push(e.start, e.end);
      const dx = e.end.x - e.start.x, dy = e.end.y - e.start.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-12) {
        const nx = (-dy / len) * e.offset, ny = (dx / len) * e.offset;
        pts.push({ x: e.start.x + nx, y: e.start.y + ny }, { x: e.end.x + nx, y: e.end.y + ny });
      }
    } else {
      pts.push(...e.points);
    }
  }
  if (pts.length === 0) return { minX: 0, maxX: 1, minY: 0, maxY: 1 };
  return {
    minX: Math.min(...pts.map(p => p.x)),
    maxX: Math.max(...pts.map(p => p.x)),
    minY: Math.min(...pts.map(p => p.y)),
    maxY: Math.max(...pts.map(p => p.y)),
  };
}

function wrapText(value: string, maxChars: number, maxLines: number): string[] {
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.slice(0, maxChars);
      if (lines.length >= maxLines) return lines.slice(0, maxLines);
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines.slice(0, maxLines);
}

function buildTitleBlockSvg(form: GostTitleBlockForm, data: GostTitleBlockData, scaleLabel: string): string {
  const parts: string[] = [];
  const line = (x1: number, y1: number, x2: number, y2: number) =>
    parts.push(`<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}" stroke="#000" stroke-width="0.35"/>`);
  const text = (x: number, y: number, value: string, size = 3, anchor: 'start' | 'middle' | 'end' = 'middle', bold = false) => {
    if (!value) return;
    parts.push(
      `<text x="${num(x)}" y="${num(y)}" font-family="'Liberation Sans', Arial, sans-serif" font-size="${num(size, 2)}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ''} fill="#000">${esc(value)}</text>`,
    );
  };

  if (form === 'form1') {
    parts.push(`<rect x="0" y="0" width="185" height="55" fill="#fff" stroke="#000" stroke-width="0.7"/>`);
    // Левая часть 120 мм: шапка «Изм. … Дата» и строки подписей
    const headerEnds = [12, 24, 72, 96];
    for (const x of headerEnds) line(x, 0, x, 8);
    line(0, 8, 120, 8);
    text(6, 5.4, 'Изм.', 2.5);
    text(18, 5.4, 'Лист', 2.5);
    text(48, 5.4, '№ докум.', 2.5);
    text(84, 5.4, 'Подп.', 2.5);
    text(108, 5.4, 'Дата', 2.5);

    const roles = ['Разраб.', 'Пров.', 'Т.контр.', 'Н.контр.', 'Утв.'];
    const rowH = 47 / roles.length;
    const colXs = [22, 66, 94];
    for (let i = 0; i < roles.length; i += 1) {
      const y = 8 + i * rowH;
      if (i > 0) line(0, y, 120, y);
      for (const x of colXs) line(x, y, x, y + rowH);
      text(2.5, y + rowH * 0.62, roles[i], 2.6, 'start');
    }
    text(44, 8 + rowH * 0.62, data.developer, 3);
    text(107, 8 + rowH * 0.62, data.date, 2.6);
    text(44, 8 + rowH * 1.62, data.checker, 3);
    text(107, 8 + rowH * 1.62, data.date, 2.6);
    line(120, 0, 120, 55);

    // Правая часть 65 мм: обозначение, наименование, лит./масса/масштаб, лист/листов, организация
    text(152.5, 10.5, data.designation, 4.2, 'middle', true);
    line(120, 16, 185, 16);
    const nameLines = wrapText(data.name, 28, 2);
    if (nameLines.length === 1) text(152.5, 26.5, nameLines[0], 3.6);
    else if (nameLines.length === 2) { text(152.5, 24.5, nameLines[0], 3.4); text(152.5, 30, nameLines[1], 3.4); }
    line(120, 34, 185, 34);

    line(141.67, 34, 141.67, 42);
    line(163.33, 34, 163.33, 42);
    text(130.8, 36.6, 'Лит.', 2.2);
    text(152.5, 36.6, 'Масса', 2.2);
    text(174.2, 36.6, 'Масштаб', 2.2);
    text(130.8, 40.8, data.stage, 3.2);
    text(174.2, 40.8, scaleLabel, 3);
    line(120, 42, 185, 42);

    line(152.5, 42, 152.5, 49);
    text(136.25, 44.6, 'Лист', 2.2);
    text(168.75, 44.6, 'Листов', 2.2);
    text(136.25, 48.2, String(data.sheet), 3);
    text(168.75, 48.2, String(data.sheetCount), 3);
    line(120, 49, 185, 49);
    text(152.5, 53.2, data.organization, 2.8);
    return parts.join('');
  }

  // Форма 2а — 185×15 мм: строка полей учёта и обозначение
  parts.push(`<rect x="0" y="0" width="185" height="15" fill="#fff" stroke="#000" stroke-width="0.7"/>`);
  const xs = [12, 24, 64, 90, 112];
  for (const x of xs) line(x, 0, x, 15);
  text(6, 9.2, 'Изм.', 2.5);
  text(18, 9.2, 'Лист', 2.5);
  text(44, 9.2, '№ докум.', 2.5);
  text(77, 9.2, 'Подп.', 2.5);
  text(101, 9.2, 'Дата', 2.5);
  text(148.5, 9.6, data.designation, 4, 'middle', true);
  return parts.join('');
}

/**
 * Строит лист по ГОСТ 2.104: рамка с полем 20/5 мм, основная надпись (форма 1 или 2а),
 * изображение чертежа в заданном масштабе и выноски с номерами позиций для точечных объектов.
 */
export function buildGostSheetSvg(drawing: Drawing2D, options: GostSheetOptions): GostSheetResult {
  const sheet = SHEET_SIZES[options.format];
  const block = TITLE_BLOCK_SIZES[options.titleBlock];
  const frameRight = sheet.w - FRAME_OTHER;
  const frameBottom = sheet.h - FRAME_OTHER;
  const blockLeft = frameRight - block.w;
  const blockTop = frameBottom - block.h;

  const visible = drawing.entities.filter(e => {
    const layer = drawing.layers?.find(l => l.id === e.layerId);
    return !layer || layer.visible;
  });

  const bounds = drawingBounds(visible);
  const spanX = Math.max(bounds.maxX - bounds.minX, 0.001);
  const spanY = Math.max(bounds.maxY - bounds.minY, 0.001);

  // Поле чертежа — внутренняя область рамки выше основной надписи (с отступом 6 мм)
  const region = {
    left: FRAME_LEFT + 6,
    top: FRAME_OTHER + 6,
    right: frameRight - 6,
    bottom: blockTop - 6,
  };
  const regionW = Math.max(region.right - region.left, 10);
  const regionH = Math.max(region.bottom - region.top, 10);

  const fitsAt = (denom: number) => spanX * (1000 / denom) <= regionW && spanY * (1000 / denom) <= regionH;

  const scaleAuto = options.scale === 'auto';
  const denominator = scaleAuto
    ? (SCALE_DENOMINATORS.find(fitsAt) ?? SCALE_DENOMINATORS[SCALE_DENOMINATORS.length - 1])
    : (Number.isFinite(options.scale) && Number(options.scale) > 0 ? Number(options.scale) : 100);
  const fits = fitsAt(denominator);

  const mmPerM = 1000 / denominator;
  const drawW = spanX * mmPerM;
  const drawH = spanY * mmPerM;
  const originX = region.left + (regionW - drawW) / 2 - bounds.minX * mmPerM;
  const originY = region.top + (regionH - drawH) / 2 + bounds.maxY * mmPerM;
  const tx = (x: number) => originX + x * mmPerM;
  const ty = (y: number) => originY - y * mmPerM;

  const strokes: string[] = [];
  const balloons: string[] = [];
  const positions: Array<{ number: number; name: string }> = [];

  for (const entity of visible) {
    const layer = drawing.layers?.find(l => l.id === entity.layerId);
    const color = options.useLayerColors ? (layer?.color ?? '#000') : '#000';

    if (entity.kind === 'point') {
      const px = tx(entity.position.x), py = ty(entity.position.y);
      strokes.push(`<circle cx="${num(px)}" cy="${num(py)}" r="0.8" fill="${color}"/>`);
      const index = positions.length + 1;
      positions.push({ number: index, name: entity.name || `Точка ${index}` });

      // Выноска: направление от центра поля к точке (чтобы выноски не сходились в центр)
      const cx = region.left + regionW / 2;
      const cy = region.top + regionH / 2;
      let dx = px - cx, dy = py - cy;
      const len = Math.hypot(dx, dy) || 1;
      dx /= len; dy /= len;
      const radius = 3.4;
      let bx = px + dx * 9;
      let by = py + dy * 9;
      bx = Math.min(region.right - radius - 1, Math.max(region.left + radius + 1, bx));
      by = Math.min(region.bottom - radius - 1, Math.max(region.top + radius + 1, by));
      let ldx = bx - px, ldy = by - py;
      const llen = Math.hypot(ldx, ldy) || 1;
      ldx /= llen; ldy /= llen;
      const ex = bx - ldx * radius, ey = by - ldy * radius;
      balloons.push(
        `<g><line x1="${num(px)}" y1="${num(py)}" x2="${num(ex)}" y2="${num(ey)}" stroke="#000" stroke-width="0.25"/>` +
        `<circle cx="${num(bx)}" cy="${num(by)}" r="${radius}" fill="#fff" stroke="#000" stroke-width="0.35"/>` +
        `<text x="${num(bx)}" y="${num(by + 1.35)}" font-family="'Liberation Sans', Arial, sans-serif" font-size="3.6" text-anchor="middle" fill="#000">${index}</text></g>`,
      );
      continue;
    }

    if (entity.kind === 'segment') {
      strokes.push(
        `<line x1="${num(tx(entity.start.x))}" y1="${num(ty(entity.start.y))}" x2="${num(tx(entity.end.x))}" y2="${num(ty(entity.end.y))}" stroke="${color}" stroke-width="0.4" stroke-linecap="round"/>`,
      );
      continue;
    }

    if (entity.kind === 'dimension') {
      const dx = entity.end.x - entity.start.x, dy = entity.end.y - entity.start.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-12) {
        const nx = (-dy / len) * entity.offset, ny = (dx / len) * entity.offset;
        const a = { x: entity.start.x + nx, y: entity.start.y + ny };
        const b = { x: entity.end.x + nx, y: entity.end.y + ny };
        strokes.push(
          `<line x1="${num(tx(entity.start.x))}" y1="${num(ty(entity.start.y))}" x2="${num(tx(a.x))}" y2="${num(ty(a.y))}" stroke="#000" stroke-width="0.18"/>` +
          `<line x1="${num(tx(entity.end.x))}" y1="${num(ty(entity.end.y))}" x2="${num(tx(b.x))}" y2="${num(ty(b.y))}" stroke="#000" stroke-width="0.18"/>` +
          `<line x1="${num(tx(a.x))}" y1="${num(ty(a.y))}" x2="${num(tx(b.x))}" y2="${num(ty(b.y))}" stroke="#000" stroke-width="0.18"/>`,
        );
        const label = `${distance(entity.start, entity.end).toLocaleString('ru-RU', { maximumFractionDigits: 3 })} м`;
        const mx = (tx(a.x) + tx(b.x)) / 2;
        const my = (ty(a.y) + ty(b.y)) / 2;
        strokes.push(`<text x="${num(mx)}" y="${num(my - 1.2)}" font-family="'Liberation Sans', Arial, sans-serif" font-size="3.2" text-anchor="middle" fill="#000">${esc(label)}</text>`);
      }
      continue;
    }

    const pts = entity.points.map(p => `${num(tx(p.x))},${num(ty(p.y))}`).join(' ');
    const closing = entity.closed && entity.points.length
      ? ` ${num(tx(entity.points[0].x))},${num(ty(entity.points[0].y))}`
      : '';
    strokes.push(`<polyline points="${pts}${closing}" fill="none" stroke="${color}" stroke-width="0.4" stroke-linejoin="round"/>`);
  }

  const scaleLabel = `1:${denominator}`;
  const scaleNumber = Number(denominator);
  const scaleText = Number.isFinite(scaleNumber) && scaleNumber > 0 ? scaleLabel : String(denominator);

  const svg = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheet.w} ${sheet.h}" width="${sheet.w}mm" height="${sheet.h}mm">`,
    `<title>${esc(drawing.name)} — лист по ГОСТ 2.104</title>`,
    `<rect x="0" y="0" width="${sheet.w}" height="${sheet.h}" fill="#fff"/>`,
    `<rect x="${FRAME_LEFT}" y="${FRAME_OTHER}" width="${frameRight - FRAME_LEFT}" height="${frameBottom - FRAME_OTHER}" fill="none" stroke="#000" stroke-width="0.7"/>`,
    `<defs><clipPath id="gost-plot"><rect x="${region.left}" y="${region.top}" width="${num(regionW)}" height="${num(regionH)}"/></clipPath></defs>`,
    `<g clip-path="url(#gost-plot)">${strokes.join('')}${balloons.join('')}</g>`,
    `<g transform="translate(${num(blockLeft)} ${num(blockTop)})">${buildTitleBlockSvg(options.titleBlock, options.titleBlockData, scaleText)}</g>`,
    `<text x="${FRAME_LEFT - 7}" y="${frameBottom - 12}" font-family="'Liberation Sans', Arial, sans-serif" font-size="3" fill="#000" transform="rotate(-90 ${FRAME_LEFT - 7} ${frameBottom - 12})">${options.format}</text>`,
    '</svg>',
  ].join('\n');

  return {
    svg,
    scaleDenominator: denominator,
    scaleAuto,
    fits,
    positions,
  };
}
