import { ANCHOR_BOLT_SPECS } from '../structural/anchorsAndPunching';
import { FRICTION_BOLT_CLASSES } from '../structural/loadsAndElements';
import { MASONRY_ANCHOR_STEELS } from '../structural/masonryAnchors';
import { SEISMIC_BUILDINGS, SEISMIC_POINT_COEFFICIENTS, SEISMIC_SOILS, SEISMIC_VERTICAL_FACTOR } from '../structural/seismicSp14';
import { BUILDING_FIRE_DEGREE_REQUIREMENTS } from '../structural/fireResistance';
import { SITE_TOLERANCES_GUIDE, type SiteToleranceRule } from '../field/tolerancesGuide';

// =========================================================================
// 1. СОРТАМЕНТ ЖБИ
// =========================================================================

export interface JbiAssortmentItem {
  id: string;
  group: 'slab' | 'pile' | 'ring';
  groupLabel: string;
  mark: string;
  standard: string;
  sizeLabel: string;
  massT: number;
  note?: string;
}

export const JBI_GROUP_LABELS: Record<JbiAssortmentItem['group'], string> = {
  slab: 'Плиты перекрытия',
  pile: 'Сваи забивные',
  ring: 'Кольца колодцев',
};

function slabItem(mark: string, lengthMm: number, widthMm: number, heightMm = 220): JbiAssortmentItem {
  const massT = Number((0.56 * lengthMm * widthMm * heightMm * 2.5 / 1e9).toFixed(2));
  return {
    id: `slab-${mark.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-')}`,
    group: 'slab',
    groupLabel: JBI_GROUP_LABELS.slab,
    mark,
    standard: 'ГОСТ 9561-2016',
    sizeLabel: `${lengthMm} × ${widthMm} × ${heightMm} мм`,
    massT,
    note: 'Многопустотная, масса ориентировочно по геометрии сечения',
  };
}

function pileItem(mark: string, lengthMm: number, sectionMm = 300): JbiAssortmentItem {
  const massT = Number((lengthMm * sectionMm * sectionMm * 2.5 / 1e9).toFixed(2));
  return {
    id: `pile-${mark.toLowerCase().replace(/[^a-zа-я0-9]+/gi, '-')}`,
    group: 'pile',
    groupLabel: JBI_GROUP_LABELS.pile,
    mark,
    standard: 'ГОСТ 19804-2012',
    sizeLabel: `${lengthMm} × ${sectionMm} × ${sectionMm} мм`,
    massT,
    note: 'Свая квадратная, масса ориентировочно по геометрии',
  };
}

const EXTRA_JBI_ITEMS: readonly JbiAssortmentItem[] = [
  slabItem('ПК 24-10-8', 2380, 990),
  slabItem('ПК 27-12-8', 2680, 1190),
  slabItem('ПК 30-12-8', 2980, 1190),
  slabItem('ПК 36-12-8', 3580, 1190),
  slabItem('ПК 42-12-8', 4180, 1190),
  slabItem('ПК 48-10-8', 4780, 990),
  slabItem('ПК 48-12-8', 4780, 1190),
  slabItem('ПК 60-10-8', 5980, 990),
  slabItem('ПК 63-12-8', 6280, 1190),
  slabItem('ПК 63-15-8', 6280, 1490),
  slabItem('ПК 72-12-8', 7180, 1190),
  slabItem('ПК 72-15-8', 7180, 1490),
  pileItem('С 5.30-3', 5000),
  pileItem('С 7.30-3', 7000),
  pileItem('С 9.30-3', 9000),
  pileItem('С 11.30-3', 11000),
];

