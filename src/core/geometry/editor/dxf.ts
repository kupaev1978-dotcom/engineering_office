import type { Coordinate2D, Drawing2D, DrawingEntity, DrawingLayer } from './model';
import { distance } from './operations';

const uuid = () => globalThis.crypto.randomUUID();

const ACI_COLORS: Record<number, string> = {
  1: '#ef4444',
  2: '#eab308',
  3: '#22c55e',
  4: '#06b6d4',
  5: '#3b82f6',
  6: '#d946ef',
  7: '#94a3b8',
  8: '#64748b',
  9: '#cbd5e1',
  30: '#f97316',
};

function aciColor(index: number): string {
  return ACI_COLORS[Math.abs(Math.round(index))] ?? '#70b7a0';
}

function sanitizeLayerName(name: string): string {
  return name.replace(/[\r\n]/g, ' ').trim() || '0';
}

function formatNumber(value: number): string {
  return String(Number.isFinite(value) ? Number(value.toFixed(6)) : 0);
}

/** Экспортирует чертёж в ASCII DXF: слои, точки, отрезки, полилинии и линейные размеры (DIMENSION с блоком). */
export function drawingToDxf(drawing: Drawing2D): string {
  const layerMap = new Map((drawing.layers ?? []).map(l => [l.id, sanitizeLayerName(l.name)]));
  const out: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1015',
    '9', '$INSUNITS', '70', '6', // 6 = meters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER',
    '70', String(Math.max(1, (drawing.layers?.length ?? 0) + 1)),
  ];

  const uniqueLayerNames = new Set<string>(['0']);
  for (const l of drawing.layers ?? []) uniqueLayerNames.add(sanitizeLayerName(l.name));
  for (const layerName of uniqueLayerNames) {
    out.push('0', 'LAYER', '2', layerName, '70', '0', '62', '7', '6', 'CONTINUOUS');
  }
  out.push('0', 'ENDTAB', '0', 'ENDSEC');

  const layerOf = (entity: DrawingEntity) => (entity.layerId && layerMap.get(entity.layerId)) || '0';
  const dimensionBlocks: string[][] = [];
  let dimensionIndex = 0;
  for (const entity of drawing.entities) {
    if (entity.kind !== 'dimension') continue;
    dimensionIndex += 1;
    const name = `*D${dimensionIndex}`;
    const dx = entity.end.x - entity.start.x;
    const dy = entity.end.y - entity.start.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-12) continue;
    const nx = -dy / len * entity.offset;
    const ny = dx / len * entity.offset;
    const a1 = { x: entity.start.x + nx, y: entity.start.y + ny };
    const a2 = { x: entity.end.x + nx, y: entity.end.y + ny };
    dimensionBlocks.push([
      '0', 'BLOCK', '8', '0', '2', name, '70', '0',
      '10', '0', '20', '0', '30', '0',
      '0', 'LINE', '8', '0', '10', formatNumber(entity.start.x), '20', formatNumber(entity.start.y), '11', formatNumber(a1.x), '21', formatNumber(a1.y),
      '0', 'LINE', '8', '0', '10', formatNumber(entity.end.x), '20', formatNumber(entity.end.y), '11', formatNumber(a2.x), '21', formatNumber(a2.y),
      '0', 'LINE', '8', '0', '10', formatNumber(a1.x), '20', formatNumber(a1.y), '11', formatNumber(a2.x), '21', formatNumber(a2.y),
      '0', 'ENDBLK',
    ]);
  }
  out.push('0', 'SECTION', '2', 'BLOCKS');
  for (const block of dimensionBlocks) out.push(...block);
  out.push('0', 'ENDSEC');

  out.push('0', 'SECTION', '2', 'ENTITIES');

  dimensionIndex = 0;
  for (const e of drawing.entities) {
    const layer = layerOf(e);
    if (e.kind === 'point') {
      out.push('0', 'POINT', '8', layer, '10', formatNumber(e.position.x), '20', formatNumber(e.position.y), '30', '0');
    } else if (e.kind === 'segment') {
      out.push(
        '0', 'LINE', '8', layer,
        '10', formatNumber(e.start.x), '20', formatNumber(e.start.y), '30', '0',
        '11', formatNumber(e.end.x), '21', formatNumber(e.end.y), '31', '0',
      );
    } else if (e.kind === 'dimension') {
      dimensionIndex += 1;
      const dx = e.end.x - e.start.x;
      const dy = e.end.y - e.start.y;
      const len = Math.hypot(dx, dy);
      if (len <= 1e-12) continue;
      const nx = -dy / len * e.offset;
      const ny = dx / len * e.offset;
      const mid = { x: (e.start.x + e.end.x) / 2 + nx, y: (e.start.y + e.end.y) / 2 + ny };
      out.push(
        '0', 'DIMENSION', '8', layer,
        '2', `*D${dimensionIndex}`, '70', '0',
        '13', formatNumber(e.start.x), '23', formatNumber(e.start.y), '33', '0',
        '14', formatNumber(e.end.x), '24', formatNumber(e.end.y), '34', '0',
        '10', formatNumber(mid.x), '20', formatNumber(mid.y), '30', '0',
        '11', formatNumber(mid.x), '21', formatNumber(mid.y), '31', '0',
      );
    } else if (e.kind === 'polyline' && e.points.length >= 2) {
      out.push(
        '0', 'LWPOLYLINE', '8', layer,
        '90', String(e.points.length),
        '70', e.closed ? '1' : '0',
      );
      for (const p of e.points) {
        out.push('10', formatNumber(p.x), '20', formatNumber(p.y));
      }
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

export interface DxfDocument {
  entities: DrawingEntity[];
  layers: DrawingLayer[];
  blocks: number;
  inserts: number;
  dimensions: number;
  units: string;
  unitScale: number;
  warnings: string[];
}

interface DxfBlockDef {
  base: Coordinate2D;
  body: Array<[number, string]>;
  entityCount: number;
}

type DxfPair = [number, string];
type PointTransform = (point: Coordinate2D) => Coordinate2D;

function toPairs(dxfText: string): DxfPair[] {
  const lines = dxfText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: DxfPair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isInteger(code)) continue;
    pairs.push([code, lines[i + 1].trim()]);
  }
  return pairs;
}

