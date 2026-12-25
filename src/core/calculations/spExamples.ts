/**
 * Разобранные примеры расчётов из СП и ГОСТ для экранов расчётов:
 * исходные данные, пошаговое решение с ключевыми числами, эталонный результат
 * и правила сравнения с фактическим расчётом на устройстве.
 */

export type SpExampleId =
  | 'beam-simple'
  | 'rc-slab-two-way'
  | 'rc-column-eccentric'
  | 'steel-column-buckling'
  | 'masonry-pier'
  | 'footing-bearing'
  | 'fire-rc-slab'
  | 'ventilation-air-exchange'
  | 'thermal-wall-sp50'
  | 'heat-loss-room';

export interface SpExampleCheck {
  /** Ключ показателя, который экран передаёт в блок сравнения. */
  key: string;
  label: string;
  expectedValue: number;
  unit: string;
  /** Допустимое абсолютное отклонение. */
  tolerance: number;
  formula?: string;
  clauseRef?: string;
}

export interface SpExampleStep {
  title: string;
  formula: string;
  substitution: string;
  result: string;
  clauseRef?: string;
}

export interface SpExample {
  id: SpExampleId;
  title: string;
  source: string;
  summary: string;
  given: Array<{ label: string; value: string }>;
  /** Значения для заполнения полей экрана; ключи читает сам экран. */
  inputs: Record<string, string | number | boolean | null>;
  solution: SpExampleStep[];
  checks: SpExampleCheck[];
  note?: string;
}

export interface SpExampleCheckResult {
  check: SpExampleCheck;
  actualValue: number | null;
  absError: number | null;
  relErrorPct: number | null;
  passed: boolean;
}

export interface SpExampleComparison {
  checks: SpExampleCheckResult[];
  allCalculated: boolean;
  allPassed: boolean;
}

