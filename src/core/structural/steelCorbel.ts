import type { CalculationStep } from '../calculations/model';
import { ALL_STEEL_PROFILES_CATALOG, type SteelIBeamProfile } from './beamBending';
import { checkSteelLocalStability } from './steelLocalStability';
import { checkSteelBeamLateral } from './steelBeamLateral';
import { torsionConstantMm4 } from './steelSectionTorsion';

/**
 * Стальная консоль (кронштейн) по СП 16.13330 с полным набором проверок:
 * собственный вес профиля, изгиб и срез в опорном сечении, прогиб конца консоли,
 * общая устойчивость плоской формы изгиба (табл. 11), местная устойчивость стенки и свеса полки,
 * кручение швеллера/уголка от внецентренного приложения нагрузки, сварные швы крепления.
 *
 * Толщины стенки и полки t_w/t_f берутся из ввода, сортамента профиля
 * (ГОСТ Р 57837-2017 / ГОСТ 35087-2024, ГОСТ 8240-97, ГОСТ 30245-2012, ГОСТ 8509-93)
 * или оцениваются из площади сечения (t_f/t_w = 1,47, поправка на радиусы 0,93).
 * Общая устойчивость проверяется по условию «проверка не требуется» (п. 8.4.4
 * СП 16.13330.2017), а при его нарушении — расчёт по φ_b (прил. Ж) с I_y и J_t по
 * сортаменту или оценке; кручение учтено по Сен-Венану без бимомента.
 */

export type CorbelLoadKind = 'point' | 'uniform' | 'both';

export const CORBEL_LOAD_KIND_LABELS: Record<CorbelLoadKind, string> = {
  point: 'Сосредоточенная сила на конце консоли',
  uniform: 'Равномерная нагрузка по длине',
  both: 'Сила на конце + равномерная нагрузка',
};

const GRAVITY = 9.80665;

export interface SteelCorbelArgs {
  profileId: string;
  /** Длина консоли (вылет) L, м. */
  lengthM: number;
  loadKind: CorbelLoadKind;
  /** Сосредоточенная сила P на конце, кН. */
  pointLoadKN?: number;
  /** Равномерная нагрузка q, кН/м. */
  uniformLoadKNM?: number;
  /** Учитывать собственный вес профиля (по массе из сортамента). */
  includeSelfWeight?: boolean;
  ryMPa: number;
  gammaC?: number;
  elasticModulusMPa?: number;
  /** Предельный прогиб как L/n (по умолчанию 200). */
  deflectionLimitDenom?: number;
  /** Толщина стенки по сортаменту, мм (если не задана — оценивается по площади сечения). */
  webThicknessMm?: number;
  /** Толщина полки по сортаменту, мм. */
  flangeThicknessMm?: number;
  /** Расстояние между раскреплениями сжатого пояса l_ef, м (не задано — весь вылет). */
  bracingSpacingM?: number | null;
  /** Нагрузка приложена к верхнему поясу (иначе — к нижнему). */
  loadToTopFlange?: boolean;
  /** Эксцентриситет приложения нагрузки от центра изгиба e, мм (для швеллера/уголка). */
  loadEccentricityMm?: number;
  /** Катет сварных швов крепления k_f, мм. */
  weldLegMm: number;
  /** Длина каждого из двух вертикальных швов, мм (по умолчанию высота профиля). */
  weldLengthMm?: number;
  /** Расстояние между швами (по ширине полки), мм. */
  weldSpacingMm?: number;
  /** Расчётное сопротивление углового шва по металлу шва R_wf, МПа. */
  rwfMPa: number;
  /** Расчётное сопротивление углового шва по металлу границы сплавления R_wz, МПа (по умолчанию 170). */
  rwzMPa?: number;
}

