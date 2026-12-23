import type { CalculationStep } from '../calculations/model';

/**
 * СП 22.13330.2016 «Основания зданий и сооружений» (действующая редакция):
 * - коэффициент рассеивания напряжений α по глубине — табличная аппроксимация
 *   (двойная линейная интерполяция по ξ = 2z/b и η = l/b) для расчёта осадки
 *   методом послойного суммирования (п. 5.6.31);
 * - расчётное сопротивление грунта основания R — по формуле (5.7) п. 5.6.7:
 *   R = (γc1·γc2/k)·[Mγ·k_z·b·γ_II + Mq·d1·γ′_II + (Mq − 1)·d_b·γ′_II + Mc·c_II],
 *   коэффициенты Mγ, Mq, Mc — по формулам приложения В (табл. 5.5),
 *   γc1 и γc2 — по табл. 5.4, осреднение характеристик грунтов —
 *   по глубине Z_R (п. 5.6.10): Z_R = 0,5·b при b < 10 м; Z_R = 4 + 0,1·b при b ≥ 10 м.
 */

export type SoilKindSp22 = 'coarse-sand' | 'fine-sand' | 'silty-sand' | 'clay';

export const SOIL_KIND_LABELS: Record<SoilKindSp22, string> = {
  'coarse-sand': 'Крупнообломочные с песчаным заполнителем и пески, кроме мелких и пылеватых',
  'fine-sand': 'Пески мелкие',
  'silty-sand': 'Пески пылеватые',
  clay: 'Глинистые и крупнообломочные с глинистым заполнителем',
};

export type StructureRigiditySp22 = 'rigid-lh4' | 'rigid-lh1_5' | 'rigid-lh-less' | 'flexible';

export const STRUCTURE_RIGIDITY_LABELS: Record<StructureRigiditySp22, string> = {
  'rigid-lh4': 'Жёсткая конструктивная схема, L/H ≥ 4',
  'rigid-lh1_5': 'Жёсткая конструктивная схема, L/H ≥ 1,5',
  'rigid-lh-less': 'Жёсткая конструктивная схема, L/H < 1,5',
  flexible: 'Гибкая конструктивная схема',
};

/** Узлы сетки коэффициента рассеивания α: ξ = 2·z/b (строки) и η = l/b (столбцы; η ≥ 10 — лента). */
export const ALPHA_XI_NODES: readonly number[] = [0, 0.4, 0.8, 1.2, 1.6, 2.0, 2.4, 2.8, 3.2, 3.6, 4.0, 4.4, 4.8];
export const ALPHA_ETA_NODES: readonly number[] = [1, 1.4, 1.8, 2.4, 3.2, 5, 10];

/** Замкнутое решение для равномерно загруженной прямоугольной подошвы b×l (по нему составлена таблица СП 22.13330). */
function alphaExact(xi: number, eta: number): number {
  if (xi <= 1e-9) return 1;
  const root = Math.sqrt(xi * xi + 1 + eta * eta);
  const t1 = Math.atan(eta / (xi * root));
  const t2 = ((eta * xi) / root) * (1 / (xi * xi + 1) + 1 / (xi * xi + eta * eta));
  return Math.min(1, (2 / Math.PI) * (t1 + t2));
}

/**
 * Таблица коэффициента α, учитывающего рассеивание напряжений по глубине
 * (СП 22.13330, п. 5.6.31): значения в узлах соответствуют табличным
 * (округлены до 0,001); промежуточные — двойной линейной интерполяцией.
 */
export const ALPHA_TABLE: readonly (readonly number[])[] = ALPHA_XI_NODES.map(xi =>
  ALPHA_ETA_NODES.map(eta => Math.round(alphaExact(xi, eta) * 1000) / 1000),
);

function bracket(nodes: readonly number[], value: number): [number, number, number] {
  const last = nodes.length - 1;
  if (value <= nodes[0]) return [0, 0, 0];
  if (value >= nodes[last]) return [last, last, 0];
  let i = 0;
  while (i < last && nodes[i + 1] < value) i += 1;
  const t = (value - nodes[i]) / (nodes[i + 1] - nodes[i]);
  return [i, i + 1, t];
}

