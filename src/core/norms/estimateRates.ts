import type { WorkUnitLabel } from '../pto/model';

/**
 * Справочник укрупнённых расценок по видам работ и региональных индексов.
 * Базовый уровень цен — Российская Федерация (без НДС); индексы — справочные,
 * к базовому уровню 1,0. Для сметной документации уточняйте по ФЕР/ТЕР,
 * индексам Минстроя России и проектной смете.
 */

export interface EstimateRateShares {
  materialsPct: number;
  laborPct: number;
  machineryPct: number;
  overheadPct: number;
  profitPct: number;
}

export interface EstimateRateEntry {
  id: string;
  code: string;
  name: string;
  unit: WorkUnitLabel;
  group: string;
  /** Базовая расценка за единицу, руб. (РФ, без НДС). */
  baseRateRub: number;
  /** Укрупнённая структура цены, % (сумма 100). */
  shares: EstimateRateShares;
  /** Ключевые слова для подбора расценки по наименованию работы. */
  keywords: readonly string[];
  note?: string;
}

export interface RegionalIndexEntry {
  id: string;
  subject: string;
  federalDistrict: string;
  /** Индекс изменения сметной стоимости к базовому уровню (РФ = 1,0). */
  index: number;
  note?: string;
}

export interface EstimateCoefficientPreset {
  id: string;
  label: string;
  coefficient: number;
  note: string;
}

export interface EstimatedPriceStructure {
  materialsRub: number;
  laborRub: number;
  machineryRub: number;
  overheadRub: number;
  profitRub: number;
}

export const ESTIMATE_BASE_REGION_ID = 'rf-base';

export const ESTIMATE_SOURCE_NOTE =
  'Укрупнённые расценки и региональные индексы — справочные (базовый уровень цен Российской Федерации, без НДС; '
  + 'индексы — к базовому уровню 1,0). Для сметной документации уточняйте по действующим ФЕР/ТЕР, '
  + 'индексам изменения сметной стоимости Минстроя России и проектной смете.';

export const ESTIMATE_RATE_GROUPS = [
  'Земляные работы',
  'Фундаменты и бетонные работы',
  'Кладка',
  'Кровля и фасад',
  'Отделка',
  'Металлоконструкции',
  'Инженерные сети',
  'Дороги и благоустройство',
  'Прочие работы',
] as const;

const SHARES_EARTH: EstimateRateShares = { materialsPct: 5, laborPct: 15, machineryPct: 65, overheadPct: 10, profitPct: 5 };
const SHARES_CONCRETE: EstimateRateShares = { materialsPct: 55, laborPct: 15, machineryPct: 10, overheadPct: 12, profitPct: 8 };
const SHARES_REBAR: EstimateRateShares = { materialsPct: 65, laborPct: 12, machineryPct: 8, overheadPct: 9, profitPct: 6 };
const SHARES_FORMWORK: EstimateRateShares = { materialsPct: 45, laborPct: 30, machineryPct: 8, overheadPct: 10, profitPct: 7 };
const SHARES_MASONRY: EstimateRateShares = { materialsPct: 45, laborPct: 30, machineryPct: 6, overheadPct: 11, profitPct: 8 };
const SHARES_ROOF: EstimateRateShares = { materialsPct: 55, laborPct: 15, machineryPct: 8, overheadPct: 12, profitPct: 10 };
const SHARES_FINISH: EstimateRateShares = { materialsPct: 45, laborPct: 30, machineryPct: 5, overheadPct: 12, profitPct: 8 };
const SHARES_STEEL: EstimateRateShares = { materialsPct: 60, laborPct: 15, machineryPct: 8, overheadPct: 10, profitPct: 7 };
const SHARES_MEP: EstimateRateShares = { materialsPct: 50, laborPct: 20, machineryPct: 8, overheadPct: 12, profitPct: 10 };
const SHARES_ROAD: EstimateRateShares = { materialsPct: 50, laborPct: 12, machineryPct: 20, overheadPct: 10, profitPct: 8 };
const SHARES_GENERIC: EstimateRateShares = { materialsPct: 45, laborPct: 25, machineryPct: 10, overheadPct: 12, profitPct: 8 };
const SHARES_SURVEY: EstimateRateShares = { materialsPct: 10, laborPct: 55, machineryPct: 10, overheadPct: 15, profitPct: 10 };
const SHARES_DEMO: EstimateRateShares = { materialsPct: 5, laborPct: 35, machineryPct: 35, overheadPct: 15, profitPct: 10 };

function rate(
  id: string,
  code: string,
  name: string,
  unit: WorkUnitLabel,
  group: string,
  baseRateRub: number,
  shares: EstimateRateShares,
  keywords: readonly string[],
  note?: string,
): EstimateRateEntry {
  return { id, code, name, unit, group, baseRateRub, shares, keywords, note };
}

