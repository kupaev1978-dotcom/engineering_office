import type { CalculationStep } from '../calculations/model';

/** Вид потребителя электроэнергии на стройплощадке. */
export type SitePowerKind = 'power' | 'technological' | 'lighting';

export const SITE_POWER_KINDS: readonly SitePowerKind[] = ['power', 'technological', 'lighting'];

export const SITE_POWER_KIND_LABELS: Record<SitePowerKind, string> = {
  power: 'Силовые (краны, машины, механизмы)',
  technological: 'Технологические (сварка, бетон, прогрев)',
  lighting: 'Осветительные (прожекторы, освещение)',
};

/** Типовые коэффициенты спроса и cosφ по виду потребителя (справочно, уточняются по паспортам). */
export const SITE_POWER_DEFAULTS: Record<SitePowerKind, { demandFactor: number; cosPhi: number }> = {
  power: { demandFactor: 0.3, cosPhi: 0.65 },
  technological: { demandFactor: 0.4, cosPhi: 0.7 },
  lighting: { demandFactor: 0.85, cosPhi: 0.9 },
};

export type SitePowerSourceKind = 'transformer' | 'generator';

export const SITE_POWER_SOURCE_LABELS: Record<SitePowerSourceKind, string> = {
  transformer: 'Трансформаторная подстанция (КТП)',
  generator: 'Дизель-генератор',
};

/** Стандартный ряд мощностей силовых трансформаторов, кВА. */
export const TRANSFORMER_RATINGS_KVA: readonly number[] = [25, 40, 63, 100, 160, 250, 320, 400, 630, 1000, 1250, 1600];

/** Стандартный ряд мощностей дизель-генераторов, кВА. */
export const GENERATOR_RATINGS_KVA: readonly number[] = [30, 60, 100, 150, 200, 250, 315, 400, 500, 630, 800, 1000];

/** Стандартный ряд диаметров стальных водопроводных труб, мм. */
export const WATER_PIPE_DIAMETERS_MM: readonly number[] = [25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300];

export interface SitePowerConsumerInput {
  id: string;
  name: string;
  kind: SitePowerKind;
  /** Установленная мощность, кВт. */
  ratedPowerKW: number;
  /** Коэффициент спроса k_с (0…1). */
  demandFactor: number;
  cosPhi: number;
}

export interface SitePowerConsumerResult {
  id: string;
  name: string;
  kind: SitePowerKind;
  activeKW: number;
  reactiveKvar: number;
  fullKVA: number;
  cosPhi: number;
}

export interface SitePowerResult {
  consumers: SitePowerConsumerResult[];
  totalRatedKW: number;
  totalActiveKW: number;
  totalReactiveKvar: number;
  totalFullKVA: number;
  averageCosPhi: number;
  reserveFactor: number;
  requiredKVA: number;
  sourceKind: SitePowerSourceKind;
  ratingsKVA: readonly number[];
  selectedKVA: number;
  reservePercent: number;
  warnings: string[];
  steps: CalculationStep[];
}

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/**
 * Электрические нагрузки стройплощадки: P_i = P_уст·k_с, Q_i = P_i·tgφ,
 * S = √(ΣP² + ΣQ²), мощность источника с запасом и подбор из стандартного ряда.
 */
