import type { CalculationStep } from '../calculations/model';

/**
 * Местная устойчивость элементов стального двутавра по СП 16.13330.2017:
 * условная гибкость стенки и её предельное значение, необходимость поперечных рёбер жёсткости
 * и их размеры, свес сжатого пояса.
 *
 * Пределы и формулы — по СП 16.13330.2017 (действующая редакция): табл. 10, 22,
 * пп. 7.3.8, 8.5.1, 8.5.9. Проверка отсека стенки по п. 8.5.2 (σ_cr, τ_cr, σ_loc,cr)
 * вынесена в отдельную функцию checkSteelWebPanel (оценочная, по табл. 12–16).
 */

export type SteelLocalMemberKind = 'beam' | 'column';

/** Тип поясных швов сварной балки: двусторонние или односторонние. */
export type SteelWeldSeamType = 'double' | 'single';

export const STEEL_LOCAL_MEMBER_LABELS: Record<SteelLocalMemberKind, string> = {
  beam: 'Изгибаемая балка (стенка на изгиб и срез)',
  column: 'Центрально сжатая стойка / колонна',
};

export const STEEL_WELD_SEAM_LABELS: Record<SteelWeldSeamType, string> = {
  double: 'Двусторонние поясные швы',
  single: 'Односторонние поясные швы',
};

export interface SteelLocalStabilityArgs {
  memberKind: SteelLocalMemberKind;
  /** Полная высота сечения h, мм. */
  heightMm: number;
  /** Толщина стенки t_w, мм. */
  webThicknessMm: number;
  /** Ширина полки b_f, мм. */
  flangeWidthMm: number;
  /** Толщина полки t_f, мм. */
  flangeThicknessMm: number;
  /** Расчётное сопротивление стали Ry, МПа. */
  ryMPa: number;
  /** Гибкость стержня λ = l_ef / i (для сжатого элемента), по умолчанию 60. */
  memberSlenderness?: number;
  /** В стенке действует местное напряжение σ_loc (давление от сосредоточенной нагрузки). */
  hasLocalStress?: boolean;
  /** Поясные швы сварной балки. */
  weldType?: SteelWeldSeamType;
  /** Фактический шаг поперечных рёбер жёсткости, мм (если рёбра уже предусмотрены). */
  stiffenerSpacingMm?: number | null;
  /** Модуль упругости стали E, МПа. */
  elasticModulusMPa?: number;
}