/** Укрупнённые расценки по видам работ (базовый уровень РФ, руб. за единицу, без НДС). */
export const ESTIMATE_RATES: readonly EstimateRateEntry[] = [
  // Земляные работы
  rate('earth-excavation', 'ЗЕМ-01', 'Разработка котлованов и траншей экскаватором', 'м³', 'Земляные работы', 450, SHARES_EARTH,
    ['котлован', 'транше', 'разработка котлована', 'разработка грунта', 'земляное полотно', 'выравнивание площадк', 'разработка грунта котлована ярусами'],
    'С погрузкой и перемещением грунта; крепление и водоотлив — отдельно.'),
  rate('earth-backfill', 'ЗЕМ-02', 'Обратная засыпка с послойным уплотнением', 'м³', 'Земляные работы', 390, SHARES_EARTH,
    ['обратная засыпка', 'засыпка', 'уплотнен'],
    'С послойным уплотнением и геотекстилем при необходимости.'),
  rate('earth-preparation', 'ЗЕМ-03', 'Устройство песчаной или щебёночной подготовки', 'м³', 'Земляные работы', 1300, SHARES_EARTH,
    ['песчан', 'щебеночн', 'подготовк', 'подушк', 'основани'],
    'Песок/щебень и уплотнение; толщина по проекту.'),
  rate('earth-clearing', 'ЗЕМ-05', 'Снятие растительного слоя и планировка площадки', 'м²', 'Земляные работы', 230, SHARES_EARTH,
    ['снятие растительн', 'планировк', 'выравнивание площадк', 'вертикальная планировк']),
  rate('earth-dewatering', 'ЗЕМ-06', 'Водопонижение и устройство иглофильтров', 'шт', 'Земляные работы', 48000, SHARES_EARTH,
    ['водопонижен', 'иглофильтр']),
  rate('earth-sheet-pile', 'ЗЕМ-07', 'Погружение шпунта Ларсена', 'м', 'Земляные работы', 18500, SHARES_EARTH,
    ['шпунт']),

  // Фундаменты и бетонные работы
  rate('concrete-foundation', 'БЕТ-01', 'Бетонирование фундаментов, ростверков и плит основания', 'м³', 'Фундаменты и бетонные работы', 9100, SHARES_CONCRETE,
    ['фундамент', 'ростверк', 'ленточн', 'плиты основания', 'плиты и стен подземн', 'подземной парковк', 'чаши бассейна', 'плиты бассейна']),
  rate('concrete-frame', 'БЕТ-02', 'Бетонирование монолитных стен, колонн и каркаса', 'м³', 'Фундаменты и бетонные работы', 8900, SHARES_CONCRETE,
    ['монолитн', 'каркас', 'колонн', 'стен', 'возведен']),
  rate('concrete-slab', 'БЕТ-03', 'Бетонирование перекрытий и плит', 'м³', 'Фундаменты и бетонные работы', 9200, SHARES_CONCRETE,
    ['перекрыт', 'монолитного перекрыт', 'плиты перекрыт', 'плиты проезда']),
  rate('concrete-rebar', 'БЕТ-04', 'Армирование монолитных конструкций', 'т', 'Фундаменты и бетонные работы', 32000, SHARES_REBAR,
    ['армирован']),
  rate('concrete-formwork', 'БЕТ-05', 'Монтаж опалубки конструкций', 'м²', 'Фундаменты и бетонные работы', 680, SHARES_FORMWORK,
    ['опалубк']),
  rate('concrete-floor', 'БЕТ-06', 'Устройство бетонного пола с упрочнением (топпинг)', 'м²', 'Фундаменты и бетонные работы', 1500, SHARES_CONCRETE,
    ['топпинг', 'бетонные полы', 'бетонный пол', 'бетонного пола', 'плиты пола', 'полы с упрочнен', 'полы с гидроизоляц']),
  rate('concrete-waterproofing', 'БЕТ-07', 'Гидроизоляция и облицовка чаш и поверхностей', 'м²', 'Фундаменты и бетонные работы', 4300, SHARES_FINISH,
    ['гидроизоляц', 'облицовка чаш', 'чаши бассейна']),
  rate('precast-slab', 'ЖБИ-01', 'Монтаж сборных плит перекрытия', 'шт', 'Фундаменты и бетонные работы', 14600, SHARES_CONCRETE,
    ['сборн', 'плит перекрыт', 'плиты перекрыт']),
  rate('precast-blocks', 'ЖБИ-02', 'Монтаж фундаментных блоков, лестничных маршей и площадок', 'шт', 'Фундаменты и бетонные работы', 23000, SHARES_CONCRETE,
    ['фбс', 'фундаментных блок', 'лестничн', 'марш']),

  // Кладка
  rate('masonry-aerated', 'КЛД-01', 'Кладка стен из газобетонных блоков', 'м³', 'Кладка', 2650, SHARES_MASONRY,
    ['газобетон', 'блок']),
  rate('masonry-brick', 'КЛД-02', 'Кладка стен из кирпича', 'м³', 'Кладка', 4180, SHARES_MASONRY,
    ['кирпич', 'керамическ']),
  rate('masonry-partition', 'КЛД-03', 'Кладка перегородок из блоков', 'м²', 'Кладка', 1250, SHARES_MASONRY,
    ['перегород', 'пеноблок']),
  rate('masonry-barium', 'КЛД-04', 'Устройство защиты из баритовых блоков', 'м²', 'Кладка', 18500, SHARES_MASONRY,
    ['баритов', 'рентген']),

  // Кровля и фасад
  rate('roof-pitched', 'КРВ-01', 'Устройство скатной кровли из металлочерепицы или профлиста', 'м²', 'Кровля и фасад', 2750, SHARES_ROOF,
    ['скатн', 'металлочерепиц', 'стропильн', 'крыш']),
  rate('roof-flat', 'КРВ-02', 'Устройство плоской кровли и мембраны', 'м²', 'Кровля и фасад', 2500, SHARES_ROOF,
    ['плоск', 'мембран', 'кровл', 'покрытия и кровли']),
  rate('roof-insulation', 'КРВ-03', 'Пароизоляция, утепление и покрытие кровли', 'м²', 'Кровля и фасад', 1750, SHARES_ROOF,
    ['пароизоляц', 'утеплен', 'сэндвич-панелей кровл', 'покрытия и сэндвич', 'профлист кровл']),
  rate('roof-demolition', 'КРВ-04', 'Демонтаж кровельного покрытия', 'м²', 'Кровля и фасад', 480, SHARES_DEMO,
    ['демонтаж старого кровельн', 'демонтаж кровельн']),
  rate('facade-ventilated', 'ФАС-01', 'Монтаж навесного фасада и подсистемы', 'м²', 'Кровля и фасад', 2100, SHARES_ROOF,
    ['вентфасад', 'навесн', 'подсистем']),
  rate('facade-plaster', 'ФАС-02', 'Утепление и отделка фасада (СФТК)', 'м²', 'Кровля и фасад', 2200, SHARES_ROOF,
    ['фасад', 'утеплен и отделк']),
  rate('facade-sandwich', 'ФАС-03', 'Монтаж сэндвич-панелей', 'м²', 'Кровля и фасад', 1420, SHARES_ROOF,
    ['сэндвич']),
  rate('facade-profiled', 'ФАС-04', 'Монтаж профлиста и обшивки', 'м²', 'Кровля и фасад', 800, SHARES_ROOF,
    ['профлист']),
  rate('facade-stained', 'ФАС-05', 'Монтаж витражей и панорамного остекления', 'м²', 'Кровля и фасад', 20000, SHARES_ROOF,
    ['витраж', 'панорамн', 'остеклен']),
  rate('facade-walls-windows', 'ФАС-06', 'Монтаж наружных стен и оконных конструкций', 'м²', 'Кровля и фасад', 3850, SHARES_ROOF,
    ['наружных стен', 'наружн стен', 'стен и окон']),
  rate('window-door', 'ОКН-01', 'Монтаж оконных и дверных блоков', 'шт', 'Кровля и фасад', 21000, SHARES_ROOF,
    ['окон', 'двер']),
  rate('gate-dock', 'ОКН-02', 'Монтаж ворот и доковых проёмов', 'шт', 'Кровля и фасад', 185000, SHARES_ROOF,
    ['ворот', 'доков']),

  // Отделка
  rate('finish-general', 'ОТД-01', 'Отделка помещений и ремонт (штукатурка, окраска)', 'м²', 'Отделка', 1650, SHARES_FINISH,
    ['отделк', 'отделочн', 'ремонт помещен', 'штукатур', 'окраск', 'шпакл', 'подвесн', 'обои', 'покрас', 'чистов']),
  rate('finish-floor', 'ОТД-02', 'Стяжка и чистые покрытия пола, тёплый пол', 'м²', 'Отделка', 1850, SHARES_FINISH,
    ['стяжк', 'тепл пол', 'теплого пола', 'теплый пол', 'чист покрыт', 'наливн', 'полы']),
  rate('finish-gkl', 'ОТД-03', 'Устройство ГКЛ-перегородок', 'м²', 'Отделка', 1650, SHARES_FINISH,
    ['гкл', 'гипсокартон']),
  rate('finish-demolition', 'ОТД-04', 'Демонтаж перегородок и отделки', 'м²', 'Отделка', 380, SHARES_DEMO,
    ['демонтаж стар', 'демонтаж перегород', 'демонтаж отделк']),
  rate('finish-tiling', 'ОТД-05', 'Облицовка плиткой и плиточные работы', 'м²', 'Отделка', 4200, SHARES_FINISH,
    ['облицовк', 'плиточн', 'плитк']),

  // Металлоконструкции
  rate('steel-frame', 'МК-01', 'Монтаж стальных колонн, ферм и металлокаркаса', 'т', 'Металлоконструкции', 18500, SHARES_STEEL,
    ['колонн', 'ферм', 'стальн', 'металлокаркас', 'металлоконструкц', 'арок', 'прогонов', 'каркас здания', 'каркас боксов', 'металлическ']),
  rate('steel-beams', 'МК-02', 'Монтаж стальных балок, связей и надстроек', 'т', 'Металлоконструкции', 21000, SHARES_STEEL,
    ['балк', 'связей', 'надстройк']),
  rate('steel-welding', 'МК-03', 'Сварочные работы и антикоррозионная защита МК', 'м²', 'Металлоконструкции', 950, SHARES_STEEL,
    ['сварочн', 'антикоррозион', 'защит мк']),
  rate('steel-crane', 'МК-04', 'Монтаж мостовых кранов и пусконаладка', 'т', 'Металлоконструкции', 92000, SHARES_STEEL,
    ['мостовых кран', 'кран']),
  rate('steel-reinforce', 'МК-05', 'Усиление конструкций металлоконструкциями', 'т', 'Металлоконструкции', 24500, SHARES_STEEL,
    ['усилен']),
  rate('steel-ram', 'МК-06', 'Монтаж распорной системы и креплений котлована', 'т', 'Металлоконструкции', 17500, SHARES_STEEL,
    ['распорн']),

  // Инженерные сети
  rate('mep-internal', 'ИНЖ-01', 'Монтаж внутренних инженерных систем (ОВ, ВК, ЭО)', 'м', 'Инженерные сети', 800, SHARES_MEP,
    ['инженерн', 'водоснабж', 'канализац', 'отоплен', 'внутренн', 'сетей', 'сети', 'вентиляц', 'кондиционирован', 'водоподготовк']),
  rate('mep-pipes', 'ИНЖ-02', 'Прокладка наружных трубопроводов и теплосетей', 'м', 'Инженерные сети', 3200, SHARES_MEP,
    ['теплоснабж', 'наружн', 'трубопровод', 'труб', 'укладка труб', 'замена труб', 'дренаж', 'водоотвод']),
  rate('mep-ducts', 'ИНЖ-03', 'Монтаж воздуховодов и вентиляции', 'м²', 'Инженерные сети', 2300, SHARES_MEP,
    ['воздуховод', 'дымоудал']),
  rate('mep-vent-area', 'ИНЖ-04', 'Монтаж вентиляции и дымоудаления по площади объекта', 'м²', 'Инженерные сети', 480, SHARES_MEP,
    ['вентиляц', 'дымоудал']),
  rate('mep-equipment', 'ИНЖ-05', 'Установка насосов, вентиляторов и оборудования', 'шт', 'Инженерные сети', 160000, SHARES_MEP,
    ['насос', 'вентилятор', 'приточн', 'установк', 'оборудован', 'автоматик']),
  rate('mep-wells', 'ИНЖ-06', 'Монтаж колодцев и камер', 'шт', 'Инженерные сети', 165000, SHARES_MEP,
    ['колодц', 'камер']),
  rate('mep-insulation', 'ИНЖ-07', 'Тепловая изоляция трубопроводов', 'м', 'Инженерные сети', 1850, SHARES_MEP,
    ['изоляц труб', 'тепловая изоляц', 'теплоизоляц']),
  rate('mep-lift', 'ИНЖ-08', 'Монтаж лифтов и пусконаладка', 'шт', 'Инженерные сети', 3000000, SHARES_MEP,
    ['лифт']),
  rate('mep-boiler', 'ИНЖ-09', 'Монтаж блочно-модульной котельной', 'шт', 'Инженерные сети', 4200000, SHARES_MEP,
    ['котельн']),
  rate('mep-ktp', 'ИНЖ-10', 'Монтаж КТП и электрооборудования', 'шт', 'Инженерные сети', 1250000, SHARES_MEP,
    ['ктп', 'трансформатор', 'электрооборудован']),
  rate('mep-poles', 'ИНЖ-11', 'Установка опор освещения и кабельных линий', 'шт', 'Инженерные сети', 155000, SHARES_MEP,
    ['опор освещен', 'освещен', 'опор']),
  rate('mep-cable', 'ИНЖ-12', 'Прокладка кабеля', 'м', 'Инженерные сети', 2850, SHARES_MEP,
    ['кабел']),
  rate('mep-commissioning', 'ИНЖ-13', 'Пусконаладка, испытания и балансировка систем', 'шт', 'Инженерные сети', 150000, SHARES_MEP,
    ['пусконаладк', 'испытани', 'балансировк', 'наладк', 'проверк']),
  rate('mep-fire-alarm', 'ИНЖ-14', 'Монтаж пожарной сигнализации и слаботочных систем', 'шт', 'Инженерные сети', 18500, SHARES_MEP,
    ['пожарн сигнализац', 'слаботоч']),

  // Дороги и благоустройство
  rate('road-asphalt', 'ДРГ-01', 'Укладка асфальтобетонного покрытия', 'м²', 'Дороги и благоустройство', 1120, SHARES_ROAD,
    ['асфальтобетон', 'асфальт']),
  rate('road-base', 'ДРГ-02', 'Устройство щебёночного основания', 'м²', 'Дороги и благоустройство', 740, SHARES_ROAD,
    ['щебеночн', 'основани']),
  rate('road-landscape', 'ДРГ-03', 'Благоустройство, проезды, тротуары и площадки', 'м²', 'Дороги и благоустройство', 1300, SHARES_ROAD,
    ['благоустройств', 'тротуар', 'площадк', 'проезд', 'отмостк', 'резиновое покрытие', 'покрытие детской']),
  rate('road-green', 'ДРГ-04', 'Озеленение, газоны и посадка растений', 'м²', 'Дороги и благоустройство', 420, SHARES_ROAD,
    ['озеленен', 'газон', 'посадка']),
  rate('road-maf', 'ДРГ-05', 'Установка МАФ и игрового оборудования', 'шт', 'Дороги и благоустройство', 145000, SHARES_ROAD,
    ['маф', 'игровог', 'малых архитектурн']),
  rate('road-marking', 'ДРГ-06', 'Дорожная разметка и знаки', 'м²', 'Дороги и благоустройство', 950, SHARES_ROAD,
    ['разметк', 'знак']),
  rate('road-barriers', 'ДРГ-07', 'Установка ограждений, лотков и водоотвода', 'м', 'Дороги и благоустройство', 3500, SHARES_ROAD,
    ['огражден', 'лотк', 'водоотвод', 'водосток', 'дренаж']),
  rate('road-demolition', 'ДРГ-08', 'Демонтаж покрытия и вертикальная планировка', 'м²', 'Дороги и благоустройство', 230, SHARES_DEMO,
    ['демонтаж старого покрыт', 'демонтаж асфальт', 'вертикальная планировк']),
  rate('road-bridge', 'ДРГ-09', 'Устройство плиты проезда, сопряжений и гидроизоляции', 'м²', 'Дороги и благоустройство', 3200, SHARES_ROAD,
    ['плиты проезда', 'мостов', 'сопряжен', 'деформационн']),

  // Прочие работы
  rate('other-survey', 'ПРЧ-01', 'Обследование конструкций и геодезическая съёмка', 'м²', 'Прочие работы', 380, SHARES_SURVEY,
    ['обследован', 'геодезическ', 'съемк', 'съёмк']),
  rate('other-demolition', 'ПРЧ-02', 'Демонтаж конструкций и покрытий', 'м²', 'Прочие работы', 380, SHARES_DEMO,
    ['демонтаж']),
  rate('other-m3', 'ПРЧ-03', 'Прочие работы (укрупнённо)', 'м³', 'Прочие работы', 1000, SHARES_GENERIC, [],
    'Применяется, если вид работ не сопоставлен со специализированной расценкой.'),
  rate('other-m2', 'ПРЧ-04', 'Прочие работы (укрупнённо)', 'м²', 'Прочие работы', 850, SHARES_GENERIC, [],
    'Применяется, если вид работ не сопоставлен со специализированной расценкой.'),
  rate('other-m', 'ПРЧ-05', 'Прочие работы (укрупнённо)', 'м', 'Прочие работы', 900, SHARES_GENERIC, [],
    'Применяется, если вид работ не сопоставлен со специализированной расценкой.'),
  rate('other-t', 'ПРЧ-06', 'Прочие работы (укрупнённо)', 'т', 'Прочие работы', 20000, SHARES_GENERIC, [],
    'Применяется, если вид работ не сопоставлен со специализированной расценкой.'),
  rate('other-kg', 'ПРЧ-07', 'Прочие работы (укрупнённо)', 'кг', 'Прочие работы', 300, SHARES_GENERIC, [],
    'Применяется, если вид работ не сопоставлен со специализированной расценкой.'),
  rate('other-pcs', 'ПРЧ-08', 'Прочие работы (укрупнённо)', 'шт', 'Прочие работы', 25000, SHARES_GENERIC, [],
    'Применяется, если вид работ не сопоставлен со специализированной расценкой.'),
];

