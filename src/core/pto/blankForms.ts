import { buildDocx, buildXlsx, type DocxBlock } from '../../infrastructure/export/ooxml';

/** Вид работ: по нему бланки группируются в выборе. */
export type BlankCategory = 'general' | 'geodesy' | 'networks' | 'metal' | 'concrete' | 'finishing';

export const BLANK_CATEGORY_LABELS: Record<BlankCategory, string> = {
  general: 'Общестроительные работы',
  geodesy: 'Геодезия и разбивка',
  networks: 'Инженерные сети и испытания',
  metal: 'Металлоконструкции и сварка',
  concrete: 'Бетон и железобетон',
  finishing: 'Отделка, кровля, гидроизоляция',
};

export interface BlankField {
  key: string;
  label: string;
  placeholder?: string;
}

export interface BlankTable {
  caption?: string;
  headers: string[];
  /** Сколько пустых строк оставить для заполнения от руки или на ноутбуке. */
  rows: number;
  widthsPct?: number[];
  hint?: string;
}

export interface BlankForm {
  id: string;
  category: BlankCategory;
  title: string;
  shortTitle: string;
  /** Нормативное основание, по которому составлен бланк. */
  norm: string;
  appendix?: string;
  purpose: string;
  fields: BlankField[];
  tables: BlankTable[];
  conclusions?: string[];
  notes: string[];
  signatures: string[];
}

const COMMON_FIELDS: BlankField[] = [
  { key: 'object', label: 'Объект капитального строительства (наименование, адрес)', placeholder: 'Жилой дом, г. Москва, ул. …' },
  { key: 'developer', label: 'Застройщик / технический заказчик', placeholder: 'ООО «…», ИНН' },
  { key: 'contractor', label: 'Лицо, осуществляющее строительство (генподрядчик)', placeholder: 'ООО «…», ИНН' },
  { key: 'subcontractor', label: 'Лицо, выполнившее работы', placeholder: 'ООО «…» / силами генподрядчика' },
  { key: 'axis', label: 'Место выполнения работ (оси, этаж, захватка)', placeholder: 'Оси 1–4 / А–Г, этаж 3' },
  { key: 'work', label: 'Наименование выполненных работ / конструкций', placeholder: 'Армирование плиты перекрытия Пм-1' },
  { key: 'docs', label: 'Проектная документация (шифр, листы, изменения)', placeholder: 'КЖ-5, листы 12–14, изм. 2' },
  { key: 'materials', label: 'Применённые материалы и документы о качестве', placeholder: 'Бетон B25 П4 (паспорт № …), арматура А500С (серт. № …)' },
  { key: 'tests', label: 'Испытания, замеры, исполнительные схемы', placeholder: 'Протокол № … от …; исполнительная схема' },
  { key: 'dateStart', label: 'Дата начала работ', placeholder: '01.06.2026' },
  { key: 'dateEnd', label: 'Дата окончания работ', placeholder: '05.06.2026' },
];

const COMMON_TABLES: BlankTable[] = [
  {
    caption: 'Перечень предъявленных к освидетельствованию работ и конструкций',
    headers: ['№', 'Наименование работы / конструкции', 'Объём', 'Ед. изм.', 'Ссылка на чертёж'],
    rows: 5,
    widthsPct: [6, 46, 14, 12, 22],
  },
  {
    caption: 'Документы о качестве применённых материалов',
    headers: ['№', 'Материал, изделие', 'Партия / документ', 'Количество', 'Примечание'],
    rows: 4,
    widthsPct: [6, 34, 28, 14, 18],
  },
];

function formGeneral(id: string, title: string, short: string, norm: string, purpose: string, work: string, tests: string, notes: string[]): BlankForm {
  return {
    id,
    category: 'general',
    title,
    shortTitle: short,
    norm,
    appendix: 'Приложение № 3 к Приказу Минстроя России от 16.05.2023 № 344/пр',
    purpose,
    fields: COMMON_FIELDS.map(f => (f.key === 'work' ? { ...f, placeholder: work } : f.key === 'tests' ? { ...f, placeholder: tests } : f)),
    tables: COMMON_TABLES,
    conclusions: [
      'Работы выполнены в соответствии с проектной документацией и требованиями технических регламентов.',
      'Разрешается производство последующих работ.',
    ],
    notes,
    signatures: [
      'Представитель застройщика / технического заказчика',
      'Представитель лица, осуществляющего строительство',
      'Представитель строительного контроля',
      'Представитель лица, выполнившего работы',
    ],
  };
}