/** Коэффициент α по таблице СП 22.13330: двойная линейная интерполяция по ξ = 2·z/b и η = l/b. */
export function alphaDistributionByTable(xi: number, eta: number): number {
  if (!Number.isFinite(xi) || xi < 0) throw new RangeError('ξ = 2z/b: значение не может быть отрицательным.');
  if (!Number.isFinite(eta) || eta <= 0) throw new RangeError('η = l/b: значение должно быть больше нуля.');
  const etaUsed = Math.min(10, Math.max(1, eta));
  const [i0, i1, tXi] = bracket(ALPHA_XI_NODES, xi);
  const [j0, j1, tEta] = bracket(ALPHA_ETA_NODES, etaUsed);
  const v00 = ALPHA_TABLE[i0][j0];
  const v01 = ALPHA_TABLE[i0][j1];
  const v10 = ALPHA_TABLE[i1][j0];
  const v11 = ALPHA_TABLE[i1][j1];
  const v0 = v00 + (v01 - v00) * tEta;
  const v1 = v10 + (v11 - v10) * tEta;
  return v0 + (v1 - v0) * tXi;
}

export interface BearingCapacityFactors {
  /** Расчётный угол внутреннего трения φ_II, град (после ограничения 0…45°). */
  phiDeg: number;
  /** Вспомогательный параметр ψ приложения В СП 22.13330. */
  psi: number;
  mGamma: number;
  mQ: number;
  mC: number;
  /** Исходный φ_II был больше 45° и ограничен значением 45°. */
  phiClampedHigh: boolean;
}

/**
 * Коэффициенты Mγ, Mq, Mc по формулам приложения В СП 22.13330.2016 (табл. 5.5):
 * ψ = π / (ctg φ_II + φ_II − π/2); Mγ = ψ/4; Mq = 1 + ψ; Mc = ψ·ctg φ_II (φ_II в радианах).
 */
export function bearingCapacityFactors(phiDeg: number): BearingCapacityFactors {
  if (!Number.isFinite(phiDeg) || phiDeg < 0) {
    throw new RangeError('Угол внутреннего трения φ_II, град: значение не может быть отрицательным.');
  }
  const phiClampedHigh = phiDeg > 45;
  const phi = Math.min(45, phiDeg);
  if (phi <= 1e-9) {
    return { phiDeg: 0, psi: 0, mGamma: 0, mQ: 1, mC: Math.PI, phiClampedHigh };
  }
  const phiRad = (phi * Math.PI) / 180;
  const ctg = 1 / Math.tan(phiRad);
  const denominator = Math.max(1e-9, ctg + phiRad - Math.PI / 2);
  const psi = Math.PI / denominator;
  return {
    phiDeg: phi,
    psi,
    mGamma: psi / 4,
    mQ: 1 + psi,
    mC: psi * ctg,
    phiClampedHigh,
  };
}

export interface SoilWorkingConditions {
  gammaC1: number;
  gammaC2: number;
  soilKind: SoilKindSp22;
  rigidity: StructureRigiditySp22;
  liquidityIndex: number;
}

/** Коэффициенты условий работы γc1 и γc2 по табл. 5.4 СП 22.13330.2016. */
export function soilWorkingConditions(
  kind: SoilKindSp22,
  rigidity: StructureRigiditySp22 = 'flexible',
  liquidityIndex = 0,
): SoilWorkingConditions {
  const liquidity = Number.isFinite(liquidityIndex) ? Math.max(0, liquidityIndex) : 0;
  let gammaC1: number;
  let gammaC2: number;
  if (kind === 'coarse-sand') {
    gammaC1 = 1.4;
    gammaC2 = rigidity === 'rigid-lh4' ? 1.2 : rigidity === 'rigid-lh1_5' ? 1.1 : 1.0;
  } else if (kind === 'fine-sand') {
    gammaC1 = 1.3;
    gammaC2 = rigidity === 'rigid-lh4' ? 1.1 : 1.0;
  } else if (kind === 'silty-sand') {
    gammaC1 = 1.25;
    gammaC2 = 1.0;
  } else {
    gammaC1 = liquidity <= 0.25 ? 1.25 : liquidity <= 0.5 ? 1.2 : 1.1;
    gammaC2 = 1.0;
  }
  return { gammaC1, gammaC2, soilKind: kind, rigidity, liquidityIndex: liquidity };
}

