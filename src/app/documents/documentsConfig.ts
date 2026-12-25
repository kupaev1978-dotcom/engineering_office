import {
  Box, Calendar, Camera, CheckCircle2, ClipboardList, Cloud, Compass, Edit3, FileCheck2, FileSpreadsheet,
  FileText, Flame, FolderArchive, HardHat, LayoutGrid, MapPin, PackageCheck, Send, Thermometer,
} from 'lucide-react';
import type { DocumentArea } from '../../core/pto/teamAccess';

/** Экраны раздела «Документы и ПТО». */
export type DocTab =
  | 'id-kit' | 'signing' | 'doc-templates' | 'id-exchange' | 'team-sync' | 'photo' | 'acts' | 'ttk-kokk'
  | 'vor' | 'm29-warehouse' | 'gost-2026' | 'ks-gantt' | 'journal' | 'curing' | 'batches' | 'welding' | 'geodetic'
  | 'blanks' | 'readiness' | 'ppr' | 'passport' | 'notices' | 'tests' | 'install' | 'shift-report' | 'supervision'
  | 'excel-bridge' | 'plans' | 'ifc' | 'passport-ocr' | 'typical-remarks';

/** Экраны раздела: каждый открывается на весь экран со своей кнопкой возврата. */
export const DOC_SCREEN_META: Record<DocTab, { title: string; hint: string; Icon: typeof FileText }> = {
  'id-kit': { title: 'Комплект ИД', hint: 'Единый том исполнительной документации: готовность, что мешает сдаче, матрица по элементам, реестр и ZIP', Icon: FolderArchive },
  signing: { title: 'Подписание и согласование', hint: 'Маршрут подписания актов: ответственные и сроки, напоминания о просрочке, журнал действий, электронная подпись и QR-подтверждение', Icon: Edit3 },
  'doc-templates': { title: 'Шаблоны документов', hint: 'Шаблоны актов, протоколов и отчётов под требования заказчика: реквизиты, формулировки, состав полей', Icon: FileText },
  'id-exchange': { title: 'Обмен и интеграция ИД', hint: 'Выгрузка и загрузка комплекта ИД в XML, PDF/A и ЭЦП/ЭДО, импорт схем DWG/DXF и API для внешних систем', Icon: Send },
  'team-sync': { title: 'Синхронизация и роли команды', hint: 'Облачная синхронизация данных между устройствами и роли участников: инженер ПТО, прораб, стройконтроль, заказчик', Icon: Cloud },
  photo: { title: 'Фотофиксация', hint: 'Геометка и время съёмки, привязка к оси, этажу и элементу, альбомы по захваткам, пары «до/после» и быстрый просмотр по QR-коду', Icon: Camera },
  'shift-report': { title: 'Отчёт за смену', hint: 'Сводка за день: выполненные работы, приёмки КС-6а, заливки и прогрев, замечания, протоколы, геодезия, извещения, журналы сварки и монтажа · Word/PDF', Icon: FileCheck2 },
  install: { title: 'Журнал монтажных работ', hint: 'Монтаж сборных ЖБ и стальных конструкций: строповка, временное закрепление, отметки и допуски СП 70, геодезический контроль', Icon: HardHat },
  tests: { title: 'Протоколы испытаний', hint: 'Бетон ГОСТ 18105, гидравлические и пневматические испытания, изоляция, уплотнение грунта', Icon: ClipboardList },
  notices: { title: 'Извещения о работах', hint: 'Извещения о начале, окончании, приостановке и возобновлении строительства по СП 48.13330 п. 6.2.3', Icon: Send },
  supervision: { title: 'Авторский надзор', hint: 'Журнал записей авторского надзора и реестр предписаний: сроки, статусы «выдано / устранено / проверено», Word/PDF', Icon: FileText },
  'excel-bridge': { title: 'Excel-мост и обмен с 1С', hint: 'Шаблоны массового импорта, выгрузка всех реестров и формы КС-2/КС-3/М-29 для 1С', Icon: FileSpreadsheet },
  plans: { title: 'Планы и замечания', hint: 'PDF/растр-план как подложка: пины замечаний и фото, масштаб и зум, версии с переносом пинов и сравнение редакций', Icon: MapPin },
  ifc: { title: 'BIM/IFC модель', hint: 'Импорт IFC: элементы, объёмы и свойства; привязка ВОР и замечаний к модели', Icon: Box },
  'passport-ocr': { title: 'OCR паспортов', hint: 'Фото паспорта или сертификата → марка, ГОСТ, партия, дата, количество → партия ЖВК и входной контроль', Icon: PackageCheck },
  'typical-remarks': { title: 'Типовые замечания', hint: 'Библиотека формулировок с нормой, сроком и ответственным · голосовой ввод · локальные напоминания и Web Push', Icon: ClipboardList },
  passport: { title: 'Паспорт элемента', hint: 'Проверки, ВОР, КОКК, АОСР, дефицит материалов и замечания по выбранной конструкции', Icon: FileText },
  ppr: { title: 'ППР · Проект производства работ', hint: '14 разделов, графики движения рабочих и поступления материалов по дням, ПК и ТТК', Icon: ClipboardList },
  readiness: { title: 'Готовность объекта', hint: 'Шахматка «оси и этажи × виды работ» и сводка для планёрки', Icon: LayoutGrid },
  acts: { title: 'Акты АОСР', hint: 'Акты освидетельствования скрытых работ по СП и рабочей документации', Icon: FileText },
  blanks: { title: 'Бланки актов', hint: 'Пустые бланки по видам работ: заполнить в приложении или отправить на ноутбук', Icon: ClipboardList },
  'ttk-kokk': { title: 'ТТК и КОКК', hint: 'Технологические карты и карты операционного контроля по захватам', Icon: ClipboardList },
  vor: { title: 'ВОР и КС-6а', hint: 'Ведомость объёмов работ, приёмки и накопительная ведомость', Icon: ClipboardList },
  'm29-warehouse': { title: 'Склад М-29 и заявка', hint: 'Баланс материалов, перерасход и заявка снабжению', Icon: PackageCheck },
  'gost-2026': { title: 'Светофор ИД и АООК', hint: 'Комплектность исполнительной документации по элементам', Icon: CheckCircle2 },
  'ks-gantt': { title: 'КС-2/3/6/11/14 и график', hint: 'Формы КС, закрытие объекта КС-11/14, трудоёмкость и календарный график производства работ', Icon: Calendar },
  journal: { title: 'Замечания', hint: 'Замечания стройконтроля, фотофиксация и АОСР по записи', Icon: Camera },
  curing: { title: 'Прогрев бетона', hint: 'Журнал заливки, температуры и выдержки бетона', Icon: Thermometer },
  batches: { title: 'Входной контроль', hint: 'Партии материалов, паспорта и сертификаты', Icon: PackageCheck },
  welding: { title: 'Журнал сварки', hint: 'Сварные соединения, ВИК/УЗК и исполнители', Icon: Flame },
  geodetic: { title: 'Геодезия СП 70', hint: 'Исполнительная схема отклонений и допуски', Icon: Compass },
};