export const BLANK_FORMS: readonly BlankForm[] = [
  formGeneral(
    'aosr-general',
    'Акт освидетельствования скрытых работ (универсальный)',
    'АОСР · универсальный',
    'СП 48.13330.2019, Приказ Минстроя № 344/пр',
    'Любые скрытые работы, не попавшие в специализированные бланки.',
    'Устройство … (наименование работ)',
    'Исполнительная схема, протоколы испытаний',
    ['Бланк пригоден для работ, по которым нет отдельной формы.'],
  ),
  formGeneral(
    'aosr-earth',
    'Акт освидетельствования основания и земляных работ',
    'АОСР · земляные работы',
    'СП 45.13330.2017, СП 22.13330.2016, СП 48.13330.2019',
    'Приёмка основания котлована, подсыпки, обратной засыпки с уплотнением.',
    'Устройство основания под фундаментную плиту, уплотнение щебёночной подушки',
    'Акт нивелировки дна котлована, протокол уплотнения (K_упл)',
    ['Указывают отметки дна, фактическую плотность грунта и толщину недобора.'],
  ),
  formGeneral(
    'aosr-rebar',
    'Акт освидетельствования армирования железобетонных конструкций',
    'АОСР · армирование',
    'СП 63.13330.2018, СП 70.13330.2012',
    'Приёмка армкаркасов, сеток, закладных и защитного слоя перед бетонированием.',
    'Армирование монолитной плиты перекрытия, установка закладных деталей',
    'Исполнительная схема армирования, сертификаты на арматуру',
    ['Проверяют диаметр, шаг, нахлёсты, защитный слой и положение фиксаторов.'],
  ),
  formGeneral(
    'aosr-formwork',
    'Акт освидетельствования опалубки и подготовительных работ',
    'АОСР · опалубка',
    'СП 70.13330.2012, СП 48.13330.2019',
    'Приёмка установленной опалубки, лесов и поддерживающих конструкций.',
    'Монтаж инвентарной опалубки стен и перекрытия, выверка геометрии',
    'Исполнительная схема, акт геодезической выверки',
    ['Проверяют геометрию, жёсткость, герметичность стыков и раскрепление.'],
  ),
  formGeneral(
    'aosr-concrete',
    'Акт освидетельствования бетонирования конструкций',
    'АОСР · бетонирование',
    'СП 63.13330.2018, СП 70.13330.2012',
    'Приёмка забетонированных конструкций и ухода за бетоном.',
    'Бетонирование монолитной плиты перекрытия, уход и выдержка бетона',
    'Акты контрольных образцов, журнал бетонирования, термограмма прогрева',
    ['Указывают класс бетона, объём, дату заливки и условия твердения.'],
  ),
  formGeneral(
    'aosr-precast',
    'Акт освидетельствования монтажа сборных железобетонных конструкций',
    'АОСР · сборный ЖБ',
    'СП 70.13330.2012, ГОСТ 13015-2012',
    'Приёмка смонтированных плит, ригелей, колонн, лестничных маршей.',
    'Монтаж плит перекрытия и лестничных маршей с замоноличиванием стыков',
    'Исполнительная схема, паспорта изделий, акт сварки стыков',
    ['Проверяют отметки опирания, зазоры, анкеровку и замоноличивание.'],
  ),
  formGeneral(
    'aosr-masonry',
    'Акт освидетельствования кладки стен и перегородок',
    'АОСР · кладка',
    'СП 15.13330.2022, СП 70.13330.2012',
    'Приёмка кладки из кирпича, блоков, перевязки и армирования швов.',
    'Кладка наружных стен из газобетона, армирование и перевязка швов',
    'Ведомость замеров, сертификаты на блоки и раствор',
    ['Проверяют вертикальность, толщину шва, перевязку и армирование.'],
  ),
  {
    id: 'geo-gro',
    category: 'geodesy',
    title: 'Акт приёмки геодезической разбивочной основы (ГРО)',
    shortTitle: 'Акт приёмки ГРО',
    norm: 'СП 126.13330.2017, СП 48.13330.2019',
    appendix: 'Форма приёмки разбивочной основы',
    purpose: 'Передача от застройщика подрядчику знаков ГРО, реперов и осей.',
    fields: [
      { key: 'object', label: 'Объект капитального строительства', placeholder: 'Жилой дом, корпус 2' },
      { key: 'developer', label: 'Передающая сторона (застройщик / заказчик)', placeholder: 'ООО «…»' },
      { key: 'contractor', label: 'Принимающая сторона (подрядчик)', placeholder: 'ООО «…»' },
      { key: 'basis', label: 'Основание передачи (договор, приказ)', placeholder: 'Договор № … от …' },
      { key: 'docs', label: 'Документы разбивочной основы', placeholder: 'Каталог координат, схемы закрепления осей, акты на знаки' },
      { key: 'dateStart', label: 'Дата передачи', placeholder: '01.06.2026' },
    ],
    tables: [
      {
        caption: 'Знаки разбивочной основы, переданные на площадку',
        headers: ['№', 'Тип знака', 'Обозначение', 'Координаты X; Y', 'Отметка, м', 'Состояние'],
        rows: 5,
        widthsPct: [6, 18, 18, 26, 16, 16],
      },
      {
        caption: 'Основные оси здания, закреплённые на обноске',
        headers: ['№', 'Ось', 'Положение закрепления', 'Отклонение, мм', 'Примечание'],
        rows: 4,
        widthsPct: [6, 16, 34, 18, 26],
      },
    ],
    conclusions: ['Разбивочная основа принята и пригодна для производства геодезических работ.', 'Переданные знаки подлежат сохранности и периодическому контролю.'],
    notes: ['К акту прилагают каталог координат и схемы закрепления осей.'],
    signatures: ['Передал (геодезист застройщика)', 'Принял (главный инженер подрядчика)', 'Геодезист подрядчика'],
  },
  {
    id: 'geo-executive',
    category: 'geodesy',
    title: 'Исполнительная геодезическая схема планово-высотного положения',
    shortTitle: 'Исполнительная схема',
    norm: 'СП 126.13330.2017, СП 70.13330.2012',
    appendix: 'Исполнительная съёмка по СП 126.13330',
    purpose: 'Фиксация фактического положения конструкций относительно проектных осей и отметок.',
    fields: [
      { key: 'object', label: 'Объект капитального строительства', placeholder: 'Жилой дом, корпус 2' },
      { key: 'axis', label: 'Захватка, оси, этаж', placeholder: 'Оси 1–4 / А–Г, этаж 3' },
      { key: 'work', label: 'Конструкции, предъявленные к съёмке', placeholder: 'Колонны К-1…К-12, перекрытие' },
      { key: 'docs', label: 'Проектные координаты и отметки (чертёж)', placeholder: 'КЖ-5, схема осей' },
      { key: 'tests', label: 'Приборы и поверка', placeholder: 'Тахеометр … (свидетельство о поверке № …)' },
      { key: 'dateStart', label: 'Дата съёмки', placeholder: '05.06.2026' },
      { key: 'tolerancePlan', label: 'Допуск в плане, мм', placeholder: '±10' },
      { key: 'toleranceElev', label: 'Допуск по высоте, мм', placeholder: '±10' },
    ],
    tables: [
      {
        caption: 'Результаты исполнительной съёмки',
        headers: ['№', 'Ось / точка', 'Проект X; Y, м', 'Факт X; Y, м', 'ΔX, мм', 'ΔY, мм', 'ΔH, мм', 'Оценка'],
        rows: 6,
        widthsPct: [5, 15, 16, 16, 10, 10, 10, 18],
      },
    ],
    conclusions: ['Отклонения не превышают допусков, разрешается производство последующих работ.'],
    notes: ['Схему подписывает геодезист и главный инженер.'],
    signatures: ['Выполнил (геодезист)', 'Проверил (главный инженер)', 'Представитель стройконтроля'],
  },
  {
    id: 'net-pressure',
    category: 'networks',
    title: 'Акт гидравлического испытания трубопровода на прочность и герметичность',
    shortTitle: 'Испытание трубопровода',
    norm: 'СП 129.13330.2019, СП 73.13330.2016',
    appendix: 'Форма испытаний по СП 129.13330',
    purpose: 'Испытание напорных и самотечных трубопроводов перед засыпкой.',
    fields: [
      { key: 'object', label: 'Объект капитального строительства', placeholder: 'Наружные сети водоснабжения' },
      { key: 'contractor', label: 'Монтажная организация', placeholder: 'ООО «…»' },
      { key: 'line', label: 'Наименование и участок трубопровода', placeholder: 'В1, ПК0+00…ПК2+50' },
      { key: 'material', label: 'Материал, диаметр, протяжённость', placeholder: 'ПНД Ø160, L=250 м' },
      { key: 'workPressure', label: 'Рабочее давление, МПа', placeholder: '0,6' },
      { key: 'testPressure', label: 'Испытательное давление, МПа', placeholder: '0,9' },
      { key: 'holdTime', label: 'Время выдержки, мин', placeholder: '30' },
      { key: 'docs', label: 'Исполнительная документация', placeholder: 'Схема сети, паспорта труб и муфт' },
      { key: 'dateStart', label: 'Дата испытания', placeholder: '10.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты испытания',
        headers: ['Участок', 'Испыт. давление, МПа', 'Выдержка, мин', 'Падение давления', 'Утечки', 'Оценка'],
        rows: 4,
        widthsPct: [20, 18, 16, 18, 14, 14],
      },
    ],
    conclusions: ['Трубопровод выдержал испытание на прочность и герметичность.', 'Разрешается засыпка участка и монтаж арматуры.'],
    notes: ['Испытание проводят в присутствии представителя стройконтроля и заказчика.'],
    signatures: ['Производитель работ', 'Представитель стройконтроля', 'Представитель заказчика'],
  },
  {
    id: 'net-flush',
    category: 'networks',
    title: 'Акт промывки и дезинфекции водопровода',
    shortTitle: 'Промывка водопровода',
    norm: 'СП 129.13330.2019, СанПиН 2.1.4.1074-01',
    appendix: 'Форма по СП 129.13330',
    purpose: 'Подтверждение промывки и дезинфекции перед сдачей водопровода.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Внутренний водопровод' },
      { key: 'line', label: 'Участок и обозначение линии', placeholder: 'В1, стояк 3–6' },
      { key: 'volume', label: 'Объём промывки, м³', placeholder: '12' },
      { key: 'solution', label: 'Дезинфицирующий раствор, концентрация', placeholder: 'Хлорная известь 20 мг/л' },
      { key: 'exposure', label: 'Время контакта, ч', placeholder: '6' },
      { key: 'labResult', label: 'Результат лабораторного анализа', placeholder: 'Проба № …, соответствует СанПиН' },
      { key: 'dateStart', label: 'Дата промывки', placeholder: '12.06.2026' },
    ],
    tables: [
      {
        caption: 'Показатели после промывки',
        headers: ['Показатель', 'Норматив', 'Факт', 'Заключение'],
        rows: 4,
        widthsPct: [30, 26, 22, 22],
      },
    ],
    conclusions: ['Водопровод промыт и продезинфицирован, вода соответствует требованиям.'],
    notes: ['К акту прилагают протокол лаборатории.'],
    signatures: ['Производитель работ', 'Представитель стройконтроля', 'Представитель эксплуатирующей организации'],
  },
  {
    id: 'net-heating',
    category: 'networks',
    title: 'Акт опрессовки системы отопления и теплоснабжения',
    shortTitle: 'Опрессовка отопления',
    norm: 'СП 73.13330.2016, СП 60.13330.2020',
    appendix: 'Форма по СП 73.13330',
    purpose: 'Испытание систем отопления на герметичность перед отделкой и сдачей.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Жилой дом, секция 1' },
      { key: 'system', label: 'Система и границы испытания', placeholder: 'Отопление, стояки 1–8' },
      { key: 'testPressure', label: 'Испытательное давление, МПа', placeholder: '1,0' },
      { key: 'holdTime', label: 'Время выдержки, мин', placeholder: '15' },
      { key: 'drop', label: 'Падение давления за выдержку', placeholder: 'не более 0,01 МПа' },
      { key: 'temperature', label: 'Температура теплоносителя, °C', placeholder: '20' },
      { key: 'dateStart', label: 'Дата испытания', placeholder: '15.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты опрессовки',
        headers: ['Система', 'Давление, МПа', 'Выдержка', 'Падение', 'Дефекты', 'Оценка'],
        rows: 4,
        widthsPct: [22, 16, 14, 16, 18, 14],
      },
    ],
    conclusions: ['Система выдержала испытательное давление, дефектов не выявлено.'],
    notes: ['Перед опрессовкой систему заполняют и удаляют воздух.'],
    signatures: ['Производитель работ', 'Представитель стройконтроля', 'Представитель заказчика'],
  },
  {
    id: 'net-vent',
    category: 'networks',
    title: 'Акт испытания и наладки систем вентиляции',
    shortTitle: 'Испытание вентиляции',
    norm: 'СП 73.13330.2016, СП 60.13330.2020',
    appendix: 'Форма по СП 73.13330',
    purpose: 'Проверка расходов воздуха и работоспособности вентиляции.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Административное здание' },
      { key: 'system', label: 'Система (П1, В1 …)', placeholder: 'П1, В2' },
      { key: 'designFlow', label: 'Проектный расход воздуха, м³/ч', placeholder: '1200' },
      { key: 'factFlow', label: 'Фактический расход, м³/ч', placeholder: '1150' },
      { key: 'device', label: 'Прибор и поверка', placeholder: 'Анемометр … (поверка № …)' },
      { key: 'dateStart', label: 'Дата проверки', placeholder: '16.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты по системам',
        headers: ['Система', 'Проект, м³/ч', 'Факт, м³/ч', 'Отклонение, %', 'Оценка'],
        rows: 4,
        widthsPct: [18, 20, 20, 20, 22],
      },
    ],
    conclusions: ['Расходы воздуха соответствуют проекту в пределах допуска ±10 %.'],
    notes: ['К акту прилагают протоколы замеров по помещениям.'],
    signatures: ['Наладчик', 'Представитель стройконтроля'],
  },
  {
    id: 'net-electric',
    category: 'networks',
    title: 'Протокол (акт) измерения сопротивления изоляции',
    shortTitle: 'Сопротивление изоляции',
    norm: 'ПТЭЭП, ГОСТ Р 50571.16-2019',
    appendix: 'Форма электролаборатории',
    purpose: 'Подтверждение сопротивления изоляции кабельных линий и оборудования.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Жилой дом, ВРУ' },
      { key: 'line', label: 'Линия / оборудование', placeholder: 'Кабель ВВГнг 3×2,5, группа 4' },
      { key: 'device', label: 'Прибор и поверка', placeholder: 'Мегаомметр ЭС0210/3 (поверка № …)' },
      { key: 'norm', label: 'Норма сопротивления, МОм', placeholder: 'не менее 0,5' },
      { key: 'temperature', label: 'Температура и влажность', placeholder: '+22 °C, 55 %' },
      { key: 'dateStart', label: 'Дата измерения', placeholder: '17.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты измерений',
        headers: ['Линия', 'R изоляции, МОм', 'Норма, МОм', 'Оценка'],
        rows: 5,
        widthsPct: [34, 22, 20, 24],
      },
    ],
    conclusions: ['Сопротивление изоляции соответствует нормативным требованиям.'],
    notes: ['Протокол оформляет электролаборатория с действующей регистрацией.'],
    signatures: ['Испытатель', 'Представитель стройконтроля'],
  },
  {
    id: 'metal-vik',
    category: 'metal',
    title: 'Акт визуального и измерительного контроля сварных соединений (ВИК)',
    shortTitle: 'Акт ВИК',
    norm: 'ГОСТ 3242-79, СП 70.13330.2012, РД 03-606-03',
    appendix: 'Форма ВИК',
    purpose: 'Фиксация результатов визуального и измерительного контроля швов.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Металлокаркас' },
      { key: 'contractor', label: 'Сварочная организация', placeholder: 'ООО «…»' },
      { key: 'joint', label: 'Соединения (узлы, оси)', placeholder: 'Узлы У-1…У-8, оси 2–4' },
      { key: 'steel', label: 'Марка стали и толщина', placeholder: 'С245, t=10 мм' },
      { key: 'welder', label: 'Сварщик, клеймо', placeholder: 'Иванов И.И., НАКС № …' },
      { key: 'docs', label: 'Документация и нормы', placeholder: 'ГОСТ 14771-76, чертёж КМ-3' },
      { key: 'dateStart', label: 'Дата контроля', placeholder: '18.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты контроля',
        headers: ['№ шва', 'Тип соединения', 'Катет, мм', 'Дефекты', 'Оценка'],
        rows: 6,
        widthsPct: [12, 26, 16, 28, 18],
      },
    ],
    conclusions: ['Соединения допускаются к дальнейшим испытаниям (УЗК / РГК).'],
    notes: ['Перед ВИК шов очищают от шлака и брызг.'],
    signatures: ['Специалист ВИК', 'Производитель работ', 'Представитель стройконтроля'],
  },
  {
    id: 'metal-ut',
    category: 'metal',
    title: 'Заключение по ультразвуковому (радиографическому) контролю швов',
    shortTitle: 'Заключение УЗК/РГК',
    norm: 'ГОСТ Р 55724-2013, ГОСТ 7512-82, СП 70.13330.2012',
    appendix: 'Форма лаборатории НК',
    purpose: 'Результаты неразрушающего контроля сварных соединений.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Металлокаркас' },
      { key: 'joint', label: 'Проверяемые соединения', placeholder: 'Узлы У-1…У-8' },
      { key: 'method', label: 'Метод и объём контроля', placeholder: 'УЗК, 20 % стыков' },
      { key: 'device', label: 'Оборудование и поверка', placeholder: 'УСД-50 (поверка № …)' },
      { key: 'norm', label: 'Нормы оценки качества', placeholder: 'ГОСТ Р 55724-2013, уровень 2' },
      { key: 'lab', label: 'Лаборатория НК (номер аттестации)', placeholder: 'ООО «…», аттестат № …' },
      { key: 'dateStart', label: 'Дата контроля', placeholder: '19.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты контроля',
        headers: ['№ шва', 'Метод', 'Объём', 'Дефект', 'Оценка по норме'],
        rows: 6,
        widthsPct: [12, 16, 16, 34, 22],
      },
    ],
    conclusions: ['Соединения соответствуют нормам оценки качества.', 'Негодные швы подлежат разделке и повторной сварке.'],
    notes: ['Заключение оформляется лабораторией с аттестатом на право НК.'],
    signatures: ['Дефектоскопист', 'Руководитель лаборатории НК', 'Представитель стройконтроля'],
  },
  {
    id: 'concrete-strength',
    category: 'concrete',
    title: 'Акт испытания бетона на прочность по контрольным образцам',
    shortTitle: 'Прочность бетона',
    norm: 'ГОСТ 18105-2018, СП 63.13330.2018',
    appendix: 'Форма по ГОСТ 18105',
    purpose: 'Подтверждение набора класса бетона по контрольным образцам.',
    fields: [
      { key: 'object', label: 'Объект', placeholder: 'Монолитное перекрытие' },
      { key: 'work', label: 'Конструкция и захватка', placeholder: 'Плита Пм-1, оси 1–4' },
      { key: 'concreteClass', label: 'Проектный класс бетона', placeholder: 'B25 W6 F150' },
      { key: 'mix', label: 'Смесь: поставщик, паспорт', placeholder: 'ООО «…», паспорт № …' },
      { key: 'samples', label: 'Число серий образцов', placeholder: '3' },
      { key: 'testAge', label: 'Возраст бетона при испытании, сут', placeholder: '28' },
      { key: 'dateStart', label: 'Дата бетонирования', placeholder: '01.06.2026' },
      { key: 'dateEnd', label: 'Дата испытания', placeholder: '29.06.2026' },
    ],
    tables: [
      {
        caption: 'Результаты испытаний серий',
        headers: ['Серия', 'Дата изготовления', 'Возраст, сут', 'Прочность, МПа', 'Класс', 'Оценка'],
        rows: 4,
        widthsPct: [10, 20, 14, 20, 16, 20],
      },
    ],
    conclusions: ['Фактическая прочность бетона соответствует проектной.', 'Конструкция допускается к последующим строительным стадиям.'],
    notes: ['Протокол испытаний оформляют лаборатория, имеющая аттестат.'],
    signatures: ['Лаборатория (испытатель)', 'Производитель работ', 'Представитель стройконтроля'],
  },
  {
    id: 'roof-waterproof',
    category: 'finishing',
    title: 'Акт освидетельствования гидроизоляции и кровли',
    shortTitle: 'Гидроизоляция / кровля',
    norm: 'СП 17.13330.2017, СП 71.13330.2017',
    appendix: 'Приложение № 3 к Приказу № 344/пр',
    purpose: 'Приёмка гидроизоляции до укладки утеплителя и кровельного покрытия.',
    fields: [
      { key: 'object', label: 'Объект и поверхность', placeholder: 'Кровля, оси 1–6 / А–Г' },
      { key: 'contractor', label: 'ООО / ИП', placeholder: 'ООО «…»' },
      { key: 'work', label: 'Слои и материалы', placeholder: 'Праймер, 2 слоя ПВХ-мембраны 1,5 мм' },
      { key: 'locationAxis', label: 'Место работ', placeholder: 'Кровля, оси 1–6 / А–Г' },
      { key: 'docs', label: 'Чертежи и изменения', placeholder: 'АР-7, изм. 1' },
      { key: 'materials', label: 'Документы о качестве', placeholder: 'Сертификаты на мембрану и праймер' },
      { key: 'dateStart', label: 'Дата начала', placeholder: '20.06.2026' },
      { key: 'dateEnd', label: 'Дата окончания', placeholder: '24.06.2026' },
    ],
    tables: [
      {
        caption: 'Слои гидроизоляции и параметры',
        headers: ['Слой', 'Контрукция', 'Показатель', 'Допуск', 'Факт'],
        rows: 4,
        widthsPct: [10, 24, 26, 20, 20],
      },
    ],
    conclusions: ['Гидроизоляция выполнена с соблюдением требований СП 17.13330.'],
    notes: ['Проверяют герметичность разжелобков, примыканий и воронок.'],
    signatures: ['Производитель работ', 'Мастер', 'Представитель стройконтроля'],
  },
];

