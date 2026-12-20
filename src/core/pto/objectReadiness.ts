import type { ConstructionElement, Level } from '../projects/model';
import type { ExecutiveActRecord } from './acts';
import type { ConcretePourLog } from './concreteMaturity';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import { buildIdTrafficLightMatrix } from './gost70108Compliance';
import type { FieldInspectionRecord, WeldingLogEntry, WorkUnitLabel, WorkVolumeItem } from './model';
import {
  TTK_CATEGORY_LABELS,
  getTtkTemplateById,
  type CustomTtkTemplate,
  type KokkInspectionRecord,
  type TtkCategoryId,
} from './ttkKokk';
import { buildWarehouseM29Balance } from './warehouseM29';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from './workLogs';

/** Колонка матрицы готовности: вид работ по категориям ТТК и «прочее». */
export type ReadinessColumnId = TtkCategoryId | 'other';

export type ReadinessCellStatus = 'done' | 'partial' | 'blocked' | 'empty';

export interface ReadinessColumn {
  id: ReadinessColumnId;
  label: string;
  short: string;
}

export const READINESS_COLUMNS: readonly ReadinessColumn[] = [
  { id: 'earthwork', label: TTK_CATEGORY_LABELS.earthwork, short: 'Земляные' },
  { id: 'foundations', label: TTK_CATEGORY_LABELS.foundations, short: 'Фундаменты' },
  { id: 'monolith', label: TTK_CATEGORY_LABELS.monolith, short: 'Монолит' },
  { id: 'steel', label: TTK_CATEGORY_LABELS.steel, short: 'Металл' },
  { id: 'masonry', label: TTK_CATEGORY_LABELS.masonry, short: 'Кладка' },
  { id: 'envelope', label: TTK_CATEGORY_LABELS.envelope, short: 'Фасад/кровля' },
  { id: 'finishing', label: TTK_CATEGORY_LABELS.finishing, short: 'Отделка' },
  { id: 'mep', label: TTK_CATEGORY_LABELS.mep, short: 'Сети' },
  { id: 'other', label: 'Прочее и геодезия', short: 'Прочее' },
];

export const READINESS_STATUS_LABELS: Record<ReadinessCellStatus, string> = {
  done: 'Готово',
  partial: 'В работе',
  blocked: 'Блокирует',
  empty: 'Нет данных',
};

export interface ReadinessCard {
  kind: 'kokk' | 'act' | 'defect' | 'geodetic';
  id: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  tone: 'ok' | 'warn' | 'bad';
}

export interface ReadinessCell {
  columnId: ReadinessColumnId;
  status: ReadinessCellStatus;
  kokkTotal: number;
  kokkPassed: number;
  kokkRejected: number;
  kokkInProgress: number;
  actsTotal: number;
  actsSigned: number;
  actsDraft: number;
  openDefects: number;
  overdueDefects: number;
  geoTotal: number;
  geoFailing: number;
  cards: ReadinessCard[];
}

export interface ReadinessRow {
  key: string;
  axisLabel: string;
  floorLabel: string;
  cells: Record<ReadinessColumnId, ReadinessCell>;
  total: number;
  done: number;
  blocked: number;
}

export interface ReadinessBlocker {
  kind: 'defect' | 'geodetic' | 'kokk' | 'act' | 'material';
  text: string;
  refId?: string;
}

export interface ReadinessMaterialDeficit {
  workItemId: string;
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  needToOrderQty: number;
  supplyPackHint: string;
}

export interface ReadinessSummary {
  idReadinessPct: number;
  matrixReadyPct: number;
  cellsDone: number;
  cellsPartial: number;
  cellsBlocked: number;
  cellsEmpty: number;
  cellsFilled: number;
  openDefectsCount: number;
  overdueDefectsCount: number;
  overdueDefects: Array<{ id: string; title: string; locationAxis: string; dueDate: string }>;
  materialDeficit: ReadinessMaterialDeficit[];
  blockers: ReadinessBlocker[];
}

