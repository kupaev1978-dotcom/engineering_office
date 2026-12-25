import type { CalculationStep } from '../calculations/model';

/** Стандартный ряд круглых стальных воздуховодов, мм. */
export const ROUND_DUCT_DIAMETERS_MM: readonly number[] = [100, 125, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 1000, 1250];

/** Допустимый дисбаланс притока и вытяжки механической вентиляции, %. */
export const VENTILATION_IMBALANCE_LIMIT_PCT = 10;

const AIR_DENSITY_KG_M3 = 1.2;
const AIR_HEAT_CAPACITY_KJ_KG_C = 1.005;
const AIR_KINEMATIC_VISCOSITY_M2_S = 1.5e-5;
const DUCT_ROUGHNESS_M = 0.00015;

export interface VentilationRoomInput {
  id: string;
  name: string;
  /** Объём помещения V, м³. */
  volumeM3: number;
  /** Кратность притока n_пр, 1/ч. */
  supplyAch: number;
  /** Кратность вытяжки n_выт, 1/ч. */
  exhaustAch: number;
  /** Теплоизбытки Q_изб, Вт. */
  heatGainW: number;
  /** Длина участка воздуховода l, м. */
  ductLengthM: number;
}

export interface VentilationRoomResult {
  id: string;
  name: string;
  volumeM3: number;
  achSupplyFlowM3PerHour: number;
  achExhaustFlowM3PerHour: number;
  heatGainFlowM3PerHour: number;
  supplyFlowM3PerHour: number;
  exhaustFlowM3PerHour: number;
  designFlowM3PerHour: number;
  designDiameterMm: number;
  actualVelocityMS: number;
  specificLossPaPerM: number;
  pressureLossPa: number;
  /** Что определяет расчётный расход: кратность ('ach') или теплоизбытки ('heat'). */
  controlFlow: 'ach' | 'heat';
}

export interface VentilationResult {
  rooms: VentilationRoomResult[];
  airDensityKgM3: number;
  airHeatCapacityKJ: number;
  supplyTempC: number;
  extractTempC: number;
  totalSupplyM3PerHour: number;
  totalExhaustM3PerHour: number;
  imbalanceM3PerHour: number;
  imbalancePct: number;
  imbalanceLimitPct: number;
  imbalancePasses: boolean;
  networkPressureLossPa: number;
  fanFlowM3PerHour: number;
  fanPressurePa: number;
  maxVelocityMS: number;
  localLossCoeff: number;
  steps: CalculationStep[];
  warnings: string[];
}