/** Укрупнённые коэффициенты условий производства работ (справочно). */
export const ESTIMATE_COEFFICIENTS: readonly EstimateCoefficientPreset[] = [
  { id: 'base', label: 'Базовые условия', coefficient: 1, note: 'Обычные условия производства работ.' },
  { id: 'cramped', label: 'Стеснённые условия', coefficient: 1.15, note: 'Действующее производство, стеснённость, ограничение доступа.' },
  { id: 'reconstruction', label: 'Реконструкция / капремонт', coefficient: 1.12, note: 'Работы в эксплуатируемом здании, реконструкция и капитальный ремонт.' },
  { id: 'winter', label: 'Зимнее удорожание', coefficient: 1.06, note: 'Укрупнённая надбавка за производство работ в зимний период.' },
  { id: 'night', label: 'Ночное время', coefficient: 1.1, note: 'Работы в ночную смену и совмещённые смены.' },
  { id: 'high', label: 'Высотные / сложные работы', coefficient: 1.08, note: 'Работы на высоте, в стеснённых или сложных условиях.' },
];

function region(
  id: string,
  subject: string,
  federalDistrict: string,
  index: number,
  note?: string,
): RegionalIndexEntry {
  return { id, subject, federalDistrict, index, note };
}

/** Региональные индексы изменения сметной стоимости к базовому уровню РФ (справочно). */
export const REGIONAL_INDEXES: readonly RegionalIndexEntry[] = [
  region(ESTIMATE_BASE_REGION_ID, 'Российская Федерация (базовый уровень)', 'Российская Федерация', 1.0,
    'Базовый уровень цен; для субъекта выберите соответствующий индекс.'),
  // Центральный федеральный округ
  region('belgorod', 'Белгородская область', 'Центральный федеральный округ', 0.92),
  region('bryansk', 'Брянская область', 'Центральный федеральный округ', 0.9),
  region('vladimir', 'Владимирская область', 'Центральный федеральный округ', 0.93),
  region('voronezh', 'Воронежская область', 'Центральный федеральный округ', 0.94),
  region('ivanovo', 'Ивановская область', 'Центральный федеральный округ', 0.9),
  region('kaluga', 'Калужская область', 'Центральный федеральный округ', 0.95),
  region('kostroma', 'Костромская область', 'Центральный федеральный округ', 0.92),
  region('kursk', 'Курская область', 'Центральный федеральный округ', 0.92),
  region('lipetsk', 'Липецкая область', 'Центральный федеральный округ', 0.93),
  region('moskva-obl', 'Московская область', 'Центральный федеральный округ', 1.12),
  region('moscow', 'Москва', 'Центральный федеральный округ', 1.25),
  region('oryol', 'Орловская область', 'Центральный федеральный округ', 0.91),
  region('ryazan', 'Рязанская область', 'Центральный федеральный округ', 0.93),
  region('smolensk', 'Смоленская область', 'Центральный федеральный округ', 0.92),
  region('tambov', 'Тамбовская область', 'Центральный федеральный округ', 0.91),
  region('tver', 'Тверская область', 'Центральный федеральный округ', 0.94),
  region('tula', 'Тульская область', 'Центральный федеральный округ', 0.94),
  region('yaroslavl', 'Ярославская область', 'Центральный федеральный округ', 0.95),
  // Северо-Западный федеральный округ
  region('karelia', 'Республика Карелия', 'Северо-Западный федеральный округ', 1.05),
  region('komi', 'Республика Коми', 'Северо-Западный федеральный округ', 1.12),
  region('arkhangelsk', 'Архангельская область', 'Северо-Западный федеральный округ', 1.1),
  region('nenets', 'Ненецкий автономный округ', 'Северо-Западный федеральный округ', 1.3),
  region('vologda', 'Вологодская область', 'Северо-Западный федеральный округ', 1.02),
  region('kaliningrad', 'Калининградская область', 'Северо-Западный федеральный округ', 1.02),
  region('leningrad', 'Ленинградская область', 'Северо-Западный федеральный округ', 1.08),
  region('murmansk', 'Мурманская область', 'Северо-Западный федеральный округ', 1.12),
  region('novgorod', 'Новгородская область', 'Северо-Западный федеральный округ', 0.96),
  region('pskov', 'Псковская область', 'Северо-Западный федеральный округ', 0.93),
  region('spb', 'Санкт-Петербург', 'Северо-Западный федеральный округ', 1.18),
  // Южный федеральный округ
  region('adygea', 'Республика Адыгея', 'Южный федеральный округ', 0.93),
  region('kalmykia', 'Республика Калмыкия', 'Южный федеральный округ', 0.95),
  region('krasnodar', 'Краснодарский край', 'Южный федеральный округ', 1.04),
  region('astrakhan', 'Астраханская область', 'Южный федеральный округ', 0.98),
  region('volgograd', 'Волгоградская область', 'Южный федеральный округ', 0.95),
  region('rostov', 'Ростовская область', 'Южный федеральный округ', 0.96),
  region('crimea', 'Республика Крым', 'Южный федеральный округ', 1.08),
  region('sevastopol', 'Севастополь', 'Южный федеральный округ', 1.1),
  // Северо-Кавказский федеральный округ
  region('dagestan', 'Республика Дагестан', 'Северо-Кавказский федеральный округ', 0.95),
  region('ingushetia', 'Республика Ингушетия', 'Северо-Кавказский федеральный округ', 0.94),
  region('kabardino-balkaria', 'Кабардино-Балкарская Республика', 'Северо-Кавказский федеральный округ', 0.94),
  region('karachay-cherkessia', 'Карачаево-Черкесская Республика', 'Северо-Кавказский федеральный округ', 0.93),
  region('north-ossetia', 'Республика Северная Осетия — Алания', 'Северо-Кавказский федеральный округ', 0.93),
  region('chechnya', 'Чеченская Республика', 'Северо-Кавказский федеральный округ', 0.98),
  region('stavropol', 'Ставропольский край', 'Северо-Кавказский федеральный округ', 0.94),
  // Приволжский федеральный округ
  region('bashkortostan', 'Республика Башкортостан', 'Приволжский федеральный округ', 1.0),
  region('mari-el', 'Республика Марий Эл', 'Приволжский федеральный округ', 0.93),
  region('mordovia', 'Республика Мордовия', 'Приволжский федеральный округ', 0.93),
  region('tatarstan', 'Республика Татарстан', 'Приволжский федеральный округ', 1.03),
  region('udmurtia', 'Удмуртская Республика', 'Приволжский федеральный округ', 0.96),
  region('chuvashia', 'Чувашская Республика', 'Приволжский федеральный округ', 0.94),
  region('perm', 'Пермский край', 'Приволжский федеральный округ', 1.02),
  region('kirov', 'Кировская область', 'Приволжский федеральный округ', 0.94),
  region('nizhny-novgorod', 'Нижегородская область', 'Приволжский федеральный округ', 1.0),
  region('orenburg', 'Оренбургская область', 'Приволжский федеральный округ', 0.96),
  region('penza', 'Пензенская область', 'Приволжский федеральный округ', 0.93),
  region('samara', 'Самарская область', 'Приволжский федеральный округ', 0.99),
  region('saratov', 'Саратовская область', 'Приволжский федеральный округ', 0.94),
  region('ulyanovsk', 'Ульяновская область', 'Приволжский федеральный округ', 0.94),
  // Уральский федеральный округ
  region('kurgan', 'Курганская область', 'Уральский федеральный округ', 0.94),
  region('sverdlovsk', 'Свердловская область', 'Уральский федеральный округ', 1.02),
  region('tyumen', 'Тюменская область', 'Уральский федеральный округ', 1.05),
  region('khanty-mansi', 'Ханты-Мансийский автономный округ — Югра', 'Уральский федеральный округ', 1.18),
  region('yamalo-nenets', 'Ямало-Ненецкий автономный округ', 'Уральский федеральный округ', 1.22),
  region('chelyabinsk', 'Челябинская область', 'Уральский федеральный округ', 0.99),
  // Сибирский федеральный округ
  region('altai-rep', 'Республика Алтай', 'Сибирский федеральный округ', 0.96),
  region('tyva', 'Республика Тыва', 'Сибирский федеральный округ', 1.05),
  region('khakassia', 'Республика Хакасия', 'Сибирский федеральный округ', 1.0),
  region('altai-krai', 'Алтайский край', 'Сибирский федеральный округ', 0.96),
  region('krasnoyarsk', 'Красноярский край', 'Сибирский федеральный округ', 1.08),
  region('irkutsk', 'Иркутская область', 'Сибирский федеральный округ', 1.04),
  region('kemerovo', 'Кемеровская область — Кузбасс', 'Сибирский федеральный округ', 0.98),
  region('novosibirsk', 'Новосибирская область', 'Сибирский федеральный округ', 1.0),
  region('omsk', 'Омская область', 'Сибирский федеральный округ', 0.96),
  region('tomsk', 'Томская область', 'Сибирский федеральный округ', 0.99),
  // Дальневосточный федеральный округ
  region('buryatia', 'Республика Бурятия', 'Дальневосточный федеральный округ', 1.04),
  region('sakha', 'Республика Саха (Якутия)', 'Дальневосточный федеральный округ', 1.22),
  region('zabaykalsky', 'Забайкальский край', 'Дальневосточный федеральный округ', 1.05),
  region('kamchatka', 'Камчатский край', 'Дальневосточный федеральный округ', 1.25),
  region('primorsky', 'Приморский край', 'Дальневосточный федеральный округ', 1.08),
  region('khabarovsk', 'Хабаровский край', 'Дальневосточный федеральный округ', 1.1),
  region('amur', 'Амурская область', 'Дальневосточный федеральный округ', 1.06),
  region('magadan', 'Магаданская область', 'Дальневосточный федеральный округ', 1.25),
  region('sakhalin', 'Сахалинская область', 'Дальневосточный федеральный округ', 1.22),
  region('jewish-ao', 'Еврейская автономная область', 'Дальневосточный федеральный округ', 1.04),
  region('chukotka', 'Чукотский автономный округ', 'Дальневосточный федеральный округ', 1.35),
  // Новые территории (справочно)
  region('dnr', 'Донецкая Народная Республика', 'Новые территории', 0.95, 'Справочно; уточняйте по действующим индексам.'),
  region('lnr', 'Луганская Народная Республика', 'Новые территории', 0.93, 'Справочно; уточняйте по действующим индексам.'),
  region('zaporozhye', 'Запорожская область', 'Новые территории', 0.94, 'Справочно; уточняйте по действующим индексам.'),
  region('kherson', 'Херсонская область', 'Новые территории', 0.94, 'Справочно; уточняйте по действующим индексам.'),
];

