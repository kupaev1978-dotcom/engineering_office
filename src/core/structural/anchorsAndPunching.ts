import type { CalculationStep } from '../calculations/model';
import { CONCRETE_RBT_MPA, type ConcreteClassId } from '../field/rebar';

const CONCRETE_CUBE_MPA: Record<ConcreteClassId, number> = {
  B15: 15,
  B20: 20,
  B25: 25,
  B30: 30,
  B35: 35,
  B40: 40,
};

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

// =========================================================================
// 1. АНКЕРНЫЕ ГРУППЫ, БАЗЫ КОЛОНН И ЗАКЛАДНЫЕ ДЕТАЛИ
// =========================================================================

export type AnchorBoltClass =
  | 'M12-St3' | 'M16-BSt3' | 'M20-09G2S' | 'M24-09G2S' | 'M30-09G2S' | 'M36-09G2S'
  | 'M42-09G2S' | 'M48-09G2S' | 'M56-09G2S'
  | 'M10-Chem8.8' | 'M12-Chem8.8' | 'M16-Chem8.8' | 'M20-Chem8.8' | 'M24-Chem8.8' | 'M30-Chem8.8' | 'M36-Chem8.8';

export interface AnchorBoltSpec {
  id: AnchorBoltClass;
  label: string;
  diameterMm: number;
  stressAreaMm2: number;
  rbaMPa: number;
  rbsMPa: number;
  kind: 'gost-24379' | 'chemical-anchor';
}