/** Соответствие экранов раздела областям доступа ролей команды ПТО. */
export const DOC_TAB_AREA: Record<DocTab, DocumentArea> = {
  'id-kit': 'idKit',
  signing: 'signing',
  'doc-templates': 'templates',
  'id-exchange': 'exchange',
  'team-sync': 'team',
  photo: 'journals',
  'shift-report': 'journals',
  install: 'journals',
  tests: 'tests',
  notices: 'journals',
  supervision: 'journals',
  'excel-bridge': 'exchange',
  plans: 'journals',
  ifc: 'exchange',
  'passport-ocr': 'journals',
  'typical-remarks': 'journals',
  passport: 'readiness',
  ppr: 'ppr',
  readiness: 'readiness',
  acts: 'acts',
  blanks: 'acts',
  'ttk-kokk': 'kokk',
  vor: 'vor',
  'm29-warehouse': 'warehouse',
  'gost-2026': 'idKit',
  'ks-gantt': 'vor',
  journal: 'journals',
  curing: 'journals',
  batches: 'journals',
  welding: 'journals',
  geodetic: 'journals',
};

export interface DocHubCard {
  id: DocTab;
  title: string;
  detail: string;
  Icon: typeof FileText;
}

export interface DocHubCounts {
  acts: number;
  kokk: number;
  workItems: number;
  inspections: number;
  pourLogs: number;
  batches: number;
  weldingLogs: number;
  geodeticPoints: number;
}