export interface SteelCorbelResult {
  profile: SteelIBeamProfile;
  selfWeightKNM: number;
  uniformTotalKNM: number;
  momentKNM: number;
  shearKN: number;
  areaMm2: number;
  sectionModulusMm3: number;
  inertiaMm4: number;
  bendingStressMPa: number;
  shearStressMPa: number;
  deflectionMm: number;
  deflectionLimitMm: number;
  /** Толщины сечения, принятые в расчёте, мм. */
  webThicknessMm: number;
  flangeThicknessMm: number;
  thicknessEstimated: boolean;
  /** Местная устойчивость стенки и свеса полки. */
  webHeightMm: number;
  webSlenderness: number;
  webLimit: number;
  webPasses: boolean;
  stiffenersRequired: boolean;
  flangeSlenderness: number;
  flangeLimit: number;
  flangePasses: boolean;
  /** Общая устойчивость плоской формы изгиба: п. 8.4.4 / табл. 11 и расчёт по φ_b (прил. Ж). */
  lateralSlenderness: number;
  lateralLimit: number;
  lateralPasses: boolean;
  /** Коэффициент устойчивости при изгибе φ_b по прил. Ж. */
  lateralPhiB: number;
  /** Напряжение с учётом φ_b: σ = M/(φ_b·W_x), МПа. */
  lateralStressMPa: number;
  /** Требуется ли расчёт по φ_b (условие п. 8.4.4 не выполнено). */
  lateralCheckRequired: boolean;
  /** Кручение несимметричного профиля: момент, касательные напряжения. */
  torsionMomentKNM: number;
  torsionStressMPa: number;
  torsionPasses: boolean;
  /** Полные касательные напряжения (срез + кручение). */
  shearTotalMPa: number;
  /** Напряжение в сварном шве от момента и среза по металлу шва, МПа. */
  weldStressMPa: number;
  /** Напряжение в сварном шве по металлу границы сплавления, МПа. */
  weldStressZMPa: number;
  rwzMPa: number;
  weldForceFromMomentKN: number;
  weldShearKN: number;
  weldLengthMm: number;
  weldSpacingMm: number;
  stressPasses: boolean;
  shearPasses: boolean;
  deflectionPasses: boolean;
  weldPassesMetal: boolean;
  weldPassesFusion: boolean;
  weldPasses: boolean;
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/** Оценка толщин стенки и полки по площади сечения: t_f = 1,47·t_w, A = 2·b·t_f + (h − 2·t_f)·t_w (поправка 0,93 на радиусы). */
export function estimateSectionThickness(profile: SteelIBeamProfile): { webThicknessMm: number; flangeThicknessMm: number } {
  const ratio = 1.47;
  const area = profile.areaCm2 * 100 * 0.93;
  const b = profile.bMm;
  const h = profile.hMm;
  // 2·ratio·x² − (2·ratio·b + h)·x + A = 0, где x = t_w
  const a = 2 * ratio;
  const bCoef = 2 * ratio * b + h;
  const disc = Math.max(0, bCoef * bCoef - 4 * a * area);
  const root = (bCoef - Math.sqrt(disc)) / (2 * a);
  const web = root > 0.5 ? root : profile.bMm / 20;
  return { webThicknessMm: Math.round(web * 10) / 10, flangeThicknessMm: Math.round(web * ratio * 10) / 10 };
}

/**
 * Проверка стальной консоли/кронштейна:
 * q_св = m·g; M = P·L + (q + q_св)·L²/2; Q = P + (q + q_св)·L;
 * σ = M/W ≤ Ry·γc; τ = 1,5·Q/A + τ_кр ≤ 0,58·Ry·γc;
 * f = P·L³/(3EI) + q·L⁴/(8EI) ≤ L/n;
 * общая устойчивость: λ̄_b = (l_ef/b)·√(Ry/E) ≤ λ̄_ub по табл. 11;
 * местная устойчивость: λ̄_w ≤ λ̄_uw и b_ef/t_f ≤ 0,5·√(E/Ry) (общий модуль СП 16);
 * кручение: M_t = Q·e; τ_кр = M_t·t/I_t (Сен-Венан).
 */
export function checkSteelCorbel(args: SteelCorbelArgs): SteelCorbelResult {
  const profile = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === args.profileId) ?? ALL_STEEL_PROFILES_CATALOG[0];
  positive(args.lengthM, 'Длина консоли L, м');
  positive(args.ryMPa, 'Расчётное сопротивление стали Ry, МПа');
  positive(args.weldLegMm, 'Катет сварного шва k_f, мм');
  positive(args.rwfMPa, 'Расчётное сопротивление шва R_wf, МПа');
  const rwzMPa = args.rwzMPa ?? 170;
  positive(rwzMPa, 'Расчётное сопротивление шва по границе сплавления R_wz, МПа');
  const gammaC = args.gammaC ?? 1;
  positive(gammaC, 'Коэффициент условий работы γc');
  const E = args.elasticModulusMPa ?? 206_000;
  positive(E, 'Модуль упругости стали E, МПа');
  const deflectionLimitDenom = args.deflectionLimitDenom ?? 200;
  positive(deflectionLimitDenom, 'Предел прогиба L/n');
  const pointLoadKN = args.loadKind === 'uniform' ? 0 : (args.pointLoadKN ?? 0);
  const uniformLoadKNM = args.loadKind === 'point' ? 0 : (args.uniformLoadKNM ?? 0);
  nonNeg(pointLoadKN, 'Сосредоточенная сила P, кН');
  nonNeg(uniformLoadKNM, 'Равномерная нагрузка q, кН/м');
  if (pointLoadKN <= 0 && uniformLoadKNM <= 0) {
    throw new RangeError('Задайте нагрузку: сосредоточенную силу P или равномерную нагрузку q.');
  }
  const includeSelfWeight = args.includeSelfWeight ?? true;
  const loadEccentricityMm = args.loadEccentricityMm ?? 0;
  nonNeg(loadEccentricityMm, 'Эксцентриситет приложения нагрузки e, мм');