/** Типовые ЖБИ: массы ориентировочные, уточняйте по серии/ГОСТ и паспорту изделия. */
export const JBI_ASSORTMENT: readonly JbiAssortmentItem[] = [
  { id: 'pk-30-10', group: 'slab', groupLabel: JBI_GROUP_LABELS.slab, mark: 'ПК 30-10-8', standard: 'ГОСТ 9561-2016', sizeLabel: '2980 × 990 × 220 мм', massT: 0.9, note: 'Многопустотная, масса ориентировочно' },
  { id: 'pk-36-10', group: 'slab', groupLabel: JBI_GROUP_LABELS.slab, mark: 'ПК 36-10-8', standard: 'ГОСТ 9561-2016', sizeLabel: '3580 × 990 × 220 мм', massT: 1.05, note: 'Многопустотная, масса ориентировочно' },
  { id: 'pk-42-10', group: 'slab', groupLabel: JBI_GROUP_LABELS.slab, mark: 'ПК 42-10-8', standard: 'ГОСТ 9561-2016', sizeLabel: '4180 × 990 × 220 мм', massT: 1.25, note: 'Многопустотная, масса ориентировочно' },
  { id: 'pk-60-12', group: 'slab', groupLabel: JBI_GROUP_LABELS.slab, mark: 'ПК 60-12-8', standard: 'ГОСТ 9561-2016', sizeLabel: '5980 × 1190 × 220 мм', massT: 2.2, note: 'Многопустотная, масса ориентировочно' },
  { id: 'pk-60-15', group: 'slab', groupLabel: JBI_GROUP_LABELS.slab, mark: 'ПК 60-15-8', standard: 'ГОСТ 9561-2016', sizeLabel: '5980 × 1490 × 220 мм', massT: 2.7, note: 'Многопустотная, масса ориентировочно' },
  { id: 's-3-30', group: 'pile', groupLabel: JBI_GROUP_LABELS.pile, mark: 'С 3.30-3', standard: 'ГОСТ 19804-2012', sizeLabel: '3000 × 300 × 300 мм', massT: 0.68, note: 'Свая квадратная, масса ориентировочно' },
  { id: 's-4-30', group: 'pile', groupLabel: JBI_GROUP_LABELS.pile, mark: 'С 4.30-3', standard: 'ГОСТ 19804-2012', sizeLabel: '4000 × 300 × 300 мм', massT: 0.9, note: 'Свая квадратная, масса ориентировочно' },
  { id: 's-6-30', group: 'pile', groupLabel: JBI_GROUP_LABELS.pile, mark: 'С 6.30-3', standard: 'ГОСТ 19804-2012', sizeLabel: '6000 × 300 × 300 мм', massT: 1.35, note: 'Свая квадратная, масса ориентировочно' },
  { id: 's-8-30', group: 'pile', groupLabel: JBI_GROUP_LABELS.pile, mark: 'С 8.30-3', standard: 'ГОСТ 19804-2012', sizeLabel: '8000 × 300 × 300 мм', massT: 1.8, note: 'Свая квадратная, масса ориентировочно' },
  { id: 's-10-30', group: 'pile', groupLabel: JBI_GROUP_LABELS.pile, mark: 'С 10.30-3', standard: 'ГОСТ 19804-2012', sizeLabel: '10000 × 300 × 300 мм', massT: 2.25, note: 'Свая квадратная, масса ориентировочно' },
  { id: 's-12-30', group: 'pile', groupLabel: JBI_GROUP_LABELS.pile, mark: 'С 12.30-3', standard: 'ГОСТ 19804-2012', sizeLabel: '12000 × 300 × 300 мм', massT: 2.7, note: 'Свая квадратная, масса ориентировочно' },
  { id: 'ks-10-6', group: 'ring', groupLabel: JBI_GROUP_LABELS.ring, mark: 'КС 10-6', standard: 'ГОСТ 8020-2016', sizeLabel: 'Ø 1160 × H 590 мм (внутр. Ø 1000)', massT: 0.38 },
  { id: 'ks-10-9', group: 'ring', groupLabel: JBI_GROUP_LABELS.ring, mark: 'КС 10-9', standard: 'ГОСТ 8020-2016', sizeLabel: 'Ø 1160 × H 890 мм (внутр. Ø 1000)', massT: 0.55 },
  { id: 'ks-15-6', group: 'ring', groupLabel: JBI_GROUP_LABELS.ring, mark: 'КС 15-6', standard: 'ГОСТ 8020-2016', sizeLabel: 'Ø 1680 × H 590 мм (внутр. Ø 1500)', massT: 0.68 },
  { id: 'ks-15-9', group: 'ring', groupLabel: JBI_GROUP_LABELS.ring, mark: 'КС 15-9', standard: 'ГОСТ 8020-2016', sizeLabel: 'Ø 1680 × H 890 мм (внутр. Ø 1500)', massT: 1.0 },
  ...EXTRA_JBI_ITEMS,
];

