import type { CalculationStep } from '../calculations/model';
import { CONCRETE_RBT_MPA, REBAR_GRADE_PARAMS, type ConcreteClassId, type RebarGradeId } from '../field/rebar';

const CONCRETE_RB_MPA: Record<ConcreteClassId, number> = {
  B15: 8.5,
  B20: 11.5,
  B25: 14.5,
  B30: 17.0,
  B35: 19.5,
  B40: 22.0,
};

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

// =========================================================================
// 1. N–M ДИАГРАММА НЕСУЩЕЙ СПОСОБНОСТИ ЖБ КОЛОННЫ (СП 63.13330)
// =========================================================================

export interface ColumnInteractionPoint {
  mKNM: number;
  nKN: number;
  xi: number; // x / h0
}

export interface ColumnInteractionResult {
  curve: ColumnInteractionPoint[];
  nMaxKN: number; // предельная центральная сжимающая
  nMinTensionKN: number; // предельное чистое растяжение (отриц.)
  mPureBendingKNM: number; // момент при N=0
  etaBucklingFactor: number; // коэффициент продольного изгиба η
  designNEffectiveKN: number;
  designMEffectiveKNM: number; // M * η
  capacityAtDesignN_KNM: number;
  utilizationRatio: number;
  passes: boolean;
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Построение N–M диаграммы прямоугольного железобетонного сечения по нераздельному деформационному приближению
 * (варьирование высоты сжатой зоны x от -0.2h до 1.4h) и проверка точки (N, M) с учётом гибкости η.
 */
export function computeColumnInteractionDiagram(args: {
  widthMm: number; // b
  heightMm: number; // h (в плоскости момента M)
  coverMm: number; // a = a'
  concreteClass: ConcreteClassId;
  rebarGrade: RebarGradeId;
  asTensionMm2: number; // As (у одной грани)
  asCompMm2: number; // As' (у противоположной грани)
  effectiveLengthM: number; // l0 = μ*L
  designAxialCompressionKN: number; // N (>0 сжатие)
  designMomentKNM: number; // M (>=0)
}): ColumnInteractionResult {
  pos(args.widthMm, 'Ширина колонны b, мм');
  pos(args.heightMm, 'Высота колонны h, мм');
  pos(args.coverMm, 'Защитный слой до ц.т. стержней a, мм');
  pos(args.effectiveLengthM, 'Расчётная длина колонны l0, м');
  nonNeg(args.asTensionMm2, 'Площадь арматуры As, мм²');
  nonNeg(args.asCompMm2, 'Площадь арматуры As\', мм²');
  if (args.coverMm * 2 >= args.heightMm) throw new RangeError('Удвоенный защитный слой должен быть меньше высоты сечения.');

  const b = args.widthMm;
  const h = args.heightMm;
  const a = args.coverMm;
  const h0 = h - a;
  const rb = CONCRETE_RB_MPA[args.concreteClass];
  const rs = REBAR_GRADE_PARAMS[args.rebarGrade].rsMPa;
  const rsc = Math.min(400, rs); // СП 63: расчётное сжатие арматуры ограничено 400 МПа при кратковр./длительной оценке
  const eb = args.concreteClass === 'B15' ? 24000 : args.concreteClass === 'B20' ? 27500 : args.concreteClass === 'B25' ? 30000 : args.concreteClass === 'B30' ? 32500 : 34500;
  const es = 200000;

  const curve: ColumnInteractionPoint[] = [];
  // Чистое растяжение (x -> 0, весь бетон выключен)
  const nMinTensionKN = -((args.asTensionMm2 + args.asCompMm2) * rs) / 1000;
  const mAtTension = ((args.asCompMm2 - args.asTensionMm2) * rs * (h / 2 - a)) / 1e6;
  curve.push({ mKNM: Math.max(0, Math.abs(mAtTension)), nKN: nMinTensionKN, xi: 0 });

  // Свип высоты сжатой зоны x от 0.05*h0 до 1.25*h
  const epsCu = 0.0035;
  const epsY = rs / es;
  for (let i = 1; i <= 50; i++) {
    const x = (i / 50) * (h * 1.28);
    const xConc = Math.min(x, h);
    // Упрощённая линейная гипотеза плоских сечений для напряжений в стержнях:
    const epsS = epsCu * ((h0 - x) / Math.max(1, x)); // >0 растяжение
    const epsSc = epsCu * ((x - a) / Math.max(1, x)); // >0 сжатие
    const sigmaS = Math.max(-rsc, Math.min(rs, epsS * es));
    const sigmaSc = Math.max(-rs, Math.min(rsc, epsSc * es));

    // Равнодействующие (Н -> кН)
    const nb = (rb * b * xConc) / 1000;
    const ns = (sigmaS * args.asTensionMm2) / 1000; // растяжение вычитаем из сжатия
    const nsc = (sigmaSc * args.asCompMm2) / 1000;
    const nKN = nb + nsc - ns;

    // Момент относительно геометрического центра тяжести сечения h/2
    const mb = nb * ((h / 2 - xConc / 2) / 1000);
    const msc = nsc * ((h / 2 - a) / 1000);
    const ms = ns * ((h0 - h / 2) / 1000);
    const mKNM = Math.max(0, mb + msc + ms);
    curve.push({ mKNM, nKN, xi: x / h0 });
  }

  // Чистое центральное сжатие (СП 63)
  const nMaxKN = (rb * b * h + rsc * (args.asTensionMm2 + args.asCompMm2)) / 1000;
  curve.push({ mKNM: 0, nKN: nMaxKN, xi: 1.5 });

  // Учёт продольного изгиба η по критической силе (оценка СП 63 п. 8.1.15)
  const iConcMm4 = (b * Math.pow(h, 3)) / 12;
  const iRebarMm4 = (args.asTensionMm2 + args.asCompMm2) * Math.pow(h / 2 - a, 2);
  const dStiffness = (0.3 * eb * iConcMm4) + (0.7 * es * iRebarMm4); // Н*мм²
  const l0Mm = args.effectiveLengthM * 1000;
  const nCrKN = (Math.PI * Math.PI * dStiffness) / (l0Mm * l0Mm * 1000);
  const ratioCr = Math.min(0.92, Math.max(0, args.designAxialCompressionKN / Math.max(1, nCrKN)));
  const etaBucklingFactor = 1 / (1 - ratioCr);

  const designNEffectiveKN = args.designAxialCompressionKN;
  const designMEffectiveKNM = Math.abs(args.designMomentKNM) * etaBucklingFactor;

  // Линейная интерполяция предельного момента при данном N
  let capacityAtDesignN_KNM = 0;
  if (designNEffectiveKN <= nMaxKN && designNEffectiveKN >= nMinTensionKN) {
    for (let j = 0; j < curve.length - 1; j++) {
      const p1 = curve[j];
      const p2 = curve[j + 1];
      const lo = Math.min(p1.nKN, p2.nKN);
      const hi = Math.max(p1.nKN, p2.nKN);
      if (designNEffectiveKN >= lo - 1e-6 && designNEffectiveKN <= hi + 1e-6) {
        const span = Math.abs(p2.nKN - p1.nKN);
        const t = span > 1e-6 ? (designNEffectiveKN - p1.nKN) / (p2.nKN - p1.nKN) : 0;
        const mInterp = p1.mKNM + t * (p2.mKNM - p1.mKNM);
        capacityAtDesignN_KNM = Math.max(capacityAtDesignN_KNM, mInterp);
      }
    }
  }

  // Момент чистого изгиба при N=0
  let mPureBendingKNM = 0;
  for (let j = 0; j < curve.length - 1; j++) {
    const p1 = curve[j];
    const p2 = curve[j + 1];
    if ((p1.nKN <= 0 && p2.nKN >= 0) || (p2.nKN <= 0 && p1.nKN >= 0)) {
      const t = Math.abs(p2.nKN - p1.nKN) > 1e-6 ? (0 - p1.nKN) / (p2.nKN - p1.nKN) : 0;
      mPureBendingKNM = Math.max(mPureBendingKNM, p1.mKNM + t * (p2.mKNM - p1.mKNM));
    }
  }

  const ratioN = designNEffectiveKN > 0 ? designNEffectiveKN / Math.max(1, nMaxKN) : Math.abs(designNEffectiveKN) / Math.max(1, Math.abs(nMinTensionKN));
  const ratioM = capacityAtDesignN_KNM > 1e-6 ? designMEffectiveKNM / capacityAtDesignN_KNM : (designMEffectiveKNM > 0 ? 9.9 : ratioN);
  const utilizationRatio = designNEffectiveKN > nMaxKN || designNEffectiveKN < nMinTensionKN
    ? Math.max(1.05, ratioN)
    : Math.max(ratioN * 0.25, ratioM);
  const passes = designNEffectiveKN <= nMaxKN && designNEffectiveKN >= nMinTensionKN && designMEffectiveKNM <= capacityAtDesignN_KNM + 1e-6;

  const warnings: string[] = [];
  if (epsY > 0.005) warnings.push('Высокая деформация текучести стали.');
  if (etaBucklingFactor > 1.35) {
    warnings.push(`Значительное влияние продольного изгиба η = ${etaBucklingFactor.toFixed(2)} (рекомендуется увеличить сечение колонны).`);
  }
  if (!passes) {
    warnings.push(`Точка (N=${designNEffectiveKN.toFixed(0)} кН, M·η=${designMEffectiveKNM.toFixed(1)} кН·м) выходит за пределы N–M кривой.`);
  }

  return {
    curve,
    nMaxKN,
    nMinTensionKN,
    mPureBendingKNM,
    etaBucklingFactor,
    designNEffectiveKN,
    designMEffectiveKNM,
    capacityAtDesignN_KNM,
    utilizationRatio,
    passes,
    warnings,
    steps: [
      { stepTitle: 'Продольная жёсткость и коэффициент η (СП 63 п. 8.1.15)', formula: 'η = 1 / (1 − N / N_cr)', result: `N_cr = ${nCrKN.toFixed(0)} кН → η = ${etaBucklingFactor.toFixed(3)} · M_расч = ${designMEffectiveKNM.toFixed(1)} кН·м` },
      { stepTitle: 'Предельные характеристики сечения на N–M кривой', formula: 'Свип высоты сжатой зоны x ∈ [0; 1.3h]', result: `N_max = ${nMaxKN.toFixed(0)} кН · M(N=0) = ${mPureBendingKNM.toFixed(1)} кН·м` },
      { stepTitle: 'Итоговая проверка в точке нагружения (N, M·η)', formula: 'M·η ≤ M_ult(N)', result: `M_ult(N) = ${capacityAtDesignN_KNM.toFixed(1)} кН·м → ${passes ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'} (${(utilizationRatio * 100).toFixed(0)}%)` },
    ],
  };
}

// =========================================================================
// 2. УСИЛЕНИЕ ЖБ КОНСТРУКЦИЙ УГЛЕВОЛОКНОМ (CFRP / СП 164.1325800)
// =========================================================================

export type CfrpStrengtheningMode = 'beam-flexure' | 'beam-shear' | 'column-wrap';

export interface CfrpStrengtheningResult {
  mode: CfrpStrengtheningMode;
  requiredLayersCount: number;
  selectedLayersCount: number;
  newCapacityValue: number; // кН·м (изгиб), кН (срез или сжатие колонны)
  existingCapacityValue: number;
  gainPercent: number;
  passes: boolean;
  fabricAreaM2: number;
  epoxyAdhesiveKg: number;
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Оценочный расчёт усиления изгибаемого элемента (снизу), U-хомутами на срез и обоймой колонны углеродным холстом/ламелью (СП 164.1325800).
 */
export function checkCfrpStrengthening(args: {
  mode: CfrpStrengtheningMode;
  widthMm: number; // b (ширина балки/колонны или 1000 мм для плиты)
  heightMm: number; // h
  concreteClass: ConcreteClassId;
  existingRebarAreaMm2: number; // исходная продольная As или хомуты
  rebarGrade: RebarGradeId;
  /** Потребное расчётное усилие: M_ed (кН·м), Q_ed (кН) или N_ed (кН) */
  targetDemandValue: number;
  /** Характеристики углеволокна (напр. холст 300 г/м²: t_f=0.167 мм, Ef=230000 МПа, Rf_n=3500 МПа) */
  cfrpThicknessMm: number;
  cfrpWidthMm: number; // ширина полосы наклеивания b_f (<= b)
  cfrpModulusEfMPa: number;
  cfrpLimitStrain?: number; // предельная деформация отслоения ε_fd (обычно 0.004..0.006)
  elementLengthM: number; // длина усиливаемой зоны (для расчёта расхода в ВОР)
}): CfrpStrengtheningResult {
  pos(args.widthMm, 'Ширина b, мм');
  pos(args.heightMm, 'Высота h, мм');
  pos(args.cfrpThicknessMm, 'Толщина 1 слоя CFRP, мм');
  pos(args.cfrpWidthMm, 'Ширина полосы усиления b_f, мм');
  pos(args.cfrpModulusEfMPa, 'Модуль упругости углеволокна Ef, МПа');
  pos(args.targetDemandValue, 'Требуемое расчётное усилие');
  pos(args.elementLengthM, 'Длина усиливаемого участка, м');

  const rb = CONCRETE_RB_MPA[args.concreteClass];
  const rbt = CONCRETE_RBT_MPA[args.concreteClass];
  const rs = REBAR_GRADE_PARAMS[args.rebarGrade].rsMPa;
  const b = args.widthMm;
  const h = args.heightMm;
  const h0 = Math.max(50, h - 40);
  const epsFd = Math.min(0.009, Math.max(0.0025, args.cfrpLimitStrain ?? 0.005));
  const rfDesignMPa = Math.min(1800, epsFd * args.cfrpModulusEfMPa * 0.85);

  let existingCapacityValue = 0;
  let newCapacityValue = 0;
  let requiredLayersCount = 1;
  let selectedLayersCount = 1;
  let fabricAreaM2 = 0;

  if (args.mode === 'beam-flexure') {
    const zArmMm = 0.88 * h0;
    existingCapacityValue = (args.existingRebarAreaMm2 * rs * zArmMm) / 1e6; // кН·м
    const deltaM_KNM = Math.max(0, args.targetDemandValue - existingCapacityValue);
    const reqForceF_N = (deltaM_KNM * 1e6) / (0.94 * h);
    const forcePerLayerN = args.cfrpWidthMm * args.cfrpThicknessMm * rfDesignMPa;
    requiredLayersCount = Math.max(0, Math.ceil(reqForceF_N / Math.max(1, forcePerLayerN)));
    selectedLayersCount = Math.max(1, requiredLayersCount);
    // Ограничение высоты сжатой зоны бетона (чтобы бетон не раздавило до включения холста)
    const maxConcCapacityKNM = (0.38 * rb * b * h0 * h0) / 1e6;
    newCapacityValue = Math.min(maxConcCapacityKNM, existingCapacityValue + (selectedLayersCount * forcePerLayerN * (0.94 * h)) / 1e6);
    fabricAreaM2 = selectedLayersCount * (args.cfrpWidthMm / 1000) * args.elementLengthM;
  } else if (args.mode === 'beam-shear') {
    // Существующая поперечная сила Qb + Qsw
    existingCapacityValue = (1.5 * rbt * b * h0) / 1000 + (args.existingRebarAreaMm2 * rs * 0.5) / 1000;
    const deltaQ_KN = Math.max(0, args.targetDemandValue - existingCapacityValue);
    // U-хомуты с 2 сторон: ширина полосы = шаг, толщина t_f * 2 ветви
    const qPerLayerKN = (2 * args.cfrpThicknessMm * 0.8 * h0 * rfDesignMPa * (args.cfrpWidthMm / Math.max(args.cfrpWidthMm, 250))) / 1000;
    requiredLayersCount = Math.max(0, Math.ceil(deltaQ_KN / Math.max(1, qPerLayerKN)));
    selectedLayersCount = Math.max(1, requiredLayersCount);
    newCapacityValue = existingCapacityValue + selectedLayersCount * qPerLayerKN;
    const uPerimeterM = (b + 2 * h * 0.85) / 1000;
    fabricAreaM2 = selectedLayersCount * uPerimeterM * args.elementLengthM * 0.7;
  } else {
    // Обойма колонны (увеличение приведённой прочности бетона Rb,cc по СП 164)
    existingCapacityValue = (rb * b * h + Math.min(400, rs) * args.existingRebarAreaMm2) / 1000;
    const dEqMm = Math.hypot(b, h);
    const fLPerLayerMPa = (2 * args.cfrpThicknessMm * Math.min(1100, 0.004 * args.cfrpModulusEfMPa)) / dEqMm;
    const kShape = 0.55; // для прямоугольного сечения с закругл. углами R>=20 мм
    for (let n = 1; n <= 12; n++) {
      const rbConf = rb + 2.5 * kShape * n * fLPerLayerMPa;
      const cap = (rbConf * b * h + Math.min(400, rs) * args.existingRebarAreaMm2) / 1000;
      selectedLayersCount = n;
      newCapacityValue = cap;
      if (cap >= args.targetDemandValue) break;
    }
    requiredLayersCount = selectedLayersCount;
    const perimM = (2 * (b + h)) / 1000;
    fabricAreaM2 = selectedLayersCount * perimM * args.elementLengthM * 1.1; // +10% нахлёст замка обоймы
  }

  const passes = newCapacityValue >= args.targetDemandValue - 1e-4;
  const gainPercent = existingCapacityValue > 1e-6 ? ((newCapacityValue - existingCapacityValue) / existingCapacityValue) * 100 : 0;
  // Расход эпоксидного праймера + клея ~1.4 кг/м² + 0.6 кг/м² на каждый слой
  const epoxyAdhesiveKg = fabricAreaM2 * 1.45;

  const warnings: string[] = [
    'Обязательна подготовка основания: скругление углов R ≥ 20 мм, снятие цементного молока до крупного заполнителя и контроль влажности ≤ 4%.',
  ];
  if (selectedLayersCount >= 5) {
    warnings.push(`Требуется ${selectedLayersCount} слоёв CFRP (> 4 слоёв) — риск преждевременного отслоения по бетону; проверьте анкеровку U-бандажами.`);
  }
  if (!passes) {
    warnings.push('Несущая способность ограничена прочностью сжатой зоны бетона (невозможно компенсировать только наклейкой углеволокна).');
  }

  const unitStr = args.mode === 'beam-flexure' ? 'кН·м' : 'кН';
  return {
    mode: args.mode,
    requiredLayersCount,
    selectedLayersCount,
    newCapacityValue,
    existingCapacityValue,
    gainPercent,
    passes,
    fabricAreaM2,
    epoxyAdhesiveKg,
    warnings,
    steps: [
      { stepTitle: 'Расчётная прочность CFRP с учётом отслоения (СП 164)', formula: 'R_f,d = min(1800, ε_fd · E_f · 0.85)', result: `ε_fd = ${(epsFd * 1000).toFixed(1)}‰ → R_f,d = ${rfDesignMPa.toFixed(0)} МПа` },
      { stepTitle: 'Несущая способность до и после усиления', formula: 'Учёт вклада слоёв n_f без перегруза бетона', result: `Было ${existingCapacityValue.toFixed(1)} → Стало ${newCapacityValue.toFixed(1)} ${unitStr} (+${gainPercent.toFixed(0)}%, слоёв: ${selectedLayersCount})` },
      { stepTitle: 'Ведомость материалов усиления (для ВОР)', formula: 'S_холст = n_f · B_разв · L (+нахлёст);  M_эп ≈ 1.45·S', result: `Холст CFRP: ${fabricAreaM2.toFixed(2)} м² · Эпоксидный клей: ${epoxyAdhesiveKg.toFixed(1)} кг` },
    ],
  };
}

// =========================================================================
// 3. ПОДПОРНАЯ L / T-ОБРАЗНАЯ ЖБ СТЕНА + АРМАТУРНЫЙ DXF
// =========================================================================

export interface RetainingWallResult {
  ka: number;
  activeThrustKNPerM: number;
  overturningSafetyFactor: number; // K_опр >= 1.5
  slidingSafetyFactor: number; // K_сдв >= 1.2
  eccentricityM: number;
  maxSoilPressureKPa: number;
  minSoilPressureKPa: number;
  passesStability: boolean;
  passesSoilBearing: boolean;
  stemRebarAsCm2PerM: number;
  footingRebarAsCm2PerM: number;
  recommendedRebarText: string;
  concreteM3PerM: number;
  dxfDrawingText: string;
  steps: CalculationStep[];
  warnings: string[];
}

export function checkRetainingWallAndBuildDxf(args: {
  wallHeightM: number; // H общая высота от низа подошвы
  footingWidthM: number; // B ширина подошвы
  toeLengthM: number; // вылет переднего носка (0 для чисто L-стены с вылетом назад)
  stemThicknessBaseM: number; // толщина стенки у основания
  footingThicknessM: number; // толщина подошвы
  soilPhiDeg: number;
  soilUnitWeightKNM3: number;
  soilAllowableBearingKPa: number; // R_гр
  baseFrictionMu: number; // tg(φ_осн) ~ 0.40..0.55
  surchargeQKPa: number; // пригрузка сверху
  concreteClass: ConcreteClassId;
  rebarGrade: RebarGradeId;
}): RetainingWallResult {
  pos(args.wallHeightM, 'Высота подпорной стены H, м');
  pos(args.footingWidthM, 'Ширина подошвы B, м');
  nonNeg(args.toeLengthM, 'Вылет переднего носка, м');
  pos(args.stemThicknessBaseM, 'Толщина стебля у подошвы, м');
  pos(args.footingThicknessM, 'Толщина подошвы, м');
  pos(args.soilAllowableBearingKPa, 'Расчётное сопротивление основания R_гр, кПа');

  const H = args.wallHeightM;
  const B = args.footingWidthM;
  const toe = Math.min(B - args.stemThicknessBaseM, args.toeLengthM);
  const tStem = args.stemThicknessBaseM;
  const tFoot = args.footingThicknessM;
  const heel = Math.max(0, B - toe - tStem);

  const phiRad = (args.soilPhiDeg * Math.PI) / 180;
  const ka = Math.pow(Math.tan(Math.PI / 4 - phiRad / 2), 2);
  const gammaSoil = args.soilUnitWeightKNM3;

  // Активное давление грунта и пригрузки на полную высоту H (на 1 п.м.)
  const pSoil = gammaSoil * H * ka;
  const pQ = args.surchargeQKPa * ka;
  const fSoil = 0.5 * pSoil * H;
  const fQ = pQ * H;
  const activeThrustKNPerM = fSoil + fQ;
  const mOverturn = fSoil * (H / 3) + fQ * (H / 2);

  // Вес ЖБ конструкции и грунта над задней пяткой (на 1 п.м.)
  const gammaRc = 25;
  const hStem = Math.max(0.2, H - tFoot);
  const wFoot = B * tFoot * gammaRc;
  const wStem = hStem * tStem * gammaRc;
  const wBackfill = heel * hStem * gammaSoil;
  const wSurchargeOnHeel = heel * args.surchargeQKPa;
  const totalVerticalKN = wFoot + wStem + wBackfill + wSurchargeOnHeel;

  // Стабилизирующие моменты относительно переднего ребра подошвы (x=0)
  const mResist =
    wFoot * (B / 2) +
    wStem * (toe + tStem / 2) +
    (wBackfill + wSurchargeOnHeel) * (toe + tStem + heel / 2);

  const overturningSafetyFactor = mResist / Math.max(1e-6, mOverturn);
  const slidingSafetyFactor = (totalVerticalKN * args.baseFrictionMu) / Math.max(1e-6, activeThrustKNPerM);

  const xNet = (mResist - mOverturn) / Math.max(1e-6, totalVerticalKN);
  const eccentricityM = B / 2 - xNet;
  const maxSoilPressureKPa = (totalVerticalKN / B) * (1 + (6 * Math.abs(eccentricityM)) / B);
  const minSoilPressureKPa = (totalVerticalKN / B) * (1 - (6 * Math.abs(eccentricityM)) / B);

  const passesStability = overturningSafetyFactor >= 1.5 && slidingSafetyFactor >= 1.2 && Math.abs(eccentricityM) <= B / 6 + 1e-4;
  const passesSoilBearing = maxSoilPressureKPa <= args.soilAllowableBearingKPa && minSoilPressureKPa >= 0;

  // Армирование основания стебля (момент от грунта на высоту hStem с k_f=1.2)
  const mStemKNM = 1.2 * ((0.5 * gammaSoil * hStem * hStem * ka) * (hStem / 3) + (args.surchargeQKPa * ka * hStem) * (hStem / 2));
  const rs = REBAR_GRADE_PARAMS[args.rebarGrade].rsMPa;
  const h0StemMm = Math.max(80, tStem * 1000 - 45);
  const stemRebarAsCm2PerM = Math.max(
    0.001 * 100 * (h0StemMm / 10),
    (mStemKNM * 1e6) / (0.9 * h0StemMm * rs * 100),
  );

  const mHeelKNM = 1.15 * ((wBackfill + wSurchargeOnHeel) * (heel / 2));
  const h0FootMm = Math.max(80, tFoot * 1000 - 50);
  const footingRebarAsCm2PerM = Math.max(
    0.001 * 100 * (h0FootMm / 10),
    (Math.max(mHeelKNM, mStemKNM * 0.65) * 1e6) / (0.9 * h0FootMm * rs * 100),
  );

  // Рекомендуемая арматура с шагом 150 или 200 мм
  const pickBar = (asReqCm2: number) => {
    for (const d of [10, 12, 14, 16, 18, 20]) {
      const aOne = (Math.PI * d * d) / 400; // см²
      const perM = aOne * (1000 / 150);
      if (perM >= asReqCm2) return `Ø${d} ш.150 (${perM.toFixed(1)} см²/м)`;
    }
    return `Ø20 ш.100`;
  };
  const recommendedRebarText = `Стебель: ${pickBar(stemRebarAsCm2PerM)} · Подошва: ${pickBar(footingRebarAsCm2PerM)}`;
  const concreteM3PerM = B * tFoot + hStem * tStem;

  // Генерация простого ASCII DXF сечения подпорной стены (слои CONCRETE и REBAR)
  const dxfLines: string[] = [
    '0', 'SECTION', '2', 'ENTITIES',
  ];
  const dxfLine = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    dxfLines.push('0', 'LINE', '8', layer, '10', x1.toFixed(3), '20', y1.toFixed(3), '11', x2.toFixed(3), '21', y2.toFixed(3));
  };
  // Контур бетона (L/T-стена)
  dxfLine('CONCRETE', 0, 0, B, 0);
  dxfLine('CONCRETE', B, 0, B, tFoot);
  dxfLine('CONCRETE', B, tFoot, toe + tStem, tFoot);
  dxfLine('CONCRETE', toe + tStem, tFoot, toe + tStem, H);
  dxfLine('CONCRETE', toe + tStem, H, toe, H);
  dxfLine('CONCRETE', toe, H, toe, tFoot);
  dxfLine('CONCRETE', toe, tFoot, 0, tFoot);
  dxfLine('CONCRETE', 0, tFoot, 0, 0);
  // Рабочая арматура (слой REBAR)
  const cov = 0.045;
  dxfLine('REBAR', cov, cov, B - cov, cov); // нижняя сетка подошвы
  dxfLine('REBAR', cov, tFoot - cov, B - cov, tFoot - cov); // верхняя сетка подошвы
  dxfLine('REBAR', toe + tStem - cov, cov, toe + tStem - cov, H - cov); // рабочая растянутая сторона стебля
  dxfLine('REBAR', toe + cov, tFoot, toe + cov, H - cov); // передняя сетка стебля
  dxfLines.push('0', 'ENDSEC', '0', 'EOF');
  const dxfDrawingText = dxfLines.join('\n');