  const L = args.lengthM;
  const Lmm = L * 1000;
  const areaMm2 = profile.areaCm2 * 100;
  const sectionModulusMm3 = profile.wxCm3 * 1000;
  const inertiaMm4 = profile.ixCm4 * 1e4;

  // Собственный вес профиля (масса из сортамента → кН/м)
  const selfWeightKNM = includeSelfWeight ? (profile.massKgPerM / 1000) * GRAVITY : 0;
  const uniformTotalKNM = uniformLoadKNM + selfWeightKNM;

  const momentKNM = pointLoadKN * L + (uniformTotalKNM * L * L) / 2;
  const shearKN = pointLoadKN + uniformTotalKNM * L;
  const bendingStressMPa = (momentKNM * 1e6) / sectionModulusMm3;

  // Толщины сечения: по вводу, сортаменту профиля или оценка по площади
  const estimated = estimateSectionThickness(profile);
  const givenTw = args.webThicknessMm ?? profile.webThicknessMm;
  const givenTf = args.flangeThicknessMm ?? profile.flangeThicknessMm;
  const webThicknessMm = givenTw ?? estimated.webThicknessMm;
  const flangeThicknessMm = givenTf ?? estimated.flangeThicknessMm;
  positive(webThicknessMm, 'Толщина стенки t_w, мм');
  positive(flangeThicknessMm, 'Толщина полки t_f, мм');
  const thicknessEstimated = givenTw === undefined || givenTf === undefined;

  // Кручение: Сен-Венан, J_t = Σ(a·b³/3)·(1 − 0,63·b/a + 0,052·(b/a)⁵); M_t = Q·e
  const torsionalConstantMm4 = Math.max(
    1e-6,
    torsionConstantMm4(profile, webThicknessMm, flangeThicknessMm),
  );
  const torsionMomentKNM = loadEccentricityMm > 0 ? (shearKN * loadEccentricityMm) / 1000 : 0;
  const maxThicknessMm = Math.max(webThicknessMm, flangeThicknessMm);
  const torsionStressMPa = torsionMomentKNM > 0
    ? (torsionMomentKNM * 1e6 * maxThicknessMm) / torsionalConstantMm4
    : 0;
  const shearStressMPa = (1.5 * shearKN * 1000) / areaMm2;
  const shearTotalMPa = shearStressMPa + torsionStressMPa;
  const shearLimitMPa = 0.58 * args.ryMPa * gammaC;

