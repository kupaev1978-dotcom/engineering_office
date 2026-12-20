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