export function getBlankForm(id: string): BlankForm {
  return BLANK_FORMS.find(f => f.id === id) ?? BLANK_FORMS[0];
}

export function blankFormsByCategory(category: BlankCategory | 'all'): readonly BlankForm[] {
  return category === 'all' ? BLANK_FORMS : BLANK_FORMS.filter(f => f.category === category);
}

export type BlankValues = Record<string, string>;

function fieldValue(values: BlankValues, key: string): string {
  const v = (values[key] ?? '').trim();
  return v || '________________________________________';
}

/** Пустой (или частично заполненный) бланк в Word — для заполнения на ноутбуке. */
export function buildBlankFormDocx(form: BlankForm, values: BlankValues = {}): Blob {
  const blocks: DocxBlock[] = [
    ...(form.appendix ? [{ kind: 'paragraph' as const, text: form.appendix, align: 'right' as const, small: true }] : []),
    { kind: 'title', text: form.title, subtitle: form.norm },
    { kind: 'paragraph', text: `Дата составления: ${values.date || '«___» __________ 20__ г.'}`, align: 'right', bold: true },
    { kind: 'paragraph', text: form.purpose, italic: true, small: true },
  ];

  for (const field of form.fields) {
    blocks.push({ kind: 'field', label: field.label, value: fieldValue(values, field.key) });
  }

  for (const table of form.tables) {
    if (table.caption) blocks.push({ kind: 'heading', text: table.caption, level: 2 });
    blocks.push({
      kind: 'table',
      headers: table.headers,
      colWidthsPct: table.widthsPct,
      rows: Array.from({ length: table.rows }, () => table.headers.map(() => '')),
    });
    if (table.hint) blocks.push({ kind: 'paragraph', text: table.hint, small: true, italic: true });
  }

  if (form.conclusions && form.conclusions.length) {
    blocks.push({ kind: 'heading', text: 'Заключение', level: 2 });
    for (const line of form.conclusions) {
      blocks.push({ kind: 'paragraph', text: `☐ ${line}` });
    }
  }

  if (form.notes.length) {
    blocks.push({ kind: 'heading', text: 'Примечания', level: 2 });
    for (const note of form.notes) blocks.push({ kind: 'paragraph', text: `— ${note}`, small: true });
  }

  blocks.push({ kind: 'heading', text: 'Подписи', level: 2 });
  blocks.push({
    kind: 'signatures',
    items: form.signatures.map(role => ({ role, signer: '' })),
  });

  return buildDocx({ blocks });
}

