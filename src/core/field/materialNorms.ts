import type { CalculationStep } from '../calculations/model';
import type { WorkUnitLabel } from '../pto/model';
import type { SteelIBeamProfile } from '../structural/beamBending';
import type { ConcreteClassId } from './rebar';

function pos(v: number, label: string) {
  if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}
function nonNeg(v: number, label: string) {
  if (!Number.isFinite(v) || v < 0) throw new RangeError(`${label}: значение не может быть отрицательным.`);
}

export interface MaterialVorDraftItem {
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  plannedQuantity: number;
  normativeMaterialQty: number;
  note: string;
}

// 1. Справочная таблица норм расхода строительных материалов (ориентировочно для площадки, проверяется по ТТК / паспорту материала)
export type MaterialNormCategory = 'masonry' | 'concrete-rebar' | 'finishing' | 'waterproofing' | 'steel-fire';

export interface FieldMaterialNormEntry {
  id: string;
  category: MaterialNormCategory;
  name: string;
  unitMeasure: string;
  basis: string;
  normPerBasis: string;
  /** Числовой ориентир нормы на 1 единицу базы для быстрой вставки в расчёт/ВОР */
  numericNorm?: number;
  vorUnit?: WorkUnitLabel;
  note: string;
}

export const FIELD_MATERIAL_NORMS_CATALOG: readonly FieldMaterialNormEntry[] = [
  { id: 'brick-single', category: 'masonry', name: 'Кирпич одинарный 250×120×65 (кладочный шов 10 мм)', unitMeasure: 'шт / м³', basis: '1 м³ кладки', normPerBasis: '395–405 шт + 0.23–0.25 м³ раствора', numericNorm: 400, vorUnit: 'шт', note: 'При кладке в 1–2 кирпича; без учёта боя (+3–5%)' },
  { id: 'brick-15', category: 'masonry', name: 'Кирпич утолщённый 1,5 НФ 250×120×88 (шов 10 мм)', unitMeasure: 'шт / м³', basis: '1 м³ кладки', normPerBasis: '300–310 шт + 0.20–0.22 м³ раствора', numericNorm: 305, vorUnit: 'шт', note: 'Расход раствора ниже примерно на 15% относительно одинарного' },
  { id: 'aac-glue', category: 'masonry', name: 'Газобетон D400–D600 (тонкошовный клей 2–3 мм)', unitMeasure: 'кг / м³', basis: '1 м³ кладки', normPerBasis: '20–25 кг сухого клея (~1 мешок)', numericNorm: 22, vorUnit: 'кг', note: 'На пазогребневых блоках вертикальный шов без клея — ~18 кг/м³' },
  { id: 'rebar-wire', category: 'concrete-rebar', name: 'Вязальная проволока Ø1,2 мм (ГОСТ 3282)', unitMeasure: 'кг / т', basis: '1 т арматуры', normPerBasis: '10–15 кг (плиты ~11, колонны/балки ~14)', numericNorm: 12.5, vorUnit: 'кг', note: 'В среднем 20–25 г на один узел пересечения стержней' },
  { id: 'rebar-chairs', category: 'concrete-rebar', name: 'Фиксаторы защитного слоя («стульчик» / «звёздочка»)', unitMeasure: 'шт / м²', basis: '1 м² арм. зоны', normPerBasis: '4–6 шт/м² (плиты) · 4 шт/м² (стены)', numericNorm: 5, vorUnit: 'шт', note: 'Уточняется по шагу сетки и жёсткости нижнего армирования' },
  { id: 'concrete-b25', category: 'concrete-rebar', name: 'Бетон B25 (П3–П4, ориентир. состав на ЦЕМ I 42,5Н)', unitMeasure: 'кг / м³', basis: '1 м³ бетона', normPerBasis: 'Цемент ~330–360 кг · Песок ~760 кг · Щебень ~1080 кг · Вода ~175 л', numericNorm: 345, vorUnit: 'кг', note: 'Точный подбор выполняет лаборатория РБУ по ГОСТ 27006' },
  { id: 'pmd-winter', category: 'concrete-rebar', name: 'Противоморозная добавка (ПМД) при −5…−15 °C', unitMeasure: '% от М_ц', basis: 'Масса цемента', normPerBasis: '1.5–4.0% по сухому веществу (ориент. 5–13 кг/м³)', numericNorm: 7, vorUnit: 'кг', note: 'Строго по паспорту добавки и запрету хлоридов для преднапряжённых/ЖБ конструкций' },
  { id: 'plaster-gypsum', category: 'finishing', name: 'Штукатурка гипсовая (ручная/машинная)', unitMeasure: 'кг / м²', basis: '1 м² на 10 мм', normPerBasis: '8.5–9.5 кг/м² (толщина 10 мм)', numericNorm: 9.0, vorUnit: 'кг', note: 'Плюс грунтовка 0.12–0.20 кг/м² и маячковый профиль 10 мм' },
  { id: 'plaster-cement', category: 'finishing', name: 'Штукатурка цементно-песчаная М150', unitMeasure: 'кг / м²', basis: '1 м² на 10 мм', normPerBasis: '17–19 кг/м² сухой смеси (толщина 10 мм)', numericNorm: 18.0, vorUnit: 'кг', note: 'Для влажных зон, цоколей и фасадов' },
  { id: 'screed-semi-dry', category: 'finishing', name: 'Стяжка пола (ЦПС М150–М200 / полусухая)', unitMeasure: 'кг / м²', basis: '1 м² на 10 мм', normPerBasis: '18–21 кг/м² сухой смеси (на 50 мм ≈ 95–100 кг/м²)', numericNorm: 19.5, vorUnit: 'кг', note: 'Плюс демпферная лента по периметру и плёнка ПЭ 150–200 мкм' },
  { id: 'self-leveling', category: 'finishing', name: 'Наливной самовыравнивающийся пол', unitMeasure: 'кг / м²', basis: '1 м² на 10 мм', normPerBasis: '15–17 кг/м² сухой смеси', numericNorm: 16.0, vorUnit: 'кг', note: 'Основание обязательно обеспылить и прогрунтовать в 1–2 слоя' },
  { id: 'tile-adhesive', category: 'finishing', name: 'Клей плиточный (гребёнка 8–10 мм) и затирка швов', unitMeasure: 'кг / м²', basis: '1 м² облицовки', normPerBasis: 'Клей 4.0–5.5 кг/м² · Затирка 0.35–0.6 кг/м²', numericNorm: 4.5, vorUnit: 'кг', note: 'Для крупного формата ≥600×600 мм и двойного нанесения — до 6.5 кг/м²' },
  { id: 'putty-paint', category: 'finishing', name: 'Шпаклёвка финишная (1.5 мм) + грунт + краска (2 слоя)', unitMeasure: 'кг / м²', basis: '1 м² стены/потолка', normPerBasis: 'Шпаклёвка 1.4–1.8 кг · Грунт 0.15 л · Краска 0.25–0.32 л', numericNorm: 1.6, vorUnit: 'кг', note: 'Стеклохолст под покраску с нахлёстом 1.08 м²/м²' },
  { id: 'hydro-2k', category: 'waterproofing', name: 'Гидроизоляция обмазочная цементно-полимерная (2 слоя, 2 мм)', unitMeasure: 'кг / м²', basis: '1 м² (2 слоя)', normPerBasis: '3.0–3.5 кг/м² + лента 1.1 м/п.м. примыкания', numericNorm: 3.2, vorUnit: 'кг', note: 'Для санузлов, балконов и чаш; углы проклеивать лентой в первый слой' },
  { id: 'hydro-mastic', category: 'waterproofing', name: 'Мастика битумно-полимерная / полиуретановая (2 слоя)', unitMeasure: 'кг / м²', basis: '1 м² фундаментов', normPerBasis: '2.2–3.0 кг/м² (в 2 слоя) + праймер 0.35 кг/м²', numericNorm: 2.6, vorUnit: 'кг', note: 'Для фундаментов, ростверков и отсечной ГИ' },
  { id: 'hydro-roll', category: 'waterproofing', name: 'Наплавляемая рулонная ГИ (битумно-полимерная)', unitMeasure: 'м² / м²', basis: '1 м² (1 слой)', normPerBasis: '1.15–1.18 м²/м² (нахлёст 80–100 мм) + праймер 0.35 кг/м²', numericNorm: 1.16, vorUnit: 'м²', note: 'При устройстве в 2 слоя — расход материала 2.30 м²/м²' },
  { id: 'steel-primer', category: 'steel-fire', name: 'Антикоррозионная грунт-эмаль для МК (ТСП 80–120 мкм)', unitMeasure: 'кг / м²', basis: '1 м² поверхности МК', normPerBasis: '0.18–0.28 кг/м² в 2 слоя (+15–20% потери на факел)', numericNorm: 0.24, vorUnit: 'кг', note: 'Приведённая толщина металла: t_пр = 10 · A_см² / P_обогр,см' },
  { id: 'steel-fire-r45', category: 'steel-fire', name: 'Огнезащитная вспучивающаяся краска (R45 при ПТМ 3.4–5 мм)', unitMeasure: 'кг / м²', basis: '1 м² поверхности МК', normPerBasis: '1.2–2.2 кг/м² (сухой слой 0.8–1.4 мм) + потери ~15%', numericNorm: 1.65, vorUnit: 'кг', note: 'Точный расход (кг/м²) брать строго по сертификату ССПБ для фактической t_пр!' },
  { id: 'steel-fire-r60', category: 'steel-fire', name: 'Огнезащитная вспучивающаяся краска / штукатурка (R60–R90)', unitMeasure: 'кг / м²', basis: '1 м² поверхности МК', normPerBasis: '2.2–4.2 кг/м² (либо конструктивная плита/штукатурка)', numericNorm: 2.8, vorUnit: 'кг', note: 'При t_пр < 3.4 мм часто эффективнее конструктивная огнезащита (базальт + мастика)' },
  { id: 'weld-electrodes', category: 'steel-fire', name: 'Сварочные электроды Ø3–4 мм (УОНИ / ОК 46)', unitMeasure: 'кг / т', basis: '1 т металлоконстр.', normPerBasis: '15–25 кг/т (или ~0.4–0.9 кг на 1 м шва катета 6–8 мм)', numericNorm: 20, vorUnit: 'кг', note: 'Зависит от доли заводской сварки и катетов монтажных швов' },
];

