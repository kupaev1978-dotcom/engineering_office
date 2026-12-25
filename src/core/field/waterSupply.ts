import type { CalculationStep } from '../calculations/model';

/** Стандартный ряд диаметров стальных водопроводных труб (условный проход), мм. */
export const WATER_PIPE_DIAMETERS_MM: readonly number[] = [15, 20, 25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 250];

/** Минимальный диаметр ввода водопровода в здание, мм (СП 30.13330). */
export const WATER_INLET_MIN_DIAMETER_MM = 50;

/** Допустимая скорость воды в трубах внутреннего водопровода, м/с. */
export const WATER_MAX_VELOCITY_MS = 3;

/** Предельные потери напора в водомере, м (крыльчатый — 2,5 м, турбинный — 1,0 м). */
export const WATER_METER_MAX_LOSS_M = 2.5;

const WATER_KINEMATIC_VISCOSITY_M2_S = 1.3e-6;
const WATER_PIPE_ROUGHNESS_M = 0.0002;
const GRAVITY = 9.80665;

/** Таблица коэффициента α в зависимости от N·P (СП 30.13330, справочная аппроксимация). */
const WATER_ALPHA_TABLE: readonly { np: number; alpha: number }[] = [
  { np: 0.015, alpha: 0.2 },
  { np: 0.02, alpha: 0.21 },
  { np: 0.03, alpha: 0.23 },
  { np: 0.05, alpha: 0.27 },
  { np: 0.07, alpha: 0.3 },
  { np: 0.1, alpha: 0.36 },
  { np: 0.2, alpha: 0.52 },
  { np: 0.3, alpha: 0.66 },
  { np: 0.5, alpha: 0.91 },
  { np: 0.75, alpha: 1.17 },
  { np: 1, alpha: 1.37 },
  { np: 2, alpha: 1.86 },
  { np: 3, alpha: 2.23 },
  { np: 5, alpha: 2.85 },
  { np: 10, alpha: 3.9 },
  { np: 20, alpha: 5.4 },
  { np: 50, alpha: 8.4 },
  { np: 100, alpha: 11.9 },
];

export interface WaterMeterSpec {
  /** Условный проход, мм. */
  du: number;
  /** Эксплуатационный (номинальный) расход, м³/ч. */
  nominalFlowM3PerHour: number;
  /** Гидравлическое сопротивление счётчика S, м/(л/с)². */
  resistanceS: number;
  kind: 'vane' | 'turbine';
}

/** Типовой ряд водомеров (крыльчатые Ду15…40, турбинные Ду50…150) — справочно, по паспорту завода-изготовителя. */
export const WATER_METERS: readonly WaterMeterSpec[] = [
  { du: 15, nominalFlowM3PerHour: 1.5, resistanceS: 14.5, kind: 'vane' },
  { du: 20, nominalFlowM3PerHour: 2.5, resistanceS: 5.18, kind: 'vane' },
  { du: 25, nominalFlowM3PerHour: 3.5, resistanceS: 2.64, kind: 'vane' },
  { du: 32, nominalFlowM3PerHour: 5.0, resistanceS: 1.3, kind: 'vane' },
  { du: 40, nominalFlowM3PerHour: 7.0, resistanceS: 0.5, kind: 'vane' },
  { du: 50, nominalFlowM3PerHour: 12.0, resistanceS: 0.143, kind: 'turbine' },
  { du: 65, nominalFlowM3PerHour: 22.0, resistanceS: 0.055, kind: 'turbine' },
  { du: 80, nominalFlowM3PerHour: 40.0, resistanceS: 0.028, kind: 'turbine' },
  { du: 100, nominalFlowM3PerHour: 60.0, resistanceS: 0.012, kind: 'turbine' },
  { du: 150, nominalFlowM3PerHour: 150.0, resistanceS: 0.0035, kind: 'turbine' },
];