export function normalizeWorkName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function sanitizeEstimateCoefficient(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 1;
}

export function findRegionalIndex(idOrSubject: string): RegionalIndexEntry {
  const key = idOrSubject.trim().toLowerCase().replace(/ё/g, 'е');
  const found = REGIONAL_INDEXES.find(entry =>
    entry.id.toLowerCase() === key
    || normalizeWorkName(entry.subject) === normalizeWorkName(idOrSubject),
  );
  return found ?? REGIONAL_INDEXES[0];
}

export function searchRegionalIndexes(query: string): RegionalIndexEntry[] {
  const q = normalizeWorkName(query);
  if (!q) return [...REGIONAL_INDEXES];
  return REGIONAL_INDEXES.filter(entry =>
    normalizeWorkName(`${entry.subject} ${entry.federalDistrict} ${entry.id}`).includes(q),
  );
}

export function findEstimateRate(idOrCode: string): EstimateRateEntry | undefined {
  const key = idOrCode.trim().toLowerCase();
  if (!key) return undefined;
  return ESTIMATE_RATES.find(entry => entry.id.toLowerCase() === key || entry.code.toLowerCase() === key);
}

export function searchEstimateRates(query: string, group?: string): EstimateRateEntry[] {
  const q = normalizeWorkName(query);
  return ESTIMATE_RATES.filter(entry => {
    if (group && group !== 'all' && entry.group !== group) return false;
    if (!q) return true;
    const haystack = normalizeWorkName(`${entry.code} ${entry.name} ${entry.group} ${entry.keywords.join(' ')} ${entry.note ?? ''}`);
    return haystack.includes(q);
  });
}