function finite(value: number, label: string) {
  if (!Number.isFinite(value)) throw new RangeError(`${label}: значение должно быть конечным числом.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение должно быть конечным и не меньше нуля.`);
}

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть конечным и больше нуля.`);
}

/**
 * Воздухообмен помещений по кратностям и теплоизбыткам, подбор круглых воздуховодов по допустимой
 * скорости, потери давления по сети (формула Альтшуля) и проверка дисбаланса притока и вытяжки — СП 60.13330.
 */
export function calculateVentilationAirExchange(args: {
  /** Температура приточного воздуха t_пр, °C. */
  supplyTempC: number;
  /** Температура удаляемого (в помещении) воздуха t_у, °C. */
  extractTempC: number;
  /** Допустимая скорость воздуха в воздуховоде v_max, м/с. */
  maxVelocityMS?: number;
  /** Сумма коэффициентов местных сопротивлений ветви Σζ. */
  localLossCoeff?: number;
  rooms: readonly VentilationRoomInput[];
}): VentilationResult {
  finite(args.supplyTempC, 'Температура приточного воздуха t_пр, °C');
  finite(args.extractTempC, 'Температура удаляемого воздуха t_у, °C');
  const deltaTempC = args.extractTempC - args.supplyTempC;
  if (deltaTempC < 2) {
    throw new RangeError('Температура удаляемого воздуха t_у должна быть выше приточного t_пр не менее чем на 2 °C.');
  }
  const maxVelocityMS = args.maxVelocityMS ?? 4;
  positive(maxVelocityMS, 'Допустимая скорость воздуха v_max, м/с');
  if (maxVelocityMS > 10) throw new RangeError('Допустимая скорость воздуха v_max должна быть не более 10 м/с.');
  const localLossCoeff = args.localLossCoeff ?? 2;
  nonNeg(localLossCoeff, 'Сумма КМС ветви Σζ');
  if (args.rooms.length === 0) throw new RangeError('Добавьте хотя бы одно помещение.');

  const warnings: string[] = [];
  const heatDrivenRooms: string[] = [];

  const rooms: VentilationRoomResult[] = args.rooms.map((room, index) => {
    const name = room.name.trim() || `Помещение ${index + 1}`;
    nonNeg(room.volumeM3, `«${name}»: объём помещения V, м³`);
    nonNeg(room.supplyAch, `«${name}»: кратность притока, 1/ч`);
    nonNeg(room.exhaustAch, `«${name}»: кратность вытяжки, 1/ч`);
    nonNeg(room.heatGainW, `«${name}»: теплоизбытки Q_изб, Вт`);
    nonNeg(room.ductLengthM, `«${name}»: длина участка воздуховода l, м`);

    const achSupplyFlowM3PerHour = room.supplyAch * room.volumeM3;
    const achExhaustFlowM3PerHour = room.exhaustAch * room.volumeM3;
    const heatGainFlowM3PerHour = room.heatGainW > 0
      ? (3.6 * room.heatGainW) / (AIR_DENSITY_KG_M3 * AIR_HEAT_CAPACITY_KJ_KG_C * deltaTempC)
      : 0;
    const supplyFlowM3PerHour = Math.max(achSupplyFlowM3PerHour, heatGainFlowM3PerHour);
    const exhaustFlowM3PerHour = Math.max(achExhaustFlowM3PerHour, heatGainFlowM3PerHour);
    const designFlowM3PerHour = Math.max(supplyFlowM3PerHour, exhaustFlowM3PerHour);
    if (designFlowM3PerHour <= 1e-6) {
      throw new RangeError(`«${name}»: задайте кратность воздухообмена или теплоизбытки — расход воздуха получается нулевым.`);
    }

    const requiredAreaM2 = designFlowM3PerHour / (3600 * maxVelocityMS);
    const requiredDiameterMm = Math.sqrt((4 * requiredAreaM2) / Math.PI) * 1000;
    const designDiameterMm = ROUND_DUCT_DIAMETERS_MM.find(d => d >= requiredDiameterMm - 1e-9)
      ?? Math.ceil(requiredDiameterMm / 50) * 50;
    const diameterM = designDiameterMm / 1000;
    const areaM2 = (Math.PI * diameterM * diameterM) / 4;
    const actualVelocityMS = designFlowM3PerHour / (3600 * areaM2);
    const reynolds = Math.max(100, (actualVelocityMS * diameterM) / AIR_KINEMATIC_VISCOSITY_M2_S);
    const lambda = 0.11 * Math.pow(DUCT_ROUGHNESS_M / diameterM + 68 / reynolds, 0.25);
    const dynamicPressurePa = (AIR_DENSITY_KG_M3 * actualVelocityMS * actualVelocityMS) / 2;
    const specificLossPaPerM = (lambda / diameterM) * dynamicPressurePa;
    const pressureLossPa = specificLossPaPerM * room.ductLengthM + localLossCoeff * dynamicPressurePa;
    const controlFlow: 'ach' | 'heat' = heatGainFlowM3PerHour > Math.max(achSupplyFlowM3PerHour, achExhaustFlowM3PerHour) + 1e-9 ? 'heat' : 'ach';
    if (controlFlow === 'heat') heatDrivenRooms.push(`${name} (${heatGainFlowM3PerHour.toFixed(0)} м³/ч)`);

    return {
      id: room.id,
      name,
      volumeM3: room.volumeM3,
      achSupplyFlowM3PerHour,
      achExhaustFlowM3PerHour,
      heatGainFlowM3PerHour,
      supplyFlowM3PerHour,
      exhaustFlowM3PerHour,
      designFlowM3PerHour,
      designDiameterMm,
      actualVelocityMS,
      specificLossPaPerM,
      pressureLossPa,
      controlFlow,
    };
  });

  const sum = (pick: (room: VentilationRoomResult) => number) => rooms.reduce((acc, room) => acc + pick(room), 0);
  const totalSupplyM3PerHour = sum(r => r.supplyFlowM3PerHour);
  const totalExhaustM3PerHour = sum(r => r.exhaustFlowM3PerHour);
  const imbalanceM3PerHour = totalSupplyM3PerHour - totalExhaustM3PerHour;
  const maxTotal = Math.max(totalSupplyM3PerHour, totalExhaustM3PerHour);
  const imbalancePct = maxTotal > 1e-6 ? (Math.abs(imbalanceM3PerHour) / maxTotal) * 100 : 0;
  const imbalancePasses = imbalancePct <= VENTILATION_IMBALANCE_LIMIT_PCT + 1e-9;
  const networkPressureLossPa = Math.max(...rooms.map(r => r.pressureLossPa));
  const fanFlowM3PerHour = maxTotal;
  const fanPressurePa = networkPressureLossPa * 1.15;

  warnings.push('Расчёт оценочный: воздухообмен определён по кратностям и теплоизбыткам, сечение воздуховода подобрано по допустимой скорости, потери давления — по формуле Альтшуля (k_э = 0,15 мм); уточните по СП 60.13330 с учётом санитарных норм и аэродинамического расчёта сети.');
  if (!imbalancePasses) {
    warnings.push(`ДИСБАЛАНС: приток ${totalSupplyM3PerHour.toFixed(0)} м³/ч и вытяжка ${totalExhaustM3PerHour.toFixed(0)} м³/ч отличаются на ${imbalanceM3PerHour.toFixed(0)} м³/ч (${imbalancePct.toFixed(1)} %) при допустимых ${VENTILATION_IMBALANCE_LIMIT_PCT} % — предусмотрите перетоки или регулировку вентиляторов.`);
  }
  if (heatDrivenRooms.length > 0) {
    warnings.push(`Расход воздуха по теплоизбыткам превышает расход по кратностям в помещениях: ${heatDrivenRooms.join('; ')}.`);
  }
  if (deltaTempC <= 5) {
    warnings.push(`Температурный перепад t_у − t_пр = ${deltaTempC.toFixed(1)} °C мал — расход по теплоизбыткам резко возрастает, проверьте параметры приточного и удаляемого воздуха.`);
  }
  if (maxVelocityMS > 6) {
    warnings.push(`Допустимая скорость ${maxVelocityMS.toFixed(1)} м/с выше типовой для магистральных воздуховодов (5–6 м/с) — растут потери давления и шум.`);
  }

  const totalAchSupply = sum(r => r.achSupplyFlowM3PerHour);
  const totalAchExhaust = sum(r => r.achExhaustFlowM3PerHour);
  const totalHeatFlow = sum(r => r.heatGainFlowM3PerHour);
  const diametersList = rooms.map(r => `${r.name} — Ø${r.designDiameterMm}`).join('; ');

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расход воздуха по кратностям',
      formula: 'L_кр = n · V',
      substitution: `Приток: Σ n_пр·V = ${totalAchSupply.toFixed(0)} м³/ч; вытяжка: Σ n_выт·V = ${totalAchExhaust.toFixed(0)} м³/ч`,
      result: `${totalAchSupply.toFixed(0)} / ${totalAchExhaust.toFixed(0)} м³/ч`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Расход воздуха по теплоизбыткам',
      formula: 'L_теп = 3,6 · Q_изб / (ρ_в · c_в · (t_у − t_пр))',
      substitution: `Σ Q_изб = ${args.rooms.reduce((acc, room) => acc + room.heatGainW, 0).toFixed(0)} Вт; Δt = ${deltaTempC.toFixed(1)} °C; ρ_в = ${AIR_DENSITY_KG_M3.toFixed(1)} кг/м³, c_в = ${AIR_HEAT_CAPACITY_KJ_KG_C} кДж/(кг·°C) → Σ L_теп = ${totalHeatFlow.toFixed(0)} м³/ч`,
      result: `${totalHeatFlow.toFixed(0)} м³/ч`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Расчётный расход воздуха по помещениям',
      formula: 'L_пр,i = max(n_пр·V; L_теп,i);  L_выт,i = max(n_выт·V; L_теп,i)',
      substitution: `Помещений: ${rooms.length}; Σ L_пр = ${totalSupplyM3PerHour.toFixed(0)} м³/ч; Σ L_выт = ${totalExhaustM3PerHour.toFixed(0)} м³/ч; по помещениям: ${rooms.map(r => `${r.name} — ${r.designFlowM3PerHour.toFixed(0)} м³/ч`).join('; ')}`,
      result: `приток ${totalSupplyM3PerHour.toFixed(0)} / вытяжка ${totalExhaustM3PerHour.toFixed(0)} м³/ч`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Проверка дисбаланса притока и вытяжки',
      formula: 'δ = |L_пр − L_выт| / max(L_пр; L_выт) · 100 % ≤ 10 %',
      substitution: `δ = |${totalSupplyM3PerHour.toFixed(0)} − ${totalExhaustM3PerHour.toFixed(0)}| / ${maxTotal.toFixed(0)} · 100 = ${imbalancePct.toFixed(1)} %`,
      result: `${imbalancePct.toFixed(1)} % — ${imbalancePasses ? 'БАЛАНС OK' : 'ДИСБАЛАНС'}`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Подбор сечения воздуховодов и потери давления',
      formula: 'A = L/(3600·v);  d = √(4A/π);  Δp = (λ/d · ρv²/2)·l + Σζ·ρv²/2',
      substitution: `v_max = ${maxVelocityMS.toFixed(1)} м/с; принятые Ø: ${diametersList}; макс. потери ветви = ${networkPressureLossPa.toFixed(1)} Па (λ по Альтшулю, k_э = 0,15 мм)`,
      result: `Δp сети ${networkPressureLossPa.toFixed(1)} Па · вентилятор ${fanFlowM3PerHour.toFixed(0)} м³/ч × ${fanPressurePa.toFixed(0)} Па`,
      clauseRef: 'СП 60.13330',
    },
  ];

  return {
    rooms,
    airDensityKgM3: AIR_DENSITY_KG_M3,
    airHeatCapacityKJ: AIR_HEAT_CAPACITY_KJ_KG_C,
    supplyTempC: args.supplyTempC,
    extractTempC: args.extractTempC,
    totalSupplyM3PerHour,
    totalExhaustM3PerHour,
    imbalanceM3PerHour,
    imbalancePct,
    imbalanceLimitPct: VENTILATION_IMBALANCE_LIMIT_PCT,
    imbalancePasses,
    networkPressureLossPa,
    fanFlowM3PerHour,
    fanPressurePa,
    maxVelocityMS,
    localLossCoeff,
    steps,
    warnings,
  };
}



// =========================================================================
// ЕСТЕСТВЕННАЯ ТЯГА И АЭРОДИНАМИЧЕСКАЯ УВЯЗКА ВЕТВЕЙ (СП 60.13330)
// =========================================================================

export interface NaturalDraftResult {
  heightM: number;
  indoorTempC: number;
  outdoorTempC: number;
  densityIndoorKgM3: number;
  densityOutdoorKgM3: number;
  /** Гравитационное (тепловое) давление Δp = g·h·(ρ_н − ρ_в), Па. */
  availablePressurePa: number;
  dischargeCoeff: number;
  openingAreaM2: number;
  flowM3PerHour: number;
  requiredFlowM3PerHour: number | null;
  /** Сопротивление тракта (суммарные потери давления), Па. */
  pressureLossPa: number;
  pressurePasses: boolean;
  flowPasses: boolean;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Расчёт естественной вентиляции (тяги): гравитационное давление Δp = g·h·(ρ_н − ρ_в),
 * плотности воздуха ρ = 353/(273 + t), расход через проём L = 3600·μ·F·√(2Δp/ρ_в),
 * сравнение с требуемым расходом и потерями давления тракта — СП 60.13330.
 */
export function calculateNaturalDraft(args: {
  /** Высота между центрами приточного и вытяжного проёмов (или шахта), м. */
  heightM: number;
  indoorTempC: number;
  outdoorTempC: number;
  /** Площадь вытяжного проёма / решётки, м² (по умолчанию 0,5). */
  openingAreaM2?: number;
  /** Коэффициент расхода μ (0,5…0,8; по умолчанию 0,65). */
  dischargeCoeff?: number;
  /** Требуемый расход воздуха, м³/ч (если задан — проверяется). */
  requiredFlowM3PerHour?: number;
  /** Сопротивление тракта (суммарные потери давления), Па (по умолчанию 0). */
  pressureLossPa?: number;
}): NaturalDraftResult {
  positive(args.heightM, 'Высота h, м');
  finite(args.indoorTempC, 'Температура внутреннего воздуха t_в, °C');
  finite(args.outdoorTempC, 'Температура наружного воздуха t_н, °C');
  const openingAreaM2 = args.openingAreaM2 ?? 0.5;
  positive(openingAreaM2, 'Площадь проёма F, м²');
  const dischargeCoeff = args.dischargeCoeff ?? 0.65;
  positive(dischargeCoeff, 'Коэффициент расхода μ');
  if (dischargeCoeff > 1) throw new RangeError('Коэффициент расхода μ должен быть не более 1.');
  const pressureLossPa = args.pressureLossPa ?? 0;
  nonNeg(pressureLossPa, 'Потери давления тракта, Па');
  let requiredFlow: number | null = null;
  if (args.requiredFlowM3PerHour !== undefined) {
    positive(args.requiredFlowM3PerHour, 'Требуемый расход воздуха, м³/ч');
    requiredFlow = args.requiredFlowM3PerHour;
  }
  if (args.indoorTempC <= args.outdoorTempC + 0.5) {
    throw new RangeError('Температура внутреннего воздуха должна быть выше наружной (для гравитационной тяги).');
  }

  const densityIndoorKgM3 = 353 / (273 + args.indoorTempC);
  const densityOutdoorKgM3 = 353 / (273 + args.outdoorTempC);
  const availablePressurePa = 9.80665 * args.heightM * (densityOutdoorKgM3 - densityIndoorKgM3);
  const effPressurePa = Math.max(0, availablePressurePa - pressureLossPa);
  const flowM3PerHour = effPressurePa > 0
    ? 3600 * dischargeCoeff * openingAreaM2 * Math.sqrt((2 * effPressurePa) / densityIndoorKgM3)
    : 0;
  const pressurePasses = availablePressurePa > 0 && availablePressurePa >= pressureLossPa - 1e-9;
  const flowPasses = requiredFlow === null ? pressurePasses : flowM3PerHour >= requiredFlow - 1e-9;
  const passes = pressurePasses && flowPasses;

  const warnings: string[] = [
    'Расчёт оценочный по СП 60.13330: тяга определена по перепаду плотностей наружного и внутреннего воздуха для одного проёма; аэродинамическое сопротивление тракта, дефлектор, ветровое давление и тепловой баланс помещения уточните по проекту вентиляции.',
  ];
  if (!pressurePasses) {
    warnings.push(`Гравитационное давление Δp = ${availablePressurePa.toFixed(2)} Па недостаточно для преодоления сопротивления тракта ${pressureLossPa.toFixed(2)} Па — увеличьте высоту шахты/перепад температур или поставьте механическую вытяжку.`);
  }
  if (requiredFlow !== null && !flowPasses) {
    warnings.push(`Расход через проём ${flowM3PerHour.toFixed(0)} м³/ч меньше требуемого ${requiredFlow.toFixed(0)} м³/ч — увеличьте сечение проёма (требуется F ≥ ${((requiredFlow / 3600) / Math.max(1e-6, dischargeCoeff * Math.sqrt((2 * Math.max(effPressurePa, 0.01)) / densityIndoorKgM3))).toFixed(3)} м²) или тягу.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Плотность воздуха и гравитационное давление',
      formula: 'ρ = 353/(273 + t);  Δp = g·h·(ρ_н − ρ_в)',
      substitution: `ρ_в = 353/(273+${args.indoorTempC}) = ${densityIndoorKgM3.toFixed(3)} кг/м³; ρ_н = 353/(273+${args.outdoorTempC}) = ${densityOutdoorKgM3.toFixed(3)} кг/м³; Δp = 9,81·${args.heightM}·(${densityOutdoorKgM3.toFixed(3)} − ${densityIndoorKgM3.toFixed(3)}) = ${availablePressurePa.toFixed(2)} Па`,
      result: `Δp = ${availablePressurePa.toFixed(2)} Па`,
      clauseRef: 'СП 60.13330 (естественная вентиляция)',
    },
    {
      stepTitle: 'Расход воздуха через проём',
      formula: 'L = 3600·μ·F·√(2·(Δp − Δp_тракта)/ρ_в)',
      substitution: `L = 3600·${dischargeCoeff}·${openingAreaM2}·√(2·${effPressurePa.toFixed(2)}/${densityIndoorKgM3.toFixed(3)}) = ${flowM3PerHour.toFixed(1)} м³/ч`,
      result: `${flowM3PerHour.toFixed(0)} м³/ч`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Проверка тяги и требуемого расхода',
      formula: 'Δp ≥ Δp_тракта;  L ≥ L_тр',
      substitution: `Δp = ${availablePressurePa.toFixed(2)} Па ${pressurePasses ? '≥' : '<'} Δp_тракта = ${pressureLossPa.toFixed(2)} Па; L = ${flowM3PerHour.toFixed(0)} м³/ч${requiredFlow !== null ? ` ${flowPasses ? '≥' : '<'} L_тр = ${requiredFlow.toFixed(0)} м³/ч` : ' (L_тр не задан)'}`,
      result: passes ? 'ТЯГА ОБЕСПЕЧЕНА' : 'ТЯГИ НЕДОСТАТОЧНО',
      clauseRef: 'СП 60.13330',
    },
  ];

  return {
    heightM: args.heightM,
    indoorTempC: args.indoorTempC,
    outdoorTempC: args.outdoorTempC,
    densityIndoorKgM3,
    densityOutdoorKgM3,
    availablePressurePa,
    dischargeCoeff,
    openingAreaM2,
    flowM3PerHour,
    requiredFlowM3PerHour: requiredFlow,
    pressureLossPa,
    pressurePasses,
    flowPasses,
    passes,
    warnings,
    steps,
  };
}

