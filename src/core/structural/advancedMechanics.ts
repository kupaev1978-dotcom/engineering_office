import type { CalculationStep } from '../calculations/model';
import { solveLinearSystem } from './linearSystem';

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

// ---------------------------------------------------------------------------
// 1. Геометрическая нелинейность (P-Δ второго порядка для сжато-изогнутой стойки)
// ---------------------------------------------------------------------------
export interface SecondOrderColumnResult {
  scheme: 'cantilever' | 'pinned-pinned';
  eulerCriticalLoadKN: number;
  criticalRatio: number;
  unstable: boolean;
  firstOrderDeflectionMm: number;
  secondOrderDeflectionMm: number;
  firstOrderMomentKNM: number;
  secondOrderMomentKNM: number;
  amplificationFactorEta: number;
  analyticAmplification: number;
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Расчёт сжато-изогнутой стойки по деформированной схеме (теория второго порядка, P-Δ)
 * с использованием матрицы геометрической жёсткости K_G на 8 конечных элементах Эйлера–Бернулли.
 */
export function analyzeSecondOrderColumnPDelta(args: {
  scheme: 'cantilever' | 'pinned-pinned';
  heightM: number;
  elasticModulusMPa: number;
  inertiaCm4: number;
  axialCompressionKN: number;
  transverseUniformKNM: number;
  topHorizontalForceKN: number;
}): SecondOrderColumnResult {
  pos(args.heightM, 'Высота / длина стойки L, м');
  pos(args.elasticModulusMPa, 'Модуль упругости E, МПа');
  pos(args.inertiaCm4, 'Момент инерции I, см⁴');
  nonNeg(args.axialCompressionKN, 'Сжимающая продольная сила N, кН');
  if (!Number.isFinite(args.transverseUniformKNM) || !Number.isFinite(args.topHorizontalForceKN)) {
    throw new RangeError('Поперечные нагрузки должны быть конечными числами.');
  }

  const L = args.heightM;
  const EI = args.elasticModulusMPa * 1000 * (args.inertiaCm4 * 1e-8); // kN*m^2
  const lef = args.scheme === 'cantilever' ? 2 * L : L;
  const eulerCriticalLoadKN = (Math.PI ** 2 * EI) / (lef ** 2);
  const N = args.axialCompressionKN;
  const criticalRatio = N / eulerCriticalLoadKN;

  const nElem = 8;
  const le = L / nElem;
  const nNodes = nElem + 1;
  const nDof = nNodes * 2; // [v_i, theta_i] per node

  const assembleAndSolve = (axialN: number): { u: number[]; maxDeflMm: number; maxMomentKNM: number } => {
    const K = Array.from({ length: nDof }, () => Array<number>(nDof).fill(0));
    const F = Array<number>(nDof).fill(0);
    const q = args.transverseUniformKNM;

    const k12 = (12 * EI) / le ** 3;
    const k6 = (6 * EI) / le ** 2;
    const k4 = (4 * EI) / le;
    const k2 = (2 * EI) / le;
    const ke = [
      [k12, k6, -k12, k6],
      [k6, k4, -k6, k2],
      [-k12, -k6, k12, -k6],
      [k6, k2, -k6, k4],
    ];
    const gFactor = axialN / (30 * le);
    const kg = [
      [36 * gFactor, 3 * le * gFactor, -36 * gFactor, 3 * le * gFactor],
      [3 * le * gFactor, 4 * le * le * gFactor, -3 * le * gFactor, -le * le * gFactor],
      [-36 * gFactor, -3 * le * gFactor, 36 * gFactor, -3 * le * gFactor],
      [3 * le * gFactor, -le * le * gFactor, -3 * le * gFactor, 4 * le * le * gFactor],
    ];

    for (let e = 0; e < nElem; e += 1) {
      const map = [e * 2, e * 2 + 1, (e + 1) * 2, (e + 1) * 2 + 1];
      for (let r = 0; r < 4; r += 1) {
        for (let c = 0; c < 4; c += 1) {
          K[map[r]][map[c]] += ke[r][c] - kg[r][c];
        }
      }
      F[map[0]] += (q * le) / 2;
      F[map[1]] += (q * le * le) / 12;
      F[map[2]] += (q * le) / 2;
      F[map[3]] -= (q * le * le) / 12;
    }

    if (args.scheme === 'cantilever') {
      F[(nNodes - 1) * 2] += args.topHorizontalForceKN;
    } else {
      // For pinned-pinned, apply lateral point load at midspan if given
      const midNode = Math.floor(nNodes / 2);
      F[midNode * 2] += args.topHorizontalForceKN;
    }

    const fixed = new Set<number>(
      args.scheme === 'cantilever' ? [0, 1] : [0, (nNodes - 1) * 2],
    );
    const free = Array.from({ length: nDof }, (_, i) => i).filter(d => !fixed.has(d));
    const redK = free.map(r => free.map(c => K[r][c]));
    const redF = free.map(r => F[r]);
    const solved = solveLinearSystem(redK, redF);
    if (!solved.ok) {
      return { u: Array<number>(nDof).fill(0), maxDeflMm: Infinity, maxMomentKNM: Infinity };
    }
    const u = Array<number>(nDof).fill(0);
    free.forEach((d, idx) => { u[d] = solved.result.solution[idx]; });

    let maxDeflMm = 0;
    for (let i = 0; i < nNodes; i += 1) maxDeflMm = Math.max(maxDeflMm, Math.abs(u[i * 2]) * 1000);

    // Bending moment including P-Delta contribution
    let maxMomentKNM = 0;
    for (let e = 0; e < nElem; e += 1) {
      const mLocal = ke.map(row => row.reduce((s, v, c) => s + v * u[[e * 2, e * 2 + 1, (e + 1) * 2, (e + 1) * 2 + 1][c]], 0));
      const m1 = -(mLocal[1] - (q * le * le) / 12);
      const m2 = mLocal[3] + (q * le * le) / 12;
      maxMomentKNM = Math.max(maxMomentKNM, Math.abs(m1), Math.abs(m2));
    }
    if (args.scheme === 'cantilever') {
      // Exact base moment including P-Delta = H*L + q*L^2/2 + N * delta_top
      const deltaTopM = Math.abs(u[(nNodes - 1) * 2]);
      const baseM = Math.abs(args.topHorizontalForceKN * L + (q * L * L) / 2) + axialN * deltaTopM;
      maxMomentKNM = Math.max(maxMomentKNM, baseM);
    } else {
      const midDeltaM = Math.abs(u[Math.floor(nNodes / 2) * 2]);
      const midM = Math.abs((q * L * L) / 8 + (args.topHorizontalForceKN * L) / 4) + axialN * midDeltaM;
      maxMomentKNM = Math.max(maxMomentKNM, midM);
    }
    return { u, maxDeflMm, maxMomentKNM };
  };

  const first = assembleAndSolve(0);
  const unstable = criticalRatio >= 0.99;
  const second = unstable
    ? { u: first.u, maxDeflMm: Infinity, maxMomentKNM: Infinity }
    : assembleAndSolve(N);

  const amplificationFactorEta =
    !unstable && first.maxMomentKNM > 1e-9
      ? second.maxMomentKNM / first.maxMomentKNM
      : !unstable && first.maxDeflMm > 1e-9
        ? second.maxDeflMm / first.maxDeflMm
        : unstable
          ? Infinity
          : 1;
  const analyticAmplification = criticalRatio < 0.999 ? 1 / (1 - criticalRatio) : Infinity;

  const warnings: string[] = [
    'Отдельный модуль геометрической нелинейности (теория 2-го порядка с матрицей K_G); не заменяет проверки устойчивости по СП 16 / СП 63.',
  ];
  if (unstable) {
    warnings.push(`КРИТИЧЕСКАЯ ПОТЕРЯ УСТОЙЧИВОСТИ: N = ${N.toFixed(1)} кН ≥ N_cr,Эйлера = ${eulerCriticalLoadKN.toFixed(1)} кН.`);
  } else if (criticalRatio >= 0.25) {
    warnings.push(`Отношение N/N_cr = ${(criticalRatio * 100).toFixed(1)}% (> 10%): учёт эффектов 2-го порядка P-Δ обязателен.`);
  }

  return {
    scheme: args.scheme,
    eulerCriticalLoadKN,
    criticalRatio,
    unstable,
    firstOrderDeflectionMm: first.maxDeflMm,
    secondOrderDeflectionMm: second.maxDeflMm,
    firstOrderMomentKNM: first.maxMomentKNM,
    secondOrderMomentKNM: second.maxMomentKNM,
    amplificationFactorEta,
    analyticAmplification,
    warnings,
    steps: [
      {
        stepTitle: 'Критическая сила Эйлера N_cr',
        formula: 'N_cr = π² · E · I / l_ef²',
        substitution: `l_ef=${lef.toFixed(2)} м`,
        result: `${eulerCriticalLoadKN.toFixed(1)} кН (N/N_cr = ${(criticalRatio * 100).toFixed(1)}%)`,
      },
      {
        stepTitle: 'Линейный расчёт 1-го порядка (N=0)',
        formula: '(K_E) · u₁ = F',
        result: `f₁ = ${first.maxDeflMm.toFixed(2)} мм; M₁ = ${first.maxMomentKNM.toFixed(2)} кН·м`,
      },
      {
        stepTitle: 'Нелинейный расчёт 2-го порядка (P-Δ)',
        formula: '(K_E − K_G(N)) · u₂ = F',
        result: unstable
          ? 'Потеря устойчивости (система вырождена)'
          : `f₂ = ${second.maxDeflMm.toFixed(2)} мм; M₂ = ${second.maxMomentKNM.toFixed(2)} кН·м (η = ${amplificationFactorEta.toFixed(3)})`,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// 2. Физическая нелинейность (билинейная диаграмма, пластический шарнир M_pl)
// ---------------------------------------------------------------------------
export interface PlasticStepPoint {
  loadKNM: number;
  maxMomentKNM: number;
  midDeflectionMm: number;
  stage: 'elastic' | 'first-hinge' | 'mechanism';
}

export interface BilinearPlasticBeamResult {
  elasticMomentYieldKNM: number;
  plasticMomentMplKNM: number;
  firstYieldLoadKNM: number;
  ultimatePlasticLoadKNM: number;
  plasticReserveFactor: number;
  appliedLoadRatioToYield: number;
  appliedLoadRatioToUltimate: number;
  stageAtAppliedLoad: 'elastic' | 'plastic-redistribution' | 'collapse';
  curve: PlasticStepPoint[];
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Упруго-пластический (билинейный) расчёт изгибаемой балки с образованием пластических шарниров
 * (отдельный модуль физической нелинейности).
 */
export function analyzeBilinearPlasticBeam(args: {
  supportKind: 'pinned-pinned' | 'fixed-fixed' | 'cantilever';
  spanM: number;
  appliedUniformLoadKNM: number;
  elasticModulusMPa: number;
  inertiaCm4: number;
  elasticSectionModulusCm3: number;
  plasticSectionModulusCm3?: number;
  yieldStrengthRyMPa: number;
}): BilinearPlasticBeamResult {
  pos(args.spanM, 'Пролёт L, м');
  nonNeg(args.appliedUniformLoadKNM, 'Приложенная нагрузка q, кН/м');
  pos(args.elasticModulusMPa, 'Модуль упругости E, МПа');
  pos(args.inertiaCm4, 'Момент инерции I, см⁴');
  pos(args.elasticSectionModulusCm3, 'Упругий момент сопротивления W_el, см³');
  pos(args.yieldStrengthRyMPa, 'Расчётное сопротивление / предел текучести Ry, МПа');

  const wPlCm3 = args.plasticSectionModulusCm3 ?? args.elasticSectionModulusCm3 * 1.14;
  if (wPlCm3 < args.elasticSectionModulusCm3) {
    throw new RangeError('Пластический момент сопротивления W_pl не может быть меньше упругого W_el.');
  }
  const L = args.spanM;
  const EI = args.elasticModulusMPa * 1000 * (args.inertiaCm4 * 1e-8); // kN*m^2
  const elasticMomentYieldKNM = (args.elasticSectionModulusCm3 * 1e-6) * (args.yieldStrengthRyMPa * 1000);
  const plasticMomentMplKNM = (wPlCm3 * 1e-6) * (args.yieldStrengthRyMPa * 1000);

  let firstYieldLoadKNM: number;
  let ultimatePlasticLoadKNM: number;

  if (args.supportKind === 'pinned-pinned') {
    firstYieldLoadKNM = (8 * elasticMomentYieldKNM) / (L * L);
    ultimatePlasticLoadKNM = (8 * plasticMomentMplKNM) / (L * L);
  } else if (args.supportKind === 'cantilever') {
    firstYieldLoadKNM = (2 * elasticMomentYieldKNM) / (L * L);
    ultimatePlasticLoadKNM = (2 * plasticMomentMplKNM) / (L * L);
  } else {
    // Защемлённая с двух сторон: 1-я стадия фибровой текучести на опоре qL^2/12 = M_y;
    // Предельный механизм (3 пластических шарнира: 2 опоры + пролёт): qL^2/16 = M_pl
    firstYieldLoadKNM = (12 * elasticMomentYieldKNM) / (L * L);
    ultimatePlasticLoadKNM = (16 * plasticMomentMplKNM) / (L * L);
  }

  const plasticReserveFactor = ultimatePlasticLoadKNM / firstYieldLoadKNM;
  const qHinge1 = args.supportKind === 'fixed-fixed' ? (12 * plasticMomentMplKNM) / (L * L) : ultimatePlasticLoadKNM;

  const evalDeflMm = (qVal: number): { deflMm: number; mMax: number; stage: PlasticStepPoint['stage'] } => {
    if (args.supportKind === 'pinned-pinned') {
      const defl = ((5 * qVal * L ** 4) / (384 * EI)) * 1000;
      const m = (qVal * L * L) / 8;
      return { deflMm: defl, mMax: m, stage: qVal >= ultimatePlasticLoadKNM - 1e-9 ? 'mechanism' : 'elastic' };
    }
    if (args.supportKind === 'cantilever') {
      const defl = ((qVal * L ** 4) / (8 * EI)) * 1000;
      const m = (qVal * L * L) / 2;
      return { deflMm: defl, mMax: m, stage: qVal >= ultimatePlasticLoadKNM - 1e-9 ? 'mechanism' : 'elastic' };
    }
    // fixed-fixed bilinear redistribution after support hinges form at qHinge1
    if (qVal <= qHinge1) {
      const defl = ((qVal * L ** 4) / (384 * EI)) * 1000;
      return { deflMm: defl, mMax: (qVal * L * L) / 12, stage: 'elastic' };
    }
    // After support plastic hinges form (M_support = -M_pl), incremental load Δq = q - qHinge1 acts on pinned-pinned beam!
    const dq = Math.min(qVal, ultimatePlasticLoadKNM) - qHinge1;
    const defl = (((qHinge1 * L ** 4) / (384 * EI)) + ((5 * dq * L ** 4) / (384 * EI))) * 1000;
    const mMid = (qVal * L * L) / 8 - plasticMomentMplKNM;
    return {
      deflMm: defl,
      mMax: Math.max(plasticMomentMplKNM, mMid),
      stage: qVal >= ultimatePlasticLoadKNM - 1e-9 ? 'mechanism' : 'first-hinge',
    };
  };

  const curve: PlasticStepPoint[] = [];
  for (let i = 0; i <= 10; i += 1) {
    const qStep = (ultimatePlasticLoadKNM * i) / 10;
    const ev = evalDeflMm(qStep);
    curve.push({ loadKNM: qStep, maxMomentKNM: ev.mMax, midDeflectionMm: ev.deflMm, stage: ev.stage });
  }

  const appliedLoadRatioToYield = args.appliedUniformLoadKNM / firstYieldLoadKNM;
  const appliedLoadRatioToUltimate = args.appliedUniformLoadKNM / ultimatePlasticLoadKNM;
  const stageAtAppliedLoad: BilinearPlasticBeamResult['stageAtAppliedLoad'] =
    args.appliedUniformLoadKNM > ultimatePlasticLoadKNM + 1e-9
      ? 'collapse'
      : args.appliedUniformLoadKNM > firstYieldLoadKNM + 1e-9
        ? 'plastic-redistribution'
        : 'elastic';

  const warnings: string[] = [
    'Идеализированный упруго-пластический анализ (модель пластического шарнира без локальной потери устойчивости стенок/полок).',
  ];
  if (stageAtAppliedLoad === 'collapse') {
    warnings.push(`ПРЕДЕЛЬНЫЙ МЕХАНИЗМ ИСЧЕРПАН: q = ${args.appliedUniformLoadKNM.toFixed(1)} > q_ult,pl = ${ultimatePlasticLoadKNM.toFixed(1)} кН/м.`);
  } else if (stageAtAppliedLoad === 'plastic-redistribution') {
    warnings.push('Сечение работает в упруго-пластической стадии с перераспределением моментов; проверьте класс сечения по СП 16 (допустимость пластики).');
  }

  return {
    elasticMomentYieldKNM,
    plasticMomentMplKNM,
    firstYieldLoadKNM,
    ultimatePlasticLoadKNM,
    plasticReserveFactor,
    appliedLoadRatioToYield,
    appliedLoadRatioToUltimate,
    stageAtAppliedLoad,
    curve,
    warnings,
    steps: [
      { stepTitle: 'Упругий и пластический предельные моменты', formula: 'M_y = W_el·Ry; M_pl = W_pl·Ry', result: `${elasticMomentYieldKNM.toFixed(2)} / ${plasticMomentMplKNM.toFixed(2)} кН·м` },
      { stepTitle: 'Начало текучести vs пластический механизм', formula: args.supportKind === 'fixed-fixed' ? 'q_y=12M_y/L²; q_pl=16M_pl/L²' : 'q_pl = q_y · (W_pl/W_el)', result: `q_y=${firstYieldLoadKNM.toFixed(2)} кН/м; q_pl=${ultimatePlasticLoadKNM.toFixed(2)} кН/м (резерв ×${plasticReserveFactor.toFixed(2)})` },
      { stepTitle: 'Коэффициент использования при заданной нагрузке', formula: 'k_pl = q / q_pl', result: `${(appliedLoadRatioToUltimate * 100).toFixed(1)}% (${stageAtAppliedLoad})` },
    ],
  };
}

// ---------------------------------------------------------------------------
// 3. Динамика и пульсационная составляющая ветра (СП 20.13330 разд. 11)
// ---------------------------------------------------------------------------
export interface DynamicWindResult {
  firstFrequencyHz: number;
  firstPeriodSec: number;
  limitFrequencyHz: number;
  requiresDynamicCheck: boolean;
  epsilonParameter: number;
  dynamicFactorXi: number;
  pulsationFactorZeta: number;
  spatialCorrelationNu: number;
  meanWindKPa: number;
  pulsationWindKPa: number;
  totalWindKPa: number;
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Оценка 1-й собственной частоты колебаний консольной схемы здания/мачты (обобщённая задача M, K по 8 элементам)
 * и расчёт пульсационной составляющей ветра по СП 20.13330.2016 разд. 11.
 */
export function analyzeDynamicWindAndFrequency(args: {
  heightM: number;
  widthAcrossWindM: number;
  elasticModulusMPa: number;
  inertiaM4: number;
  linearMassTonsPerM: number;
  topLumpedMassTons?: number;
  windW0KPa: number;
  terrainType: 'A' | 'B' | 'C';
  aeroCoeffC?: number;
  gammaF?: number;
  dampingDelta?: 0.15 | 0.30;
}): DynamicWindResult {
  pos(args.heightM, 'Высота здания / сооружения H, м');
  pos(args.widthAcrossWindM, 'Ширина наветренной грани B, м');
  pos(args.elasticModulusMPa, 'Модуль упругости E, МПа');
  pos(args.inertiaM4, 'Момент инерции I, м⁴');
  pos(args.linearMassTonsPerM, 'Погонная масса m, т/м');
  pos(args.windW0KPa, 'Нормативное ветровое давление w0, кПа');
  const topMass = args.topLumpedMassTons ?? 0;
  nonNeg(topMass, 'Сосредоточенная масса на верху, т');

  const H = args.heightM;
  const EI = args.elasticModulusMPa * 1000 * args.inertiaM4; // kN*m^2 (= 1000 kg*m^3/s^2? Note: 1 kN = 1 t*m/s^2! So kN*m^2 / (t * m^3) = 1/s^2!)

  // Exact matrix Rayleigh / inverse iteration on 8 cantilever beam elements with consistent mass + static condensation of rotations
  // Or simplified 8-node lumped flexibility matrix F = K^{-1} -> find largest eigenvalue λ_max = 1/ω1^2 via power iteration!
  const nElem = 8;
  const le = H / nElem;
  const nDof = (nElem + 1) * 2;
  const K = Array.from({ length: nDof }, () => Array<number>(nDof).fill(0));
  const k12 = (12 * EI) / le ** 3;
  const k6 = (6 * EI) / le ** 2;
  const k4 = (4 * EI) / le;
  const k2 = (2 * EI) / le;
  const ke = [
    [k12, k6, -k12, k6],
    [k6, k4, -k6, k2],
    [-k12, -k6, k12, -k6],
    [k6, k2, -k6, k4],
  ];
  for (let e = 0; e < nElem; e += 1) {
    const map = [e * 2, e * 2 + 1, (e + 1) * 2, (e + 1) * 2 + 1];
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) K[map[r]][map[c]] += ke[r][c];
    }
  }
  const free = Array.from({ length: nDof - 2 }, (_, i) => i + 2); // fix node 0 (v0, theta0)
  const redK = free.map(r => free.map(c => K[r][c]));
  const lumpedMass = Array<number>(free.length).fill(0);
  for (let i = 1; i <= nElem; i += 1) {
    const mNode = (i === nElem ? 0.5 * args.linearMassTonsPerM * le + topMass : args.linearMassTonsPerM * le);
    lumpedMass[(i - 1) * 2] = mNode; // translational DOF v_i
    lumpedMass[(i - 1) * 2 + 1] = 0;  // rotational inertia negligible
  }

  // Inverse power iteration: K * x_{k+1} = M * x_k -> λ = (x_k^T M x_{k+1}) / (x_{k+1}^T M x_{k+1}) = ω1^2
  let phi = free.map((_, idx) => (idx % 2 === 0 ? ((Math.floor(idx / 2) + 1) / nElem) ** 2 : 0));
  let omegaSq = 1;
  for (let iter = 0; iter < 18; iter += 1) {
    const rhs = phi.map((v, i) => lumpedMass[i] * v);
    const solved = solveLinearSystem(redK, rhs);
    if (!solved.ok) break;
    const next = solved.result.solution;
    let num = 0;
    let den = 0;
    let maxAbs = 0;
    for (let i = 0; i < next.length; i += 1) {
      num += phi[i] * lumpedMass[i] * next[i];
      den += next[i] * lumpedMass[i] * next[i];
      maxAbs = Math.max(maxAbs, Math.abs(next[i]));
    }
    if (den > 1e-18) omegaSq = num / den;
    if (maxAbs > 1e-18) phi = next.map(v => v / maxAbs);
  }

  const omega1 = Math.sqrt(Math.max(1e-12, omegaSq));
  const firstFrequencyHz = omega1 / (2 * Math.PI);
  const firstPeriodSec = 1 / firstFrequencyHz;

  // СП 20.13330 табл. 11.2, 11.4, 11.5 (оценочно для z_eq = 0.8 * H)
  const zEq = Math.max(5, 0.8 * H);
  const kParams = {
    A: { k10: 1.0, alpha: 0.20, zeta10: 0.76 },
    B: { k10: 0.65, alpha: 0.30, zeta10: 1.06 },
    C: { k10: 0.40, alpha: 0.40, zeta10: 1.78 },
  }[args.terrainType];

  const kZ = kParams.k10 * (zEq / 10) ** kParams.alpha;
  const pulsationFactorZeta = Math.max(0.4, kParams.zeta10 * (zEq / 10) ** (-0.15));

  const gammaF = args.gammaF ?? 1.4;
  const delta = args.dampingDelta ?? 0.30;
  // Предельная частота f_l по СП 20 табл. 11.5 (справочная аппроксимация)
  const limitFrequencyHz = delta === 0.30 ? 1.15 : 3.2;
  const requiresDynamicCheck = firstFrequencyHz < limitFrequencyHz;

  // Безразмерный период/параметр ε = sqrt(w0 * k(z_eq) * γf) / (940 * f1) (с учётом w0 в Па vs 940 в единицах СП: при w0 кПа => sqrt(w0*1000) / (940*f1))
  // В СП 20 п. 11.1.8: T1 * sqrt(w0 * k * γf) / 940 -> при w0 в Па, 940 в единицах; проверим: для w0=300 Па, k=1, γf=1.4 -> sqrt(420)=20.5, 20.5/940 = 0.0218/f1. При f1=0.5 Гц => ε = 0.0436.
  const epsilonParameter = Math.sqrt(args.windW0KPa * 1000 * kZ * gammaF) / (940 * firstFrequencyHz);

  // Коэффициент динамичности ξ (СП 20 фиг. 11.1: рост от 1.0 при ε=0 до ~2.1 при δ=0.30 и ε=0.1, до ~2.9 при δ=0.15)
  const xiMax = delta === 0.30 ? 2.15 : 2.95;
  const dynamicFactorXi = !requiresDynamicCheck
    ? 1.0
    : Math.min(xiMax, 1.0 + Math.min(1.0, epsilonParameter / 0.08) * (xiMax - 1.0));

  // Пространственная корреляция ν (СП 20 табл. 11.6, в зависимости от ρ = B и χ = H, упрощённо по площади наветренной грани)
  const spatialCorrelationNu = Math.max(0.55, Math.min(0.95, 1.0 / (1 + 0.008 * H + 0.006 * args.widthAcrossWindM)));

  const aeroC = args.aeroCoeffC ?? 1.4;
  const meanWindKPa = args.windW0KPa * kZ * aeroC;
  const pulsationWindKPa = meanWindKPa * pulsationFactorZeta * spatialCorrelationNu * dynamicFactorXi;
  const totalWindKPa = meanWindKPa + pulsationWindKPa;

  const warnings: string[] = [
    'Отдельный модуль динамики и пульсации ветра по СП 20.13330.2016 разд. 11 (1-й консольный тон, с учётом z_eq=0.8H); при сложной геометрии уточняйте модальный анализ.',
  ];
  if (requiresDynamicCheck) {
    warnings.push(`f1 = ${firstFrequencyHz.toFixed(2)} Гц < f_l = ${limitFrequencyHz.toFixed(2)} Гц: конструкция чувствительна к динамике ветра (ξ = ${dynamicFactorXi.toFixed(2)}).`);
  }

  return {
    firstFrequencyHz,
    firstPeriodSec,
    limitFrequencyHz,
    requiresDynamicCheck,
    epsilonParameter,
    dynamicFactorXi,
    pulsationFactorZeta,
    spatialCorrelationNu,
    meanWindKPa,
    pulsationWindKPa,
    totalWindKPa,
    warnings,
    steps: [
      { stepTitle: '1-я собственная частота и период (консоль)', formula: 'K·φ₁ = ω₁²·M·φ₁;  f₁ = ω₁/(2π)', result: `f₁ = ${firstFrequencyHz.toFixed(3)} Гц (T₁ = ${firstPeriodSec.toFixed(3)} с)` },
      { stepTitle: 'Критерий динамики СП 20 (табл. 11.5)', formula: 'ε = √(w₀·k·γ_f) / (940·f₁)', result: `ε = ${epsilonParameter.toFixed(4)} → ξ = ${dynamicFactorXi.toFixed(3)} (f_l=${limitFrequencyHz} Гц)` },
      { stepTitle: 'Средняя и пульсационная составляющие ветра', formula: 'w_p = w_m · ζ · ν · ξ;  w = w_m + w_p', result: `w_m=${meanWindKPa.toFixed(3)} + w_p=${pulsationWindKPa.toFixed(3)} = ${totalWindKPa.toFixed(3)} кПа` },
    ],
  };
}
