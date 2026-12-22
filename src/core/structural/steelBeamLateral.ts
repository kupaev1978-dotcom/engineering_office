import type { CalculationStep } from '../calculations/model';
import type { SteelIBeamProfile } from './beamBending';

/**
 * Общая устойчивость стальной балки по СП 16.13330.2017:
 * п. 8.4.4 (табл. 11) — проверка по φ_b не требуется при λ̄_b ≤ λ̄_ub;
 * иначе σ = M/(φ_b·W_c) ≤ Ry·γc с коэффициентом φ_b по приложению Ж:
 * φ_b = φ_1 при φ_1 ≤ 0,85; φ_b = 0,68 + 0,21·φ_1 ≤ 1 при φ_1 > 0,85;
 * φ_1 = ψ·(I_y/I_x)·(h/l_ef)²·(E/Ry); α = 1,54·(J_t/I_y)·(l_ef/h)²;
 * ψ = 2,25 + 0,07·α (α ≤ 40); ψ = 3,6 + 0,04·α − 3,5·10⁻⁵·α² (40 < α ≤ 400).
 *
 * Толщины стенки и полки и I_y — по сортаменту профиля (ГОСТ Р 57837-2017,
 * заменён ГОСТ 35087-2024; СТО АСЧМ 20-93, ГОСТ 8240-97, ГОСТ 30245-2012,
 * ГОСТ 8509-93); если толщин в сортаменте нет — оценка по площади сечения
 * (t_f/t_w = 1,47, поправка на радиусы сопряжений 0,93). J_t — по тонкостенной
 * формуле, ψ — по формуле приложения Ж. Расчёт оценочный: уточняйте по сортаменту
 * и рабочей документации КМ, ППР.
 */

const STEEL_E_MPA = 206_000;

export interface SteelBeamLateralArgs {
  profile: SteelIBeamProfile;
  /** Изгибающий момент M в рассматриваемом сечении, кН·м. */
  momentKNM: number;
  /** Расчётная длина сжатого пояса между закреплениями l_ef, м. */
  effectiveLengthM: number;
  /** Расчётное сопротивление стали Ry, МПа. */
  ryMPa: number;
  gammaC?: number;
  elasticModulusMPa?: number;
  /** Нагрузка приложена к верхнему поясу (по умолчанию да). */
  loadToTopFlange?: boolean;
  /** Толщина стенки по сортаменту, мм (иначе — оценка по площади). */
  webThicknessMm?: number;
  /** Толщина полки по сортаменту, мм. */
  flangeThicknessMm?: number;
}