export interface VentilationBranchInput {
  id: string;
  name: string;
  flowM3PerHour: number;
  diameterMm: number;
  lengthM: number;
  localLossCoeff?: number;
}

export interface VentilationBranchBalanceItem {
  id: string;
  name: string;
  flowM3PerHour: number;
  diameterMm: number;
  velocityMS: number;
  pressureLossPa: number;
  /** Требуемая потеря давления на регулирующем устройстве (диафрагме/клапане), Па. */
  requiredRegulationPa: number;
  /** Площадь диафрагмы для требуемого сопротивления, мм² (null — регулировка не нужна). */
  requiredOrificeAreaMm2: number | null;
  /** Отклонение потерь до регулировки от располагаемого перепада, %. */
  unregulatedDeviationPct: number;
  /** После увязки потери равны располагаемому перепаду. */
  balancedLossPa: number;
  regulated: boolean;
}

export interface VentilationBranchBalanceResult {
  branches: VentilationBranchBalanceItem[];
  totalFlowM3PerHour: number;
  disposingBranchName: string;
  availablePressurePa: number;
  maxVelocityMS: number;
  regulatedBranchesCount: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Аэродинамическая увязка параллельных ветвей вентиляции (СП 60.13330):
 * потери ветви Δp_i = (λ·l/d + Σζ)·ρv²/2 (λ — Альтшуль), располагаемый перепад = максимуму потерь
 * (диктующая ветвь), для остальных ветвей подбирается сопротивление диафрагмы Δp_рег = Δp_дикт − Δp_i.
 */
export function balanceVentilationBranches(args: {
  branches: readonly VentilationBranchInput[];
  airDensityKgM3?: number;
  /** Допустимая скорость в ветвях, м/с (по умолчанию 6). */
  maxVelocityMS?: number;
}): VentilationBranchBalanceResult {
  if (!args.branches.length) throw new RangeError('Добавьте хотя бы одну вентиляционную ветвь.');
  const rho = args.airDensityKgM3 ?? AIR_DENSITY_KG_M3;
  positive(rho, 'Плотность воздуха, кг/м³');
  const maxVelocityMS = args.maxVelocityMS ?? 6;
  positive(maxVelocityMS, 'Допустимая скорость воздуха, м/с');

  const computed = args.branches.map((branch, index) => {
    const name = branch.name.trim() || `Ветвь ${index + 1}`;
    positive(branch.flowM3PerHour, `«${name}»: расход воздуха, м³/ч`);
    positive(branch.diameterMm, `«${name}»: диаметр воздуховода, мм`);
    positive(branch.lengthM, `«${name}»: длина ветви, м`);
    const zeta = branch.localLossCoeff ?? 2;
    nonNeg(zeta, `«${name}»: КМС ветви Σζ`);
    const dM = branch.diameterMm / 1000;
    const areaM2 = (Math.PI * dM * dM) / 4;
    const velocityMS = branch.flowM3PerHour / (3600 * areaM2);
    const reynolds = Math.max(100, (velocityMS * dM) / AIR_KINEMATIC_VISCOSITY_M2_S);
    const lambda = 0.11 * Math.pow(DUCT_ROUGHNESS_M / dM + 68 / reynolds, 0.25);
    const dynamicPressurePa = (rho * velocityMS * velocityMS) / 2;
    const pressureLossPa = (lambda * (branch.lengthM / dM) + zeta) * dynamicPressurePa;
    return {
      id: branch.id,
      name,
      flowM3PerHour: branch.flowM3PerHour,
      diameterMm: branch.diameterMm,
      velocityMS,
      pressureLossPa,
    };
  });

  const disposing = computed.reduce((best, item) => (item.pressureLossPa > best.pressureLossPa ? item : best), computed[0]);
  const availablePressurePa = disposing.pressureLossPa;
  const branches: VentilationBranchBalanceItem[] = computed.map(item => {
    const requiredRegulationPa = Math.max(0, availablePressurePa - item.pressureLossPa);
    const regulated = requiredRegulationPa > 0.5;
    const areaM2 = requiredRegulationPa > 0.5
      ? (item.flowM3PerHour / 3600) / (0.6 * Math.sqrt((2 * requiredRegulationPa) / rho))
      : null;
    return {
      id: item.id,
      name: item.name,
      flowM3PerHour: item.flowM3PerHour,
      diameterMm: item.diameterMm,
      velocityMS: item.velocityMS,
      pressureLossPa: item.pressureLossPa,
      requiredRegulationPa,
      requiredOrificeAreaMm2: areaM2 !== null ? areaM2 * 1e6 : null,
      unregulatedDeviationPct: availablePressurePa > 1e-9 ? (Math.abs(availablePressurePa - item.pressureLossPa) / availablePressurePa) * 100 : 0,
      balancedLossPa: availablePressurePa,
      regulated,
    };
  });

  const totalFlowM3PerHour = computed.reduce((sum, item) => sum + item.flowM3PerHour, 0);
  const maxVelocity = Math.max(...computed.map(item => item.velocityMS));
  const regulatedBranchesCount = branches.filter(b => b.regulated).length;
  const passes = maxVelocity <= maxVelocityMS + 1e-9;

  const warnings: string[] = [
    'Расчёт оценочный по СП 60.13330: потери давления по формуле Альтшуля (k_э = 0,15 мм), местные сопротивления задаются суммой Σζ на ветвь; увязка выполняется диафрагмами/дроссельными клапанами по располагаемому перепаду диктующей ветви. Уточните КМС по аксонометрии и характеристикам клапанов.',
  ];
  if (regulatedBranchesCount > 0) {
    warnings.push(`Требуется регулировка (диафрагмы/балансировочные клапаны) на ${regulatedBranchesCount} ветв${regulatedBranchesCount === 1 ? 'и' : 'ях'} из ${branches.length}: потери недиктующих ветвей меньше располагаемого перепада ${availablePressurePa.toFixed(1)} Па.`);
  }
  if (!passes) {
    warnings.push(`Скорость воздуха ${maxVelocity.toFixed(2)} м/с превышает допустимую ${maxVelocityMS.toFixed(1)} м/с — увеличьте сечение воздуховодов.`);
  }

  const stepBranches = branches
    .map(b => `«${b.name}»: v=${b.velocityMS.toFixed(2)} м/с, Δp=${b.pressureLossPa.toFixed(1)} Па, Δp_рег=${b.requiredRegulationPa.toFixed(1)} Па${b.requiredOrificeAreaMm2 !== null ? ` (диафрагма ${b.requiredOrificeAreaMm2.toFixed(0)} мм²)` : ''}`)
    .join('; ');
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Потери давления по ветвям',
      formula: 'λ = 0,11·(k_э/d + 68/Re)^0,25;  Δp_i = (λ·l_i/d_i + Σζ_i)·ρ·v_i²/2',
      substitution: stepBranches,
      result: `диктующая ветвь «${disposing.name}»: Δp = ${availablePressurePa.toFixed(1)} Па`,
      clauseRef: 'СП 60.13330 (аэродинамический расчёт)',
    },
    {
      stepTitle: 'Аэродинамическая увязка ветвей',
      formula: 'Δp_расп = max Δp_i;  Δp_рег,i = Δp_расп − Δp_i;  A_диафр = Q_i/(μ·√(2Δp_рег/ρ)), μ = 0,6',
      substitution: `Δp_расп = ${availablePressurePa.toFixed(1)} Па; ветвей к регулировке: ${regulatedBranchesCount} из ${branches.length}; суммарный расход ${totalFlowM3PerHour.toFixed(0)} м³/ч; макс. скорость ${maxVelocity.toFixed(2)} м/с`,
      result: regulatedBranchesCount > 0 ? `увязка диафрагмами на ${regulatedBranchesCount} ветвях` : 'ветви увязаны без диафрагм',
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Проверка скоростей и расхода',
      formula: 'v_i ≤ v_max',
      substitution: `v_max = ${maxVelocityMS.toFixed(1)} м/с; фактически ${maxVelocity.toFixed(2)} м/с`,
      result: passes ? 'СКОРОСТИ В НОРМЕ' : 'СКОРОСТЬ ПРЕВЫШЕНА',
      clauseRef: 'СП 60.13330',
    },
  ];

  return {
    branches,
    totalFlowM3PerHour,
    disposingBranchName: disposing.name,
    availablePressurePa,
    maxVelocityMS: maxVelocity,
    regulatedBranchesCount,
    passes,
    warnings,
    steps,
  };
}
