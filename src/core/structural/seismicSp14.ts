import type { CalculationStep } from '../calculations/model';

/** Сейсмичность площадки в баллах (расчётная). */
export type SeismicityPoints = 7 | 8 | 9;

/** Категория грунта по сейсмическим свойствам (СП 14.13330). */
export type SeismicSoilCategory = 'I' | 'II' | 'III';

/** Тип здания: конструктивная схема и способность к рассеиванию энергии. */
export type SeismicBuildingType = 'frame-rc' | 'frame-steel' | 'wall-masonry' | 'wall-panel';

export interface SeismicSoilParams {
  label: string;
  coefficientS: number;
  betaMax: number;
  plateauEndS: number;
}

/** Упрощённые параметры грунтовых условий: S, β_max и конец плато спектра T₀. */
export const SEISMIC_SOILS: Record<SeismicSoilCategory, SeismicSoilParams> = {
  I: { label: 'I — скальные и маловлажные крупнообломочные грунты', coefficientS: 1.0, betaMax: 2.5, plateauEndS: 0.4 },
  II: { label: 'II — плотные песчаные и глинистые грунты с низким УГВ', coefficientS: 1.1, betaMax: 2.5, plateauEndS: 0.4 },
  III: { label: 'III — водонасыщенные пески и глинистые грунты с высоким УГВ', coefficientS: 1.2, betaMax: 2.0, plateauEndS: 0.8 },
};

export interface SeismicBuildingParams {
  label: string;
  kPsi: number;
  periodPerFloorS: number;
}

/** Упрощённые параметры здания: K_ψ и период основного тона на один этаж. */
export const SEISMIC_BUILDINGS: Record<SeismicBuildingType, SeismicBuildingParams> = {
  'frame-rc': { label: 'Железобетонный каркас', kPsi: 1.0, periodPerFloorS: 0.1 },
  'frame-steel': { label: 'Стальной каркас', kPsi: 1.0, periodPerFloorS: 0.1 },
  'wall-masonry': { label: 'Здание с несущими кирпичными стенами', kPsi: 0.9, periodPerFloorS: 0.06 },
  'wall-panel': { label: 'Панельное / крупнопанельное здание', kPsi: 0.9, periodPerFloorS: 0.07 },
};

/** Коэффициент сейсмичности K в долях g: 7/8/9 баллов — 0,10 / 0,20 / 0,40 (ускорения ≈ 1 / 2 / 4 м/с²). */
export const SEISMIC_POINT_COEFFICIENTS: Record<SeismicityPoints, number> = { 7: 0.1, 8: 0.2, 9: 0.4 };

/** Доля вертикальной сейсмической нагрузки от горизонтальной (принято 0,5 — оценочно). */
export const SEISMIC_VERTICAL_FACTOR = 0.5;
/** Нижняя граница коэффициента динамичности на длинном участке спада. */
export const SEISMIC_BETA_MIN = 0.8;
/** Начало плато коэффициента динамичности, с. */
export const SEISMIC_PLATEAU_START_S = 0.1;

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
}

/** Коэффициент динамичности β(T) по упрощённой аппроксимации спектра (СП 14.13330, рисунок 5.3). */
export function seismicDynamicCoefficient(periodS: number, soil: SeismicSoilCategory): number {
  const soilParams = SEISMIC_SOILS[soil];
  if (!soilParams) throw new RangeError('Категория грунта по сейсмическим свойствам должна быть I, II или III.');
  if (!Number.isFinite(periodS) || periodS <= 0) return 1;
  if (periodS <= SEISMIC_PLATEAU_START_S) {
    return 1 + (soilParams.betaMax - 1) * (periodS / SEISMIC_PLATEAU_START_S);
  }
  if (periodS <= soilParams.plateauEndS) return soilParams.betaMax;
  return Math.max(SEISMIC_BETA_MIN, (soilParams.betaMax * soilParams.plateauEndS) / periodS);
}

export interface SeismicFloorLoad {
  floor: number;
  elevationM: number;
  weightKN: number;
  modeShape: number;
  distributionFactor: number;
  seismicForceKN: number;
  storyShearKN: number;
  storyMomentKNM: number;
  /** Дополнительная поперечная сила крайней рамы от кручения (СП 14, e_t), кН. */
  torsionalEdgeShearKN: number;
  /** Расчётная поперечная сила этажа с учётом кручения, кН. */
  designStoryShearWithTorsionKN: number;
  permanentAxialKN: number;
  verticalSeismicKN: number;
  designAxialMaxKN: number;
  designAxialMinKN: number;
}