export interface ObjectReadinessBoard {
  columns: readonly ReadinessColumn[];
  rows: ReadinessRow[];
  floors: string[];
  summary: ReadinessSummary;
}

/** Ключевые слова для отнесения АОСР и замечаний к виду работ (у КОКК вид берётся из ТТК). */
const KIND_PATTERNS: ReadonlyArray<{ id: TtkCategoryId; re: RegExp }> = [
  { id: 'earthwork', re: /земл|котлован|грунт|засыпк|откос|транше|благоустр|асфальт|дорог|подсыпк/i },
  { id: 'foundations', re: /сва[йияе]|фундамент|ростверк|геодез|разбивк|гидроизол|основани/i },
  { id: 'masonry', re: /кладк|кирпич|газобетон|перегородк|простенок|блок[иов]/i },
  { id: 'envelope', re: /кровл|фасад|утепл|термовкладыш|пароизол|стропил|навесн/i },
  { id: 'mep', re: /водопровод|канализ|отоплен|вентиляц|электр|кабел|трубопровод|воздуховод|теплоснаб|дымоудал|сет[ией]/i },
  { id: 'finishing', re: /стяжк|штукатур|плитк|отделк|окраск|малярн|обои/i },
  { id: 'monolith', re: /опалуб|армир|бетон|заливк|монолит|прогрев|обогрев/i },
  { id: 'steel', re: /металл|сталь|свар|болт|закладн|акз|огнезащ|прокат|ферм/i },
];

export function classifyReadinessKind(text: string): ReadinessColumnId {
  const source = text ?? '';
  for (const { id, re } of KIND_PATTERNS) {
    if (re.test(source)) return id;
  }
  return 'other';
}

interface DerivedLocation {
  axisLabel: string;
  floorLabel: string;
}

/** Разбирает привязку «захватка / оси / этаж» и этаж элемента справочника. */
function deriveLocation(locationAxis: string | null | undefined, element?: ConstructionElement, levelName?: string): DerivedLocation {
  const raw = (locationAxis ?? '').trim();
  let floorLabel = (levelName ?? '').trim();
  let axisSource = raw;
  if (!floorLabel) {
    const match = raw.match(/(?:,\s*)?(?:этаж|эт\.?|ярус)\s*№?\s*(-?\d+)/i);
    if (match) {
      floorLabel = `Этаж ${match[1]}`;
      axisSource = raw.replace(match[0], '').replace(/^[\s·,;/\-–—]+|[\s·,;/\-–—]+$/g, '').trim();
    }
  }
  const axisLabel = axisSource || (element ? `Элемент ${element.code}` : 'Без привязки');
  return { axisLabel: axisLabel || 'Без привязки', floorLabel: floorLabel || '—' };
}