export function calculateSitePowerLoads(args: {
  consumers: readonly SitePowerConsumerInput[];
  sourceKind: SitePowerSourceKind;
  /** Коэффициент запаса на потери в сетях и пуск (по умолчанию 1,1). */
  reserveFactor?: number;
}): SitePowerResult {
  if (args.consumers.length === 0) throw new RangeError('Добавьте хотя бы одного потребителя электроэнергии.');
  const reserveFactor = args.reserveFactor ?? 1.1;
  if (!Number.isFinite(reserveFactor) || reserveFactor < 1) {
    throw new RangeError('Коэффициент запаса должен быть не меньше 1,0.');
  }

  const consumers: SitePowerConsumerResult[] = args.consumers.map(c => {
    const name = c.name.trim() || 'Потребитель';
    if (!Number.isFinite(c.ratedPowerKW) || c.ratedPowerKW <= 0) {
      throw new RangeError(`«${name}»: установленная мощность должна быть больше нуля.`);
    }
    if (!Number.isFinite(c.demandFactor) || c.demandFactor <= 0 || c.demandFactor > 1) {
      throw new RangeError(`«${name}»: коэффициент спроса должен быть в пределах 0…1.`);
    }
    if (!Number.isFinite(c.cosPhi) || c.cosPhi <= 0 || c.cosPhi > 1) {
      throw new RangeError(`«${name}»: cosφ должен быть в пределах 0…1.`);
    }
    const activeKW = c.ratedPowerKW * c.demandFactor;
    const tgPhi = Math.sqrt(Math.max(0, 1 - c.cosPhi * c.cosPhi)) / c.cosPhi;
    const reactiveKvar = activeKW * tgPhi;
    return {
      id: c.id,
      name,
      kind: c.kind,
      activeKW,
      reactiveKvar,
      fullKVA: Math.hypot(activeKW, reactiveKvar),
      cosPhi: c.cosPhi,
    };
  });

  const totalRatedKW = args.consumers.reduce((sum, c) => sum + c.ratedPowerKW, 0);
  const totalActiveKW = consumers.reduce((sum, c) => sum + c.activeKW, 0);
  const totalReactiveKvar = consumers.reduce((sum, c) => sum + c.reactiveKvar, 0);
  const totalFullKVA = Math.hypot(totalActiveKW, totalReactiveKvar);
  const averageCosPhi = totalFullKVA > 1e-9 ? totalActiveKW / totalFullKVA : 0;
  const requiredKVA = totalFullKVA * reserveFactor;

  const ratingsKVA = args.sourceKind === 'generator' ? GENERATOR_RATINGS_KVA : TRANSFORMER_RATINGS_KVA;
  const selectedKVA = ratingsKVA.find(r => r + 1e-9 >= requiredKVA) ?? ratingsKVA[ratingsKVA.length - 1];
  const reservePercent = requiredKVA > 1e-9 ? (selectedKVA / requiredKVA - 1) * 100 : 0;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётные активные нагрузки',
      formula: 'P_i = P_уст,i · k_с,i;  ΣP = ΣP_i',
      substitution: `P_i = ${consumers.map(c => num(c.activeKW, 1)).join(' + ')} = ${num(totalActiveKW, 1)} кВт `
        + `(установленная мощность ${num(totalRatedKW, 1)} кВт)`,
      result: `${num(totalActiveKW, 1)} кВт`,
      clauseRef: 'СП 76.13330 / ПУЭ',
    },
    {
      stepTitle: 'Расчётные реактивные нагрузки',
      formula: 'Q_i = P_i · tgφ_i;  tgφ = √(1 − cos²φ) / cosφ',
      substitution: `ΣQ = ${num(totalReactiveKvar, 1)} квар при средневзвешенном cosφ = ${num(averageCosPhi, 3)}`,
      result: `${num(totalReactiveKvar, 1)} квар`,
      clauseRef: 'СП 76.13330 / ПУЭ',
    },
    {
      stepTitle: 'Полная расчётная мощность',
      formula: 'S = √(ΣP² + ΣQ²)',
      substitution: `S = √(${num(totalActiveKW, 1)}² + ${num(totalReactiveKvar, 1)}²) = ${num(totalFullKVA, 1)} кВА`,
      result: `${num(totalFullKVA, 1)} кВА`,
    },
    {
      stepTitle: 'Требуемая мощность источника',
      formula: 'S_тр = k_з · S',
      substitution: `S_тр = ${num(reserveFactor, 2)} · ${num(totalFullKVA, 1)} = ${num(requiredKVA, 1)} кВА`,
      result: `${num(requiredKVA, 1)} кВА`,
    },
    {
      stepTitle: args.sourceKind === 'generator' ? 'Подбор дизель-генератора' : 'Подбор трансформатора (КТП)',
      formula: 'S_ном ≥ S_тр (стандартный ряд)',
      substitution: `Ближайшая стандартная мощность: ${num(selectedKVA, 0)} кВА (запас ${num(reservePercent, 0)} %)`,
      result: `${num(selectedKVA, 0)} кВА`,
      clauseRef: 'СП 76.13330 / ПУЭ',
    },
  ];

  const warnings: string[] = [
    'Расчёт оценочный: коэффициенты спроса k_с и cosφ приняты по каждой строке и требуют сверки со справочными данными (ПУЭ, СП 76.13330) и паспортами машин.',
    'Мощность источника подобрана по полной расчётной мощности с запасом; проверьте пусковые токи, допустимую перегрузку и категорию надёжности электроснабжения.',
  ];
  if (requiredKVA > ratingsKVA[ratingsKVA.length - 1]) {
    warnings.push(`Требуемая мощность ${num(requiredKVA, 0)} кВА выше наибольшего стандартного номинала ${num(ratingsKVA[ratingsKVA.length - 1], 0)} кВА — примените несколько установок.`);
  }
  if (averageCosPhi > 0 && averageCosPhi < 0.7) {
    warnings.push(`Средневзвешенный cosφ = ${num(averageCosPhi, 2)} ниже 0,7 — рассмотрите компенсацию реактивной мощности.`);
  }

  return {
    consumers,
    totalRatedKW,
    totalActiveKW,
    totalReactiveKvar,
    totalFullKVA,
    averageCosPhi,
    reserveFactor,
    requiredKVA,
    sourceKind: args.sourceKind,
    ratingsKVA,
    selectedKVA,
    reservePercent,
    warnings,
    steps,
  };
}