  const pointDeflectionMm = pointLoadKN > 0 ? (pointLoadKN * 1000 * Lmm ** 3) / (3 * E * inertiaMm4) : 0;
  const uniformDeflectionMm = uniformTotalKNM > 0 ? (uniformTotalKNM * Lmm ** 4) / (8 * E * inertiaMm4) : 0;
  const deflectionMm = pointDeflectionMm + uniformDeflectionMm;
  const deflectionLimitMm = Lmm / deflectionLimitDenom;

  // Местная устойчивость стенки и свеса полки (общий модуль СП 16)
  const local = checkSteelLocalStability({
    memberKind: 'beam',
    heightMm: profile.hMm,
    webThicknessMm,
    flangeWidthMm: profile.bMm,
    flangeThicknessMm,
    ryMPa: args.ryMPa,
    elasticModulusMPa: E,
    weldType: 'double',
    hasLocalStress: false,
  });

  // Общая устойчивость плоской формы изгиба: п. 8.4.4 и расчёт по φ_b (прил. Ж)
  const bracingM = args.bracingSpacingM ?? null;
  if (bracingM !== null && (!Number.isFinite(bracingM) || bracingM <= 0)) {
    throw new RangeError('Расстояние между раскреплениями сжатого пояса: значение должно быть больше нуля.');
  }
  const effectiveLateralM = bracingM !== null ? bracingM : L;
  const loadToTop = args.loadToTopFlange ?? true;
  const lateral = checkSteelBeamLateral({
    profile,
    momentKNM,
    effectiveLengthM: effectiveLateralM,
    ryMPa: args.ryMPa,
    gammaC,
    elasticModulusMPa: E,
    loadToTopFlange: loadToTop,
    webThicknessMm,
    flangeThicknessMm,
  });
  const lateralSlenderness = lateral.lambdaBarB;
  const lateralLimit = lateral.lambdaBarLimit;
  const lateralPasses = lateral.passes;
  const lateralPhiB = lateral.phiB;
  const lateralStressMPa = lateral.stressMPa;
  const lateralCheckRequired = !lateral.checkNotRequired;

  // Сварные швы: два вертикальных шва по высоте профиля, разнесённые по ширине полки
  const weldLengthMm = args.weldLengthMm ?? profile.hMm;
  positive(weldLengthMm, 'Длина сварного шва, мм');
  const weldSpacingMm = args.weldSpacingMm ?? profile.bMm;
  positive(weldSpacingMm, 'Расстояние между швами, мм');
  const weldForceFromMomentKN = (momentKNM * 1000) / weldSpacingMm;
  const weldShearKN = shearKN / 2;
  const weldThroatMm = 0.7 * args.weldLegMm;
  const weldAreaPerWeldMm2 = weldThroatMm * weldLengthMm;
  const weldResultantKN = Math.hypot(weldForceFromMomentKN, weldShearKN);
  const weldStressMPa = weldAreaPerWeldMm2 > 0
    ? (weldResultantKN * 1000) / weldAreaPerWeldMm2
    : Number.POSITIVE_INFINITY;
  // По металлу границы сплавления: β_z = 1,0 (СП 16 табл. 39), сечение — катет·длина
  const weldAreaFusionMm2 = 1.0 * args.weldLegMm * weldLengthMm;
  const weldStressZMPa = weldAreaFusionMm2 > 0
    ? (weldResultantKN * 1000) / weldAreaFusionMm2
    : Number.POSITIVE_INFINITY;

