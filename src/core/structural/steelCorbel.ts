import type { CalculationStep } from '../calculations/model';
import { ALL_STEEL_PROFILES_CATALOG, type SteelIBeamProfile } from './beamBending';

/**
 * Стальная консоль (кронштейн) по СП 16.13330: изгиб и срез в опорном сечении,
 * прогиб конца консоли, сварные швы крепления к закладной детали.
 *
 * Расчёт оценочный: консоль принята упругой балкой постоянного сечения, собственный вес
 * профиля не учитывается (добавьте его в равномерную нагрузку); проверки общей устойчивости
 * консоли, местной устойчивости стенки и кручения для несимметричных профилей — по СП 16.13330.
 */

export type CorbelLoadKind = 'point' | 'uniform' | 'both';

export const CORBEL_LOAD_KIND_LABELS: Record<CorbelLoadKind, string> = {
  point: 'Сосредоточенная сила на конце консоли',
  uniform: 'Равномерная нагрузка по длине',
  both: 'Сила на конце + равномерная нагрузка',
};

export interface SteelCorbelArgs {
  profileId: string;
  /** Длина консоли (вылет) L, м. */
  lengthM: number;
  loadKind: CorbelLoadKind;
  /** Сосредоточенная сила P на конце, кН. */
  pointLoadKN?: number;
  /** Равномерная нагрузка q, кН/м. */
  uniformLoadKNM?: number;
  ryMPa: number;
  gammaC?: number;
  elasticModulusMPa?: number;
  /** Предельный прогиб как L/n (по умолчанию 200). */
  deflectionLimitDenom?: number;
  /** Катет сварных швов крепления k_f, мм. */
  weldLegMm: number;
  /** Длина каждого из двух вертикальных швов, мм (по умолчанию высота профиля). */
  weldLengthMm?: number;
  /** Расстояние между швами (по ширине полки), мм. */
  weldSpacingMm?: number;
  /** Расчётное сопротивление углового шва по металлу шва R_wf, МПа. */
  rwfMPa: number;
}

export interface SteelCorbelResult {
  profile: SteelIBeamProfile;
  momentKNM: number;
  shearKN: number;
  areaMm2: number;
  sectionModulusMm3: number;
  inertiaMm4: number;
  bendingStressMPa: number;
  shearStressMPa: number;
  deflectionMm: number;
  deflectionLimitMm: number;
  /** Напряжение в сварном шве от момента и среза, МПа. */
  weldStressMPa: number;
  weldForceFromMomentKN: number;
  weldShearKN: number;
  weldLengthMm: number;
  weldSpacingMm: number;
  stressPasses: boolean;
  shearPasses: boolean;
  deflectionPasses: boolean;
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

/**
 * Проверка стальной консоли/кронштейна: M = P·L + q·L²/2; Q = P + q·L;
 * σ = M/W ≤ Ry·γc; τ ≈ 1,5·Q/A ≤ 0,58·Ry; f = P·L³/(3EI) + q·L⁴/(8EI) ≤ L/n;
 * шов: сила от момента N = M/b_шв и срез V = Q/2, τ_w = √(N² + V²)/(β_f·k_f·l_w) ≤ R_wf.
 */
export function checkSteelCorbel(args: SteelCorbelArgs): SteelCorbelResult {
  const profile = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === args.profileId) ?? ALL_STEEL_PROFILES_CATALOG[0];
  positive(args.lengthM, 'Длина консоли L, м');
  positive(args.ryMPa, 'Расчётное сопротивление стали Ry, МПа');
  positive(args.weldLegMm, 'Катет сварного шва k_f, мм');
  positive(args.rwfMPa, 'Расчётное сопротивление шва R_wf, МПа');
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

  const L = args.lengthM;
  const Lmm = L * 1000;
  const areaMm2 = profile.areaCm2 * 100;
  const sectionModulusMm3 = profile.wxCm3 * 1000;
  const inertiaMm4 = profile.ixCm4 * 1e4;

  const momentKNM = pointLoadKN * L + (uniformLoadKNM * L * L) / 2;
  const shearKN = pointLoadKN + uniformLoadKNM * L;

  const bendingStressMPa = (momentKNM * 1e6) / sectionModulusMm3;
  const shearStressMPa = (1.5 * shearKN * 1000) / areaMm2;
  const shearLimitMPa = 0.58 * args.ryMPa * gammaC;

