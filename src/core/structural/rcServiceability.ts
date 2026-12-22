import type { CalculationStep } from '../calculations/model';
import { CONCRETE_RBT_MPA } from '../field/rebar';
import type { ConcreteClassId } from '../field/rebar';
import { CONCRETE_RBT_SER_MPA, CONCRETE_EB_MPA } from './normChecks';

/**
 * Вторая группа предельных состояний ЖБ изгибаемого элемента по СП 63.13330:
 * момент трещинообразования M_crc, ширина раскрытия трещин a_crc (п. 8.2.15–8.2.17),
 * кривизна по трещиноватому сечению и прогиб f = S·L²·(1/r) (п. 8.2.18–8.2.31).
 *
 * Расчёт оценочный: сечение прямоугольное с одиночной растянутой арматурой, работа
 * по упрощённым формулам СП 63 (ψ_s по п. 8.2.17, плечо z = h₀ − x/3, без учёта
 * длительной ползучести отдельным слагаемым — она учтена коэффициентом ψ_s и φ₁ = 1,4).
 */

/** Коэффициент схемы для прогиба f = S·L²·κ. */
export type RcDeflectionScheme = 'uniform-simple' | 'point-mid' | 'cantilever-end' | 'cantilever-uniform';

export const RC_DEFLECTION_SCHEME_LABELS: Record<RcDeflectionScheme, string> = {
  'uniform-simple': 'Шарнирная балка / плита, равномерная нагрузка',
  'point-mid': 'Шарнирная балка, сила в середине пролёта',
  'cantilever-end': 'Консоль, сила на конце',
  'cantilever-uniform': 'Консоль, равномерная нагрузка',
};

/** Коэффициент S в f = S·L²·(1/r): 5/48; 1/12; 1/4; 1/8 по схемам. */
const DEFLECTION_S: Record<RcDeflectionScheme, number> = {
  'uniform-simple': 5 / 48,
  'point-mid': 1 / 12,
  'cantilever-end': 1 / 4,
  'cantilever-uniform': 1 / 8,
};

export interface RcServiceabilityArgs {
  concreteClass: ConcreteClassId;
  /** Момент от нормативных нагрузок M_ser, кН·м (положительный). */
  serviceMomentKNM: number;
  widthMm: number;
  heightMm: number;
  coverMm: number;
  /** Фактическая площадь растянутой арматуры A_s, мм². */
  providedAreaMm2: number;
  /** Диаметр продольной арматуры, мм. */
  barDiameterMm: number;
  /** Пролёт (или вылет консоли) L, м. */
  spanM: number;
  scheme: RcDeflectionScheme;
  /** Предельный прогиб как L/n (по умолчанию 200). */
  deflectionLimitDenom?: number;
  /** Предельная ширина раскрытия трещин, мм (по умолчанию 0,3 — длительное раскрытие). */
  crackLimitMm?: number;
  /** Арматура в растянутой зоне с учётом длительного действия (φ1 = 1,4). */
  longTerm?: boolean;
}

