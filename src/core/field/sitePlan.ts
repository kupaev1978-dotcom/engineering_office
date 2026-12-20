import type { CalculationStep } from '../calculations/model';
import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import { evaluateGanttSchedule } from '../pto/formsKsAndSchedule';
import type { WorkScheduleTask } from '../pto/model';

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


// ---------------- Складские площадки ----------------

export interface SiteWarehouseRowInput {
  id: string;
  name: string;
  /** Общая потребность (объём материала) на период работ, ед. */
  totalQuantity: number;
  /** Продолжительность периода потребления, дни. */
  totalDays: number;
  /** Срок хранения запаса на складе, дни. */
  storageDays: number;
  /** Норма хранения на 1 м² площади склада, ед./м². */
  normPerM2: number;
  /** Коэффициент использования площади склада (0…1). */
  usageFactor: number;
}

export interface SiteWarehouseRowResult {
  id: string;
  name: string;
  stockQty: number;
  normPerM2: number;
  usageFactor: number;
  usefulM2: number;
  totalM2: number;
}

export interface SiteWarehouseResult {
  rows: SiteWarehouseRowResult[];
  totalStock: number;
  totalUsefulM2: number;
  totalAreaM2: number;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Площади складов: запас на срок Q_зап = Q_общ·T_хр/T_раб, полезная площадь
 * S_пол = Q_зап/q_норм и общая площадь S_общ = S_пол/k_исп.
 */
export function calculateSiteWarehouseAreas(args: {
  rows: readonly SiteWarehouseRowInput[];
}): SiteWarehouseResult {
  if (args.rows.length === 0) throw new RangeError('Добавьте хотя бы одну позицию склада.');

  const warnings: string[] = [];
  const rows: SiteWarehouseRowResult[] = args.rows.map(r => {
    const name = r.name.trim() || 'Материал';
    if (!Number.isFinite(r.totalQuantity) || r.totalQuantity <= 0) {
      throw new RangeError(`«${name}»: общая потребность должна быть больше нуля.`);
    }
    if (!Number.isFinite(r.totalDays) || r.totalDays <= 0) {
      throw new RangeError(`«${name}»: продолжительность работ должна быть больше нуля.`);
    }
    if (!Number.isFinite(r.storageDays) || r.storageDays <= 0) {
      throw new RangeError(`«${name}»: срок хранения должен быть больше нуля.`);
    }
    if (!Number.isFinite(r.normPerM2) || r.normPerM2 <= 0) {
      throw new RangeError(`«${name}»: норма хранения на 1 м² должна быть больше нуля.`);
    }
    if (!Number.isFinite(r.usageFactor) || r.usageFactor <= 0 || r.usageFactor > 1) {
      throw new RangeError(`«${name}»: коэффициент использования площади должен быть в пределах 0…1.`);
    }
    if (r.storageDays > r.totalDays) {
      warnings.push(`«${name}»: срок хранения ${num(r.storageDays, 0)} дн. больше периода работ ${num(r.totalDays, 0)} дн. — запас принят равным общей потребности.`);
    }
    const stockQty = r.totalQuantity * Math.min(1, r.storageDays / r.totalDays);
    const usefulM2 = stockQty / r.normPerM2;
    const totalM2 = usefulM2 / r.usageFactor;
    return { id: r.id, name, stockQty, normPerM2: r.normPerM2, usageFactor: r.usageFactor, usefulM2, totalM2 };
  });

  const totalStock = rows.reduce((sum, r) => sum + r.stockQty, 0);
  const totalUsefulM2 = rows.reduce((sum, r) => sum + r.usefulM2, 0);
  const totalAreaM2 = rows.reduce((sum, r) => sum + r.totalM2, 0);

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Запас материалов на срок хранения',
      formula: 'Q_зап,i = Q_общ,i · T_хр,i / T_раб,i (не более Q_общ,i)',
      substitution: rows.slice(0, 4).map(r => `${r.name}: ${num(r.stockQty, 2)}`).join('; ') + (rows.length > 4 ? '; …' : ''),
      result: `Σ Q_зап = ${num(totalStock, 2)} ед.`,
      clauseRef: 'СП 48.13330',
    },
    {
      stepTitle: 'Полезная площадь склада',
      formula: 'S_пол,i = Q_зап,i / q_норм,i',
      substitution: `Σ S_пол = ${rows.slice(0, 4).map(r => num(r.usefulM2, 2)).join(' + ')}${rows.length > 4 ? ' + …' : ''} = ${num(totalUsefulM2, 2)} м²`,
      result: `${num(totalUsefulM2, 2)} м²`,
      clauseRef: 'СП 48.13330',
    },
    {
      stepTitle: 'Общая площадь складов',
      formula: 'S_общ,i = S_пол,i / k_исп,i',
      substitution: `Σ S_общ = ${num(totalAreaM2, 2)} м² при полезной площади ${num(totalUsefulM2, 2)} м²`,
      result: `${num(totalAreaM2, 2)} м²`,
      clauseRef: 'СП 48.13330',
    },
  ];

  warnings.push(
    'Расчёт оценочный: нормы хранения на 1 м² и коэффициенты использования площади приняты по введённым значениям — уточните их по справочникам ППР и СП 48.13330.',
  );

  return { rows, totalStock, totalUsefulM2, totalAreaM2, warnings, steps };
}

