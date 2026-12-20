import type { CalculationStep } from '../calculations/model';

export type HeaterKind = 'bi-metal' | 'aluminum' | 'panel' | 'convector';

export interface HeaterPreset {
  label: string;
  shortLabel: string;
  unitLabel: string;
  /** Номинальный тепловой поток одного прибора (секции) при Δt = 70 °C, Вт. */
  ratedOutputW: number;
}

export const HEATER_PRESETS: Record<HeaterKind, HeaterPreset> = {
  'bi-metal': { label: 'Радиатор биметаллический, секция (Δt = 70 °C)', shortLabel: 'биметалл', unitLabel: 'секц.', ratedOutputW: 190 },
  aluminum: { label: 'Радиатор алюминиевый, секция (Δt = 70 °C)', shortLabel: 'алюминий', unitLabel: 'секц.', ratedOutputW: 180 },
  panel: { label: 'Радиатор стальной панельный 22К 500×1000 (Δt = 70 °C)', shortLabel: 'панельный', unitLabel: 'шт.', ratedOutputW: 1700 },
  convector: { label: 'Конвектор напольный 1000 мм (Δt = 70 °C)', shortLabel: 'конвектор', unitLabel: 'шт.', ratedOutputW: 1300 },
};

/** Показатель степени n в зависимости теплоотдачи прибора от температурного напора. */
export const HEATER_OUTPUT_EXPONENT = 1.3;
/** Номинальный температурный напор отопительных приборов, °C. */
export const HEATER_NOMINAL_DELTA_T = 70;
/** Теплоёмкость воды, кДж/(кг·°C). */
export const WATER_HEAT_CAPACITY_KJ_PER_KG_C = 4.187;
/** Коэффициент перевода объёмного расхода воздуха: c/3,6 ≈ 0,28 (Вт·ч)/(м³·кг·°C). */
const AIR_HEAT_FACTOR = 0.28;

export interface HeatLossRoomInput {
  id: string;
  name: string;
  /** Температура воздуха в помещении t_в, °C. */
  indoorTempC: number;
  /** Объём помещения V, м³. */
  volumeM3: number;
  /** Площадь наружных стен (без окон), м². */
  wallAreaM2: number;
  /** Площадь окон / светопрозрачных конструкций, м². */
  windowAreaM2: number;
  /** Площадь покрытия / перекрытия над холодным, м². */
  roofAreaM2: number;
  /** Кратность инфильтрации, 1/ч. */
  infiltrationAch: number;
  /** Кратность вентиляционного воздухообмена, 1/ч. */
  ventilationAch: number;
}

export interface HeatLossRoomResult {
  id: string;
  name: string;
  indoorTempC: number;
  deltaTC: number;
  wallsW: number;
  windowsW: number;
  roofW: number;
  envelopeW: number;
  infiltrationW: number;
  ventilationW: number;
  totalLossW: number;
  requiredOutputW: number;
  heaterCorrection: number;
  deviceCount: number;
  installedOutputW: number;
  installedReservePct: number;
  flowKgPerHour: number;
  flowM3PerHour: number;
}

