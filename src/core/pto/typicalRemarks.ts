import type { FieldInspectionRecord, InspectionKind } from './model';

export type TypicalRemarkCategory =
  | 'concrete'
  | 'rebar'
  | 'masonry'
  | 'steel'
  | 'waterproofing'
  | 'geodesy'
  | 'finishing'
  | 'networks'
  | 'input-control'
  | 'general';

export const TYPICAL_REMARK_CATEGORIES: readonly { id: TypicalRemarkCategory; label: string }[] = [
  { id: 'concrete', label: 'Бетонные работы' },
  { id: 'rebar', label: 'Армирование' },
  { id: 'masonry', label: 'Кладка' },
  { id: 'steel', label: 'Металлоконструкции' },
  { id: 'waterproofing', label: 'Гидроизоляция' },
  { id: 'geodesy', label: 'Геодезия' },
  { id: 'finishing', label: 'Отделка' },
  { id: 'networks', label: 'Инженерные сети' },
  { id: 'input-control', label: 'Входной контроль' },
  { id: 'general', label: 'Общие и охрана труда' },
];

export const TYPICAL_REMARK_CATEGORY_LABELS: Record<TypicalRemarkCategory, string> = Object.fromEntries(
  TYPICAL_REMARK_CATEGORIES.map(category => [category.id, category.label]),
) as Record<TypicalRemarkCategory, string>;

export interface TypicalRemarkTemplate {
  id: string;
  category: TypicalRemarkCategory;
  title: string;
  description: string;
  normativeRef: string;
  defaultDueDays: number;
  defaultResponsible: string;
  kind?: InspectionKind;
  tags: readonly string[];
}