interface CellAccumulator {
  kokk: KokkInspectionRecord[];
  acts: ExecutiveActRecord[];
  defects: FieldInspectionRecord[];
  geodetic: GeodeticMeasurement[];
}

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function buildCards(acc: CellAccumulator, today: string): ReadinessCard[] {
  const cards: ReadinessCard[] = [];

  for (const k of acc.kokk) {
    const statusLabel = k.overallStatus === 'passed' ? 'Пройдено' : k.overallStatus === 'rejected' ? 'Отклонено' : 'В работе';
    cards.push({
      kind: 'kokk',
      id: k.id,
      title: `${k.ttkCode} · ${k.ttkTitle}`,
      subtitle: `КОКК · ${k.locationAxis || 'привязка не указана'}${k.inspectionDate ? ` · ${k.inspectionDate}` : ''}${k.masterName ? ` · ${k.masterName}` : ''}`,
      statusLabel,
      tone: k.overallStatus === 'passed' ? 'ok' : k.overallStatus === 'rejected' ? 'bad' : 'warn',
    });
  }

  for (const a of acc.acts) {
    cards.push({
      kind: 'act',
      id: a.id,
      title: `АОСР № ${a.actNumber} от ${a.actDate} · ${a.workDescription}`,
      subtitle: `${a.locationAxis || 'привязка не указана'}${a.status === 'signed' ? '' : ' · черновик'}`,
      statusLabel: a.status === 'signed' ? 'Подписан' : 'Черновик',
      tone: a.status === 'signed' ? 'ok' : 'warn',
    });
  }

  for (const d of acc.defects) {
    const isOpen = d.status === 'open' || d.status === 'in_progress';
    const overdue = isOpen && Boolean(d.dueDate) && d.dueDate! < today;
    cards.push({
      kind: 'defect',
      id: d.id,
      title: d.title,
      subtitle: `Замечание · ${d.locationAxis || 'зона не указана'}${d.dueDate ? ` · срок ${d.dueDate}` : ''}`,
      statusLabel: overdue ? 'Просрочено' : d.status === 'open' ? 'Открыто' : d.status === 'in_progress' ? 'В работе' : d.status === 'resolved' ? 'Устранено' : 'Принято',
      tone: overdue || isOpen ? 'bad' : d.status === 'verified' ? 'ok' : 'warn',
    });
  }

  for (const g of acc.geodetic) {
    const ev = evaluateGeodeticPoint(g);
    cards.push({
      kind: 'geodetic',
      id: g.id,
      title: `Геодезический замер · ${g.axisLabel}`,
      subtitle: `ΔX=${num(g.dxMm, 1)} мм · ΔY=${num(g.dyMm, 1)} мм · ΔH=${num(g.dhMm, 1)} мм · допуск ${num(g.allowedPlanMm, 0)}/${num(g.allowedElevMm, 0)} мм`,
      statusLabel: ev.passes ? 'В допуске' : 'Превышение допуска',
      tone: ev.passes ? 'ok' : 'bad',
    });
  }

  return cards;
}

function buildCell(columnId: ReadinessColumnId, acc: CellAccumulator | undefined, today: string): ReadinessCell {
  const kokk = acc?.kokk ?? [];
  const acts = acc?.acts ?? [];
  const defects = acc?.defects ?? [];
  const geodetic = acc?.geodetic ?? [];

  const kokkPassed = kokk.filter(k => k.overallStatus === 'passed').length;
  const kokkRejected = kokk.filter(k => k.overallStatus === 'rejected').length;
  const kokkInProgress = kokk.length - kokkPassed - kokkRejected;
  const actsSigned = acts.filter(a => a.status === 'signed').length;
  const actsDraft = acts.length - actsSigned;
  const openDefects = defects.filter(d => d.status === 'open' || d.status === 'in_progress').length;
  const overdueDefects = defects.filter(d => (d.status === 'open' || d.status === 'in_progress') && Boolean(d.dueDate) && d.dueDate! < today).length;
  const geoFailing = geodetic.filter(g => !evaluateGeodeticPoint(g).passes).length;

  const hasAny = kokk.length + acts.length + defects.length + geodetic.length > 0;
  let status: ReadinessCellStatus;
  if (!hasAny) status = 'empty';
  else if (openDefects > 0 || geoFailing > 0 || kokkRejected > 0) status = 'blocked';
  else if (kokk.length > 0 && kokkPassed === kokk.length && actsSigned > 0 && actsDraft === 0) status = 'done';
  else status = 'partial';

  return {
    columnId,
    status,
    kokkTotal: kokk.length,
    kokkPassed,
    kokkRejected,
    kokkInProgress,
    actsTotal: acts.length,
    actsSigned,
    actsDraft,
    openDefects,
    overdueDefects,
    geoTotal: geodetic.length,
    geoFailing,
    cards: buildCards(acc ?? { kokk: [], acts: [], defects: [], geodetic: [] }, today),
  };
}

