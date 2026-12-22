import type { CalculationStep } from '../calculations/model';
import type { SteelBucklingCurve } from './normChecks';
import { lookupPhiE } from './steelEccentricTable';

/**
 * Внецентренное сжатие (сжатие с изгибом) стального элемента по СП 16.13330.2017:
 * п. 9.2.2 (формула 109) — N/(φ_e·A·Ry·γc) ≤ 1, m_ef = η·m (формула 110),
 * m = e·A/W_c, e = M/N, λ̄ = λ·√(Ry/E); φ_e — по табл. Д.3 (двойная линейная
 * интерполяция по λ̄ и m_ef, с ограничением φ_e ≤ φ по табл. Д.1), η — по табл. Д.2.
 *
 * Уточняйте по рабочей документации КМ.
 */

const STEEL_E_MPA = 206_000;

export interface SteelEccentricArgs {
  /** Продольная сжимающая сила N, кН. */
  axialForceKN: number;
  /** Изгибающий момент M в плоскости действия (в плоскости стенки), кН·м. */
  momentKNM: number;
  /** Расчётная длина l_ef в плоскости действия момента, м. */
  effectiveLengthM: number;
  /** Площадь сечения A (брутто), см². */
  areaCm2: number;
  /** Момент инерции I_x относительно оси изгиба, см⁴. */
  inertiaCm4: number;
  /** Момент сопротивления W_c для наиболее сжатого волокна, см³. */
  sectionModulusCm3: number;
  /** Расчётное сопротивление стали Ry, МПа. */
  ryMPa: number;
  /** Коэффициент условий работы γc. */
  gammaC?: number;
  /** Коэффициент влияния формы сечения η по табл. Д.2 (для двутавра в плоскости стенки 1,0). */
  shapeFactor?: number;
  /** Кривая устойчивости по табл. Д.1. */
  curve?: SteelBucklingCurve;
  /** Модуль упругости стали E, МПа. */
  elasticModulusMPa?: number;
}