export interface SiteWaterConsumerInput {
  id: string;
  name: string;
  /** Расход на производственные нужды в смену, л. */
  shiftLiters: number;
}

export interface SiteWaterResult {
  productionFlowLPerSec: number;
  householdFlowLPerSec: number;
  fireFlowLPerSec: number;
  totalFlowLPerSec: number;
  demandFactor: number;
  shiftHours: number;
  velocityMS: number;
  designDiameterMm: number;
  adoptedDiameterMm: number;
  adoptedVelocityMS: number;
  velocityPasses: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Временное водоснабжение стройплощадки: производственные, хозяйственно-бытовые
 * и противопожарные нужды, полный расход л/с, диаметр вводной трубы и скорость воды.
 */
export function calculateSiteWaterDemand(args: {
  production: readonly SiteWaterConsumerInput[];
  /** Численность работающих в смену, чел. */
  workers: number;
  /** Норма хозяйственно-бытовых нужд, л/чел·смену (по умолчанию 25). */
  householdNormLPerPerson?: number;
  /** Коэффициент неравномерности потребления (по умолчанию 1,5). */
  demandFactor?: number;
  /** Расход на пожаротушение, л/с (по умолчанию 10). */
  fireFlowLPerSec?: number;
  /** Продолжительность смены, ч (по умолчанию 8). */
  shiftHours?: number;
  /** Расчётная скорость воды в трубе, м/с (по умолчанию 1,5). */
  velocityMS?: number;
}): SiteWaterResult {
  if (!Number.isFinite(args.workers) || args.workers < 0) {
    throw new RangeError('Численность работающих: значение не может быть отрицательным.');
  }
  const shiftHours = args.shiftHours ?? 8;
  if (!Number.isFinite(shiftHours) || shiftHours <= 0) {
    throw new RangeError('Продолжительность смены должна быть больше нуля.');
  }
  const demandFactor = args.demandFactor ?? 1.5;
  if (!Number.isFinite(demandFactor) || demandFactor <= 0) {
    throw new RangeError('Коэффициент неравномерности должен быть больше нуля.');
  }
  const householdNorm = args.householdNormLPerPerson ?? 25;
  if (!Number.isFinite(householdNorm) || householdNorm < 0) {
    throw new RangeError('Норма хозяйственно-бытовых нужд не может быть отрицательной.');
  }
  const fireFlow = args.fireFlowLPerSec ?? 10;
  if (!Number.isFinite(fireFlow) || fireFlow < 0) {
    throw new RangeError('Расход на пожаротушение не может быть отрицательным.');
  }
  const velocity = args.velocityMS ?? 1.5;
  if (!Number.isFinite(velocity) || velocity <= 0) {
    throw new RangeError('Расчётная скорость воды должна быть больше нуля.');
  }

  const productionLiters = args.production.reduce((sum, c) => {
    if (c.shiftLiters < 0 || !Number.isFinite(c.shiftLiters)) {
      throw new RangeError(`«${c.name.trim() || 'Потребитель'}»: расход в смену не может быть отрицательным.`);
    }
    return sum + c.shiftLiters;
  }, 0);

  const productionFlow = (productionLiters * demandFactor) / (shiftHours * 3600);
  const householdFlow = (args.workers * householdNorm * demandFactor) / (shiftHours * 3600);
  const totalFlow = productionFlow + householdFlow + fireFlow;

  const designDiameterMm = Math.sqrt((4 * (totalFlow / 1000)) / (Math.PI * velocity)) * 1000;
  const adoptedDiameterMm = WATER_PIPE_DIAMETERS_MM.find(d => d + 1e-6 >= designDiameterMm)
    ?? Math.ceil(designDiameterMm);
  const adoptedVelocityMS = (4 * (totalFlow / 1000)) / (Math.PI * (adoptedDiameterMm / 1000) ** 2);
  const velocityPasses = adoptedVelocityMS <= 2.0 + 1e-9;

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Производственные нужды',
      formula: 'Q_пр = Σ q_см,i · k_н / (t_см · 3600)',
      substitution: `Q_пр = ${num(productionLiters, 0)} · ${num(demandFactor, 2)} / (${num(shiftHours, 0)} · 3600) = ${num(productionFlow, 3)} л/с`,
      result: `${num(productionFlow, 3)} л/с`,
      clauseRef: 'СП 31.13330',
    },
    {
      stepTitle: 'Хозяйственно-бытовые нужды',
      formula: 'Q_хоз = N · q_хоз · k_н / (t_см · 3600)',
      substitution: `Q_хоз = ${num(args.workers, 0)} · ${num(householdNorm, 0)} · ${num(demandFactor, 2)} / (${num(shiftHours, 0)} · 3600) = ${num(householdFlow, 3)} л/с`,
      result: `${num(householdFlow, 3)} л/с`,
      clauseRef: 'СП 31.13330',
    },
    {
      stepTitle: 'Противопожарные нужды',
      formula: 'Q_пож = q_пож',
      substitution: `Q_пож = ${num(fireFlow, 1)} л/с (расход на наружное пожаротушение принят по заданию)`,
      result: `${num(fireFlow, 1)} л/с`,
      clauseRef: 'СП 8.13130 / СП 31.13330',
    },
    {
      stepTitle: 'Полный расчётный расход воды',
      formula: 'Q = Q_пр + Q_хоз + Q_пож',
      substitution: `Q = ${num(productionFlow, 3)} + ${num(householdFlow, 3)} + ${num(fireFlow, 1)} = ${num(totalFlow, 3)} л/с`,
      result: `${num(totalFlow, 3)} л/с`,
    },
    {
      stepTitle: 'Диаметр вводной трубы',
      formula: 'd = √(4·Q / (π·v));  Q — в м³/с',
      substitution: `Q = ${num(totalFlow, 3)} л/с = ${num(totalFlow / 1000, 5)} м³/с; `
        + `d = √(4 · ${num(totalFlow / 1000, 5)} / (π · ${num(velocity, 2)})) · 1000 = ${num(designDiameterMm, 1)} мм`,
      result: `${num(designDiameterMm, 1)} мм`,
      clauseRef: 'СП 31.13330',
    },
    {
      stepTitle: 'Принятый диаметр и скорость воды',
      formula: 'd_пр ≥ d (стандартный ряд);  v = 4·Q / (π·d_пр²)',
      substitution: `Принят Ø${num(adoptedDiameterMm, 0)} мм; v = ${num(adoptedVelocityMS, 2)} м/с `
        + `(${velocityPasses ? 'в пределах 2,0 м/с' : 'выше 2,0 м/с — увеличьте диаметр'})`,
      result: `Ø${num(adoptedDiameterMm, 0)} мм · ${num(adoptedVelocityMS, 2)} м/с`,
      clauseRef: 'СП 31.13330',
    },
  ];

  const warnings: string[] = [
    'Расчёт оценочный: расходы на производственные и хозяйственно-бытовые нужды приняты по введённым нормам и коэффициенту неравномерности, уточните их по СП 31.13330 и ПОС.',
    'Диаметр вводной трубы подбирается по полному расходу с учётом пожаротушения; потери напора и фактический напор у приборов проверяйте гидравлическим расчётом сети.',
  ];
  if (!velocityPasses) {
    warnings.push(`Скорость воды в принятом диаметре ${num(adoptedVelocityMS, 2)} м/с выше 2,0 м/с — проверьте потери напора или примите больший диаметр.`);
  }
  if (adoptedDiameterMm > WATER_PIPE_DIAMETERS_MM[WATER_PIPE_DIAMETERS_MM.length - 1]) {
    warnings.push('Расчётный диаметр выше стандартного ряда до 300 мм — уточните по сортаменту труб и схеме водоснабжения.');
  }

  return {
    productionFlowLPerSec: productionFlow,
    householdFlowLPerSec: householdFlow,
    fireFlowLPerSec: fireFlow,
    totalFlowLPerSec: totalFlow,
    demandFactor,
    shiftHours,
    velocityMS: velocity,
    designDiameterMm,
    adoptedDiameterMm,
    adoptedVelocityMS,
    velocityPasses,
    warnings,
    steps,
  };
}