export interface SteelBeamLateralResult {
  /** Момент инерции свободного пояса / слабой оси I_y, см⁴ (оценка). */
  inertiaYCm4: number;
  /** Крутильная постоянная Сен-Венана J_t, см⁴ (оценка). */
  torsionCm4: number;
  webThicknessMm: number;
  flangeThicknessMm: number;
  thicknessEstimated: boolean;
  /** Условие п. 8.4.4: λ̄_b = (l_ef/b)·√(Ry/E). */
  lambdaBarB: number;
  /** Предельное λ̄_ub по табл. 11. */
  lambdaBarLimit: number;
  /** Проверка по φ_b не требуется (условие п. 8.4.4 выполнено). */
  checkNotRequired: boolean;
  /** Параметр α приложения Ж. */
  alpha: number;
  /** Коэффициент ψ приложения Ж. */
  psi: number;
  /** Коэффициент φ_1 приложения Ж. */
  phi1: number;
  /** Коэффициент устойчивости при изгибе φ_b. */
  phiB: number;
  /** Напряжение без редукции: σ = M/W_c, МПа. */
  stressWithoutPhiBMPa: number;
  /** Напряжение с учётом φ_b: σ = M/(φ_b·W_c), МПа. */
  stressMPa: number;
  /** Использование по общей устойчивости: σ/(Ry·γc). */
  stressRatio: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Толщины стенки и полки: ввод, сортамент профиля или оценка по площади (t_f/t_w = 1,47, поправка на радиусы 0,93). */
function resolveThicknesses(profile: SteelIBeamProfile, args: SteelBeamLateralArgs): { twMm: number; tfMm: number; estimated: boolean } {
  const givenTw = args.webThicknessMm ?? profile.webThicknessMm;
  const givenTf = args.flangeThicknessMm ?? profile.flangeThicknessMm;
  if (givenTw !== undefined && givenTf !== undefined) {
    positive(givenTw, 'Толщина стенки t_w, мм');
    positive(givenTf, 'Толщина полки t_f, мм');
    return { twMm: givenTw, tfMm: givenTf, estimated: false };
  }
  const hMm = profile.hMm;
  const bMm = profile.bMm;
  // Поправка 0,93 учитывает площадь сопряжений полок со стенкой (радиусы); калибровка по 16Б1, 18Б1 и 30Б1 ГОСТ Р 57837-2017
  const areaMm2 = profile.areaCm2 * 100 * 0.93;

  if (profile.family === 'tube') {
    const disc = Math.max(0, (bMm + hMm) ** 2 - 4 * areaMm2);
    const t = ((bMm + hMm) - Math.sqrt(disc)) / 4;
    const tw = givenTw ?? round1(Math.max(1, t));
    const tf = givenTf ?? round1(Math.max(1, t));
    return { twMm: tw, tfMm: tf, estimated: givenTw === undefined || givenTf === undefined };
  }
  if (profile.family === 'angle') {
    const disc = Math.max(0, (bMm + hMm) ** 2 - 4 * areaMm2);
    const t = ((bMm + hMm) - Math.sqrt(disc)) / 2;
    const tw = givenTw ?? round1(Math.max(1, t));
    const tf = givenTf ?? round1(Math.max(1, t));
    return { twMm: tw, tfMm: tf, estimated: givenTw === undefined || givenTf === undefined };
  }

  // Двутавр и швеллер: A = 2·b·t_f + (h − 2·t_f)·t_w при t_f = 1,47·t_w
  const k = 1.47;
  const bCoef = 2 * bMm * k + hMm;
  const disc = Math.max(0, bCoef * bCoef - 8 * k * areaMm2);
  const root = (bCoef - Math.sqrt(disc)) / (4 * k);
  const tw = givenTw ?? round1(Math.max(1, root > 0.5 ? root : bMm / 20));
  const tf = givenTf ?? round1(Math.max(1, root > 0.5 ? root * k : (bMm / 20) * k));
  return { twMm: tw, tfMm: tf, estimated: givenTw === undefined || givenTf === undefined };
}

/** Момент инерции слабой оси I_y, мм⁴ (оценка по прямоугольникам сечения). */
function estimateInertiaY(profile: SteelIBeamProfile, twMm: number, tfMm: number): number {
  const hMm = profile.hMm;
  const bMm = profile.bMm;
  if (profile.family === 'tube') {
    // Замкнутое сечение: I_y ≈ I_x·(b/h) (тонкостенная оценка)
    return profile.ixCm4 * 1e4 * (bMm / hMm);
  }
  if (profile.family === 'angle') {
    // Уголок: вертикальная и горизонтальная полки, центр тяжести по площади
    const aV = (hMm - tfMm) * twMm;
    const xV = twMm / 2;
    const aH = bMm * tfMm;
    const xH = bMm / 2;
    const total = aV + aH;
    const xBar = (aV * xV + aH * xH) / total;
    const iV = ((hMm - tfMm) * twMm ** 3) / 12 + aV * (xV - xBar) ** 2;
    const iH = (tfMm * bMm ** 3) / 12 + aH * (xH - xBar) ** 2;
    return iV + iH;
  }
  if (profile.family === 'channel') {
    // Швеллер: стенка у обушка и две полки, центр тяжести по площади
    const web = twMm * (hMm - 2 * tfMm);
    const xWeb = twMm / 2;
    const flange = tfMm * bMm;
    const xFlange = bMm / 2;
    const total = web + 2 * flange;
    const xBar = (web * xWeb + 2 * flange * xFlange) / total;
    const iWeb = ((hMm - 2 * tfMm) * twMm ** 3) / 12 + web * (xWeb - xBar) ** 2;
    const iFlange = (tfMm * bMm ** 3) / 12 + flange * (xFlange - xBar) ** 2;
    return iWeb + 2 * iFlange;
  }
  // Двутавр: две полки + стенка
  return (tfMm * bMm ** 3) / 6 + (twMm ** 3 * (hMm - 2 * tfMm)) / 12;
}

/** Крутильная постоянная Сен-Венана J_t, мм⁴. */
function estimateTorsion(profile: SteelIBeamProfile, twMm: number, tfMm: number): number {
  const hMm = profile.hMm;
  const bMm = profile.bMm;
  if (profile.family === 'tube') {
    // Тонкостенное замкнутое сечение: J_t = 2·A_m²·t/((h−t)+(b−t))
    const t = (twMm + tfMm) / 2;
    const aM = (hMm - t) * (bMm - t);
    return (2 * aM * aM * t) / ((hMm - t) + (bMm - t));
  }
  if (profile.family === 'angle') {
    return (bMm * tfMm ** 3 + (hMm - tfMm) * twMm ** 3) / 3;
  }
  return (2 * bMm * tfMm ** 3 + (hMm - 2 * tfMm) * twMm ** 3) / 3;
}

/** Коэффициент ψ приложения Ж СП 16.13330. */
function psiByAlpha(alpha: number): number {
  if (alpha <= 40) return 2.25 + 0.07 * alpha;
  if (alpha <= 400) return 3.6 + 0.04 * alpha - 3.5e-5 * alpha * alpha;
  return 3.6 + 0.04 * 400 - 3.5e-5 * 400 * 400; // ψ = 14,0 при α > 400
}

/**
 * Проверка общей устойчивости стальной балки:
 * условие п. 8.4.4 (λ̄_b ≤ λ̄_ub) — расчёт по φ_b не требуется;
 * иначе σ = M/(φ_b·W_c) ≤ Ry·γc с φ_b по приложению Ж.
 */
export function checkSteelBeamLateral(args: SteelBeamLateralArgs): SteelBeamLateralResult {
  const profile = args.profile;
  nonNeg(args.momentKNM, 'Изгибающий момент M, кН·м');
  positive(args.effectiveLengthM, 'Расчётная длина сжатого пояса l_ef, м');
  positive(args.ryMPa, 'Расчётное сопротивление стали Ry, МПа');
  const gammaC = args.gammaC ?? 1;
  positive(gammaC, 'Коэффициент условий работы γc');
  const E = args.elasticModulusMPa ?? STEEL_E_MPA;
  positive(E, 'Модуль упругости стали E, МПа');
  const loadToTop = args.loadToTopFlange ?? true;

  const { twMm, tfMm, estimated } = resolveThicknesses(profile, args);
  const sortamentIy = profile.iyCm4 !== undefined && profile.iyCm4 > 0 ? profile.iyCm4 : null;
  const inertiaYMm4 = sortamentIy !== null ? sortamentIy * 1e4 : Math.max(1, estimateInertiaY(profile, twMm, tfMm));
  const torsionMm4 = Math.max(1e-6, estimateTorsion(profile, twMm, tfMm));
  const inertiaCm4 = inertiaYMm4 / 1e4;
  const torsionCm4 = torsionMm4 / 1e4;

  const lMm = args.effectiveLengthM * 1000;
  const lambdaBarB = (lMm / profile.bMm) * Math.sqrt(args.ryMPa / E);
  const bOverTf = profile.bMm / tfMm;
  const lambdaBarLimit = loadToTop
    ? 0.35 + 0.0032 * bOverTf + (0.76 - 0.02 * bOverTf) * (profile.bMm / profile.hMm)
    : 0.57 + 0.0032 * bOverTf + (0.42 - 0.02 * bOverTf) * (profile.bMm / profile.hMm);
  const checkNotRequired = lambdaBarB <= lambdaBarLimit + 1e-9;

  const alpha = 1.54 * (torsionMm4 / inertiaYMm4) * (lMm / profile.hMm) ** 2;
  const psi = psiByAlpha(alpha);
  const phi1 = psi * ((inertiaYMm4 / 1e4) / profile.ixCm4) * (profile.hMm / lMm) ** 2 * (E / args.ryMPa);
  const phiB = phi1 <= 0.85 ? phi1 : Math.min(1, 0.68 + 0.21 * phi1);

  const stressWithoutPhiBMPa = args.momentKNM > 0 ? (args.momentKNM * 1000) / profile.wxCm3 : 0;
  const stressMPa = args.momentKNM > 0 ? (args.momentKNM * 1000) / (phiB * profile.wxCm3) : 0;
  const stressRatio = stressMPa / (args.ryMPa * gammaC);
  const passes = checkNotRequired || stressRatio <= 1 + 1e-9;

  const fmt = (v: number, d = 2) => v.toFixed(d);
  const warnings: string[] = [
    'Общая устойчивость балки — по СП 16.13330.2017 (действующая редакция): п. 8.4.4 (табл. 11) и приложение Ж (α, ψ, φ₁, φ_b). Характеристики сечения — по сортаменту (ГОСТ Р 57837-2017 / ГОСТ 35087-2024, ГОСТ 8240-97, ГОСТ 30245-2012, ГОСТ 8509-93); J_t — по тонкостенной формуле, уточните по рабочей документации КМ.',
  ];
  if (estimated) {
    warnings.push(`Толщины стенки и полки в сортаменте не заданы и оценены по площади: t_w ≈ ${fmt(twMm, 1)} мм, t_f ≈ ${fmt(tfMm, 1)} мм (t_f/t_w = 1,47, поправка на радиусы сопряжений 0,93) — подставьте значения по ГОСТ 35087-2024 / ГОСТ 8240-97 / ГОСТ 30245-2012 / ГОСТ 8509-93.`);
  }
  if (checkNotRequired) {
    warnings.push(`Условие п. 8.4.4 выполнено: λ̄_b = ${fmt(lambdaBarB, 2)} ≤ λ̄_ub = ${fmt(lambdaBarLimit, 2)} — проверка по φ_b не требуется; расчёт по φ_b приведён справочно (φ_b = ${fmt(phiB, 3)}).`);
  } else if (!passes) {
    warnings.push(`Общая устойчивость не обеспечена: σ = M/(φ_b·W_c) = ${fmt(stressMPa, 1)} МПа > Ry·γc = ${fmt(args.ryMPa * gammaC, 1)} МПа (φ_b = ${fmt(phiB, 3)} при λ̄_b = ${fmt(lambdaBarB, 2)}; без редукции σ = ${fmt(stressWithoutPhiBMPa, 1)} МПа). Раскрепите сжатый пояс (уменьшите l_ef), увеличьте W_x или ширину пояса b.`);
  }
  if (phi1 > 1.2 && !checkNotRequired) {
    warnings.push('φ₁ > 1,2 — сечение близко к сплошному по устойчивости; проверка по п. 8.4.4 могла бы быть выполнена при раскреплении пояса.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Условие п. 8.4.4 — проверка по φ_b не требуется',
      formula: 'λ̄_b = (l_ef / b)·√(Ry / E) ≤ λ̄_ub (табл. 11)',
      substitution: `λ̄_b = (${fmt(lMm, 0)}/${fmt(profile.bMm, 0)})·√(${fmt(args.ryMPa, 0)}/${fmt(E, 0)}) = ${fmt(lambdaBarB, 2)}; `
        + `λ̄_ub = 0,35 + 0,0032·b/t_f + (0,76 − 0,02·b/t_f)·b/h = ${fmt(lambdaBarLimit, 3)} (${loadToTop ? 'нагрузка к верхнему поясу' : 'к нижнему поясу'})`,
      result: checkNotRequired ? 'проверка по φ_b не требуется' : 'требуется расчёт по φ_b',
      clauseRef: 'СП 16.13330.2017 п. 8.4.4, табл. 11',
    },
    {
      stepTitle: 'Характеристики сечения: I_y и J_t',
      formula: 'I_y — по прямоугольникам сечения (оценка); J_t = Σ(b·t³)/3; для трубы J_t = 2·A_m²·t/((h−t)+(b−t))',
      substitution: `I_y ≈ ${fmt(inertiaCm4, 1)} см⁴; J_t ≈ ${fmt(torsionCm4, 2)} см⁴ (t_w = ${fmt(twMm, 1)} мм, t_f = ${fmt(tfMm, 1)} мм${estimated ? ', оценка по A' : ''})`,
      result: `I_y = ${fmt(inertiaCm4, 1)} см⁴; J_t = ${fmt(torsionCm4, 2)} см⁴`,
      clauseRef: 'СП 16.13330.2017 прил. Ж',
    },
    {
      stepTitle: 'Параметр α приложения Ж',
      formula: 'α = 1,54·(J_t / I_y)·(l_ef / h)²',
      substitution: `α = 1,54·(${fmt(torsionCm4, 2)}/${fmt(inertiaCm4, 1)})·(${fmt(lMm, 0)}/${fmt(profile.hMm, 0)})² = ${fmt(alpha, 2)}`,
      result: `${fmt(alpha, 2)}`,
      clauseRef: 'СП 16.13330.2017 прил. Ж',
    },
    {
      stepTitle: 'Коэффициент ψ',
      formula: 'ψ = 2,25 + 0,07·α (α ≤ 40);  ψ = 3,6 + 0,04·α − 3,5·10⁻⁵·α² (40 < α ≤ 400)',
      substitution: `α = ${fmt(alpha, 2)} → ψ = ${fmt(psi, 3)}`,
      result: `${fmt(psi, 3)}`,
      clauseRef: 'СП 16.13330.2017 прил. Ж',
    },
    {
      stepTitle: 'Коэффициент φ₁',
      formula: 'φ₁ = ψ·(I_y / I_x)·(h / l_ef)²·(E / Ry)',
      substitution: `φ₁ = ${fmt(psi, 3)}·(${fmt(inertiaCm4, 1)}/${fmt(profile.ixCm4, 0)})·(${fmt(profile.hMm, 0)}/${fmt(lMm, 0)})²·(${fmt(E, 0)}/${fmt(args.ryMPa, 0)}) = ${fmt(phi1, 3)}`,
      result: `${fmt(phi1, 3)}`,
      clauseRef: 'СП 16.13330.2017 прил. Ж',
    },
    {
      stepTitle: 'Коэффициент устойчивости при изгибе φ_b',
      formula: 'φ_b = φ₁ при φ₁ ≤ 0,85;  φ_b = 0,68 + 0,21·φ₁ ≤ 1 при φ₁ > 0,85',
      substitution: `φ₁ = ${fmt(phi1, 3)} → φ_b = ${fmt(phiB, 3)}`,
      result: `φ_b = ${fmt(phiB, 3)}`,
      clauseRef: 'СП 16.13330.2017 прил. Ж',
    },
    {
      stepTitle: 'Проверка общей устойчивости балки',
      formula: 'σ = M/(φ_b·W_c) ≤ Ry·γc',
      substitution: `σ = ${fmt(args.momentKNM, 2)}·10³/(${fmt(phiB, 3)}·${fmt(profile.wxCm3, 1)}) = ${fmt(stressMPa, 1)} МПа ≤ ${fmt(args.ryMPa * gammaC, 1)} МПа (без φ_b: ${fmt(stressWithoutPhiBMPa, 1)} МПа)`,
      result: checkNotRequired ? 'проверка по φ_b не требуется' : (passes ? 'общая устойчивость обеспечена' : 'общая устойчивость не обеспечена'),
      clauseRef: 'СП 16.13330.2017 п. 8.4, прил. Ж',
    },
  ];

  return {
    inertiaYCm4: inertiaCm4,
    torsionCm4,
    webThicknessMm: twMm,
    flangeThicknessMm: tfMm,
    thicknessEstimated: estimated,
    lambdaBarB,
    lambdaBarLimit,
    checkNotRequired,
    alpha,
    psi,
    phi1,
    phiB,
    stressWithoutPhiBMPa,
    stressMPa,
    stressRatio,
    passes,
    warnings,
    steps,
  };
}