  const warnings: string[] = [];
  if (overturningSafetyFactor < 1.5) warnings.push(`Коэффициент опрокидывания K_опр=${overturningSafetyFactor.toFixed(2)} < 1.50 — увеличьте ширину задней пятки.`);
  if (slidingSafetyFactor < 1.2) warnings.push(`Коэффициент сдвига K_сдв=${slidingSafetyFactor.toFixed(2)} < 1.20 — предусмотрите противосдвиговый зуб под подошвой.`);
  if (!passesSoilBearing) warnings.push(`Давление на грунт ${maxSoilPressureKPa.toFixed(0)} кПа > R_гр (${args.soilAllowableBearingKPa} кПа) или отрыв края подошвы.`);

  return {
    ka,
    activeThrustKNPerM,
    overturningSafetyFactor,
    slidingSafetyFactor,
    eccentricityM,
    maxSoilPressureKPa,
    minSoilPressureKPa,
    passesStability,
    passesSoilBearing,
    stemRebarAsCm2PerM,
    footingRebarAsCm2PerM,
    recommendedRebarText,
    concreteM3PerM,
    dxfDrawingText,
    warnings,
    steps: [
      { stepTitle: 'Активное давление грунта (Ренкин) и устойчивость', formula: 'K_опр = M_уд / M_опр ≥ 1.5;  K_сдв = (N·μ) / E_акт ≥ 1.2', result: `E_акт = ${activeThrustKNPerM.toFixed(1)} кН/м · K_опр=${overturningSafetyFactor.toFixed(2)} · K_сдв=${slidingSafetyFactor.toFixed(2)}` },
      { stepTitle: 'Давление под подошвой и эксцентриситет', formula: 'p = (N/B)·(1 ± 6e/B) ≤ R_гр', result: `p_max = ${maxSoilPressureKPa.toFixed(0)} кПа · p_min = ${minSoilPressureKPa.toFixed(0)} кПа · e = ${(eccentricityM * 100).toFixed(1)} см` },
      { stepTitle: 'Требуемое армирование стебля и подошвы', formula: 'As = M / (0.9 · h0 · Rs)', result: `${recommendedRebarText} · Бетон ${concreteM3PerM.toFixed(2)} м³/п.м.` },
    ],
  };
}