export interface WaterSupplyResult {
  probability: number;
  fixtureProbabilityProduct: number;
  demandAlpha: number;
  designFlowLPerSec: number;
  designFlowM3PerHour: number;
  wastewaterFlowLPerSec: number;
  requiredDiameterMm: number;
  adoptedInletDiameterMm: number;
  adoptedInletAreaM2: number;
  actualVelocityMS: number;
  velocityPasses: boolean;
  meter: WaterMeterSpec;
  meterLossM: number;
  meterLossPasses: boolean;
  inletHeadLossM: number;
  requiredHeadM: number;
  guaranteedHeadM: number;
  headPasses: boolean;
  pumpHeadDeficitM: number;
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

/** Коэффициент α по произведению N·P (линейная интерполяция таблицы, свыше 100 — по корневой зависимости). */
export function waterDemandAlpha(fixtureProbabilityProduct: number): number {
  nonNeg(fixtureProbabilityProduct, 'Произведение N·P');
  const table = WATER_ALPHA_TABLE;
  if (fixtureProbabilityProduct <= table[0].np) return table[0].alpha;
  const last = table[table.length - 1];
  if (fixtureProbabilityProduct > last.np) {
    return last.alpha * Math.sqrt(fixtureProbabilityProduct / last.np);
  }
  for (let i = 1; i < table.length; i += 1) {
    if (fixtureProbabilityProduct <= table[i].np + 1e-12) {
      const low = table[i - 1];
      const high = table[i];
      const ratio = (fixtureProbabilityProduct - low.np) / (high.np - low.np);
      return low.alpha + (high.alpha - low.alpha) * ratio;
    }
  }
  return last.alpha;
}

/**
 * Внутреннее водоснабжение и водоотведение по СП 30.13330: вероятность действия приборов P,
 * расчётный секундный расход q = 5·q0·α, расход стоков, подбор диаметра ввода по скорости,
 * подбор водомера, потери напора и проверка требуемого напора по сравнению с гарантированным.
 */
export function calculateWaterSupplyAndInlet(args: {
  /** Число водоразборных приборов N. */
  fixtureCount: number;
  /** Число потребителей (жителей / работающих) U. */
  consumerCount: number;
  /** Норма расхода воды в час наибольшего водопотребления q_hr,u, л/ч. */
  hourlyDemandLPerHour: number;
  /** Расход воды одним прибором q_0, л/с. */
  fixtureFlowLPerSec: number;
  /** Геометрическая высота подъёма от ввода до диктующего прибора H_г, м. */
  geometricHeadM: number;
  /** Свободный напор у диктующего прибора H_раб, м. */
  freeHeadM: number;
  /** Длина ввода от наружной сети до здания L_вв, м. */
  inletLengthM: number;
  /** Длина внутренней сети от ввода до диктующего прибора L_с, м. */
  networkLengthM: number;
  /** Дополнительный (производственный) расход стоков, л/с. */
  otherWastewaterLPerSec?: number;
  /** Гарантированный напор в наружной сети H_гар, м. */
  guaranteedHeadM: number;
}): WaterSupplyResult {
  positive(args.fixtureCount, 'Число приборов N');
  positive(args.consumerCount, 'Число потребителей U');
  positive(args.hourlyDemandLPerHour, 'Норма расхода воды q_hr,u, л/ч');
  positive(args.fixtureFlowLPerSec, 'Расход воды одним прибором q_0, л/с');
  nonNeg(args.geometricHeadM, 'Геометрическая высота подъёма H_г, м');
  nonNeg(args.freeHeadM, 'Свободный напор H_раб, м');
  nonNeg(args.inletLengthM, 'Длина ввода L_вв, м');
  nonNeg(args.networkLengthM, 'Длина внутренней сети L_с, м');
  const otherWastewater = args.otherWastewaterLPerSec ?? 0;
  nonNeg(otherWastewater, 'Дополнительный расход стоков, л/с');
  finite(args.guaranteedHeadM, 'Гарантированный напор H_гар, м');
  nonNeg(args.guaranteedHeadM, 'Гарантированный напор H_гар, м');

  const probability = (args.hourlyDemandLPerHour * args.consumerCount) / (args.fixtureFlowLPerSec * args.fixtureCount * 3600);
  const fixtureProbabilityProduct = args.fixtureCount * probability;
  const demandAlpha = waterDemandAlpha(fixtureProbabilityProduct);
  const designFlowLPerSec = 5 * args.fixtureFlowLPerSec * demandAlpha;
  const designFlowM3PerHour = designFlowLPerSec * 3.6;
  const wastewaterFlowLPerSec = designFlowLPerSec + otherWastewater;

  const requiredAreaM2 = designFlowLPerSec / (1000 * WATER_MAX_VELOCITY_MS);
  const requiredDiameterMm = Math.sqrt((4 * requiredAreaM2) / Math.PI) * 1000;
  const minInletMm = Math.max(requiredDiameterMm, WATER_INLET_MIN_DIAMETER_MM);
  const adoptedInletDiameterMm = WATER_PIPE_DIAMETERS_MM.find(d => d >= minInletMm - 1e-9)
    ?? Math.ceil(minInletMm / 50) * 50;
  const inletDiameterM = adoptedInletDiameterMm / 1000;
  const adoptedInletAreaM2 = (Math.PI * inletDiameterM * inletDiameterM) / 4;
  const actualVelocityMS = (designFlowLPerSec / 1000) / adoptedInletAreaM2;
  const velocityPasses = actualVelocityMS <= WATER_MAX_VELOCITY_MS + 1e-9;

  const meter = WATER_METERS.find(m => designFlowM3PerHour <= m.nominalFlowM3PerHour + 1e-9)
    ?? WATER_METERS[WATER_METERS.length - 1];
  const meterLossM = meter.resistanceS * designFlowLPerSec * designFlowLPerSec;
  const meterLossPasses = meterLossM <= WATER_METER_MAX_LOSS_M + 1e-9;

  const reynolds = Math.max(100, (actualVelocityMS * inletDiameterM) / WATER_KINEMATIC_VISCOSITY_M2_S);
  const lambda = 0.11 * Math.pow(WATER_PIPE_ROUGHNESS_M / inletDiameterM + 68 / reynolds, 0.25);
  const totalLengthM = args.inletLengthM + args.networkLengthM;
  const inletHeadLossM = lambda * (totalLengthM / inletDiameterM) * (actualVelocityMS * actualVelocityMS) / (2 * GRAVITY);
  const requiredHeadM = args.geometricHeadM + args.freeHeadM + inletHeadLossM + meterLossM;
  const headPasses = requiredHeadM <= args.guaranteedHeadM + 1e-9;
  const pumpHeadDeficitM = Math.max(0, requiredHeadM - args.guaranteedHeadM);

  const warnings: string[] = [
    'Расчёт оценочный: вероятность действия приборов и расчётный расход определены по СП 30.13330 с табличной аппроксимацией коэффициента α, потери напора — по формуле Альтшуля (k_э = 0,2 мм); уточните по таблицам СП 30.13330 и паспортам труб и водомера.',
  ];
  if (!headPasses) {
    warnings.push(`НЕ ХВАТАЕТ НАПОРА: требуемый напор H_тр = ${requiredHeadM.toFixed(2)} м больше гарантированного H_гар = ${args.guaranteedHeadM.toFixed(2)} м на ${pumpHeadDeficitM.toFixed(2)} м — предусмотрите повысительную насосную установку.`);
  }
  if (!meterLossPasses) {
    warnings.push(`ПОТЕРИ В ВОДОМЕРЕ: h_вод = ${meterLossM.toFixed(2)} м больше ${WATER_METER_MAX_LOSS_M.toFixed(1)} м при Ду${meter.du} — выберите водомер с большим условным проходом.`);
  }
  if (!velocityPasses) {
    warnings.push(`СКОРОСТЬ ВО ВВОДЕ: v = ${actualVelocityMS.toFixed(2)} м/с больше допустимых ${WATER_MAX_VELOCITY_MS.toFixed(1)} м/с — увеличьте диаметр ввода.`);
  }
  if (designFlowM3PerHour > 150) {
    warnings.push(`Расчётный расход ${designFlowM3PerHour.toFixed(1)} м³/ч выше типового ряда водомеров (до 150 м³/ч при Ду150) — уточните водомер и ввод по паспортам.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Вероятность действия водоразборных приборов',
      formula: 'P = q_hr,u · U / (q_0 · N · 3600)',
      substitution: `P = ${args.hourlyDemandLPerHour.toFixed(1)} · ${args.consumerCount.toFixed(0)} / (${args.fixtureFlowLPerSec.toFixed(2)} · ${args.fixtureCount.toFixed(0)} · 3600) = ${probability.toFixed(5)}`,
      result: `P = ${probability.toFixed(5)}`,
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Расчётный секундный расход воды',
      formula: 'q = 5 · q_0 · α(N·P)',
      substitution: `N·P = ${args.fixtureCount.toFixed(0)} · ${probability.toFixed(5)} = ${fixtureProbabilityProduct.toFixed(4)} → α = ${demandAlpha.toFixed(3)}; q = 5 · ${args.fixtureFlowLPerSec.toFixed(2)} · ${demandAlpha.toFixed(3)} = ${designFlowLPerSec.toFixed(3)} л/с (${designFlowM3PerHour.toFixed(2)} м³/ч)`,
      result: `${designFlowLPerSec.toFixed(3)} л/с`,
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Расход сточных вод (водоотведение)',
      formula: 'q_s = q + q_доп',
      substitution: `q_s = ${designFlowLPerSec.toFixed(3)} + ${otherWastewater.toFixed(2)} = ${wastewaterFlowLPerSec.toFixed(3)} л/с`,
      result: `${wastewaterFlowLPerSec.toFixed(3)} л/с`,
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Подбор диаметра ввода и скорость воды',
      formula: 'A = q/(1000·v_max);  d = √(4A/π);  v = (q/1000)/A',
      substitution: `A = ${designFlowLPerSec.toFixed(3)}/(1000 · ${WATER_MAX_VELOCITY_MS.toFixed(1)}) = ${requiredAreaM2.toFixed(6)} м² → d = ${requiredDiameterMm.toFixed(1)} мм; принят ввод Ø${adoptedInletDiameterMm} мм (не менее ${WATER_INLET_MIN_DIAMETER_MM} мм), v = ${actualVelocityMS.toFixed(3)} м/с ${velocityPasses ? '≤' : '>'} ${WATER_MAX_VELOCITY_MS.toFixed(1)} м/с`,
      result: `Ø${adoptedInletDiameterMm} мм · v = ${actualVelocityMS.toFixed(2)} м/с`,
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Подбор водомера и потери напора',
      formula: 'q_час = 3,6·q ≤ q_ном;  h_вод = S·q²;  h_вв = λ·(L_вв + L_с)/d · v²/(2g);  H_тр = H_г + H_раб + h_вв + h_вод',
      substitution: `q_час = ${designFlowM3PerHour.toFixed(2)} м³/ч → водомер Ду${meter.du} (${meter.kind === 'vane' ? 'крыльчатый' : 'турбинный'}, q_ном = ${meter.nominalFlowM3PerHour} м³/ч, S = ${meter.resistanceS}); h_вод = ${meterLossM.toFixed(2)} м; h_вв = ${inletHeadLossM.toFixed(3)} м при L = ${totalLengthM.toFixed(0)} м (v = ${actualVelocityMS.toFixed(2)} м/с, λ = ${lambda.toFixed(4)}); H_тр = ${args.geometricHeadM.toFixed(1)} + ${args.freeHeadM.toFixed(1)} + ${inletHeadLossM.toFixed(3)} + ${meterLossM.toFixed(2)} = ${requiredHeadM.toFixed(2)} м`,
      result: `Ду${meter.du} · H_тр = ${requiredHeadM.toFixed(2)} м`,
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Проверка требуемого напора на вводе',
      formula: 'H_тр ≤ H_гар',
      substitution: `H_тр = ${requiredHeadM.toFixed(2)} м ${headPasses ? '≤' : '>'} H_гар = ${args.guaranteedHeadM.toFixed(2)} м${headPasses ? '' : ` (дефицит ${pumpHeadDeficitM.toFixed(2)} м)`}`,
      result: headPasses ? 'НАПОР ОБЕСПЕЧЕН' : 'НЕ ХВАТАЕТ НАПОРА',
      clauseRef: 'СП 30.13330',
    },
  ];

  return {
    probability,
    fixtureProbabilityProduct,
    demandAlpha,
    designFlowLPerSec,
    designFlowM3PerHour,
    wastewaterFlowLPerSec,
    requiredDiameterMm,
    adoptedInletDiameterMm,
    adoptedInletAreaM2,
    actualVelocityMS,
    velocityPasses,
    meter,
    meterLossM,
    meterLossPasses,
    inletHeadLossM,
    requiredHeadM,
    guaranteedHeadM: args.guaranteedHeadM,
    headPasses,
    pumpHeadDeficitM,
    steps,
    warnings,
  };
}



// =========================================================================
// ГИДРАВЛИЧЕСКАЯ УВЯЗКА СТОЯКОВ И ПОЖАРНЫЙ ВОДОПРОВОД (СП 30.13330, СП 10.13130)
// =========================================================================

export interface WaterRiserInput {
  id: string;
  name: string;
  flowLPerSec: number;
  diameterMm: number;
  lengthM: number;
  localLossCoeff?: number;
}

export interface WaterRiserBalanceItem {
  id: string;
  name: string;
  flowLPerSec: number;
  diameterMm: number;
  velocityMS: number;
  velocityPasses: boolean;
  headLossM: number;
  /** Требуемое сопротивление балансировочного клапана/шайбы, м. */
  requiredThrottleM: number;
  /** Диаметр шайбы-диафрагмы для требуемого сопротивления, мм (null — не нужна). */
  requiredWasherDiameterMm: number | null;
  unregulatedDeviationPct: number;
  balancedHeadLossM: number;
}

export interface WaterRiserBalanceResult {
  risers: WaterRiserBalanceItem[];
  disposingRiserName: string;
  availableHeadM: number;
  maxVelocityMS: number;
  regulatedRisersCount: number;
  velocityPasses: boolean;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Гидравлическая увязка стояков внутреннего водопровода (СП 30.13330):
 * потери стояка h_i = (λ·l_i/d_i + Σζ_i)·v_i²/(2g) (λ — Альтшуль), диктующий стояк — с максимумом потерь,
 * для остальных подбирается сопротивление балансировочного клапана/диафрагмы h_рег = h_дикт − h_i
 * и диаметр шайбы из Q = μ·A·√(2g·h_рег), μ = 0,6.
 */
export function balanceWaterRisers(args: {
  risers: readonly WaterRiserInput[];
  maxVelocityMS?: number;
}): WaterRiserBalanceResult {
  if (!args.risers.length) throw new RangeError('Добавьте хотя бы один стояк.');
  const maxVelocityMS = args.maxVelocityMS ?? WATER_MAX_VELOCITY_MS;
  positive(maxVelocityMS, 'Допустимая скорость воды, м/с');

  const computed = args.risers.map((riser, index) => {
    const name = riser.name.trim() || `Стояк ${index + 1}`;
    positive(riser.flowLPerSec, `«${name}»: расход воды, л/с`);
    positive(riser.diameterMm, `«${name}»: диаметр, мм`);
    positive(riser.lengthM, `«${name}»: длина стояка, м`);
    const zeta = riser.localLossCoeff ?? 3;
    nonNeg(zeta, `«${name}»: КМС Σζ`);
    const dM = riser.diameterMm / 1000;
    const areaM2 = (Math.PI * dM * dM) / 4;
    const velocityMS = (riser.flowLPerSec / 1000) / areaM2;
    const reynolds = Math.max(100, (velocityMS * dM) / WATER_KINEMATIC_VISCOSITY_M2_S);
    const lambda = 0.11 * Math.pow(WATER_PIPE_ROUGHNESS_M / dM + 68 / reynolds, 0.25);
    const headLossM = (lambda * (riser.lengthM / dM) + zeta) * (velocityMS * velocityMS) / (2 * GRAVITY);
    return {
      id: riser.id,
      name,
      flowLPerSec: riser.flowLPerSec,
      diameterMm: riser.diameterMm,
      velocityMS,
      velocityPasses: velocityMS <= maxVelocityMS + 1e-9,
      headLossM,
    };
  });

  const disposing = computed.reduce((best, item) => (item.headLossM > best.headLossM ? item : best), computed[0]);
  const availableHeadM = disposing.headLossM;
  const risers: WaterRiserBalanceItem[] = computed.map(item => {
    const requiredThrottleM = Math.max(0, availableHeadM - item.headLossM);
    let requiredWasherDiameterMm: number | null = null;
    if (requiredThrottleM > 0.005) {
      const qM3S = item.flowLPerSec / 1000;
      const areaM2 = qM3S / (0.6 * Math.sqrt(2 * GRAVITY * requiredThrottleM));
      requiredWasherDiameterMm = Math.sqrt((4 * areaM2) / Math.PI) * 1000;
    }
    return {
      id: item.id,
      name: item.name,
      flowLPerSec: item.flowLPerSec,
      diameterMm: item.diameterMm,
      velocityMS: item.velocityMS,
      velocityPasses: item.velocityPasses,
      headLossM: item.headLossM,
      requiredThrottleM,
      requiredWasherDiameterMm,
      unregulatedDeviationPct: availableHeadM > 1e-9 ? (Math.abs(availableHeadM - item.headLossM) / availableHeadM) * 100 : 0,
      balancedHeadLossM: availableHeadM,
    };
  });

  const maxVelocity = Math.max(...computed.map(item => item.velocityMS));
  const velocityPasses = computed.every(item => item.velocityPasses);
  const regulatedRisersCount = risers.filter(r => r.requiredThrottleM > 0.005).length;
  const passes = velocityPasses;

  const warnings: string[] = [
    'Расчёт оценочный по СП 30.13330: потери напора по формуле Альтшуля (k_э = 0,2 мм), местные сопротивления приняты суммой Σζ на стояк; увязка — балансировочными клапанами или шайбами-диафрагмами. Уточните диаметры стояков, КМС и потери в обвязке по аксонометрической схеме ВК.',
  ];
  if (regulatedRisersCount > 0) {
    warnings.push(`Требуется гидравлическая увязка ${regulatedRisersCount} стояк${regulatedRisersCount === 1 ? 'а' : 'ов'} из ${risers.length}: потери ниже диктующего стояка «${disposing.name}» (${availableHeadM.toFixed(2)} м).`);
  }
  if (!velocityPasses) {
    warnings.push(`Скорость воды ${maxVelocity.toFixed(2)} м/с превышает допустимую ${maxVelocityMS.toFixed(1)} м/с — увеличьте диаметр стояка.`);
  }

  const riserLines = risers
    .map(r => `«${r.name}»: v=${r.velocityMS.toFixed(2)} м/с, h=${r.headLossM.toFixed(2)} м, h_рег=${r.requiredThrottleM.toFixed(2)} м${r.requiredWasherDiameterMm !== null ? ` (шайба Ø${r.requiredWasherDiameterMm.toFixed(1)} мм)` : ''}`)
    .join('; ');
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Потери напора по стоякам',
      formula: 'λ = 0,11·(k_э/d + 68/Re)^0,25;  h_i = (λ·l_i/d_i + Σζ_i)·v_i²/(2g)',
      substitution: riserLines,
      result: `диктующий стояк «${disposing.name}»: h = ${availableHeadM.toFixed(2)} м`,
      clauseRef: 'СП 30.13330 (гидравлический расчёт)',
    },
    {
      stepTitle: 'Гидравлическая увязка стояков',
      formula: 'h_расп = max h_i;  h_рег,i = h_расп − h_i;  d_шайбы = √(4Q/(π·μ·√(2g·h_рег)))',
      substitution: `h_расп = ${availableHeadM.toFixed(2)} м; стояков к увязке: ${regulatedRisersCount} из ${risers.length}`,
      result: regulatedRisersCount > 0 ? `увязка клапанами/шайбами на ${regulatedRisersCount} стояках` : 'стояки увязаны без диафрагм',
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Проверка скоростей движения воды',
      formula: 'v_i ≤ v_max',
      substitution: `v_max = ${maxVelocityMS.toFixed(1)} м/с; фактически до ${maxVelocity.toFixed(2)} м/с`,
      result: velocityPasses ? 'СКОРОСТИ В НОРМЕ' : 'СКОРОСТЬ ПРЕВЫШЕНА',
      clauseRef: 'СП 30.13330',
    },
  ];

  return {
    risers,
    disposingRiserName: disposing.name,
    availableHeadM,
    maxVelocityMS: maxVelocity,
    regulatedRisersCount,
    velocityPasses,
    passes,
    warnings,
    steps,
  };
}

export type FireBuildingKind = 'residential' | 'public' | 'industrial' | 'warehouse';

export const FIRE_BUILDING_KIND_LABELS: Record<FireBuildingKind, string> = {
  residential: 'Жилое здание',
  public: 'Общественное здание',
  industrial: 'Производственное здание',
  warehouse: 'Складское здание',
};

/** Ориентировочное число струй и расход на струю по СП 10.13130 (уточняется по таблицам 7.1–7.2 для конкретного здания). */
export function suggestFireJets(kind: FireBuildingKind, volumeM3: number): { jets: number; flowPerJetLPerSec: number } {
  positive(volumeM3, 'Строительный объём здания, м³');
  if (kind === 'industrial' || kind === 'warehouse') {
    if (volumeM3 <= 5000) return { jets: 1, flowPerJetLPerSec: 2.5 };
    if (volumeM3 <= 50000) return { jets: 2, flowPerJetLPerSec: 5.0 };
    return { jets: 2, flowPerJetLPerSec: 5.0 };
  }
  if (volumeM3 <= 5000) return { jets: 1, flowPerJetLPerSec: 2.5 };
  if (volumeM3 <= 25000) return { jets: 2, flowPerJetLPerSec: 2.5 };
  return { jets: 2, flowPerJetLPerSec: 5.0 };
}

export interface FireWaterSupplyResult {
  buildingKind: FireBuildingKind;
  buildingVolumeM3: number;
  jetsCount: number;
  jetFlowLPerSec: number;
  totalFlowLPerSec: number;
  totalFlowM3PerHour: number;
  requiredDiameterMm: number;
  adoptedDiameterMm: number;
  actualVelocityMS: number;
  velocityPasses: boolean;
  standpipeLossM: number;
  hoseLossM: number;
  requiredHeadM: number;
  guaranteedHeadM: number | null;
  headPasses: boolean;
  pumpDeficitM: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Внутренний противопожарный водопровод (СП 10.13130, СП 30.13330):
 * число струй и минимальный расход на струю по объёму и назначению здания (ориентировочно),
 * суммарный расход Q = n·q, подбор диаметра пожарного стояка по скорости ≤ 3 м/с,
 * потери в стояке и пожарном рукаве, требуемый напор у насоса H_тр = H_геом + h_стояка + h_рукава + H_своб.
 */
export function calculateFireWaterSupply(args: {
  buildingKind: FireBuildingKind;
  buildingVolumeM3: number;
  /** Число струй (если не задано — по объёму и назначению здания). */
  jetsCount?: number;
  /** Расход на одну струю, л/с (если не задан — по объёму и назначению). */
  jetFlowLPerSec?: number;
  /** Диаметр пожарного стояка, мм (если не задан — подбирается по скорости). */
  standpipeDiameterMm?: number;
  /** Высота подъёма (геометрическая), м. */
  riserHeightM: number;
  /** Длина горизонтальной части и стояка, м. */
  horizontalLengthM?: number;
  hoseLengthM?: number;
  hoseDiameterMm?: number;
  /** Свободное давление у диктующего крана, м (по умолчанию 14). */
  freeHeadM?: number;
  /** Сумма КМС стояка, по умолчанию 2. */
  localLossCoeff?: number;
  /** Гарантированный напор на вводе, м (если задан — проверяется). */
  guaranteedHeadM?: number;
}): FireWaterSupplyResult {
  const kindLabel = FIRE_BUILDING_KIND_LABELS[args.buildingKind];
  if (!kindLabel) throw new RangeError('Выберите назначение здания для расчёта пожарного водопровода.');
  positive(args.buildingVolumeM3, 'Строительный объём здания, м³');
  positive(args.riserHeightM, 'Высота подъёма H_г, м');
  const horizontalLengthM = args.horizontalLengthM ?? 0;
  nonNeg(horizontalLengthM, 'Длина горизонтальной части, м');
  const hoseLengthM = args.hoseLengthM ?? 20;
  positive(hoseLengthM, 'Длина пожарного рукава, м');
  const hoseDiameterMm = args.hoseDiameterMm ?? 51;
  positive(hoseDiameterMm, 'Диаметр пожарного рукава, мм');
  const freeHeadM = args.freeHeadM ?? 14;
  nonNeg(freeHeadM, 'Свободное давление у крана, м');
  const localLossCoeff = args.localLossCoeff ?? 2;
  nonNeg(localLossCoeff, 'КМС стояка Σζ');
  const suggested = suggestFireJets(args.buildingKind, args.buildingVolumeM3);
  const jetsCount = args.jetsCount !== undefined ? Math.round(args.jetsCount) : suggested.jets;
  if (!Number.isInteger(jetsCount) || jetsCount < 1) throw new RangeError('Число струй должно быть целым ≥ 1.');
  const jetFlowLPerSec = args.jetFlowLPerSec ?? suggested.flowPerJetLPerSec;
  positive(jetFlowLPerSec, 'Расход на одну струю, л/с');
  let guaranteedHead: number | null = null;
  if (args.guaranteedHeadM !== undefined) {
    nonNeg(args.guaranteedHeadM, 'Гарантированный напор, м');
    guaranteedHead = args.guaranteedHeadM;
  }

  const totalFlowLPerSec = jetsCount * jetFlowLPerSec;
  const totalFlowM3PerHour = totalFlowLPerSec * 3.6;
  const requiredDiameterMm = Math.sqrt((4 * (totalFlowLPerSec / 1000) / (Math.PI * WATER_MAX_VELOCITY_MS))) * 1000;
  let adoptedDiameterMm: number;
  if (args.standpipeDiameterMm !== undefined) {
    positive(args.standpipeDiameterMm, 'Диаметр пожарного стояка, мм');
    adoptedDiameterMm = args.standpipeDiameterMm;
  } else {
    adoptedDiameterMm = WATER_PIPE_DIAMETERS_MM.find(d => d >= Math.max(requiredDiameterMm, 50) - 1e-9)
      ?? Math.ceil(Math.max(requiredDiameterMm, 50) / 50) * 50;
  }
  const dM = adoptedDiameterMm / 1000;
  const areaM2 = (Math.PI * dM * dM) / 4;
  const actualVelocityMS = (totalFlowLPerSec / 1000) / areaM2;
  const velocityPasses = actualVelocityMS <= WATER_MAX_VELOCITY_MS + 1e-9;

  const singleFlowM3S = jetFlowLPerSec / 1000;
  const standpipeReynolds = Math.max(100, (actualVelocityMS * dM) / WATER_KINEMATIC_VISCOSITY_M2_S);
  const standpipeLambda = 0.11 * Math.pow(WATER_PIPE_ROUGHNESS_M / dM + 68 / standpipeReynolds, 0.25);
  const standpipeLength = args.riserHeightM + horizontalLengthM;
  const standpipeLossM = (standpipeLambda * (standpipeLength / dM) + localLossCoeff)
    * (actualVelocityMS * actualVelocityMS) / (2 * GRAVITY);

  // Рукав у диктующего крана: расход одной струи через рукав (пожарный ствол с насадком добавляет потери)
  const hoseDm = hoseDiameterMm / 1000;
  const hoseAreaM2 = (Math.PI * hoseDm * hoseDm) / 4;
  const hoseVelocity = singleFlowM3S / hoseAreaM2;
  const hoseReynolds = Math.max(100, (hoseVelocity * hoseDm) / WATER_KINEMATIC_VISCOSITY_M2_S);
  const hoseLambda = 0.11 * Math.pow(WATER_PIPE_ROUGHNESS_M / hoseDm + 68 / hoseReynolds, 0.25);
  const hoseLossM = (hoseLambda * (hoseLengthM / hoseDm) + 1.5) * (hoseVelocity * hoseVelocity) / (2 * GRAVITY);

  const requiredHeadM = args.riserHeightM + standpipeLossM + hoseLossM + freeHeadM;
  const headPasses = guaranteedHead === null ? true : requiredHeadM <= guaranteedHead + 1e-9;
  const pumpDeficitM = guaranteedHead === null ? 0 : Math.max(0, requiredHeadM - guaranteedHead);
  const passes = velocityPasses && headPasses;

  const warnings: string[] = [
    'Расчёт оценочный по СП 10.13130 и СП 30.13330: число струй и минимальный расход приняты ориентировочно по объёму и назначению здания (уточните по табл. 7.1–7.2 СП 10.13130 с учётом степени огнестойкости и категории); потери — по Альтшулю, свободное давление у крана — по условию компактной струи.',
  ];
  if (!velocityPasses) {
    warnings.push(`Скорость в пожарном стояке ${actualVelocityMS.toFixed(2)} м/с выше ${WATER_MAX_VELOCITY_MS.toFixed(1)} м/с — увеличьте диаметр стояка.`);
  }
  if (guaranteedHead !== null && !headPasses) {
    warnings.push(`Требуемый напор ${requiredHeadM.toFixed(1)} м превышает гарантированный ${guaranteedHead.toFixed(1)} м на ${pumpDeficitM.toFixed(1)} м — предусмотрите повысительный пожарный насос.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расход пожарного водопровода',
      formula: 'Q = n_струй · q_струи',
      substitution: `${kindLabel}, объём ${args.buildingVolumeM3} м³ → ${jetsCount} струи(и) × ${jetFlowLPerSec} л/с = ${totalFlowLPerSec.toFixed(2)} л/с (${totalFlowM3PerHour.toFixed(1)} м³/ч)`,
      result: `Q = ${totalFlowLPerSec.toFixed(2)} л/с`,
      clauseRef: 'СП 10.13130 (табл. 7.1–7.2)',
    },
    {
      stepTitle: 'Диаметр и скорость в пожарном стояке',
      formula: 'A = Q/(1000·v_max);  d = √(4A/π);  v = (Q/1000)/A',
      substitution: `v_max = ${WATER_MAX_VELOCITY_MS.toFixed(1)} м/с; требуемый Ø ${requiredDiameterMm.toFixed(1)} мм; принят Ø${adoptedDiameterMm} мм; v = ${actualVelocityMS.toFixed(3)} м/с ${velocityPasses ? '≤' : '>'} ${WATER_MAX_VELOCITY_MS.toFixed(1)} м/с`,
      result: `Ø${adoptedDiameterMm} мм · v = ${actualVelocityMS.toFixed(2)} м/с`,
      clauseRef: 'СП 10.13130 / СП 30.13330',
    },
    {
      stepTitle: 'Потери напора в стояке и рукаве',
      formula: 'h_ст = (λ·l_ст/d_ст + Σζ)·v_ст²/(2g);  h_рук = (λ·l_рук/d_рук + 1,5)·v_рук²/(2g)',
      substitution: `h_ст = ${standpipeLossM.toFixed(2)} м при l = ${standpipeLength.toFixed(1)} м; h_рук = ${hoseLossM.toFixed(2)} м при Ø${hoseDiameterMm}×${hoseLengthM} м (v = ${hoseVelocity.toFixed(2)} м/с)`,
      result: `h_ст = ${standpipeLossM.toFixed(2)} м · h_рук = ${hoseLossM.toFixed(2)} м`,
      clauseRef: 'СП 30.13330',
    },
    {
      stepTitle: 'Требуемый напор у пожарного насоса',
      formula: 'H_тр = H_г + h_ст + h_рук + H_своб',
      substitution: `H_тр = ${args.riserHeightM.toFixed(1)} + ${standpipeLossM.toFixed(2)} + ${hoseLossM.toFixed(2)} + ${freeHeadM.toFixed(1)} = ${requiredHeadM.toFixed(2)} м${guaranteedHead !== null ? `; H_гар = ${guaranteedHead.toFixed(1)} м ${headPasses ? '≥' : '<'} H_тр` : '; H_гар не задан'}`,
      result: `H_тр = ${requiredHeadM.toFixed(1)} м${guaranteedHead !== null ? (headPasses ? ' — НАПОР ОБЕСПЕЧЕН' : ` — дефицит ${pumpDeficitM.toFixed(1)} м`) : ''}`,
      clauseRef: 'СП 10.13130 / СП 30.13330',
    },
  ];

  return {
    buildingKind: args.buildingKind,
    buildingVolumeM3: args.buildingVolumeM3,
    jetsCount,
    jetFlowLPerSec,
    totalFlowLPerSec,
    totalFlowM3PerHour,
    requiredDiameterMm,
    adoptedDiameterMm,
    actualVelocityMS,
    velocityPasses,
    standpipeLossM,
    hoseLossM,
    requiredHeadM,
    guaranteedHeadM: guaranteedHead,
    headPasses,
    pumpDeficitM,
    passes,
    warnings,
    steps,
  };
}