export interface SteelLocalStabilityResult {
  memberKind: SteelLocalMemberKind;
  /** Расчётная высота стенки h_ef = h − 2t_f, мм. */
  webHeightMm: number;
  /** Условная гибкость стенки λ̄_w = (h_ef / t_w)·√(Ry / E). */
  webSlenderness: number;
  /** Предельная условная гибкость стенки λ̄_uw по СП 16.13330.2017. */
  webLimit: number;
  /** Чем задан предел — для шага расчёта и отчёта. */
  webLimitNote: string;
  webPasses: boolean;
  /** Нужны ли поперечные рёбра жёсткости. */
  stiffenersRequired: boolean;
  /** Максимальный шаг поперечных рёбер a ≤ 2h_ef, мм. */
  stiffenerSpacingMaxMm: number;
  /** Минимальная ширина выступающей части ребра, мм. */
  stiffenerWidthMinMm: number;
  /** Минимальная толщина ребра t_r ≥ 2b_r·√(Ry/E), мм. */
  stiffenerThicknessMinMm: number;
  /** Проверка фактического шага рёбер; null — шаг не задан. */
  stiffenerSpacingOk: boolean | null;
  /** Свес сжатого пояса b_ef = (b_f − t_w)/2, мм. */
  flangeOverhangMm: number;
  /** Отношение свеса к толщине полки b_ef / t_f. */
  flangeSlenderness: number;
  /** Предельное отношение свеса к толщине по табл. 10 СП 16.13330.2017. */
  flangeLimit: number;
  flangePasses: boolean;
  /** Условная гибкость стержня λ̄ = λ·√(Ry / E). */
  memberReducedSlenderness: number;
  /** Использование по худшему из условий (1,0 — предел). */
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

const STEEL_E_MPA = 206_000;

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

/** Округление «наружу» до 0,1 мм — размеры рёбер назначаем в запас. */
function roundUpMm(value: number): number {
  return Math.ceil(value * 10 - 1e-9) / 10;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Проверка местной устойчивости стенки и сжатого пояса двутавра по СП 16.13330.2017.
 *
 * Стенка: λ̄_w = (h_ef / t_w)·√(Ry/E) сравнивается с предельной условной гибкостью —
 * для балки 3,5 (двусторонние швы, σ_loc = 0), 3,2 (односторонние швы) или 2,5 (есть σ_loc);
 * для сжатого элемента λ̄_uw = 1,3 + 0,15λ̄² при λ̄ ≤ 2 и 1,2 + 0,35λ̄ (не более 3,1) при λ̄ > 2.
 * Сжатый пояс: b_ef/t_f ≤ 0,5·√(E/Ry).
 */
export function checkSteelLocalStability(args: SteelLocalStabilityArgs): SteelLocalStabilityResult {
  positive(args.heightMm, 'Высота сечения h, мм');
  positive(args.webThicknessMm, 'Толщина стенки t_w, мм');
  positive(args.flangeWidthMm, 'Ширина полки b_f, мм');
  positive(args.flangeThicknessMm, 'Толщина полки t_f, мм');
  positive(args.ryMPa, 'Расчётное сопротивление стали Ry, МПа');
  const E = args.elasticModulusMPa ?? STEEL_E_MPA;
  positive(E, 'Модуль упругости стали E, МПа');

  const memberKind = args.memberKind;
  const weldType = args.weldType ?? 'double';
  const hasLocalStress = args.hasLocalStress ?? false;
  const memberSlenderness = args.memberSlenderness ?? 60;
  positive(memberSlenderness, 'Гибкость стержня λ');

  const webHeightMm = args.heightMm - 2 * args.flangeThicknessMm;
  if (webHeightMm <= 0) {
    throw new RangeError('Расчётная высота стенки h_ef ≤ 0: проверьте высоту сечения и толщину полок.');
  }
  if (args.flangeWidthMm <= args.webThicknessMm) {
    throw new RangeError('Ширина полки должна быть больше толщины стенки.');
  }

  const eps = Math.sqrt(args.ryMPa / E); // √(Ry/E)
  const webSlenderness = (webHeightMm / args.webThicknessMm) * eps;
  const memberReducedSlenderness = memberSlenderness * eps;

  // Предельная условная гибкость стенки
  let webLimit: number;
  let webLimitNote: string;
  if (memberKind === 'column') {
    webLimit = memberReducedSlenderness <= 2
      ? 1.3 + 0.15 * memberReducedSlenderness ** 2
      : Math.min(3.1, 1.2 + 0.35 * memberReducedSlenderness);
    webLimitNote = memberReducedSlenderness <= 2
      ? 'λ̄_uw = 1,3 + 0,15·λ̄² (λ̄ ≤ 2), табл. 22 СП 16.13330.2017'
      : 'λ̄_uw = 1,2 + 0,35·λ̄ ≤ 3,1 (λ̄ > 2), табл. 22 СП 16.13330.2017';
  } else if (hasLocalStress) {
    webLimit = 2.5;
    webLimitNote = '2,5 — при наличии местного напряжения σ_loc (п. 8.5.1 СП 16.13330.2017)';
  } else if (weldType === 'single') {
    webLimit = 3.2;
    webLimitNote = '3,2 — односторонние поясные швы, σ_loc = 0 (п. 8.5.1 СП 16.13330.2017)';
  } else {
    webLimit = 3.5;
    webLimitNote = '3,5 — двусторонние поясные швы, σ_loc = 0 (п. 8.5.1 СП 16.13330.2017)';
  }

  const webPasses = webSlenderness <= webLimit + 1e-9;
  const stiffenersRequired = !webPasses;

  // Рёбра жёсткости: шаг и минимальные размеры (п. 8.5.9 СП 16.13330.2017)
  const stiffenerSpacingMaxMm = Math.round(2 * webHeightMm);
  const stiffenerWidthMinMm = round1(weldType === 'single' ? webHeightMm / 24 + 40 : webHeightMm / 30 + 25);
  const stiffenerThicknessMinMm = roundUpMm(2 * stiffenerWidthMinMm * eps);
  const spacingGiven = typeof args.stiffenerSpacingMm === 'number' && Number.isFinite(args.stiffenerSpacingMm) && args.stiffenerSpacingMm > 0;
  const stiffenerSpacingOk = spacingGiven
    ? (args.stiffenerSpacingMm as number) <= stiffenerSpacingMaxMm + 1e-9
    : null;

  // Свес сжатого пояса
  const flangeOverhangMm = (args.flangeWidthMm - args.webThicknessMm) / 2;
  const flangeSlenderness = flangeOverhangMm / args.flangeThicknessMm;
  const flangeLimit = 0.5 / eps; // b_ef/t_f ≤ 0,5·√(E/Ry)
  const flangePasses = flangeSlenderness <= flangeLimit + 1e-9;

  const utilization = Math.max(webSlenderness / webLimit, flangeSlenderness / flangeLimit);
  const passes = webPasses && flangePasses && stiffenerSpacingOk !== false;

  const warnings: string[] = [
    'Расчёт оценочный: условная гибкость стенки и свес пояса проверены по СП 16.13330.2017 (действующая редакция: пп. 7.3.8, 8.5.1, 8.5.9, табл. 10, 22). Пределы приняты по своду: λ̄_uw = 3,5 (двусторонние поясные швы, σ_loc = 0), 3,2 (односторонние швы), 2,5 (есть σ_loc); для сжатого элемента λ̄_uw = 1,3 + 0,15·λ̄² при λ̄ ≤ 2 и 1,2 + 0,35·λ̄ ≤ 3,1 (табл. 22); свес b_ef/t_f ≤ 0,5·√(E/Ry); рёбра a ≤ 2h_ef, b_r ≥ h_ef/30 + 25, t_r ≥ 2b_r·√(Ry/E). Проверка отсека стенки по п. 8.5.2 (σ_cr, τ_cr, σ_loc,cr) этим расчётом не заменяется — уточняйте по рабочей документации КМ и ППР.',
  ];
  if (memberKind === 'column') {
    warnings.push('Для сжатого элемента поперечные рёбра не повышают местную устойчивость стенки: при недоборе увеличьте t_w или поставьте продольное ребро жёсткости.');
  }
  if (!webPasses) {
    warnings.push(
      `Местная устойчивость стенки не обеспечена: λ̄_w = ${webSlenderness.toFixed(2)} > λ̄_uw = ${webLimit.toFixed(2)}. `
      + `Варианты: увеличить t_w до ${Math.ceil(webHeightMm * eps / webLimit * 10) / 10} мм, `
      + (memberKind === 'beam'
        ? `поставить поперечные рёбра с шагом ≤ ${stiffenerSpacingMaxMm} мм.`
        : 'поставить продольное ребро по стенке.'),
    );
  }
  if (stiffenersRequired && memberKind === 'beam') {
    warnings.push(
      `Требуются поперечные рёбра жёсткости: шаг a ≤ 2h_ef = ${stiffenerSpacingMaxMm} мм, `
      + `ширина выступающей части b_r ≥ ${stiffenerWidthMinMm} мм (${weldType === 'single' ? 'h_ef/24 + 40' : 'h_ef/30 + 25'}), `
      + `толщина t_r ≥ 2b_r·√(Ry/E) = ${stiffenerThicknessMinMm} мм (п. 8.5.9 СП 16.13330.2017).`,
    );
  }
  if (stiffenerSpacingOk === false) {
    warnings.push(`Шаг рёбер ${args.stiffenerSpacingMm} мм превышает допустимый ${stiffenerSpacingMaxMm} мм (a ≤ 2h_ef) — добавьте промежуточное ребро.`);
  }
  if (!flangePasses) {
    warnings.push(
      `Свес сжатого пояса не проходит: b_ef/t_f = ${flangeSlenderness.toFixed(1)} > ${flangeLimit.toFixed(1)}. `
      + `Уменьшите свес до ${Math.floor(flangeLimit * args.flangeThicknessMm)} мм (или увеличьте t_f до ${Math.ceil(flangeOverhangMm / flangeLimit * 10) / 10} мм).`,
    );
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётная высота стенки',
      formula: 'h_ef = h − 2·t_f',
      substitution: `h_ef = ${args.heightMm} − 2·${args.flangeThicknessMm} = ${round1(webHeightMm)} мм`,
      result: `${round1(webHeightMm)} мм`,
    },
    {
      stepTitle: 'Условная гибкость стенки',
      formula: 'λ̄_w = (h_ef / t_w)·√(Ry / E)',
      substitution: `λ̄_w = (${round1(webHeightMm)} / ${args.webThicknessMm})·√(${args.ryMPa} / ${E}) = ${webSlenderness.toFixed(3)}`,
      result: `${webSlenderness.toFixed(2)}`,
      clauseRef: 'СП 16.13330.2017 п. 8.5.1',
    },
    {
      stepTitle: 'Предельная условная гибкость стенки',
      formula: memberKind === 'column' ? 'λ̄_uw = f(λ̄) по табл. 22' : 'λ̄_uw по п. 8.5.1 (3,5 / 3,2 / 2,5)',
      substitution: `${webLimitNote}${memberKind === 'column' ? `; λ̄ = ${memberSlenderness}·√(${args.ryMPa}/${E}) = ${memberReducedSlenderness.toFixed(3)}` : ''}`,
      result: `${webLimit.toFixed(2)}`,
      clauseRef: memberKind === 'column' ? 'СП 16.13330.2017 табл. 22' : 'СП 16.13330.2017 п. 8.5.1',
    },
    {
      stepTitle: 'Проверка местной устойчивости стенки',
      formula: 'λ̄_w ≤ λ̄_uw',
      substitution: `${webSlenderness.toFixed(2)} ≤ ${webLimit.toFixed(2)} — ${webPasses ? 'выполняется' : 'не выполняется'}`,
      result: webPasses ? 'устойчивость стенки обеспечена' : 'требуются рёбра / увеличение t_w',
      clauseRef: 'СП 16.13330.2017 п. 8.5.1',
    },
    {
      stepTitle: 'Свес сжатого пояса',
      formula: 'b_ef/t_f = ((b_f − t_w)/2)/t_f ≤ 0,5·√(E/Ry)',
      substitution: `b_ef/t_f = ((${args.flangeWidthMm} − ${args.webThicknessMm})/2)/${args.flangeThicknessMm} = ${flangeSlenderness.toFixed(2)} ≤ ${flangeLimit.toFixed(2)}`,
      result: flangePasses ? 'полка устойчива' : 'свес полки превышает предел',
      clauseRef: 'СП 16.13330.2017 п. 7.3.8, табл. 10',
    },
    {
      stepTitle: 'Поперечные рёбра жёсткости',
      formula: 'a ≤ 2h_ef; b_r ≥ h_ef/30 + 25 (h_ef/24 + 40); t_r ≥ 2b_r·√(Ry/E)',
      substitution: `a ≤ ${stiffenerSpacingMaxMm} мм; b_r ≥ ${stiffenerWidthMinMm} мм; t_r ≥ ${stiffenerThicknessMinMm} мм`,
      result: stiffenersRequired ? 'рёбра обязательны' : 'рёбра по расчёту не требуются',
      clauseRef: 'СП 16.13330.2017 п. 8.5.9',
    },
  ];

  return {
    memberKind,
    webHeightMm: round1(webHeightMm),
    webSlenderness,
    webLimit,
    webLimitNote,
    webPasses,
    stiffenersRequired,
    stiffenerSpacingMaxMm,
    stiffenerWidthMinMm,
    stiffenerThicknessMinMm,
    stiffenerSpacingOk,
    flangeOverhangMm: round1(flangeOverhangMm),
    flangeSlenderness,
    flangeLimit,
    flangePasses,
    memberReducedSlenderness,
    utilization,
    passes,
    warnings,
    steps,
  };
}


// =========================================================================
// ПРОВЕРКА УСТОЙЧИВОСТИ ОТСЕКА СТЕНКИ ПО П. 8.5.2 СП 16.13330.2017
// =========================================================================

/** Способ опоры/нагружения сжатого пояса для коэффициента β (табл. 13 СП 16.13330). */
export type SteelWebPanelFlangeSupport = 'other' | 'crane-rail-free' | 'rail-welded-or-slab';

export const STEEL_WEB_PANEL_SUPPORT_LABELS: Record<SteelWebPanelFlangeSupport, string> = {
  other: 'Прочие балки (β = 0,8)',
  'crane-rail-free': 'Крановые пути, рельс не приварен (β = 2,0)',
  'rail-welded-or-slab': 'Рельс приварен / непрерывное опирание плит (β → ∞)',
};

const STEEL_WEB_PANEL_BETA: Record<SteelWebPanelFlangeSupport, number> = {
  other: 0.8,
  'crane-rail-free': 2.0,
  'rail-welded-or-slab': 1e6,
};

// Таблица 12 СП 16.13330: c_cr для сварных поясных соединений в зависимости от δ
const CCR_TABLE_12_DELTA = [0.8, 1.0, 2.0, 4.0, 6.0, 10.0, 30.0] as const;
const CCR_TABLE_12 = [30.0, 31.5, 33.3, 34.6, 34.8, 35.1, 35.5] as const;

// Таблица 16 СП 16.13330: c_cr при a/h_ef > 0,8 (первая точка — по табл. 12)
const CCR_TABLE_16_RATIO = [0.8, 0.9, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0] as const;
const CCR_TABLE_16_VALUES = [30.0, 37.0, 39.2, 45.2, 52.8, 62.0, 72.6, 84.7] as const;

// Таблица 14 СП 16.13330: c1 по ρ = 1,04·l_ef/h_ef и a/h_ef
const C1_RATIO = [0.5, 0.6, 0.67, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 2.0] as const;
const C1_RHO = [0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40] as const;
const C1_TABLE: readonly (readonly number[])[] = [
  [56.7, 46.6, 41.8, 34.9, 28.5, 24.5, 21.7, 19.5, 17.7, 16.2],
  [38.9, 31.3, 27.9, 23.0, 18.6, 16.2, 14.6, 13.6, 12.7, 12.0],
  [33.9, 26.7, 23.5, 19.2, 15.4, 13.3, 12.1, 11.3, 10.7, 10.2],
  [30.6, 24.9, 20.3, 16.2, 12.9, 11.1, 10.0, 9.4, 9.0, 8.7],
  [28.9, 21.6, 18.5, 14.5, 11.3, 9.6, 8.7, 8.1, 7.8, 7.6],
  [28.0, 20.6, 17.4, 13.4, 10.2, 8.6, 7.7, 7.2, 6.9, 6.7],
  [27.4, 20.0, 16.8, 12.7, 9.5, 7.9, 7.0, 6.6, 6.3, 6.1],
];

// Таблица 15 СП 16.13330: c2 по δ и a/h_ef
const C2_RATIO = [0.5, 0.6, 0.67, 0.8, 1.0, 1.2, 1.4, 1.6] as const;
const C2_DELTA = [1, 2, 4, 6, 10, 30] as const;
const C2_TABLE: readonly (readonly number[])[] = [
  [1.56, 1.56, 1.56, 1.56, 1.56, 1.56, 1.56, 1.56],
  [1.64, 1.64, 1.64, 1.67, 1.76, 1.82, 1.84, 1.85],
  [1.66, 1.67, 1.69, 1.75, 1.88, 2.01, 2.09, 2.12],
  [1.67, 1.68, 1.70, 1.77, 1.92, 2.08, 2.19, 2.26],
  [1.68, 1.69, 1.71, 1.78, 1.96, 2.14, 2.28, 2.38],
  [1.68, 1.70, 1.72, 1.80, 1.99, 2.20, 2.38, 2.52],
];

function interpLinear(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]) return ys[0];
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
  for (let i = 1; i < xs.length; i += 1) {
    if (x <= xs[i]) {
      const t = (x - xs[i - 1]) / (xs[i] - xs[i - 1]);
      return ys[i - 1] + t * (ys[i] - ys[i - 1]);
    }
  }
  return ys[ys.length - 1];
}