export interface RcServiceabilityResult {
  crackingMomentKNM: number;
  cracked: boolean;
  /** Высота сжатой зоны в трещиноватом сечении, мм. */
  compressedZoneMm: number;
  leverArmMm: number;
  stressMPa: number;
  psiS: number;
  /** Кривизна 1/мм и 1/м. */
  curvaturePerMm: number;
  curvaturePerM: number;
  deflectionMm: number;
  deflectionLimitMm: number;
  crackWidthMm: number;
  crackLimitMm: number;
  deflectionPasses: boolean;
  crackPasses: boolean;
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
 * Проверка ЖБ элемента по II группе: трещины и прогиб.
 *
 * M_crc = R_bt,ser·W_pl, W_pl = 1,3·b·h²/6;
 * при M_ser > M_crc: x = h₀·(√((μ·α_s)² + 2·μ·α_s) − μ·α_s), z = h₀ − x/3,
 * σ_s = M_ser/(A_s·z), ψ_s = 1 − 0,8·M_crc/M_ser (не менее 0,2),
 * κ = σ_s/(E_s·(h₀ − x)), f = S·L²·κ, a_crc = φ₁·φ₂·φ₃·ψ_s·(σ_s/E_s)·l_s.
 */
export function checkRcServiceability(args: RcServiceabilityArgs): RcServiceabilityResult {
  const rbtSer = CONCRETE_RBT_SER_MPA[args.concreteClass];
  if (!rbtSer) throw new RangeError('Выберите класс бетона из списка.');
  const eb = CONCRETE_EB_MPA[args.concreteClass];
  const rbt = CONCRETE_RBT_MPA[args.concreteClass];
  nonNeg(args.serviceMomentKNM, 'Момент от нормативных нагрузок M_ser, кН·м');
  positive(args.widthMm, 'Ширина сечения b, мм');
  positive(args.heightMm, 'Высота сечения h, мм');
  positive(args.coverMm, 'Привязка арматуры a, мм');
  positive(args.providedAreaMm2, 'Площадь растянутой арматуры A_s, мм²');
  positive(args.barDiameterMm, 'Диаметр продольной арматуры, мм');
  positive(args.spanM, 'Пролёт L, м');
  const deflectionLimitDenom = args.deflectionLimitDenom ?? 200;
  positive(deflectionLimitDenom, 'Предел прогиба L/n');
  const crackLimitMm = args.crackLimitMm ?? 0.3;
  positive(crackLimitMm, 'Предел раскрытия трещин a_crc,ult, мм');

  const h0 = args.heightMm - args.coverMm;
  if (h0 <= 0) throw new RangeError('Высота сечения h должна быть больше привязки арматуры a.');
  const as = args.providedAreaMm2;
  const b = args.widthMm;

  const elasticSectionModulusMm3 = (b * args.heightMm ** 2) / 6;
  const plasticSectionModulusMm3 = 1.3 * elasticSectionModulusMm3;
  const crackingMomentKNM = (rbtSer * plasticSectionModulusMm3) / 1e6;
  const cracked = args.serviceMomentKNM > crackingMomentKNM;

  const esMPa = 200_000;
  const alphaS = esMPa / eb;
  const mu = as / (b * h0);
  const xiRoot = Math.sqrt((mu * alphaS) ** 2 + 2 * mu * alphaS) - mu * alphaS;
  const compressedZoneMm = Math.min(h0, h0 * xiRoot);
  const leverArmMm = Math.max(0.4 * h0, h0 - compressedZoneMm / 3);

  const stressMPa = args.serviceMomentKNM > 0
    ? (args.serviceMomentKNM * 1e6) / (as * leverArmMm)
    : 0;
  const psiS = cracked
    ? Math.max(0.2, 1 - 0.8 * (crackingMomentKNM / Math.max(1e-9, args.serviceMomentKNM)))
    : 1;

  // Кривизна: в трещиноватом сечении по деформациям арматуры, без трещин — упругая
  let curvaturePerMm: number;
  if (cracked) {
    curvaturePerMm = stressMPa / (esMPa * Math.max(1, h0 - compressedZoneMm));
  } else {
    const inertiaMm4 = (b * args.heightMm ** 3) / 12;
    curvaturePerMm = (args.serviceMomentKNM * 1e6) / (eb * inertiaMm4);
  }
  const curvaturePerM = curvaturePerMm * 1000;

  const spanMm = args.spanM * 1000;
  const deflectionMm = DEFLECTION_S[args.scheme] * spanMm * spanMm * curvaturePerMm;
  const deflectionLimitMm = spanMm / deflectionLimitDenom;

  // Ширина раскрытия трещин (СП 63 п. 8.2.15): φ1 = 1,4 (длительное) / 1,0 (непродолжительное)
  const phi1 = args.longTerm === false ? 1.0 : 1.4;
  const phi2 = 0.5;
  const phi3 = 1.0;
  const abt = b * Math.min(2 * args.coverMm, 0.5 * args.heightMm);
  const lsRaw = 0.5 * (abt / as) * args.barDiameterMm;
  const lsMm = Math.min(400, Math.max(100, Math.min(40 * args.barDiameterMm, lsRaw)));
  const crackWidthMm = cracked
    ? phi1 * phi2 * phi3 * psiS * (stressMPa / esMPa) * lsMm
    : 0;

  const deflectionPasses = deflectionMm <= deflectionLimitMm + 1e-9;
  const crackPasses = crackWidthMm <= crackLimitMm + 1e-9;
  const passes = deflectionPasses && crackPasses;

  const warnings: string[] = [
    'Вторая группа предельных состояний рассчитана оценочно по СП 63.13330 (п. 8.2.15–8.2.31): сечение прямоугольное с одиночной растянутой арматурой, ψ_s и плечо z — по упрощённым формулам, длительная ползучесть учтена коэффициентом ψ_s и φ₁ = 1,4. Для рабочей документации уточните по полному расчёту (учёт сжатой арматуры, неупругих деформаций, усилия от усадки и температуры).',
    `R_bt,ser = ${num(rbtSer, 2)} МПа, R_bt = ${num(rbt, 2)} МПа, E_b = ${num(eb, 0)} МПа для ${args.concreteClass}.`,
  ];
  if (!cracked) {
    warnings.push('Трещины по расчёту не образуются (M_ser ≤ M_crc) — прогиб определён по упругой стадии; ширину раскрытия проверять не требуется.');
  }
  if (!deflectionPasses) {
    warnings.push(`Прогиб f = ${num(deflectionMm, 1)} мм больше предела L/${deflectionLimitDenom} = ${num(deflectionLimitMm, 1)} мм — увеличьте высоту сечения или армирование (для плит — толщину).`);
  }
  if (!crackPasses) {
    warnings.push(`Ширина раскрытия трещин a_crc = ${num(crackWidthMm, 3)} мм больше предела ${num(crackLimitMm, 2)} мм — увеличьте диаметр/шаг арматуры (меньше напряжение в арматуре) или класс бетона.`);
  }
  if (cracked && psiS <= 0.2001) {
    warnings.push('ψ_s принят по нижней границе 0,2 — момент от нормативных нагрузок близок к моменту трещинообразования, результат чувствителен к исходным данным.');
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Момент трещинообразования',
      formula: 'M_crc = R_bt,ser·W_pl;  W_pl = 1,3·b·h²/6',
      substitution: `W_pl = 1,3·${num(b, 0)}·${num(args.heightMm, 0)}²/6 = ${num(plasticSectionModulusMm3 / 1000, 0)} см³; `
        + `M_crc = ${num(rbtSer, 2)}·${num(plasticSectionModulusMm3, 0)}/10⁶ = ${num(crackingMomentKNM, 2)} кН·м (M_ser = ${num(args.serviceMomentKNM, 2)} кН·м)`,
      result: cracked ? 'сечение с трещинами' : 'трещин нет',
      clauseRef: 'СП 63.13330 п. 8.2.5–8.2.6',
    },
    {
      stepTitle: 'Высота сжатой зоны и плечо внутренней пары',
      formula: 'x = h₀·(√((μ·α_s)² + 2·μ·α_s) − μ·α_s);  z = h₀ − x/3',
      substitution: `μ = ${num(as, 0)}/(${num(b, 0)}·${num(h0, 0)}) = ${num(mu, 4)}; α_s = ${num(alphaS, 2)}; `
        + `x = ${num(compressedZoneMm, 0)} мм; z = ${num(leverArmMm, 0)} мм`,
      result: `x = ${num(compressedZoneMm, 0)} мм; z = ${num(leverArmMm, 0)} мм`,
      clauseRef: 'СП 63.13330 п. 8.2.14',
    },
    {
      stepTitle: 'Напряжение в растянутой арматуре и ψ_s',
      formula: 'σ_s = M_ser/(A_s·z);  ψ_s = 1 − 0,8·M_crc/M_ser',
      substitution: `σ_s = ${num(args.serviceMomentKNM, 2)}·10⁶/(${num(as, 0)}·${num(leverArmMm, 0)}) = ${num(stressMPa, 1)} МПа; ψ_s = ${num(psiS, 3)}`,
      result: `σ_s = ${num(stressMPa, 1)} МПа; ψ_s = ${num(psiS, 2)}`,
      clauseRef: 'СП 63.13330 п. 8.2.17',
    },
    {
      stepTitle: 'Ширина раскрытия трещин',
      formula: 'a_crc = φ₁·φ₂·φ₃·ψ_s·(σ_s/E_s)·l_s',
      substitution: `l_s = 0,5·(A_bt/A_s)·d = ${num(lsMm, 0)} мм; `
        + `a_crc = ${num(phi1, 1)}·${num(phi2, 1)}·${num(phi3, 1)}·${num(psiS, 3)}·(${num(stressMPa, 1)}/200000)·${num(lsMm, 0)} = ${num(crackWidthMm, 3)} мм`,
      result: crackPasses ? `a_crc = ${num(crackWidthMm, 3)} мм ≤ ${num(crackLimitMm, 2)} мм` : `a_crc = ${num(crackWidthMm, 3)} мм > ${num(crackLimitMm, 2)} мм`,
      clauseRef: 'СП 63.13330 п. 8.2.15–8.2.16',
    },
    {
      stepTitle: 'Кривизна оси',
      formula: 'κ = σ_s/(E_s·(h₀ − x))',
      substitution: `κ = ${num(stressMPa, 1)}/(200000·${num(h0 - compressedZoneMm, 0)}) = ${curvaturePerMm.toExponential(3)} 1/мм = ${num(curvaturePerM, 2)}·10⁻³ 1/м`,
      result: `${num(curvaturePerM, 2)}·10⁻³ 1/м`,
      clauseRef: 'СП 63.13330 п. 8.2.18',
    },
    {
      stepTitle: 'Прогиб элемента',
      formula: 'f = S·L²·κ',
      substitution: `S = ${num(DEFLECTION_S[args.scheme], 4)} (${RC_DEFLECTION_SCHEME_LABELS[args.scheme]}); `
        + `f = ${num(DEFLECTION_S[args.scheme], 4)}·${num(args.spanM, 2)}²·${num(curvaturePerM, 2)}·10⁻³ = ${num(deflectionMm, 2)} мм`,
      result: deflectionPasses ? `f = ${num(deflectionMm, 1)} мм ≤ ${num(deflectionLimitMm, 1)} мм` : `f = ${num(deflectionMm, 1)} мм > ${num(deflectionLimitMm, 1)} мм`,
      clauseRef: 'СП 63.13330 п. 8.2.31',
    },
  ];

  return {
    crackingMomentKNM,
    cracked,
    compressedZoneMm,
    leverArmMm,
    stressMPa,
    psiS,
    curvaturePerMm,
    curvaturePerM,
    deflectionMm,
    deflectionLimitMm,
    crackWidthMm,
    crackLimitMm,
    deflectionPasses,
    crackPasses,
    passes,
    warnings,
    steps,
  };
}