// 2. Калькулятор кладки стен (кирпич / газобетон)
export type MasonryUnitType = 'aac-625x250' | 'brick-single' | 'brick-15nf' | 'brick-double';

export interface MasonryNormsResult {
  netAreaM2: number;
  wallVolumeM3: number;
  unitsNetCount: number;
  unitsWithWasteCount: number;
  mortarOrGlueKg: number;
  mortarOrGlueM3: number;
  bags25KgCount: number;
  meshAreaM2: number;
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateMasonryNorms(args: {
  unitType: MasonryUnitType;
  grossAreaM2: number;
  openingsAreaM2: number;
  wallThicknessMm: number;
  jointMm?: number;
  wastePercent?: number;
}): MasonryNormsResult {
  pos(args.grossAreaM2, 'Общая площадь стены, м²');
  nonNeg(args.openingsAreaM2, 'Площадь проёмов, м²');
  pos(args.wallThicknessMm, 'Толщина стены, мм');
  const netAreaM2 = args.grossAreaM2 - args.openingsAreaM2;
  if (netAreaM2 <= 0) throw new RangeError('Площадь проёмов превышает площадь стен.');

  const waste = 1 + (args.wastePercent ?? 4) / 100;
  const wallVolumeM3 = netAreaM2 * (args.wallThicknessMm / 1000);

  let unitsPerM3: number;
  let binderKgPerM3: number;
  let mortarM3PerM3: number;

  if (args.unitType === 'aac-625x250') {
    const joint = args.jointMm ?? 2.5;
    // 1 блок 625 x wallThickness x 250 со швом
    const blockFaceM2 = ((625 + joint) / 1000) * ((250 + joint) / 1000);
    unitsPerM3 = 1 / (blockFaceM2 * (args.wallThicknessMm / 1000));
    binderKgPerM3 = Math.max(12, 22 * (joint / 2.5));
    mortarM3PerM3 = binderKgPerM3 / 1550;
  } else if (args.unitType === 'brick-single') {
    const joint = args.jointMm ?? 10;
    const oneBrickVolWithJoint = ((250 + joint) * (120 + joint) * (65 + joint)) / 1e9;
    unitsPerM3 = 1 / oneBrickVolWithJoint;
    const netBrickVol = (250 * 120 * 65) / 1e9;
    mortarM3PerM3 = Math.max(0.15, 1 - unitsPerM3 * netBrickVol);
    binderKgPerM3 = mortarM3PerM3 * 1750;
  } else if (args.unitType === 'brick-15nf') {
    const joint = args.jointMm ?? 10;
    const oneBrickVolWithJoint = ((250 + joint) * (120 + joint) * (88 + joint)) / 1e9;
    unitsPerM3 = 1 / oneBrickVolWithJoint;
    const netBrickVol = (250 * 120 * 88) / 1e9;
    mortarM3PerM3 = Math.max(0.14, 1 - unitsPerM3 * netBrickVol);
    binderKgPerM3 = mortarM3PerM3 * 1750;
  } else {
    const joint = args.jointMm ?? 10;
    const oneBrickVolWithJoint = ((250 + joint) * (120 + joint) * (138 + joint)) / 1e9;
    unitsPerM3 = 1 / oneBrickVolWithJoint;
    const netBrickVol = (250 * 120 * 138) / 1e9;
    mortarM3PerM3 = Math.max(0.12, 1 - unitsPerM3 * netBrickVol);
    binderKgPerM3 = mortarM3PerM3 * 1750;
  }

  const unitsNetCount = Math.ceil(wallVolumeM3 * unitsPerM3);
  const unitsWithWasteCount = Math.ceil(unitsNetCount * waste);
  const mortarOrGlueM3 = wallVolumeM3 * mortarM3PerM3 * 1.05;
  const mortarOrGlueKg = wallVolumeM3 * binderKgPerM3 * 1.05;
  const bags25KgCount = Math.ceil(mortarOrGlueKg / 25);
  const meshAreaM2 = netAreaM2 * (args.wallThicknessMm >= 200 ? 0.55 : 0.35);

  return {
    netAreaM2,
    wallVolumeM3,
    unitsNetCount,
    unitsWithWasteCount,
    mortarOrGlueKg,
    mortarOrGlueM3,
    bags25KgCount,
    meshAreaM2,
    warnings: [
      'Нормы расхода кладочного материала, клея и раствора ориентировочные; корректируйте по фактическому формату блока/кирпича и паспорту смеси.',
    ],
    steps: [
      { stepTitle: 'Чистая площадь и объём кладки', formula: 'S_ч = S − S_пр;  V = S_ч · δ', result: `${netAreaM2.toFixed(1)} м² / ${wallVolumeM3.toFixed(2)} м³` },
      { stepTitle: 'Потребность в кирпиче / блоках (с запасом)', formula: 'N = ⌈V · n_уд · (1 + k_боя)⌉', result: `${unitsNetCount} шт чисто (${unitsWithWasteCount} шт к заказу)` },
      { stepTitle: 'Расход клея / раствора (+5% потерь)', formula: 'M_см = V · m_уд · 1.05', result: `${mortarOrGlueKg.toFixed(0)} кг (${bags25KgCount} мешк. по 25 кг / ${mortarOrGlueM3.toFixed(2)} м³)` },
    ],
  };
}

// 3. Компоненты бетонной смеси, ПМД, проволока и фиксаторы
export interface ConcreteConsumablesResult {
  cementKg: number;
  sandKg: number;
  gravelKg: number;
  waterLiters: number;
  antiFreezeAdditiveKg: number;
  bindingWireKg: number;
  rebarChairsCount: number;
  steps: CalculationStep[];
  warnings: string[];
}

const CONCRETE_CEMENT_KG_M3: Record<ConcreteClassId, number> = {
  B15: 255,
  B20: 300,
  B25: 345,
  B30: 390,
  B35: 430,
  B40: 470,
};

export function calculateConcreteAndRebarConsumables(args: {
  concreteClass: ConcreteClassId;
  volumeM3: number;
  rebarTons: number;
  reinforcedAreaM2: number;
  antiFreezePctOfCement?: number;
  wireKgPerTon?: number;
  chairsPerM2?: number;
}): ConcreteConsumablesResult {
  pos(args.volumeM3, 'Объём бетона V, м³');
  nonNeg(args.rebarTons, 'Масса арматуры, т');
  nonNeg(args.reinforcedAreaM2, 'Площадь армирования, м²');
  const pmdPct = Math.max(0, args.antiFreezePctOfCement ?? 0);
  const wirePerT = Math.max(5, args.wireKgPerTon ?? 12.5);
  const chairsPerM2 = Math.max(1, args.chairsPerM2 ?? 5);

  const cPerM3 = CONCRETE_CEMENT_KG_M3[args.concreteClass];
  const cementKg = cPerM3 * args.volumeM3;
  const sandKg = 760 * args.volumeM3;
  const gravelKg = 1090 * args.volumeM3;
  const waterLiters = 175 * args.volumeM3;
  const antiFreezeAdditiveKg = (cementKg * pmdPct) / 100;
  const bindingWireKg = args.rebarTons * wirePerT;
  const rebarChairsCount = Math.ceil(args.reinforcedAreaM2 * chairsPerM2);

  return {
    cementKg,
    sandKg,
    gravelKg,
    waterLiters,
    antiFreezeAdditiveKg,
    bindingWireKg,
    rebarChairsCount,
    warnings: [
      'Компоненты бетона (цемент/песок/щебень) приведены справочно для ориентировочной оценки; заводскую рецептуру задаёт БСУ/РБУ.',
    ],
    steps: [
      { stepTitle: `Ориент. расход на ${args.volumeM3} м³ бетона ${args.concreteClass}`, formula: 'Цемент + Песок + Щебень + Вода', result: `Ц=${cementKg.toFixed(0)} кг, П=${sandKg.toFixed(0)} кг, Щ=${gravelKg.toFixed(0)} кг, В=${waterLiters.toFixed(0)} л` },
      { stepTitle: 'Противоморозная добавка (ПМД)', formula: 'M_ПМД = M_цем · % / 100', result: `${antiFreezeAdditiveKg.toFixed(1)} кг` },
      { stepTitle: 'Вязальная проволока и фиксаторы защитного слоя', formula: 'М_пров = М_арм · норма;  N_фик = S · норма', result: `Проволока ${bindingWireKg.toFixed(1)} кг; фиксаторы ${rebarChairsCount} шт` },
    ],
  };
}

// 4. Зимний электропрогрев бетона проводом ПНСВ-1.2
export interface WinterWireHeatingResult {
  totalPowerKW: number;
  ktptoLoadKVA: number;
  transformersNeeded: number;
  loopLengthM: number;
  loopPowerW: number;
  loopCurrentA: number;
  wireSpecificPowerWPerM: number;
  loopsCount: number;
  totalPnsvWireM: number;
  /** Расчётная температура наружного воздуха t_н, °C (справочно для ТТК зимнего бетонирования). */
  outdoorTempC?: number;
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateWinterWireHeatingPnsv(args: {
  concreteVolumeM3: number;
  specificPowerWPerM3: number;
  stepVoltageV: 55 | 65 | 75 | 85 | 95;
  targetHeatPerMeterW?: number;
  pnsvResistanceOhmPerM?: number;
  outdoorTempC?: number;
}): WinterWireHeatingResult {
  pos(args.concreteVolumeM3, 'Объём бетонирования, м³');
  pos(args.specificPowerWPerM3, 'Удельная мощность прогрева, Вт/м³');
  const targetQ = Math.min(45, Math.max(15, args.targetHeatPerMeterW ?? 32));
  const rPerM = Math.max(0.08, args.pnsvResistanceOhmPerM ?? 0.15);
  const outdoorTempC = args.outdoorTempC !== undefined && Number.isFinite(args.outdoorTempC)
    ? args.outdoorTempC
    : undefined;

  const totalPowerKW = (args.concreteVolumeM3 * args.specificPowerWPerM3) / 1000;
  const ktptoLoadKVA = totalPowerKW / 0.92;
  const transformersNeeded = Math.ceil(ktptoLoadKVA / 80);

  // q = I^2 * R_0 = (U / (R_0 * L))^2 * R_0 = U^2 / (R_0 * L^2) => L = U / sqrt(R_0 * q)
  const loopLengthM = args.stepVoltageV / Math.sqrt(rPerM * targetQ);
  const loopCurrentA = args.stepVoltageV / (rPerM * loopLengthM);
  const loopPowerW = loopCurrentA * args.stepVoltageV;
  const wireSpecificPowerWPerM = loopPowerW / loopLengthM;
  const loopsCount = Math.max(1, Math.ceil((totalPowerKW * 1000) / loopPowerW));
  const totalPnsvWireM = loopsCount * loopLengthM * 1.05; // +5% на технологический запас

  const warnings: string[] = [
    'Подбор петель ПНСВ-1.2 носит оценочный характер; длину нити и схему подключения к КТПТО-80 проверяйте в технологической карте зимнего бетонирования.',
  ];
  if (wireSpecificPowerWPerM > 36) {
    warnings.push(`Удельная мощность на 1 м провода (${wireSpecificPowerWPerM.toFixed(1)} Вт/м) превышает 36 Вт/м: возможен перегрев изоляции ПНСВ.`);
  }
  if (loopCurrentA > 16) {
    warnings.push(`Расчётный ток петли (${loopCurrentA.toFixed(1)} А) выше типичных 14–16 А для ПНСВ-1.2: увеличьте длину петли или снизьте ступень напряжения.`);
  }
  if (outdoorTempC !== undefined && outdoorTempC <= -30) {
    warnings.push(`Расчётная температура наружного воздуха ${outdoorTempC.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} °C: проверьте утепление опалубки, температуру бетонной смеси и выдерживание по ТТК (СП 70.13330).`);
  }

  return {
    totalPowerKW,
    ktptoLoadKVA,
    transformersNeeded,
    loopLengthM,
    loopPowerW,
    loopCurrentA,
    wireSpecificPowerWPerM,
    loopsCount,
    totalPnsvWireM,
    outdoorTempC,
    warnings,
    steps: [
      ...(outdoorTempC !== undefined ? [{
        stepTitle: 'Расчётная температура наружного воздуха',
        formula: 't_н — наиболее холодная пятидневка обеспеченностью 0,92 (СП 131.13330.2025)',
        result: `${outdoorTempC.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} °C (справочно для технологической карты зимнего бетонирования)`,
        clauseRef: 'СП 131.13330.2025, табл. 5.1',
      }] : []),
      { stepTitle: 'Требуемая тепловая мощность и КТПТО-80', formula: 'P = V · P_уд / 1000', result: `${totalPowerKW.toFixed(1)} кВт (~${ktptoLoadKVA.toFixed(1)} кВА, КТПТО-80: ${transformersNeeded} шт)` },
      { stepTitle: 'Оптимальная длина петли ПНСВ-1.2 на ступени ' + args.stepVoltageV + ' В', formula: 'L_пет = U / √(r₀ · q_уд)', result: `${loopLengthM.toFixed(1)} м (ток I = ${loopCurrentA.toFixed(1)} А, q = ${wireSpecificPowerWPerM.toFixed(1)} Вт/м)` },
      { stepTitle: 'Количество петель и общий метраж провода ПНСВ', formula: 'n = ⌈P / P_пет⌉;  L_общ = 1.05 · n · L_пет', result: `${loopsCount} петель → ${totalPnsvWireM.toFixed(0)} м провода` },
    ],
  };
}

// 5. Полевой калькулятор нивелировки (ГИ, отсчёт по рейке, отклонение по СП 70)
export interface LevelingElevationResult {
  instrumentHorizonM: number;
  actualElevationM: number;
  deviationMm: number;
  passesTolerance: boolean;
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateLevelingElevation(args: {
  benchmarkElevationM: number;
  backsightMm: number;
  foresightMm: number;
  designElevationM: number;
  allowedDeviationMm: number;
}): LevelingElevationResult {
  if (![args.benchmarkElevationM, args.backsightMm, args.foresightMm, args.designElevationM].every(Number.isFinite)) {
    throw new RangeError('Отметки и отсчёты по рейке должны быть конечными числами.');
  }
  pos(args.allowedDeviationMm, 'Допуск по СП 70, мм');

  const instrumentHorizonM = args.benchmarkElevationM + args.backsightMm / 1000;
  const actualElevationM = instrumentHorizonM - args.foresightMm / 1000;
  const deviationMm = (actualElevationM - args.designElevationM) * 1000;
  const passesTolerance = Math.abs(deviationMm) <= args.allowedDeviationMm;

  return {
    instrumentHorizonM,
    actualElevationM,
    deviationMm,
    passesTolerance,
    warnings: passesTolerance ? [] : [`Отклонение ${deviationMm > 0 ? '+' : ''}${deviationMm.toFixed(1)} мм превышает допуск ±${args.allowedDeviationMm} мм (СП 70.13330).`],
    steps: [
      { stepTitle: 'Горизонт инструмента (ГИ)', formula: 'ГИ = H_реп + a / 1000', result: `${instrumentHorizonM.toFixed(4)} м` },
      { stepTitle: 'Фактическая отметка конструкции', formula: 'H_факт = ГИ − b / 1000', result: `${actualElevationM.toFixed(4)} м` },
      { stepTitle: 'Отклонение от проекта Δh', formula: 'Δh = (H_факт − H_пр) · 1000', result: `${deviationMm > 0 ? '+' : ''}${deviationMm.toFixed(1)} мм (${passesTolerance ? 'в допуске' : 'вне допуска'})` },
    ],
  };
}

// 6. Отделка и стяжка полов с выводом спецификации для ВОР / ПТО
export type FinishingSystemKind =
  | 'plaster-gypsum'
  | 'plaster-cement'
  | 'screed-cps'
  | 'screed-self-level'
  | 'tile-cladding'
  | 'putty-paint';

export interface FinishingNormsVorResult {
  netAreaM2: number;
  dryMixOrAdhesiveKg: number;
  bags25KgCount: number;
  primerKg: number;
  extraMaterialSummary: string;
  vorItems: MaterialVorDraftItem[];
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateFinishingAndScreedNorms(args: {
  system: FinishingSystemKind;
  grossAreaM2: number;
  openingsAreaM2?: number;
  thicknessMm: number;
  /** Расход смеси на 1 м² при 10 мм (для штукатурки/стяжки) или на 1 м² (для плиточного клея/шпаклёвки). */
  customRateKgPerM2?: number;
  perimeterOrEdgeM?: number;
  wastePercent?: number;
}): FinishingNormsVorResult {
  pos(args.grossAreaM2, 'Общая площадь отделки, м²');
  const open = Math.max(0, args.openingsAreaM2 ?? 0);
  const netAreaM2 = args.grossAreaM2 - open;
  if (netAreaM2 <= 0) throw new RangeError('Площадь вычетов/проёмов превышает площадь отделки.');
  pos(args.thicknessMm, 'Толщина слоя / калибр гребёнки, мм');
  const perimM = Math.max(0, args.perimeterOrEdgeM ?? 0);
  const waste = 1 + Math.max(0, args.wastePercent ?? 5) / 100;

  let baseRatePer10MmOrUnit = 9.0;
  let layerLabel = 'Штукатурка гипсовая';
  let isPer10Mm = true;
  if (args.system === 'plaster-cement') { baseRatePer10MmOrUnit = 18.0; layerLabel = 'Штукатурка цементно-песчаная'; }
  else if (args.system === 'screed-cps') { baseRatePer10MmOrUnit = 19.5; layerLabel = 'Стяжка пола ЦПС М150–М200'; }
  else if (args.system === 'screed-self-level') { baseRatePer10MmOrUnit = 16.0; layerLabel = 'Наливной пол самовыравнивающийся'; }
  else if (args.system === 'tile-cladding') { baseRatePer10MmOrUnit = 4.5; layerLabel = 'Клей плиточный (облицовка)'; isPer10Mm = false; }
  else if (args.system === 'putty-paint') { baseRatePer10MmOrUnit = 1.6; layerLabel = 'Шпаклёвка финишная'; isPer10Mm = false; }

  const userRate = args.customRateKgPerM2 && args.customRateKgPerM2 > 0 ? args.customRateKgPerM2 : baseRatePer10MmOrUnit;
  const consumptionPerM2 = isPer10Mm ? userRate * (args.thicknessMm / 10) : userRate;
  const dryMixOrAdhesiveKg = netAreaM2 * consumptionPerM2 * waste;
  const bags25KgCount = Math.ceil(dryMixOrAdhesiveKg / 25);
  const primerKg = netAreaM2 * (args.system === 'putty-paint' ? 0.25 : 0.16) * 1.05;

  const vorItems: MaterialVorDraftItem[] = [
    {
      code: 'ОТД-РАБ',
      name: `${layerLabel} (δ=${args.thicknessMm} мм, по площади)`,
      unitLabel: 'м²',
      plannedQuantity: Number(netAreaM2.toFixed(2)),
      normativeMaterialQty: Number(netAreaM2.toFixed(2)),
      note: `Чистая площадь (${args.grossAreaM2} − ${open} м²)`,
    },
    {
      code: 'ОТД-СМ',
      name: `${layerLabel}: сухая смесь / клей (${userRate} кг/м²${isPer10Mm ? ' на 10 мм' : ''})`,
      unitLabel: 'кг',
      plannedQuantity: Number(dryMixOrAdhesiveKg.toFixed(1)),
      normativeMaterialQty: Number(dryMixOrAdhesiveKg.toFixed(1)),
      note: `~${bags25KgCount} мешков по 25 кг (запас ${((waste - 1) * 100).toFixed(0)}%)`,
    },
    {
      code: 'ОТД-ГР',
      name: 'Грунтовка глубокого проникновения',
      unitLabel: 'кг',
      plannedQuantity: Number(primerKg.toFixed(1)),
      normativeMaterialQty: Number(primerKg.toFixed(1)),
      note: 'Предварительное грунтование основания',
    },
  ];

  let extraMaterialSummary = `Грунтовка ${primerKg.toFixed(1)} кг`;
  if (args.system === 'plaster-gypsum' || args.system === 'plaster-cement') {
    const beaconsM = perimM > 0 ? perimM : netAreaM2 * 0.9; // ~1.1 м шаг
    const beaconsPcs = Math.ceil(beaconsM / 3);
    vorItems.push({
      code: 'ОТД-МК',
      name: 'Профиль маячковый 3 м (оцинкованный)',
      unitLabel: 'шт',
      plannedQuantity: beaconsPcs,
      normativeMaterialQty: beaconsPcs,
      note: `Ориентир ${beaconsM.toFixed(1)} п.м. по длине маяков`,
    });
    extraMaterialSummary += ` · Маяки ${beaconsPcs} шт (3 м)`;
  } else if (args.system === 'screed-cps' || args.system === 'screed-self-level') {
    const tapeM = perimM > 0 ? perimM * 1.05 : Math.sqrt(netAreaM2) * 4.2;
    vorItems.push({
      code: 'ОТД-ДЛ',
      name: 'Лента демпферная кромочная по периметру стяжки',
      unitLabel: 'м',
      plannedQuantity: Number(tapeM.toFixed(1)),
      normativeMaterialQty: Number(tapeM.toFixed(1)),
      note: 'Компенсационный шов вдоль стен и колонн',
    });
    if (args.system === 'screed-cps') {
      const filmM2 = Number((netAreaM2 * 1.15).toFixed(1));
      vorItems.push({
        code: 'ОТД-ПЛ',
        name: 'Плёнка ПЭ 150–200 мкм разделительная под стяжку',
        unitLabel: 'м²',
        plannedQuantity: filmM2,
        normativeMaterialQty: filmM2,
        note: 'С нахлёстом 150 мм и заводом на стены',
      });
    }
    extraMaterialSummary += ` · Демпферная лента ${tapeM.toFixed(1)} м`;
  } else if (args.system === 'tile-cladding') {
    const groutKg = Number((netAreaM2 * 0.45 * 1.05).toFixed(1));
    vorItems.push({
      code: 'ОТД-ЗТ',
      name: 'Затирка межплиточных швов',
      unitLabel: 'кг',
      plannedQuantity: groutKg,
      normativeMaterialQty: groutKg,
      note: 'Справочно 0.45 кг/м² (уточнить по формату плитки и ширине шва)',
    });
    extraMaterialSummary += ` · Затирка ${groutKg} кг`;
  } else if (args.system === 'putty-paint') {
    const paintKg = Number((netAreaM2 * 0.28 * 1.05).toFixed(1));
    vorItems.push({
      code: 'ОТД-КР',
      name: 'Краска водоэмульсионная (в 2 слоя)',
      unitLabel: 'кг',
      plannedQuantity: paintKg,
      normativeMaterialQty: paintKg,
      note: 'Ориентировочный расход 0.28 кг/м² за 2 прохода (+5%)',
    });
    extraMaterialSummary += ` · Краска ${paintKg} кг`;
  }

  return {
    netAreaM2,
    dryMixOrAdhesiveKg,
    bags25KgCount,
    primerKg,
    extraMaterialSummary,
    vorItems,
    warnings: [
      'Нормы расхода отделочных смесей зависят от неровности основания, впитываемости и паспорта производителя; проверьте пробным замесом на участке.',
    ],
    steps: [
      { stepTitle: 'Чистая площадь отделки', formula: 'S_ч = S_общ − S_пр', result: `${netAreaM2.toFixed(2)} м²` },
      { stepTitle: `Расход ${layerLabel}`, formula: isPer10Mm ? 'M = S_ч · (q_10 · δ/10) · k_зап' : 'M = S_ч · q · k_зап', result: `${dryMixOrAdhesiveKg.toFixed(1)} кг (${bags25KgCount} мешк. по 25 кг)` },
      { stepTitle: 'Комплектующие (грунт, маяки/лента/затирка)', formula: 'По площади S_ч и периметру', result: extraMaterialSummary },
    ],
  };
}

// 7. Гидроизоляция (обмазочная, мастичная, наплавляемая) с выводом спецификации для ВОР / ПТО
export type WaterproofingKind = 'cement-2k' | 'bitumen-mastic' | 'roll-1layer' | 'roll-2layers';

export interface WaterproofingNormsVorResult {
  areaM2: number;
  mainMaterialQty: number;
  mainMaterialUnit: 'кг' | 'м²';
  primerKg: number;
  jointTapeM: number;
  rolls10M2Count: number | null;
  vorItems: MaterialVorDraftItem[];
  steps: CalculationStep[];
  warnings: string[];
}

export function calculateWaterproofingNorms(args: {
  kind: WaterproofingKind;
  areaM2: number;
  jointPerimeterM: number;
  customMainRate?: number;
  customPrimerRateKgPerM2?: number;
  wastePercent?: number;
}): WaterproofingNormsVorResult {
  pos(args.areaM2, 'Площадь гидроизоляции, м²');
  nonNeg(args.jointPerimeterM, 'Протяжённость углов/примыканий, м');
  const waste = 1 + Math.max(0, args.wastePercent ?? 5) / 100;
  const primerRate = args.customPrimerRateKgPerM2 && args.customPrimerRateKgPerM2 >= 0 ? args.customPrimerRateKgPerM2 : (args.kind === 'cement-2k' ? 0.16 : 0.35);
  const primerKg = args.areaM2 * primerRate * 1.05;
  const jointTapeM = args.jointPerimeterM * 1.10;

  let mainMaterialQty = 0;
  let mainMaterialUnit: 'кг' | 'м²' = 'кг';
  let rolls10M2Count: number | null = null;
  let title = 'Обмазочная 2К цементно-полимерная ГИ (2 слоя)';

  if (args.kind === 'cement-2k' || args.kind === 'bitumen-mastic') {
    const defRate = args.kind === 'cement-2k' ? 3.2 : 2.6;
    if (args.kind === 'bitumen-mastic') title = 'Мастика битумно-полимерная (2 слоя)';
    const rate = args.customMainRate && args.customMainRate > 0 ? args.customMainRate : defRate;
    mainMaterialQty = args.areaM2 * rate * waste;
    mainMaterialUnit = 'кг';
  } else {
    const layers = args.kind === 'roll-2layers' ? 2 : 1;
    title = `Наплавляемая рулонная ГИ (${layers} ${layers === 1 ? 'слой' : 'слоя'})`;
    const overlap = args.customMainRate && args.customMainRate > 0 ? args.customMainRate : 1.15;
    mainMaterialQty = args.areaM2 * layers * overlap * (1 + Math.max(0, args.wastePercent ?? 2) / 100);
    mainMaterialUnit = 'м²';
    rolls10M2Count = Math.ceil(mainMaterialQty / 10);
  }

  const vorItems: MaterialVorDraftItem[] = [
    {
      code: 'ГИ-РАБ',
      name: `Устройство: ${title}`,
      unitLabel: 'м²',
      plannedQuantity: Number(args.areaM2.toFixed(2)),
      normativeMaterialQty: Number(args.areaM2.toFixed(2)),
      note: 'Площадь по проекту с примыканиями',
    },
    {
      code: 'ГИ-МАТ',
      name: mainMaterialUnit === 'м²'
        ? `${title}: рулонный материал${rolls10M2Count ? ` (~${rolls10M2Count} рул. по 10 м²)` : ''}`
        : `${title}: гидроизоляционный состав`,
      unitLabel: mainMaterialUnit,
      plannedQuantity: Number(mainMaterialQty.toFixed(2)),
      normativeMaterialQty: Number(mainMaterialQty.toFixed(2)),
      note: mainMaterialUnit === 'м²' ? 'Учтены нахлёсты полотнищ и подрезка' : 'За 2 прохода с учётом потерь',
    },
  ];
  if (primerKg > 0) {
    vorItems.push({
      code: 'ГИ-ПР',
      name: args.kind === 'cement-2k' ? 'Грунтовка под обмазочную ГИ' : 'Праймер битумный под гидроизоляцию',
      unitLabel: 'кг',
      plannedQuantity: Number(primerKg.toFixed(1)),
      normativeMaterialQty: Number(primerKg.toFixed(1)),
      note: `Расход ${primerRate} кг/м² (+5%)`,
    });
  }
  if (jointTapeM > 0) {
    vorItems.push({
      code: 'ГИ-ЛНТ',
      name: 'Гидроизоляционная лента в углы и примыкания',
      unitLabel: 'м',
      plannedQuantity: Number(jointTapeM.toFixed(1)),
      normativeMaterialQty: Number(jointTapeM.toFixed(1)),
      note: `По длине примыканий ${args.jointPerimeterM} м (+10% нахлёст)`,
    });
  }

  return {
    areaM2: args.areaM2,
    mainMaterialQty,
    mainMaterialUnit,
    primerKg,
    jointTapeM,
    rolls10M2Count,
    vorItems,
    warnings: [
      'Толщину мокрого/сухого слоя ГИ и расход праймера контролируйте по технологической карте производителя; рулонные нахлёсты (80–100 мм) фиксируются в АОСР.',
    ],
    steps: [
      { stepTitle: `Основной материал (${title})`, formula: mainMaterialUnit === 'м²' ? 'S_рул = S · слои · k_нахл' : 'M_ГИ = S · q · k_зап', result: `${mainMaterialQty.toFixed(2)} ${mainMaterialUnit}${rolls10M2Count ? ` (${rolls10M2Count} рул. 10 м²)` : ''}` },
      { stepTitle: 'Праймер / грунтовка и лента по швам', formula: 'M_пр = S · q_пр · 1.05;  L_лнт = 1.1 · L_прим', result: `Праймер ${primerKg.toFixed(1)} кг; лента ${jointTapeM.toFixed(1)} м` },
    ],
  };
}

// 8. Огнезащита и антикоррозия металлоконструкций (ПТМ, площадь окраски по тоннажу/сортаменту, ВОР)
export type FireResistanceRating = 'R15' | 'R30' | 'R45' | 'R60' | 'R90';

export interface SteelProtectionVorResult {
  reducedThicknessMm: number;
  specificSurfaceM2PerTon: number;
  paintAreaM2: number;
  primerTheoreticalKgPerM2: number;
  primerOrderKg: number;
  firePaintRateKgPerM2: number;
  firePaintOrderKg: number;
  vorItems: MaterialVorDraftItem[];
  steps: CalculationStep[];
  warnings: string[];
}

export function estimateSteelProfileHeatedPerimeterCm(profile: SteelIBeamProfile): number {
  const family = profile.family ?? 'i-beam';
  if (family === 'tube' || family === 'angle') {
    return (2 * (profile.hMm + profile.bMm)) / 10;
  }
  if (family === 'channel') {
    return (2 * profile.hMm + 3.8 * profile.bMm) / 10;
  }
  // i-beam 4-sided heating approximation
  return (2 * profile.hMm + 3.6 * profile.bMm) / 10;
}

export function calculateSteelProtectionAndFireNorms(args: {
  areaCm2: number;
  heatedPerimeterCm: number;
  steelMassTons: number;
  /** Если задано (>0), используется вместо расчёта площади из тоннажа. */
  explicitAreaM2?: number | null;
  fireRating: FireResistanceRating;
  primerDftMicrons: number;
  primerVolumeSolidsPct?: number;
  primerDensityKgL?: number;
  /** Расход огнезащитной краски, кг/м² (если пусто — ориентир по ПТМ и R). */
  customFireRateKgPerM2?: number | null;
  sprayLossPercent?: number;
  profileLabel?: string;
}): SteelProtectionVorResult {
  pos(args.areaCm2, 'Площадь сечения профиля A, см²');
  pos(args.heatedPerimeterCm, 'Периметр обогрева P_обогр, см');
  pos(args.steelMassTons, 'Масса металлоконструкций M_МК, т');
  nonNeg(args.primerDftMicrons, 'Толщина сухого слоя грунта (ТСП), мкм');

  // ПТМ: t_пр = 10 * A(см2) / P(см) (мм)
  const reducedThicknessMm = (10 * args.areaCm2) / args.heatedPerimeterCm;
  // Удельная поверхность на 1 тонну МК: S_1т = (P_м * 1000) / (7850 * A_м2) = (P_см * 0.01 * 1000) / (7850 * A_см2 * 1e-4) = 1273.885 * P_см / A_см2 (м²/т)
  // Или просто 1000 / (t_пр * 7.85) = 127.3885 / t_пр (м²/т)!
  const specificSurfaceM2PerTon = 1000 / (reducedThicknessMm * 7.85);
  const paintAreaM2 = args.explicitAreaM2 && args.explicitAreaM2 > 0
    ? args.explicitAreaM2
    : args.steelMassTons * specificSurfaceM2PerTon;

  const lossFactor = 1 + Math.max(0, args.sprayLossPercent ?? 18) / 100;
  const vsPct = Math.min(100, Math.max(20, args.primerVolumeSolidsPct ?? 55));
  const rhoKgL = Math.max(0.9, args.primerDensityKgL ?? 1.35);

  // Теоретический расход (кг/м²) = (ТСП мкм / (10 * VS%)) * плотность (кг/л)
  // Проверка: 100 мкм при VS=50% => мокрый слой 200 мкм = 0.2 л/м² => при ρ=1.35 => 0.27 кг/м²!
  // Формула: (100 / (10 * 50)) * 1.35 = 0.2 * 1.35 = 0.27 кг/м². Точно!
  const primerTheoreticalKgPerM2 = (args.primerDftMicrons / (10 * vsPct)) * rhoKgL;
  const primerOrderKg = paintAreaM2 * primerTheoreticalKgPerM2 * lossFactor;

  // Ориентировочная оценка расхода вспучивающейся огнезащитной краски (кг/м²) по R и ПТМ
  const rMultiplier: Record<FireResistanceRating, number> = {
    R15: 0.75,
    R30: 1.15,
    R45: 1.75,
    R60: 2.65,
    R90: 4.10,
  };
  const ptmFactor = reducedThicknessMm < 3.4 ? 1.45 : reducedThicknessMm < 5.0 ? 1.12 : reducedThicknessMm < 8.0 ? 0.90 : 0.72;
  const estimatedFireRate = Number((rMultiplier[args.fireRating] * ptmFactor).toFixed(2));
  const firePaintRateKgPerM2 = args.customFireRateKgPerM2 && args.customFireRateKgPerM2 > 0
    ? args.customFireRateKgPerM2
    : estimatedFireRate;
  const firePaintOrderKg = paintAreaM2 * firePaintRateKgPerM2 * lossFactor;

  const labelSuffix = args.profileLabel ? ` (${args.profileLabel}, t_пр=${reducedThicknessMm.toFixed(2)} мм)` : ` (t_пр=${reducedThicknessMm.toFixed(2)} мм)`;
  const vorItems: MaterialVorDraftItem[] = [
    {
      code: 'МК-ОКР',
      name: `Антикоррозионная и огнезащитная подготовка МК${labelSuffix}`,
      unitLabel: 'м²',
      plannedQuantity: Number(paintAreaM2.toFixed(2)),
      normativeMaterialQty: Number(paintAreaM2.toFixed(2)),
      note: `Масса МК ${args.steelMassTons} т; уд. площадь ${specificSurfaceM2PerTon.toFixed(1)} м²/т`,
    },
    {
      code: 'МК-ГР',
      name: `Грунт антикоррозионный (ТСП ${args.primerDftMicrons} мкм, VS=${vsPct}%)`,
      unitLabel: 'кг',
      plannedQuantity: Number(primerOrderKg.toFixed(1)),
      normativeMaterialQty: Number(primerOrderKg.toFixed(1)),
      note: `Теор. ${primerTheoreticalKgPerM2.toFixed(3)} кг/м² + потери ${((lossFactor - 1) * 100).toFixed(0)}%`,
    },
    {
      code: 'МК-ОГН',
      name: `Огнезащитное покрытие МК ${args.fireRating}${labelSuffix}`,
      unitLabel: 'кг',
      plannedQuantity: Number(firePaintOrderKg.toFixed(1)),
      normativeMaterialQty: Number(firePaintOrderKg.toFixed(1)),
      note: `Расход ${firePaintRateKgPerM2.toFixed(2)} кг/м² + потери ${((lossFactor - 1) * 100).toFixed(0)}% (сверить с сертификатом ССПБ!)`,
    },
  ];

  const warnings: string[] = [
    'ОБЯЗАТЕЛЬНО: ориентировочный расход огнезащитной краски должен быть заменён точным значением из таблицы сертификата пожарной безопасности (ТСП по вашей ПТМ t_пр) конкретного производителя.',
  ];
  if (reducedThicknessMm < 3.4 && (args.fireRating === 'R45' || args.fireRating === 'R60' || args.fireRating === 'R90')) {
    warnings.push(`Приведённая толщина металла t_пр = ${reducedThicknessMm.toFixed(2)} мм < 3.4 мм: многие тонкослойные составы не сертифицированы для ${args.fireRating} — проверьте конструктивную огнезащиту по СП 2.13130.`);
  }

  return {
    reducedThicknessMm,
    specificSurfaceM2PerTon,
    paintAreaM2,
    primerTheoreticalKgPerM2,
    primerOrderKg,
    firePaintRateKgPerM2,
    firePaintOrderKg,
    vorItems,
    warnings,
    steps: [
      { stepTitle: 'Приведённая толщина металла (ПТМ) и площадь на 1 т', formula: 't_пр = 10·A / P_обогр;  S_1т = 1000 / (7.85·t_пр)', result: `t_пр = ${reducedThicknessMm.toFixed(2)} мм · ${specificSurfaceM2PerTon.toFixed(1)} м²/т → S = ${paintAreaM2.toFixed(1)} м²`, clauseRef: 'СП 2.13130 / ВНИИПО' },
      { stepTitle: `Антикоррозионный грунт (ТСП ${args.primerDftMicrons} мкм)`, formula: 'Q_теор = (ТСП / (10·VS%)) · ρ;  M = S · Q · k_пот', result: `${primerOrderKg.toFixed(1)} кг (${primerTheoreticalKgPerM2.toFixed(3)} кг/м² теор.)` },
      { stepTitle: `Огнезащитный состав (${args.fireRating})`, formula: 'M_огн = S · q_огн · k_пот', result: `${firePaintOrderKg.toFixed(1)} кг (${firePaintRateKgPerM2.toFixed(2)} кг/м² без потерь)` },
    ],
  };
}