export interface SteelEccentricResult {
  /** Эксцентриситет приложения силы e = M/N, мм. */
  eccentricityMm: number;
  /** Относительный эксцентриситет m = e·A/W_c. */
  relativeEccentricity: number;
  /** Приведённый относительный эксцентриситет m_ef = η·m. */
  reducedEccentricity: number;
  /** Коэффициент влияния формы сечения η. */
  shapeFactor: number;
  /** Радиус инерции i = √(I/A), см. */
  radiusCm: number;
  /** Гибкость λ = l_ef / i в плоскости действия момента. */
  slenderness: number;
  /** Условная гибкость λ̄ = λ·√(Ry/E). */
  reducedSlenderness: number;
  /** Коэффициент устойчивости φ по кривой (табл. Д.1 СП 16.13330). */
  phi: number;
  /** Коэффициент устойчивости при сжатии с изгибом φ_e (табл. Д.3 СП 16.13330). */
  phiE: number;
  /** Напряжение σ = N/A, МПа. */
  stressMPa: number;
  /** Несущая способность N_ult = φ_e·A·Ry·γc, кН. */
  capacityKN: number;
  /** Использование по худшему условию (1,0 — предел). */
  utilization: number;
  passes: boolean;
  /** Предельная гибкость [λ] по табл. 32 (180 − 60α, α = использование). */
  limitSlenderness: number;
  slendernessPasses: boolean;
  /** m_ef > 20 — по СП 16.13330 проверяют как изгибаемый элемент. */
  modelAsBeam: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/** Коэффициент устойчивости φ по формуле СП 16.13330 (табл. 7 / Д.1) для кривых a, b, c. */
function bucklingPhi(curve: SteelBucklingCurve, reducedSlenderness: number): { phi: number; alpha: number; beta: number } {
  const params: Record<SteelBucklingCurve, { alpha: number; beta: number }> = {
    a: { alpha: 0.03, beta: 0.09 },
    b: { alpha: 0.04, beta: 0.14 },
    c: { alpha: 0.04, beta: 0.25 },
  };
  const { alpha, beta } = params[curve];
  if (reducedSlenderness <= 0.4) return { phi: 1.0, alpha, beta };
  const lBar = reducedSlenderness;
  const delta = 9.87 * (1 - alpha + beta * lBar) + lBar * lBar;
  const disc = Math.max(0, delta * delta - 39.48 * lBar * lBar);
  const phi = Math.min(1.0, (0.5 * (delta - Math.sqrt(disc))) / (lBar * lBar));
  return { phi, alpha, beta };
}

/** Проверка устойчивости стальной колонны при совместном действии N и M (СП 16.13330 п. 9.2.2). */
export function checkSteelEccentricCompression(args: SteelEccentricArgs): SteelEccentricResult {
  positive(args.axialForceKN, 'Продольная сжимающая сила N, кН');
  nonNeg(args.momentKNM, 'Изгибающий момент M, кН·м');
  positive(args.effectiveLengthM, 'Расчётная длина l_ef, м');
  positive(args.areaCm2, 'Площадь сечения A, см²');
  positive(args.inertiaCm4, 'Момент инерции I_x, см⁴');
  positive(args.sectionModulusCm3, 'Момент сопротивления W_c, см³');
  positive(args.ryMPa, 'Расчётное сопротивление Ry, МПа');
  const gammaC = args.gammaC ?? 1.0;
  positive(gammaC, 'Коэффициент условий работы γc');
  const eta = args.shapeFactor ?? 1.0;
  positive(eta, 'Коэффициент влияния формы сечения η');
  const E = args.elasticModulusMPa ?? STEEL_E_MPA;
  positive(E, 'Модуль упругости стали E, МПа');
  const curve = args.curve ?? 'b';

  const eccentricityMm = (args.momentKNM * 1000) / args.axialForceKN;
  const eccentricityCm = eccentricityMm / 10;
  const relativeEccentricity = (eccentricityCm * args.areaCm2) / args.sectionModulusCm3;
  const reducedEccentricity = eta * relativeEccentricity;

  const radiusCm = Math.sqrt(args.inertiaCm4 / args.areaCm2);
  const slenderness = (args.effectiveLengthM * 100) / radiusCm;
  const reducedSlenderness = slenderness * Math.sqrt(args.ryMPa / E);

  const { phi, alpha, beta } = bucklingPhi(curve, reducedSlenderness);
  // φ_e — по табл. Д.3: двойная линейная интерполяция по λ̄ и m_ef; по примечанию 2 φ_e ≤ φ
  const table = lookupPhiE(reducedSlenderness, reducedEccentricity);
  const phiECapped = table.phiE > phi + 1e-12;
  const phiE = Math.min(phi, table.phiE);

  const stressMPa = (args.axialForceKN * 10) / args.areaCm2;
  const capacityKN = (phiE * args.areaCm2 * args.ryMPa * gammaC) / 10;
  const utilization = args.axialForceKN / capacityKN;
  const passes = utilization <= 1.0 + 1e-9;
  const modelAsBeam = reducedEccentricity > 20;
  const limitSlenderness = 180 - 60 * Math.min(1, utilization);
  const slendernessPasses = slenderness <= limitSlenderness + 1e-9;

  const fmt = (v: number, d = 2) => v.toFixed(d);
  const bracket = (lo: number, hi: number, d = 2) => (
    Math.abs(hi - lo) < 1e-9 ? fmt(lo, d) : `${fmt(lo, d)}–${fmt(hi, d)}`
  );
  const warnings: string[] = [
    'Расчёт оценочный: устойчивость внецентренно-сжатого элемента — по СП 16.13330.2017 (действующая редакция), п. 9.2.2 (формула 109), при совместном действии N и M; φ_e — по табл. Д.3 (двойная линейная интерполяция по λ̄ и m_ef, по примечанию 2 φ_e ≤ φ по табл. Д.1), η — по табл. Д.2 (введённое значение). Уточните по рабочей документации КМ.',
    `φ_e = ${fmt(phiE, 3)} принято по табл. Д.3: λ̄ = ${fmt(table.lambdaBar, 3)} (строки ${bracket(table.lambdaBrackets[0], table.lambdaBrackets[1])}), m_ef = ${fmt(table.reducedEccentricity, 3)} (столбцы ${bracket(table.mefBrackets[0], table.mefBrackets[1])})${table.rowClamped ? '; для m_ef больше последнего заполненного столбца строки принято крайнее табличное значение' : ''}${phiECapped ? `; ограничено значением φ = ${fmt(phi, 3)} (φ_e ≤ φ)` : ''}.`,
    'Прочность по п. 9.1.1 (N/(A_n·Ry·γc) ± M/(W_n·Ry·γc) ≤ 1), местная устойчивость стенки по п. 9.4 и устойчивость из плоскости действия момента проверяются отдельно (см. «СП 16 · Местная устойчивость» и «СП 16 · Устойчивость»).',
  ];
  if (table.lambdaClampedLow) {
    warnings.push(`λ̄ = ${fmt(reducedSlenderness, 3)} < 0,5 — принято λ̄ = 0,5 (начало табл. Д.3).`);
  }
  if (table.lambdaClampedHigh) {
    warnings.push(`λ̄ = ${fmt(reducedSlenderness, 3)} > ${fmt(table.lambdaBar, 1)} — значение за пределами табл. Д.3, принято крайнее табличное значение λ̄ = ${fmt(table.lambdaBar, 1)}.`);
  }
  if (table.mefClampedLow) {
    warnings.push(`m_ef = ${fmt(reducedEccentricity, 3)} < 0,1 — принято m_ef = 0,1 (табл. Д.3).`);
  }
  if (modelAsBeam) {
    warnings.push(`m_ef = ${fmt(reducedEccentricity, 2)} > 20 — по СП 16.13330.2017 устойчивость в плоскости действия момента проверяют как для изгибаемых элементов (раздел 8); φ_e в табл. Д.3 принято при m_ef = 20.`);
  }
  if (!passes) {
    warnings.push(`Устойчивость при сжатии с изгибом не обеспечена (использование ${fmt(utilization * 100, 0)}%): увеличьте сечение или уменьшите момент/эксцентриситет, либо раскрепите сжатый пояс.`);
  }
  if (!slendernessPasses) {
    warnings.push(`Гибкость λ = ${fmt(slenderness, 1)} превышает предельную [λ] = ${fmt(limitSlenderness, 1)} (табл. 32 СП 16.13330.2017: 180 − 60α, α = ${fmt(utilization, 2)}) — уменьшите расчётную длину или увеличьте радиус инерции.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Эксцентриситет приложения силы',
      formula: 'e = M / N',
      substitution: `e = ${fmt(args.momentKNM, 2)} кН·м / ${fmt(args.axialForceKN, 1)} кН = ${fmt(eccentricityMm, 1)} мм`,
      result: `${fmt(eccentricityMm, 1)} мм`,
      clauseRef: 'СП 16.13330.2017 п. 9.2.2, формула (110)',
    },
    {
      stepTitle: 'Относительный эксцентриситет',
      formula: 'm = e·A / W_c',
      substitution: `m = ${fmt(eccentricityCm, 2)} см·${fmt(args.areaCm2, 1)} см² / ${fmt(args.sectionModulusCm3, 1)} см³ = ${fmt(relativeEccentricity, 3)}`,
      result: `${fmt(relativeEccentricity, 3)}`,
      clauseRef: 'СП 16.13330.2017 п. 9.2.2, формула (110)',
    },
    {
      stepTitle: 'Приведённый относительный эксцентриситет',
      formula: 'm_ef = η·m (η — по табл. Д.2)',
      substitution: `m_ef = ${fmt(eta, 2)}·${fmt(relativeEccentricity, 3)} = ${fmt(reducedEccentricity, 3)}`,
      result: `${fmt(reducedEccentricity, 3)}`,
      clauseRef: 'СП 16.13330.2017 п. 9.2.2, формула (110), табл. Д.2',
    },
    {
      stepTitle: 'Гибкость и условная гибкость в плоскости момента',
      formula: 'i = √(I_x / A); λ = l_ef / i; λ̄ = λ·√(Ry / E)',
      substitution: `i = √(${fmt(args.inertiaCm4, 0)}/${fmt(args.areaCm2, 1)}) = ${fmt(radiusCm, 2)} см; λ = ${fmt(args.effectiveLengthM * 100, 0)}/${fmt(radiusCm, 2)} = ${fmt(slenderness, 1)}; λ̄ = ${fmt(slenderness, 1)}·√(${fmt(args.ryMPa, 0)}/${E}) = ${fmt(reducedSlenderness, 3)}`,
      result: `λ = ${fmt(slenderness, 1)}; λ̄ = ${fmt(reducedSlenderness, 3)}`,
      clauseRef: 'СП 16.13330.2017 п. 9.2.2',
    },
    {
      stepTitle: 'Коэффициент устойчивости φ по кривой',
      formula: `φ — по кривой «${curve}» (табл. 7 / Д.1 СП 16.13330), α = ${alpha}, β = ${beta}`,
      substitution: `λ̄ = ${fmt(reducedSlenderness, 3)} → φ = ${fmt(phi, 3)}`,
      result: `φ = ${fmt(phi, 3)}`,
      clauseRef: 'СП 16.13330.2017 табл. Д.1',
    },
    {
      stepTitle: 'Коэффициент φ_e при сжатии с изгибом',
      formula: 'φ_e — по табл. Д.3: двойная линейная интерполяция по λ̄ и m_ef; φ_e ≤ φ (табл. Д.1)',
      substitution: `λ̄ = ${fmt(table.lambdaBar, 3)} (строки ${bracket(table.lambdaBrackets[0], table.lambdaBrackets[1])}), m_ef = ${fmt(table.reducedEccentricity, 3)} (столбцы ${bracket(table.mefBrackets[0], table.mefBrackets[1])}) → φ_e = ${fmt(table.phiE, 3)}${phiECapped ? `; принято φ_e = φ = ${fmt(phi, 3)}` : ''}`,
      result: `φ_e = ${fmt(phiE, 3)}`,
      clauseRef: 'СП 16.13330.2017 табл. Д.3',
    },
    {
      stepTitle: 'Проверка устойчивости при совместном действии N и M',
      formula: 'N / (φ_e·A·Ry·γc) ≤ 1',
      substitution: `N_ult = ${fmt(phiE, 3)}·${fmt(args.areaCm2, 1)}·${fmt(args.ryMPa, 0)}·${fmt(gammaC, 2)}/10 = ${fmt(capacityKN, 1)} кН; ${fmt(args.axialForceKN, 1)}/${fmt(capacityKN, 1)} = ${fmt(utilization, 3)} (использование ${fmt(utilization * 100, 0)}%); σ = ${fmt(stressMPa, 1)} МПа`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 16.13330.2017 п. 9.2.2, формула (109)',
    },
    {
      stepTitle: 'Предельная гибкость',
      formula: 'λ ≤ [λ] = 180 − 60α, α = N/(φ_e·A·Ry·γc)',
      substitution: `[λ] = 180 − 60·${fmt(Math.min(1, utilization), 2)} = ${fmt(limitSlenderness, 1)}; λ = ${fmt(slenderness, 1)}`,
      result: slendernessPasses ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 16.13330.2017 табл. 32',
    },
  ];

  return {
    eccentricityMm,
    relativeEccentricity,
    reducedEccentricity,
    shapeFactor: eta,
    radiusCm,
    slenderness,
    reducedSlenderness,
    phi,
    phiE,
    stressMPa,
    capacityKN,
    utilization,
    passes,
    limitSlenderness,
    slendernessPasses,
    modelAsBeam,
    warnings,
    steps,
  };
}