export interface HeatLossResult {
  rooms: HeatLossRoomResult[];
  outdoorTempC: number;
  outdoorAirDensityKgM3: number;
  totalEnvelopeW: number;
  totalInfiltrationW: number;
  totalVentilationW: number;
  totalLossW: number;
  totalRequiredW: number;
  totalInstalledOutputW: number;
  totalDevices: number;
  totalFlowKgPerHour: number;
  totalFlowM3PerHour: number;
  heaterKind: HeaterKind;
  heaterRatedOutputW: number;
  heaterUnitLabel: string;
  reservePercent: number;
  supplyTempC: number;
  returnTempC: number;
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
 * Теплопотери помещений по приведённым сопротивлениям ограждений (стены, окна, покрытие),
 * инфильтрации и вентиляции — с подбором радиаторов / конвекторов по требуемой мощности
 * с запасом, расходом теплоносителя и шагами формул СП 50.13330 / СП 60.13330.
 */
export function calculateRoomHeatLossAndRadiators(args: {
  /** Расчётная температура наружного воздуха (холодная пятидневка) t_н, °C. */
  outdoorTempC: number;
  /** Приведённое сопротивление теплопередаче наружных стен R_ст, м²·°C/Вт. */
  wallResistanceM2KPerW: number;
  /** Приведённое сопротивление теплопередаче окон R_ок, м²·°C/Вт. */
  windowResistanceM2KPerW: number;
  /** Приведённое сопротивление теплопередаче покрытия R_покр, м²·°C/Вт. */
  roofResistanceM2KPerW: number;
  /** Температура теплоносителя в подаче t_п, °C. */
  supplyTempC: number;
  /** Температура теплоносителя в обратке t_о, °C. */
  returnTempC: number;
  /** Тип отопительного прибора. */
  heaterKind: HeaterKind;
  /** Запас на подбор приборов, % (по умолчанию 15 %). */
  reservePercent?: number;
  rooms: readonly HeatLossRoomInput[];
}): HeatLossResult {
  finite(args.outdoorTempC, 'Температура наружного воздуха t_н, °C');
  if (args.outdoorTempC < -60 || args.outdoorTempC > 10) {
    throw new RangeError('Температура наружного воздуха t_н должна быть в диапазоне −60…+10 °C.');
  }
  positive(args.wallResistanceM2KPerW, 'Сопротивление теплопередаче стен R_ст, м²·°C/Вт');
  positive(args.windowResistanceM2KPerW, 'Сопротивление теплопередаче окон R_ок, м²·°C/Вт');
  positive(args.roofResistanceM2KPerW, 'Сопротивление теплопередаче покрытия R_покр, м²·°C/Вт');
  finite(args.supplyTempC, 'Температура подачи t_п, °C');
  finite(args.returnTempC, 'Температура обратки t_о, °C');
  if (args.supplyTempC - args.returnTempC < 4) {
    throw new RangeError('Перепад температур теплоносителя t_п − t_о должен быть не менее 4 °C.');
  }
  const reservePercent = args.reservePercent ?? 15;
  if (!Number.isFinite(reservePercent) || reservePercent < 0 || reservePercent > 100) {
    throw new RangeError('Запас на подбор приборов должен быть в пределах 0…100 %.');
  }
  const preset = HEATER_PRESETS[args.heaterKind];
  if (!preset) throw new RangeError('Выберите тип отопительного прибора.');
  if (args.rooms.length === 0) throw new RangeError('Добавьте хотя бы одно помещение.');

  const outdoorAirDensityKgM3 = 353 / (273 + args.outdoorTempC);
  const supplyReturnDrop = args.supplyTempC - args.returnTempC;
  const meanHeaterTempC = (args.supplyTempC + args.returnTempC) / 2;
  const reserveFactor = 1 + reservePercent / 100;

  const warnings: string[] = [];
  let sawInfiltration = false;
  let sawVentilation = false;

  const rooms: HeatLossRoomResult[] = args.rooms.map((room, index) => {
    const name = room.name.trim() || `Помещение ${index + 1}`;
    finite(room.indoorTempC, `«${name}»: температура воздуха t_в, °C`);
    const deltaTC = room.indoorTempC - args.outdoorTempC;
    if (deltaTC <= 0) {
      throw new RangeError(`«${name}»: температура помещения t_в должна быть выше температуры наружного воздуха t_н.`);
    }
    nonNeg(room.volumeM3, `«${name}»: объём помещения V, м³`);
    nonNeg(room.wallAreaM2, `«${name}»: площадь наружных стен, м²`);
    nonNeg(room.windowAreaM2, `«${name}»: площадь окон, м²`);
    nonNeg(room.roofAreaM2, `«${name}»: площадь покрытия, м²`);
    nonNeg(room.infiltrationAch, `«${name}»: кратность инфильтрации, 1/ч`);
    nonNeg(room.ventilationAch, `«${name}»: кратность вентиляции, 1/ч`);
    if (room.infiltrationAch > 0) sawInfiltration = true;
    if (room.ventilationAch > 0) sawVentilation = true;

    const wallsW = (room.wallAreaM2 * deltaTC) / args.wallResistanceM2KPerW;
    const windowsW = (room.windowAreaM2 * deltaTC) / args.windowResistanceM2KPerW;
    const roofW = (room.roofAreaM2 * deltaTC) / args.roofResistanceM2KPerW;
    const envelopeW = wallsW + windowsW + roofW;
    const infiltrationW = AIR_HEAT_FACTOR * room.infiltrationAch * room.volumeM3 * outdoorAirDensityKgM3 * deltaTC;
    const ventilationW = AIR_HEAT_FACTOR * room.ventilationAch * room.volumeM3 * outdoorAirDensityKgM3 * deltaTC;
    const totalLossW = envelopeW + infiltrationW + ventilationW;
    if (totalLossW <= 1e-6) {
      throw new RangeError(`«${name}»: укажите площади ограждений или объём и воздухообмен — теплопотери получаются нулевыми.`);
    }
    const requiredOutputW = totalLossW * reserveFactor;

    const deltaTDevice = meanHeaterTempC - room.indoorTempC;
    if (deltaTDevice <= 5) {
      throw new RangeError(`«${name}»: средняя температура теплоносителя ${meanHeaterTempC.toFixed(1)} °C должна быть выше температуры помещения ${room.indoorTempC.toFixed(0)} °C не менее чем на 5 °C.`);
    }
    const heaterCorrection = Math.pow(deltaTDevice / HEATER_NOMINAL_DELTA_T, HEATER_OUTPUT_EXPONENT);
    const ratedAtDeltaT = preset.ratedOutputW * heaterCorrection;
    const deviceCount = Math.max(1, Math.ceil(requiredOutputW / ratedAtDeltaT - 1e-9));
    const installedOutputW = deviceCount * ratedAtDeltaT;
    const installedReservePct = ((installedOutputW - totalLossW) / totalLossW) * 100;
    const flowKgPerHour = (requiredOutputW * 3.6) / (WATER_HEAT_CAPACITY_KJ_PER_KG_C * supplyReturnDrop);
    const flowM3PerHour = flowKgPerHour / 1000;
    if (args.returnTempC <= room.indoorTempC) {
      warnings.push(`«${name}»: температура обратки ${args.returnTempC.toFixed(0)} °C не выше температуры помещения ${room.indoorTempC.toFixed(0)} °C — проверьте температурный график теплоносителя.`);
    }
    return {
      id: room.id,
      name,
      indoorTempC: room.indoorTempC,
      deltaTC,
      wallsW,
      windowsW,
      roofW,
      envelopeW,
      infiltrationW,
      ventilationW,
      totalLossW,
      requiredOutputW,
      heaterCorrection,
      deviceCount,
      installedOutputW,
      installedReservePct,
      flowKgPerHour,
      flowM3PerHour,
    };
  });

  const sum = (pick: (room: HeatLossRoomResult) => number) => rooms.reduce((acc, room) => acc + pick(room), 0);
  const totalEnvelopeW = sum(r => r.envelopeW);
  const totalInfiltrationW = sum(r => r.infiltrationW);
  const totalVentilationW = sum(r => r.ventilationW);
  const totalLossW = sum(r => r.totalLossW);
  const totalRequiredW = sum(r => r.requiredOutputW);
  const totalInstalledOutputW = sum(r => r.installedOutputW);
  const totalDevices = sum(r => r.deviceCount);
  const totalFlowKgPerHour = sum(r => r.flowKgPerHour);
  const totalFlowM3PerHour = totalFlowKgPerHour / 1000;

  warnings.unshift('Расчёт оценочный: теплопотери определены по приведённым сопротивлениям ограждений и кратностям воздухообмена (без учёта ориентации, теплопроводных включений и баланса вентиляции); уточните по СП 50.13330 и СП 60.13330 при рабочем проектировании.');
  if (sawInfiltration && sawVentilation) {
    warnings.push('Инфильтрация и вентиляция учтены раздельно — при механической приточной вентиляции с подогревом не допускайте двойного учёта, уточните по СП 60.13330.');
  }

  const roomCounts = rooms.map(r => `${r.name} — ${r.deviceCount} ${preset.unitLabel}`).join('; ');
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Теплопотери через наружные ограждения',
      formula: 'Q_огр = Σ A_i · (t_в − t_н) / R_i',
      substitution: `Стены: ${sum(r => r.wallsW).toFixed(0)} Вт; окна: ${sum(r => r.windowsW).toFixed(0)} Вт; покрытие: ${sum(r => r.roofW).toFixed(0)} Вт; Σ = ${totalEnvelopeW.toFixed(0)} Вт при R_ст = ${args.wallResistanceM2KPerW.toFixed(2)}, R_ок = ${args.windowResistanceM2KPerW.toFixed(2)}, R_покр = ${args.roofResistanceM2KPerW.toFixed(2)} м²·°C/Вт`,
      result: `${(totalEnvelopeW / 1000).toFixed(2)} кВт`,
      clauseRef: 'СП 50.13330',
    },
    {
      stepTitle: 'Расход теплоты на инфильтрацию и вентиляцию',
      formula: 'Q_инф(в) = 0,28 · L · ρ_н · (t_в − t_н);  L = n · V',
      substitution: `Инфильтрация: ${totalInfiltrationW.toFixed(0)} Вт; вентиляция: ${totalVentilationW.toFixed(0)} Вт; ρ_н = 353/(273 + t_н) = ${outdoorAirDensityKgM3.toFixed(3)} кг/м³`,
      result: `${((totalInfiltrationW + totalVentilationW) / 1000).toFixed(2)} кВт`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Расчётные теплопотери помещений с запасом',
      formula: 'Q_тр = (Σ Q_огр + Q_инф + Q_вент) · (1 + k_зап/100)',
      substitution: `Σ Q_тп = ${totalLossW.toFixed(0)} Вт; запас ${reservePercent.toFixed(0)} % → Q_тр = ${totalRequiredW.toFixed(0)} Вт`,
      result: `${(totalRequiredW / 1000).toFixed(2)} кВт`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Подбор отопительных приборов по требуемой мощности',
      formula: 'Φ = Φ_ном · ((t_п + t_о)/2 − t_в)^n / 70^n;  N = ceil(Q_тр,i / Φ_i)',
      substitution: `${preset.label}: Φ_ном = ${preset.ratedOutputW} Вт при Δt = 70 °C, n = ${HEATER_OUTPUT_EXPONENT}; Δt_ср = (${args.supplyTempC.toFixed(0)} + ${args.returnTempC.toFixed(0)})/2 − t_в; по помещениям: ${roomCounts}`,
      result: `${totalDevices} ${preset.unitLabel} · уст. мощность ${(totalInstalledOutputW / 1000).toFixed(2)} кВт`,
      clauseRef: 'СП 60.13330',
    },
    {
      stepTitle: 'Расход теплоносителя по помещениям',
      formula: 'G = 3,6 · Q_тр / (c_в · (t_п − t_о));  c_в = 4,187 кДж/(кг·°C)',
      substitution: `G = 3,6 · ${totalRequiredW.toFixed(0)} / (4,187 · ${supplyReturnDrop.toFixed(1)}) = ${totalFlowKgPerHour.toFixed(0)} кг/ч`,
      result: `${(totalFlowKgPerHour / 1000).toFixed(2)} т/ч (≈ ${totalFlowM3PerHour.toFixed(2)} м³/ч)`,
      clauseRef: 'СП 60.13330',
    },
  ];

  return {
    rooms,
    outdoorTempC: args.outdoorTempC,
    outdoorAirDensityKgM3,
    totalEnvelopeW,
    totalInfiltrationW,
    totalVentilationW,
    totalLossW,
    totalRequiredW,
    totalInstalledOutputW,
    totalDevices,
    totalFlowKgPerHour,
    totalFlowM3PerHour,
    heaterKind: args.heaterKind,
    heaterRatedOutputW: preset.ratedOutputW,
    heaterUnitLabel: preset.unitLabel,
    reservePercent,
    supplyTempC: args.supplyTempC,
    returnTempC: args.returnTempC,
    steps,
    warnings,
  };
}