export interface SoilResistanceLayerInput {
  name?: string;
  thicknessM: number;
  gammaKNM3: number;
  /** Угол внутреннего трения φ_II, град. */
  phiDeg?: number;
  /** Удельное сцепление c_II, кПа. */
  cohesionKPa?: number;
}

export interface DesignResistanceRArgs {
  /** Ширина подошвы b (меньшая сторона), м. */
  widthBM: number;
  /** Глубина заложения d, м. */
  depthM: number;
  /** Слои грунта ниже подошвы фундамента. */
  layers: readonly SoilResistanceLayerInput[];
  /** Осреднённое значение удельного веса грунтов выше подошвы γ′_II, кН/м³. */
  aboveBaseGammaKNM3: number;
  /** Вид грунта, залегающего непосредственно под подошвой (табл. 5.4). */
  soilKind?: SoilKindSp22;
  /** Показатель текучести I_L для глинистых грунтов. */
  liquidityIndex?: number;
  /** Тип конструктивной схемы здания (жёсткость) для γc2. */
  structureRigidity?: StructureRigiditySp22;
  /** true — характеристики приняты по таблицам (k = 1,1); false — по испытаниям (k = 1,0). */
  strengthByTables?: boolean;
  /** Приведённая глубина заложения d1, м (по умолчанию d). */
  reducedDepthD1M?: number;
  /** Глубина подвала, м (при B подвала ≤ 20 м принимается не более 2 м). */
  basementDepthM?: number;
  /** Ширина подвала, м (при B > 20 м принимается d_b = 0). */
  basementWidthM?: number;
}

/** Параметры расчёта R без размеров подошвы и глубины заложения (их берёт проверка фундамента). */
export type SoilResistanceAutoArgs = Omit<DesignResistanceRArgs, 'widthBM' | 'depthM'>;