export const TYPICAL_REMARKS: readonly TypicalRemarkTemplate[] = [
  {
    id: 'concrete-cover',
    category: 'concrete',
    title: 'Защитный слой арматуры менее проектного',
    description: 'Фактический защитный слой арматуры в конструкции меньше значения, указанного в рабочей документации и СП 63.13330. Установить фиксаторы, откорректировать положение арматуры и предъявить конструкцию к повторному осмотру.',
    normativeRef: 'СП 63.13330.2018 п. 10.3.2, п. 10.3.1',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб / мастер СМР',
    tags: ['защитный слой', 'арматура', 'бетон', 'фиксаторы'],
  },
  {
    id: 'concrete-honeycomb',
    category: 'concrete',
    title: 'Раковины и пустоты в бетоне после распалубки',
    description: 'После снятия опалубки выявлены раковины, пустоты и оголение арматуры. Необходимо удалить непрочный бетон, обработать поверхность и восстановить конструкцию, согласовав способ ремонта с проектировщиком.',
    normativeRef: 'СП 70.13330.2012 п. 5.18, СП 63.13330.2018',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб / представитель подрядчика',
    tags: ['бетон', 'раковины', 'пустоты', 'распалубка'],
  },
  {
    id: 'concrete-pour-height',
    category: 'concrete',
    title: 'Высота свободного сброса бетонной смеси более 3 м',
    description: 'Бетонная смесь подаётся на высоту более 3 м без лотков или бетононасоса, что ведёт к расслоению смеси. Применить лоток/шланг для свободного сброса не более 3 м.',
    normativeRef: 'СП 70.13330.2012 п. 5.12',
    defaultDueDays: 1,
    defaultResponsible: 'Мастер СМР',
    tags: ['бетон', 'укладка', 'сброс', 'бетононасос'],
  },
  {
    id: 'concrete-curing',
    category: 'concrete',
    title: 'Не выполняется уход за бетоном',
    description: 'Поверхность свежеуложенного бетона не укрыта и не увлажняется в требуемые сроки. Обеспечить влажностный уход и защиту от обезвоживания и замораживания.',
    normativeRef: 'СП 70.13330.2012 п. 5.14, СП 63.13330.2018',
    defaultDueDays: 1,
    defaultResponsible: 'Мастер СМР / прораб',
    tags: ['бетон', 'уход', 'выдерживание', 'укрытие'],
  },
  {
    id: 'concrete-joints',
    category: 'concrete',
    title: 'Некачественная подготовка рабочего шва бетонирования',
    description: 'Рабочий шов не очищен от цементной плёнки, мусора и водонасыщения, поверхность не насечена. Подготовить шов по требованиям СП 70 и проекту до возобновления бетонирования.',
    normativeRef: 'СП 70.13330.2012 п. 5.13, СП 63.13330.2018 п. 10.3.6',
    defaultDueDays: 2,
    defaultResponsible: 'Прораб',
    tags: ['бетон', 'рабочий шов', 'бетонирование'],
  },
  {
    id: 'concrete-samples',
    category: 'concrete',
    title: 'Не отобраны контрольные образцы бетона',
    description: 'При бетонировании не отобраны серии контрольных образцов в соответствии с ГОСТ 18105. Организовать отбор и испытание образцов, оформить протокол.',
    normativeRef: 'ГОСТ 18105-2018, СП 70.13330.2012',
    defaultDueDays: 1,
    defaultResponsible: 'Стройконтроль / лаборатория',
    tags: ['бетон', 'образцы', 'ГОСТ 18105', 'испытания'],
  },
  {
    id: 'rebar-step',
    category: 'rebar',
    title: 'Шаг и диаметр арматуры не соответствуют проекту',
    description: 'Фактический шаг и диаметр рабочей или распределительной арматуры отличаются от рабочей документации. Привести армирование в соответствие с проектом и оформить освидетельствование.',
    normativeRef: 'СП 63.13330.2018 п. 10.3.7, рабочая документация',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб / мастер арматурных работ',
    tags: ['арматура', 'шаг', 'диаметр', 'каркас'],
  },
  {
    id: 'rebar-fixing',
    category: 'rebar',
    title: 'Смещение арматурного каркаса и отсутствие фиксации',
    description: 'Арматурные стержни смещены с проектных осей, вязка и фиксация выполнены не полностью. Выставить каркас по проекту, обеспечить жёсткость и защитный слой.',
    normativeRef: 'СП 70.13330.2012 п. 5.16, СП 63.13330.2018',
    defaultDueDays: 2,
    defaultResponsible: 'Мастер СМР',
    tags: ['арматура', 'каркас', 'фиксация', 'смещение'],
  },
  {
    id: 'rebar-lap',
    category: 'rebar',
    title: 'Нахлёст и выпуски арматуры менее проектной длины',
    description: 'Длина нахлёста или выпусков арматуры недостаточна и не соответствует проекту и СП 63.13330. Удлинить стержни с перевязкой и предъявить к осмотру.',
    normativeRef: 'СП 63.13330.2018 п. 10.3.33, п. 10.3.30',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб / мастер арматурных работ',
    tags: ['арматура', 'нахлёст', 'выпуски', 'стыковка'],
  },
  {
    id: 'masonry-joint',
    category: 'masonry',
    title: 'Толщина и заполнение швов кладки не соответствуют нормам',
    description: 'Горизонтальные и вертикальные швы кладки имеют неравномерную толщину и незаполненные участки. Выполнить расшивку и заполнение швов, обеспечить перевязку кладки.',
    normativeRef: 'СП 15.13330.2020, СП 70.13330.2012',
    defaultDueDays: 3,
    defaultResponsible: 'Мастер СМР',
    tags: ['кладка', 'швы', 'кирпич', 'газобетон'],
  },
  {
    id: 'masonry-reinforcement',
    category: 'masonry',
    title: 'Не выполнено армирование кладки / закладные детали',
    description: 'Сетчатое армирование или закладные элементы в кладке выполнены не по проекту. Восстановить армирование согласно проекту и оформить скрытые работы.',
    normativeRef: 'СП 15.13330.2020 п. 9.20, рабочая документация',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб',
    tags: ['кладка', 'армирование', 'закладные', 'сетка'],
  },
  {
    id: 'steel-weld',
    category: 'steel',
    title: 'Дефекты сварных швов металлоконструкций',
    description: 'Выявлены подрезы, непровар, поры или несоответствие катета шва проекту. Выполнить зачистку и исправление швов, провести повторный ВИК/УЗК согласно СП 70 и СП 16.',
    normativeRef: 'СП 70.13330.2012, СП 16.13330.2017, ГОСТ 14771-76',
    defaultDueDays: 2,
    defaultResponsible: 'Мастер сварочных работ',
    tags: ['металл', 'сварка', 'шов', 'ВИК', 'УЗК'],
  },
  {
    id: 'steel-coating',
    category: 'steel',
    title: 'Повреждено антикоррозионное покрытие металлоконструкций',
    description: 'На поверхности металлоконструкций имеются сколы, царапины и непрокрасы антикоррозионного покрытия. Подготовить поверхность и восстановить покрытие по проекту.',
    normativeRef: 'СП 28.13330.2017, рабочая документация',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб / мастер металлоконструкций',
    tags: ['металл', 'покрытие', 'коррозия', 'окраска'],
  },
  {
    id: 'steel-bolts',
    category: 'steel',
    title: 'Не подтверждена затяжка высокопрочных болтов',
    description: 'Отсутствуют документы или контроль момента затяжки высокопрочных болтов фрикционного соединения. Выполнить контроль затяжки и оформить акт.',
    normativeRef: 'СП 70.13330.2012, СП 16.13330.2017',
    defaultDueDays: 2,
    defaultResponsible: 'Стройконтроль / мастер монтажа',
    tags: ['металл', 'болты', 'затяжка', 'фрикционное соединение'],
  },
  {
    id: 'waterproofing-base',
    category: 'waterproofing',
    title: 'Основание под гидроизоляцию не подготовлено',
    description: 'Поверхность основания имеет наплывы, пыль, влагу и раковины, не выполнена подготовка под оклеечную или обмазочную гидроизоляцию. Очистить и выровнять основание, загрунтовать праймером.',
    normativeRef: 'СП 71.13330.2017, СП 28.13330.2017',
    defaultDueDays: 2,
    defaultResponsible: 'Мастер СМР',
    tags: ['гидроизоляция', 'основание', 'праймер'],
  },
  {
    id: 'waterproofing-apron',
    category: 'waterproofing',
    title: 'Не выполнены примыкания и галтели гидроизоляции',
    description: 'В узлах примыкания гидроизоляции к стенам и выступающим конструкциям отсутствуют галтели и усиливающие слои. Выполнить примыкания по проекту.',
    normativeRef: 'СП 71.13330.2017, СП 28.13330.2017',
    defaultDueDays: 3,
    defaultResponsible: 'Прораб',
    tags: ['гидроизоляция', 'примыкания', 'галтели'],
  },
  {
    id: 'geodesy-axes',
    category: 'geodesy',
    title: 'Отклонение осей или конструкций сверх допуска',
    description: 'Геодезической съёмкой выявлено отклонение осей или конструкции от проектного положения, превышающее допуск СП 70. Остановить работы, согласовать решение с проектировщиком.',
    normativeRef: 'СП 126.13330.2017, СП 70.13330.2012 табл. 5.12',
    defaultDueDays: 2,
    defaultResponsible: 'Геодезист / прораб',
    tags: ['геодезия', 'оси', 'отклонение', 'допуск'],
  },
  {
    id: 'geodesy-benchmark',
    category: 'geodesy',
    title: 'Отсутствует или повреждён геодезический знак / репер',
    description: 'Разбивочный знак или высотный репер утрачен либо повреждён, сохранность геодезической основы не обеспечена. Восстановить знак и передать исполнительную схему.',
    normativeRef: 'СП 126.13330.2017',
    defaultDueDays: 5,
    defaultResponsible: 'Геодезист',
    tags: ['геодезия', 'репер', 'разбивочная основа'],
  },
  {
    id: 'finishing-plaster',
    category: 'finishing',
    title: 'Отклонение поверхности штукатурки от вертикали и горизонтали',
    description: 'Отклонения оштукатуренной поверхности превышают допустимые значения по СП 71. Выполнить перетирку и исправление поверхности.',
    normativeRef: 'СП 71.13330.2017 табл. 7.4',
    defaultDueDays: 3,
    defaultResponsible: 'Мастер отделочных работ',
    tags: ['отделка', 'штукатурка', 'отклонение'],
  },
  {
    id: 'finishing-tiles',
    category: 'finishing',
    title: 'Пустоты и отслоение плиточной облицовки',
    description: 'Простукиванием выявлены пустоты и отслоение плитки от основания. Демонтировать дефектные плитки и выполнить облицовку заново.',
    normativeRef: 'СП 71.13330.2017',
    defaultDueDays: 3,
    defaultResponsible: 'Мастер отделочных работ',
    tags: ['отделка', 'плитка', 'облицовка', 'пустоты'],
  },
  {
    id: 'networks-pressure',
    category: 'networks',
    title: 'Не проведено гидравлическое испытание трубопровода',
    description: 'Участок трубопровода смонтирован без гидравлического или пневматического испытания на прочность и герметичность. Провести испытание и оформить акт.',
    normativeRef: 'СП 73.13330.2016, СП 129.13330.2019',
    defaultDueDays: 3,
    defaultResponsible: 'Мастер сантехнических работ',
    tags: ['сети', 'трубопровод', 'испытание', 'опрессовка'],
  },
  {
    id: 'networks-insulation',
    category: 'networks',
    title: 'Не выполнена тепловая изоляция трубопроводов',
    description: 'Участки трубопроводов систем отопления/ВК не изолированы в соответствии с проектом. Выполнить тепловую изоляцию и защитное покрытие.',
    normativeRef: 'СП 61.13330.2012, СП 60.13330.2020',
    defaultDueDays: 3,
    defaultResponsible: 'Мастер сантехнических работ',
    tags: ['сети', 'изоляция', 'трубопровод', 'отопление'],
  },
  {
    id: 'incoming-docs',
    category: 'input-control',
    title: 'Отсутствует паспорт или сертификат на партию материала',
    description: 'На предъявленную партию материала не представлены паспорт качества, сертификат соответствия или декларация. Приостановить применение до получения документов и проведения входного контроля.',
    normativeRef: 'СП 48.13330.2019 п. 7.1, ГОСТ 24297-2013',
    defaultDueDays: 2,
    defaultResponsible: 'Стройконтроль / инженер ПТО',
    kind: 'input-control',
    tags: ['входной контроль', 'паспорт', 'сертификат', 'ЖВК'],
  },
  {
    id: 'incoming-marking',
    category: 'input-control',
    title: 'Маркировка и номер партии не совпадают с документом',
    description: 'Маркировка изделий или номер партии на таре не совпадает с данными паспорта/сертификата. Уточнить у поставщика и принять решение о приёмке партии.',
    normativeRef: 'СП 48.13330.2019, ГОСТ 24297-2013',
    defaultDueDays: 1,
    defaultResponsible: 'Стройконтроль',
    kind: 'input-control',
    tags: ['входной контроль', 'маркировка', 'партия', 'документ'],
  },
  {
    id: 'general-cleaning',
    category: 'general',
    title: 'Захватка не подготовлена к производству работ',
    description: 'Рабочая зона захламлена, не убран строительный мусор и посторонние материалы. Освободить захватку и обеспечить безопасные проходы.',
    normativeRef: 'СП 48.13330.2019, ПОТ № 782/н',
    defaultDueDays: 1,
    defaultResponsible: 'Прораб / мастер СМР',
    tags: ['общие', 'уборка', 'захватка', 'подготовка'],
  },
  {
    id: 'general-access',
    category: 'general',
    title: 'Не обеспечены ограждения и безопасные доступы',
    description: 'На перепадах высот и в рабочих зонах отсутствуют ограждения, трапы или безопасные лестницы. Установить ограждения и обеспечить доступ к рабочим местам.',
    normativeRef: 'СП 48.13330.2019, ПОТ № 782/н',
    defaultDueDays: 2,
    defaultResponsible: 'Ответственный за охрану труда',
    tags: ['охрана труда', 'ограждение', 'доступ', 'безопасность'],
  },
];