/** Тот же бланк в Excel: шапка, поля и таблицы с пустыми строками. */
export function buildBlankFormXlsx(form: BlankForm, values: BlankValues = {}): Blob {
  const rows: Array<Array<string | number | boolean | null | { value: string | number | boolean | null; style?: 'banner' | 'header' | 'text' | 'number' | 'pass' | 'warn' }>> = [
    [{ value: form.title, style: 'banner' }, { value: '', style: 'banner' }, { value: '', style: 'banner' }],
    [{ value: form.norm, style: 'text' }, { value: form.appendix ?? '', style: 'text' }, { value: values.date ?? '', style: 'text' }],
    ['', '', ''],
    [{ value: 'Реквизит', style: 'header' }, { value: 'Значение', style: 'header' }, { value: '', style: 'header' }],
  ];
  for (const field of form.fields) {
    rows.push([field.label, values[field.key] ?? '', '']);
  }
  const sheets = [{
    name: 'Бланк',
    colWidths: [46, 62, 20],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 2 }],
    rows,
  }];

  form.tables.forEach((table, index) => {
    const tableRows: Array<Array<string | number | boolean | null | { value: string | number | boolean | null; style?: 'banner' | 'header' | 'text' | 'number' | 'pass' | 'warn' }>> = [
      [{ value: table.caption ?? `Таблица ${index + 1}`, style: 'banner' }],
      table.headers.map(h => ({ value: h, style: 'header' as const })),
    ];
    for (let i = 0; i < table.rows; i += 1) tableRows.push(table.headers.map(() => ''));
    sheets.push({
      name: `Таблица ${index + 1}`,
      colWidths: table.headers.map(() => 26),
      merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: Math.max(0, table.headers.length - 1) }],
      rows: tableRows,
    });
  });

  return buildXlsx(sheets);
}