export const ANCHOR_BOLT_SPECS: readonly AnchorBoltSpec[] = [
  { id: 'M16-BSt3', label: 'Болт фунд. М16 (Ст3кп2, ГОСТ 24379.1)', diameterMm: 16, stressAreaMm2: 157, rbaMPa: 185, rbsMPa: 145, kind: 'gost-24379' },
  { id: 'M20-09G2S', label: 'Болт фунд. М20 (09Г2С, ГОСТ 24379.1)', diameterMm: 20, stressAreaMm2: 245, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M24-09G2S', label: 'Болт фунд. М24 (09Г2С, ГОСТ 24379.1)', diameterMm: 24, stressAreaMm2: 353, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M30-09G2S', label: 'Болт фунд. М30 (09Г2С, ГОСТ 24379.1)', diameterMm: 30, stressAreaMm2: 561, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M36-09G2S', label: 'Болт фунд. М36 (09Г2С, ГОСТ 24379.1)', diameterMm: 36, stressAreaMm2: 817, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M16-Chem8.8', label: 'Шпилька хим. анкера М16 (кл. 8.8)', diameterMm: 16, stressAreaMm2: 157, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
  { id: 'M20-Chem8.8', label: 'Шпилька хим. анкера М20 (кл. 8.8)', diameterMm: 20, stressAreaMm2: 245, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
  { id: 'M24-Chem8.8', label: 'Шпилька хим. анкера М24 (кл. 8.8)', diameterMm: 24, stressAreaMm2: 353, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
  { id: 'M12-St3', label: 'Болт фунд. М12 (Ст3кп2, ГОСТ 24379.1)', diameterMm: 12, stressAreaMm2: 84.3, rbaMPa: 185, rbsMPa: 145, kind: 'gost-24379' },
  { id: 'M42-09G2S', label: 'Болт фунд. М42 (09Г2С, ГОСТ 24379.1)', diameterMm: 42, stressAreaMm2: 1120, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M48-09G2S', label: 'Болт фунд. М48 (09Г2С, ГОСТ 24379.1)', diameterMm: 48, stressAreaMm2: 1470, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M56-09G2S', label: 'Болт фунд. М56 (09Г2С, ГОСТ 24379.1)', diameterMm: 56, stressAreaMm2: 2030, rbaMPa: 240, rbsMPa: 190, kind: 'gost-24379' },
  { id: 'M10-Chem8.8', label: 'Шпилька хим. анкера М10 (кл. 8.8)', diameterMm: 10, stressAreaMm2: 58.0, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
  { id: 'M12-Chem8.8', label: 'Шпилька хим. анкера М12 (кл. 8.8)', diameterMm: 12, stressAreaMm2: 84.3, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
  { id: 'M30-Chem8.8', label: 'Шпилька хим. анкера М30 (кл. 8.8)', diameterMm: 30, stressAreaMm2: 561, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
  { id: 'M36-Chem8.8', label: 'Шпилька хим. анкера М36 (кл. 8.8)', diameterMm: 36, stressAreaMm2: 817, rbaMPa: 420, rbsMPa: 290, kind: 'chemical-anchor' },
];

export interface AnchorBoltCoord {
  xMm: number;
  yMm: number;
  tensionKN: number;
  shearKN: number;
}

export interface AnchorGroupCheckResult {
  totalBolts: number;
  tensionPerOuterBoltKN: number;
  totalTensionGroupKN: number;
  shearPerBoltKN: number;
  steelTensionCapacityPerBoltKN: number;
  steelShearCapacityPerBoltKN: number;
  concreteConeCapacityGroupKN: number;
  concreteEdgeShearCapacityKN: number;
  utilizationSteelTensionPct: number;
  utilizationConcreteConePct: number;
  utilizationShearPct: number;
  utilizationCombinedPct: number;
  passes: boolean;
  plateWidthMm: number;
  plateHeightMm: number;
  bolts: AnchorBoltCoord[];
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Расчёт анкерной группы / опорной базы колонны / закладной детали:
 * - осевое сжатие (+) или растяжение (−) N, момент M в плоскости плиты, сдвиг V;
 * - проверка стали болтов, бетонного конуса вырыва (с учётом взаимного перекрытия и краевых расстояний c_min),
 * - проверка выкола края бетона и комбинированного критерия N–V.
 */
export function checkAnchorGroupAndBaseplate(args: {
  boltClass: AnchorBoltClass;
  concreteClass: ConcreteClassId;
  rowsAlongM: number; // >= 2
  boltsPerRow: number; // >= 1
  spacingAlongMMm: number; // s1
  spacingAcrossMMm: number; // s2
  edgeDistC1Mm: number; // расстояние до ближайшего края в направлении сдвига/момента
  edgeDistC2Mm: number; // боковое расстояние до края
  embedmentDepthHefMm: number; // глубина анкеровки h_ef
  /** Положительное N = сжатие на плиту (уменьшает отрыв), отрицательное N = отрыв/растяжение. */
  axialForceKN: number;
  momentKNM: number;
  shearForceKN: number;
  crackedConcrete?: boolean;
}): AnchorGroupCheckResult {
  const spec = ANCHOR_BOLT_SPECS.find(b => b.id === args.boltClass) ?? ANCHOR_BOLT_SPECS[1];
  const rCubeMPa = CONCRETE_CUBE_MPA[args.concreteClass];
  if (!Number.isInteger(args.rowsAlongM) || args.rowsAlongM < 2) {
    throw new RangeError('Число рядов анкеров вдоль плоскости момента должно быть целым ≥ 2.');
  }
  if (!Number.isInteger(args.boltsPerRow) || args.boltsPerRow < 1) {
    throw new RangeError('Число анкеров в одном ряду должно быть целым ≥ 1.');
  }
  pos(args.spacingAlongMMm, 'Шаг рядов s1, мм');
  if (args.boltsPerRow > 1) pos(args.spacingAcrossMMm, 'Поперечный шаг s2, мм');
  pos(args.edgeDistC1Mm, 'Краевое расстояние c1, мм');
  pos(args.edgeDistC2Mm, 'Краевое расстояние c2, мм');
  pos(args.embedmentDepthHefMm, 'Глубина анкеровки h_ef, мм');
  nonNeg(Math.abs(args.momentKNM), 'Момент');
  nonNeg(Math.abs(args.shearForceKN), 'Поперечная сила');

  const totalBolts = args.rowsAlongM * args.boltsPerRow;
  const s1 = args.spacingAlongMMm;
  const s2 = args.boltsPerRow > 1 ? args.spacingAcrossMMm : 0;

  // Габарит опорной плиты (от оси крайних болтов до края плиты принимаем 2.5*d >= 50 мм)
  const edgePlate = Math.max(50, Math.ceil(spec.diameterMm * 2.5));
  const plateHeightMm = (args.rowsAlongM - 1) * s1 + 2 * edgePlate;
  const plateWidthMm = (args.boltsPerRow - 1) * s2 + 2 * edgePlate;

  // Распределение продольных усилий по рядам анкеров от момента и осевой силы (рычажная схема)
  const leverArmMaxMm = Math.max(100, plateHeightMm - edgePlate - 0.1 * plateHeightMm);
  const absM = Math.abs(args.momentKNM);
  const absV = Math.abs(args.shearForceKN);

  // От момента + N: если N < 0 (отрыв), то N делится равномерно на все болты + момент на крайние ряды;
  // если N >= 0 (сжатие), при большом M часть рядов растянута: N_tens_row = max(0, (M*1000 / leverArmMaxMm) - N * 0.45)
  let totalTensionGroupKN = 0;
  let tensionPerOuterBoltKN = 0;
  if (args.axialForceKN < 0) {
    const pureUpliftPerRow = Math.abs(args.axialForceKN) / args.rowsAlongM;
    const momentPairForce = (absM * 1000) / leverArmMaxMm;
    const outerRowForce = pureUpliftPerRow + momentPairForce;
    tensionPerOuterBoltKN = outerRowForce / args.boltsPerRow;
    // Примерно половина (или все при отрыве) рядов растянуты
    totalTensionGroupKN = Math.abs(args.axialForceKN) + momentPairForce;
  } else {
    const momentForce = (absM * 1000) / leverArmMaxMm;
    const netRowTension = Math.max(0, momentForce - args.axialForceKN * 0.45);
    tensionPerOuterBoltKN = netRowTension / args.boltsPerRow;
    totalTensionGroupKN = netRowTension;
  }

  const shearPerBoltKN = absV / totalBolts;

  // 1. Сталь одного болта (кН)
  const steelTensionCapacityPerBoltKN = (spec.stressAreaMm2 * spec.rbaMPa) / 1000;
  const steelShearCapacityPerBoltKN = (spec.stressAreaMm2 * spec.rbsMPa) / 1000;

  // 2. Вырыв бетонного конуса группы растянутых анкеров (расчёт по EN 1992-4 / СП 513 методике)
  const kCr = args.crackedConcrete === false ? 10.1 : 7.2;
  const gammaC = 1.5;
  const nRkC0KN = (kCr * Math.sqrt(rCubeMPa) * Math.pow(args.embedmentDepthHefMm, 1.5)) / 1000;
  const sCrN = 3 * args.embedmentDepthHefMm;
  const cCrN = 1.5 * args.embedmentDepthHefMm;

  const activeRows = Math.max(1, Math.ceil(args.rowsAlongM / 2));
  const spanGroupAlong = (activeRows - 1) * s1;
  const spanGroupAcross = (args.boltsPerRow - 1) * s2;
  const cMin = Math.min(args.edgeDistC1Mm, args.edgeDistC2Mm);

  const acN0 = sCrN * sCrN;
  const acN = Math.min(acN0 * activeRows * args.boltsPerRow, (sCrN + spanGroupAlong) * (Math.min(cCrN, args.edgeDistC2Mm) + 0.5 * sCrN + spanGroupAcross));
  const psiSN = Math.min(1, 0.7 + 0.3 * (cMin / cCrN));
  const concreteConeCapacityGroupKN = Math.max(1, (nRkC0KN * (acN / acN0) * psiSN) / gammaC);

  // 3. Выкол края бетона при сдвиге к кромке c1 (оценка)
  const vRkEdgeKN = (1.7 * Math.sqrt(spec.diameterMm) * Math.pow(Math.min(args.embedmentDepthHefMm, 12 * spec.diameterMm), 0.2) * Math.sqrt(rCubeMPa) * Math.pow(args.edgeDistC1Mm, 1.5)) / 1000;
  const concreteEdgeShearCapacityKN = Math.max(1, (vRkEdgeKN * Math.max(1, args.boltsPerRow * 0.75)) / gammaC);

  const utilizationSteelTensionPct = (tensionPerOuterBoltKN / steelTensionCapacityPerBoltKN) * 100;
  const utilizationConcreteConePct = (totalTensionGroupKN / concreteConeCapacityGroupKN) * 100;
  const capShearEff = Math.min(steelShearCapacityPerBoltKN * totalBolts, concreteEdgeShearCapacityKN);
  const utilizationShearPct = (absV / capShearEff) * 100;

  const nRatio = Math.max(utilizationSteelTensionPct, utilizationConcreteConePct) / 100;
  const vRatio = utilizationShearPct / 100;
  const utilizationCombinedPct = (Math.pow(nRatio, 1.5) + Math.pow(vRatio, 1.5)) * 100;

  const bolts: AnchorBoltCoord[] = [];
  for (let r = 0; r < args.rowsAlongM; r++) {
    const yMm = -((args.rowsAlongM - 1) * s1) / 2 + r * s1;
    const isOuterTension = r === 0 && totalTensionGroupKN > 0;
    for (let c = 0; c < args.boltsPerRow; c++) {
      const xMm = -((args.boltsPerRow - 1) * s2) / 2 + c * s2;
      bolts.push({
        xMm,
        yMm,
        tensionKN: isOuterTension ? tensionPerOuterBoltKN : (args.axialForceKN < 0 ? Math.abs(args.axialForceKN) / totalBolts : 0),
        shearKN: shearPerBoltKN,
      });
    }
  }

  const warnings: string[] = [];
  if (cMin < 1.5 * args.embedmentDepthHefMm) {
    warnings.push(`Краевое расстояние c_min = ${cMin} мм < 1.5·h_ef (${(1.5 * args.embedmentDepthHefMm).toFixed(0)} мм) — несущая способность конуса снижена (ψ_s,N = ${psiSN.toFixed(2)}).`);
  }
  if (args.rowsAlongM > 1 && s1 < 3 * spec.diameterMm) {
    warnings.push('Шаг между анкерами меньше 3·d — проверьте условие сверления и заполнения раствором.');
  }
  if (utilizationCombinedPct > 100) {
    warnings.push(`ПРЕВЫШЕНИЕ: комбинированный критерий N–V составляет ${utilizationCombinedPct.toFixed(1)}% (> 100%). Увеличьте h_ef, диаметр или шаг болтов.`);
  }

  return {
    totalBolts,
    tensionPerOuterBoltKN,
    totalTensionGroupKN,
    shearPerBoltKN,
    steelTensionCapacityPerBoltKN,
    steelShearCapacityPerBoltKN,
    concreteConeCapacityGroupKN,
    concreteEdgeShearCapacityKN,
    utilizationSteelTensionPct,
    utilizationConcreteConePct,
    utilizationShearPct,
    utilizationCombinedPct,
    passes: utilizationSteelTensionPct <= 100 && utilizationConcreteConePct <= 100 && utilizationShearPct <= 100 && utilizationCombinedPct <= 100,
    plateWidthMm,
    plateHeightMm,
    bolts,
    warnings,
    steps: [
      { stepTitle: 'Схема плиты и усилия в крайнем ряду анкеров', formula: 'N_болт = max(0, M/z − 0.45N) / n_ряд', result: `Плита ${plateWidthMm}×${plateHeightMm} мм · N_болт = ${tensionPerOuterBoltKN.toFixed(1)} кН, V_болт = ${shearPerBoltKN.toFixed(1)} кН` },
      { stepTitle: 'Проверка стали болта (растяжение / срез)', formula: 'N_Rd,s = A_bn · R_ba;  V_Rd,s = A_bn · R_bs', result: `N_Rd,s = ${steelTensionCapacityPerBoltKN.toFixed(1)} кН (${utilizationSteelTensionPct.toFixed(1)}%) · V_Rd,s = ${steelShearCapacityPerBoltKN.toFixed(1)} кН` },
      { stepTitle: 'Проверка бетонного конуса вырыва и края (СП 513 / EN)', formula: 'N_Rd,c = N_Rk,c⁰ · (A_c,N / A_c,N⁰) · ψ_s,N / γ_c', result: `Конус ${concreteConeCapacityGroupKN.toFixed(1)} кН (${utilizationConcreteConePct.toFixed(1)}%) · Край ${concreteEdgeShearCapacityKN.toFixed(1)} кН` },
      { stepTitle: 'Совместное действие растяжения и среза', formula: '(N/N_Rd)^1.5 + (V/V_Rd)^1.5 ≤ 1.0', result: `${utilizationCombinedPct.toFixed(1)}% — ${utilizationCombinedPct <= 100 ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'}` },
    ],
  };
}

// =========================================================================
// 2. ПРОДАВЛИВАНИЕ МОНОЛИТНЫХ ПЛИТ И ФУНДАМЕНТОВ КОЛОННАМИ (СП 63.13330)
// =========================================================================

export type PunchingColumnPosition = 'interior' | 'edge' | 'corner';

export interface SlabPunchingResult {
  effectiveDepthMm: number; // h0
  /** Расчётный контур (за вычетом проёма), мм. */
  perimeterMm: number;
  perimeterM: number; // u, м
  holeDeductionM: number;
  fbUltKN: number; // несущая способность бетона без поперечной арматуры
  /** Синоним fbUltKN для совместимости с полевыми расчётами и пакетным режимом. */
  concreteCapacityKN: number;
  maxAllowedWithRebarKN: number; // 2 * fbUlt
  /** F / F_b,ult. */
  loadRatio: number;
  /** Вклад неуравновешенных моментов (не более 0,5·F/F_b,ult). */
  momentAmplificationRatio: number;
  /** (F + моментный вклад) / F_b,ult — использование бетона без поперечной арматуры. */
  totalUtilization: number;
  designLoadWithMomentFactorKN: number; // F * (1 + k_M)
  utilizationConcretePct: number;
  utilizationUpperLimitPct: number;
  needsShearRebar: boolean;
  exceedsUpperLimit: boolean;
  requiredQswKNPerM: number; // требуемое погонное усилие поперечной арматуры на ед. контура
  recommendedStirrupSpacingMm: number | null;
  /** Бетон без поперечной арматуры воспринимает продавливание (totalUtilization ≤ 1). */
  passes: boolean;
  /** Продавливание может быть обеспечено и с поперечной арматурой (не превышен предел 2·F_b,ult). */
  passesWithRebar: boolean;
  steps: CalculationStep[];
  warnings: string[];
}

/**
 * Единая проверка монолитной плиты / фундаментной плиты на продавливание по СП 63.13330 (п. 8.1.46–8.1.52):
 * - внутренняя, краевая и угловая колонна;
 * - вычет проёма в расчётном контуре;
 * - учёт изгибающих моментов M_loc по осям X и Y (вклад не более 0,5·F/F_b,ult);
 * - оценка потребности и шага поперечной арматуры.
 * Единственный источник истины: через эту функцию работают модуль «Проверки конструктора», пакетный режим
 * и обёртка checkSlabPunchingShear для полевых расчётов.
 */
export function checkSlabPunchingSp63(args: {
  columnPosition: PunchingColumnPosition;
  colWidthXMm: number; // a
  colDepthYMm: number; // b
  slabThicknessMm: number; // h
  coverMm: number; // a_защ (центр тяжести верхней сетки)
  concreteClass: ConcreteClassId;
  punchingForceKN: number; // F
  momentXKNM?: number; // M_x
  momentYKNM?: number; // M_y
  /** Ширина проёма вблизи колонны, проецируемая на расчётный контур, мм */
  openingDeductionMm?: number;
  /** Если крайняя/угловая колонна: расстояние от оси/грани до края плиты учитывается в типе контура */
  stirrupAreaPerPerimeterStepMm2?: number; // Asw в 1 ряду поперечных стержней на 1 грань (напр., 4Ø8 = 201 мм²)
  rebarRswMPa?: number; // 240 или 280 МПа для A240/A400/A500
}): SlabPunchingResult {
  pos(args.colWidthXMm, 'Ширина колонны a, мм');
  pos(args.colDepthYMm, 'Высота сечения колонны b, мм');
  pos(args.slabThicknessMm, 'Толщина плиты h, мм');
  pos(args.coverMm, 'Привязка до ц.т. рабочей арматуры a, мм');
  pos(args.punchingForceKN, 'Продавливающая сила F, кН');

  const h0 = args.slabThicknessMm - args.coverMm;
  if (h0 <= 20) throw new RangeError('Рабочая высота плиты h₀ = h − a должна быть больше 20 мм.');

  const rbtKPa = CONCRETE_RBT_MPA[args.concreteClass] * 1000; // МПа -> кН/м²

  // Длины участков замкнутого/разомкнутого критического контура на расстоянии h0/2 от граней колонны
  let perimeterMm = 0;
  let wxM2 = 0;
  let wyM2 = 0;
  const ax = args.colWidthXMm;
  const by = args.colDepthYMm;
  const lxM = (ax + h0) / 1000;
  const lyM = (by + h0) / 1000;

  if (args.columnPosition === 'interior') {
    perimeterMm = 2 * (ax + h0) + 2 * (by + h0);
    wxM2 = lxM * (lxM / 3 + lyM);
    wyM2 = lyM * (lyM / 3 + lxM);
  } else if (args.columnPosition === 'edge') {
    // П-образный контур: две перпендикулярные краю стороны (ax + h0/2) + одна внутренняя (by + h0)
    perimeterMm = 2 * (ax + 0.5 * h0) + (by + h0);
    const lxEdgeM = (ax + 0.5 * h0) / 1000;
    wxM2 = lxEdgeM * (lxEdgeM / 3 + lyM * 0.65);
    wyM2 = lyM * (lyM / 3 + lxEdgeM);
  } else {
    // Г-образный угловой контур: (ax + h0/2) + (by + h0/2)
    perimeterMm = (ax + 0.5 * h0) + (by + 0.5 * h0);
    const lxC = (ax + 0.5 * h0) / 1000;
    const lyC = (by + 0.5 * h0) / 1000;
    wxM2 = lxC * (lxC / 3 + lyC * 0.5);
    wyM2 = lyC * (lyC / 3 + lxC * 0.5);
  }

  const holeMm = Math.max(0, args.openingDeductionMm ?? 0);
  const netPerimeterMm = Math.max(100, perimeterMm - holeMm);
  const perimeterM = netPerimeterMm / 1000;
  const holeDeductionM = holeMm / 1000;
  const h0M = h0 / 1000;

  // Несущая способность бетона F_b,ult = R_bt * u * h0 (кН)
  const fbUltKN = rbtKPa * perimeterM * h0M;
  const maxAllowedWithRebarKN = 2.0 * fbUltKN;

  // Учёт моментов по СП 63 (M_loc = 0.5 * M при каркасе, либо приведённое приращение <= 0.5*F/Fb_ult в части коэффициента k)
  const mx = Math.abs(args.momentXKNM ?? 0);
  const my = Math.abs(args.momentYKNM ?? 0);
  const mRatioX = wxM2 > 0 ? (0.5 * mx) / (rbtKPa * wxM2 * h0M) : 0;
  const mRatioY = wyM2 > 0 ? (0.5 * my) / (rbtKPa * wyM2 * h0M) : 0;
  const loadRatio = args.punchingForceKN / fbUltKN;

  // По СП 63 п. 8.1.49 моментный вклад ограничивается половиной вклада от F: mRatio <= 0.5 * fRatio
  const momentAmplificationRatio = Math.min(0.5 * loadRatio, mRatioX + mRatioY);
  const designLoadWithMomentFactorKN = args.punchingForceKN + momentAmplificationRatio * fbUltKN;

  const totalUtilization = designLoadWithMomentFactorKN / fbUltKN;
  const utilizationConcretePct = totalUtilization * 100;
  const utilizationUpperLimitPct = (designLoadWithMomentFactorKN / maxAllowedWithRebarKN) * 100;

  const needsShearRebar = designLoadWithMomentFactorKN > fbUltKN + 1e-9;
  const exceedsUpperLimit = designLoadWithMomentFactorKN > maxAllowedWithRebarKN + 1e-9;
  const passes = totalUtilization <= 1 + 1e-9;
  const passesWithRebar = !exceedsUpperLimit;

  // Требуемое погонное усилие q_sw (кН/м контура): F_ult = F_b,ult + 0.8 * q_sw * u  =>  q_sw = (F_design - F_b,ult) / (0.8 * u)
  let requiredQswKNPerM = 0;
  let recommendedStirrupSpacingMm: number | null = null;
  if (needsShearRebar && !exceedsUpperLimit) {
    requiredQswKNPerM = Math.max(0, (designLoadWithMomentFactorKN - fbUltKN) / (0.8 * perimeterM));
    // Проверка минимального поперечного армирования: 0.25 * R_bt * h0
    const minQsw = 0.25 * rbtKPa * h0M;
    requiredQswKNPerM = Math.max(requiredQswKNPerM, minQsw);

    // Оценка шага поперечной арматуры по выбранному шагу каркасов (по умолчанию R_sw = 240 МПа, 1 ряд ~ Asw на 1м)
    const rsw = args.rebarRswMPa ?? 240;
    const oneBranchAreaMm2 = args.stirrupAreaPerPerimeterStepMm2 ?? 50.3; // Ø8 = 50.3 мм²
    // Если вдоль периметра с шагом по периметру ~150 мм ставим каркасы: F_sw на 1 ветвь = rsw*Asw / 1000 (кН)
    const forcePerStudKN = (rsw * oneBranchAreaMm2) / 1000;
    const rawSpacingMm = Math.floor((forcePerStudKN / requiredQswKNPerM) * 1000);
    recommendedStirrupSpacingMm = Math.min(Math.floor(h0 / 3), Math.max(60, rawSpacingMm));
  }

  const warnings: string[] = [
    'Расчёт оценочный: контур на расстоянии h₀/2 от граней колонны; при наличии рёбер/капителей и предварительного напряжения уточняйте по рабочей документации КЖ.',
  ];
  if (holeMm > 0) {
    warnings.push(`Из расчётного контура вычтен участок проёма ${holeMm} мм (${((holeMm / perimeterMm) * 100).toFixed(1)}% периметра).`);
  }
  if (exceedsUpperLimit) {
    warnings.push(`КРИТИЧНО: нагрузка превышает предел 2·F_b,ult = ${maxAllowedWithRebarKN.toFixed(0)} кН — поперечное армирование НЕ спасёт. Увеличьте толщину плиты, капитель или класс бетона.`);
  } else if (needsShearRebar) {
    warnings.push(`Требуется поперечное армирование в зоне продавливания (q_sw = ${requiredQswKNPerM.toFixed(1)} кН/м, шаг не более min(h₀/3, ${recommendedStirrupSpacingMm} мм) ≈ ${recommendedStirrupSpacingMm} мм).`);
  }
  if (args.rebarRswMPa === undefined && needsShearRebar && !exceedsUpperLimit) {
    warnings.push('R_sw поперечной арматуры принято по умолчанию 240 МПа (A240); для A400/A500 задайте R_sw явно (см. СП 63.13330 п. 8.1.32).');
  }

  return {
    effectiveDepthMm: h0,
    perimeterMm: netPerimeterMm,
    perimeterM,
    holeDeductionM,
    fbUltKN,
    concreteCapacityKN: fbUltKN,
    maxAllowedWithRebarKN,
    loadRatio,
    momentAmplificationRatio,
    totalUtilization,
    designLoadWithMomentFactorKN,
    utilizationConcretePct,
    utilizationUpperLimitPct,
    needsShearRebar,
    exceedsUpperLimit,
    requiredQswKNPerM,
    recommendedStirrupSpacingMm,
    passes,
    passesWithRebar,
    warnings,
    steps: [
      {
        stepTitle: 'Рабочая высота h₀ и критический контур u',
        formula: 'h₀ = h − a;  контур на h₀/2 от граней колонны (u = 2(a + h₀) + 2(b + h₀) для внутренней колонны)',
        substitution: `h₀ = ${args.slabThicknessMm} − ${args.coverMm} = ${h0} мм; u = ${perimeterM.toFixed(3)} м (${args.columnPosition}${holeMm > 0 ? `, вычет проёма ${holeMm} мм` : ''})`,
        result: `h₀ = ${h0} мм · u = ${perimeterM.toFixed(3)} м`,
        clauseRef: 'СП 63.13330 п. 8.1.46',
      },
      {
        stepTitle: 'Предельное усилие, воспринимаемое бетоном',
        formula: 'F_b,ult = R_bt · u · h₀',
        substitution: `F_b,ult = ${rbtKPa} кПа · ${perimeterM.toFixed(3)} м · ${h0M.toFixed(3)} м = ${fbUltKN.toFixed(1)} кН; предел 2·F_b,ult = ${maxAllowedWithRebarKN.toFixed(1)} кН`,
        result: `${fbUltKN.toFixed(1)} кН`,
        clauseRef: 'СП 63.13330 п. 8.1.46',
      },
      {
        stepTitle: 'Приведённая расчётная нагрузка с моментами',
        formula: 'F_прив = F + min(0.5·F/F_b,ult; 0.5·(M_x/M_bx + M_y/M_by))·F_b,ult',
        substitution: `M_x = ${mx} кН·м; M_y = ${my} кН·м; вклад моментов ${(momentAmplificationRatio * 100).toFixed(1)}% от F_b,ult; F_прив = ${designLoadWithMomentFactorKN.toFixed(1)} кН`,
        result: `${designLoadWithMomentFactorKN.toFixed(1)} кН (${utilizationConcretePct.toFixed(1)}% от F_b,ult)`,
        clauseRef: 'СП 63.13330 п. 8.1.48—8.1.49',
      },
      {
        stepTitle: 'Проверка продавливания без поперечной арматуры',
        formula: 'F_прив ≤ F_b,ult',
        substitution: `${designLoadWithMomentFactorKN.toFixed(1)} ${passes ? '≤' : '>'} ${fbUltKN.toFixed(1)} кН`,
        result: passes ? 'выполняется (бетон воспринимает продавливание)' : (exceedsUpperLimit ? 'не выполняется: превышен предел 2·F_b,ult' : 'не выполняется: требуется поперечная арматура'),
        clauseRef: 'СП 63.13330 п. 8.1.46',
      },
      {
        stepTitle: 'Поперечное армирование зоны продавливания',
        formula: 'q_sw = (F_прив − F_b,ult) / (0.8 · u);  F_прив ≤ 2·F_b,ult',
        substitution: needsShearRebar && !exceedsUpperLimit
          ? `q_sw = (${designLoadWithMomentFactorKN.toFixed(1)} − ${fbUltKN.toFixed(1)}) / (0,8·${perimeterM.toFixed(3)}) = ${requiredQswKNPerM.toFixed(1)} кН/м`
          : `предел с арматурой 2·F_b,ult = ${maxAllowedWithRebarKN.toFixed(1)} кН`,
        result: needsShearRebar
          ? (exceedsUpperLimit ? 'Недостаточно сечения (более 2·F_b,ult)' : `Требуется q_sw = ${requiredQswKNPerM.toFixed(1)} кН/м (шаг ≤ ${recommendedStirrupSpacingMm} мм)`)
          : 'Не требуется (достаточно бетона)',
        clauseRef: 'СП 63.13330 п. 8.1.50—8.1.52',
      },
    ],
  };
}