export interface SeismicSp14Result {
  seismicityPoints: SeismicityPoints;
  soilCategory: SeismicSoilCategory;
  buildingType: SeismicBuildingType;
  floorCount: number;
  floorHeightM: number;
  floorWeightKN: number;
  buildingHeightM: number;
  totalWeightKN: number;
  periodS: number;
  coefficientK: number;
  coefficientS: number;
  beta: number;
  kPsi: number;
  effectiveWeightKN: number;
  baseShearKN: number;
  baseMomentKNM: number;
  verticalSeismicBaseKN: number;
  maxFloorForceKN: number;
  minFloorForceKN: number;
  maxDesignAxialKN: number;
  minDesignAxialKN: number;
  betaCapped: boolean;
  /** Учтено ли кручение (задан размер в плане). */
  torsionConsidered: boolean;
  /** Расчётный эксцентриситет между центрами масс и жёсткостей с случайным e_a = 0,05·B, м. */
  torsionalEccentricityM: number;
  /** Крутящий момент в основании M_t = V₀·e_t, кН·м. */
  baseTorsionalMomentKNM: number;
  /** Множитель поперечной силы крайней рамы 1 + e_t/B. */
  torsionalShearFactor: number;
  floors: SeismicFloorLoad[];
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Упрощённый расчёт сейсмической нагрузки по первому тону (СП 14.13330):
 * T₁ = c_T·n, S_k = K·S·β(T₁)·K_ψ·η_k·Q, треугольная форма первого тона,
 * сочетание с постоянной нагрузкой и усилия по этажам для проверки несущих элементов.
 */
export function calculateSeismicLoadSp14(args: {
  seismicityPoints: SeismicityPoints;
  soilCategory: SeismicSoilCategory;
  buildingType: SeismicBuildingType;
  floorCount: number;
  floorHeightM: number;
  floorWeightKN: number;
  /** Размер здания в плане перпендикулярно направлению сейсмического воздействия B, м (для учёта кручения). */
  planWidthM?: number;
  /** Смещение центра жёсткости от центра масс, м (принимается по расчёту/симметрии). */
  stiffnessEccentricityM?: number;
}): SeismicSp14Result {
  if (!Number.isInteger(args.floorCount) || args.floorCount < 1 || args.floorCount > 60) {
    throw new RangeError('Число этажей должно быть целым от 1 до 60.');
  }
  positive(args.floorHeightM, 'Высота этажа h, м');
  positive(args.floorWeightKN, 'Вес этажа Q, кН');
  const coefficientK = SEISMIC_POINT_COEFFICIENTS[args.seismicityPoints];
  if (!coefficientK) throw new RangeError('Сейсмичность площадки должна быть 7, 8 или 9 баллов.');
  const soilParams = SEISMIC_SOILS[args.soilCategory];
  if (!soilParams) throw new RangeError('Категория грунта по сейсмическим свойствам должна быть I, II или III.');
  const buildingParams = SEISMIC_BUILDINGS[args.buildingType];
  if (!buildingParams) throw new RangeError('Выберите тип здания из списка.');

  const floorCount = args.floorCount;
  const floorHeightM = args.floorHeightM;
  const floorWeightKN = args.floorWeightKN;
  const buildingHeightM = floorCount * floorHeightM;
  const totalWeightKN = floorCount * floorWeightKN;
  const periodS = buildingParams.periodPerFloorS * floorCount;
  const beta = seismicDynamicCoefficient(periodS, args.soilCategory);
  const coefficientS = soilParams.coefficientS;
  const kPsi = buildingParams.kPsi;
  const betaCapped = periodS > soilParams.plateauEndS
    && (soilParams.betaMax * soilParams.plateauEndS) / periodS < SEISMIC_BETA_MIN;

  // Первый тон: φ_k = k/n; η_k = φ_k·Σ(Q_j·φ_j)/Σ(Q_j·φ_j²); Ση_k·Q_k = (ΣQφ)²/ΣQφ²
  let sumQPhi = 0;
  let sumQPhi2 = 0;
  for (let k = 1; k <= floorCount; k += 1) {
    const phi = k / floorCount;
    sumQPhi += floorWeightKN * phi;
    sumQPhi2 += floorWeightKN * phi * phi;
  }
  const effectiveWeightKN = (sumQPhi * sumQPhi) / sumQPhi2;
  const baseShearKN = coefficientK * coefficientS * beta * kPsi * effectiveWeightKN;

  // Кручение (СП 14.13330 п. 5.4, 5.7): случайный эксцентриситет e_a = 0,05·B плюс смещение центра жёсткости
  let torsionConsidered = false;
  let torsionalEccentricityM = 0;
  let baseTorsionalMomentKNM = 0;
  let torsionalShearFactor = 1;
  let planWidthM = 0;
  if (args.planWidthM !== undefined) {
    planWidthM = args.planWidthM;
    positive(planWidthM, 'Размер здания в плане B, м');
    const eStiff = args.stiffnessEccentricityM ?? 0;
    if (!Number.isFinite(eStiff)) throw new RangeError('Смещение центра жёсткости должно быть конечным числом.');
    torsionalEccentricityM = Math.abs(eStiff) + 0.05 * planWidthM;
    torsionConsidered = true;
    baseTorsionalMomentKNM = baseShearKN * torsionalEccentricityM;
    torsionalShearFactor = 1 + torsionalEccentricityM / planWidthM;
  }

  const forces: number[] = [];
  const factors: number[] = [];
  for (let k = 1; k <= floorCount; k += 1) {
    const phi = k / floorCount;
    const eta = (phi * sumQPhi) / sumQPhi2;
    factors.push(eta);
    forces.push(coefficientK * coefficientS * beta * kPsi * eta * floorWeightKN);
  }

  const storyShear: number[] = Array<number>(floorCount + 1).fill(0);
  let shearAcc = 0;
  for (let k = floorCount; k >= 1; k -= 1) {
    shearAcc += forces[k - 1];
    storyShear[k] = shearAcc;
  }
  const storyMoment: number[] = Array<number>(floorCount + 1).fill(0);
  for (let k = 1; k <= floorCount; k += 1) {
    let moment = 0;
    for (let j = k + 1; j <= floorCount; j += 1) {
      moment += forces[j - 1] * (j - k) * floorHeightM;
    }
    storyMoment[k] = moment;
  }
  const baseMomentKNM = forces.reduce((sum, force, index) => sum + force * (index + 1) * floorHeightM, 0);

  const floors: SeismicFloorLoad[] = [];
  for (let k = 1; k <= floorCount; k += 1) {
    const permanentAxialKN = floorWeightKN * (floorCount - k + 1);
    const verticalSeismicKN = SEISMIC_VERTICAL_FACTOR * storyShear[k];
    const torsionalEdgeShearKN = torsionConsidered ? storyShear[k] * (torsionalEccentricityM / planWidthM) : 0;
    floors.push({
      floor: k,
      elevationM: k * floorHeightM,
      weightKN: floorWeightKN,
      modeShape: k / floorCount,
      distributionFactor: factors[k - 1],
      seismicForceKN: forces[k - 1],
      storyShearKN: storyShear[k],
      storyMomentKNM: storyMoment[k],
      torsionalEdgeShearKN,
      designStoryShearWithTorsionKN: storyShear[k] + torsionalEdgeShearKN,
      permanentAxialKN,
      verticalSeismicKN,
      designAxialMaxKN: permanentAxialKN + verticalSeismicKN,
      designAxialMinKN: permanentAxialKN - verticalSeismicKN,
    });
  }

  const maxFloorForceKN = Math.max(...forces);
  const minFloorForceKN = Math.min(...forces);
  const maxDesignAxialKN = Math.max(...floors.map(f => f.designAxialMaxKN));
  const minDesignAxialKN = Math.min(...floors.map(f => f.designAxialMinKN));
  const verticalSeismicBaseKN = SEISMIC_VERTICAL_FACTOR * baseShearKN;

  const warnings: string[] = [
    `Расчёт оценочный и упрощённый: метод эквивалентной статической нагрузки по первому тону (СП 14.13330.2018). Принято: T₁ = c_T·n (${buildingParams.periodPerFloorS} с/этаж для типа «${buildingParams.label}»); K = 0,10/0,20/0,40 для 7/8/9 баллов (ускорения ≈ 1/2/4 м/с²); S = 1,0/1,1/1,2 для грунтов I–III категорий; β — плато ${soilParams.betaMax} до T₀ = ${soilParams.plateauEndS} с для грунта ${args.soilCategory} и спад β = β_max·T₀/T (не ниже 0,8); K_ψ = ${kPsi} для типа «${buildingParams.label}»; форма первого тона треугольная φ_k = k/n; вертикальная сейсмическая нагрузка 0,5·V_k; сочетание с постоянной нагрузкой — по особому сочетанию (постоянная 1,0). Уточните коэффициенты, период и форму колебаний по СП 14.13330 (таблицы 5.1–5.4, рисунок 5.3) и по данным о грунтах (СП 22.13330); для ответственных и нерегулярных зданий — динамический расчёт по акселерограммам/спектрам.`,
  ];
  if (periodS > 2) {
    warnings.push(`Период T₁ = ${periodS.toFixed(2)} с > 2 с: β принят по спаду β = β_max·T₀/T₁ (не ниже 0,8) — уточните по рисунку 5.3 СП 14.13330 и проверьте длиннопериодные составляющие.`);
  }
  if (betaCapped) {
    warnings.push(`Коэффициент динамичности ограничен снизу 0,8: β = ${beta.toFixed(3)} при T₁ = ${periodS.toFixed(2)} с — уточните по графику/формулам СП 14.13330.`);
  }
  if (floorCount > 12) {
    warnings.push(`Здание выше 12 этажей (${floorCount} эт.): период T₁ = c_T·n и треугольная форма первого тона приближённы — уточните динамическим расчётом по пространственной модели и спектрам (СП 14.13330).`);
  }
  if (args.soilCategory === 'III') {
    warnings.push('Грунты III категории: β и S приняты по упрощённым значениям — уточните сейсмические свойства основания по изысканиям (СП 22.13330) и проверьте необходимость учёта водонасыщенных грунтов.');
  }
  if (args.seismicityPoints === 9) {
    warnings.push('Сейсмичность 9 баллов: проверьте необходимость учёта кручения, нерегулярности здания, вертикальной составляющей и сейсмического сочетания по СП 14.13330.');
  }
  if (torsionConsidered) {
    warnings.push(`Учтено кручение по СП 14.13330 п. 5.4, 5.7: расчётный эксцентриситет e_t = |e_ж| + 0,05·B = ${torsionalEccentricityM.toFixed(2)} м; крутящий момент в основании M_t = ${baseTorsionalMomentKNM.toFixed(1)} кН·м; поперечная сила крайней рамы увеличена в ${torsionalShearFactor.toFixed(3)} раза. Уточните положение центра жёсткости и крутильную жёсткость по пространственной модели.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Период основного тона и коэффициент динамичности',
      formula: 'T₁ = c_T·n;  β = β_max при 0,1 ≤ T₁ ≤ T₀;  β = β_max·T₀/T₁ при T₁ > T₀ (не ниже 0,8)',
      substitution: `T₁ = ${buildingParams.periodPerFloorS}·${floorCount} = ${periodS.toFixed(3)} с; грунт ${args.soilCategory}: β_max = ${soilParams.betaMax}, T₀ = ${soilParams.plateauEndS} с → β = ${beta.toFixed(3)}`,
      result: `T₁ = ${periodS.toFixed(2)} с; β = ${beta.toFixed(3)}`,
      clauseRef: 'СП 14.13330 (рисунок 5.3 / формулы (5.5)–(5.6))',
    },
    {
      stepTitle: 'Коэффициенты сейсмичности, грунта и типа здания',
      formula: 'K = a/g (7/8/9 баллов: 0,10/0,20/0,40);  S = 1,0/1,1/1,2 (грунт I–III);  K_ψ = 1,0/0,9 (тип здания)',
      substitution: `K = ${coefficientK.toFixed(2)} (${args.seismicityPoints} баллов, a ≈ ${(coefficientK * 9.81).toFixed(2)} м/с²); S = ${coefficientS.toFixed(1)} (грунт ${args.soilCategory}); K_ψ = ${kPsi.toFixed(1)} (${buildingParams.label})`,
      result: `K = ${coefficientK.toFixed(2)}; S = ${coefficientS.toFixed(1)}; K_ψ = ${kPsi.toFixed(1)}`,
      clauseRef: 'СП 14.13330 (таблицы 5.1–5.4)',
    },
    {
      stepTitle: 'Распределение сейсмической нагрузки по высоте (первый тон)',
      formula: `φ_k = k/n;  η_k = φ_k·Σ(Q_j·φ_j)/Σ(Q_j·φ_j²) = 3k/(2n+1);  S_k = K·S·β·K_ψ·η_k·Q;  V₀ = ΣS_k;  M₀ = ΣS_k·z_k`,
      substitution: `ΣQ·φ = ${sumQPhi.toFixed(1)} кН; ΣQ·φ² = ${sumQPhi2.toFixed(1)} кН; η₁ = ${factors[0].toFixed(3)}, η_${floorCount} = ${factors[floorCount - 1].toFixed(3)}; S₁ = ${forces[0].toFixed(1)} кН; S_${floorCount} = ${forces[floorCount - 1].toFixed(1)} кН; V₀ = ${baseShearKN.toFixed(1)} кН; M₀ = ${baseMomentKNM.toFixed(1)} кН·м`,
      result: `V₀ = ${baseShearKN.toFixed(1)} кН; M₀ = ${baseMomentKNM.toFixed(1)} кН·м`,
      clauseRef: 'СП 14.13330 (первый тон, распределение по высоте)',
    },
    {
      stepTitle: 'Сочетание с постоянной нагрузкой и усилия для проверки несущих элементов',
      formula: `N_пост,k = Q·(n − k + 1);  ΔN_сейсм,k = 0,5·V_k;  N_расч = N_пост ± ΔN_сейсм;  V_k = Σ_{j=k}^n S_j;  M_k = Σ_{j>k} S_j·(z_j − z_k)`,
      substitution: `N_пост,1 = ${floors[0].permanentAxialKN.toFixed(1)} кН; ΔN_сейсм,1 = ${floors[0].verticalSeismicKN.toFixed(1)} кН; N_расч,1 = ${floors[0].designAxialMaxKN.toFixed(1)} / ${floors[0].designAxialMinKN.toFixed(1)} кН; V₁ = ${storyShear[1].toFixed(1)} кН; M₁ = ${storyMoment[1].toFixed(1)} кН·м; M₀ = ${baseMomentKNM.toFixed(1)} кН·м`,
      result: `N_расч = ${floors[0].designAxialMaxKN.toFixed(1)} / ${floors[0].designAxialMinKN.toFixed(1)} кН; V₀ = ${baseShearKN.toFixed(1)} кН; M₀ = ${baseMomentKNM.toFixed(1)} кН·м`,
      clauseRef: 'СП 14.13330 / СП 20.13330 (особое сочетание)',
    },
  ];
  if (torsionConsidered) {
    steps.push({
      stepTitle: 'Учёт кручения при сейсмическом воздействии',
      formula: 'e_t = |e_ж| + 0,05·B;  M_t = V_k·e_t;  ΔV_кр = V_k·e_t/B;  V_кр = V_k + ΔV_кр = V_k·(1 + e_t/B)',
      substitution: `B = ${planWidthM} м; e_t = ${torsionalEccentricityM.toFixed(3)} м; M_t,0 = ${baseTorsionalMomentKNM.toFixed(1)} кН·м; множитель крайней рамы 1 + e_t/B = ${torsionalShearFactor.toFixed(3)}; V₀,кр = ${(baseShearKN * torsionalShearFactor).toFixed(1)} кН`,
      result: `V₀,кр = ${(baseShearKN * torsionalShearFactor).toFixed(1)} кН (×${torsionalShearFactor.toFixed(2)})`,
      clauseRef: 'СП 14.13330 п. 5.4, 5.7 (кручение)',
    });
  }

  return {
    seismicityPoints: args.seismicityPoints,
    soilCategory: args.soilCategory,
    buildingType: args.buildingType,
    floorCount,
    floorHeightM,
    floorWeightKN,
    buildingHeightM,
    totalWeightKN,
    periodS,
    coefficientK,
    coefficientS,
    beta,
    kPsi,
    effectiveWeightKN,
    baseShearKN,
    baseMomentKNM,
    verticalSeismicBaseKN,
    maxFloorForceKN,
    minFloorForceKN,
    maxDesignAxialKN,
    minDesignAxialKN,
    betaCapped,
    torsionConsidered,
    torsionalEccentricityM,
    baseTorsionalMomentKNM,
    torsionalShearFactor,
    floors,
    warnings,
    steps,
  };
}