export const JBI_SOURCE_NOTE = 'Марки, габариты и массы — справочные ориентиры по ГОСТ 9561-2016, ГОСТ 19804-2012, ГОСТ 8020-2016; для рабочей документации принимайте по серии, ГОСТ и паспорту изделия.';

// =========================================================================
// 2. СОРТАМЕНТ ТРУБ
// =========================================================================

export type PipeFamily = 'steel-vgp' | 'steel-welded' | 'ppr' | 'pe';

export const PIPE_FAMILY_LABELS: Record<PipeFamily, string> = {
  'steel-vgp': 'Стальные ВГП (ГОСТ 3262-75)',
  'steel-welded': 'Стальные электросварные (ГОСТ 10704-91)',
  ppr: 'Полипропиленовые PN20',
  pe: 'Полиэтиленовые ПЭ100 SDR11',
};

export interface PipeAssortmentItem {
  id: string;
  family: PipeFamily;
  familyLabel: string;
  label: string;
  dn: number | null;
  outerMm: number;
  wallMm: number;
  innerMm: number;
  massKgPerM: number;
  standard: string;
}

/** Масса 1 м круглой трубы по геометрии сечения: m = π·(D − s)·s·ρ. */
export function roundPipeMassKgPerM(outerMm: number, wallMm: number, densityKgM3 = 7850): number {
  if (!Number.isFinite(outerMm) || !Number.isFinite(wallMm) || outerMm <= 0 || wallMm <= 0 || wallMm * 2 >= outerMm) {
    throw new RangeError('Некорректные наружный диаметр или толщина стенки трубы.');
  }
  const areaMm2 = Math.PI * (outerMm - wallMm) * wallMm;
  return areaMm2 * densityKgM3 * 1e-6;
}

function pipeItem(
  family: PipeFamily,
  standard: string,
  outerMm: number,
  wallMm: number,
  dn: number | null,
  densityKgM3: number,
): PipeAssortmentItem {
  const id = `${family}-${outerMm}x${wallMm}`;
  const label = dn !== null ? `Ду ${dn} · Ø ${outerMm}×${wallMm} мм` : `Ø ${outerMm}×${wallMm} мм`;
  return {
    id,
    family,
    familyLabel: PIPE_FAMILY_LABELS[family],
    label,
    dn,
    outerMm,
    wallMm,
    innerMm: outerMm - 2 * wallMm,
    massKgPerM: roundPipeMassKgPerM(outerMm, wallMm, densityKgM3),
    standard,
  };
}

const STEEL_VGP: ReadonlyArray<[number, number, number]> = [
  [15, 21.3, 2.8], [20, 26.8, 2.8], [25, 33.5, 3.2], [32, 42.3, 3.2],
  [40, 48.0, 3.5], [50, 60.0, 3.5], [65, 75.5, 4.0], [80, 88.5, 4.0], [100, 114.0, 4.5],
];
const STEEL_WELDED: ReadonlyArray<[number, number]> = [
  [57, 3.0], [76, 3.0], [89, 3.5], [108, 4.0], [133, 4.0], [159, 4.5], [219, 6.0], [273, 7.0], [325, 8.0], [426, 10.0],
];
const PPR_PN20: ReadonlyArray<[number, number]> = [
  [20, 3.4], [25, 4.2], [32, 5.4], [40, 6.7], [50, 8.3], [63, 10.5], [75, 12.5], [90, 15.0], [110, 18.4],
];
const PE100_SDR11: ReadonlyArray<[number, number]> = [
  [20, 2.0], [25, 2.3], [32, 3.0], [40, 3.7], [50, 4.6], [63, 5.8], [75, 6.8], [90, 8.2], [110, 10.0], [160, 14.6], [225, 20.5], [315, 28.6],
];

