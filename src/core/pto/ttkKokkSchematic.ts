import type { KokkStage, TtkSchematicKind, TtkTemplate } from './ttkKokk';

/**
 * Схема контроля качества КОКК/ТТК: пиктограмма вида работ с пронумерованными
 * выносками плюс полная легенда контрольных точек (параметр, допуск, стадия).
 * Схема самодостаточна: её можно показать на экране, вставить в печатную форму
 * и выгрузить вместе с картой контроля.
 */

const STAGE_COLOR: Record<KokkStage, string> = {
  incoming: '#38bdf8',
  operational: '#fbbf24',
  acceptance: '#34d399',
};

const STAGE_SHORT: Record<KokkStage, string> = {
  incoming: 'Вх',
  operational: 'Оп',
  acceptance: 'Пр',
};

export const TTK_STAGE_SHORT_LABELS: Record<KokkStage, string> = {
  incoming: 'Вх — входной контроль',
  operational: 'Оп — операционный контроль',
  acceptance: 'Пр — приёмочный контроль',
};

interface TtkSketch {
  caption: string;
  art: string;
  anchors: ReadonlyArray<{ x: number; y: number }>;
}

const FALLBACK_ANCHORS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 60, y: 138 }, { x: 100, y: 138 }, { x: 140, y: 138 },
  { x: 220, y: 138 }, { x: 260, y: 138 }, { x: 300, y: 138 },
];