function esc(text: string): string {
  return text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
}

/** Печатная версия бланка: A4, пустые строки таблиц для заполнения от руки. */
export function buildBlankFormHtml(form: BlankForm, values: BlankValues = {}): string {
  const fields = form.fields.map(f => `<tr><td style="width:38%">${esc(f.label)}</td><td>${esc((values[f.key] ?? '').trim() || '')}</td></tr>`).join('');
  const tables = form.tables.map((t, index) => `
    <h2>${esc(t.caption ?? `Таблица ${index + 1}`)}</h2>
    <table><thead><tr>${t.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>
    ${Array.from({ length: t.rows }, () => `<tr>${t.headers.map(() => '<td>&nbsp;</td>').join('')}</tr>`).join('')}
    </tbody></table>`).join('');
  const conclusions = (form.conclusions ?? []).map(c => `<p>☐ ${esc(c)}</p>`).join('');
  const signatures = form.signatures.map(s => `<div style="margin-top:14px"><div style="border-bottom:1px solid #333;height:18px"></div>${esc(s)}</div>`).join('');

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(form.title)}</title>
<style>
@page { size: A4; margin: 15mm 15mm 15mm 20mm; }
body { font-family: "Times New Roman", serif; font-size: 12pt; color: #111; }
h1 { font-size: 15pt; text-align: center; margin: 6px 0; }
h2 { font-size: 12.5pt; margin: 16px 0 6px; }
table { width: 100%; border-collapse: collapse; font-size: 10.5pt; margin-bottom: 8px; }
th, td { border: 1px solid #777; padding: 5px 6px; vertical-align: top; }
th { background: #eef2f7; }
.meta { font-size: 10pt; color: #444; text-align: right; }
.purpose { font-style: italic; color: #333; margin: 6px 0 12px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<p class="meta">${esc(form.appendix ?? '')}<br>${esc(values.date ?? '«___» __________ 20__ г.')}</p>
<h1>${esc(form.title)}</h1>
<p style="text-align:center;font-size:10.5pt">${esc(form.norm)}</p>
<p class="purpose">${esc(form.purpose)}</p>
<table>${fields}</table>
${tables}
${conclusions ? `<h2>Заключение</h2>${conclusions}` : ''}
${form.notes.length ? `<h2>Примечания</h2>${form.notes.map(n => `<p>— ${esc(n)}</p>`).join('')}` : ''}
<h2>Подписи</h2>
${signatures}
</body></html>`;
}