export const PIPE_ASSORTMENT: readonly PipeAssortmentItem[] = [
  ...STEEL_VGP.map(([dn, d, s]) => pipeItem('steel-vgp', 'ГОСТ 3262-75', d, s, dn, 7850)),
  ...STEEL_WELDED.map(([d, s]) => pipeItem('steel-welded', 'ГОСТ 10704-91', d, s, null, 7850)),
  ...PPR_PN20.map(([d, s]) => pipeItem('ppr', 'PN20 (SDR6)', d, s, d, 950)),
  ...PE100_SDR11.map(([d, s]) => pipeItem('pe', 'ПЭ100 SDR11', d, s, d, 960)),
];

export const PIPE_SOURCE_NOTE = 'Масса 1 м вычислена по геометрии сечения: m = π·(D − s)·s·ρ (сталь 7850, ППР 950, ПЭ 960 кг/м³). Сортамент и толщины стенок уточняйте по ГОСТ/ТУ и паспорту трубы.';

// =========================================================================
// 3. СОРТАМЕНТ ВОЗДУХОВОДОВ
// =========================================================================

export const ROUND_DUCT_DIAMETERS_MM: readonly number[] = [100, 125, 150, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1120, 1250];

export const RECT_DUCT_SIZES_MM: ReadonlyArray<{ widthMm: number; heightMm: number }> = [
  { widthMm: 100, heightMm: 100 }, { widthMm: 150, heightMm: 100 }, { widthMm: 200, heightMm: 100 },
  { widthMm: 200, heightMm: 150 }, { widthMm: 250, heightMm: 150 }, { widthMm: 300, heightMm: 150 },
  { widthMm: 300, heightMm: 200 }, { widthMm: 400, heightMm: 200 }, { widthMm: 400, heightMm: 300 },
  { widthMm: 500, heightMm: 300 }, { widthMm: 500, heightMm: 400 }, { widthMm: 600, heightMm: 300 },
  { widthMm: 600, heightMm: 400 }, { widthMm: 800, heightMm: 500 }, { widthMm: 1000, heightMm: 500 },
];

export const ductRoundAreaM2 = (diameterMm: number): number => Math.PI * (diameterMm / 2000) ** 2;
export const ductRectAreaM2 = (widthMm: number, heightMm: number): number => (widthMm / 1000) * (heightMm / 1000);
export const ductRectPerimeterM = (widthMm: number, heightMm: number): number => 2 * ((widthMm + heightMm) / 1000);
/** Расход воздуха при заданной скорости: L = 3600·A·v, м³/ч. */
export const ductFlowM3PerHour = (areaM2: number, velocityMS: number): number => 3600 * areaM2 * velocityMS;
/** Скорость воздуха в сечении: v = L/(3600·A), м/с. */
export const ductVelocityMS = (areaM2: number, flowM3PerHour: number): number => areaM2 > 0 ? flowM3PerHour / (3600 * areaM2) : 0;

export const DUCT_SOURCE_NOTE = 'Сортамент круглых и прямоугольных воздуховодов — типовой ряд по СП 60.13330 и практике проектирования; расход L = 3600·A·v. Уточняйте по проекту и ГОСТ на воздуховоды.';

// =========================================================================
// 4. КРЕПЁЖ
// =========================================================================

export interface FastenerRow {
  id: string;
  group: 'anchor' | 'bolt' | 'masonry-anchor';
  groupLabel: string;
  mark: string;
  standard: string;
  diameterMm: number | null;
  areaMm2: number | null;
  strengthA: string;
  strengthB: string;
  note: string;
}

const BOLT_STRESS_AREA: ReadonlyArray<[string, number, number]> = [
  ['М6', 6, 20.1], ['М8', 8, 36.6], ['М10', 10, 58.0], ['М12', 12, 84.3],
  ['М14', 14, 115], ['М16', 16, 157], ['М18', 18, 192], ['М20', 20, 245],
  ['М22', 22, 303], ['М24', 24, 353], ['М27', 27, 459], ['М30', 30, 561],
  ['М33', 33, 694], ['М36', 36, 817], ['М42', 42, 1120], ['М48', 48, 1470],
];