/** Пиктограммы по видам работ: у каждого вида своя схема и свои места выносок. */
const TTK_SKETCHES: Record<TtkSchematicKind, TtkSketch> = {
  excavation: {
    caption: 'Котлован: откосы, дно, уплотнение',
    art: [
      '<line x1="14" y1="46" x2="346" y2="46" stroke="#64748b" stroke-width="2"/>',
      '<polyline points="40,46 96,128 264,128 320,46" fill="none" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="96" y1="128" x2="264" y2="128" stroke="#facc15" stroke-width="3"/>',
      '<line x1="40" y1="46" x2="88" y2="46" stroke="#ef4444" stroke-width="2" stroke-dasharray="5 3"/>',
      '<text x="58" y="90" font-size="9.5" fill="#7dd3fc">1:m</text>',
      '<text x="292" y="38" font-size="9.5" fill="#fca5a5">≥1.5 м</text>',
      '<text x="180" y="143" text-anchor="middle" font-size="9.5" fill="#fde68a">дно котлована</text>',
    ].join(''),
    anchors: [{ x: 122, y: 104 }, { x: 180, y: 124 }, { x: 292, y: 60 }, { x: 60, y: 58 }, { x: 240, y: 92 }, { x: 180, y: 70 }],
  },
  'piles-base': {
    caption: 'Сваи и ростверк: ось, вертикаль, оголовок',
    art: [
      '<rect x="10" y="54" width="340" height="86" fill="#1e293b"/>',
      '<rect x="10" y="44" width="340" height="12" fill="#334155" stroke="#64748b"/>',
      '<rect x="164" y="56" width="32" height="84" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="100" y="30" width="160" height="18" fill="#334155" stroke="#94a3b8"/>',
      '<line x1="180" y1="22" x2="180" y2="146" stroke="#facc15" stroke-dasharray="4 4"/>',
      '<text x="206" y="42" font-size="9.5" fill="#cbd5e1">ростверк</text>',
      '<text x="206" y="78" font-size="9.5" fill="#7dd3fc">свая</text>',
    ].join(''),
    anchors: [{ x: 150, y: 70 }, { x: 210, y: 100 }, { x: 180, y: 134 }, { x: 124, y: 38 }, { x: 238, y: 38 }, { x: 180, y: 38 }],
  },
  waterproofing: {
    caption: 'Гидроизоляция: слои, нахлёсты, примыкания',
    art: [
      '<rect x="20" y="96" width="320" height="34" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="20" y="80" width="180" height="16" fill="#0284c7" fill-opacity="0.75" stroke="#38bdf8"/>',
      '<rect x="150" y="64" width="190" height="16" fill="#10b981" fill-opacity="0.6" stroke="#4ade80"/>',
      '<line x1="160" y1="58" x2="160" y2="86" stroke="#facc15" stroke-dasharray="3 3"/>',
      '<text x="180" y="110" text-anchor="middle" font-size="9.5" fill="#cbd5e1">основание</text>',
      '<text x="212" y="56" font-size="9.5" fill="#fde68a">нахлёст</text>',
    ].join(''),
    anchors: [{ x: 70, y: 88 }, { x: 160, y: 72 }, { x: 270, y: 72 }, { x: 70, y: 46 }, { x: 320, y: 92 }, { x: 40, y: 112 }],
  },
  formwork: {
    caption: 'Опалубка: щиты, стяжки, подкосы',
    art: [
      '<rect x="60" y="44" width="18" height="96" fill="#64748b" stroke="#cbd5e1"/>',
      '<rect x="282" y="44" width="18" height="96" fill="#64748b" stroke="#cbd5e1"/>',
      '<rect x="78" y="84" width="204" height="34" fill="#1e3a5f" fill-opacity="0.5"/>',
      '<line x1="78" y1="66" x2="282" y2="66" stroke="#f97316" stroke-width="2.5"/>',
      '<line x1="78" y1="118" x2="282" y2="118" stroke="#f97316" stroke-width="2.5"/>',
      '<line x1="26" y1="140" x2="60" y2="62" stroke="#94a3b8"/>',
      '<line x1="334" y1="140" x2="300" y2="62" stroke="#94a3b8"/>',
      '<text x="180" y="104" text-anchor="middle" font-size="9.5" fill="#cbd5e1">бетон</text>',
    ].join(''),
    anchors: [{ x: 180, y: 66 }, { x: 180, y: 118 }, { x: 48, y: 106 }, { x: 314, y: 106 }, { x: 98, y: 142 }, { x: 262, y: 142 }],
  },
  'rebar-monolith': {
    caption: 'Армирование: сетки, защитный слой, фиксаторы',
    art: [
      '<rect x="40" y="58" width="280" height="74" fill="#1e293b" stroke="#94a3b8" stroke-width="2"/>',
      '<line x1="56" y1="74" x2="304" y2="74" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="56" y1="116" x2="304" y2="116" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="90" y1="74" x2="90" y2="116" stroke="#38bdf8" stroke-opacity="0.55"/>',
      '<line x1="140" y1="74" x2="140" y2="116" stroke="#38bdf8" stroke-opacity="0.55"/>',
      '<line x1="220" y1="74" x2="220" y2="116" stroke="#38bdf8" stroke-opacity="0.55"/>',
      '<line x1="270" y1="74" x2="270" y2="116" stroke="#38bdf8" stroke-opacity="0.55"/>',
      '<circle cx="76" cy="124" r="4" fill="#10b981"/><circle cx="284" cy="124" r="4" fill="#10b981"/>',
      '<text x="180" y="100" text-anchor="middle" font-size="9.5" fill="#facc15">сетка ↑ ↓ · защитный слой</text>',
    ].join(''),
    anchors: [{ x: 96, y: 60 }, { x: 180, y: 66 }, { x: 264, y: 60 }, { x: 76, y: 128 }, { x: 284, y: 128 }, { x: 180, y: 128 }],
  },
  'concreting-curing': {
    caption: 'Бетонирование: слои, виброуплотнение, уход',
    art: [
      '<rect x="70" y="72" width="220" height="64" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="70" y="72" width="220" height="20" fill="#64748b"/>',
      '<polyline points="20,40 112,40 150,80" fill="none" stroke="#f97316" stroke-width="3"/>',
      '<line x1="214" y1="42" x2="214" y2="92" stroke="#38bdf8" stroke-width="3"/>',
      '<circle cx="214" cy="42" r="6" fill="#38bdf8"/>',
      '<path d="M80,142 q40,-10 80,0 t80,0 t40,0" fill="none" stroke="#4ade80" stroke-width="2"/>',
      '<text x="180" y="104" text-anchor="middle" font-size="9.5" fill="#cbd5e1">укладка слоями ≤ 0,5 м</text>',
    ].join(''),
    anchors: [{ x: 100, y: 62 }, { x: 214, y: 62 }, { x: 270, y: 96 }, { x: 120, y: 110 }, { x: 180, y: 136 }, { x: 44, y: 40 }],
  },
  'precast-joints': {
    caption: 'Сборные ЖБ: опирание, шов, замоноличивание',
    art: [
      '<rect x="28" y="62" width="122" height="68" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="210" y="62" width="122" height="68" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="150" y="98" width="60" height="32" fill="#64748b" stroke="#94a3b8"/>',
      '<line x1="180" y1="28" x2="180" y2="62" stroke="#f97316" stroke-width="2"/>',
      '<circle cx="180" cy="28" r="4" fill="#f97316"/>',
      '<text x="180" y="120" text-anchor="middle" font-size="9.5" fill="#fde68a">шов</text>',
    ].join(''),
    anchors: [{ x: 180, y: 100 }, { x: 118, y: 96 }, { x: 242, y: 96 }, { x: 60, y: 76 }, { x: 300, y: 76 }, { x: 180, y: 140 }],
  },
  'steel-erection': {
    caption: 'Монтаж МК: база, колонна, ригель, связи, вертикаль',
    art: [
      '<rect x="60" y="128" width="240" height="14" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="164" y="34" width="32" height="94" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="180" y1="26" x2="180" y2="146" stroke="#facc15" stroke-dasharray="4 4"/>',
      '<line x1="180" y1="48" x2="310" y2="48" stroke="#f97316" stroke-width="3"/>',
      '<line x1="196" y1="94" x2="290" y2="130" stroke="#94a3b8" stroke-dasharray="5 3"/>',
      '<circle cx="164" cy="138" r="4" fill="#facc15"/><circle cx="196" cy="138" r="4" fill="#facc15"/>',
      '<text x="232" y="40" text-anchor="middle" font-size="9.5" fill="#fde68a">ригель</text>',
    ].join(''),
    anchors: [{ x: 146, y: 60 }, { x: 214, y: 74 }, { x: 268, y: 56 }, { x: 180, y: 142 }, { x: 246, y: 112 }, { x: 180, y: 90 }],
  },
  'welding-akz': {
    caption: 'Сварка и АКЗ: катет шва, ВИК/УЗК, окраска',
    art: [
      '<rect x="52" y="40" width="26" height="100" fill="#475569" stroke="#cbd5e1"/>',
      '<rect x="78" y="102" width="196" height="32" fill="#475569" stroke="#cbd5e1"/>',
      '<polygon points="78,102 78,78 102,102" fill="#f97316"/>',
      '<text x="112" y="92" font-size="9.5" fill="#fde68a">шов k_f</text>',
      '<rect x="280" y="100" width="48" height="22" rx="4" fill="#10b981" fill-opacity="0.5" stroke="#4ade80"/>',
      '<text x="304" y="134" text-anchor="middle" font-size="9.5" fill="#86efac">АКЗ</text>',
    ].join(''),
    anchors: [{ x: 90, y: 70 }, { x: 140, y: 118 }, { x: 240, y: 118 }, { x: 304, y: 84 }, { x: 66, y: 56 }, { x: 180, y: 62 }],
  },
  masonry: {
    caption: 'Кладка: швы, перевязка, армирование',
    art: [
      '<rect x="40" y="58" width="280" height="80" fill="#3f2f2a" stroke="#94a3b8"/>',
      '<line x1="40" y1="84" x2="320" y2="84" stroke="#cbd5e1"/>',
      '<line x1="40" y1="110" x2="320" y2="110" stroke="#cbd5e1"/>',
      '<line x1="92" y1="58" x2="92" y2="84" stroke="#cbd5e1"/><line x1="184" y1="58" x2="184" y2="84" stroke="#cbd5e1"/><line x1="276" y1="58" x2="276" y2="84" stroke="#cbd5e1"/>',
      '<line x1="138" y1="84" x2="138" y2="110" stroke="#cbd5e1"/><line x1="230" y1="84" x2="230" y2="110" stroke="#cbd5e1"/>',
      '<line x1="92" y1="110" x2="92" y2="138" stroke="#cbd5e1"/><line x1="184" y1="110" x2="184" y2="138" stroke="#cbd5e1"/><line x1="276" y1="110" x2="276" y2="138" stroke="#cbd5e1"/>',
      '<line x1="40" y1="71" x2="320" y2="71" stroke="#f97316" stroke-dasharray="4 3"/>',
    ].join(''),
    anchors: [{ x: 66, y: 72 }, { x: 180, y: 97 }, { x: 300, y: 97 }, { x: 66, y: 124 }, { x: 300, y: 124 }, { x: 180, y: 50 }],
  },
  'facade-thermal': {
    caption: 'Фасад: утеплитель, дюбели, армирование, окна',
    art: [
      '<rect x="30" y="42" width="110" height="100" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="140" y="42" width="54" height="100" fill="#f59e0b" fill-opacity="0.45" stroke="#fbbf24"/>',
      '<rect x="194" y="42" width="22" height="100" fill="#64748b" stroke="#94a3b8"/>',
      '<line x1="140" y1="70" x2="216" y2="70" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="140" y1="112" x2="216" y2="112" stroke="#38bdf8" stroke-width="2.5"/>',
      '<rect x="252" y="56" width="72" height="38" fill="none" stroke="#38bdf8"/>',
      '<text x="288" y="108" text-anchor="middle" font-size="9.5" fill="#7dd3fc">окно</text>',
    ].join(''),
    anchors: [{ x: 84, y: 92 }, { x: 166, y: 92 }, { x: 166, y: 70 }, { x: 204, y: 92 }, { x: 288, y: 56 }, { x: 288, y: 112 }],
  },
  roofing: {
    caption: 'Кровля: слои, уклон к воронкам, примыкания',
    art: [
      '<rect x="30" y="96" width="300" height="22" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="30" y="80" width="300" height="16" fill="#38bdf8" fill-opacity="0.4" stroke="#38bdf8"/>',
      '<rect x="30" y="56" width="300" height="24" fill="#f59e0b" fill-opacity="0.35" stroke="#fbbf24"/>',
      '<rect x="30" y="44" width="300" height="12" fill="#64748b" stroke="#94a3b8"/>',
      '<line x1="30" y1="38" x2="250" y2="38" stroke="#4ade80" stroke-width="2"/>',
      '<circle cx="300" cy="38" r="9" fill="#1e3a5f" stroke="#38bdf8"/>',
      '<text x="300" y="132" text-anchor="middle" font-size="9.5" fill="#7dd3fc">воронка</text>',
    ].join(''),
    anchors: [{ x: 84, y: 52 }, { x: 84, y: 88 }, { x: 84, y: 108 }, { x: 180, y: 38 }, { x: 300, y: 38 }, { x: 316, y: 92 }],
  },
  'screed-finishing': {
    caption: 'Стяжка и отделка: толщина, рейка 2 м, вертикаль',
    art: [
      '<rect x="30" y="104" width="300" height="24" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="30" y="84" width="300" height="20" fill="#64748b" stroke="#94a3b8"/>',
      '<line x1="30" y1="68" x2="330" y2="68" stroke="#fbbf24" stroke-width="4"/>',
      '<line x1="80" y1="68" x2="280" y2="68" stroke="#f97316" stroke-width="1.5"/>',
      '<line x1="60" y1="58" x2="60" y2="78" stroke="#fbbf24"/><line x1="300" y1="58" x2="300" y2="78" stroke="#fbbf24"/>',
      '<text x="180" y="96" text-anchor="middle" font-size="9.5" fill="#cbd5e1">стяжка / штукатурка</text>',
    ].join(''),
    anchors: [{ x: 180, y: 68 }, { x: 60, y: 58 }, { x: 300, y: 58 }, { x: 90, y: 112 }, { x: 270, y: 112 }, { x: 180, y: 44 }],
  },
  'mep-testing': {
    caption: 'Инженерные сети: уклон, опрессовка, гильзы, муфты',
    art: [
      '<polyline points="30,112 120,112 160,72 280,72 320,98" fill="none" stroke="#38bdf8" stroke-width="4"/>',
      '<circle cx="200" cy="46" r="18" fill="none" stroke="#fbbf24" stroke-width="2.5"/>',
      '<line x1="200" y1="46" x2="212" y2="34" stroke="#fbbf24" stroke-width="2"/>',
      '<line x1="200" y1="64" x2="200" y2="72" stroke="#fbbf24" stroke-width="2.5"/>',
      '<rect x="18" y="104" width="14" height="16" fill="#64748b"/><rect x="316" y="90" width="14" height="16" fill="#64748b"/>',
      '<text x="200" y="94" text-anchor="middle" font-size="9.5" fill="#fde68a">опрессовка 1,5·P</text>',
    ].join(''),
    anchors: [{ x: 72, y: 100 }, { x: 200, y: 46 }, { x: 150, y: 88 }, { x: 244, y: 92 }, { x: 30, y: 92 }, { x: 320, y: 122 }],
  },
  landscaping: {
    caption: 'Благоустройство: слои основания, бордюр, уклон',
    art: [
      '<rect x="20" y="116" width="320" height="22" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="20" y="96" width="320" height="20" fill="#64748b" stroke="#94a3b8"/>',
      '<rect x="20" y="80" width="320" height="16" fill="#7c8794" stroke="#94a3b8"/>',
      '<rect x="20" y="58" width="40" height="38" fill="#3a4a5e" stroke="#cbd5e1"/>',
      '<line x1="60" y1="92" x2="300" y2="92" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="312" y="82" width="18" height="14" fill="#1e3a5f" stroke="#38bdf8"/>',
      '<text x="196" y="74" text-anchor="middle" font-size="9.5" fill="#7dd3fc">уклон к дождеприёмнику</text>',
    ].join(''),
    anchors: [{ x: 40, y: 74 }, { x: 100, y: 104 }, { x: 100, y: 126 }, { x: 180, y: 90 }, { x: 280, y: 90 }, { x: 320, y: 74 }],
  },
  'ground-heat': {
    caption: 'Тёплый пол: шаг трубы, опрессовка, датчик, слой',
    art: [
      '<rect x="30" y="100" width="300" height="24" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="30" y="84" width="300" height="16" fill="#f59e0b" fill-opacity="0.35" stroke="#fbbf24"/>',
      '<polyline points="40,72 70,72 70,60 100,60 100,72 130,72 130,60 160,60 160,72 190,72 190,60 220,60 220,72 250,72 250,60 280,60 280,72 320,72" fill="none" stroke="#f97316" stroke-width="2.4"/>',
      '<circle cx="180" cy="124" r="4" fill="#facc15"/>',
      '<text x="180" y="140" text-anchor="middle" font-size="9.5" fill="#cbd5e1">ЭППС · труба · стяжка</text>',
    ].join(''),
    anchors: [{ x: 70, y: 60 }, { x: 160, y: 60 }, { x: 250, y: 60 }, { x: 180, y: 124 }, { x: 60, y: 108 }, { x: 300, y: 108 }],
  },
  'tower-crane': {
    caption: 'Башенный кран: основание, вертикаль, зона, ОГП',
    art: [
      '<rect x="60" y="122" width="90" height="18" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="95" y="30" width="18" height="92" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="96" y1="40" x2="286" y2="40" stroke="#f97316" stroke-width="4"/>',
      '<line x1="104" y1="52" x2="176" y2="40" stroke="#94a3b8"/>',
      '<line x1="250" y1="40" x2="250" y2="86" stroke="#cbd5e1"/>',
      '<rect x="236" y="86" width="28" height="16" fill="#f97316"/>',
      '<path d="M40,140 a110,110 0 0 1 110,-104" fill="none" stroke="#ef4444" stroke-dasharray="5 4"/>',
    ].join(''),
    anchors: [{ x: 104, y: 136 }, { x: 104, y: 74 }, { x: 216, y: 40 }, { x: 250, y: 80 }, { x: 150, y: 130 }, { x: 288, y: 58 }],
  },
  'exterior-networks': {
    caption: 'Наружные сети: траншея, подушка, колодец, засыпка',
    art: [
      '<rect x="20" y="78" width="320" height="14" fill="#64748b" stroke="#94a3b8"/>',
      '<polyline points="50,92 80,132 280,132 310,92" fill="#1e293b" stroke="#94a3b8"/>',
      '<line x1="76" y1="118" x2="284" y2="118" stroke="#38bdf8" stroke-width="4"/>',
      '<rect x="160" y="94" width="40" height="40" fill="#1e3a5f" stroke="#facc15"/>',
      '<line x1="180" y1="94" x2="180" y2="134" stroke="#94a3b8" stroke-dasharray="3 3"/>',
      '<text x="180" y="72" text-anchor="middle" font-size="9.5" fill="#cbd5e1">обратная засыпка слоями</text>',
    ].join(''),
    anchors: [{ x: 92, y: 112 }, { x: 180, y: 114 }, { x: 180, y: 140 }, { x: 260, y: 118 }, { x: 60, y: 100 }, { x: 300, y: 100 }],
  },
  'bored-piles': {
    caption: 'Буронабивная свая: скважина, каркас, ВПТ, забой',
    art: [
      '<rect x="20" y="34" width="320" height="16" fill="#64748b" stroke="#94a3b8"/>',
      '<rect x="156" y="50" width="48" height="96" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="168" y="56" width="24" height="76" fill="none" stroke="#facc15" stroke-dasharray="4 3"/>',
      '<line x1="180" y1="26" x2="180" y2="146" stroke="#f97316" stroke-dasharray="3 3"/>',
      '<rect x="20" y="132" width="320" height="14" fill="#334155" stroke="#94a3b8"/>',
      '<text x="230" y="86" font-size="9.5" fill="#7dd3fc">каркас / ВПТ</text>',
    ].join(''),
    anchors: [{ x: 144, y: 72 }, { x: 216, y: 72 }, { x: 180, y: 142 }, { x: 180, y: 26 }, { x: 144, y: 122 }, { x: 216, y: 122 }],
  },
  'pitched-roof': {
    caption: 'Скатная кровля: вентзазор, утепление, примыкания',
    art: [
      '<polyline points="24,126 180,42 336,126" fill="none" stroke="#f97316" stroke-width="3"/>',
      '<polyline points="44,126 180,58 316,126" fill="none" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="90" y="96" width="180" height="16" fill="#fde68a" stroke="#94a3b8"/>',
      '<line x1="90" y1="92" x2="270" y2="92" stroke="#4ade80" stroke-width="2"/>',
      '<line x1="180" y1="42" x2="180" y2="58" stroke="#cbd5e1"/>',
      '<text x="180" y="128" text-anchor="middle" font-size="9.5" fill="#fde68a">утеплитель + вентзазор ≥ 40 мм</text>',
    ].join(''),
    anchors: [{ x: 120, y: 106 }, { x: 180, y: 76 }, { x: 240, y: 106 }, { x: 90, y: 88 }, { x: 270, y: 88 }, { x: 180, y: 42 }],
  },
  'windows-doors': {
    caption: 'Окна и двери: проём, анкеры, монтажный шов',
    art: [
      '<rect x="70" y="26" width="220" height="104" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="84" y="40" width="86" height="76" fill="#0f1c2b" stroke="#7dd3fc"/>',
      '<rect x="190" y="40" width="86" height="76" fill="#0f1c2b" stroke="#7dd3fc"/>',
      '<line x1="180" y1="26" x2="180" y2="130" stroke="#f59e0b" stroke-width="3" stroke-dasharray="4 3"/>',
      '<circle cx="92" cy="44" r="4" fill="#f97316"/><circle cx="268" cy="44" r="4" fill="#f97316"/>',
      '<circle cx="92" cy="112" r="4" fill="#f97316"/><circle cx="268" cy="112" r="4" fill="#f97316"/>',
      '<text x="180" y="146" text-anchor="middle" font-size="9.5" fill="#fde68a">монтажный шов · анкеры</text>',
    ].join(''),
    anchors: [{ x: 180, y: 24 }, { x: 150, y: 60 }, { x: 240, y: 60 }, { x: 92, y: 112 }, { x: 268, y: 112 }, { x: 180, y: 132 }],
  },
  'drywall-partitions': {
    caption: 'Перегородка ГКЛ: каркас, стыки, зашивка',
    art: [
      '<rect x="60" y="24" width="240" height="108" fill="#1e293b" stroke="#64748b"/>',
      '<line x1="108" y1="24" x2="108" y2="132" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="156" y1="24" x2="156" y2="132" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="204" y1="24" x2="204" y2="132" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="252" y1="24" x2="252" y2="132" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="60" y1="48" x2="300" y2="48" stroke="#facc15" stroke-width="2"/>',
      '<line x1="60" y1="112" x2="300" y2="112" stroke="#facc15" stroke-width="2"/>',
      '<text x="180" y="146" text-anchor="middle" font-size="9.5" fill="#fde68a">стойки ≤ 600 мм · 2 слоя ГКЛ</text>',
    ].join(''),
    anchors: [{ x: 108, y: 48 }, { x: 204, y: 48 }, { x: 108, y: 112 }, { x: 252, y: 112 }, { x: 180, y: 80 }, { x: 300, y: 80 }],
  },
  'painting-finishing': {
    caption: 'Окраска и обои: грунт, шпаклёвка, слои',
    art: [
      '<rect x="40" y="96" width="280" height="30" fill="#334155" stroke="#94a3b8"/>',
      '<rect x="40" y="78" width="280" height="14" fill="#64748b" fill-opacity="0.8" stroke="#cbd5e1"/>',
      '<rect x="40" y="62" width="280" height="12" fill="#38bdf8" fill-opacity="0.55" stroke="#7dd3fc"/>',
      '<line x1="120" y1="34" x2="120" y2="132" stroke="#facc15" stroke-width="2" stroke-dasharray="4 3"/>',
      '<path d="M200,36 q-22,22 0,44" fill="none" stroke="#f97316" stroke-width="2.5"/>',
      '<text x="180" y="144" text-anchor="middle" font-size="9.5" fill="#fde68a">основание · грунт · шпаклёвка · окрас</text>',
    ].join(''),
    anchors: [{ x: 120, y: 62 }, { x: 180, y: 78 }, { x: 260, y: 96 }, { x: 120, y: 34 }, { x: 222, y: 58 }, { x: 80, y: 110 }],
  },
  'wet-zone-waterproofing': {
    caption: 'Мокрая зона: гидроизоляция, углы, пролив',
    art: [
      '<rect x="46" y="34" width="268" height="102" fill="#1e293b" stroke="#64748b"/>',
      '<rect x="60" y="96" width="240" height="28" fill="#334155" stroke="#94a3b8"/>',
      '<polyline points="60,96 60,54 120,54" fill="none" stroke="#10b981" stroke-width="3"/>',
      '<line x1="120" y1="54" x2="120" y2="96" stroke="#facc15" stroke-dasharray="3 3"/>',
      '<circle cx="80" cy="70" r="16" fill="none" stroke="#38bdf8" stroke-width="2" stroke-dasharray="3 2"/>',
      '<text x="254" y="70" text-anchor="middle" font-size="9.5" fill="#fde68a">борт ≥ 200 мм</text>',
      '<text x="180" y="146" text-anchor="middle" font-size="9.5" fill="#cbd5e1">пролив 24 ч без протечек</text>',
    ].join(''),
    anchors: [{ x: 80, y: 70 }, { x: 120, y: 54 }, { x: 180, y: 96 }, { x: 280, y: 96 }, { x: 180, y: 132 }, { x: 240, y: 54 }],
  },
  'ventilation-ducts': {
    caption: 'Вентиляция: воздуховод, подвесы, клапаны',
    art: [
      '<rect x="30" y="54" width="300" height="46" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="120" y1="54" x2="120" y2="100" stroke="#94a3b8" stroke-width="2"/>',
      '<line x1="220" y1="54" x2="220" y2="100" stroke="#94a3b8" stroke-width="2"/>',
      '<line x1="120" y1="30" x2="120" y2="54" stroke="#facc15" stroke-width="2.5"/>',
      '<line x1="220" y1="30" x2="220" y2="54" stroke="#facc15" stroke-width="2.5"/>',
      '<rect x="260" y="60" width="30" height="34" fill="#0f1c2b" stroke="#f97316" stroke-width="2"/>',
      '<path d="M40,120 q18,-10 36,0 t36,0 t36,0" fill="none" stroke="#4ade80" stroke-width="2"/>',
      '<text x="275" y="118" text-anchor="middle" font-size="9" fill="#fca5a5">клапан</text>',
    ].join(''),
    anchors: [{ x: 120, y: 32 }, { x: 220, y: 32 }, { x: 120, y: 77 }, { x: 275, y: 77 }, { x: 180, y: 120 }, { x: 60, y: 77 }],
  },
  'sheet-pile': {
    caption: 'Шпунт котлована: погружение, замки, распор',
    art: [
      '<rect x="20" y="104" width="320" height="30" fill="#334155" stroke="#64748b"/>',
      '<rect x="60" y="42" width="14" height="100" fill="#64748b" stroke="#cbd5e1"/>',
      '<rect x="104" y="42" width="14" height="100" fill="#64748b" stroke="#cbd5e1"/>',
      '<rect x="148" y="42" width="14" height="100" fill="#64748b" stroke="#cbd5e1"/>',
      '<line x1="60" y1="66" x2="300" y2="66" stroke="#f97316" stroke-width="3"/>',
      '<line x1="300" y1="66" x2="300" y2="104" stroke="#f97316" stroke-width="2" stroke-dasharray="4 3"/>',
      '<text x="220" y="52" font-size="9.5" fill="#fde68a">распорная система</text>',
      '<text x="180" y="146" text-anchor="middle" font-size="9.5" fill="#cbd5e1">замки герметичны · вертикаль ≤ 0.5%</text>',
    ].join(''),
    anchors: [{ x: 67, y: 60 }, { x: 111, y: 60 }, { x: 155, y: 60 }, { x: 300, y: 66 }, { x: 240, y: 104 }, { x: 240, y: 86 }],
  },
  'electrical-cable': {
    caption: 'Электромонтаж: лоток, кабель, щит',
    art: [
      '<rect x="20" y="44" width="224" height="16" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="20" y1="52" x2="244" y2="52" stroke="#facc15" stroke-width="2" stroke-dasharray="6 4"/>',
      '<rect x="270" y="30" width="62" height="84" fill="#1e293b" stroke="#94a3b8" stroke-width="2"/>',
      '<rect x="282" y="44" width="16" height="22" fill="#38bdf8"/><rect x="304" y="44" width="16" height="22" fill="#f97316"/>',
      '<line x1="244" y1="52" x2="270" y2="52" stroke="#facc15" stroke-width="2"/>',
      '<text x="150" y="132" text-anchor="middle" font-size="9.5" fill="#fde68a">лоток · кабель · щит</text>',
    ].join(''),
    anchors: [{ x: 150, y: 52 }, { x: 60, y: 44 }, { x: 220, y: 52 }, { x: 300, y: 34 }, { x: 300, y: 100 }, { x: 150, y: 130 }],
  },
  'low-voltage': {
    caption: 'Слаботочка: камера, извещатель, шкаф',
    art: [
      '<rect x="24" y="34" width="72" height="44" fill="#1e293b" stroke="#38bdf8" stroke-width="2"/>',
      '<circle cx="100" cy="56" r="10" fill="#0f1c2b" stroke="#7dd3fc" stroke-width="2"/>',
      '<line x1="110" y1="56" x2="150" y2="56" stroke="#38bdf8" stroke-width="2"/>',
      '<circle cx="176" cy="56" r="14" fill="none" stroke="#facc15" stroke-width="2.5"/>',
      '<circle cx="176" cy="56" r="4" fill="#facc15"/>',
      '<rect x="262" y="28" width="70" height="86" fill="#1e293b" stroke="#94a3b8" stroke-width="2"/>',
      '<line x1="190" y1="56" x2="262" y2="56" stroke="#4ade80" stroke-width="2" stroke-dasharray="5 3"/>',
      '<text x="176" y="134" text-anchor="middle" font-size="9.5" fill="#fde68a">СКС · ОПС · видео</text>',
    ].join(''),
    anchors: [{ x: 60, y: 44 }, { x: 100, y: 56 }, { x: 176, y: 42 }, { x: 296, y: 40 }, { x: 296, y: 100 }, { x: 176, y: 132 }],
  },
  'heating-itp': {
    caption: 'Отопление и ИТП: узел, радиатор, стояк',
    art: [
      '<rect x="24" y="40" width="86" height="70" fill="#1e293b" stroke="#94a3b8" stroke-width="2"/>',
      '<circle cx="44" cy="62" r="10" fill="none" stroke="#f97316" stroke-width="2"/><circle cx="86" cy="62" r="10" fill="none" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="44" y1="72" x2="44" y2="100" stroke="#f97316" stroke-width="2"/><line x1="86" y1="72" x2="86" y2="100" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="150" y="48" width="76" height="54" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="164" y1="48" x2="164" y2="102" stroke="#7dd3fc"/><line x1="176" y1="48" x2="176" y2="102" stroke="#7dd3fc"/><line x1="188" y1="48" x2="188" y2="102" stroke="#7dd3fc"/><line x1="200" y1="48" x2="200" y2="102" stroke="#7dd3fc"/><line x1="212" y1="48" x2="212" y2="102" stroke="#7dd3fc"/>',
      '<line x1="110" y1="70" x2="150" y2="70" stroke="#facc15" stroke-width="2"/>',
      '<line x1="226" y1="70" x2="270" y2="70" stroke="#facc15" stroke-width="2"/>',
      '<text x="180" y="134" text-anchor="middle" font-size="9.5" fill="#fde68a">ИТП · радиаторы · опрессовка</text>',
    ].join(''),
    anchors: [{ x: 70, y: 48 }, { x: 66, y: 62 }, { x: 188, y: 62 }, { x: 250, y: 70 }, { x: 188, y: 104 }, { x: 270, y: 70 }],
  },
  'plumbing-internal': {
    caption: 'ВК: стояк, разводка, прибор',
    art: [
      '<line x1="70" y1="30" x2="70" y2="132" stroke="#38bdf8" stroke-width="4"/>',
      '<line x1="70" y1="70" x2="200" y2="70" stroke="#7dd3fc" stroke-width="3"/>',
      '<line x1="70" y1="104" x2="170" y2="104" stroke="#94a3b8" stroke-width="4"/>',
      '<rect x="200" y="50" width="46" height="40" rx="8" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="170" y="88" width="70" height="28" rx="6" fill="#334155" stroke="#94a3b8" stroke-width="2"/>',
      '<circle cx="224" cy="70" r="6" fill="#38bdf8"/>',
      '<text x="180" y="138" text-anchor="middle" font-size="9.5" fill="#fde68a">стояк · разводка · прибор</text>',
    ].join(''),
    anchors: [{ x: 70, y: 40 }, { x: 130, y: 70 }, { x: 200, y: 70 }, { x: 224, y: 50 }, { x: 204, y: 104 }, { x: 180, y: 134 }],
  },
  'pipe-insulation': {
    caption: 'Изоляция труб: цилиндр, бандажи, кожух',
    art: [
      '<rect x="24" y="56" width="300" height="34" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2"/>',
      '<rect x="24" y="50" width="300" height="10" fill="#fde68a" fill-opacity="0.6"/>',
      '<line x1="90" y1="46" x2="90" y2="96" stroke="#f97316" stroke-width="3"/>',
      '<line x1="180" y1="46" x2="180" y2="96" stroke="#f97316" stroke-width="3"/>',
      '<line x1="270" y1="46" x2="270" y2="96" stroke="#f97316" stroke-width="3"/>',
      '<rect x="60" y="102" width="220" height="10" fill="#334155" stroke="#64748b"/>',
      '<text x="180" y="134" text-anchor="middle" font-size="9.5" fill="#fde68a">толщина · швы ≥ 50 мм · кожух</text>',
    ].join(''),
    anchors: [{ x: 90, y: 48 }, { x: 180, y: 48 }, { x: 270, y: 48 }, { x: 120, y: 72 }, { x: 240, y: 72 }, { x: 180, y: 108 }],
  },
  'elevator-install': {
    caption: 'Лифт: шахта, направляющие, кабина',
    art: [
      '<rect x="90" y="24" width="150" height="112" fill="#1e293b" stroke="#64748b" stroke-width="2"/>',
      '<line x1="104" y1="24" x2="104" y2="136" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="226" y1="24" x2="226" y2="136" stroke="#38bdf8" stroke-width="2.5"/>',
      '<rect x="120" y="66" width="90" height="56" fill="#1e3a5f" stroke="#7dd3fc" stroke-width="2"/>',
      '<line x1="165" y1="28" x2="165" y2="66" stroke="#facc15" stroke-width="2.5"/>',
      '<rect x="140" y="30" width="50" height="18" fill="#334155" stroke="#cbd5e1"/>',
      '<text x="180" y="148" text-anchor="middle" font-size="9.5" fill="#fde68a">направляющие ≤ 1 мм/5 м</text>',
    ].join(''),
    anchors: [{ x: 104, y: 40 }, { x: 226, y: 40 }, { x: 165, y: 34 }, { x: 165, y: 90 }, { x: 210, y: 100 }, { x: 120, y: 120 }],
  },
  'process-piping': {
    caption: 'Технологический трубопровод: опоры, фланцы',
    art: [
      '<line x1="20" y1="66" x2="140" y2="66" stroke="#38bdf8" stroke-width="6"/>',
      '<line x1="180" y1="66" x2="340" y2="66" stroke="#38bdf8" stroke-width="6"/>',
      '<rect x="140" y="52" width="10" height="28" fill="#94a3b8"/><rect x="170" y="52" width="10" height="28" fill="#94a3b8"/>',
      '<line x1="60" y1="70" x2="60" y2="120" stroke="#facc15" stroke-width="3"/>',
      '<line x1="110" y1="70" x2="110" y2="120" stroke="#facc15" stroke-width="3"/>',
      '<line x1="280" y1="70" x2="280" y2="120" stroke="#facc15" stroke-width="3"/>',
      '<rect x="246" y="46" width="24" height="40" fill="#1e293b" stroke="#f97316" stroke-width="2"/>',
      '<text x="180" y="138" text-anchor="middle" font-size="9.5" fill="#fde68a">опоры · фланцы · ВИК швов</text>',
    ].join(''),
    anchors: [{ x: 80, y: 66 }, { x: 160, y: 66 }, { x: 258, y: 46 }, { x: 258, y: 86 }, { x: 110, y: 120 }, { x: 300, y: 66 }],
  },
  'industrial-floor': {
    caption: 'Пол с топпингом: плита, швы, затирка',
    art: [
      '<rect x="20" y="74" width="320" height="44" fill="#334155" stroke="#64748b"/>',
      '<rect x="20" y="64" width="320" height="10" fill="#fde68a" fill-opacity="0.7"/>',
      '<line x1="120" y1="64" x2="120" y2="118" stroke="#f97316" stroke-width="3"/>',
      '<line x1="240" y1="64" x2="240" y2="118" stroke="#f97316" stroke-width="3"/>',
      '<path d="M60,54 q30,-14 60,0" fill="none" stroke="#38bdf8" stroke-width="2.5"/>',
      '<text x="180" y="136" text-anchor="middle" font-size="9.5" fill="#fde68a">топпинг · швы 1/3 толщины</text>',
    ].join(''),
    anchors: [{ x: 60, y: 70 }, { x: 120, y: 90 }, { x: 180, y: 70 }, { x: 240, y: 90 }, { x: 300, y: 70 }, { x: 180, y: 116 }],
  },
  'suspended-ceiling': {
    caption: 'Подвесной потолок: подвесы, каркас, плиты',
    art: [
      '<line x1="30" y1="34" x2="330" y2="34" stroke="#94a3b8" stroke-width="2"/>',
      '<line x1="80" y1="34" x2="80" y2="78" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="160" y1="34" x2="160" y2="78" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="240" y1="34" x2="240" y2="78" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="30" y1="78" x2="330" y2="78" stroke="#facc15" stroke-width="3"/>',
      '<rect x="50" y="84" width="100" height="26" fill="#1e3a5f" stroke="#7dd3fc"/><rect x="170" y="84" width="100" height="26" fill="#1e3a5f" stroke="#7dd3fc"/>',
      '<text x="180" y="132" text-anchor="middle" font-size="9.5" fill="#fde68a">шаг подвесов ≤ 600–900 мм</text>',
    ].join(''),
    anchors: [{ x: 80, y: 50 }, { x: 240, y: 50 }, { x: 120, y: 78 }, { x: 280, y: 78 }, { x: 100, y: 90 }, { x: 220, y: 90 }],
  },
  'stairs-railing': {
    caption: 'Лестница и ограждение: марш, ступени, поручень',
    art: [
      '<polyline points="40,128 150,128 150,86 250,86 250,44 330,44" fill="none" stroke="#94a3b8" stroke-width="3"/>',
      '<polyline points="40,74 150,74 150,40 250,40 250,26" fill="none" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="70" y1="74" x2="70" y2="128" stroke="#38bdf8" stroke-width="2"/><line x1="110" y1="74" x2="110" y2="128" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="190" y1="40" x2="190" y2="86" stroke="#38bdf8" stroke-width="2"/><line x1="230" y1="40" x2="230" y2="86" stroke="#38bdf8" stroke-width="2"/>',
      '<line x1="270" y1="26" x2="270" y2="44" stroke="#38bdf8" stroke-width="2"/>',
      '<text x="180" y="142" text-anchor="middle" font-size="9.5" fill="#fde68a">поручень ≥ 1,1 м · шаг ±5 мм</text>',
    ].join(''),
    anchors: [{ x: 70, y: 92 }, { x: 120, y: 128 }, { x: 190, y: 60 }, { x: 230, y: 60 }, { x: 200, y: 86 }, { x: 300, y: 44 }],
  },
  'sandwich-panels': {
    caption: 'Сэндвич-панели: замок, утеплитель, крепление',
    art: [
      '<rect x="40" y="34" width="60" height="98" fill="#1e3a5f" stroke="#7dd3fc" stroke-width="2"/>',
      '<rect x="100" y="34" width="60" height="98" fill="#1e3a5f" stroke="#7dd3fc" stroke-width="2"/>',
      '<rect x="160" y="34" width="60" height="98" fill="#1e3a5f" stroke="#7dd3fc" stroke-width="2"/>',
      '<rect x="220" y="34" width="60" height="98" fill="#1e3a5f" stroke="#7dd3fc" stroke-width="2"/>',
      '<line x1="100" y1="34" x2="100" y2="132" stroke="#facc15" stroke-width="3"/>',
      '<line x1="160" y1="34" x2="160" y2="132" stroke="#facc15" stroke-width="3"/>',
      '<line x1="220" y1="34" x2="220" y2="132" stroke="#facc15" stroke-width="3"/>',
      '<circle cx="70" cy="52" r="4" fill="#f97316"/><circle cx="250" cy="112" r="4" fill="#f97316"/>',
      '<text x="180" y="146" text-anchor="middle" font-size="9.5" fill="#fde68a">замок · утеплитель · саморезы</text>',
    ].join(''),
    anchors: [{ x: 70, y: 52 }, { x: 130, y: 70 }, { x: 190, y: 70 }, { x: 250, y: 112 }, { x: 190, y: 126 }, { x: 250, y: 52 }],
  },
  'sealant-joints': {
    caption: 'Герметизация швов: уплотнитель, герметик',
    art: [
      '<rect x="30" y="36" width="120" height="98" fill="#334155" stroke="#64748b"/>',
      '<rect x="210" y="36" width="120" height="98" fill="#334155" stroke="#64748b"/>',
      '<rect x="150" y="36" width="60" height="34" fill="#10b981" fill-opacity="0.6" stroke="#34d399"/>',
      '<rect x="150" y="92" width="60" height="42" fill="#38bdf8" fill-opacity="0.5" stroke="#7dd3fc"/>',
      '<line x1="150" y1="70" x2="210" y2="70" stroke="#facc15" stroke-width="2" stroke-dasharray="4 3"/>',
      '<text x="180" y="20" text-anchor="middle" font-size="9" fill="#fde68a">шов</text>',
      '<text x="180" y="148" text-anchor="middle" font-size="9.5" fill="#fde68a">уплотнитель + герметик</text>',
    ].join(''),
    anchors: [{ x: 180, y: 50 }, { x: 180, y: 112 }, { x: 90, y: 60 }, { x: 270, y: 60 }, { x: 150, y: 70 }, { x: 210, y: 70 }],
  },
  'drainage-dewatering': {
    caption: 'Дренаж и водопонижение: труба, щебень, колодец',
    art: [
      '<rect x="20" y="66" width="320" height="70" fill="#1e293b" stroke="#64748b"/>',
      '<line x1="20" y1="84" x2="270" y2="84" stroke="#38bdf8" stroke-width="2" stroke-dasharray="6 4"/>',
      '<circle cx="80" cy="110" r="13" fill="none" stroke="#7dd3fc" stroke-width="2.5"/>',
      '<circle cx="160" cy="110" r="13" fill="none" stroke="#7dd3fc" stroke-width="2.5"/>',
      '<circle cx="230" cy="110" r="13" fill="none" stroke="#7dd3fc" stroke-width="2.5"/>',
      '<rect x="290" y="48" width="38" height="88" fill="#1e3a5f" stroke="#facc15" stroke-width="2"/>',
      '<text x="160" y="148" text-anchor="middle" font-size="9.5" fill="#fde68a">уклон · щебень · колодец</text>',
    ].join(''),
    anchors: [{ x: 80, y: 110 }, { x: 160, y: 110 }, { x: 230, y: 110 }, { x: 309, y: 60 }, { x: 120, y: 84 }, { x: 160, y: 144 }],
  },
  'retaining-wall': {
    caption: 'Подпорная стена: армирование, опалубка, дренаж',
    art: [
      '<rect x="30" y="40" width="220" height="94" fill="#1e293b" stroke="#64748b"/>',
      '<rect x="190" y="40" width="60" height="94" fill="#1e3a5f" stroke="#38bdf8" stroke-width="2.5"/>',
      '<line x1="204" y1="40" x2="204" y2="134" stroke="#facc15" stroke-width="2"/><line x1="220" y1="40" x2="220" y2="134" stroke="#facc15" stroke-width="2"/><line x1="236" y1="40" x2="236" y2="134" stroke="#facc15" stroke-width="2"/>',
      '<line x1="190" y1="70" x2="250" y2="70" stroke="#facc15" stroke-width="2"/><line x1="190" y1="104" x2="250" y2="104" stroke="#facc15" stroke-width="2"/>',
      '<line x1="60" y1="54" x2="180" y2="54" stroke="#38bdf8" stroke-width="2" stroke-dasharray="4 3"/>',
      '<text x="110" y="100" text-anchor="middle" font-size="9.5" fill="#fde68a">грунт</text>',
      '<text x="180" y="148" text-anchor="middle" font-size="9.5" fill="#fde68a">защитный слой ≥ 40 мм</text>',
    ].join(''),
    anchors: [{ x: 220, y: 58 }, { x: 220, y: 88 }, { x: 220, y: 122 }, { x: 250, y: 70 }, { x: 110, y: 54 }, { x: 180, y: 144 }],
  },
  'cable-trench': {
    caption: 'Кабельная траншея: подушка, лента, засыпка',
    art: [
      '<rect x="20" y="44" width="320" height="92" fill="#1e293b" stroke="#64748b"/>',
      '<rect x="20" y="44" width="320" height="14" fill="#334155"/>',
      '<line x1="20" y1="92" x2="340" y2="92" stroke="#facc15" stroke-width="3"/>',
      '<path d="M40,120 q40,-22 80,0 t80,0 t80,0 t40,0" fill="none" stroke="#38bdf8" stroke-width="3"/>',
      '<rect x="120" y="100" width="120" height="30" fill="#fde68a" fill-opacity="0.25"/>',
      '<rect x="24" y="120" width="312" height="16" fill="#64748b" fill-opacity="0.5"/>',
      '<text x="180" y="146" text-anchor="middle" font-size="9.5" fill="#fde68a">подушка · лента · засыпка</text>',
    ].join(''),
    anchors: [{ x: 100, y: 92 }, { x: 220, y: 92 }, { x: 80, y: 112 }, { x: 180, y: 112 }, { x: 280, y: 112 }, { x: 180, y: 140 }],
  },
};