export interface DesignResistanceRResult {
  /** Расчётное сопротивление грунта основания R, кПа. */
  R: number;
  /** Глубина осреднения характеристик Z_R, м. */
  zrM: number;
  /** Коэффициент k_z при ширине подошвы. */
  kz: number;
  /** Коэффициент k (1,0 — испытания; 1,1 — таблицы). */
  k: number;
  d1M: number;
  dbM: number;
  gammaC1: number;
  gammaC2: number;
  averagedPhiDeg: number;
  averagedCohesionKPa: number;
  averagedGammaKNM3: number;
  gammaAboveKNM3: number;
  /** Осреднённая по Z_R толщина слоёв, участвовавшая в расчёте, м. */
  averagedThicknessM: number;
  factors: BearingCapacityFactors;
  termGammaKPa: number;
  termDepthKPa: number;
  termBasementKPa: number;
  termCohesionKPa: number;
  warnings: string[];
  steps: CalculationStep[];
}

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/** Расчёт R по формуле (5.7) СП 22.13330.2016 с осреднением характеристик грунтов по Z_R. */
export function calculateDesignResistanceR(args: DesignResistanceRArgs): DesignResistanceRResult {
  pos(args.widthBM, 'Ширина подошвы b, м');
  nonNeg(args.depthM, 'Глубина заложения d, м');
  pos(args.aboveBaseGammaKNM3, 'Удельный вес грунта выше подошвы γ′_II, кН/м³');
  if (!args.layers.length) throw new RangeError('Задайте хотя бы один слой грунта ниже подошвы.');

  const b = args.widthBM;
  const zrM = b < 10 ? 0.5 * b : 4 + 0.1 * b;
  const kz = b < 10 ? 1 : 8 / b + 0.2;

  const warnings: string[] = [
    'Расчёт R — по СП 22.13330.2016 (действующая редакция): формула (5.7) п. 5.6.7, коэффициенты Mγ, Mq, Mc — по формулам приложения В (табл. 5.5), γc1 и γc2 — по табл. 5.4, осреднение характеристик грунтов по глубине Z_R — по п. 5.6.10. Уточните по данным геологии (ИГЭ) и рабочей документации.',
  ];

  let remaining = zrM;
  let sumH = 0;
  let sumPhi = 0;
  let sumC = 0;
  let sumGamma = 0;
  for (const layer of args.layers) {
    if (remaining <= 1e-9) break;
    pos(layer.thicknessM, 'Толщина слоя грунта, м');
    pos(layer.gammaKNM3, 'Удельный вес слоя грунта γ, кН/м³');
    if (layer.phiDeg === undefined || layer.cohesionKPa === undefined) {
      throw new RangeError(`Для расчёта R задайте φ_II и c_II слоя «${layer.name ?? 'слой'}» в пределах Z_R = ${zrM.toFixed(2)} м.`);
    }
    nonNeg(layer.phiDeg, 'Угол внутреннего трения φ_II, град');
    nonNeg(layer.cohesionKPa, 'Удельное сцепление c_II, кПа');
    const take = Math.min(layer.thicknessM, remaining);
    sumH += take;
    sumPhi += layer.phiDeg * take;
    sumC += layer.cohesionKPa * take;
    sumGamma += layer.gammaKNM3 * take;
    remaining -= take;
  }
  if (sumH <= 1e-9) throw new RangeError('Нет слоёв грунта в пределах Z_R для расчёта R.');
  if (sumH < zrM - 1e-9) {
    warnings.push(`Слои грунта заданы на глубину ${sumH.toFixed(2)} м < Z_R = ${zrM.toFixed(2)} м — осреднение выполнено по имеющимся слоям.`);
  }

  const phiAvg = sumPhi / sumH;
  const cAvg = sumC / sumH;
  const gammaAvg = sumGamma / sumH;

  const rigidity = args.structureRigidity ?? 'flexible';
  const liquidity = args.liquidityIndex ?? 0;
  let gammaC1 = 1;
  let gammaC2 = 1;
  if (args.soilKind) {
    const wc = soilWorkingConditions(args.soilKind, rigidity, liquidity);
    gammaC1 = wc.gammaC1;
    gammaC2 = wc.gammaC2;
  } else {
    warnings.push('Вид грунта под подошвой не задан — принято γc1 = γc2 = 1,0 (в запас); уточните по табл. 5.4 СП 22.13330.');
  }
  const k = args.strengthByTables === false ? 1 : 1.1;

  const d1 = args.reducedDepthD1M ?? args.depthM;
  nonNeg(d1, 'Приведённая глубина заложения d1, м');
  const basementWidthM = args.basementWidthM ?? 0;
  const basementDepthM = args.basementDepthM ?? 0;
  nonNeg(basementWidthM, 'Ширина подвала, м');
  nonNeg(basementDepthM, 'Глубина подвала d_b, м');
  let db = 0;
  if (basementDepthM > 0 && basementWidthM > 0) {
    if (basementWidthM > 20) {
      db = 0;
      warnings.push('Ширина подвала более 20 м — принято d_b = 0 (п. 5.6.7 СП 22.13330).');
    } else {
      db = Math.min(basementDepthM, 2);
    }
  }

  const factors = bearingCapacityFactors(phiAvg);
  if (factors.phiClampedHigh) {
    warnings.push(`Осреднённый угол φ_II = ${phiAvg.toFixed(1)}° > 45° — коэффициенты Mγ, Mq, Mc приняты при φ_II = 45° (край таблицы 5.5).`);
  }
  const gammaAbove = args.aboveBaseGammaKNM3;
  const termGammaKPa = factors.mGamma * kz * b * gammaAvg;
  const termDepthKPa = factors.mQ * d1 * gammaAbove;
  const termBasementKPa = (factors.mQ - 1) * db * gammaAbove;
  const termCohesionKPa = factors.mC * cAvg;
  const R = ((gammaC1 * gammaC2) / k) * (termGammaKPa + termDepthKPa + termBasementKPa + termCohesionKPa);

  const fmt = (v: number, d = 2) => v.toFixed(d);
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Осреднение характеристик грунтов на глубине Z_R и коэффициенты Mγ, Mq, Mc',
      formula: 'Z_R = 0,5·b (b < 10 м) или 4 + 0,1·b (b ≥ 10 м); X̄ = ΣX_i·h_i / Σh_i; '
        + 'ψ = π/(ctg φ̄ + φ̄ − π/2); Mγ = ψ/4; Mq = 1 + ψ; Mc = ψ·ctg φ̄',
      substitution: `Z_R = ${fmt(zrM)} м; φ̄ = ${fmt(phiAvg, 1)}°, c̄ = ${fmt(cAvg, 1)} кПа, γ̄_II = ${fmt(gammaAvg, 2)} кН/м³; `
        + `ψ = ${fmt(factors.psi, 3)}; Mγ = ${fmt(factors.mGamma, 3)}, Mq = ${fmt(factors.mQ, 3)}, Mc = ${fmt(factors.mC, 3)}`,
      result: `Mγ = ${fmt(factors.mGamma, 3)}; Mq = ${fmt(factors.mQ, 3)}; Mc = ${fmt(factors.mC, 3)}`,
      clauseRef: 'СП 22.13330.2016 п. 5.6.10, прил. В (табл. 5.5)',
    },
    {
      stepTitle: 'Коэффициенты условий работы и k_z',
      formula: 'γc1, γc2 — по табл. 5.4; k = 1,0 (испытания) или 1,1 (таблицы); k_z = 1 (b < 10 м) или 8/b + 0,2',
      substitution: `b = ${fmt(b, 2)} м; γc1 = ${fmt(gammaC1, 2)}, γc2 = ${fmt(gammaC2, 2)}; k = ${fmt(k, 1)}; k_z = ${fmt(kz, 3)}; d1 = ${fmt(d1, 2)} м; d_b = ${fmt(db, 2)} м`,
      result: `γc1·γc2/k = ${fmt((gammaC1 * gammaC2) / k, 3)}; k_z = ${fmt(kz, 3)}`,
      clauseRef: 'СП 22.13330.2016 табл. 5.4, п. 5.6.7',
    },
    {
      stepTitle: 'Расчётное сопротивление грунта основания R',
      formula: 'R = (γc1·γc2/k)·[Mγ·k_z·b·γ_II + Mq·d1·γ′_II + (Mq − 1)·d_b·γ′_II + Mc·c_II]',
      substitution: `R = ${fmt((gammaC1 * gammaC2) / k, 3)}·[${fmt(termGammaKPa, 1)} + ${fmt(termDepthKPa, 1)} + ${fmt(termBasementKPa, 1)} + ${fmt(termCohesionKPa, 1)}] кПа`,
      result: `R = ${fmt(R, 1)} кПа`,
      clauseRef: 'СП 22.13330.2016 п. 5.6.7, формула (5.7)',
    },
  ];

  return {
    R,
    zrM,
    kz,
    k,
    d1M: d1,
    dbM: db,
    gammaC1,
    gammaC2,
    averagedPhiDeg: phiAvg,
    averagedCohesionKPa: cAvg,
    averagedGammaKNM3: gammaAvg,
    gammaAboveKNM3: gammaAbove,
    averagedThicknessM: sumH,
    factors,
    termGammaKPa,
    termDepthKPa,
    termBasementKPa,
    termCohesionKPa,
    warnings,
    steps,
  };
}