// ---------------- Бытовые помещения ----------------

export interface SiteWelfareStageInput {
  id: string;
  name: string;
  workers: number;
}

export interface SiteWelfareNorms {
  /** Гардеробные, м² на человека. */
  wardrobeM2PerPerson: number;
  /** Бытовки (отдых и обогрев), м² на человека. */
  restM2PerPerson: number;
  /** Столовая, м² на человека. */
  canteenM2PerPerson: number;
  /** Санузлы, м² на человека. */
  sanitaryM2PerPerson: number;
}

export const SITE_WELFARE_DEFAULT_NORMS: SiteWelfareNorms = {
  wardrobeM2PerPerson: 0.7,
  restM2PerPerson: 0.5,
  canteenM2PerPerson: 0.5,
  sanitaryM2PerPerson: 0.1,
};

export interface SiteWelfareStageResult {
  id: string;
  name: string;
  workers: number;
  totalM2: number;
}

export interface SiteWelfareResult {
  stages: SiteWelfareStageResult[];
  peakWorkers: number;
  norms: SiteWelfareNorms;
  wardrobeM2: number;
  restM2: number;
  canteenM2: number;
  sanitaryM2: number;
  totalM2: number;
  warnings: string[];
  steps: CalculationStep[];
}

/** Бытовые помещения: площади гардеробных, бытовок, столовой и санузлов по пиковой численности. */
export function calculateSiteWelfareAreas(args: {
  stages: readonly SiteWelfareStageInput[];
  norms?: Partial<SiteWelfareNorms>;
}): SiteWelfareResult {
  if (args.stages.length === 0) throw new RangeError('Добавьте хотя бы один этап с численностью работающих.');
  const norms: SiteWelfareNorms = { ...SITE_WELFARE_DEFAULT_NORMS, ...args.norms };
  for (const [key, value] of Object.entries(norms)) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`Норма площади (${key}) не может быть отрицательной.`);
    }
  }
  const normSum = norms.wardrobeM2PerPerson + norms.restM2PerPerson + norms.canteenM2PerPerson + norms.sanitaryM2PerPerson;

  const stages: SiteWelfareStageResult[] = args.stages.map(s => {
    const name = s.name.trim() || 'Этап';
    if (!Number.isFinite(s.workers) || s.workers < 0) {
      throw new RangeError(`«${name}»: численность работающих не может быть отрицательной.`);
    }
    return { id: s.id, name, workers: s.workers, totalM2: s.workers * normSum };
  });

  const peakWorkers = stages.reduce((max, s) => Math.max(max, s.workers), 0);
  const wardrobeM2 = peakWorkers * norms.wardrobeM2PerPerson;
  const restM2 = peakWorkers * norms.restM2PerPerson;
  const canteenM2 = peakWorkers * norms.canteenM2PerPerson;
  const sanitaryM2 = peakWorkers * norms.sanitaryM2PerPerson;
  const totalM2 = wardrobeM2 + restM2 + canteenM2 + sanitaryM2;

  const peakStage = stages.reduce<SiteWelfareStageResult | null>((best, s) => (best === null || s.workers > best.workers ? s : best), null);

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Расчётная численность работающих',
      formula: 'N_расч = max(N_этапа)',
      substitution: stages.map(s => `${s.name}: ${num(s.workers, 0)}`).join('; '),
      result: `${num(peakWorkers, 0)} чел.${peakStage ? ` (${peakStage.name})` : ''}`,
      clauseRef: 'СП 44.13330',
    },
    {
      stepTitle: 'Гардеробные',
      formula: 'S_гард = N_расч · q_гард',
      substitution: `S_гард = ${num(peakWorkers, 0)} · ${num(norms.wardrobeM2PerPerson, 2)} = ${num(wardrobeM2, 2)} м²`,
      result: `${num(wardrobeM2, 2)} м²`,
      clauseRef: 'СП 44.13330',
    },
    {
      stepTitle: 'Бытовки (отдых и обогрев)',
      formula: 'S_быт = N_расч · q_быт',
      substitution: `S_быт = ${num(peakWorkers, 0)} · ${num(norms.restM2PerPerson, 2)} = ${num(restM2, 2)} м²`,
      result: `${num(restM2, 2)} м²`,
      clauseRef: 'СП 44.13330',
    },
    {
      stepTitle: 'Столовая',
      formula: 'S_стол = N_расч · q_стол',
      substitution: `S_стол = ${num(peakWorkers, 0)} · ${num(norms.canteenM2PerPerson, 2)} = ${num(canteenM2, 2)} м²`,
      result: `${num(canteenM2, 2)} м²`,
      clauseRef: 'СП 44.13330',
    },
    {
      stepTitle: 'Санузлы',
      formula: 'S_сан = N_расч · q_сан',
      substitution: `S_сан = ${num(peakWorkers, 0)} · ${num(norms.sanitaryM2PerPerson, 2)} = ${num(sanitaryM2, 2)} м²`,
      result: `${num(sanitaryM2, 2)} м²`,
      clauseRef: 'СП 44.13330',
    },
    {
      stepTitle: 'Итого площадь бытовых помещений',
      formula: 'S_быт.общ = S_гард + S_быт + S_стол + S_сан',
      substitution: `${num(wardrobeM2, 2)} + ${num(restM2, 2)} + ${num(canteenM2, 2)} + ${num(sanitaryM2, 2)} = ${num(totalM2, 2)} м²`,
      result: `${num(totalM2, 2)} м²`,
    },
  ];

  const warnings: string[] = [
    'Расчёт оценочный: нормы площади на человека приняты справочно (гардеробные, бытовки, столовая, санузлы) — уточните их по СП 44.13330 и проекту ППР.',
  ];
  if (peakWorkers === 0) warnings.push('Численность работающих равна нулю — площади бытовых помещений не требуются.');

  return { stages, peakWorkers, norms, wardrobeM2, restM2, canteenM2, sanitaryM2, totalM2, warnings, steps };
}