  const pointDeflectionMm = pointLoadKN > 0 ? (pointLoadKN * 1000 * Lmm ** 3) / (3 * E * inertiaMm4) : 0;
  const uniformDeflectionMm = uniformLoadKNM > 0 ? ((uniformLoadKNM) * Lmm ** 4) / (8 * E * inertiaMm4) : 0;
  const deflectionMm = pointDeflectionMm + uniformDeflectionMm;
  const deflectionLimitMm = Lmm / deflectionLimitDenom;

  // Сварные швы: два вертикальных шва по высоте профиля, разнесённые по ширине полки
  const weldLengthMm = args.weldLengthMm ?? profile.hMm;
  positive(weldLengthMm, 'Длина сварного шва, мм');
  const weldSpacingMm = args.weldSpacingMm ?? profile.bMm;
  positive(weldSpacingMm, 'Расстояние между швами, мм');
  const weldForceFromMomentKN = (momentKNM * 1000) / weldSpacingMm;
  const weldShearKN = shearKN / 2;
  const weldThroatMm = 0.7 * args.weldLegMm;
  const weldAreaPerWeldMm2 = weldThroatMm * weldLengthMm;
  const weldStressMPa = weldAreaPerWeldMm2 > 0
    ? Math.sqrt((weldForceFromMomentKN * 1000) ** 2 + (weldShearKN * 1000) ** 2) / weldAreaPerWeldMm2
    : Number.POSITIVE_INFINITY;

  const stressPasses = bendingStressMPa <= args.ryMPa * gammaC + 1e-9;
  const shearPasses = shearStressMPa <= shearLimitMPa + 1e-9;
  const deflectionPasses = deflectionMm <= deflectionLimitMm + 1e-9;
  const weldPasses = weldStressMPa <= args.rwfMPa + 1e-9;
  const utilization = Math.max(
    bendingStressMPa / (args.ryMPa * gammaC),
    shearStressMPa / shearLimitMPa,
    deflectionMm / deflectionLimitMm,
    weldStressMPa / args.rwfMPa,
  );
  const passes = stressPasses && shearPasses && deflectionPasses && weldPasses;