function interp2D(
  rowXs: readonly number[],
  colXs: readonly number[],
  table: readonly (readonly number[])[],
  rowX: number,
  colX: number,
): number {
  const clampedCol = Math.min(colXs[colXs.length - 1], Math.max(colXs[0], colX));
  const cols = rowXs.map((_, rowIndex) => interpLinear(colXs, table[rowIndex], clampedCol));
  return interpLinear(rowXs, cols, rowX);
}

export interface SteelWebPanelArgs {
  heightMm: number;
  webThicknessMm: number;
  flangeWidthMm: number;
  flangeThicknessMm: number;
  ryMPa: number;
  /** Изгибающий момент в пределах отсека M, кН·м (среднее значение). */
  momentKNM: number;
  /** Поперечная сила в пределах отсека Q, кН (среднее значение). */
  shearForceKN: number;
  /** Расстояние между осями поперечных рёбер жёсткости a, мм. */
  panelLengthMm: number;
  weldType?: SteelWeldSeamType;
  flangeSupport?: SteelWebPanelFlangeSupport;
  /** Сосредоточенная нагрузка на пояс F, кН (для местного напряжения σ_loc). */
  localForceKN?: number;
  /** Условная длина распределения нагрузки l_ef, мм (по п. 8.2.2 СП 16.13330). */
  localLoadLengthMm?: number;
  gammaC?: number;
  elasticModulusMPa?: number;
}