function normalizeSearch(value: string): string {
  return value.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Поиск типовой формулировки по названию, описанию, нормативу и тегам. */
export function searchTypicalRemarks(
  query: string,
  category?: TypicalRemarkCategory | 'all',
): TypicalRemarkTemplate[] {
  const tokens = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return TYPICAL_REMARKS.filter(template => {
    if (category && category !== 'all' && template.category !== category) return false;
    if (tokens.length === 0) return true;
    const haystack = normalizeSearch([
      template.title,
      template.description,
      template.normativeRef,
      template.tags.join(' '),
      TYPICAL_REMARK_CATEGORY_LABELS[template.category],
    ].join(' '));
    return tokens.every(token => haystack.includes(token));
  });
}

export function getTypicalRemark(id: string): TypicalRemarkTemplate | null {
  return TYPICAL_REMARKS.find(template => template.id === id) ?? null;
}

export function addDaysIso(dateIso: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days))
    : new Date(Date.now() + days * 86400000);
  return base.toISOString().slice(0, 10);
}

export function typicalRemarkDueDate(template: TypicalRemarkTemplate, today: string): string {
  return addDaysIso(today, template.defaultDueDays);
}

/** Создаёт замечание журнала по типовой формулировке с расчётом срока и ответственного. */
export function createInspectionFromTypicalRemark(args: {
  template: TypicalRemarkTemplate;
  projectId: string;
  today?: string;
  now?: string;
  elementId?: string | null;
  locationAxis?: string;
  title?: string;
  description?: string;
  normativeRef?: string;
  responsible?: string;
  dueDate?: string | null;
}): FieldInspectionRecord {
  const now = args.now ?? new Date().toISOString();
  const today = args.today ?? now.slice(0, 10);
  const dueDate = args.dueDate?.trim() || typicalRemarkDueDate(args.template, today);
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    elementId: args.elementId ?? null,
    kind: args.template.kind ?? 'defect',
    title: args.title?.trim() || args.template.title,
    locationAxis: args.locationAxis?.trim() ?? '',
    description: args.description?.trim() || args.template.description,
    normativeRef: args.normativeRef?.trim() || args.template.normativeRef,
    responsible: args.responsible?.trim() || args.template.defaultResponsible,
    dueDate,
    status: 'open',
    attachmentIds: [],
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}
