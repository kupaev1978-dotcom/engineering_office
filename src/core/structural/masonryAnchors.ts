import type { CalculationStep } from '../calculations/model';
import { MASONRY_MATERIALS, checkMasonryLocalCompression, type MasonryMaterialId } from './masonryChecks';

/**
 * Анкеровка в кирпичную и газобетонную кладку по СП 15.13330 и СП 63.13330:
 * вырыв (конус кладки), срез стали анкера и сдвиг по кладке, смятие кладки под шайбой,
 * минимальные глубины анкеровки, краевые расстояния и шаг, работа группы анкеров
 * при внецентренной нагрузке.
 *
 * Расчёт оценочный: прочность кладки на растяжение/сдвиг принята по введённым значениям
 * и типовым соотношениям с R, характеристики конкретного анкера (паспорт, ETA, сертификат)
 * уточняются по документации производителя и действующим редакциям СП 15.13330 / СП 63.13330.
 */

export type MasonryAnchorKind = 'chemical' | 'mechanical-expansion' | 'through-bolt';

export interface MasonryAnchorKindParams {
  label: string;
  /** Коэффициент условий работы по типу анкера (хим. — 1,0; распорный — 0,9; сквозной — 0,85). */
  workingFactor: number;
  /** Минимальная глубина анкеровки в диаметрах. */
  minEmbedmentDiameters: number;
  hint: string;
}

export const MASONRY_ANCHOR_KINDS: Record<MasonryAnchorKind, MasonryAnchorKindParams> = {
  chemical: {
    label: 'Химический (клеевой) анкер',
    workingFactor: 1,
    minEmbedmentDiameters: 8,
    hint: 'Глубина по паспорту состава, обычно 8–12 d; работает по всей глубине',
  },
  'mechanical-expansion': {
    label: 'Распорный (механический) анкер',
    workingFactor: 0.9,
    minEmbedmentDiameters: 6,
    hint: 'Распор в кладке ограничен: не ближе 1,5 h_ef к краю, в пустотелый кирпич — только с сетчатой гильзой',
  },
  'through-bolt': {
    label: 'Сквозной болт с шайбой через стену',
    workingFactor: 0.85,
    minEmbedmentDiameters: 4,
    hint: 'Работает на смятие кладки под шайбой и на срез болта',
  },
};

/** Класс стали анкера: расчётные сопротивления растяжению и срезу, МПа. */
export type MasonryAnchorSteel = '4.8' | '5.8' | '8.8' | 'A2-70';

export const MASONRY_ANCHOR_STEELS: Record<MasonryAnchorSteel, { label: string; rbaMPa: number; rbsMPa: number }> = {
  '4.8': { label: 'Класс 4.8', rbaMPa: 185, rbsMPa: 150 },
  '5.8': { label: 'Класс 5.8', rbaMPa: 225, rbsMPa: 180 },
  '8.8': { label: 'Класс 8.8', rbaMPa: 420, rbsMPa: 290 },
  'A2-70': { label: 'Нерж. A2-70', rbaMPa: 350, rbsMPa: 245 },
};

export interface MasonryAnchorArgs {
  material: MasonryMaterialId;
  /** Расчётное сопротивление кладки сжатию R, МПа. */
  resistanceMPa: number;
  /** Расчётное сопротивление кладки осевому растяжению R_t, МПа (по умолчанию ≈ 0,06·R, не менее 0,05). */
  tensileStrengthMPa?: number;
  /** Расчётное сопротивление кладки срезу R_sq, МПа (по умолчанию ≈ 0,09·R, не менее 0,06). */
  shearStrengthMPa?: number;
  anchorKind: MasonryAnchorKind;
  steel: MasonryAnchorSteel;
  diameterMm: number;
  /** Глубина анкеровки h_ef, мм. */
  embedmentMm: number;
  /** Толщина стены (для сквозного анкера и проверки глубины), мм. */
  wallThicknessMm: number;
  /** Число анкеров в группе. */
  anchorCount: number;
  /** Шаг анкеров вдоль нагрузки s, мм. */
  spacingMm: number;
  /** Краевое расстояние от оси анкера до края кладки c, мм. */
  edgeDistanceMm: number;
  /** Растягивающее усилие на узел N, кН. */
  tensionKN: number;
  /** Сдвигающее усилие на узел V, кН. */
  shearKN: number;
  /** Эксцентриситет равнодействующей относительно центра группы e, мм. */
  eccentricityMm?: number;
  /** Диаметр шайбы/опорной площадки, мм. */
  washerDiameterMm?: number;
  /** Паспортная несущая способность анкера на вырыв (ETA / сертификат), кН на анкер. */
  ratedPulloutPerAnchorKN?: number;
  /** Паспортная несущая способность анкера на срез, кН на анкер. */
  ratedShearPerAnchorKN?: number;
}

