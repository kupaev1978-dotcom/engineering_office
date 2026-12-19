import type { Coordinate2D, Drawing2D, DrawingEntity } from './model';
import { distance } from './operations';

const uuid = () => globalThis.crypto.randomUUID();

function sanitizeLayerName(name: string): string {
  return name.replace(/[\r\n]/g, ' ').trim() || '0';
}

/** Экспортирует двумерный чертёж в текстовый ASCII DXF (POINT, LINE, LWPOLYLINE, слои). */
export function drawingToDxf(drawing: Drawing2D): string {
  const layerMap = new Map((drawing.layers ?? []).map(l => [l.id, sanitizeLayerName(l.name)]));
  const out: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS', '70', '6', // 6 = meters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER',
    '70', String(Math.max(1, drawing.layers?.length ?? 1)),
  ];

  const uniqueLayerNames = new Set<string>(['0']);
  for (const l of drawing.layers ?? []) uniqueLayerNames.add(sanitizeLayerName(l.name));
  for (const layerName of uniqueLayerNames) {
    out.push('0', 'LAYER', '2', layerName, '70', '0', '62', '7', '6', 'CONTINUOUS');
  }
  out.push('0', 'ENDTAB', '0', 'ENDSEC');
  out.push('0', 'SECTION', '2', 'ENTITIES');

  const layerOf = (entity: DrawingEntity) => (entity.layerId && layerMap.get(entity.layerId)) || '0';

  for (const e of drawing.entities) {
    const layer = layerOf(e);
    if (e.kind === 'point') {
      out.push('0', 'POINT', '8', layer, '10', String(e.position.x), '20', String(e.position.y), '30', '0');
    } else if (e.kind === 'segment' || e.kind === 'dimension') {
      out.push(
        '0', 'LINE', '8', layer,
        '10', String(e.start.x), '20', String(e.start.y), '30', '0',
        '11', String(e.end.x), '21', String(e.end.y), '31', '0',
      );
    } else if (e.kind === 'polyline' && e.points.length >= 2) {
      out.push(
        '0', 'LWPOLYLINE', '8', layer,
        '90', String(e.points.length),
        '70', e.closed ? '1' : '0',
      );
      for (const p of e.points) {
        out.push('10', String(p.x), '20', String(p.y));
      }
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}

/** Импортирует базовые 2D-примитивы (POINT, LINE, LWPOLYLINE, POLYLINE/VERTEX) из ASCII DXF. */
export function parseDxfToEntities(dxfText: string, defaultLayerId: string): {
  entities: DrawingEntity[];
  warnings: string[];
} {
  const lines = dxfText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const pairs: Array<[number, string]> = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isInteger(code)) continue;
    pairs.push([code, lines[i + 1].trim()]);
  }

  const entities: DrawingEntity[] = [];
  const warnings: string[] = [];
  let inEntities = false;
  let i = 0;

  // Fallback: if file has no SECTION/ENTITIES wrapper, still scan pairs
  const hasEntitiesSection = pairs.some(([c, v]) => c === 2 && v.toUpperCase() === 'ENTITIES');
  if (!hasEntitiesSection) inEntities = true;

  let pointCount = 0;
  let segCount = 0;
  let polyCount = 0;

  while (i < pairs.length) {
    const [code, val] = pairs[i];
    if (code === 2 && val.toUpperCase() === 'ENTITIES') {
      inEntities = true;
      i += 1;
      continue;
    }
    if (inEntities && code === 0 && val.toUpperCase() === 'ENDSEC') {
      break;
    }
    if (!inEntities || code !== 0) {
      i += 1;
      continue;
    }

    const entityType = val.toUpperCase();
    i += 1;
    const props: Array<[number, string]> = [];
    while (i < pairs.length && pairs[i][0] !== 0) {
      props.push(pairs[i]);
      i += 1;
    }

    const num = (targetCode: number): number | undefined => {
      const hit = props.find(([c]) => c === targetCode);
      if (!hit) return undefined;
      const n = Number(hit[1]);
      return Number.isFinite(n) ? n : undefined;
    };

    if (entityType === 'POINT') {
      const x = num(10);
      const y = num(20);
      if (x !== undefined && y !== undefined) {
        pointCount += 1;
        entities.push({
          id: uuid(),
          kind: 'point',
          name: `DXF Точка ${pointCount}`,
          position: { x, y },
          layerId: defaultLayerId,
        });
      }
    } else if (entityType === 'LINE') {
      const x1 = num(10), y1 = num(20), x2 = num(11), y2 = num(21);
      if (x1 !== undefined && y1 !== undefined && x2 !== undefined && y2 !== undefined) {
        if (distance({ x: x1, y: y1 }, { x: x2, y: y2 }) > 1e-9) {
          segCount += 1;
          entities.push({
            id: uuid(),
            kind: 'segment',
            name: `DXF Отрезок ${segCount}`,
            start: { x: x1, y: y1 },
            end: { x: x2, y: y2 },
            layerId: defaultLayerId,
          });
        } else {
          warnings.push('Пропущен отрезок нулевой длины в DXF.');
        }
      }
    } else if (entityType === 'LWPOLYLINE') {
      const closedFlag = (num(70) ?? 0) & 1;
      const pts: Coordinate2D[] = [];
      let pendingX: number | undefined;
      for (const [pc, pv] of props) {
        if (pc === 10) {
          const v = Number(pv);
          if (Number.isFinite(v)) pendingX = v;
        } else if (pc === 20 && pendingX !== undefined) {
          const v = Number(pv);
          if (Number.isFinite(v)) {
            const pt = { x: pendingX, y: v };
            if (!pts.length || distance(pts[pts.length - 1], pt) > 1e-9) pts.push(pt);
          }
          pendingX = undefined;
        }
      }
      if (pts.length >= 2) {
        polyCount += 1;
        entities.push({
          id: uuid(),
          kind: 'polyline',
          name: `DXF Полилиния ${polyCount}`,
          points: pts,
          closed: Boolean(closedFlag) && pts.length >= 3,
          layerId: defaultLayerId,
        });
      }
    } else if (entityType === 'POLYLINE') {
      const closedFlag = (num(70) ?? 0) & 1;
      const pts: Coordinate2D[] = [];
      while (i < pairs.length) {
        if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === 'SEQEND') {
          i += 1;
          break;
        }
        if (pairs[i][0] === 0 && pairs[i][1].toUpperCase() === 'VERTEX') {
          i += 1;
          let vx: number | undefined;
          let vy: number | undefined;
          while (i < pairs.length && pairs[i][0] !== 0) {
            if (pairs[i][0] === 10) vx = Number(pairs[i][1]);
            if (pairs[i][0] === 20) vy = Number(pairs[i][1]);
            i += 1;
          }
          if (vx !== undefined && vy !== undefined && Number.isFinite(vx) && Number.isFinite(vy)) {
            const pt = { x: vx, y: vy };
            if (!pts.length || distance(pts[pts.length - 1], pt) > 1e-9) pts.push(pt);
          }
        } else {
          i += 1;
        }
      }
      if (pts.length >= 2) {
        polyCount += 1;
        entities.push({
          id: uuid(),
          kind: 'polyline',
          name: `DXF Полилиния ${polyCount}`,
          points: pts,
          closed: Boolean(closedFlag) && pts.length >= 3,
          layerId: defaultLayerId,
        });
      }
    }
  }

  return { entities, warnings };
}