  const stressPasses = bendingStressMPa <= args.ryMPa * gammaC + 1e-9;
  const shearPasses = shearTotalMPa <= shearLimitMPa + 1e-9;
  const deflectionPasses = deflectionMm <= deflectionLimitMm + 1e-9;
  const weldPassesMetal = weldStressMPa <= args.rwfMPa + 1e-9;
  const weldPassesFusion = weldStressZMPa <= rwzMPa + 1e-9;
  const weldPasses = weldPassesMetal && weldPassesFusion;
  const torsionPasses = torsionStressMPa <= shearLimitMPa + 1e-9;
  const lateralUtilization = lateral.checkNotRequired ? lateralSlenderness / lateralLimit : lateral.stressRatio;
  const utilization = Math.max(
    bendingStressMPa / (args.ryMPa * gammaC),
    shearTotalMPa / shearLimitMPa,
    deflectionMm / deflectionLimitMm,
    weldStressMPa / args.rwfMPa,
    weldStressZMPa / rwzMPa,
    lateralUtilization,
  );
  const passes = stressPasses && shearPasses && deflectionPasses && weldPasses
    && lateralPasses && local.webPasses && local.flangePasses;

  const warnings: string[] = [
    'Расчёт оценочный: консоль рассчитана как упругая балка постоянного сечения; общая устойчивость проверена по СП 16.13330.2017 (действующая редакция): п. 8.4.4 (табл. 11) и приложение Ж; кручение учтено по Сен-Венану без бимомента. Толщины и I_y — по сортаменту профиля (ГОСТ Р 57837-2017 / ГОСТ 35087-2024, ГОСТ 8240-97, ГОСТ 30245-2012, ГОСТ 8509-93), J_t — по Сен-Венану для прямоугольников сечения (без галтелей).',
  ];
  if (!lateral.checkNotRequired) {
    warnings.push(...lateral.warnings.slice(1).filter(w => !w.startsWith('Общая устойчивость не обеспечена')));
  }
  if (thicknessEstimated) {
    warnings.push(`Толщины сечения оценены по площади: t_w ≈ ${num(webThicknessMm, 1)} мм, t_f ≈ ${num(flangeThicknessMm, 1)} мм (t_f/t_w = 1,47, поправка на радиусы 0,93). Подставьте значения по сортаменту (ГОСТ 35087-2024 / ГОСТ 8240-97 / ГОСТ 30245-2012 / ГОСТ 8509-93) — от них зависят местная устойчивость, кручение и общая устойчивость.`);
  }
  if (!includeSelfWeight) {
    warnings.push('Собственный вес профиля не учтён — добавьте его в равномерную нагрузку q.');
  }
  if (args.loadKind !== 'point' && uniformLoadKNM === 0) {
    warnings.push('Равномерная нагрузка не задана — учтён только собственный вес профиля и сила на конце консоли.');
  }
  if (!stressPasses) {
    warnings.push(`Прочность по изгибу не обеспечена: σ = ${num(bendingStressMPa, 1)} МПа > Ry·γc = ${num(args.ryMPa * gammaC, 1)} МПа — увеличьте профиль или уменьшите вылет.`);
  }
  if (!shearPasses) {
    warnings.push(`Срез в опорном сечении: τ = ${num(shearTotalMPa, 1)} МПа > 0,58·Ry·γc = ${num(shearLimitMPa, 1)} МПа (в том числе от кручения ${num(torsionStressMPa, 1)} МПа) — проверьте опорное ребро и толщину стенки.`);
  }
  if (!deflectionPasses) {
    warnings.push(`Прогиб конца консоли f = ${num(deflectionMm, 1)} мм > L/${deflectionLimitDenom} = ${num(deflectionLimitMm, 1)} мм — увеличьте профиль или добавьте подкос.`);
  }
  if (!weldPasses) {
    warnings.push(`Сварной шов крепления: τ_w = ${num(weldStressMPa, 1)} МПа (по металлу шва, R_wf = ${num(args.rwfMPa, 1)} МПа); τ_w,z = ${num(weldStressZMPa, 1)} МПа (по границе сплавления, R_wz = ${num(rwzMPa, 1)} МПа) — увеличьте катет шва, длину шва или добавьте рёбра/накладки.`);
  }
  if (!local.webPasses) {
    warnings.push(`Местная устойчивость стенки не обеспечена: λ̄_w = ${num(local.webSlenderness, 2)} > ${num(local.webLimit, 2)} — установите поперечные рёбра с шагом ≤ ${num(local.stiffenerSpacingMaxMm, 0)} мм (b_r ≥ ${num(local.stiffenerWidthMinMm, 0)} мм, t_r ≥ ${num(local.stiffenerThicknessMinMm, 1)} мм) или увеличьте t_w.`);
  }
  if (!local.flangePasses) {
    warnings.push(`Свес сжатого пояса не проходит: b_ef/t_f = ${num(local.flangeSlenderness, 1)} > ${num(local.flangeLimit, 1)} — уменьшите свес или увеличьте t_f.`);
  }
  if (!lateralPasses) {
    warnings.push(`Общая устойчивость не обеспечена по расчёту φ_b: σ = ${num(lateralStressMPa, 1)} МПа > Ry·γc = ${num(args.ryMPa * gammaC, 1)} МПа (φ_b = ${num(lateralPhiB, 3)} при λ̄_b = ${num(lateralSlenderness, 2)}, l_ef = ${num(effectiveLateralM, 2)} м). Раскрепите сжатый пояс или увеличьте сечение.`);
  }
  if (torsionStressMPa > 0 && profile.family === 'channel') {
    warnings.push('Швеллер: нагрузка вне центра изгиба закручивает консоль — предусмотрите раскрепление полки или приложите нагрузку ближе к стенке; стеснённое (бимоментное) кручение в расчёте не учтено.');
  }
  if (torsionStressMPa > 0 && profile.family === 'angle') {
    warnings.push('Уголок работает с кручением и стеснённым кручением (центр изгиба вне сечения) — для консоли предпочтительны двутавр, швеллер с раскреплением или труба.');
  }
  if (L / (profile.hMm / 1000) > 20) {
    warnings.push('Вылет консоли более 20·h профиля — велик прогиб и заметно влияние геометрической нелинейности; рассмотрите подкос или уменьшение вылета.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Собственный вес профиля',
      formula: 'q_св = m·g;  q_полн = q + q_св',
      substitution: `q_св = ${num(profile.massKgPerM, 1)}/1000·9,807 = ${num(selfWeightKNM, 3)} кН/м; `
        + `q_полн = ${num(uniformLoadKNM, 2)} + ${num(selfWeightKNM, 3)} = ${num(uniformTotalKNM, 3)} кН/м`,
      result: `${num(uniformTotalKNM, 3)} кН/м`,
      clauseRef: 'СП 20.13330 (собственный вес)',
    },
    {
      stepTitle: 'Изгибающий момент и поперечная сила в опорном сечении',
      formula: 'M = P·L + q_полн·L²/2;  Q = P + q_полн·L',
      substitution: `M = ${num(pointLoadKN, 2)}·${num(L, 2)} + ${num(uniformTotalKNM, 3)}·${num(L, 2)}²/2 = ${num(momentKNM, 2)} кН·м; `
        + `Q = ${num(pointLoadKN, 2)} + ${num(uniformTotalKNM, 3)}·${num(L, 2)} = ${num(shearKN, 2)} кН`,
      result: `M = ${num(momentKNM, 2)} кН·м; Q = ${num(shearKN, 2)} кН`,
      clauseRef: 'СП 16.13330.2017',
    },
    {
      stepTitle: 'Характеристики профиля и толщины сечения',
      formula: 'A, W_x, I_x по сортаменту; t_w, t_f — по сортаменту или оценка по A',
      substitution: `${profile.name}: A = ${num(profile.areaCm2, 1)} см²; W_x = ${num(profile.wxCm3, 1)} см³; I_x = ${num(profile.ixCm4, 0)} см⁴; `
        + `t_w = ${num(webThicknessMm, 1)} мм; t_f = ${num(flangeThicknessMm, 1)} мм${thicknessEstimated ? ' (оценка)' : ''}`,
      result: `W_x = ${num(profile.wxCm3, 1)} см³`,
      clauseRef: 'ГОСТ 35087-2024 / ГОСТ Р 57837-2017 / ГОСТ 8240-97 / ГОСТ 30245-2012 / ГОСТ 8509-93',
    },
    {
      stepTitle: 'Нормальное напряжение в опорном сечении',
      formula: 'σ = M/W_x ≤ Ry·γc',
      substitution: `σ = ${num(momentKNM, 2)}·10⁶/${num(sectionModulusMm3, 0)} = ${num(bendingStressMPa, 1)} МПа ≤ ${num(args.ryMPa * gammaC, 1)} МПа`,
      result: stressPasses ? 'прочность по изгибу обеспечена' : 'прочность по изгибу не обеспечена',
      clauseRef: 'СП 16.13330.2017 п. 8.1',
    },
    {
      stepTitle: 'Касательные напряжения: срез и кручение',
      formula: 'τ = 1,5·Q/A + M_t·t/I_t ≤ 0,58·Ry·γc;  M_t = Q·e;  J_t = Σ(a·b³/3)·(1 − 0,63·b/a + 0,052·(b/a)⁵)',
      substitution: `τ_срез = ${num(shearStressMPa, 1)} МПа; I_t = ${num(torsionalConstantMm4 / 1e4, 1)} см⁴; M_t = ${num(torsionMomentKNM, 3)} кН·м; `
        + `τ_кр = ${num(torsionStressMPa, 1)} МПа; τ = ${num(shearTotalMPa, 1)} МПа ≤ ${num(shearLimitMPa, 1)} МПа`,
      result: shearPasses ? 'срез обеспечен' : 'срез не обеспечен',
      clauseRef: 'СП 16.13330.2017 п. 8.2, 8.5',
    },
    {
      stepTitle: 'Прогиб конца консоли',
      formula: 'f = P·L³/(3EI) + q_полн·L⁴/(8EI) ≤ L/n',
      substitution: `f = ${num(pointDeflectionMm, 1)} + ${num(uniformDeflectionMm, 1)} = ${num(deflectionMm, 1)} мм ≤ ${num(deflectionLimitMm, 1)} мм (L/${deflectionLimitDenom})`,
      result: deflectionPasses ? 'прогиб в норме' : 'прогиб превышает предел',
      clauseRef: 'СП 20.13330 (предельные прогибы)',
    },
    {
      stepTitle: 'Общая устойчивость плоской формы изгиба',
      formula: 'λ̄_b = (l_ef/b)·√(Ry/E) ≤ λ̄_ub (табл. 11);  при нарушении — σ = M/(φ_b·W_x) ≤ Ry·γc, φ_b по прил. Ж',
      substitution: `λ̄_b = ${num(lateralSlenderness, 2)}; λ̄_ub = ${num(lateralLimit, 3)} (${loadToTop ? 'нагрузка к верхнему поясу' : 'к нижнему поясу'}); `
        + `α = ${num(lateral.alpha, 2)}; ψ = ${num(lateral.psi, 2)}; φ₁ = ${num(lateral.phi1, 3)}; φ_b = ${num(lateralPhiB, 3)}; σ = ${num(lateralStressMPa, 1)} МПа`,
      result: lateral.checkNotRequired ? 'проверка по φ_b не требуется' : (lateralPasses ? 'устойчивость по φ_b обеспечена' : 'устойчивость по φ_b не обеспечена'),
      clauseRef: 'СП 16.13330.2017 п. 8.4.4, табл. 11, прил. Ж',
    },
    {
      stepTitle: 'Местная устойчивость стенки и свеса полки',
      formula: 'λ̄_w = (h_ef/t_w)·√(Ry/E) ≤ λ̄_uw;  b_ef/t_f ≤ 0,5·√(E/Ry)',
      substitution: `λ̄_w = ${num(local.webSlenderness, 2)} ≤ ${num(local.webLimit, 2)}; b_ef/t_f = ${num(local.flangeSlenderness, 1)} ≤ ${num(local.flangeLimit, 1)}`,
      result: local.webPasses && local.flangePasses ? 'местная устойчивость обеспечена' : 'местная устойчивость не обеспечена',
      clauseRef: 'СП 16.13330.2017 п. 8.5.1, табл. 10',
    },
    {
      stepTitle: 'Сварные швы крепления консоли: по металлу шва и границе сплавления',
      formula: 'N = M/b_шв; V = Q/2; τ_w = √(N²+V²)/(β_f·k_f·l_w) ≤ R_wf;  τ_w,z = √(N²+V²)/(β_z·k_f·l_w) ≤ R_wz',
      substitution: `N = ${num(momentKNM, 2)}·10³/${num(weldSpacingMm, 0)} = ${num(weldForceFromMomentKN, 1)} кН; V = ${num(weldShearKN, 1)} кН; `
        + `τ_w = √(${num(weldForceFromMomentKN, 1)}²+${num(weldShearKN, 1)}²)·10³/(0,7·${num(args.weldLegMm, 1)}·${num(weldLengthMm, 0)}) = ${num(weldStressMPa, 1)} МПа ≤ ${num(args.rwfMPa, 1)} МПа; `
        + `τ_w,z = ${num(weldResultantKN, 1)}·10³/(1,0·${num(args.weldLegMm, 1)}·${num(weldLengthMm, 0)}) = ${num(weldStressZMPa, 1)} МПа ≤ ${num(rwzMPa, 1)} МПа`,
      result: weldPasses ? 'шов проходит' : 'шов не проходит',
      clauseRef: 'СП 16.13330.2017 п. 14.1.16, формулы (176), (177)',
    },
    {
      stepTitle: 'Итоговая проверка консоли',
      formula: 'max(σ/(Ry·γc); τ/(0,58Ry); f/[f]; τ_w/R_wf; σ_φb/(Ry·γc) или λ̄_b/λ̄_ub) ≤ 1',
      substitution: `использование по худшему условию ${num(utilization * 100, 0)} %`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 16.13330.2017',
    },
  ];