export interface MasonryAnchorResult {
  /** Площадь поперечного сечения анкера по внутреннему диаметру резьбы, мм². */
  steelAreaMm2: number;
  /** Несущая способность группы на вырыв по конусу кладки, кН. */
  pulloutCapacityKN: number;
  /** Несущая способность стали анкеров на растяжение, кН. */
  steelTensionCapacityKN: number;
  /** Несущая способность на срез (сталь и кладка), кН. */
  shearCapacitySteelKN: number;
  shearCapacityMasonryKN: number;
  shearCapacityKN: number;
  /** Смятие кладки под шайбой, кН. */
  bearingCapacityKN: number;
  /** Наибольшее растяжение на крайний анкер с учётом эксцентриситета, кН. */
  maxTensionPerAnchorKN: number;
  /** Наибольший сдвиг на анкер, кН. */
  maxShearPerAnchorKN: number;
  /** Требуемая минимальная глубина анкеровки, мм. */
  minEmbedmentMm: number;
  /** Минимальное краевое расстояние, мм. */
  minEdgeDistanceMm: number;
  /** Минимальный шаг анкеров, мм. */
  minSpacingMm: number;
  embedmentPasses: boolean;
  edgePasses: boolean;
  spacingPasses: boolean;
  tensionPasses: boolean;
  shearPasses: boolean;
  /** Использование по худшему из условий (1,0 — предел). */
  utilization: number;
  passes: boolean;
  warnings: string[];
  steps: CalculationStep[];
}