  const warnings: string[] = [
    'Расчёт оценочный: консоль рассчитана как упругая балка постоянного сечения, собственный вес профиля не учтён (добавьте его в q); общая устойчивость консоли (φ_b), местная устойчивость стенки и кручение для швеллера/уголка проверяются отдельно по СП 16.13330.',
  ];
  if (args.loadKind !== 'point' && uniformLoadKNM === 0) {
    warnings.push('Равномерная нагрузка не задана — учтена только сила на конце консоли.');
  }
  if (!stressPasses) {
    warnings.push(`Прочность по изгибу не обеспечена: σ = ${num(bendingStressMPa, 1)} МПа > Ry·γc = ${num(args.ryMPa * gammaC, 1)} МПа — увеличьте профиль или уменьшите вылет.`);
  }
  if (!shearPasses) {
    warnings.push(`Срез в опорном сечении: τ = ${num(shearStressMPa, 1)} МПа > 0,58·Ry·γc = ${num(shearLimitMPa, 1)} МПа — проверьте опорное ребро и толщину стенки.`);
  }
  if (!deflectionPasses) {
    warnings.push(`Прогиб конца консоли f = ${num(deflectionMm, 1)} мм > L/${deflectionLimitDenom} = ${num(deflectionLimitMm, 1)} мм — увеличьте профиль или добавьте подкос.`);
  }
  if (!weldPasses) {
    warnings.push(`Сварной шов крепления: τ_w = ${num(weldStressMPa, 1)} МПа > R_wf = ${num(args.rwfMPa, 1)} МПа — увеличьте катет шва, длину шва или добавьте рёбра/накладки.`);
  }
  if (L / (profile.hMm / 1000) > 20) {
    warnings.push('Вылет консоли более 20·h профиля — велик прогиб и заметно влияние геометрической нелинейности; рассмотрите подкос или уменьшение вылета.');
  }
  if (profile.family === 'angle') {
    warnings.push('Уголок работает с кручением (центр изгиба не совпадает с центром тяжести) — для консоли предпочтителен двутавр, швеллер или труба.');
  }
  if (profile.family === 'channel') {
    warnings.push('Швеллер при изгибе в плоскости стенки закручивается (внецентренное приложение нагрузки) — проверьте кручение и раскрепление полки.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Изгибающий момент и поперечная сила в опорном сечении',
      formula: 'M = P·L + q·L²/2;  Q = P + q·L',
      substitution: `M = ${num(pointLoadKN, 2)}·${num(L, 2)} + ${num(uniformLoadKNM, 2)}·${num(L, 2)}²/2 = ${num(momentKNM, 2)} кН·м; `
        + `Q = ${num(pointLoadKN, 2)} + ${num(uniformLoadKNM, 2)}·${num(L, 2)} = ${num(shearKN, 2)} кН`,
      result: `M = ${num(momentKNM, 2)} кН·м; Q = ${num(shearKN, 2)} кН`,
      clauseRef: 'СП 16.13330',
    },
    {
      stepTitle: 'Характеристики профиля',
      formula: 'A, W_x, I_x по сортаменту',
      substitution: `${profile.name}: A = ${num(profile.areaCm2, 1)} см²; W_x = ${num(profile.wxCm3, 1)} см³; I_x = ${num(profile.ixCm4, 0)} см⁴; масса ${num(profile.massKgPerM, 1)} кг/м`,
      result: `W_x = ${num(profile.wxCm3, 1)} см³`,
      clauseRef: 'СТО АСЧМ 20-93 / ГОСТ 8240 / ГОСТ 30245',
    },
    {
      stepTitle: 'Нормальное напряжение в опорном сечении',
      formula: 'σ = M/W_x ≤ Ry·γc',
      substitution: `σ = ${num(momentKNM, 2)}·10⁶/${num(sectionModulusMm3, 0)} = ${num(bendingStressMPa, 1)} МПа ≤ ${num(args.ryMPa * gammaC, 1)} МПа`,
      result: stressPasses ? 'прочность по изгибу обеспечена' : 'прочность по изгибу не обеспечена',
      clauseRef: 'СП 16.13330 п. 8.1',
    },
    {
      stepTitle: 'Касательные напряжения (срез)',
      formula: 'τ ≈ 1,5·Q/A ≤ 0,58·Ry·γc',
      substitution: `τ = 1,5·${num(shearKN, 2)}·10³/${num(areaMm2, 0)} = ${num(shearStressMPa, 1)} МПа ≤ ${num(shearLimitMPa, 1)} МПа`,
      result: shearPasses ? 'срез обеспечен' : 'срез не обеспечен',
      clauseRef: 'СП 16.13330 п. 8.2',
    },
    {
      stepTitle: 'Прогиб конца консоли',
      formula: 'f = P·L³/(3EI) + q·L⁴/(8EI) ≤ L/n',
      substitution: `f = ${num(pointDeflectionMm, 1)} + ${num(uniformDeflectionMm, 1)} = ${num(deflectionMm, 1)} мм ≤ ${num(deflectionLimitMm, 1)} мм (L/${deflectionLimitDenom})`,
      result: deflectionPasses ? 'прогиб в норме' : 'прогиб превышает предел',
      clauseRef: 'СП 20.13330 (предельные прогибы)',
    },
    {
      stepTitle: 'Сварные швы крепления консоли',
      formula: 'N = M/b_шв; V = Q/2; τ_w = √(N²+V²)/(β_f·k_f·l_w) ≤ R_wf',
      substitution: `N = ${num(momentKNM, 2)}·10³/${num(weldSpacingMm, 0)} = ${num(weldForceFromMomentKN, 1)} кН; V = ${num(weldShearKN, 1)} кН; `
        + `τ_w = √(${num(weldForceFromMomentKN, 1)}²+${num(weldShearKN, 1)}²)·10³/(0,7·${num(args.weldLegMm, 1)}·${num(weldLengthMm, 0)}) = ${num(weldStressMPa, 1)} МПа`,
      result: weldPasses ? 'шов проходит' : 'шов не проходит',
      clauseRef: 'СП 16.13330 п. 14.1.16',
    },
    {
      stepTitle: 'Итоговая проверка консоли',
      formula: 'max(σ/Ry·γc; τ/(0,58Ry); f/[f]; τ_w/R_wf) ≤ 1',
      substitution: `использование по худшему условию ${num(utilization * 100, 0)} %`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 16.13330',
    },
  ];

  return {
    profile,
    momentKNM,
    shearKN,
    areaMm2,
    sectionModulusMm3,
    inertiaMm4,
    bendingStressMPa,
    shearStressMPa,
    deflectionMm,
    deflectionLimitMm,
    weldStressMPa,
    weldForceFromMomentKN,
    weldShearKN,
    weldLengthMm,
    weldSpacingMm,
    stressPasses,
    shearPasses,
    deflectionPasses,
    weldPasses,
    utilization,
    passes,
    warnings,
    steps,
  };
}