function readRecord(pairs: readonly DxfPair[], index: number): { type: string; props: DxfPair[]; next: number } {
  if (index >= pairs.length || pairs[index][0] !== 0) {
    return { type: '', props: [], next: index + 1 };
  }
  const type = pairs[index][1].toUpperCase();
  const props: DxfPair[] = [];
  let cursor = index + 1;
  while (cursor < pairs.length && pairs[cursor][0] !== 0) {
    props.push(pairs[cursor]);
    cursor += 1;
  }
  return { type, props, next: cursor };
}

function propNumber(props: readonly DxfPair[], code: number): number | undefined {
  const hit = props.find(([c]) => c === code);
  if (!hit) return undefined;
  const value = Number(hit[1]);
  return Number.isFinite(value) ? value : undefined;
}

function propString(props: readonly DxfPair[], code: number): string {
  const hit = props.find(([c]) => c === code);
  return hit ? hit[1] : '';
}

function unitScaleFor(code: number): { scale: number; label: string } {
  switch (code) {
    case 1: return { scale: 0.0254, label: 'дюймы' };
    case 2: return { scale: 0.3048, label: 'футы' };
    case 4: return { scale: 0.001, label: 'миллиметры' };
    case 5: return { scale: 0.01, label: 'сантиметры' };
    case 6: return { scale: 1, label: 'метры' };
    case 7: return { scale: 1000, label: 'километры' };
    case 14: return { scale: 0.1, label: 'дециметры' };
    default: return { scale: 1, label: 'метры' };
  }
}

interface ParseContext {
  blocks: Map<string, DxfBlockDef>;
  layerIdFor: (name: string) => string;
  warnings: string[];
  unsupported: Set<string>;
  unitScale: number;
  counters: { inserts: number; dimensions: number };
}