/**
 * Матрица готовности объекта «оси/захватки × этажи × виды работ» по данным КОКК, АОСР,
 * замечаний и геодезии, плюс сводка для планёрки: готовность ИД, замечания, дефицит и блокеры.
 */
export function buildObjectReadinessBoard(args: {
  elements: readonly ConstructionElement[];
  levels?: readonly Level[];
  kokkList: readonly KokkInspectionRecord[];
  acts: readonly ExecutiveActRecord[];
  inspections: readonly FieldInspectionRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  pourLogs?: readonly ConcretePourLog[];
  weldingLogs?: readonly WeldingLogEntry[];
  batches?: readonly MaterialBatchRecord[];
  workItems?: readonly WorkVolumeItem[];
  acceptances?: readonly WorkAcceptanceEntry[];
  customTemplates?: readonly CustomTtkTemplate[];
  today?: string;
}): ObjectReadinessBoard {
  const today = args.today ?? new Date().toISOString().slice(0, 10);
  const elementsById = new Map(args.elements.map(e => [e.id, e] as const));
  const levelsById = new Map((args.levels ?? []).map(l => [l.id, l] as const));
  const levelNameOf = (el?: ConstructionElement) => (el?.levelId ? levelsById.get(el.levelId)?.name : undefined);

  const rowsMap = new Map<string, { axisLabel: string; floorLabel: string; cells: Map<ReadinessColumnId, CellAccumulator> }>();

  const ensureRow = (loc: DerivedLocation) => {
    const key = `${loc.axisLabel}||${loc.floorLabel}`;
    let row = rowsMap.get(key);
    if (!row) {
      row = { axisLabel: loc.axisLabel, floorLabel: loc.floorLabel, cells: new Map() };
      rowsMap.set(key, row);
    }
    return row;
  };
  const ensureAcc = (row: { cells: Map<ReadinessColumnId, CellAccumulator> }, columnId: ReadinessColumnId): CellAccumulator => {
    let acc = row.cells.get(columnId);
    if (!acc) {
      acc = { kokk: [], acts: [], defects: [], geodetic: [] };
      row.cells.set(columnId, acc);
    }
    return acc;
  };

  for (const k of args.kokkList) {
    const el = k.elementId ? elementsById.get(k.elementId) : undefined;
    const loc = deriveLocation(k.locationAxis, el, levelNameOf(el));
    const template = getTtkTemplateById(k.templateId, args.customTemplates ?? []);
    const columnId: ReadinessColumnId = template?.category ?? 'other';
    ensureAcc(ensureRow(loc), columnId).kokk.push(k);
  }

  for (const act of args.acts) {
    const el = act.elementId ? elementsById.get(act.elementId) : undefined;
    const loc = deriveLocation(act.locationAxis, el, levelNameOf(el));
    const columnId = classifyReadinessKind(`${act.workDescription} ${act.locationAxis}`);
    ensureAcc(ensureRow(loc), columnId).acts.push(act);
  }

  for (const ins of args.inspections) {
    if (ins.kind !== 'defect') continue;
    const el = ins.elementId ? elementsById.get(ins.elementId) : undefined;
    const loc = deriveLocation(ins.locationAxis, el, levelNameOf(el));
    const columnId = classifyReadinessKind(`${ins.title} ${ins.description}`);
    ensureAcc(ensureRow(loc), columnId).defects.push(ins);
  }

  for (const g of args.geodeticPoints) {
    const el = g.elementId ? elementsById.get(g.elementId) : undefined;
    const loc = deriveLocation(g.axisLabel, el, levelNameOf(el));
    ensureAcc(ensureRow(loc), 'other').geodetic.push(g);
  }

  const rows: ReadinessRow[] = [...rowsMap.entries()]
    .sort(([, a], [, b]) => a.axisLabel.localeCompare(b.axisLabel, 'ru') || a.floorLabel.localeCompare(b.floorLabel, 'ru'))
    .map(([key, row]) => {
      const cells = {} as Record<ReadinessColumnId, ReadinessCell>;
      let done = 0;
      let blocked = 0;
      let total = 0;
      for (const col of READINESS_COLUMNS) {
        const cell = buildCell(col.id, row.cells.get(col.id), today);
        cells[col.id] = cell;
        total += cell.kokkTotal + cell.actsTotal + cell.openDefects + cell.geoTotal;
        if (cell.status === 'done') done += 1;
        if (cell.status === 'blocked') blocked += 1;
      }
      return { key, axisLabel: row.axisLabel, floorLabel: row.floorLabel, cells, total, done, blocked };
    });

  const allCells = rows.flatMap(r => READINESS_COLUMNS.map(c => r.cells[c.id]));
  const cellsDone = allCells.filter(c => c.status === 'done').length;
  const cellsPartial = allCells.filter(c => c.status === 'partial').length;
  const cellsBlocked = allCells.filter(c => c.status === 'blocked').length;
  const cellsEmpty = allCells.filter(c => c.status === 'empty').length;
  const cellsFilled = cellsDone + cellsPartial + cellsBlocked;
  const matrixReadyPct = cellsFilled > 0 ? Math.round((cellsDone / cellsFilled) * 100) : 0;

  const defects = args.inspections.filter(i => i.kind === 'defect');
  const openDefects = defects.filter(d => d.status === 'open' || d.status === 'in_progress');
  const overdueDefects = openDefects.filter(d => Boolean(d.dueDate) && d.dueDate! < today);

  const traffic = buildIdTrafficLightMatrix({
    elements: args.elements,
    batches: args.batches ?? [],
    kokkList: args.kokkList,
    pourLogs: args.pourLogs ?? [],
    weldingLogs: args.weldingLogs ?? [],
    geodeticPoints: args.geodeticPoints,
    inspections: args.inspections,
    acts: args.acts,
  });
  const idReadinessPct = args.elements.length > 0 ? traffic.overallCompletionPct : matrixReadyPct;

  const m29 = buildWarehouseM29Balance({
    workItems: args.workItems ?? [],
    acceptances: args.acceptances ?? [],
    batches: args.batches ?? [],
  });
  const materialDeficit: ReadinessMaterialDeficit[] = m29.rows
    .filter(r => r.needToOrderQty > 0)
    .map(r => ({
      workItemId: r.workItemId,
      code: r.code,
      name: r.name,
      unitLabel: r.unitLabel,
      needToOrderQty: r.needToOrderQty,
      supplyPackHint: r.supplyPackHint,
    }));

  const blockers: ReadinessBlocker[] = [];
  for (const d of openDefects) {
    const overdue = Boolean(d.dueDate) && d.dueDate! < today;
    blockers.push({
      kind: 'defect',
      text: `Замечание${overdue ? ' (просрочено)' : ''}: ${d.title}${d.locationAxis ? ` — ${d.locationAxis}` : ''}${d.dueDate ? `, срок ${d.dueDate}` : ''}`,
      refId: d.id,
    });
  }
  for (const g of args.geodeticPoints) {
    const ev = evaluateGeodeticPoint(g);
    if (!ev.passes) {
      blockers.push({
        kind: 'geodetic',
        text: `Геодезия: ${g.axisLabel} — план ${num(ev.radialPlanMm, 1)} мм при допуске ${num(g.allowedPlanMm, 0)} мм, отметка ${num(Math.abs(g.dhMm), 1)} мм при допуске ${num(g.allowedElevMm, 0)} мм`,
        refId: g.id,
      });
    }
  }
  const rejectedKokk = args.kokkList.filter(k => k.overallStatus === 'rejected');
  if (rejectedKokk.length > 0) {
    blockers.push({
      kind: 'kokk',
      text: `КОКК с отклонениями: ${rejectedKokk.length} (${rejectedKokk.slice(0, 3).map(k => `${k.ttkCode} — ${k.locationAxis || 'без привязки'}`).join('; ')}${rejectedKokk.length > 3 ? '…' : ''})`,
      refId: rejectedKokk[0].id,
    });
  }
  const inProgressKokk = args.kokkList.filter(k => k.overallStatus === 'in_progress');
  if (inProgressKokk.length > 0) {
    blockers.push({
      kind: 'kokk',
      text: `КОКК не завершены: ${inProgressKokk.length} (${inProgressKokk.slice(0, 3).map(k => `${k.ttkCode} — ${k.locationAxis || 'без привязки'}`).join('; ')}${inProgressKokk.length > 3 ? '…' : ''})`,
      refId: inProgressKokk[0].id,
    });
  }
  const draftActs = args.acts.filter(a => a.status !== 'signed');
  if (draftActs.length > 0) {
    blockers.push({
      kind: 'act',
      text: `Не подписаны АОСР: ${draftActs.length} (${draftActs.slice(0, 5).map(a => `№${a.actNumber}`).join(', ')}${draftActs.length > 5 ? '…' : ''})`,
      refId: draftActs[0].id,
    });
  }
  for (const m of materialDeficit.slice(0, 5)) {
    blockers.push({
      kind: 'material',
      text: `Дефицит материала: ${m.name} (${m.code}) — заказать ${num(m.needToOrderQty, 1)} ${m.unitLabel} (${m.supplyPackHint})`,
      refId: m.workItemId,
    });
  }
  if (materialDeficit.length > 5) {
    blockers.push({ kind: 'material', text: `Дефицит материалов ещё по ${materialDeficit.length - 5} позициям ВОР.` });
  }

  const floors = [...new Set(rows.map(r => r.floorLabel))];

  return {
    columns: READINESS_COLUMNS,
    rows,
    floors,
    summary: {
      idReadinessPct,
      matrixReadyPct,
      cellsDone,
      cellsPartial,
      cellsBlocked,
      cellsEmpty,
      cellsFilled,
      openDefectsCount: openDefects.length,
      overdueDefectsCount: overdueDefects.length,
      overdueDefects: overdueDefects.map(d => ({
        id: d.id,
        title: d.title,
        locationAxis: d.locationAxis,
        dueDate: d.dueDate ?? '',
      })),
      materialDeficit,
      blockers,
    },
  };
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const STATUS_MARK: Record<ReadinessCellStatus, string> = {
  done: '✓',
  partial: '•',
  blocked: '!',
  empty: '—',
};

/** Печатная сводка для планёрки: матрица, метрики, блокеры, подписи (A4 альбомная). */
export function buildReadinessPrintHtml(args: {
  projectName: string;
  board: ObjectReadinessBoard;
  dateLabel?: string;
}): string {
  const { board } = args;
  const s = board.summary;
  const dateLabel = args.dateLabel ?? new Date().toLocaleDateString('ru-RU');

  const matrixHead = `<tr><th>Оси / захватка · этаж</th>${board.columns.map(c => `<th>${esc(c.short)}</th>`).join('')}</tr>`;
  const matrixBody = board.rows.map(row => `<tr><td class="axis">${esc(row.axisLabel)}<br><span class="floor">${esc(row.floorLabel)}</span></td>${board.columns.map(col => {
    const cell = row.cells[col.id];
    return `<td class="${cell.status}">${STATUS_MARK[cell.status]}</td>`;
  }).join('')}</tr>`).join('');

  const blockersHtml = s.blockers.length > 0
    ? `<ol>${s.blockers.map(b => `<li>${esc(b.text)}</li>`).join('')}</ol>`
    : '<p><b>Блокеров нет — объект к сдаче по документам не заблокирован.</b></p>';

  const deficitsHtml = s.materialDeficit.length > 0
    ? `<table><thead><tr><th>Позиция ВОР</th><th>Наименование</th><th>Заказать</th><th>Поставка</th></tr></thead><tbody>${
      s.materialDeficit.map(m => `<tr><td>${esc(m.code)}</td><td>${esc(m.name)}</td><td>${esc(num(m.needToOrderQty, 1))} ${esc(m.unitLabel)}</td><td>${esc(m.supplyPackHint)}</td></tr>`).join('')
    }</tbody></table>`
    : '<p>Дефицита материалов по балансу М-29 нет.</p>';

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Готовность объекта — планёрка</title>
<style>
@page { size: A4 landscape; margin: 10mm; }
body { font-family: "Times New Roman", serif; font-size: 10pt; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 8px; }
h1 { font-size: 15pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10.5pt; color: #333; margin-bottom: 10px; }
h2 { font-size: 12pt; margin: 12px 0 6px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9.5pt; }
th, td { border: 1px solid #777; padding: 3px 5px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
table.matrix td, table.matrix th { text-align: center; }
table.matrix td.axis { text-align: left; font-weight: 600; white-space: nowrap; }
table.matrix .floor { font-weight: 400; font-size: 8pt; color: #555; }
td.done { background: #d1fae5; }
td.partial { background: #fef3c7; }
td.blocked { background: #fee2e2; }
td.empty { background: #f1f5f9; color: #94a3b8; }
.summary td:first-child { width: 55%; }
.legend { font-size: 8.5pt; color: #444; margin: 4px 0 10px; }
.legend i { display: inline-block; width: 10px; height: 10px; border: 1px solid #999; margin: 0 3px 0 8px; vertical-align: -1px; }
.sign { display: flex; justify-content: space-between; margin-top: 18px; font-size: 10pt; }
.sign div { width: 46%; }
.line { border-bottom: 1px solid #333; height: 16px; margin-bottom: 3px; }
ol { margin: 4px 0 8px; padding-left: 20px; }
li { margin-bottom: 3px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · готовность объекта</span><span>${esc(dateLabel)}</span></div>
<h1>ГОТОВНОСТЬ ОБЪЕКТА · ПЛАНЁРКА</h1>
<div class="sub">${esc(args.projectName)}</div>

<h2>Сводка</h2>
<table class="summary">
<tr><td>Готовность исполнительной документации</td><td><b>${s.idReadinessPct}%</b></td></tr>
<tr><td>Готовых ячеек матрицы</td><td>${s.cellsDone} из ${s.cellsFilled} (${s.matrixReadyPct}%)</td></tr>
<tr><td>Ячейки: готово / в работе / блокирует / нет данных</td><td>${s.cellsDone} / ${s.cellsPartial} / ${s.cellsBlocked} / ${s.cellsEmpty}</td></tr>
<tr><td>Открытые замечания</td><td>${s.openDefectsCount} (просрочено: ${s.overdueDefectsCount})</td></tr>
<tr><td>Позиции с дефицитом материалов</td><td>${s.materialDeficit.length}</td></tr>
</table>

<h2>Матрица «оси и этажи × виды работ»</h2>
<table class="matrix"><thead>${matrixHead}</thead><tbody>${matrixBody || '<tr><td colspan="10">Данных пока нет</td></tr>'}</tbody></table>
<div class="legend">Обозначения:<i style="background:#d1fae5"></i>готово<i style="background:#fef3c7"></i>в работе<i style="background:#fee2e2"></i>блокирует<i style="background:#f1f5f9"></i>нет данных</div>

<h2>Что блокирует сдачу (${s.blockers.length})</h2>
${blockersHtml}

<h2>Дефицит материалов (${s.materialDeficit.length})</h2>
${deficitsHtml}

<div class="sign">
  <div><div class="line"></div>Подготовил: ПТО / стройконтроль</div>
  <div><div class="line"></div>Провёл планёрку: руководитель проекта</div>
</div>
</body></html>`;
}