function esc(text: string): string {
  return String(text ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));
}

function toleranceText(tolerance: string): string {
  const t = String(tolerance ?? '').trim();
  if (!t) return 'Допуск: —';
  return /^допуск\s/i.test(t) ? t : `Допуск: ${t}`;
}

function wrapText(raw: string, maxChars: number, maxLines: number): string[] {
  const words = String(raw ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    if ((cur ? cur.length + 1 : 0) + word.length > maxChars) {
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      if (word.length > maxChars) {
        lines.push(`${word.slice(0, Math.max(1, maxChars - 1))}…`);
      } else {
        cur = word;
      }
    } else {
      cur = cur ? `${cur} ${word}` : word;
    }
    if (lines.length >= maxLines) {
      const last = lines[maxLines - 1];
      if (cur || word !== words[words.length - 1]) {
        lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxChars - 1))}…`;
      }
      return lines.slice(0, maxLines);
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.length > 0 ? lines.slice(0, maxLines) : ['—'];
}

function anchorAt(sketch: TtkSketch, index: number): { x: number; y: number } {
  if (index < sketch.anchors.length) return sketch.anchors[index];
  return FALLBACK_ANCHORS[index % FALLBACK_ANCHORS.length];
}

function marker(x: number, y: number, index: number, stage: KokkStage, r = 11): string {
  return [
    `<circle cx="${x}" cy="${y}" r="${r}" fill="${STAGE_COLOR[stage]}" stroke="#0f1c2b" stroke-width="2"/>`,
    `<text x="${x}" y="${(y + (r >= 11 ? 4 : 3.5)).toFixed(1)}" text-anchor="middle" font-size="${r >= 11 ? 11 : 10}" font-weight="700" fill="#0b1622">${index + 1}</text>`,
  ].join('');
}

/**
 * Собирает SVG-схему контроля качества: пиктограмма вида работ с выносками
 * и легенда всех контрольных точек (номер, стадия, параметр, допуск).
 */
export function buildTtkSchematicSvg(template: Pick<TtkTemplate, 'code' | 'title' | 'svgSchematicType' | 'checks'>): { svg: string; width: number; height: number; controls: number } {
  const width = 360;
  const sketch = TTK_SKETCHES[template.svgSchematicType] ?? TTK_SKETCHES.excavation;
  const checks = template.checks ?? [];
  const sketchBottom = 152;
  const legendHeaderHeight = 34;

  let cursorY = sketchBottom + legendHeaderHeight;
  const rows: Array<{ top: number; paramLines: string[]; tolLines: string[]; stage: KokkStage; index: number }> = [];
  for (let i = 0; i < checks.length; i += 1) {
    const c = checks[i];
    const paramLines = wrapText(`[${STAGE_SHORT[c.stage]}] ${c.parameter}`, 46, 2);
    const tolLines = wrapText(toleranceText(c.tolerance), 52, 2);
    rows.push({ top: cursorY, paramLines, tolLines, stage: c.stage, index: i });
    cursorY += paramLines.length * 12.5 + tolLines.length * 11.5 + 8;
  }
  const height = Math.max(sketchBottom + 56, Math.ceil(cursorY + 4));

  const artParts: string[] = [
    `<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="#0f1c2b" stroke="#2b4259"/>`,
    `<text x="14" y="18" font-size="11.5" font-weight="600" fill="#7dd3fc">${esc(sketch.caption)}</text>`,
    sketch.art,
    ...checks.slice(0, 8).map((c, i) => {
      const a = anchorAt(sketch, i);
      return marker(a.x, a.y, i, c.stage);
    }),
    `<line x1="12" y1="${sketchBottom}" x2="${width - 12}" y2="${sketchBottom}" stroke="#22354a"/>`,
    `<text x="12" y="${sketchBottom + 14}" font-size="9.5" fill="#94a3b8">Контрольные точки: ${checks.length}</text>`,
    `<text x="12" y="${sketchBottom + 26}" font-size="9" fill="#94a3b8">Вх — входной · Оп — операционный · Пр — приёмочный</text>`,
  ];

  for (const row of rows) {
    const circleY = row.top + 7;
    artParts.push(marker(22, circleY, row.index, row.stage, 9));
    let textY = row.top + 10.5;
    for (const line of row.paramLines) {
      artParts.push(`<text x="38" y="${textY.toFixed(1)}" font-size="10.5" font-weight="600" fill="#e2edf7">${esc(line)}</text>`);
      textY += 12.5;
    }
    for (const line of row.tolLines) {
      artParts.push(`<text x="38" y="${(textY - 1).toFixed(1)}" font-size="9.5" fill="#fcd34d">${esc(line)}</text>`);
      textY += 11.5;
    }
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(`Схема контроля качества ${template.code}: ${template.title}`)}">`,
    `<title>${esc(`${template.code} · ${template.title}`)}</title>`,
    artParts.join('\n'),
    '</svg>',
  ].join('\n');

  return { svg, width, height, controls: checks.length };
}