const num = (value: number, digits = 2) =>
  (Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—');

// --- Константы эталонных примеров ---
const BEAM_EI_KNM2 = 200000 * 1000 * 8e-5;
const BEAM_DEFLECTION_MM = ((5 * 12 * 6 ** 4) / (384 * BEAM_EI_KNM2)) * 1000;

const SLAB_RATIO = 6.0 / 4.5;
const SLAB_KX = (SLAB_RATIO ** 4) / (1 + SLAB_RATIO ** 4);
const SLAB_MX = (SLAB_KX * 11 * 4.5 ** 2) / 8;
const SLAB_CRC = (1.55 * 1.3 * 1000 * 200 ** 2) / 6 / 1e6;

const RC_COL_E0 = Math.max((80 * 1000) / 1200, Math.max(400 / 30, (4.0 * 1000) / 600, 10));
const RC_COL_MIN_AS = 0.002 * 400 * 400;

const STEEL_SLENDERNESS = (5.56 * 100) / Math.sqrt(578 / 42);

const MASONRY_L0 = 0.9 * 3.3;
const MASONRY_CAPACITY = (0.9237 * 1.5 * 1200 * 380) / 1000;

const FOOTING_AVG = (600 + 20 * 2.0 * 2.0 * 1.5) / 4;
const FOOTING_WX = (2.0 * 2.0 ** 2) / 6;
const FOOTING_MAX = FOOTING_AVG + 50 / FOOTING_WX;

const VENT_SUPPLY = 3 * 48;
const VENT_HEAT_FLOW = (3.6 * 300) / (1.2 * 1.005 * 8);

const THERMAL_R_TOTAL = 1 / 8.7 + 0.02 / 0.81 + 0.3 / 0.162 + 0.1 / 0.044 + 1 / 23;
const THERMAL_R_REQ_MSK = 0.00035 * (20 - -1.7) * 202 + 1.4;

const HOLD_AIR_RHO = 353 / 248;
const HEAT_LOSS_ENVELOPE = 14 * 45 / 3.2 + 3.2 * 45 / 0.56 + 24 * 45 / 4.6;
const HEAT_LOSS_INFILTRATION = 0.28 * 0.3 * 48 * HOLD_AIR_RHO * 45;
const HEAT_LOSS_VENTILATION = 0.28 * 1 * 48 * HOLD_AIR_RHO * 45;
const HEAT_LOSS_TOTAL = HEAT_LOSS_ENVELOPE + HEAT_LOSS_INFILTRATION + HEAT_LOSS_VENTILATION;

export const SP_EXAMPLES: Record<SpExampleId, SpExample> = {
  'beam-simple': {
    id: 'beam-simple',
    title: 'Пример из СП: шарнирная балка с равномерной нагрузкой',
    source: 'Сопротивление материалов (M = qL²/8, w = 5qL⁴/384EI); нормальная проверка по СП 16.13330',
    summary: 'Шарнирно опёртая балка пролётом 6 м загружена равномерной нагрузкой 12 кН/м. Проверяются максимальный момент и прогиб в середине пролёта.',
    given: [
      { label: 'Схема опирания', value: 'шарнирно опёртая (A-шарнир, B-шарнир)' },
      { label: 'Пролёт L', value: '6 м' },
      { label: 'Равномерная нагрузка q', value: '12 кН/м' },
      { label: 'Расчётное сопротивление Ry', value: '240 МПа' },
      { label: 'Жёсткость EI', value: 'E = 200 000 МПа, Ix = 8000 см⁴ → EI = 16 000 кН·м²' },
    ],
    inputs: {
      supportKind: 'pinned-pinned',
      spanM: '6',
      uniformLoad: '12',
      sectionSource: 'manual',
      manualEMPa: '200000',
      manualICm4: '8000',
      manualWCm3: '1000',
      steelRyMPa: '240',
      deflLimitDenom: '250',
    },
    solution: [
      {
        title: 'Опорные реакции',
        formula: 'R_A = R_B = q·L / 2',
        substitution: 'q = 12 кН/м; L = 6 м → 12·6/2',
        result: '36 кН',
        clauseRef: 'Статика; СП 16.13330',
      },
      {
        title: 'Максимальный изгибающий момент',
        formula: 'M_max = q·L² / 8',
        substitution: '12·6²/8',
        result: `${num(54)} кН·м`,
        clauseRef: 'СП 16.13330 (предельное состояние по нормальным напряжениям)',
      },
      {
        title: 'Прогиб в середине пролёта',
        formula: 'w_max = 5·q·L⁴ / (384·E·I)',
        substitution: '5·12·6⁴/(384·16 000) · 1000',
        result: `${num(BEAM_DEFLECTION_MM, 2)} мм`,
        clauseRef: 'СП 20.13330 (предельные прогибы)',
      },
    ],
    checks: [
      {
        key: 'maxMoment',
        label: 'Максимальный изгибающий момент |M|max',
        expectedValue: 54,
        unit: 'кН·м',
        tolerance: 1e-3,
        formula: 'M = q·L²/8',
        clauseRef: 'СП 16.13330',
      },
      {
        key: 'maxDeflection',
        label: 'Максимальный прогиб |w|max',
        expectedValue: BEAM_DEFLECTION_MM,
        unit: 'мм',
        tolerance: 0.02,
        formula: 'w = 5·q·L⁴/(384·E·I)',
        clauseRef: 'СП 20.13330',
      },
    ],
  },

  'rc-slab-two-way': {
    id: 'rc-slab-two-way',
    title: 'Пример из СП: монолитная плита, опёртая по контуру',
    source: 'СП 63.13330.2018 п. 8.1, 8.2.8 (коэффициенты Маркуса, момент трещинообразования)',
    summary: 'Плита 4,5 × 6,0 м толщиной 200 мм, бетон B25, арматура А500С, расчётная нагрузка 11 кПа. Определяются моменты на 1 м полосы и момент трещинообразования.',
    given: [
      { label: 'Пролёты lx × ly', value: '4,5 × 6,0 м' },
      { label: 'Толщина плиты h', value: '200 мм' },
      { label: 'Привязка арматуры a', value: '30 мм' },
      { label: 'Расчётная нагрузка q', value: '11 кПа' },
      { label: 'Бетон / арматура', value: 'B25 / А500С' },
      { label: 'Опирание', value: 'по четырём сторонам' },
    ],
    inputs: {
      spanX: '4.5',
      spanY: '6',
      thickness: '200',
      cover: '30',
      load: '11',
      supportMode: 'four-sides',
      concrete: 'B25',
      rebar: 'A500C',
    },
    solution: [
      {
        title: 'Коэффициент распределения момента',
        formula: 'λ = ly/lx;  kx = λ⁴/(1 + λ⁴)',
        substitution: 'λ = 6/4,5 = 1,333; λ⁴ = 3,160 → kx = 3,160/4,160',
        result: `kx = ${num(SLAB_KX, 4)}; ky = ${num(1 - SLAB_KX, 4)}`,
        clauseRef: 'СП 63.13330 п. 8.1',
      },
      {
        title: 'Момент в коротком направлении',
        formula: 'Mx = kx·q·lx² / 8',
        substitution: `${num(SLAB_KX, 4)}·11·4,5²/8`,
        result: `${num(SLAB_MX)} кН·м/м`,
        clauseRef: 'СП 63.13330 п. 8.1',
      },
      {
        title: 'Момент трещинообразования',
        formula: 'M_crc = Rbt,ser·W_пл;  W_пл = 1,3·b·h²/6',
        substitution: 'Rbt,ser = 1,55 МПа; b = 1000 мм; h = 200 мм',
        result: `${num(SLAB_CRC)} кН·м/м`,
        clauseRef: 'СП 63.13330 п. 8.2.5–8.2.6',
      },
    ],
    checks: [
      {
        key: 'mx',
        label: 'Изгибающий момент Mx на 1 м полосы',
        expectedValue: SLAB_MX,
        unit: 'кН·м/м',
        tolerance: 1e-3,
        formula: 'Mx = kx·q·lx²/8',
        clauseRef: 'СП 63.13330 п. 8.1',
      },
      {
        key: 'crackingMoment',
        label: 'Момент трещинообразования M_crc',
        expectedValue: SLAB_CRC,
        unit: 'кН·м/м',
        tolerance: 0.05,
        formula: 'M_crc = Rbt,ser·1,3·b·h²/6',
        clauseRef: 'СП 63.13330 п. 8.2.5–8.2.6',
      },
    ],
  },

  'rc-column-eccentric': {
    id: 'rc-column-eccentric',
    title: 'Пример из СП: внецентренно сжатая ЖБ колонна',
    source: 'СП 63.13330.2018 п. 8.1.14, 8.1.15 (эксцентриситет, гибкость и армирование)',
    summary: 'Колонна 400 × 400 мм, бетон B25, арматура А500С, N = 1200 кН, M = 80 кН·м, l0 = 4,0 м. Проверяются расчётный эксцентриситет и минимальное армирование.',
    given: [
      { label: 'Сечение b × h', value: '400 × 400 мм' },
      { label: 'Расчётная длина l0', value: '4,0 м' },
      { label: 'Привязка a', value: '40 мм' },
      { label: 'Продольная сила N', value: '1200 кН' },
      { label: 'Момент M', value: '80 кН·м' },
      { label: 'Бетон / арматура', value: 'B25 / А500С' },
      { label: 'Принятая As,tot', value: '3000 мм²' },
    ],
    inputs: {
      N: '1200',
      M: '80',
      b: '400',
      h: '400',
      l0: '4.0',
      cover: '40',
      concrete: 'B25',
      rebar: 'A500C',
      As: '3000',
    },
    solution: [
      {
        title: 'Случайный эксцентриситет',
        formula: 'ea = max(h/30; l0/600; 10 мм)',
        substitution: 'max(400/30; 4000/600; 10) = max(13,3; 6,7; 10)',
        result: '13,3 мм',
        clauseRef: 'СП 63.13330 п. 8.1.15',
      },
      {
        title: 'Расчётный эксцентриситет',
        formula: 'e0 = max(M/N; ea)',
        substitution: 'M/N = 80 000/1200 = 66,7 мм > ea = 13,3 мм',
        result: `${num(RC_COL_E0, 1)} мм`,
        clauseRef: 'СП 63.13330 п. 8.1.15',
      },
      {
        title: 'Минимальное армирование',
        formula: 'As,min = 0,002·b·h',
        substitution: '0,002·400·400',
        result: `${num(RC_COL_MIN_AS, 0)} мм²`,
        clauseRef: 'СП 63.13330 п. 10.3',
      },
    ],
    checks: [
      {
        key: 'e0',
        label: 'Расчётный эксцентриситет e0',
        expectedValue: RC_COL_E0,
        unit: 'мм',
        tolerance: 1e-3,
        formula: 'e0 = max(M/N; ea)',
        clauseRef: 'СП 63.13330 п. 8.1.15',
      },
      {
        key: 'minAs',
        label: 'Минимальное общее армирование As,min',
        expectedValue: RC_COL_MIN_AS,
        unit: 'мм²',
        tolerance: 0.5,
        formula: 'As,min = 0,002·b·h',
        clauseRef: 'СП 63.13330 п. 10.3',
      },
    ],
  },

  'steel-column-buckling': {
    id: 'steel-column-buckling',
    title: 'Пример из СП: устойчивость сжатой стальной стойки',
    source: 'СП 16.13330.2017 п. 7.1.3, табл. 7 (гибкость и коэффициент φ)',
    summary: 'Стальная стойка сечением A = 42 см², Imin = 578 см⁴, l_ef = 5,56 м, Ry = 240 МПа, кривая устойчивости b. Проверяется геометрическая гибкость.',
    given: [
      { label: 'Площадь сечения A', value: '42,0 см²' },
      { label: 'Минимальный момент инерции Imin', value: '578 см⁴' },
      { label: 'Расчётная длина l_ef', value: '5,56 м' },
      { label: 'Расчётное сопротивление Ry', value: '240 МПа' },
      { label: 'Кривая устойчивости', value: 'b (прокатные двутавры)' },
    ],
    inputs: {
      N: '100',
      lef: '5.56',
      A: '42',
      Imin: '578',
      Ry: '240',
      curve: 'b',
    },
    solution: [
      {
        title: 'Радиус инерции',
        formula: 'i_min = √(I_min / A)',
        substitution: '√(578/42)',
        result: `${num(Math.sqrt(578 / 42), 3)} см`,
        clauseRef: 'СП 16.13330 п. 7.1.3',
      },
      {
        title: 'Геометрическая гибкость',
        formula: 'λ = l_ef / i_min',
        substitution: '556 / 3,709',
        result: `${num(STEEL_SLENDERNESS, 1)}`,
        clauseRef: 'СП 16.13330 п. 7.1.3',
      },
      {
        title: 'Коэффициент устойчивости φ',
        formula: 'φ = f(λ̄, кривая устойчивости)',
        substitution: 'кривая b, λ ≈ 150 (условная гибкость λ̄ = λ·√(Ry/E))',
        result: 'φ по табл. 7 СП 16 ≈ 0,28–0,30',
        clauseRef: 'СП 16.13330 табл. 7',
      },
    ],
    checks: [
      {
        key: 'slenderness',
        label: 'Геометрическая гибкость λ',
        expectedValue: STEEL_SLENDERNESS,
        unit: '—',
        tolerance: 1e-3,
        formula: 'λ = l_ef / i_min',
        clauseRef: 'СП 16.13330 п. 7.1.3',
      },
    ],
  },

  'masonry-pier': {
    id: 'masonry-pier',
    title: 'Пример из СП: сжатый кирпичный простенок',
    source: 'СП 15.13330.2020 п. 7.7, табл. 7.1 (расчётная длина, гибкость и φ)',
    summary: 'Простенок 1200 × 380 мм из керамического кирпича, R = 1,5 МПа, высота этажа 3,3 м с перекрытиями, N = 420 кН без момента. Проверяются расчётная длина и несущая способность.',
    given: [
      { label: 'Сечение простенка b × h', value: '1200 × 380 мм' },
      { label: 'Высота стены H', value: '3,3 м' },
      { label: 'Опирание перекрытий', value: 'жёсткое (l0 = 0,9H)' },
      { label: 'Расчётное сопротивление R', value: '1,5 МПа' },
      { label: 'Продольная сила N', value: '420 кН' },
      { label: 'Момент M', value: '0' },
      { label: 'Материал', value: 'кирпич керамический, α = 1000' },
    ],
    inputs: {
      material: 'brick-ceramic',
      resistanceMPa: '1.5',
      widthMm: '1200',
      heightMm: '380',
      wallHeightM: '3.3',
      support: 'floor',
      axialForceKN: '420',
      momentKNM: '0',
    },
    solution: [
      {
        title: 'Расчётная длина простенка',
        formula: 'l0 = 0,9·H (при опирании перекрытий)',
        substitution: '0,9·3,3',
        result: `${num(MASONRY_L0, 2)} м`,
        clauseRef: 'СП 15.13330.2020 п. 7.7',
      },
      {
        title: 'Гибкость',
        formula: 'λ_h = l0 / h',
        substitution: '2970 / 380',
        result: `${num(2970 / 380, 2)}`,
        clauseRef: 'СП 15.13330.2020 п. 7.7',
      },
      {
        title: 'Коэффициент продольного изгиба',
        formula: 'φ = f(α, λ_h) по табл. 7.1',
        substitution: 'α = 1000; λ_h = 7,82 → между φ = 0,96 (λ = 6) и φ = 0,92 (λ = 8)',
        result: 'φ ≈ 0,924',
        clauseRef: 'СП 15.13330.2020 табл. 7.1',
      },
      {
        title: 'Несущая способность',
        formula: 'N_ult = mg·φ·R·A',
        substitution: '1,0·0,924·1,5·1200·380/1000',
        result: `${num(MASONRY_CAPACITY, 1)} кН ≥ 420 кН — проходит`,
        clauseRef: 'СП 15.13330.2020 п. 7.7',
      },
    ],
    checks: [
      {
        key: 'effectiveLength',
        label: 'Расчётная длина l0',
        expectedValue: MASONRY_L0,
        unit: 'м',
        tolerance: 0.005,
        formula: 'l0 = 0,9·H',
        clauseRef: 'СП 15.13330.2020 п. 7.7',
      },
      {
        key: 'capacity',
        label: 'Несущая способность простенка',
        expectedValue: MASONRY_CAPACITY,
        unit: 'кН',
        tolerance: 2,
        formula: 'N_ult = mg·φ·R·A',
        clauseRef: 'СП 15.13330.2020 п. 7.7',
      },
    ],
  },

  'footing-bearing': {
    id: 'footing-bearing',
    title: 'Пример из СП: давление под подошвой фундамента',
    source: 'СП 22.13330.2016 п. 5.6.26 (среднее и краевое давление под подошвой)',
    summary: 'Фундамент 2,0 × 2,0 м, глубина заложения 1,5 м, N = 600 кН, Mx = 50 кН·м, R = 220 кПа. Проверяются среднее и краевое давление с весом фундамента и грунта.',
    given: [
      { label: 'Размер подошвы B × L', value: '2,0 × 2,0 м' },
      { label: 'Глубина заложения d', value: '1,5 м' },
      { label: 'Вертикальная нагрузка N', value: '600 кН' },
      { label: 'Момент Mx / My', value: '50 / 0 кН·м' },
      { label: 'Расчётное сопротивление R', value: '220 кПа' },
      { label: 'Средний удельный вес γ', value: '20 кН/м³' },
    ],
    inputs: {
      N: '600',
      Mx: '50',
      My: '0',
      B: '2.0',
      L: '2.0',
      D: '1.5',
      R: '220',
    },
    solution: [
      {
        title: 'Полная нагрузка с весом фундамента и грунта',
        formula: 'N_tot = N + γ·A·d',
        substitution: '600 + 20·2·2·1,5',
        result: '720 кН',
        clauseRef: 'СП 22.13330 п. 5.6',
      },
      {
        title: 'Среднее давление под подошвой',
        formula: 'p_avg = N_tot / A',
        substitution: '720 / 4',
        result: `${num(FOOTING_AVG, 1)} кПа ≤ R = 220 кПа`,
        clauseRef: 'СП 22.13330 п. 5.6.26',
      },
      {
        title: 'Краевое давление',
        formula: 'p_max = p_avg + Mx / Wx;  Wx = L·B²/6',
        substitution: `Wx = 2·2²/6 = ${num(FOOTING_WX, 3)} м³; Δp = 50/${num(FOOTING_WX, 3)} = 37,5 кПа`,
        result: `${num(FOOTING_MAX, 1)} кПа ≤ 1,2R = 264 кПа — проходит`,
        clauseRef: 'СП 22.13330 п. 5.6.26',
      },
    ],
    checks: [
      {
        key: 'pAvg',
        label: 'Среднее давление p_avg',
        expectedValue: FOOTING_AVG,
        unit: 'кПа',
        tolerance: 0.01,
        formula: 'p_avg = (N + γ·A·d)/A',
        clauseRef: 'СП 22.13330 п. 5.6.26',
      },
      {
        key: 'pMax',
        label: 'Краевое давление p_max',
        expectedValue: FOOTING_MAX,
        unit: 'кПа',
        tolerance: 0.01,
        formula: 'p_max = p_avg + Mx/Wx',
        clauseRef: 'СП 22.13330 п. 5.6.26',
      },
    ],
  },

  'fire-rc-slab': {
    id: 'fire-rc-slab',
    title: 'Пример из СП: предел огнестойкости ЖБ плиты',
    source: 'СП 2.13130.2020 (степень огнестойкости здания); СП 468.1325800.2019 (табличные пределы ЖБ)',
    summary: 'Монолитная плита перекрытия здания II степени огнестойкости: h = 120 мм, a = 30 мм, нагрузка при пожаре η_fi = 0,7. Требуется REI45; проверяется фактический табличный предел.',
    given: [
      { label: 'Вид конструкции', value: 'плита перекрытия ЖБ' },
      { label: 'Степень огнестойкости здания', value: 'II' },
      { label: 'Толщина плиты h', value: '120 мм' },
      { label: 'Расстояние до оси арматуры a', value: '30 мм' },
      { label: 'Нагрузка при пожаре η_fi', value: '0,7' },
    ],
    inputs: {
      memberKind: 'rc-slab',
      buildingDegree: 'II',
      loadUtilization: '0.7',
      thicknessMm: '120',
      axisDistanceMm: '30',
    },
    solution: [
      {
        title: 'Требуемый предел по степени здания',
        formula: 'REI_тр = f(степень огнестойкости II, перекрытие)',
        substitution: 'СП 2.13130 табл. 21 → для перекрытия II степени',
        result: 'REI45',
        clauseRef: 'СП 2.13130',
      },
      {
        title: 'Предел по защитному слою',
        formula: 'R(a) = интерполяция по табл. СП 468',
        substitution: 'a = 30 мм → между 25 мм (30 мин) и 35 мм (45 мин); R(a) = 150 мин',
        result: '150 мин',
        clauseRef: 'СП 468.1325800.2019',
      },
      {
        title: 'Предел по толщине сечения',
        formula: 'R(h) = интерполяция по табл. СП 468',
        substitution: 'h = 120 мм → R(h) = 120 мин',
        result: '120 мин',
        clauseRef: 'СП 468.1325800.2019',
      },
      {
        title: 'Фактический предел и проверка',
        formula: 'R_факт = min(R(a); R(h))·k_н(η_fi)',
        substitution: 'min(150; 120)·1,0',
        result: 'REI120 ≥ REI45 — проходит',
        clauseRef: 'СП 2.13130; СП 468.1325800.2019',
      },
    ],
    checks: [
      {
        key: 'requiredRating',
        label: 'Требуемый предел огнестойкости',
        expectedValue: 45,
        unit: 'мин',
        tolerance: 1e-6,
        formula: 'REI_тр для здания II степени',
        clauseRef: 'СП 2.13130',
      },
      {
        key: 'actualResistance',
        label: 'Фактический предел огнестойкости',
        expectedValue: 120,
        unit: 'мин',
        tolerance: 1e-6,
        formula: 'R_факт = min(R(a); R(h))·k_н',
        clauseRef: 'СП 468.1325800.2019',
      },
    ],
  },

  'ventilation-air-exchange': {
    id: 'ventilation-air-exchange',
    title: 'Пример из СП: воздухообмен помещения и подбор воздуховода',
    source: 'СП 60.13330.2020 (воздухообмен по кратностям и теплоизбыткам, подбор воздуховода)',
    summary: 'Помещение объёмом 48 м³ с кратностью 3 обмена в час и теплоизбытками 300 Вт; допустимая скорость 4 м/с, длина ветви 12 м, Σζ = 2. Расход определяется по кратностям.',
    given: [
      { label: 'Объём помещения V', value: '48 м³' },
      { label: 'Кратность притока / вытяжки', value: '3 / 3 обмена в час' },
      { label: 'Теплоизбытки Q', value: '300 Вт' },
      { label: 'Температуры приточного / удаляемого', value: '18 / 26 °C' },
      { label: 'Допустимая скорость v_max', value: '4 м/с' },
      { label: 'Длина ветви / Σζ', value: '12 м / 2' },
    ],
    inputs: {
      supplyTemp: '18',
      extractTemp: '26',
      maxVelocity: '4',
      localLossCoeff: '2',
      roomName: '101 · Кабинет',
      volumeM3: '48',
      supplyAch: '3',
      exhaustAch: '3',
      heatGainW: '300',
      ductLengthM: '12',
    },
    solution: [
      {
        title: 'Расход по кратностям',
        formula: 'L_кр = n·V',
        substitution: '3·48',
        result: `${num(VENT_SUPPLY, 0)} м³/ч`,
        clauseRef: 'СП 60.13330',
      },
      {
        title: 'Расход по теплоизбыткам',
        formula: 'L_теп = 3,6·Q / (ρ·c·Δt)',
        substitution: '3,6·300 / (1,2·1,005·8)',
        result: `${num(VENT_HEAT_FLOW, 1)} м³/ч`,
        clauseRef: 'СП 60.13330',
      },
      {
        title: 'Расчётный расход и сечение воздуховода',
        formula: 'L = max(L_кр; L_теп);  A = L/(3600·v);  d = √(4A/π)',
        substitution: 'max(144; 111,9) = 144 м³/ч; A = 144/(3600·4) = 0,01 м²; d = 112,8 мм',
        result: 'Ø125 мм (стандартный ряд), v = 3,26 м/с',
        clauseRef: 'СП 60.13330',
      },
    ],
    checks: [
      {
        key: 'supplyFlow',
        label: 'Расчётный расход воздуха',
        expectedValue: VENT_SUPPLY,
        unit: 'м³/ч',
        tolerance: 1e-3,
        formula: 'L = max(n·V; L_теп)',
        clauseRef: 'СП 60.13330',
      },
      {
        key: 'heatGainFlow',
        label: 'Расход по теплоизбыткам',
        expectedValue: VENT_HEAT_FLOW,
        unit: 'м³/ч',
        tolerance: 0.05,
        formula: 'L_теп = 3,6·Q/(ρ·c·Δt)',
        clauseRef: 'СП 60.13330',
      },
      {
        key: 'diameter',
        label: 'Диаметр воздуховода',
        expectedValue: 125,
        unit: 'мм',
        tolerance: 0.5,
        formula: 'd = √(4·L/(3600·v·π))',
        clauseRef: 'СП 60.13330',
      },
    ],
  },

  'thermal-wall-sp50': {
    id: 'thermal-wall-sp50',
    title: 'Пример из СП: многослойная наружная стена (Москва)',
    source: 'СП 50.13330.2024 ф. (5.4), табл. 3; СП 131.13330.2025 (Москва)',
    summary: 'Стена: штукатурка 20 мм, газобетон D500 300 мм, минвата 100 мм. Для Москвы при tв = 20 °C и tн = −23 °C проверяется приведённое сопротивление теплопередаче R0.',
    given: [
      { label: 'Город', value: 'Москва' },
      { label: 'Слои', value: 'штукатурка 20 мм (λ=0,81); газобетон 300 мм (λ=0,162); минвата 100 мм (λ=0,044)' },
      { label: 'Температура внутри / снаружи', value: '20 / −23 °C' },
      { label: 'α внутри / снаружи', value: '8,7 / 23 Вт/(м²·°C)' },
      { label: 'ГСОП (Москва)', value: '4383,4 °C·сут' },
    ],
    inputs: {
      cityId: 'msk',
      tIn: '20',
      rhIn: '55',
      tOut: '-23',
      rhOut: '82',
      tOt: '-1.7',
      zOt: '202',
      alphaIn: '8.7',
      alphaOut: '23',
      rHomog: '1.0',
    },
    solution: [
      {
        title: 'Градусо-сутки отопительного периода',
        formula: 'ГСОП = (tв − tот)·zот',
        substitution: '(20 − (−1,7))·202',
        result: '4383,4 °C·сут',
        clauseRef: 'СП 50.13330.2024 ф. (5.1); СП 131.13330.2025',
      },
      {
        title: 'Нормируемое сопротивление стены',
        formula: 'R_тр = 0,00035·ГСОП + 1,4',
        substitution: '0,00035·4383,4 + 1,4',
        result: `${num(THERMAL_R_REQ_MSK, 2)} м²·°C/Вт`,
        clauseRef: 'СП 50.13330.2024 табл. 3',
      },
      {
        title: 'Приведённое сопротивление теплопередаче',
        formula: 'R0 = 1/αв + Σ(δi/λi) + 1/αн',
        substitution: '1/8,7 + 0,02/0,81 + 0,3/0,162 + 0,1/0,044 + 1/23',
        result: `${num(THERMAL_R_TOTAL, 2)} м²·°C/Вт ≥ ${num(THERMAL_R_REQ_MSK, 2)} — проходит`,
        clauseRef: 'СП 50.13330.2024 ф. (5.4)',
      },
    ],
    checks: [
      {
        key: 'rTotal',
        label: 'Приведённое сопротивление теплопередаче R0',
        expectedValue: THERMAL_R_TOTAL,
        unit: 'м²·°C/Вт',
        tolerance: 1e-3,
        formula: 'R0 = 1/αв + Σδ/λ + 1/αн',
        clauseRef: 'СП 50.13330.2024 ф. (5.4)',
      },
      {
        key: 'rNormRequired',
        label: 'Нормируемое сопротивление R_тр (Москва)',
        expectedValue: THERMAL_R_REQ_MSK,
        unit: 'м²·°C/Вт',
        tolerance: 0.01,
        formula: 'R_тр = 0,00035·ГСОП + 1,4',
        clauseRef: 'СП 50.13330.2024 табл. 3',
      },
    ],
  },

  'heat-loss-room': {
    id: 'heat-loss-room',
    title: 'Пример из СП: теплопотери помещения и подбор радиаторов',
    source: 'СП 50 / СП 60 (Q_огр = Σ A·Δt/R; инфильтрация и вентиляция 0,28·n·V·ρ·Δt)',
    summary: 'Кабинет 101 объёмом 48 м³: стены 14 м² (R=3,2), окна 3,2 м² (R=0,56), покрытие 24 м² (R=4,6); tв=20 °C, tн=−25 °C; инфильтрация 0,3 и вентиляция 1 обмен/ч. Подбираются биметаллические радиаторы с запасом 15 %.',
    given: [
      { label: 'Помещение', value: '101 · Кабинет, 48 м³, tв = 20 °C' },
      { label: 'Наружные ограждения', value: 'стены 14 м²; окна 3,2 м²; покрытие 24 м²' },
      { label: 'Сопротивления теплопередаче', value: 'стены 3,2; окна 0,56; покрытие 4,6 м²·°C/Вт' },
      { label: 'Расчётная температура снаружи', value: '−25 °C' },
      { label: 'Кратности инфильтрации / вентиляции', value: '0,3 / 1,0 обмена в час' },
      { label: 'Теплоноситель / прибор / запас', value: '95/85 °C; биметалл; 15 %' },
    ],
    inputs: {
      outdoorTemp: '-25',
      wallResistance: '3.2',
      windowResistance: '0.56',
      roofResistance: '4.6',
      supplyTemp: '95',
      returnTemp: '85',
      reservePercent: '15',
      heaterKind: 'bi-metal',
      indoorTemp: '20',
      volumeM3: '48',
      wallAreaM2: '14',
      windowAreaM2: '3.2',
      roofAreaM2: '24',
      infiltrationAch: '0.3',
      ventilationAch: '1',
    },
    solution: [
      {
        title: 'Теплопотери через ограждения',
        formula: 'Q_огр = Σ A_i·Δt/R_i;  Δt = 20 − (−25) = 45 °C',
        substitution: '14·45/3,2 + 3,2·45/0,56 + 24·45/4,6',
        result: `${num(HEAT_LOSS_ENVELOPE, 0)} Вт`,
        clauseRef: 'СП 50.13330; СП 60.13330',
      },
      {
        title: 'Инфильтрация и вентиляция',
        formula: 'Q_инф = 0,28·n·V·ρн·Δt;  ρн = 353/(273 + tн)',
        substitution: `ρн = 353/248 = ${num(HOLD_AIR_RHO, 3)} кг/м³; Q_инф = 0,28·0,3·48·ρн·45 = ${num(HEAT_LOSS_INFILTRATION, 0)} Вт`,
        result: `вентиляция ${num(HEAT_LOSS_VENTILATION, 0)} Вт`,
        clauseRef: 'СП 60.13330',
      },
      {
        title: 'Итоговые теплопотери и приборы',
        formula: 'Q = Q_огр + Q_инф + Q_вент;  Q_тр = Q·(1 + запас)',
        substitution: `${num(HEAT_LOSS_ENVELOPE, 0)} + ${num(HEAT_LOSS_INFILTRATION, 0)} + ${num(HEAT_LOSS_VENTILATION, 0)} = ${num(HEAT_LOSS_TOTAL, 0)} Вт; с запасом 15 % → ${num(HEAT_LOSS_TOTAL * 1.15, 0)} Вт`,
        result: '11 секций биметалла по 190 Вт',
        clauseRef: 'СП 60.13330',
      },
    ],
    checks: [
      {
        key: 'totalLoss',
        label: 'Теплопотери помещения Q',
        expectedValue: HEAT_LOSS_TOTAL,
        unit: 'Вт',
        tolerance: 0.05,
        formula: 'Q = Q_огр + Q_инф + Q_вент',
        clauseRef: 'СП 50 / СП 60',
      },
      {
        key: 'devices',
        label: 'Количество секций радиатора',
        expectedValue: 11,
        unit: 'шт.',
        tolerance: 0,
        formula: 'N = ceil(Q_тр / Φ_прибора)',
        clauseRef: 'СП 60.13330',
      },
    ],
  },
};

export const SP_EXAMPLE_LIST: readonly SpExample[] = Object.values(SP_EXAMPLES);

/** Возвращает пример по идентификатору (или null, если он не заведён). */
export function getSpExample(id: string | null | undefined): SpExample | null {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return null;
  return (SP_EXAMPLES as Record<string, SpExample>)[key] ?? null;
}

/** Сравнивает фактическое значение показателя с эталоном примера. */
export function evaluateSpExampleCheck(
  check: SpExampleCheck,
  actualValue: number | null | undefined,
): SpExampleCheckResult {
  if (typeof actualValue !== 'number' || !Number.isFinite(actualValue)) {
    return { check, actualValue: null, absError: null, relErrorPct: null, passed: false };
  }
  const absError = Math.abs(actualValue - check.expectedValue);
  const relErrorPct = Math.abs(check.expectedValue) > 1e-12
    ? (absError / Math.abs(check.expectedValue)) * 100
    : null;
  return {
    check,
    actualValue,
    absError,
    relErrorPct,
    passed: absError <= check.tolerance,
  };
}

/** Сводит все эталонные проверки примера с фактическими значениями экрана. */
export function compareSpExample(
  example: SpExample,
  actualValues: Record<string, number | null | undefined>,
): SpExampleComparison {
  const checks = example.checks.map(check => evaluateSpExampleCheck(check, actualValues[check.key]));
  return {
    checks,
    allCalculated: checks.every(item => item.actualValue !== null),
    allPassed: checks.every(item => item.passed),
  };
}
