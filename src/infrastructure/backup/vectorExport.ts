import type { Drawing2D } from '../../core/geometry/editor/model';
import type { SectionModel } from '../../core/geometry/sections/model';
import type { StructuralModel } from '../../core/structural/model';

const esc = (raw: unknown): string =>
  String(raw ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function fitBounds(coords: readonly { x: number; y: number }[], width = 840, height = 560, pad = 52) {
  if (coords.length === 0) {
    return {
      toSvg: (x: number, y: number) => ({ x: width / 2 + x * 40, y: height / 2 - y * 40 }),
    };
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const c of coords) {
    if (c.x < minX) minX = c.x;
    if (c.x > maxX) maxX = c.x;
    if (c.y < minY) minY = c.y;
    if (c.y > maxY) maxY = c.y;
  }
  const dx = Math.max(maxX - minX, 0.5);
  const dy = Math.max(maxY - minY, 0.5);
  const scale = Math.min((width - 2 * pad) / dx, (height - 2 * pad - 36) / dy);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return {
    toSvg: (x: number, y: number) => ({
      x: width / 2 + (x - cx) * scale,
      y: height / 2 + 12 - (y - cy) * scale,
    }),
  };
}

/** Экспортирует 2D-чертёж проекта в самодостаточный векторный SVG для переноса на ноутбук / печати. */
export function renderDrawing2DToSvg(drawing: Drawing2D): string {
  const W = 840;
  const H = 560;
  const layerMap = new Map((drawing.layers ?? []).map(l => [l.id, l]));
  const visibleEntities = drawing.entities.filter(e => !e.layerId || (layerMap.get(e.layerId)?.visible ?? true));
  const pts: { x: number; y: number }[] = [];
  for (const e of visibleEntities) {
    if (e.kind === 'point') pts.push(e.position);
    else if (e.kind === 'segment' || e.kind === 'dimension') { pts.push(e.start, e.end); }
    else if (e.kind === 'polyline') pts.push(...e.points);
  }
  const { toSvg } = fitBounds(pts, W, H);
  const body: string[] = [];

  for (const e of visibleEntities) {
    const color = (e.layerId && layerMap.get(e.layerId)?.color) || '#0f172a';
    if (e.kind === 'segment') {
      const a = toSvg(e.start.x, e.start.y);
      const b = toSvg(e.end.x, e.end.y);
      body.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${esc(color)}" stroke-width="2" />`);
    } else if (e.kind === 'polyline' && e.points.length >= 2) {
      const mapped = e.points.map(p => toSvg(p.x, p.y));
      const d = mapped.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') + (e.closed ? ' Z' : '');
      body.push(`<path d="${d}" fill="none" stroke="${esc(color)}" stroke-width="2" />`);
    } else if (e.kind === 'point') {
      const p = toSvg(e.position.x, e.position.y);
      body.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="${esc(color)}" />`);
      body.push(`<text x="${(p.x + 6).toFixed(1)}" y="${(p.y - 6).toFixed(1)}" font-size="11" fill="${esc(color)}">${esc(e.name)}</text>`);
    } else if (e.kind === 'dimension') {
      const a = toSvg(e.start.x, e.start.y);
      const b = toSvg(e.end.x, e.end.y);
      const dist = Math.hypot(e.end.x - e.start.x, e.end.y - e.start.y);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const off = Math.sign(e.offset || 1) * 18;
      const a2 = { x: a.x + nx * off, y: a.y + ny * off };
      const b2 = { x: b.x + nx * off, y: b.y + ny * off };
      body.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${a2.x.toFixed(1)}" y2="${a2.y.toFixed(1)}" stroke="#0284c7" stroke-width="0.9" stroke-dasharray="3 2" />`);
      body.push(`<line x1="${b.x.toFixed(1)}" y1="${b.y.toFixed(1)}" x2="${b2.x.toFixed(1)}" y2="${b2.y.toFixed(1)}" stroke="#0284c7" stroke-width="0.9" stroke-dasharray="3 2" />`);
      body.push(`<line x1="${a2.x.toFixed(1)}" y1="${a2.y.toFixed(1)}" x2="${b2.x.toFixed(1)}" y2="${b2.y.toFixed(1)}" stroke="#0284c7" stroke-width="1.3" />`);
      body.push(`<text x="${((a2.x + b2.x) / 2).toFixed(1)}" y="${((a2.y + b2.y) / 2 - 5).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#0369a1">${dist.toFixed(3)} м</text>`);
    }
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="background:#ffffff;font-family:'EOP Sans',Arial,sans-serif">
  <rect x="8" y="8" width="${W - 16}" height="${H - 16}" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" rx="6" />
  <rect x="8" y="8" width="${W - 16}" height="34" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1" rx="6" />
  <text x="20" y="30" font-size="13" font-weight="700" fill="#0f172a">2D Чертёж: ${esc(drawing.name)} (р${drawing.revision} · ед. ${esc(drawing.unit)})</text>
  <text x="${W - 20}" y="30" text-anchor="end" font-size="11" fill="#475569">Элементов: ${visibleEntities.length}</text>
  ${body.join('\n  ')}
</svg>`;
}

/** Экспортирует составное поперечное сечение в векторный SVG-чертёж. */
export function renderSectionModelToSvg(section: SectionModel): string {
  const W = 720;
  const H = 520;
  const pts: { x: number; y: number }[] = [];
  for (const r of section.geometry.regions) {
    pts.push(...r.outer.points);
    for (const h of r.holes) pts.push(...h.points);
  }
  const { toSvg } = fitBounds(pts, W, H);
  const paths: string[] = [];
  for (const r of section.geometry.regions) {
    const outerD = r.outer.points.map((p, i) => {
      const sp = toSvg(p.x, p.y);
      return `${i === 0 ? 'M' : 'L'} ${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
    }).join(' ') + ' Z';
    const holesD = r.holes.map(h =>
      h.points.map((p, i) => {
        const sp = toSvg(p.x, p.y);
        return `${i === 0 ? 'M' : 'L'} ${sp.x.toFixed(1)},${sp.y.toFixed(1)}`;
      }).join(' ') + ' Z',
    ).join(' ');
    paths.push(`<path d="${outerD} ${holesD}" fill="#cbd5e1" fill-rule="evenodd" stroke="#0f172a" stroke-width="2" />`);
  }
  const cg = toSvg(section.metrics.centroid.x, section.metrics.centroid.y);
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="background:#ffffff;font-family:'EOP Sans',Arial,sans-serif">
  <rect x="8" y="8" width="${W - 16}" height="${H - 16}" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" rx="6" />
  <text x="20" y="30" font-size="13" font-weight="700" fill="#0f172a">Сечение: ${esc(section.name)} (р${section.revision})</text>
  <text x="${W - 20}" y="30" text-anchor="end" font-size="11.5" fill="#475569">A = ${(section.metrics.areaM2 * 1e4).toFixed(2)} см² · P = ${section.metrics.perimeterM.toFixed(3)} м</text>
  ${paths.join('\n  ')}
  <circle cx="${cg.x.toFixed(1)}" cy="${cg.y.toFixed(1)}" r="4.5" fill="#dc2626" />
  <text x="${(cg.x + 8).toFixed(1)}" y="${(cg.y - 6).toFixed(1)}" font-size="11" font-weight="700" fill="#dc2626">Ц.Т.</text>