const num = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function positive(value: number, label: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

function nonNeg(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

/** Площадь сечения по внутреннему диаметру резьбы: A_s ≈ 0,78·π·d²/4 (для шпильки). */
function anchorStressAreaMm2(diameterMm: number): number {
  return 0.78 * Math.PI * diameterMm * diameterMm / 4;
}

/**
 * Проверка анкера (одиночного и группы) в кирпичную / газобетонную кладку.
 *
 * Вырыв: N_u = k·R_t·A_кон, где A_кон — площадь конуса вырыва
 * A_кон = π·(h_ef·tg30° + d/2)², k — коэффициент условий работы типа анкера.
 * Срез: V_u = min(R_bs·A_s·n; R_sq·A_кон_сдв), A_кон_сдв = n·π·d·h_ef (цилиндр сдвига).
 * Смятие под шайбой: по СП 15.13330 (ψ·d·R·A_c) для одиночного анкера.
 */
export function checkMasonryAnchor(args: MasonryAnchorArgs): MasonryAnchorResult {
  positive(args.resistanceMPa, 'Расчётное сопротивление кладки R, МПа');
  positive(args.diameterMm, 'Диаметр анкера d, мм');
  positive(args.embedmentMm, 'Глубина анкеровки h_ef, мм');
  positive(args.wallThicknessMm, 'Толщина стены, мм');
  positive(args.spacingMm, 'Шаг анкеров s, мм');
  positive(args.edgeDistanceMm, 'Краевое расстояние c, мм');
  nonNeg(args.tensionKN, 'Растягивающее усилие N, кН');
  nonNeg(args.shearKN, 'Сдвигающее усилие V, кН');
  if (!Number.isInteger(args.anchorCount) || args.anchorCount < 1) {
    throw new RangeError('Число анкеров в группе должно быть целым и не менее 1.');
  }
  const eccentricityMm = args.eccentricityMm ?? 0;
  nonNeg(eccentricityMm, 'Эксцентриситет e, мм');
  if (args.tensionKN <= 0 && args.shearKN <= 0) {
    throw new RangeError('Задайте хотя бы одно усилие: растяжение N или сдвиг V.');
  }

  const material = MASONRY_MATERIALS[args.material] ?? MASONRY_MATERIALS['brick-ceramic'];
  const kind = MASONRY_ANCHOR_KINDS[args.anchorKind];
  const steel = MASONRY_ANCHOR_STEELS[args.steel];
  const d = args.diameterMm;
  const hef = args.embedmentMm;
  const n = args.anchorCount;

  // Прочность кладки на растяжение и срез, если не задана явно
  const rtMPa = args.tensileStrengthMPa ?? Math.max(0.05, 0.06 * args.resistanceMPa);
  const rsqMPa = args.shearStrengthMPa ?? Math.max(0.06, 0.09 * args.resistanceMPa);
  if (args.tensileStrengthMPa !== undefined) positive(args.tensileStrengthMPa, 'Сопротивление кладки растяжению R_t, МПа');
  if (args.shearStrengthMPa !== undefined) positive(args.shearStrengthMPa, 'Сопротивление кладки срезу R_sq, МПа');

  const steelAreaMm2 = anchorStressAreaMm2(d);

  // Конус вырыва: радиус у поверхности = h_ef·tg30° + d/2
  const coneRadiusMm = hef * Math.tan(Math.PI / 6) + d / 2;
  const coneAreaMm2 = Math.PI * coneRadiusMm * coneRadiusMm;
  // Краевое расстояние уменьшает конус вырыва: при c < 1,5h_ef — по фактической ширине
  const edgeFactor = Math.min(1, Math.max(0.2, (args.edgeDistanceMm / (1.5 * hef)) ** 0.5));
  const groupConeAreaMm2 = coneAreaMm2 * n * edgeFactor;
  const pulloutModelKN = (kind.workingFactor * rtMPa * groupConeAreaMm2) / 1000;
  const ratedPulloutKN = typeof args.ratedPulloutPerAnchorKN === 'number' && args.ratedPulloutPerAnchorKN > 0
    ? args.ratedPulloutPerAnchorKN * n
    : null;
  // Паспортная (сертифицированная) способность точнее оценочной модели кладки — если задана, принимаем её
  const pulloutCapacityKN = ratedPulloutKN ?? pulloutModelKN;

  // Сталь анкера
  const steelTensionCapacityKN = (steel.rbaMPa * steelAreaMm2 * n) / 1000;
  const shearCapacitySteelKN = (steel.rbsMPa * steelAreaMm2 * n) / 1000;
  // Сдвиг по кладке: выкол призмы (конуса) перед анкером, радиус ≈ 1,5·h_ef у поверхности
  const pryRadiusMm = 1.5 * hef;
  const pryAreaMm2 = Math.PI * pryRadiusMm * pryRadiusMm * n * edgeFactor;
  const shearCapacityMasonryKN = (kind.workingFactor * rsqMPa * pryAreaMm2) / 1000;
  const ratedShearKN = typeof args.ratedShearPerAnchorKN === 'number' && args.ratedShearPerAnchorKN > 0
    ? args.ratedShearPerAnchorKN * n
    : null;
  const shearCapacityKN = Math.min(
    shearCapacitySteelKN,
    shearCapacityMasonryKN,
    ratedShearKN ?? Number.POSITIVE_INFINITY,
  );

  // Смятие кладки под шайбой (СП 15.13330): ψ = 1, d = 1,0 для равномерной нагрузки
  const washerDiameterMm = args.washerDiameterMm ?? Math.max(3 * d, 30);
  positive(washerDiameterMm, 'Диаметр шайбы, мм');
  const bearing = checkMasonryLocalCompression({
    material: args.material,
    resistanceMPa: args.resistanceMPa,
    loadKN: Math.max(args.tensionKN / n, 1e-6),
    bearingWidthMm: washerDiameterMm,
    bearingLengthMm: washerDiameterMm,
    loadPattern: 'uniform',
  });
  const bearingCapacityKN = bearing.capacityKN * n;

  // Распределение усилий: момент от эксцентриситета нагружает крайние анкеры
  const tensionPerAnchorKN = args.tensionKN / n;
  const eccentricMomentKNM = (args.tensionKN * eccentricityMm) / 1000;
  const leverArmMm = Math.max(50, (n - 1) * args.spacingMm);
  const eccentricForceKN = n > 1 ? (eccentricMomentKNM * 1000) / leverArmMm : 0;
  const maxTensionPerAnchorKN = tensionPerAnchorKN + eccentricForceKN;
  const maxShearPerAnchorKN = args.shearKN / n;

  // Минимальные геометрические требования
  const minEmbedmentMm = Math.max(kind.minEmbedmentDiameters * d, 40);
  const minEdgeDistanceMm = Math.max(1.5 * hef, 2 * d);
  const minSpacingMm = Math.max(3 * d, 50);

  const embedmentPasses = hef >= minEmbedmentMm - 1e-9;
  const edgePasses = args.edgeDistanceMm >= minEdgeDistanceMm - 1e-9;
  const spacingPasses = args.spacingMm >= minSpacingMm - 1e-9;

  const tensionCapacityPerAnchorKN = Math.min(
    pulloutCapacityKN / n,
    steelTensionCapacityKN / n,
    // сквозной болт передаёт усилие через шайбу — добавляется смятие кладки под ней
    ...(args.anchorKind === 'through-bolt' ? [bearingCapacityKN / n] : []),
  );
  const tensionUtilization = maxTensionPerAnchorKN / Math.max(1e-9, tensionCapacityPerAnchorKN);
  const shearUtilization = maxShearPerAnchorKN / Math.max(1e-9, shearCapacityKN / n);
  const tensionPasses = tensionUtilization <= 1;
  const shearPasses = shearUtilization <= 1;
  const geometryPasses = embedmentPasses && edgePasses && spacingPasses;
  const utilization = Math.max(tensionUtilization, shearUtilization);
  const passes = tensionPasses && shearPasses && geometryPasses;

  const warnings: string[] = [
    'Расчёт оценочный: прочность кладки на растяжение R_t и срез R_sq приняты по типовым соотношениям с R (R_t ≈ 0,06R, R_sq ≈ 0,09R) — уточните по СП 15.13330 (табл. 10, 11) и паспорту анкера (ETA / сертификат). Коэффициенты условий работы по типу анкера приняты: хим. 1,0; распорный 0,9; сквозной 0,85.',
  ];
  if (ratedPulloutKN === null || ratedShearKN === null) {
    warnings.push('Не задана паспортная несущая способность анкера (N_Rk, V_Rk по ETA/сертификату) — несущая способность определена только по сопротивлению кладки и поэтому занижена; для рабочей документации подставьте значения из паспорта системы анкеровки.');
  }
  if (!embedmentPasses) {
    warnings.push(`Глубина анкеровки h_ef = ${num(hef)} мм меньше минимальной ${num(minEmbedmentMm)} мм (${kind.minEmbedmentDiameters}·d) для «${kind.label}». ${kind.hint}.`);
  }
  if (!edgePasses) {
    warnings.push(`Краевое расстояние c = ${num(args.edgeDistanceMm)} мм меньше минимального ${num(minEdgeDistanceMm)} мм (1,5·h_ef и не менее 2·d) — конус вырыва выходит на край кладки, несущая способность снижена коэффициентом ${num(edgeFactor, 2)}.`);
  }
  if (!spacingPasses) {
    warnings.push(`Шаг анкеров s = ${num(args.spacingMm)} мм меньше минимального ${num(minSpacingMm)} мм (3·d) — конусы вырыва перекрываются, группу считать как одиночный анкер.`);
  }
  if (!tensionPasses) {
    warnings.push(`Растяжение на крайний анкер ${num(maxTensionPerAnchorKN, 1)} кН превышает несущую способность ${num(tensionCapacityPerAnchorKN, 1)} кН/анкер — увеличьте глубину анкеровки, диаметр или число анкеров.`);
  }
  if (!shearPasses) {
    warnings.push(`Сдвиг ${num(maxShearPerAnchorKN, 1)} кН/анкер превышает ${num(shearCapacityKN / n, 1)} кН/анкер — увеличьте диаметр или добавьте упор в кладку.`);
  }
  if (hef > args.wallThicknessMm * 0.8) {
    warnings.push('Глубина анкеровки более 0,8 толщины стены: проверьте, что анкер не выходит в пустоты или на другую сторону кладки, и учтите минимальное расстояние до противоположной грани.');
  }
  if (args.anchorKind === 'mechanical-expansion') {
    warnings.push('Распорные анкеры в пустотелый кирпич и пазогребневые блоки без сетчатой гильзы не допускаются — применяйте химические анкеры или сквозной болт с распределительной шайбой.');
  }
  if (args.material === 'aerated') {
    warnings.push('Газобетон: распорные анкеры держат слабо — предпочтителен химический анкер с сетчатой гильзой, глубина не менее 100 мм; расчёт по паспорту системы.');
  }
  if (eccentricityMm > 0 && n > 1) {
    warnings.push(`Внецентренная нагрузка e = ${num(eccentricityMm)} мм: крайний анкер догружен моментом (+${num(eccentricForceKN, 1)} кН); при e > s/2 распределение переходит в схему «рычага» — уточните расчёт группы.`);
  }

  const steps: CalculationStep[] = [
    {
      stepTitle: 'Площадь сечения анкера',
      formula: 'A_s ≈ 0,78·π·d²/4',
      substitution: `A_s = 0,78·π·${num(d)}²/4 = ${num(steelAreaMm2, 1)} мм²`,
      result: `${num(steelAreaMm2, 1)} мм²`,
      clauseRef: 'СП 16.13330 / паспорт анкера',
    },
    {
      stepTitle: 'Прочность кладки на растяжение и срез',
      formula: 'R_t ≈ 0,06·R; R_sq ≈ 0,09·R',
      substitution: `R = ${num(args.resistanceMPa, 2)} МПа (${material.label}) → R_t = ${num(rtMPa, 3)} МПа; R_sq = ${num(rsqMPa, 3)} МПа`,
      result: `R_t = ${num(rtMPa, 3)} МПа; R_sq = ${num(rsqMPa, 3)} МПа`,
      clauseRef: 'СП 15.13330 табл. 10, 11',
    },
    {
      stepTitle: 'Площадь конуса вырыва',
      formula: 'A_кон = π·(h_ef·tg30° + d/2)²·n·k_кр',
      substitution: `A_кон = π·(${num(hef)}·0,577 + ${num(d / 2, 1)})²·${n}·${num(edgeFactor, 2)} = ${num(groupConeAreaMm2, 0)} мм²`,
      result: `${num(groupConeAreaMm2, 0)} мм²`,
      clauseRef: 'СП 15.13330 / СП 63.13330',
    },
    {
      stepTitle: 'Несущая способность на вырыв',
      formula: 'N_u = min(k·R_t·A_кон; N_Rk,пасп·n) / 1000',
      substitution: `N_u(кладка) = ${num(kind.workingFactor, 2)}·${num(rtMPa, 3)}·${num(groupConeAreaMm2, 0)} / 1000 = ${num(pulloutModelKN, 1)} кН`
        + (ratedPulloutKN !== null ? `; по паспорту ${num(ratedPulloutKN, 1)} кН` : ''),
      result: `${num(pulloutCapacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Сталь анкера на растяжение и срез',
      formula: 'N_s = R_ba·A_s·n; V_s = R_bs·A_s·n',
      substitution: `N_s = ${num(steel.rbaMPa, 0)}·${num(steelAreaMm2, 1)}·${n} / 1000 = ${num(steelTensionCapacityKN, 1)} кН; `
        + `V_s = ${num(steel.rbsMPa, 0)}·${num(steelAreaMm2, 1)}·${n} / 1000 = ${num(shearCapacitySteelKN, 1)} кН`,
      result: `N_s = ${num(steelTensionCapacityKN, 1)} кН; V_s = ${num(shearCapacitySteelKN, 1)} кН`,
      clauseRef: 'СП 16.13330 табл. 58',
    },
    {
      stepTitle: 'Сдвиг по кладке (выкол призмы)',
      formula: 'V_кл = k·R_sq·π·(1,5·h_ef)²·n·k_кр / 1000',
      substitution: `V_кл = ${num(kind.workingFactor, 2)}·${num(rsqMPa, 3)}·π·${num(pryRadiusMm, 0)}²·${n}·${num(edgeFactor, 2)} / 1000 = ${num(shearCapacityMasonryKN, 1)} кН`,
      result: `${num(shearCapacityMasonryKN, 1)} кН`,
      clauseRef: 'СП 15.13330',
    },
    {
      stepTitle: 'Смятие кладки под шайбой',
      formula: 'N_ш = ψ·d_к·R·A_ш·n / 1000',
      substitution: `A_ш = ${num(washerDiameterMm, 0)}×${num(washerDiameterMm, 0)} мм; N_ш = ${num(bearingCapacityKN, 1)} кН`,
      result: `${num(bearingCapacityKN, 1)} кН`,
      clauseRef: 'СП 15.13330 п. 4.5',
    },
    {
      stepTitle: 'Усилия на анкер группы',
      formula: 'N_max = N/n + N·e/((n−1)·s); V_max = V/n',
      substitution: `N_max = ${num(tensionPerAnchorKN, 2)} + ${num(eccentricForceKN, 2)} = ${num(maxTensionPerAnchorKN, 2)} кН; V_max = ${num(maxShearPerAnchorKN, 2)} кН`,
      result: `N_max = ${num(maxTensionPerAnchorKN, 2)} кН; V_max = ${num(maxShearPerAnchorKN, 2)} кН`,
      clauseRef: 'СП 15.13330 / СП 63.13330',
    },
    {
      stepTitle: 'Проверка анкеровки',
      formula: 'N_max ≤ N_u/n; N_max ≤ N_s/n; V_max ≤ V_u/n; h_ef ≥ h_min; c ≥ c_min; s ≥ s_min',
      substitution: `N_max = ${num(maxTensionPerAnchorKN, 2)} кН при ${num(tensionCapacityPerAnchorKN, 2)} кН/анкер; `
        + `V_max = ${num(maxShearPerAnchorKN, 2)} кН при ${num(shearCapacityKN / n, 2)} кН/анкер; `
        + `h_ef = ${num(hef)} / ${num(minEmbedmentMm)} мм; c = ${num(args.edgeDistanceMm)} / ${num(minEdgeDistanceMm)} мм; s = ${num(args.spacingMm)} / ${num(minSpacingMm)} мм`,
      result: passes ? 'выполняется' : 'не выполняется',
      clauseRef: 'СП 15.13330 / СП 63.13330',
    },
  ];

  return {
    steelAreaMm2,
    pulloutCapacityKN,
    steelTensionCapacityKN,
    shearCapacitySteelKN,
    shearCapacityMasonryKN,
    shearCapacityKN,
    bearingCapacityKN,
    maxTensionPerAnchorKN,
    maxShearPerAnchorKN,
    minEmbedmentMm,
    minEdgeDistanceMm,
    minSpacingMm,
    embedmentPasses,
    edgePasses,
    spacingPasses,
    tensionPasses,
    shearPasses,
    utilization,
    passes,
    warnings,
    steps,
  };
}