  return {
    profile,
    selfWeightKNM,
    uniformTotalKNM,
    momentKNM,
    shearKN,
    areaMm2,
    sectionModulusMm3,
    inertiaMm4,
    bendingStressMPa,
    shearStressMPa,
    deflectionMm,
    deflectionLimitMm,
    webThicknessMm,
    flangeThicknessMm,
    thicknessEstimated,
    webHeightMm: local.webHeightMm,
    webSlenderness: local.webSlenderness,
    webLimit: local.webLimit,
    webPasses: local.webPasses,
    stiffenersRequired: local.stiffenersRequired,
    flangeSlenderness: local.flangeSlenderness,
    flangeLimit: local.flangeLimit,
    flangePasses: local.flangePasses,
    lateralSlenderness,
    lateralLimit,
    lateralPasses,
    lateralPhiB,
    lateralStressMPa,
    lateralCheckRequired,
    torsionMomentKNM,
    torsionStressMPa,
    torsionPasses,
    shearTotalMPa,
    weldStressMPa,
    weldStressZMPa,
    rwzMPa,
    weldForceFromMomentKN,
    weldShearKN,
    weldLengthMm,
    weldSpacingMm,
    stressPasses,
    shearPasses,
    deflectionPasses,
    weldPassesMetal,
    weldPassesFusion,
    weldPasses,
    utilization,
    passes,
    warnings,
    steps,
  };
}