</svg>`;
}

/** Экспортирует расчётную схему МКЭ (узлы, стержни/балки, шарниры и опоры) в векторный SVG. */
export function renderStructuralModelToSvg(model: StructuralModel): string {
  const W = 840;
  const H = 540;
  const { toSvg } = fitBounds(model.nodes.map(n => ({ x: n.x, y: n.y })), W, H);
  const nodeMap = new Map(model.nodes.map(n => [n.id, toSvg(n.x, n.y)]));
  const body: string[] = [];

  for (const m of model.members) {
    const a = nodeMap.get(m.startNodeId);
    const b = nodeMap.get(m.endNodeId);
    if (!a || !b) continue;
    const stroke = m.kind === 'beam' ? '#0369a1' : '#334155';
    body.push(`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" stroke="${stroke}" stroke-width="${m.kind === 'beam' ? '3.2' : '2'}" />`);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    if (m.kind === 'beam' && m.startHinge) {
      body.push(`<circle cx="${(a.x + (dx / len) * 10).toFixed(1)}" cy="${(a.y + (dy / len) * 10).toFixed(1)}" r="4" fill="#ffffff" stroke="#d97706" stroke-width="1.8" />`);
    }
    if (m.kind === 'beam' && m.endHinge) {
      body.push(`<circle cx="${(b.x - (dx / len) * 10).toFixed(1)}" cy="${(b.y - (dy / len) * 10).toFixed(1)}" r="4" fill="#ffffff" stroke="#d97706" stroke-width="1.8" />`);
    }
    body.push(`<text x="${((a.x + b.x) / 2).toFixed(1)}" y="${((a.y + b.y) / 2 - 7).toFixed(1)}" text-anchor="middle" font-size="11" fill="${stroke}">${esc(m.name)}</text>`);
  }

  for (const sup of model.supports) {
    const p = nodeMap.get(sup.nodeId);
    if (!p) continue;
    const isSpring = sup.kind === 'custom' && ((sup.springKxKNPerM ?? 0) > 0 || (sup.springKyKNPerM ?? 0) > 0 || (sup.springRzKNMPerRad ?? 0) > 0);
    if (isSpring) {
      body.push(`<path d="M ${p.x.toFixed(1)},${(p.y + 4).toFixed(1)} l -6,5 l 12,5 l -12,5 l 12,5 l -6,4" fill="none" stroke="#16a34a" stroke-width="1.8" />`);
    } else if (sup.kind === 'fixed') {
      body.push(`<rect x="${(p.x - 10).toFixed(1)}" y="${(p.y + 4).toFixed(1)}" width="20" height="7" fill="#15803d" />`);
    } else {
      body.push(`<polygon points="${p.x.toFixed(1)},${(p.y + 4).toFixed(1)} ${(p.x - 9).toFixed(1)},${(p.y + 18).toFixed(1)} ${(p.x + 9).toFixed(1)},${(p.y + 18).toFixed(1)}" fill="none" stroke="#15803d" stroke-width="1.8" />`);
    }
  }

  for (const n of model.nodes) {
    const p = nodeMap.get(n.id)!;
    body.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#0f172a" />`);
    body.push(`<text x="${(p.x + 7).toFixed(1)}" y="${(p.y - 7).toFixed(1)}" font-size="11" font-weight="700" fill="#0f172a">${esc(n.name)} (${n.x};${n.y})</text>`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="background:#ffffff;font-family:'EOP Sans',Arial,sans-serif">
  <rect x="8" y="8" width="${W - 16}" height="${H - 16}" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" rx="6" />
  <rect x="8" y="8" width="${W - 16}" height="34" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1" rx="6" />
  <text x="20" y="30" font-size="13" font-weight="700" fill="#0f172a">Расчётная схема: ${esc(model.name)} (р${model.revision})</text>
  <text x="${W - 20}" y="30" text-anchor="end" font-size="11" fill="#475569">Узлов: ${model.nodes.length} · Стержней: ${model.members.length} · Опор: ${model.supports.length}</text>
  ${body.join('\n  ')}
</svg>`;
}