export const FASTENER_ROWS: readonly FastenerRow[] = [
  ...ANCHOR_BOLT_SPECS.map(spec => ({
    id: `anchor-${spec.id}`,
    group: 'anchor' as const,
    groupLabel: 'Фундаментные и химические анкеры',
    mark: spec.label,
    standard: spec.kind === 'gost-24379' ? 'ГОСТ 24379.1' : 'Химический анкер (ETA)',
    diameterMm: spec.diameterMm,
    areaMm2: spec.stressAreaMm2,
    strengthA: `R_ba = ${spec.rbaMPa} МПа`,
    strengthB: `R_bs = ${spec.rbsMPa} МПа`,
    note: spec.kind === 'gost-24379' ? 'Растяжение / срез по металлу болта' : 'Шпилька класса 8.8, прочность по стали',
  })),
  ...BOLT_STRESS_AREA.map(([mark, diameterMm, areaMm2]) => ({
    id: `bolt-${mark}`,
    group: 'bolt' as const,
    groupLabel: 'Болты по резьбе',
    mark,
    standard: 'ГОСТ Р ИСО 898-1',
    diameterMm,
    areaMm2,
    strengthA: 'R_bun: 8.8 — 800 МПа; 10.9 — 1100 МПа',
    strengthB: 'R_bt: 8.8 — 432 МПа; 10.9 — 770 МПа (фрикц. соединение)',
    note: `${FRICTION_BOLT_CLASSES['8.8'].label} / ${FRICTION_BOLT_CLASSES['10.9'].label}: площадь A_bn по резьбе`,
  })),
  ...Object.entries(MASONRY_ANCHOR_STEELS).map(([id, steel]) => ({
    id: `masonry-${id}`,
    group: 'masonry-anchor' as const,
    groupLabel: 'Анкеры в кладку (сталь)',
    mark: steel.label,
    standard: 'СП 15.13330, паспорт анкера',
    diameterMm: null,
    areaMm2: null,
    strengthA: `R_ba = ${steel.rbaMPa} МПа`,
    strengthB: `R_bs = ${steel.rbsMPa} МПа`,
    note: 'Предельные усилия по стали анкера; кладка — по паспорту и ETA',
  })),
];

export const FASTENER_SOURCE_NOTE = 'Площади сечения по резьбе и расчётные сопротивления — справочные по ГОСТ Р ИСО 898-1, ГОСТ 24379.1, СП 16.13330 и СП 15.13330; для проекта принимайте по паспорту и сертификату крепежа.';

// =========================================================================
// 5. ТАБЛИЧНЫЕ КОЭФФИЦИЕНТЫ
// =========================================================================

export interface ReferenceCoefficientRow {
  id: string;
  label: string;
  symbol: string;
  value: string;
  clause: string;
}

export interface ReferenceCoefficientGroup {
  id: string;
  title: string;
  norm: string;
  note?: string;
  rows: ReferenceCoefficientRow[];
}

