import type { CalculationStep } from '../calculations/model';

/**
 * Местная устойчивость элементов стального двутавра по СП 16.13330.2017:
 * условная гибкость стенки и её предельное значение, необходимость поперечных рёбер жёсткости
 * и их размеры, свес сжатого пояса.
 *
 * Пределы и формулы — по СП 16.13330.2017.2017 (действующая редакция): табл. 10, 22,
 * пп. 7.3.8, 8.5.1, 8.5.9. Расчёт оценочный: проверка отсека стенки по п. 8.5.2
 * (σ_cr, τ_cr, σ_loc,cr) этим расчётом не заменяется — уточняйте по рабочей
 * документации КМ и ППР.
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