// ---------------- Машины и механизмы по графику ----------------

export interface SiteMachineryRow {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  laborManHours: number;
  machineHours: number;
  crewsNeeded: number;
  assignedCrew: string;
}

export interface SiteMachineryResult {
  rows: SiteMachineryRow[];
  totalMachineHours: number;
  totalManHours: number;
  totalDurationDays: number;
  machineShifts: number;
  avgMachinesPerShift: number;
  warnings: string[];
  steps: CalculationStep[];
}

/** Потребность в машинах и механизмах по календарному графику: маш.-ч, маш.-смены, среднее число машин в смену. */
export function summarizeSiteMachinery(
  tasks: readonly WorkScheduleTask[],
  todayIso?: string,
): SiteMachineryResult {
  const gantt = evaluateGanttSchedule(tasks, todayIso);
  const rows: SiteMachineryRow[] = gantt.tasks.map(t => ({
    id: t.id,
    title: t.title,
    startDate: t.startDate,
    endDate: t.endDate,
    durationDays: t.durationDays,
    laborManHours: t.laborManHours,
    machineHours: t.machineHours,
    crewsNeeded: t.crewsNeeded,
    assignedCrew: t.assignedCrew,
  }));

  const totalMachineHours = gantt.totalMachineHours;
  const totalManHours = gantt.totalManHours;
  const totalDurationDays = gantt.totalDurationDays;
  const machineShifts = totalMachineHours / 8;
  const avgMachinesPerShift = totalDurationDays > 0 ? totalMachineHours / (totalDurationDays * 8) : 0;

  const warnings: string[] = [];
  const steps: CalculationStep[] = [];

  if (tasks.length === 0) {
    warnings.push('Календарный график пуст — заполните задачи в разделе «Документы и ПТО → КС-2/3/6 и график», тогда потребность в машинах и механизмах посчитается автоматически.');
  } else {
    warnings.push('Машино-часы и трудозатраты взяты из календарного графика; конкретные марки и количество машин уточните по ППР и графику движения машин.');
    steps.push(
      {
        stepTitle: 'Машино-часы по календарному графику',
        formula: 'ΣМ-ч = Σ machineHours_i',
        substitution: `по ${num(rows.length, 0)} задачам графика: ${num(totalMachineHours, 1)} маш.-ч`,
        result: `${num(totalMachineHours, 1)} маш.-ч`,
      },
      {
        stepTitle: 'Машино-смены',
        formula: 'М-см = ΣМ-ч / 8',
        substitution: `${num(totalMachineHours, 1)} / 8 = ${num(machineShifts, 2)} маш.-см`,
        result: `${num(machineShifts, 2)} маш.-см`,
      },
      {
        stepTitle: 'Средняя потребность в механизмах в смену',
        formula: 'N_мех = ΣМ-ч / (T · 8)',
        substitution: `${num(totalMachineHours, 1)} / (${num(totalDurationDays, 0)} · 8) = ${num(avgMachinesPerShift, 2)} маш.`,
        result: `${num(avgMachinesPerShift, 2)} маш.`,
      },
    );
  }

  return {
    rows,
    totalMachineHours,
    totalManHours,
    totalDurationDays,
    machineShifts,
    avgMachinesPerShift,
    warnings,
    steps,
  };
}