function parseEntityStream(
  pairs: readonly DxfPair[],
  ctx: ParseContext,
  transform: PointTransform,
  layerOverride: string | null,
  depth: number,
  activeBlocks: Set<string>,
): DrawingEntity[] {
  const entities: DrawingEntity[] = [];
  const finalPoint = (point: Coordinate2D): Coordinate2D => {
    const mapped = transform(point);
    return { x: mapped.x * ctx.unitScale, y: mapped.y * ctx.unitScale };
  };
  const effectiveLayer = (rawLayer: string): string => {
    const layerName = sanitizeLayerName(rawLayer);
    if ((layerName === '0' || !layerName) && layerOverride) return layerOverride;
    return layerName;
  };
  let pointCount = 0;
  let segmentCount = 0;
  let polylineCount = 0;
  let dimensionCount = 0;
  let textCount = 0;

  let index = 0;
  while (index < pairs.length) {
    const record = readRecord(pairs, index);
    index = record.next;
    const type = record.type;
    if (!type || type === 'ENDSEC' || type === 'EOF' || type === 'SEQEND') continue;
    const props = record.props;
    const layerName = effectiveLayer(propString(props, 8));

    if (type === 'POINT') {
      const x = propNumber(props, 10), y = propNumber(props, 20);
      if (x !== undefined && y !== undefined) {
        pointCount += 1;
        entities.push({
          id: uuid(),
          kind: 'point',
          name: `DXF Точка ${pointCount}`,
          position: finalPoint({ x, y }),
          layerId: ctx.layerIdFor(layerName),
        });
      }
      continue;
    }
    if (type === 'LINE') {
      const x1 = propNumber(props, 10), y1 = propNumber(props, 20), x2 = propNumber(props, 11), y2 = propNumber(props, 21);
      if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined) continue;
      const start = finalPoint({ x: x1, y: y1 });
      const end = finalPoint({ x: x2, y: y2 });
      if (distance(start, end) > 1e-9) {
        segmentCount += 1;
        entities.push({
          id: uuid(),
          kind: 'segment',
          name: `DXF Отрезок ${segmentCount}`,
          start,
          end,
          layerId: ctx.layerIdFor(layerName),
        });
      } else {
        ctx.warnings.push('Пропущен отрезок нулевой длины в DXF.');
      }
      continue;
    }
    if (type === 'LWPOLYLINE') {
      const closedFlag = (propNumber(props, 70) ?? 0) & 1;
      const pts: Coordinate2D[] = [];
      let pendingX: number | undefined;
      for (const [pc, pv] of props) {
        if (pc === 10) {
          const value = Number(pv);
          if (Number.isFinite(value)) pendingX = value;
        } else if (pc === 20 && pendingX !== undefined) {
          const value = Number(pv);
          if (Number.isFinite(value)) {
            const pt = finalPoint({ x: pendingX, y: value });
            if (!pts.length || distance(pts[pts.length - 1], pt) > 1e-9) pts.push(pt);
          }
          pendingX = undefined;
        }
      }
      if (pts.length >= 2) {
        polylineCount += 1;
        entities.push({
          id: uuid(),
          kind: 'polyline',
          name: `DXF Полилиния ${polylineCount}`,
          points: pts,
          closed: Boolean(closedFlag) && pts.length >= 3,
          layerId: ctx.layerIdFor(layerName),
        });
      }
      continue;
    }
    if (type === 'POLYLINE') {
      const closedFlag = (propNumber(props, 70) ?? 0) & 1;
      const pts: Coordinate2D[] = [];
      while (index < pairs.length) {
        const next = readRecord(pairs, index);
        if (next.type === 'VERTEX') {
          index = next.next;
          const vx = propNumber(next.props, 10), vy = propNumber(next.props, 20);
          if (vx !== undefined && vy !== undefined) {
            const pt = finalPoint({ x: vx, y: vy });
            if (!pts.length || distance(pts[pts.length - 1], pt) > 1e-9) pts.push(pt);
          }
        } else if (next.type === 'SEQEND') {
          index = next.next;
          break;
        } else {
          break;
        }
      }
      if (pts.length >= 2) {
        polylineCount += 1;
        entities.push({
          id: uuid(),
          kind: 'polyline',
          name: `DXF Полилиния ${polylineCount}`,
          points: pts,
          closed: Boolean(closedFlag) && pts.length >= 3,
          layerId: ctx.layerIdFor(layerName),
        });
      }
      continue;
    }
    if (type === 'CIRCLE' || type === 'ARC') {
      const cx = propNumber(props, 10), cy = propNumber(props, 20), radius = propNumber(props, 40);
      if (cx === undefined || cy === undefined || radius === undefined || radius <= 0) continue;
      const isArc = type === 'ARC';
      const startDeg = isArc ? (propNumber(props, 50) ?? 0) : 0;
      let endDeg = isArc ? (propNumber(props, 51) ?? 360) : 360;
      while (endDeg <= startDeg) endDeg += 360;
      const sweep = Math.min(360, endDeg - startDeg);
      const steps = Math.max(8, Math.round(sweep / 360 * 32));
      const pts: Coordinate2D[] = [];
      for (let step = 0; step <= steps; step += 1) {
        const angle = (startDeg + sweep * (step / steps)) * Math.PI / 180;
        const pt = finalPoint({ x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) });
        if (!pts.length || distance(pts[pts.length - 1], pt) > 1e-9) pts.push(pt);
      }
      if (pts.length >= 2) {
        polylineCount += 1;
        entities.push({
          id: uuid(),
          kind: 'polyline',
          name: `DXF ${isArc ? 'Дуга' : 'Окружность'} ${polylineCount}`,
          points: pts,
          closed: !isArc || sweep >= 359.9,
          layerId: ctx.layerIdFor(layerName),
        });
      }
      continue;
    }
    if (type === 'TEXT' || type === 'MTEXT') {
      const x = propNumber(props, 10), y = propNumber(props, 20);
      if (x === undefined || y === undefined) continue;
      const chunks: string[] = [];
      for (const [code, value] of props) {
        if (code === 1 || (type === 'MTEXT' && code === 3)) chunks.push(value);
      }
      const clean = chunks.join(' ').replace(/\\P/g, ' ').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      textCount += 1;
      entities.push({
        id: uuid(),
        kind: 'point',
        name: `Текст: ${clean.slice(0, 120)}`,
        position: finalPoint({ x, y }),
        layerId: ctx.layerIdFor(layerName),
      });
      continue;
    }
    if (type === 'DIMENSION') {
      const startX = propNumber(props, 13), startY = propNumber(props, 23);
      const endX = propNumber(props, 14), endY = propNumber(props, 24);
      const blockName = propString(props, 2);
      if (startX !== undefined && startY !== undefined && endX !== undefined && endY !== undefined) {
        const start = finalPoint({ x: startX, y: startY });
        const end = finalPoint({ x: endX, y: endY });
        if (distance(start, end) > 1e-9) {
          const pDimRaw = { x: propNumber(props, 10) ?? (startX + endX) / 2, y: propNumber(props, 20) ?? (startY + endY) / 2 };
          const pDim = finalPoint(pDimRaw);
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          const len = Math.hypot(dx, dy);
          const offset = ((pDim.x - start.x) * (-dy / len) + (pDim.y - start.y) * (dx / len));
          dimensionCount += 1;
          ctx.counters.dimensions += 1;
          entities.push({
            id: uuid(),
            kind: 'dimension',
            name: `DXF Размер ${dimensionCount}`,
            start,
            end,
            offset,
            layerId: ctx.layerIdFor(layerName),
          });
          continue;
        }
      }
      const block = blockName ? ctx.blocks.get(blockName) : undefined;
      if (block) {
        ctx.warnings.push(`Размер без опорных точек заменён геометрией блока «${blockName}».`);
        const exploded = parseEntityStream(block.body, ctx, transform, layerOverride, depth + 1, activeBlocks);
        entities.push(...exploded);
      } else {
        ctx.unsupported.add('DIMENSION (без опорных точек)');
      }
      continue;
    }
    if (type === 'INSERT') {
      const blockName = propString(props, 2);
      const block = ctx.blocks.get(blockName);
      if (!block) {
        ctx.warnings.push(`Блок «${blockName || '—'}» не найден в DXF.`);
        continue;
      }
      if (depth >= 8 || activeBlocks.has(blockName)) {
        ctx.warnings.push(`Превышена вложенность блоков DXF на «${blockName}».`);
        continue;
      }
      const ix = propNumber(props, 10) ?? 0;
      const iy = propNumber(props, 20) ?? 0;
      const sx = propNumber(props, 41) ?? 1;
      const sy = propNumber(props, 42) ?? 1;
      const rotationDeg = propNumber(props, 50) ?? 0;
      const rotation = rotationDeg * Math.PI / 180;
      const cos = Math.cos(rotation), sin = Math.sin(rotation);
      const columns = Math.max(1, Math.min(60, Math.round(propNumber(props, 70) ?? 1)));
      const rows = Math.max(1, Math.min(60, Math.round(propNumber(props, 71) ?? 1)));
      const colSpacing = propNumber(props, 44) ?? 0;
      const rowSpacing = propNumber(props, 45) ?? 0;
      const nextActive = new Set(activeBlocks);
      nextActive.add(blockName);
      let copies = 0;
      for (let col = 0; col < columns; col += 1) {
        for (let row = 0; row < rows; row += 1) {
          copies += 1;
          if (copies > 400) break;
          const localOffsetX = col * colSpacing;
          const localOffsetY = row * rowSpacing;
          const rotatedOffsetX = localOffsetX * cos - localOffsetY * sin;
          const rotatedOffsetY = localOffsetX * sin + localOffsetY * cos;
          const blockTransform: PointTransform = point => {
            const localX = (point.x - block.base.x) * sx;
            const localY = (point.y - block.base.y) * sy;
            const rx = localX * cos - localY * sin + ix + rotatedOffsetX;
            const ry = localX * sin + localY * cos + iy + rotatedOffsetY;
            return transform({ x: rx, y: ry });
          };
          ctx.counters.inserts += 1;
          const expanded = parseEntityStream(block.body, ctx, blockTransform, layerName, depth + 1, nextActive);
          entities.push(...expanded);
        }
        if (copies > 400) break;
      }
      if (columns * rows > 400) ctx.warnings.push(`Массив INSERT обрезан до 400 копий блока «${blockName}».`);
      continue;
    }

    ctx.unsupported.add(type);
  }
  if (textCount > 0) ctx.warnings.push(`Текстовых подписей DXF импортировано как точки: ${textCount}.`);
  return entities;
}