/**
 * Подбирает укрупнённую расценку по наименованию работы и единице измерения.
 * Для неизвестных работ возвращает укрупнённую расценку «Прочие работы» для этой единицы.
 */
export function matchEstimateRate(name: string, unit: WorkUnitLabel): EstimateRateEntry {
  const text = normalizeWorkName(name);
  const candidates = ESTIMATE_RATES.filter(entry => entry.unit === unit);
  let best: { entry: EstimateRateEntry; score: number } | null = null;
  for (const entry of candidates) {
    let score = 0;
    for (const keyword of entry.keywords) {
      const normalized = normalizeWorkName(keyword);
      if (normalized && text.includes(normalized)) {
        score += normalized.length >= 6 ? 2 : 1;
      }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { entry, score };
    }
  }
  if (best) return best.entry;
  return candidates.find(entry => entry.keywords.length === 0)
    ?? candidates[0]
    ?? ESTIMATE_RATES.find(entry => entry.keywords.length === 0)
    ?? ESTIMATE_RATES[0];
}

/** Расценка за единицу с учётом регионального индекса и коэффициента условий работ, руб. */
export function estimateUnitRate(rateEntry: EstimateRateEntry, regionalIndex = 1, coefficient = 1): number {
  const idx = Number.isFinite(regionalIndex) && regionalIndex > 0 ? regionalIndex : 1;
  const coef = sanitizeEstimateCoefficient(coefficient);
  return roundMoney(rateEntry.baseRateRub * idx * coef);
}

/** Структура цены за единицу по статьям затрат, руб. Сумма компонентов равна расценке. */
export function estimateRateStructureAtRate(
  rateEntry: EstimateRateEntry,
  appliedRate: number,
): EstimatedPriceStructure {
  const applied = roundMoney(appliedRate);
  const materialsRub = roundMoney((applied * rateEntry.shares.materialsPct) / 100);
  const laborRub = roundMoney((applied * rateEntry.shares.laborPct) / 100);
  const machineryRub = roundMoney((applied * rateEntry.shares.machineryPct) / 100);
  const overheadRub = roundMoney((applied * rateEntry.shares.overheadPct) / 100);
  const profitRub = roundMoney(applied - materialsRub - laborRub - machineryRub - overheadRub);
  return { materialsRub, laborRub, machineryRub, overheadRub, profitRub };
}

/** Структура цены за единицу с учётом регионального индекса и коэффициента условий работ, руб. */
export function estimateRateStructure(
  rateEntry: EstimateRateEntry,
  regionalIndex = 1,
  coefficient = 1,
): EstimatedPriceStructure {
  return estimateRateStructureAtRate(rateEntry, estimateUnitRate(rateEntry, regionalIndex, coefficient));
}