export const REFERENCE_COEFFICIENT_GROUPS: readonly ReferenceCoefficientGroup[] = [
  {
    id: 'loads',
    title: 'Нагрузки и воздействия',
    norm: 'СП 20.13330.2016',
    rows: [
      { id: 'gf-perm', label: 'Коэффициент надёжности по нагрузке для постоянных нагрузок', symbol: 'γ_f', value: '1,1 — неблагоприятное действие; 0,9 — благоприятное', clause: 'СП 20.13330.2016, разд. 7' },
      { id: 'gf-var', label: 'Коэффициент надёжности для временных нагрузок', symbol: 'γ_f', value: '1,2 (кроме снега, ветра, температурных)', clause: 'СП 20.13330.2016, разд. 7' },
      { id: 'gf-snow', label: 'Коэффициент надёжности по снеговой нагрузке', symbol: 'γ_f', value: '1,4', clause: 'СП 20.13330.2016 п. 10.12' },
      { id: 'gf-wind', label: 'Коэффициент надёжности по ветровой нагрузке', symbol: 'γ_f', value: '1,4', clause: 'СП 20.13330.2016, разд. 11' },
      { id: 'mu-snow', label: 'Коэффициент формы снегового покрова μ для одно- и двускатной кровли', symbol: 'μ', value: '1,0 при уклоне ≤ 30°; 0,5 при 45°; 0 при ≥ 60° (линейно между)', clause: 'СП 20.13330.2016, прил. Б, схема Б.1' },
      { id: 'gamma-n', label: 'Коэффициент надёжности по уровню ответственности сооружения', symbol: 'γ_n', value: '1,0 — нормальный уровень; 1,1 — повышенный; 0,9 — пониженный', clause: 'ГОСТ 27751-2014' },
    ],
  },
  {
    id: 'steel-bolts',
    title: 'Болты и сварка стальных конструкций',
    norm: 'СП 16.13330.2017',
    rows: [
      { id: 'gamma-c', label: 'Коэффициент условий работы конструкции (общий случай)', symbol: 'γ_c', value: '1,0 (по табл. 1 — иное для отдельных конструкций)', clause: 'СП 16.13330.2017, табл. 1' },
      { id: 'rbun-88', label: 'Нормативное сопротивление болтов класса 8.8 растяжению', symbol: 'R_bun', value: `${FRICTION_BOLT_CLASSES['8.8'].rbunMPa} МПа`, clause: 'ГОСТ Р ИСО 898-1' },
      { id: 'rbun-109', label: 'Нормативное сопротивление болтов класса 10.9 растяжению', symbol: 'R_bun', value: `${FRICTION_BOLT_CLASSES['10.9'].rbunMPa} МПа`, clause: 'ГОСТ Р ИСО 898-1' },
      { id: 'rbt-88', label: 'Расчётное сопротивление болтов класса 8.8 растяжению (фрикционное соединение)', symbol: 'R_bt', value: `${FRICTION_BOLT_CLASSES['8.8'].rbtDefaultMPa} МПа`, clause: 'СП 16.13330.2017, разд. 14' },
      { id: 'rbt-109', label: 'Расчётное сопротивление болтов класса 10.9 растяжению (фрикционное соединение)', symbol: 'R_bt', value: `${FRICTION_BOLT_CLASSES['10.9'].rbtDefaultMPa} МПа`, clause: 'СП 16.13330.2017, разд. 14' },
    ],
  },
  {
    id: 'seismic',
    title: 'Сейсмические нагрузки',
    norm: 'СП 14.13330.2018',
    rows: [
      ...Object.entries(SEISMIC_POINT_COEFFICIENTS).map(([points, k]) => ({
        id: `seismic-k-${points}`,
        label: `Коэффициент сейсмичности K для ${points} баллов`,
        symbol: 'K',
        value: `${Number(k).toLocaleString('ru-RU', { minimumFractionDigits: 2 })} (a ≈ ${(Number(k) * 9.81).toFixed(2)} м/с²)`,
        clause: 'СП 14.13330.2018, табл. 5.1',
      })),
      ...Object.entries(SEISMIC_SOILS).map(([cat, soil]) => ({
        id: `seismic-s-${cat}`,
        label: `Коэффициент грунтовых условий S — грунт ${cat} категории`,
        symbol: 'S',
        value: `${soil.coefficientS.toLocaleString('ru-RU', { minimumFractionDigits: 1 })}`,
        clause: 'СП 14.13330.2018, табл. 5.2',
      })),
      ...Object.entries(SEISMIC_BUILDINGS).map(([id, b]) => ({
        id: `seismic-kpsi-${id}`,
        label: `Коэффициент типа здания K_ψ — ${b.label.toLowerCase()}`,
        symbol: 'K_ψ',
        value: `${b.kPsi.toLocaleString('ru-RU', { minimumFractionDigits: 1 })}`,
        clause: 'СП 14.13330.2018, табл. 5.3',
      })),
      { id: 'seismic-vert', label: 'Доля вертикальной сейсмической нагрузки от горизонтальной (принято)', symbol: 'k_v', value: `${SEISMIC_VERTICAL_FACTOR.toLocaleString('ru-RU', { minimumFractionDigits: 1 })}`, clause: 'СП 14.13330.2018 (оценочно)' },
    ],
  },
  {
    id: 'foundations',
    title: 'Основания и сваи',
    norm: 'СП 24.13330.2021, СП 22.13330.2016',
    rows: [
      { id: 'pile-gamma-k', label: 'Коэффициент надёжности по грунту при определении несущей способности сваи', symbol: 'γ_k', value: '1,4 (по умолчанию в расчёте; уточняйте по п. 7.2)', clause: 'СП 24.13330.2021 п. 7.2' },
      { id: 'settle-beta', label: 'Коэффициент, учитывающий боковое расширение грунта (осадка послойным суммированием)', symbol: 'β', value: '0,8', clause: 'СП 22.13330.2016 п. 5.6.31' },
      { id: 'snow-note', label: 'Предельные осадки и крены', symbol: 's_u, i_u', value: 'по заданию на проектирование и прил. Д СП 22.13330.2016', clause: 'СП 22.13330.2016' },
    ],
  },
  {
    id: 'fire',
    title: 'Огнестойкость конструкций',
    norm: 'СП 2.13130.2020',
    rows: Object.entries(BUILDING_FIRE_DEGREE_REQUIREMENTS).map(([degree, req]) => ({
      id: `fire-${degree}`,
      label: `Требуемый предел — здание степени огнестойкости ${degree}`,
      symbol: 'R / REI',
      value: `несущие R${req.requiredMemberRMin} · перекрытия REI${req.requiredFloorRMin}`,
      clause: 'СП 2.13130.2020, табл. 21',
    })),
  },
  {
    id: 'thermal',
    title: 'Теплотехника ограждающих конструкций',
    norm: 'СП 50.13330.2024',
    rows: [
      { id: 'alpha-in', label: 'Коэффициент теплоотдачи внутренней поверхности', symbol: 'α_в', value: '8,7 Вт/(м²·°C)', clause: 'СП 50.13330.2024, табл. 4' },
      { id: 'alpha-out-wall', label: 'Коэффициент теплоотдачи наружной поверхности — стены', symbol: 'α_н', value: '23 Вт/(м²·°C)', clause: 'СП 50.13330.2024, табл. 4' },
      { id: 'alpha-out-attic', label: 'Коэффициент теплоотдачи наружной поверхности — чердак', symbol: 'α_н', value: '12 Вт/(м²·°C)', clause: 'СП 50.13330.2024, табл. 4' },
      { id: 'alpha-out-basement', label: 'Коэффициент теплоотдачи наружной поверхности — подвал', symbol: 'α_н', value: '6 Вт/(м²·°C)', clause: 'СП 50.13330.2024, табл. 4' },
      { id: 'coat-min', label: 'Минимальный коэффициент теплопередачи неоднородности r (принято от 0,63)', symbol: 'r', value: '≥ 0,63 (по умолчанию)', clause: 'СП 50.13330.2024 п. 5.2' },
    ],
  },
  {
    id: 'mounting',
    title: 'Монтажные петли и динамика',
    norm: 'СП 63.13330.2018, серия 1.141-1',
    rows: [
      { id: 'pocket-dyn', label: 'Коэффициент динамичности при подъёме монтажных петель (принято)', symbol: 'k_д', value: '1,4', clause: 'Серия 1.141-1 (принято в расчёте петель)' },
      { id: 'lift-factor', label: 'Коэффициент запаса при перегрузке (краны, стропы)', symbol: 'k_з', value: '≥ 1,2 по проекту ППР', clause: 'ПБ 10-382-00 / ППР' },
    ],
  },
];

// =========================================================================
// 6. ДОПУСКИ
// =========================================================================

export const TOLERANCE_TOPIC_LABELS: Record<SiteToleranceRule['topic'], string> = {
  geodesy: 'Геодезия и выверка',
  concrete: 'Бетонные работы',
  rebar: 'Армирование',
  welding: 'Сварка и металл',
  masonry: 'Кладка',
};

export const REFERENCE_TOLERANCES = SITE_TOLERANCES_GUIDE;
export const TOLERANCE_SOURCE_NOTE = 'Допуски приведены по СП 70.13330, СП 63.13330, СП 15.13330, СП 126.13330 и ГОСТ; уточняйте по рабочей документации и проекту производства работ.';