export interface SteelWebPanelResult {
  webHeightMm: number;
  panelLengthMm: number;
  webSlenderness: number;
  webSlendernessLimit: number;
  checkRequired: boolean;
  lambdaEf: number;
  mu: number;
  delta: number;
  ccr: number;
  sigmaMPa: number;
  tauMPa: number;
  sigmaLocMPa: number;
  sigmaCrMPa: number;
  tauCrMPa: number;
  sigmaLocCrMPa: number;
  /** σ/σ_cr + σ_loc/σ_loc,cr. */
  normalUtilization: number;
  shearUtilization: number;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Проверка устойчивости отсека стенки балки по СП 16.13330.2017 п. 8.5.2—8.5.5 (условие 80):
 * (1/γc)·√((σ/σ_cr + σ_loc/σ_loc,cr)² + (τ/τ_cr)²) ≤ 1,
 * σ_cr = c_cr·Ry/λ̄_w² (табл. 12, 16), σ_loc,cr = c1·c2·Ry/λ̄_w² (табл. 14, 15),
 * τ_cr = 10,3·(1 + 0,76/μ²)·Rs/λ̄_ef², Rs = 0,58·Ry.
 * Расчёт оценочный: усилия приняты постоянными в отсеке, без продольных рёбер; δ = β·(b_f/t_f)·λ̄_w.
 */
export function checkSteelWebPanel(args: SteelWebPanelArgs): SteelWebPanelResult {
  positive(args.heightMm, 'Высота сечения h, мм');
  positive(args.webThicknessMm, 'Толщина стенки t_w, мм');
  positive(args.flangeWidthMm, 'Ширина полки b_f, мм');
  positive(args.flangeThicknessMm, 'Толщина полки t_f, мм');
  positive(args.ryMPa, 'Расчётное сопротивление стали Ry, МПа');
  positive(args.panelLengthMm, 'Шаг поперечных рёбер a, мм');
  if (!Number.isFinite(args.momentKNM)) throw new RangeError('Изгибающий момент M: значение должно быть конечным.');
  if (!Number.isFinite(args.shearForceKN)) throw new RangeError('Поперечная сила Q: значение должно быть конечным.');
  const E = args.elasticModulusMPa ?? STEEL_E_MPA;
  positive(E, 'Модуль упругости стали E, МПа');
  const gammaC = args.gammaC ?? 1;
  positive(gammaC, 'Коэффициент условий работы γc');
  const localForceKN = args.localForceKN ?? 0;
  if (!Number.isFinite(localForceKN) || localForceKN < 0) throw new RangeError('Сосредоточенная нагрузка F не может быть отрицательной.');
  const weldType = args.weldType ?? 'double';
  const flangeSupport = args.flangeSupport ?? 'other';

  const webHeightMm = args.heightMm - 2 * args.flangeThicknessMm;
  if (webHeightMm <= 0) throw new RangeError('Расчётная высота стенки h_ef ≤ 0: проверьте высоту сечения и толщину полок.');
  if (args.flangeWidthMm <= args.webThicknessMm) throw new RangeError('Ширина полки должна быть больше толщины стенки.');

  let localLoadLengthMm = 0;
  if (localForceKN > 0) {
    localLoadLengthMm = args.localLoadLengthMm ?? 0;
    if (!Number.isFinite(localLoadLengthMm) || localLoadLengthMm <= 0) {
      throw new RangeError('Для местного напряжения σ_loc задайте условную длину распределения нагрузки l_ef, мм (п. 8.2.2 СП 16.13330).');
    }
  }

  const a = args.panelLengthMm;
  const t = args.webThicknessMm;
  const hef = webHeightMm;
  const eps = Math.sqrt(args.ryMPa / E);

  const lambdaW = (hef / t) * eps;
  const d = Math.min(a, hef);
  const mu = Math.max(a, hef) / d;
  const lambdaEf = (d / t) * eps;

  // Предел 8.5.1: выше — проверка отсека обязательна
  const webSlendernessLimit = localForceKN > 0 ? 2.5 : (weldType === 'single' ? 3.2 : 3.5);
  const checkRequired = lambdaW > webSlendernessLimit + 1e-9;

  // Момент инерции двутавра (без радиусов скругления)
  const h = args.heightMm;
  const bf = args.flangeWidthMm;
  const tf = args.flangeThicknessMm;
  const flangeIx = (bf * tf ** 3) / 12 + bf * tf * ((h - tf) / 2) ** 2;
  const webIx = (t * hef ** 3) / 12;
  const ixMm4 = 2 * flangeIx + webIx;
  const sigmaMPa = (Math.abs(args.momentKNM) * 1e6 * (hef / 2)) / ixMm4;
  const tauMPa = (Math.abs(args.shearForceKN) * 1000) / (t * hef);

  // Коэффициент δ по (84) и c_cr по табл. 12 / 16
  const beta = STEEL_WEB_PANEL_BETA[flangeSupport];
  const delta = beta * (bf / tf) * lambdaW;
  const ratioAH = a / hef;
  const ccr = ratioAH <= 0.8
    ? interpLinear(CCR_TABLE_12_DELTA, CCR_TABLE_12, delta)
    : interpLinear(CCR_TABLE_16_RATIO, CCR_TABLE_16_VALUES, Math.min(ratioAH, 2));
  const sigmaCrMPa = (ccr * args.ryMPa) / (lambdaW * lambdaW);

  const rs = 0.58 * args.ryMPa;
  const tauCrMPa = 10.3 * (1 + 0.76 / (mu * mu)) * (rs / (lambdaEf * lambdaEf));

  let sigmaLocMPa = 0;
  let sigmaLocCrMPa = 0;
  let c1 = 0;
  let c2 = 0;
  if (localForceKN > 0) {
    sigmaLocMPa = (localForceKN * 1000) / (t * localLoadLengthMm);
    const rho = 1.04 * (localLoadLengthMm / hef);
    c1 = interp2D(C1_RHO, C1_RATIO, C1_TABLE, rho, Math.min(Math.max(ratioAH, 0.5), 2));
    c2 = interp2D(C2_DELTA, C2_RATIO, C2_TABLE, delta, Math.min(Math.max(ratioAH, 0.5), 1.6));
    sigmaLocCrMPa = (c1 * c2 * args.ryMPa) / (lambdaW * lambdaW);
  }

  const localTerm = sigmaLocMPa > 0 && sigmaLocCrMPa > 0 ? sigmaLocMPa / sigmaLocCrMPa : 0;
  const normalUtilization = sigmaMPa / sigmaCrMPa + localTerm;
  const shearUtilization = tauMPa / tauCrMPa;
  const utilization = (1 / gammaC) * Math.sqrt(normalUtilization ** 2 + shearUtilization ** 2);
  const passes = !checkRequired || utilization <= 1 + 1e-9;

  const warnings: string[] = [
    'Проверка отсека стенки оценочная (СП 16.13330.2017 п. 8.5.2—8.5.5): усилия приняты постоянными в пределах отсека, продольные рёбра и асимметрия сечения не учитываются; δ = β·(b_f/t_f)·λ̄_w, коэффициенты c_cr, c1, c2 — по табл. 12, 14, 16; τ_cr — по формуле (83). Уточняйте по рабочей документации КМ.',
  ];
  if (!checkRequired) {
    warnings.push(`Проверка отсека не требуется: λ̄_w = ${lambdaW.toFixed(2)} ≤ ${webSlendernessLimit.toFixed(1)} (п. 8.5.1 СП 16.13330); результат приведён справочно.`);
  }
  if (ratioAH > 2) {
    warnings.push(`Отношение a/h_ef = ${ratioAH.toFixed(2)} > 2 — шаг рёбер превышает 2·h_ef (п. 8.5.9 СП 16.13330), в расчёте c_cr принят по a/h_ef = 2.`);
  }
  if (checkRequired && lambdaW > 6 * Math.sqrt(args.ryMPa / Math.max(sigmaMPa, 1))) {
    warnings.push('По п. 8.5.11 СП 16.13330 при λ̄_w > 6·√(Ry/σ) требуется продольное ребро жёсткости по стенке.');
  }
  if (!passes) {
    warnings.push(`Устойчивость отсека не обеспечена: использование ${(utilization * 100).toFixed(0)} % > 100 % — уменьшите шаг рёбер a, увеличьте t_w или поставьте продольное ребро.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётная высота стенки и напряжения в отсеке',
      formula: 'h_ef = h − 2t_f;  σ = M·(h_ef/2)/I_x;  τ = Q/(t_w·h_ef)',
      substitution: `h_ef = ${args.heightMm} − 2·${tf} = ${hef.toFixed(1)} мм; I_x = ${ixMm4.toExponential(3)} мм⁴; σ = ${sigmaMPa.toFixed(1)} МПа; τ = ${tauMPa.toFixed(1)} МПа`,
      result: `σ = ${sigmaMPa.toFixed(1)} МПа · τ = ${tauMPa.toFixed(1)} МПа`,
      clauseRef: 'СП 16.13330.2017 п. 8.5.2, формулы (78), (79)',
    },
    {
      stepTitle: 'Условные гибкости стенки и отсека',
      formula: 'λ̄_w = (h_ef/t_w)·√(Ry/E);  λ̄_ef = (d/t_w)·√(Ry/E);  d = min(a; h_ef);  μ = max(a; h_ef)/d',
      substitution: `λ̄_w = (${hef.toFixed(1)}/${t})·√(${args.ryMPa}/${E}) = ${lambdaW.toFixed(3)}; d = ${d.toFixed(1)} мм; μ = ${mu.toFixed(2)}; λ̄_ef = ${lambdaEf.toFixed(3)}; предел по п. 8.5.1 — ${webSlendernessLimit.toFixed(1)}`,
      result: `λ̄_w = ${lambdaW.toFixed(2)} · λ̄_ef = ${lambdaEf.toFixed(2)}`,
      clauseRef: 'СП 16.13330.2017 п. 8.5.1—8.5.3',
    },
    {
      stepTitle: 'Критическое нормальное напряжение σ_cr',
      formula: 'δ = β·(b_f/t_f)·λ̄_w;  σ_cr = c_cr·Ry/λ̄_w² (c_cr — табл. 12 при a/h_ef ≤ 0,8, иначе табл. 16)',
      substitution: `δ = ${beta >= 1e5 ? '∞' : beta.toFixed(1)}·(${bf}/${tf})·${lambdaW.toFixed(2)} = ${delta >= 1e5 ? '∞' : delta.toFixed(2)}; c_cr = ${ccr.toFixed(2)}; σ_cr = ${ccr.toFixed(2)}·${args.ryMPa}/${(lambdaW * lambdaW).toFixed(2)} = ${sigmaCrMPa.toFixed(1)} МПа`,
      result: `${sigmaCrMPa.toFixed(1)} МПа`,
      clauseRef: 'СП 16.13330.2017 п. 8.5.4, 8.5.5, формулы (81), (84), табл. 12, 16',
    },
    {
      stepTitle: 'Критическое касательное напряжение τ_cr',
      formula: 'τ_cr = 10,3·(1 + 0,76/μ²)·(R_s/λ̄_ef²);  R_s = 0,58·Ry',
      substitution: `τ_cr = 10,3·(1 + 0,76/${mu.toFixed(2)}²)·(${(0.58 * args.ryMPa).toFixed(1)}/${(lambdaEf * lambdaEf).toFixed(2)}) = ${tauCrMPa.toFixed(1)} МПа`,
      result: `${tauCrMPa.toFixed(1)} МПа`,
      clauseRef: 'СП 16.13330.2017 п. 8.5.3, формула (83)',
    },
    {
      stepTitle: 'Местное напряжение σ_loc и σ_loc,cr',
      formula: 'σ_loc = F/(t_w·l_ef);  ρ = 1,04·l_ef/h_ef;  σ_loc,cr = c1·c2·Ry/λ̄_w² (табл. 14, 15)',
      substitution: localForceKN > 0
        ? `σ_loc = ${localForceKN}·10³/(${t}·${localLoadLengthMm}) = ${sigmaLocMPa.toFixed(1)} МПа; ρ = ${(1.04 * localLoadLengthMm / hef).toFixed(2)}; c1 = ${c1.toFixed(2)}; c2 = ${c2.toFixed(2)}; σ_loc,cr = ${sigmaLocCrMPa.toFixed(1)} МПа`
        : 'σ_loc = 0 (сосредоточенная нагрузка не задана)',
      result: localForceKN > 0 ? `${sigmaLocMPa.toFixed(1)} / ${sigmaLocCrMPa.toFixed(1)} МПа` : 'σ_loc = 0',
      clauseRef: 'СП 16.13330.2017 п. 8.5.2, 8.5.5, формула (82), табл. 14, 15',
    },
    {
      stepTitle: 'Проверка устойчивости отсека стенки',
      formula: '(1/γc)·√((σ/σ_cr + σ_loc/σ_loc,cr)² + (τ/τ_cr)²) ≤ 1',
      substitution: `(1/${gammaC})·√((${normalUtilization.toFixed(3)})² + (${shearUtilization.toFixed(3)})²) = ${utilization.toFixed(3)}`,
      result: !checkRequired
        ? `проверка не требуется (λ̄_w ≤ ${webSlendernessLimit.toFixed(1)}); справочно ${(utilization * 100).toFixed(0)} %`
        : (passes ? 'выполняется' : 'не выполняется'),
      clauseRef: 'СП 16.13330.2017 п. 8.5.3, формула (80)',
    },
  ];

  return {
    webHeightMm: round1(hef),
    panelLengthMm: a,
    webSlenderness: lambdaW,
    webSlendernessLimit,
    checkRequired,
    lambdaEf,
    mu,
    delta,
    ccr,
    sigmaMPa,
    tauMPa,
    sigmaLocMPa,
    sigmaCrMPa,
    tauCrMPa,
    sigmaLocCrMPa,
    normalUtilization,
    shearUtilization,
    utilization,
    passes,
    warnings,
    steps,
  };
}