/** Карточки хаба раздела с актуальными счётчиками записей проекта. */
export function buildDocumentHubCards(counts: DocHubCounts): DocHubCard[] {
  return [
    { id: 'id-kit', title: 'Комплект ИД', detail: 'Единый том ИД · готовность, блокеры, ZIP-сборка', Icon: FolderArchive },
    { id: 'signing', title: 'Подписание и согласование', detail: 'Сроки и ответственные · напоминания · журнал · ЭП и QR', Icon: Edit3 },
    { id: 'doc-templates', title: 'Шаблоны документов', detail: 'Под заказчика · реквизиты, формулировки, состав полей', Icon: FileText },
    { id: 'id-exchange', title: 'Обмен и интеграция ИД', detail: 'XML, PDF/A, ЭЦП/ЭДО · DWG/DXF · API', Icon: Send },
    { id: 'team-sync', title: 'Синхронизация и роли', detail: 'Облако между устройствами · роли ПТО · доступ и подписание', Icon: Cloud },
    { id: 'photo', title: 'Фотофиксация', detail: 'Геометка и время · оси, этажи, элементы · альбомы и до/после · QR', Icon: Camera },
    { id: 'shift-report', title: 'Отчёт за смену', detail: 'Сводка за день · Word/PDF · сохранение в документы', Icon: FileCheck2 },
    { id: 'install', title: 'Журнал монтажных работ', detail: 'ЖБ и стальные конструкции · строповка · допуски СП 70 · геодезия', Icon: HardHat },
    { id: 'tests', title: 'Протоколы испытаний', detail: 'Бетон ГОСТ 18105 · давление · изоляция · грунт · Word/PDF', Icon: ClipboardList },
    { id: 'notices', title: 'Извещения о работах', detail: 'Начало, окончание, приостановка и возобновление · СП 48.13330', Icon: Send },
    { id: 'supervision', title: 'Авторский надзор', detail: 'Журнал авторского надзора · реестр предписаний · Word/PDF', Icon: FileText },
    { id: 'excel-bridge', title: 'Excel-мост и 1С', detail: 'Шаблоны импорта · выгрузка всех реестров · КС-2/КС-3/М-29 для 1С', Icon: FileSpreadsheet },
    { id: 'plans', title: 'Планы и замечания', detail: 'PDF/растр-подложка · пины замечаний и фото · масштаб и зум · версии планов', Icon: MapPin },
    { id: 'ifc', title: 'BIM/IFC модель', detail: 'Импорт IFC · объёмы и свойства · привязка ВОР и замечаний', Icon: Box },
    { id: 'passport-ocr', title: 'OCR паспортов', detail: 'Фото паспорта → поля → партия ЖВК и входной контроль', Icon: PackageCheck },
    { id: 'typical-remarks', title: 'Типовые замечания', detail: 'Формулировки с нормой и сроком · голос · напоминания и Web Push', Icon: ClipboardList },
    { id: 'passport', title: 'Паспорт элемента', detail: 'Проверки, ВОР, КОКК, АОСР и замечания по конструкции', Icon: FileText },
    { id: 'ppr', title: 'ППР', detail: '14 разделов · графики по дням · ПК и ТТК', Icon: ClipboardList },
    { id: 'readiness', title: 'Готовность объекта', detail: 'Шахматка осей и этажей · сводка для планёрки', Icon: LayoutGrid },
    { id: 'acts', title: 'Акты АОСР', detail: `${counts.acts} акт(ов) · бланки СП / РД`, Icon: FileText },
    { id: 'blanks', title: 'Бланки актов', detail: 'Пустые бланки по видам работ · Word / Excel', Icon: ClipboardList },
    { id: 'ttk-kokk', title: 'ТТК и КОКК', detail: `${counts.kokk} КОКК · карты и схемы`, Icon: ClipboardList },
    { id: 'vor', title: 'ВОР и КС-6а', detail: `${counts.workItems} позиций · приёмки`, Icon: ClipboardList },
    { id: 'm29-warehouse', title: 'Склад М-29 и заявка', detail: 'Баланс материалов и дозаказ', Icon: PackageCheck },
    { id: 'gost-2026', title: 'Светофор ИД и АООК', detail: 'Комплектность ИД по элементам', Icon: CheckCircle2 },
    { id: 'ks-gantt', title: 'КС-2/3/6/11/14 и график', detail: 'Формы КС · приёмка объекта КС-11/14 · график работ', Icon: Calendar },
    { id: 'journal', title: 'Замечания', detail: `${counts.inspections} записей · фото`, Icon: Camera },
    { id: 'curing', title: 'Прогрев бетона', detail: `${counts.pourLogs} заливок · температура`, Icon: Thermometer },
    { id: 'batches', title: 'Входной контроль', detail: `${counts.batches} партий · паспорта`, Icon: PackageCheck },
    { id: 'welding', title: 'Журнал сварки', detail: `${counts.weldingLogs} соединений`, Icon: Flame },
    { id: 'geodetic', title: 'Геодезия СП 70', detail: `${counts.geodeticPoints} точек · схема`, Icon: Compass },
  ];
}