/**
 * Разбирает ASCII DXF: слои (имя, цвет, видимость), блоки (INSERT с масштабом, поворотом и массивами),
 * линейные размеры (DIMENSION), единицы чертежа (пересчёт в метры), CIRCLE/ARC и TEXT.
 */
export function parseDxfDocument(dxfText: string): DxfDocument {
  const pairs = toPairs(dxfText);
  const warnings: string[] = [];
  const unsupported = new Set<string>();
  const blocks = new Map<string, DxfBlockDef>();
  const declaredLayers = new Map<string, { color: string; visible: boolean }>();
  const layers: DrawingLayer[] = [];
  const layerIds = new Map<string, string>();
  let unitScale = 1;
  let unitLabel = 'метры';
  let unitDeclared = false;

  const ensureLayer = (rawName: string): string => {
    const name = sanitizeLayerName(rawName);
    const existing = layerIds.get(name);
    if (existing) return existing;
    const id = `dxf-layer-${layers.length + 1}`;
    const info = declaredLayers.get(name);
    layerIds.set(name, id);
    layers.push({
      id,
      name,
      color: info?.color ?? '#70b7a0',
      visible: info?.visible ?? true,
      locked: false,
      order: layers.length,
    });
    return id;
  };

  let index = 0;
  while (index < pairs.length) {
    if (pairs[index][0] === 0 && pairs[index][1].toUpperCase() === 'SECTION') {
      const namePair = pairs[index + 1];
      const section = namePair && namePair[0] === 2 ? namePair[1].toUpperCase() : '';
      index += 2;
      if (section === 'HEADER') {
        while (index < pairs.length) {
          const record = readRecord(pairs, index);
          if (record.type === 'ENDSEC') { index = record.next; break; }
          if (pairs[index][0] === 9 && pairs[index][1].toUpperCase() === '$INSUNITS') {
            const valuePair = pairs[index + 1];
            const code = valuePair && valuePair[0] === 70 ? Number(valuePair[1]) : NaN;
            if (Number.isFinite(code)) {
              const unit = unitScaleFor(code);
              unitScale = unit.scale;
              unitLabel = unit.label;
              unitDeclared = true;
            }
          }
          if (record.type) index = record.next;
          else index += 1;
        }
      } else if (section === 'TABLES') {
        while (index < pairs.length) {
          const record = readRecord(pairs, index);
          if (record.type === 'ENDSEC') { index = record.next; break; }
          if (record.type === 'LAYER') {
            const layerName = sanitizeLayerName(propString(record.props, 2));
            const colorNumber = propNumber(record.props, 62) ?? 7;
            const flags = propNumber(record.props, 70) ?? 0;
            declaredLayers.set(layerName, {
              color: aciColor(colorNumber),
              visible: colorNumber >= 0 && (flags & 1) === 0,
            });
          }
          index = record.next;
        }
      } else if (section === 'BLOCKS') {
        while (index < pairs.length) {
          const record = readRecord(pairs, index);
          if (record.type === 'ENDSEC') { index = record.next; break; }
          if (record.type === 'BLOCK') {
            const blockName = propString(record.props, 2) || propString(record.props, 3);
            const baseX = propNumber(record.props, 10) ?? 0;
            const baseY = propNumber(record.props, 20) ?? 0;
            const bodyStart = record.next;
            let bodyEnd = bodyStart;
            let entityCount = 0;
            while (bodyEnd < pairs.length) {
              const inner = readRecord(pairs, bodyEnd);
              if (inner.type === 'ENDBLK' || inner.type === 'ENDSEC') break;
              entityCount += 1;
              bodyEnd = inner.next;
            }
            if (blockName) {
              blocks.set(blockName, {
                base: { x: baseX, y: baseY },
                body: pairs.slice(bodyStart, bodyEnd),
                entityCount,
              });
            }
            const endRecord = bodyEnd < pairs.length ? readRecord(pairs, bodyEnd) : null;
            index = endRecord && (endRecord.type === 'ENDBLK' || endRecord.type === 'ENDSEC') ? endRecord.next : bodyEnd;
          } else {
            index = record.next;
          }
        }
      } else if (section === 'ENTITIES') {
        const start = index;
        let end = start;
        while (end < pairs.length) {
          if (pairs[end][0] === 0 && (pairs[end][1].toUpperCase() === 'ENDSEC' || pairs[end][1].toUpperCase() === 'EOF')) break;
          end += 1;
        }
        const ctx: ParseContext = {
          blocks,
          layerIdFor: ensureLayer,
          warnings,
          unsupported,
          unitScale,
          counters: { inserts: 0, dimensions: 0 },
        };
        const entities = parseEntityStream(pairs.slice(start, end), ctx, point => point, null, 0, new Set());
        if (unitDeclared && unitScale !== 1) {
          warnings.unshift(`Единицы DXF: ${unitLabel} — координаты пересчитаны в метры.`);
        }
        for (const name of declaredLayers.keys()) ensureLayer(name);
        if (unsupported.size > 0) {
          warnings.push(`Пропущены неподдерживаемые примитивы DXF: ${[...unsupported].join(', ')}.`);
        }
        return {
          entities,
          layers,
          blocks: blocks.size,
          inserts: ctx.counters.inserts,
          dimensions: ctx.counters.dimensions,
          units: unitLabel,
          unitScale,
          warnings,
        };
      } else {
        while (index < pairs.length) {
          const record = readRecord(pairs, index);
          if (record.type === 'ENDSEC') { index = record.next; break; }
          index = record.next;
        }
      }
    } else {
      index += 1;
    }
  }

  const ctx: ParseContext = {
    blocks,
    layerIdFor: ensureLayer,
    warnings,
    unsupported,
    unitScale: 1,
    counters: { inserts: 0, dimensions: 0 },
  };
  const entities = parseEntityStream(pairs, ctx, point => point, null, 0, new Set());
  if (unsupported.size > 0) warnings.push(`Пропущены неподдерживаемые примитивы DXF: ${[...unsupported].join(', ')}.`);
  return {
    entities,
    layers,
    blocks: blocks.size,
    inserts: ctx.counters.inserts,
    dimensions: ctx.counters.dimensions,
    units: unitLabel,
    unitScale,
    warnings,
  };
}

/** Совместимый импорт примитивов: сущности получают слой по умолчанию, предупреждения возвращаются как раньше. */
export function parseDxfToEntities(dxfText: string, defaultLayerId: string): {
  entities: DrawingEntity[];
  warnings: string[];
} {
  const document = parseDxfDocument(dxfText);
  return {
    entities: document.entities.map(entity => ({ ...entity, layerId: defaultLayerId })),
    warnings: document.warnings,
  };
}