/** Word-таблица «Площади складов, бытовых помещений и техники» для вставки в ППР. */
export function buildSitePlanPprDocx(args: {
  projectName: string;
  warehouse?: SiteWarehouseResult | null;
  welfare?: SiteWelfareResult | null;
  machinery?: SiteMachineryResult | null;
  dateLabel?: string;
}): Blob {
  const blocks: DocxBlock[] = [
    { kind: 'paragraph', text: 'СТРОЙГЕНПЛАН · ПОС / ППР · ПЛОЩАДИ И ТЕХНИКА', align: 'right', small: true },
    {
      kind: 'title',
      text: 'Расчёт площадей складов, бытовых помещений и потребности в технике',
      subtitle: `${args.projectName} · ${args.dateLabel ?? new Date().toLocaleDateString('ru-RU')}`,
    },
  ];

  const warehouse = args.warehouse;
  if (warehouse && warehouse.rows.length > 0) {
    blocks.push({ kind: 'heading', text: `1. Склады — общая площадь ${num(warehouse.totalAreaM2, 2)} м²`, level: 1 });
    blocks.push({
      kind: 'table',
      headers: ['Наименование', 'Запас на срок, ед.', 'Норма хранения, ед./м²', 'Полезная площадь, м²', 'Общая площадь, м²'],
      colWidthsPct: [30, 18, 16, 18, 18],
      rows: [
        ...warehouse.rows.map(r => [r.name, num(r.stockQty, 2), num(r.normPerM2, 2), num(r.usefulM2, 2), num(r.totalM2, 2)]),
        ['Итого', num(warehouse.totalStock, 2), '—', num(warehouse.totalUsefulM2, 2), num(warehouse.totalAreaM2, 2)],
      ],
    });
  }

  const welfare = args.welfare;
  if (welfare) {
    blocks.push({ kind: 'heading', text: `2. Бытовые помещения — общая площадь ${num(welfare.totalM2, 2)} м²`, level: 1 });
    blocks.push({ kind: 'paragraph', text: `Расчётная численность работающих — ${num(welfare.peakWorkers, 0)} чел. (максимум по этапам).` });
    blocks.push({
      kind: 'table',
      headers: ['Помещение', 'Норма, м²/чел', 'Площадь, м²'],
      colWidthsPct: [52, 22, 26],
      rows: [
        ['Гардеробные', num(welfare.norms.wardrobeM2PerPerson, 2), num(welfare.wardrobeM2, 2)],
        ['Бытовки (отдых и обогрев)', num(welfare.norms.restM2PerPerson, 2), num(welfare.restM2, 2)],
        ['Столовая', num(welfare.norms.canteenM2PerPerson, 2), num(welfare.canteenM2, 2)],
        ['Санузлы', num(welfare.norms.sanitaryM2PerPerson, 2), num(welfare.sanitaryM2, 2)],
        ['Итого', '—', num(welfare.totalM2, 2)],
      ],
    });
    blocks.push({
      kind: 'table',
      headers: ['Этап', 'Численность, чел', 'Площадь бытовых, м²'],
      colWidthsPct: [52, 22, 26],
      rows: welfare.stages.map(s => [s.name, num(s.workers, 0), num(s.totalM2, 2)]),
    });
  }

  const machinery = args.machinery;
  if (machinery) {
    blocks.push({ kind: 'heading', text: '3. Машины и механизмы по календарному графику', level: 1 });
    if (machinery.rows.length === 0) {
      blocks.push({ kind: 'paragraph', text: 'Календарный график пуст — машино-часы не заданы.' });
    } else {
      blocks.push({
        kind: 'table',
        headers: ['Работа', 'Начало', 'Конец', 'Дней', 'Маш.-ч', 'Чел.-ч', 'Бригада'],
        colWidthsPct: [28, 12, 12, 8, 10, 10, 20],
        rows: [
          ...machinery.rows.map(r => [r.title, r.startDate, r.endDate, r.durationDays, num(r.machineHours, 1), num(r.laborManHours, 1), r.assignedCrew || '—']),
          ['Итого', '—', '—', machinery.totalDurationDays, num(machinery.totalMachineHours, 1), num(machinery.totalManHours, 1), '—'],
        ],
      });
      blocks.push({
        kind: 'paragraph',
        text: `Машино-смены: ${num(machinery.machineShifts, 2)}; средняя потребность в механизмах в смену: ${num(machinery.avgMachinesPerShift, 2)} маш.`,
      });
    }
  }

  blocks.push({
    kind: 'signatures',
    items: [
      { role: 'Разработал: инженер ПТО', signer: '____________________' },
      { role: 'Проверил: руководитель проекта', signer: '____________________' },
    ],
  });

  return buildDocx({ blocks });
}
