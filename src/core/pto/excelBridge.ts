import { buildXlsx, type XlsxCellSpec, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import {
  ACT_TEMPLATE_CATALOG,
  getActTemplateMeta,
  validateExecutiveAct,
  type ActFormTemplateId,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from './acts';
import { evaluateGeodeticPoint, validateGeodeticMeasurement, type GeodeticMeasurement } from './geodeticSurvey';
import { buildKsRowsFromAcceptances } from './formsKsAndSchedule';
import {
  INSPECTION_KIND_LABELS,
  INSPECTION_STATUS_LABELS,
  WORK_UNIT_LABELS,
  type FieldInspectionRecord,
  type InspectionKind,
  type InspectionStatus,
  type WorkScheduleTask,
  type WorkUnitLabel,
  type WorkVolumeItem,
} from './model';
import { validateFieldInspection, validateWorkVolumeItem } from './operations';
import {
  TEST_REPORT_KIND_LABELS,
  createTestReport,
  validateTestReport,
  type TestReportKind,
  type TestReportRecord,
} from './testReports';
import { buildWarehouseM29Balance } from './warehouseM29';
import {
  BATCH_STATUS_LABELS,
  validateMaterialBatch,
  type MaterialBatchRecord,
  type MaterialBatchStatus,
  type WorkAcceptanceEntry,
} from './workLogs';
import type { XlsxSheetData } from './xlsxReader';

/** Реестры, для которых строятся шаблоны импорта, выгрузка и обмен с 1С. */
export type RegistryKind = 'vor' | 'schedule' | 'acts' | 'batches' | 'geodetic' | 'inspections' | 'test-reports';

export const REGISTRY_KINDS: readonly RegistryKind[] = [
  'vor', 'schedule', 'acts', 'batches', 'geodetic', 'inspections', 'test-reports',
];

export const REGISTRY_LABELS: Record<RegistryKind, string> = {
  vor: 'ВОР',
  schedule: 'График работ',
  acts: 'Акты АОСР',
  batches: 'Партии (входной контроль)',
  geodetic: 'Геодезия',
  inspections: 'Замечания',
  'test-reports': 'Протоколы испытаний',
};

export interface ImportEnumOption {
  code: string;
  labels: readonly string[];
}

export interface ImportColumnSpec {
  key: string;
  title: string;
  type: 'text' | 'number' | 'date' | 'enum';
  required?: boolean;
  example: string;
  hint: string;
  options?: readonly ImportEnumOption[];
}

export interface RegistrySpec {
  kind: RegistryKind;
  label: string;
  sheetName: string;
  description: string;
  columns: readonly ImportColumnSpec[];
  notes: readonly string[];
}

const UNIT_OPTIONS: readonly ImportEnumOption[] = [
  { code: 'м³', labels: ['м³', 'м3', 'куб.м', 'куб'] },
  { code: 'м²', labels: ['м²', 'м2', 'кв.м'] },
  { code: 'м', labels: ['м', 'м.п.', 'пог.м', 'пм'] },
  { code: 'т', labels: ['т', 'тн', 'тонн'] },
  { code: 'кг', labels: ['кг', 'кг.'] },
  { code: 'шт', labels: ['шт', 'шт.'] },
];

const BATCH_STATUS_OPTIONS: readonly ImportEnumOption[] = [
  { code: 'pending', labels: ['На проверке', 'Ожидает'] },
  { code: 'accepted', labels: ['Принято', 'Принято (входной контроль)'] },
  { code: 'rejected', labels: ['Забраковано', 'Брак'] },
];

const INSPECTION_KIND_OPTIONS: readonly ImportEnumOption[] = [
  { code: 'defect', labels: ['Замечание / дефект', 'Замечание', 'Дефект'] },
  { code: 'aosr', labels: ['Акт скрытых работ (АОСР)', 'АОСР'] },
  { code: 'input-control', labels: ['Входной контроль', 'input control'] },
];

const INSPECTION_STATUS_OPTIONS: readonly ImportEnumOption[] = [
  { code: 'open', labels: ['Открыто'] },
  { code: 'in_progress', labels: ['В работе'] },
  { code: 'resolved', labels: ['Устранено'] },
  { code: 'verified', labels: ['Принято / проверено', 'Принято', 'Проверено'] },
];

const TEST_KIND_OPTIONS: readonly ImportEnumOption[] = [
  { code: 'concrete', labels: ['Бетон · контрольные образцы (ГОСТ 18105)', 'Бетон', 'ГОСТ 18105'] },
  { code: 'pressure', labels: ['Гидравлическое / пневматическое испытание', 'Давление', 'Гидравлическое', 'Пневматическое'] },
  { code: 'insulation', labels: ['Испытание сопротивления изоляции', 'Изоляция', 'Сопротивление изоляции'] },
  { code: 'soil', labels: ['Уплотнение грунта', 'Грунт'] },
];

const ACT_TEMPLATE_OPTIONS: readonly ImportEnumOption[] = ACT_TEMPLATE_CATALOG.map(tpl => ({
  code: tpl.id,
  labels: [tpl.shortName, tpl.id, tpl.fullTitle],
}));

function col(
  key: string,
  title: string,
  type: ImportColumnSpec['type'],
  opts: { required?: boolean; example: string; hint: string; options?: readonly ImportEnumOption[] },
): ImportColumnSpec {
  return { key, title, type, required: opts.required, example: opts.example, hint: opts.hint, options: opts.options };
}

export const REGISTRY_SPECS: Record<RegistryKind, RegistrySpec> = {
  vor: {
    kind: 'vor',
    label: REGISTRY_LABELS.vor,
    sheetName: 'ВОР',
    description: 'Ведомость объёмов работ: позиции, плановые и выполненные объёмы, нормативный и фактический расход, расценки.',
    columns: [
      col('code', 'Код', 'text', { example: '01-01', hint: 'Шифр позиции ВОР; если пусто — присваивается автоматически.' }),
      col('name', 'Наименование работы', 'text', { required: true, example: 'Монтаж монолитного перекрытия Пм-1', hint: 'Наименование вида работ по ведомости.' }),
      col('unitLabel', 'Ед. изм.', 'enum', { required: true, example: 'м³', hint: 'Допустимые единицы', options: UNIT_OPTIONS }),
      col('plannedQuantity', 'Объём по плану', 'number', { required: true, example: '125.5', hint: 'Плановый объём работ.' }),
      col('completedQuantity', 'Выполнено', 'number', { example: '40', hint: 'Фактически выполненный объём; если пусто — 0.' }),
      col('normativeMaterialQty', 'Расход по норме', 'number', { example: '63', hint: 'Нормативный расход материала; если пусто — 0.' }),
      col('actualMaterialQty', 'Расход фактический', 'number', { example: '58', hint: 'Фактически списанный материал; если пусто — 0.' }),
      col('unitRateCost', 'Расценка, руб.', 'number', { example: '12500', hint: 'Цена за единицу; если пусто — расценка не задана.' }),
      col('note', 'Примечание', 'text', { example: '', hint: 'Произвольная заметка.' }),
    ],
    notes: [
      'Числовые значения принимают и точку, и запятую как разделитель дробной части.',
      'Импорт добавляет новые позиции ВОР; существующие позиции не изменяются.',
    ],
  },
  schedule: {
    kind: 'schedule',
    label: REGISTRY_LABELS.schedule,
    sheetName: 'График работ',
    description: 'Календарный график производства работ: сроки, готовность, трудозатраты и бригады.',
    columns: [
      col('title', 'Наименование работы', 'text', { required: true, example: 'Монтаж монолитного перекрытия Пм-1', hint: 'Наименование задачи графика.' }),
      col('startDate', 'Дата начала', 'date', { required: true, example: '01.06.2026', hint: 'Формат ДД.ММ.ГГГГ или ГГГГ-ММ-ДД.' }),
      col('endDate', 'Дата окончания', 'date', { required: true, example: '15.06.2026', hint: 'Не может быть раньше даты начала.' }),
      col('progressPercent', 'Готовность, %', 'number', { example: '35', hint: 'От 0 до 100; если пусто — 0.' }),
      col('laborManHours', 'Трудозатраты, чел.-ч', 'number', { example: '240', hint: 'Плановые трудозатраты; если пусто — 0.' }),
      col('machineHours', 'Машины, маш.-ч', 'number', { example: '32', hint: 'Работа механизмов; если пусто — 0.' }),
      col('assignedCrew', 'Бригада / исполнитель', 'text', { example: 'Бригада № 2', hint: 'Ответственная бригада или подрядчик.' }),
      col('workItemCode', 'Код ВОР', 'text', { example: '01-01', hint: 'Необязательная привязка к существующей позиции ВОР по коду.' }),
    ],
    notes: [
      'Привязка к ВОР выполняется по коду: если код не найден в проекте, строка не импортируется.',
      'Даты можно вводить как 15.06.2026; Excel-даты также распознаются.',
    ],
  },
  acts: {
    kind: 'acts',
    label: REGISTRY_LABELS.acts,
    sheetName: 'Акты АОСР',
    description: 'Акты освидетельствования скрытых работ и ответственных конструкций (АОСР, АООК, АОУС, геодезия, входной контроль).',
    columns: [
      col('actNumber', 'Номер акта', 'text', { required: true, example: '1', hint: 'Номер акта по реестру.' }),
      col('actDate', 'Дата акта', 'date', { required: true, example: '20.06.2026', hint: 'Дата составления акта.' }),
      col('templateId', 'Форма акта', 'enum', { example: 'aosr-344', hint: 'Форма акта; если пусто — aosr-344 (АОСР № 344/пр).', options: ACT_TEMPLATE_OPTIONS }),
      col('objectName', 'Наименование объекта', 'text', { example: 'ЖК Север, корпус 1', hint: 'Если пусто — объект проекта.' }),
      col('locationAxis', 'Оси / место работ', 'text', { example: 'Оси 2–4 / Б–В, этаж 3', hint: 'Привязка к осям и захватке.' }),
      col('workDescription', 'Освидетельствованные работы', 'text', { required: true, example: 'Армирование монолитной плиты перекрытия Пм-1', hint: 'Описание освидетельствованных работ.' }),
      col('projectDocsRef', 'Проектная документация', 'text', { example: 'ДСП-2026-КЖ, лист 12', hint: 'Шифр и лист рабочей документации.' }),
      col('materialsAndCerts', 'Материалы и сертификаты', 'text', { example: 'Арматура А500С Ø12 — сертификаты приложены', hint: 'Применённые материалы и документы о качестве.' }),
      col('testingAndSurveys', 'Испытания и контроль', 'text', { example: 'Акт входного контроля, геодезическая схема', hint: 'Проведённые испытания и контроль.' }),
      col('startDate', 'Дата начала работ', 'date', { example: '01.06.2026', hint: 'Если пусто — дата акта.' }),
      col('endDate', 'Дата окончания работ', 'date', { example: '18.06.2026', hint: 'Если пусто — дата акта.' }),
      col('normComplianceRef', 'Нормативные документы', 'text', { example: 'СП 70.13330.2012, СП 63.13330.2018', hint: 'Если пусто — нормативный документ формы акта.' }),
      col('nextWorkAllowed', 'Разрешены последующие работы', 'text', { example: 'Разрешается бетонирование', hint: 'Запись о разрешении последующих работ.' }),
      col('attachmentsNote', 'Приложения', 'text', { example: 'Исполнительная схема, сертификаты', hint: 'Перечень приложений к акту.' }),
    ],
    notes: [
      'Реквизиты организаций и подписантов подставляются из шаблона участников проекта.',
      'Импортированные акты получают статус «Черновик» — подписание выполняется в разделе «Акты АОСР».',
    ],
  },
  batches: {
    kind: 'batches',
    label: REGISTRY_LABELS.batches,
    sheetName: 'Партии (входной контроль)',
    description: 'Журнал входного контроля: партии материалов и изделий, документы поставки, прочность и статус.',
    columns: [
      col('materialName', 'Материал / изделие', 'text', { required: true, example: 'Бетонная смесь B25', hint: 'Наименование материала или изделия.' }),
      col('supplier', 'Поставщик', 'text', { example: 'ООО БетонСтрой', hint: 'Поставщик или изготовитель.' }),
      col('batchNumber', 'Номер партии', 'text', { example: 'П-2026-14', hint: 'Номер заводской партии.' }),
      col('invoiceRef', 'Накладная / документ', 'text', { example: 'ТН № 118 от 10.06.2026', hint: 'Документ поставки.' }),
      col('deliveryDate', 'Дата поставки', 'date', { required: true, example: '10.06.2026', hint: 'Дата поступления на площадку.' }),
      col('quantity', 'Количество', 'number', { required: true, example: '18', hint: 'Объём или количество в партии.' }),
      col('unitLabel', 'Ед. изм.', 'enum', { required: true, example: 'м³', hint: 'Допустимые единицы', options: UNIT_OPTIONS }),
      col('targetClass', 'Класс / марка', 'text', { example: 'B25 W6 F150', hint: 'Класс бетона, марка стали и т.п.' }),
      col('strength7dMPa', 'Прочность 7 сут, МПа', 'number', { example: '18.5', hint: 'Необязательно; только неотрицательное число.' }),
      col('strength28dMPa', 'Прочность 28 сут, МПа', 'number', { example: '29.4', hint: 'Необязательно; только неотрицательное число.' }),
      col('status', 'Статус входного контроля', 'enum', { example: 'Принято', hint: 'Если пусто — «На проверке».', options: BATCH_STATUS_OPTIONS }),
      col('note', 'Примечание', 'text', { example: '', hint: 'Произвольная заметка.' }),
    ],
    notes: [
      'Партии со статусом «Принято (входной контроль)» учитываются в складском балансе М-29.',
      'Для бетонных смесей укажите класс бетона и прочность на 7 или 28 суток.',
    ],
  },
  geodetic: {
    kind: 'geodetic',
    label: REGISTRY_LABELS.geodetic,
    sheetName: 'Геодезия',
    description: 'Исполнительная геодезическая съёмка: отклонения в плане и по высоте, допуски СП 70.',
    columns: [
      col('axisLabel', 'Оси / точка', 'text', { required: true, example: 'Ось А/1, колонна К-1', hint: 'Привязка к осям или марке элемента.' }),
      col('designXM', 'X проект, м', 'number', { example: '125.40', hint: 'Проектная координата X; если пусто — 0.' }),
      col('designYM', 'Y проект, м', 'number', { example: '48.15', hint: 'Проектная координата Y; если пусто — 0.' }),
      col('dxMm', 'ΔX, мм', 'number', { required: true, example: '4', hint: 'Отклонение по X в миллиметрах (может быть отрицательным).' }),
      col('dyMm', 'ΔY, мм', 'number', { required: true, example: '-3', hint: 'Отклонение по Y в миллиметрах.' }),
      col('dhMm', 'ΔH, мм', 'number', { required: true, example: '6', hint: 'Отклонение по высоте в миллиметрах.' }),
      col('allowedPlanMm', 'Допуск в плане, мм', 'number', { example: '10', hint: 'Если пусто — 10 мм.' }),
      col('allowedElevMm', 'Допуск по высоте, мм', 'number', { example: '10', hint: 'Если пусто — 10 мм.' }),
      col('measuredDate', 'Дата замера', 'date', { example: '12.06.2026', hint: 'Если пусто — текущая дата.' }),
      col('note', 'Примечание', 'text', { example: '', hint: 'Произвольная заметка.' }),
    ],
    notes: [
      'Отклонения в плане и по высоте сравниваются с допусками: результат «Проходит» / «Не проходит» считается автоматически.',
      'Допуски должны быть больше нуля.',
    ],
  },
  inspections: {
    kind: 'inspections',
    label: REGISTRY_LABELS.inspections,
    sheetName: 'Замечания',
    description: 'Журнал замечаний стройконтроля и записей полевого журнала.',
    columns: [
      col('kind', 'Тип записи', 'enum', { example: 'Замечание / дефект', hint: 'Если пусто — «Замечание / дефект».', options: INSPECTION_KIND_OPTIONS }),
      col('title', 'Тема / заголовок', 'text', { required: true, example: 'Защитный слой арматуры плиты', hint: 'Краткая тема записи.' }),
      col('locationAxis', 'Оси / место', 'text', { example: 'Оси 2–4 / Б–В, этаж 3', hint: 'Место обнаружения.' }),
      col('description', 'Описание замечания', 'text', { example: 'Защитный слой менее 20 мм в зоне оси 3', hint: 'Подробное описание.' }),
      col('normativeRef', 'Нормативное основание', 'text', { example: 'СП 63.13330.2018 п. 10.3.2', hint: 'Пункт норматива или проекта.' }),
      col('responsible', 'Ответственный', 'text', { example: 'Иванов И.И., прораб', hint: 'Лицо, ответственное за устранение.' }),
      col('dueDate', 'Срок устранения', 'date', { example: '25.06.2026', hint: 'Необязательный срок.' }),
      col('status', 'Статус', 'enum', { example: 'Открыто', hint: 'Если пусто — «Открыто».', options: INSPECTION_STATUS_OPTIONS }),
    ],
    notes: [
      'Записи типа «Замечание / дефект» попадают на экран «Замечания» и в отчёт за смену.',
      'Просрочка считается по сроку устранения для статусов «Открыто» и «В работе».',
    ],
  },
  'test-reports': {
    kind: 'test-reports',
    label: REGISTRY_LABELS['test-reports'],
    sheetName: 'Протоколы испытаний',
    description: 'Протоколы испытаний бетона (ГОСТ 18105), давления, изоляции и уплотнения грунта.',
    columns: [
      col('kind', 'Вид испытания', 'enum', { required: true, example: 'Бетон', hint: 'Обязательно укажите вид испытания.', options: TEST_KIND_OPTIONS }),
      col('protocolNumber', 'Номер протокола', 'text', { required: true, example: 'П-14', hint: 'Номер протокола.' }),
      col('protocolDate', 'Дата протокола', 'date', { required: true, example: '14.06.2026', hint: 'Дата оформления протокола.' }),
      col('objectName', 'Объект', 'text', { example: 'ЖК Север, корпус 1', hint: 'Если пусто — объект проекта.' }),
      col('locationAxis', 'Оси / место', 'text', { example: 'Оси 2–4, перекрытие 3 этажа', hint: 'Место отбора проб или испытания.' }),
      col('normRef', 'Нормативное основание', 'text', { example: 'ГОСТ 18105-2018', hint: 'Если пусто — норматив по виду испытания.' }),
      col('labName', 'Лаборатория', 'text', { example: 'Строительная лаборатория', hint: 'Испытательная лаборатория.' }),
      col('performer', 'Исполнитель', 'text', { example: 'Сидоров С.С.', hint: 'Ф.И.О. ответственного.' }),
      col('conclusion', 'Заключение', 'text', { example: 'Бетон соответствует классу B25', hint: 'Вывод протокола.' }),
      col('concreteClass', 'Класс бетона', 'text', { example: 'B25', hint: 'Для бетона — класс Bxx.' }),
      col('batchNumber', 'Номер партии', 'text', { example: 'П-2026-14', hint: 'Номер контролируемой партии.' }),
      col('sampleCount', 'Число образцов', 'number', { example: '3', hint: 'Для бетона; если пусто — 3.' }),
      col('strength7dMPa', 'Прочность 7 сут, МПа', 'number', { example: '18.5', hint: 'Для бетона.' }),
      col('strength28dMPa', 'Прочность 28 сут, МПа', 'number', { example: '29.4', hint: 'Для бетона.' }),
      col('testPressureMPa', 'Испытательное давление, МПа', 'number', { example: '0.6', hint: 'Для испытаний давления.' }),
      col('holdMinutes', 'Выдержка, мин', 'number', { example: '10', hint: 'Для испытаний давления.' }),
      col('pressureDropMPa', 'Падение давления, МПа', 'number', { example: '0.02', hint: 'Для испытаний давления.' }),
      col('allowedDropMPa', 'Допустимое падение, МПа', 'number', { example: '0.05', hint: 'Для испытаний давления.' }),
      col('insulationResistanceMOhm', 'Сопротивление изоляции, МОм', 'number', { example: '1.2', hint: 'Для испытания изоляции.' }),
      col('requiredResistanceMOhm', 'Требуемое сопротивление, МОм', 'number', { example: '0.5', hint: 'Для испытания изоляции.' }),
      col('compactionFactor', 'Коэффициент уплотнения', 'number', { example: '0.96', hint: 'Для уплотнения грунта.' }),
      col('requiredCompactionFactor', 'Требуемый коэффициент уплотнения', 'number', { example: '0.95', hint: 'Для уплотнения грунта.' }),
      col('note', 'Примечание', 'text', { example: '', hint: 'Произвольная заметка.' }),
    ],
    notes: [
      'Обязательные показатели зависят от вида испытания: бетон — класс и прочность 7/28 суток, давление — давление/выдержка/падение, изоляция — сопротивление, грунт — коэффициент уплотнения.',
      'Если обязательные показатели вида не заполнены, строка не импортируется и попадает в список ошибок.',
    ],
  },
};

function asText(value: string | number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

function numOf(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim()) return parseImportNumber(value);
  return null;
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

function normalizeToken(raw: string): string {
  return raw.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
}

function matchOption(raw: string, options: readonly ImportEnumOption[]): string | null {
  const token = normalizeToken(raw);
  if (!token) return null;
  for (const option of options) {
    if (normalizeToken(option.code) === token) return option.code;
    for (const label of option.labels) {
      if (normalizeToken(label) === token) return option.code;
    }
  }
  return null;
}

const COLUMN_TYPE_LABELS: Record<ImportColumnSpec['type'], string> = {
  text: 'Текст',
  number: 'Число',
  date: 'Дата (ДД.ММ.ГГГГ)',
  enum: 'Справочник',
};

function hasHeaderRow(spec: RegistrySpec): XlsxSheetSpec['rows'][number] {
  return spec.columns.map(c => ({ value: c.title, style: 'header' as const }));
}

function templateWidths(spec: RegistrySpec): number[] {
  return spec.columns.map(c => Math.max(12, Math.min(42, c.title.length + 6)));
}

function buildHintsSheet(spec: RegistrySpec, name = 'Подсказки'): XlsxSheetSpec {
  const rows: XlsxSheetSpec['rows'] = [
    [{ value: `Шаблон массового импорта · ${spec.label}`, style: 'banner' }, '', '', '', ''],
    [spec.description, '', '', '', ''],
    ['Заполняйте лист «Данные» начиная со второй строки. Заголовки колонок не переименовывайте — импорт находит колонки по названию. Обязательные колонки отмечены «Да».', '', '', '', ''],
    ['', '', '', '', ''],
    [
      { value: 'Колонка', style: 'header' },
      { value: 'Обязательна', style: 'header' },
      { value: 'Тип', style: 'header' },
      { value: 'Пример', style: 'header' },
      { value: 'Пояснение', style: 'header' },
    ],
    ...spec.columns.map(c => [
      c.title,
      c.required ? 'Да' : 'Нет',
      COLUMN_TYPE_LABELS[c.type],
      c.example,
      c.options
        ? `${c.hint}: ${c.options.map(o => o.labels[0] ?? o.code).join(', ')}.`
        : c.hint,
    ]),
    ['', '', '', '', ''],
    [
      { value: 'Пример заполнения строки данных', style: 'header' },
      ...spec.columns.map(c => c.example),
    ],
    ['', '', '', '', ''],
    ...spec.notes.map(note => [note, '', '', '', '']),
  ];
  return {
    name,
    colWidths: [28, 14, 18, 26, 60],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }],
    rows,
  };
}

/** Шаблон массового импорта одного реестра: листы «Данные» (заголовки) и «Подсказки» (пример и правила). */
export function buildImportTemplateXlsx(kind: RegistryKind): Blob {
  const spec = REGISTRY_SPECS[kind];
  const dataSheet: XlsxSheetSpec = {
    name: 'Данные',
    colWidths: templateWidths(spec),
    rows: [hasHeaderRow(spec)],
  };
  return buildXlsx([dataSheet, buildHintsSheet(spec)]);
}

/** Сборник шаблонов импорта всех 7 реестров: отдельный лист на реестр и общие подсказки. */
export function buildAllImportTemplatesXlsx(): Blob {
  const dataSheets: XlsxSheetSpec[] = REGISTRY_KINDS.map(kind => {
    const spec = REGISTRY_SPECS[kind];
    return { name: spec.sheetName, colWidths: templateWidths(spec), rows: [hasHeaderRow(spec)] };
  });
  const hintRows: XlsxSheetSpec['rows'] = [
    [{ value: 'Шаблоны массового импорта реестров ПТО', style: 'banner' }, '', '', '', ''],
    ['Каждый реестр выгружается отдельным листом книги. Заполняйте лист с нужным реестром со второй строки, не переименовывая заголовки колонок.', '', '', '', ''],
    ['', '', '', '', ''],
    [
      { value: 'Реестр / колонка', style: 'header' },
      { value: 'Обязательна', style: 'header' },
      { value: 'Тип', style: 'header' },
      { value: 'Пример', style: 'header' },
      { value: 'Пояснение', style: 'header' },
    ],
  ];
  for (const kind of REGISTRY_KINDS) {
    const spec = REGISTRY_SPECS[kind];
    hintRows.push([{ value: `${spec.label} · лист «${spec.sheetName}»`, style: 'header' }, '', '', '', '']);
    hintRows.push([spec.description, '', '', '', '']);
    for (const c of spec.columns) {
      hintRows.push([
        `${spec.label} · ${c.title}`,
        c.required ? 'Да' : 'Нет',
        COLUMN_TYPE_LABELS[c.type],
        c.example,
        c.options ? `${c.hint}: ${c.options.map(o => o.labels[0] ?? o.code).join(', ')}.` : c.hint,
      ]);
    }
    hintRows.push(['', '', '', '', '']);
  }
  return buildXlsx([
    ...dataSheets,
    { name: 'Подсказки', colWidths: [42, 14, 18, 26, 62], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }], rows: hintRows },
  ]);
}

/** Данные всех реестров проекта для выгрузки в Excel. */
export interface RegistryExportData {
  projectName: string;
  workItems: readonly WorkVolumeItem[];
  schedule: readonly WorkScheduleTask[];
  acts: readonly ExecutiveActRecord[];
  batches: readonly MaterialBatchRecord[];
  geodetic: readonly GeodeticMeasurement[];
  inspections: readonly FieldInspectionRecord[];
  testReports: readonly TestReportRecord[];
}

export function registryCount(kind: RegistryKind, data: RegistryExportData): number {
  switch (kind) {
    case 'vor': return data.workItems.length;
    case 'schedule': return data.schedule.length;
    case 'acts': return data.acts.length;
    case 'batches': return data.batches.length;
    case 'geodetic': return data.geodetic.length;
    case 'inspections': return data.inspections.length;
    case 'test-reports': return data.testReports.length;
  }
}

function sortedByKind(kind: RegistryKind, data: RegistryExportData): readonly unknown[] {
  switch (kind) {
    case 'vor':
      return data.workItems.slice().sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name));
    case 'schedule':
      return data.schedule.slice().sort((a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title));
    case 'acts':
      return data.acts.slice().sort((a, b) => a.actDate.localeCompare(b.actDate) || a.actNumber.localeCompare(b.actNumber));
    case 'batches':
      return data.batches.slice().sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
    case 'geodetic':
      return data.geodetic.slice().sort((a, b) => a.measuredDate.localeCompare(b.measuredDate));
    case 'inspections':
      return data.inspections.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    case 'test-reports':
      return data.testReports.slice().sort((a, b) => a.protocolDate.localeCompare(b.protocolDate));
  }
}

function exportCellValue(
  kind: RegistryKind,
  record: unknown,
  key: string,
  ctx: { workItems: readonly WorkVolumeItem[] },
): string | number {
  const num = (value: number | null | undefined): string | number => (
    typeof value === 'number' && Number.isFinite(value) ? value : ''
  );
  switch (kind) {
    case 'vor': {
      const r = record as WorkVolumeItem;
      switch (key) {
        case 'code': return r.code;
        case 'name': return r.name;
        case 'unitLabel': return r.unitLabel;
        case 'plannedQuantity': return num(r.plannedQuantity);
        case 'completedQuantity': return num(r.completedQuantity);
        case 'normativeMaterialQty': return num(r.normativeMaterialQty);
        case 'actualMaterialQty': return num(r.actualMaterialQty);
        case 'unitRateCost': return num(r.unitRateCost);
        case 'note': return r.note;
        default: return '';
      }
    }
    case 'schedule': {
      const r = record as WorkScheduleTask;
      switch (key) {
        case 'title': return r.title;
        case 'startDate': return r.startDate;
        case 'endDate': return r.endDate;
        case 'progressPercent': return num(r.progressPercent);
        case 'laborManHours': return num(r.laborManHours);
        case 'machineHours': return num(r.machineHours);
        case 'assignedCrew': return r.assignedCrew;
        case 'workItemCode':
          return r.workItemId ? ctx.workItems.find(w => w.id === r.workItemId)?.code ?? '' : '';
        default: return '';
      }
    }
    case 'acts': {
      const r = record as ExecutiveActRecord;
      switch (key) {
        case 'actNumber': return r.actNumber;
        case 'actDate': return r.actDate;
        case 'templateId': return r.templateId;
        case 'objectName': return r.objectName;
        case 'locationAxis': return r.locationAxis;
        case 'workDescription': return r.workDescription;
        case 'projectDocsRef': return r.projectDocsRef;
        case 'materialsAndCerts': return r.materialsAndCerts;
        case 'testingAndSurveys': return r.testingAndSurveys;
        case 'startDate': return r.startDate;
        case 'endDate': return r.endDate;
        case 'normComplianceRef': return r.normComplianceRef;
        case 'nextWorkAllowed': return r.nextWorkAllowed;
        case 'attachmentsNote': return r.attachmentsNote;
        default: return '';
      }
    }
    case 'batches': {
      const r = record as MaterialBatchRecord;
      switch (key) {
        case 'materialName': return r.materialName;
        case 'supplier': return r.supplier;
        case 'batchNumber': return r.batchNumber;
        case 'invoiceRef': return r.invoiceRef;
        case 'deliveryDate': return r.deliveryDate;
        case 'quantity': return num(r.quantity);
        case 'unitLabel': return r.unitLabel;
        case 'targetClass': return r.targetClass;
        case 'strength7dMPa': return num(r.strength7dMPa);
        case 'strength28dMPa': return num(r.strength28dMPa);
        case 'status': return BATCH_STATUS_LABELS[r.status] ?? r.status;
        case 'note': return r.note;
        default: return '';
      }
    }
    case 'geodetic': {
      const r = record as GeodeticMeasurement;
      switch (key) {
        case 'axisLabel': return r.axisLabel;
        case 'designXM': return num(r.designXM);
        case 'designYM': return num(r.designYM);
        case 'dxMm': return num(r.dxMm);
        case 'dyMm': return num(r.dyMm);
        case 'dhMm': return num(r.dhMm);
        case 'allowedPlanMm': return num(r.allowedPlanMm);
        case 'allowedElevMm': return num(r.allowedElevMm);
        case 'measuredDate': return r.measuredDate;
        case 'note': return r.note;
        default: return '';
      }
    }
    case 'inspections': {
      const r = record as FieldInspectionRecord;
      switch (key) {
        case 'kind': return INSPECTION_KIND_LABELS[r.kind] ?? r.kind;
        case 'title': return r.title;
        case 'locationAxis': return r.locationAxis;
        case 'description': return r.description;
        case 'normativeRef': return r.normativeRef;
        case 'responsible': return r.responsible;
        case 'dueDate': return r.dueDate ?? '';
        case 'status': return INSPECTION_STATUS_LABELS[r.status] ?? r.status;
        default: return '';
      }
    }
    case 'test-reports': {
      const r = record as TestReportRecord;
      switch (key) {
        case 'kind': return TEST_REPORT_KIND_LABELS[r.kind] ?? r.kind;
        case 'protocolNumber': return r.protocolNumber;
        case 'protocolDate': return r.protocolDate;
        case 'objectName': return r.objectName;
        case 'locationAxis': return r.locationAxis;
        case 'normRef': return r.normRef;
        case 'labName': return r.labName;
        case 'performer': return r.performer;
        case 'conclusion': return r.conclusion;
        case 'concreteClass': return r.concreteClass;
        case 'batchNumber': return r.batchNumber;
        case 'sampleCount': return num(r.sampleCount);
        case 'strength7dMPa': return num(r.strength7dMPa);
        case 'strength28dMPa': return num(r.strength28dMPa);
        case 'testPressureMPa': return num(r.testPressureMPa);
        case 'holdMinutes': return num(r.holdMinutes);
        case 'pressureDropMPa': return num(r.pressureDropMPa);
        case 'allowedDropMPa': return num(r.allowedDropMPa);
        case 'insulationResistanceMOhm': return num(r.insulationResistanceMOhm);
        case 'requiredResistanceMOhm': return num(r.requiredResistanceMOhm);
        case 'compactionFactor': return num(r.compactionFactor);
        case 'requiredCompactionFactor': return num(r.requiredCompactionFactor);
        case 'note': return r.note;
        default: return '';
      }
    }
  }
  return '';
}

function extraExportColumns(kind: RegistryKind): string[] {
  switch (kind) {
    case 'vor': return ['Стоимость по плану, руб.', 'Стоимость выполнено, руб.'];
    case 'schedule': return ['Статус'];
    case 'acts': return ['Статус', 'Подписано сторон'];
    case 'geodetic': return ['r в плане, мм', 'Результат'];
    case 'inspections': return ['Вложений'];
    case 'batches':
    case 'test-reports':
      return [];
  }
}

function extraExportCells(kind: RegistryKind, record: unknown, today: string): Array<string | number | XlsxCellSpec> {
  switch (kind) {
    case 'vor': {
      const r = record as WorkVolumeItem;
      const rate = r.unitRateCost ?? 0;
      return [
        Number((r.plannedQuantity * rate).toFixed(2)),
        Number((r.completedQuantity * rate).toFixed(2)),
      ];
    }
    case 'schedule': {
      const r = record as WorkScheduleTask;
      if (r.progressPercent >= 100) return [{ value: 'Выполнено', style: 'pass' }];
      if (r.endDate < today) return [{ value: 'Просрочено', style: 'warn' }];
      if (r.startDate > today) return ['Запланировано'];
      return ['В работе'];
    }
    case 'acts': {
      const r = record as ExecutiveActRecord;
      const signedCount = Object.values(r.signatures ?? {}).filter(sig => sig?.signed).length;
      return [
        { value: r.status === 'signed' ? 'Подписан' : 'Черновик', style: r.status === 'signed' ? 'pass' : 'warn' },
        signedCount,
      ];
    }
    case 'geodetic': {
      const r = record as GeodeticMeasurement;
      const ev = evaluateGeodeticPoint(r);
      return [
        Number(ev.radialPlanMm.toFixed(1)),
        { value: ev.passes ? 'Проходит' : 'Не проходит', style: ev.passes ? 'pass' : 'warn' },
      ];
    }
    case 'inspections': {
      const r = record as FieldInspectionRecord;
      return [r.attachmentIds.length];
    }
    case 'batches':
    case 'test-reports':
      return [];
  }
}

function buildRegistrySheet(kind: RegistryKind, data: RegistryExportData, today: string): XlsxSheetSpec {
  const spec = REGISTRY_SPECS[kind];
  const records = sortedByKind(kind, data);
  const extras = extraExportColumns(kind);
  const totalCols = 1 + spec.columns.length + extras.length;
  const banner: XlsxSheetSpec['rows'][number] = [
    { value: `${spec.label} · ${data.projectName} · выгружено ${today}`, style: 'banner' },
    ...Array.from({ length: totalCols - 1 }, () => null),
  ];
  const headerRow: XlsxSheetSpec['rows'][number] = [
    { value: '№ п/п', style: 'header' },
    ...spec.columns.map(c => ({ value: c.title, style: 'header' as const })),
    ...extras.map(title => ({ value: title, style: 'header' as const })),
  ];
  const dataRows: XlsxSheetSpec['rows'] = records.map((record, index) => [
    index + 1,
    ...spec.columns.map(c => exportCellValue(kind, record, c.key, { workItems: data.workItems })),
    ...extraExportCells(kind, record, today),
  ]);
  return {
    name: spec.sheetName,
    colWidths: [
      6,
      ...spec.columns.map(c => Math.max(11, Math.min(42, c.title.length + 6))),
      ...extras.map(title => Math.max(14, Math.min(28, title.length + 4))),
    ],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: totalCols - 1 }],
    rows: [banner, headerRow, ...dataRows],
  };
}

function buildSummarySheet(data: RegistryExportData, today: string): XlsxSheetSpec {
  const total = REGISTRY_KINDS.reduce((sum, kind) => sum + registryCount(kind, data), 0);
  return {
    name: 'Сводка',
    colWidths: [34, 14, 34],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 2 }],
    rows: [
      [{ value: `Реестры ПТО · ${data.projectName} · ${today}`, style: 'banner' }, '', ''],
      [
        { value: 'Реестр', style: 'header' },
        { value: 'Записей', style: 'header' },
        { value: 'Лист книги Excel', style: 'header' },
      ],
      ...REGISTRY_KINDS.map(kind => [
        REGISTRY_SPECS[kind].label,
        registryCount(kind, data),
        REGISTRY_SPECS[kind].sheetName,
      ]),
      [{ value: 'Итого', style: 'header' }, total, ''],
    ],
  };
}

/** Выгрузка одного реестра проекта в Excel (лист с заголовками и данными). */
export function buildRegistryXlsx(kind: RegistryKind, data: RegistryExportData, today = new Date().toISOString().slice(0, 10)): Blob {
  return buildXlsx([buildRegistrySheet(kind, data, today)]);
}

/** Выгрузка всех реестров проекта одной книгой Excel: сводка + ВОР, график, акты, партии, геодезия, замечания, протоколы. */
export function buildAllRegistriesXlsx(data: RegistryExportData, today = new Date().toISOString().slice(0, 10)): Blob {
  return buildXlsx([
    buildSummarySheet(data, today),
    ...REGISTRY_KINDS.map(kind => buildRegistrySheet(kind, data, today)),
  ]);
}

export interface OneCExportArgs {
  projectName: string;
  participants: ProjectParticipantsTemplate | null;
  workItems: readonly WorkVolumeItem[];
  acceptances: readonly WorkAcceptanceEntry[];
  batches: readonly MaterialBatchRecord[];
  actNumber: string;
  actDate: string;
  periodFrom: string;
  periodTo: string;
  vatPct?: number;
}

function oneCKsRows(args: OneCExportArgs) {
  return buildKsRowsFromAcceptances(
    args.workItems,
    args.acceptances,
    args.periodFrom.trim() || undefined,
    args.periodTo.trim() || undefined,
  );
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function oneCHeaderRows(args: OneCExportArgs, title: string, span: number): XlsxSheetSpec['rows'] {
  const pad = (row: Array<string | number | XlsxCellSpec>): Array<string | number | null | XlsxCellSpec> => {
    const cells: Array<string | number | null | XlsxCellSpec> = [...row];
    while (cells.length < span) cells.push(null);
    return cells;
  };
  return [
    pad([{ value: `${title} · ${args.projectName}`, style: 'banner' }]),
    pad(['Номер документа', args.actNumber || '1', 'Дата документа', args.actDate]),
    pad(['Период с', args.periodFrom || '—', 'по', args.periodTo || '—']),
    pad(['Заказчик', args.participants?.developerOrg || '']),
    pad(['Подрядчик', args.participants?.contractorOrg || '']),
    pad(['Объект', args.projectName]),
    pad([]),
  ];
}

function ks2For1CSheet(args: OneCExportArgs): XlsxSheetSpec {
  const rows = oneCKsRows(args);
  const vatPct = args.vatPct ?? 20;
  const total = rows.reduce((sum, row) => sum + row.periodAmount, 0);
  const vat = total * (vatPct / 100);
  const sheetRows: XlsxSheetSpec['rows'] = [
    ...oneCHeaderRows(args, 'КС-2 для загрузки в 1С', 7),
    [
      { value: 'НомерСтроки', style: 'header' },
      { value: 'КодРаботы', style: 'header' },
      { value: 'Наименование', style: 'header' },
      { value: 'ЕдИзм', style: 'header' },
      { value: 'Количество', style: 'header' },
      { value: 'Цена', style: 'header' },
      { value: 'Сумма', style: 'header' },
    ],
    ...rows.map((row, index) => [
      index + 1,
      row.code,
      row.name,
      row.unit,
      row.periodQty,
      row.unitPrice,
      row.periodAmount,
    ]),
    ['', '', 'Итого без НДС', '', '', '', round2(total)],
    ['', '', `НДС (${vatPct}%)`, '', '', '', round2(vat)],
    ['', '', 'Всего к оплате', '', '', '', round2(total + vat)],
  ];
  return {
    name: 'КС-2 для 1С',
    colWidths: [12, 16, 46, 10, 14, 14, 16],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 6 }],
    rows: sheetRows,
  };
}

function ks3For1CSheet(args: OneCExportArgs): XlsxSheetSpec {
  const rows = oneCKsRows(args);
  const vatPct = args.vatPct ?? 20;
  const vatRate = vatPct / 100;
  const cumTotal = rows.reduce((sum, row) => sum + row.cumulativeAmount, 0);
  const periodTotal = rows.reduce((sum, row) => sum + row.periodAmount, 0);
  const sheetRows: XlsxSheetSpec['rows'] = [
    ...oneCHeaderRows(args, 'КС-3 для загрузки в 1С', 6),
    [
      { value: 'НомерСтроки', style: 'header' },
      { value: 'Наименование', style: 'header' },
      { value: 'СуммаСНачала', style: 'header' },
      { value: 'СуммаЗаПериод', style: 'header' },
      { value: 'НДСЗаПериод', style: 'header' },
      { value: 'ВсегоЗаПериод', style: 'header' },
    ],
    ...rows.map((row, index) => [
      index + 1,
      `${row.code} · ${row.name}`,
      row.cumulativeAmount,
      row.periodAmount,
      round2(row.periodAmount * vatRate),
      round2(row.periodAmount * (1 + vatRate)),
    ]),
    ['', 'Итого без НДС:', round2(cumTotal), round2(periodTotal), '', ''],
    ['', `НДС (${vatPct}%):`, round2(cumTotal * vatRate), round2(periodTotal * vatRate), '', ''],
    ['', 'Всего с НДС:', round2(cumTotal * (1 + vatRate)), round2(periodTotal * (1 + vatRate)), '', ''],
  ];
  return {
    name: 'КС-3 для 1С',
    colWidths: [12, 46, 18, 18, 16, 16],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 5 }],
    rows: sheetRows,
  };
}

function m29For1CSheet(args: OneCExportArgs, today: string): XlsxSheetSpec {
  const summary = buildWarehouseM29Balance({
    workItems: args.workItems,
    acceptances: args.acceptances,
    batches: args.batches,
  });
  const sheetRows: XlsxSheetSpec['rows'] = [
    [{ value: `М-29 для загрузки в 1С · ${args.projectName}`, style: 'banner' }, '', '', '', '', '', '', '', '', '', ''],
    ['Документ', 'Отчёт о расходе материалов (М-29)'],
    ['Объект', args.projectName],
    ['Дата документа', args.actDate || today],
    ['', '', '', '', '', '', '', '', '', '', ''],
    [
      { value: 'НомерСтроки', style: 'header' },
      { value: 'КодМатериала', style: 'header' },
      { value: 'Наименование', style: 'header' },
      { value: 'ЕдИзм', style: 'header' },
      { value: 'НормаПлан', style: 'header' },
      { value: 'НормаПоКС6а', style: 'header' },
      { value: 'Приход', style: 'header' },
      { value: 'Списано', style: 'header' },
      { value: 'Остаток', style: 'header' },
      { value: 'Перерасход', style: 'header' },
      { value: 'КДозаказу', style: 'header' },
    ],
    ...summary.rows.map((row, index) => [
      index + 1,
      row.code,
      row.name,
      row.unitLabel,
      round2(row.normativeTotalQty),
      round2(row.normativeAllowedForCompletedQty),
      round2(row.deliveredByJvkQty),
      round2(row.actualWrittenOffQty),
      round2(row.stockOnSiteQty),
      round2(row.overrunQty),
      round2(row.needToOrderQty),
    ]),
  ];
  return {
    name: 'М-29 для 1С',
    colWidths: [12, 14, 42, 9, 13, 13, 12, 12, 12, 12, 12],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 10 }],
    rows: sheetRows,
  };
}

function instruction1CSheet(): XlsxSheetSpec {
  return {
    name: 'Инструкция 1С',
    colWidths: [16, 22, 34, 46, 44],
    merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }],
    rows: [
      [{ value: 'Инструкция по обмену с 1С', style: 'banner' }, '', '', '', ''],
      ['Выгрузка КС-2, КС-3 и М-29 в таблицы, пригодные для загрузки в 1С:Бухгалтерия, 1С:УНФ, 1С:ERP через «Загрузку данных из табличного документа».', '', '', '', ''],
      ['', '', '', '', ''],
      [
        { value: 'Форма', style: 'header' },
        { value: 'Лист книги / файл', style: 'header' },
        { value: 'Документ 1С', style: 'header' },
        { value: 'Колонки табличной части', style: 'header' },
        { value: 'Примечание', style: 'header' },
      ],
      [
        'КС-2',
        'КС-2 для 1С (.xlsx / .csv)',
        'Документ «Выполнение работ» или «Оказание производственных услуг»',
        'Наименование → Работа / Номенклатура, ЕдИзм → Ед. изм., Количество, Цена, Сумма',
        'Шапка: номер и дата документа, заказчик (контрагент), объект; НДС — в итоговых строках.',
      ],
      [
        'КС-3',
        'КС-3 для 1С (.xlsx / .csv)',
        'Документ «Справка о стоимости выполненных работ» / «Реализация услуг»',
        'Наименование, СуммаСНачала, СуммаЗаПериод, НДСЗаПериод, ВсегоЗаПериод',
        'Накопительные суммы с начала строительства и суммы за отчётный период.',
      ],
      [
        'М-29',
        'М-29 для 1С (.xlsx / .csv)',
        'Документ «Отчёт о расходе материалов» / «Поступление товаров и услуг»',
        'Наименование → Номенклатура, ЕдИзм, Количество (НормаПлан, НормаПоКС6а, Приход, Списано, Остаток, Перерасход, КДозаказу)',
        'Складской баланс площадки: норма, поступление ЖВК, фактическое списание и остаток.',
      ],
      ['', '', '', '', ''],
      [{ value: 'Порядок загрузки', style: 'header' }, '', '', '', ''],
      ['1.', 'Откройте в 1С обработку «Загрузка данных из табличного документа» или «Универсальный обмен данными XML/CSV».', '', '', ''],
      ['2.', 'Выберите файл .xlsx (лист нужной формы) или .csv.', '', '', ''],
      ['3.', 'В CSV первая строка — заголовки колонок, разделитель «;», кодировка UTF-8 с BOM.', '', '', ''],
      ['4.', 'Сопоставьте колонки по таблице выше и выполните загрузку в нужный документ.', '', '', ''],
      ['5.', 'Проверьте номер и дату документа, контрагента, суммы и ставку НДС (по умолчанию 20%).', '', '', ''],
      ['', '', '', '', ''],
      ['CSV содержит только табличную часть без шапки документа: реквизиты шапки задайте в 1С или используйте файл .xlsx.', '', '', '', ''],
    ],
  };
}

function csvBlob(header: readonly string[], rows: ReadonlyArray<ReadonlyArray<string | number>>): Blob {
  const escapeCell = (value: string | number): string => {
    const text = typeof value === 'number'
      ? (Number.isFinite(value) ? String(Number(value.toFixed(6))).replace('.', ',') : '')
      : value;
    return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [header, ...rows].map(row => row.map(escapeCell).join(';'));
  return new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
}

/** КС-2 в Excel-формате для загрузки в 1С. */
export function buildKs2For1CXlsx(args: OneCExportArgs): Blob {
  return buildXlsx([ks2For1CSheet(args), instruction1CSheet()]);
}

/** КС-3 в Excel-формате для загрузки в 1С. */
export function buildKs3For1CXlsx(args: OneCExportArgs): Blob {
  return buildXlsx([ks3For1CSheet(args), instruction1CSheet()]);
}

/** М-29 в Excel-формате для загрузки в 1С. */
export function buildM29For1CXlsx(args: OneCExportArgs, today = new Date().toISOString().slice(0, 10)): Blob {
  return buildXlsx([m29For1CSheet(args, today), instruction1CSheet()]);
}

/** Все три формы для 1С одной книгой Excel: КС-2, КС-3, М-29 и инструкция по загрузке. */
export function build1CExchangeXlsx(args: OneCExportArgs, today = new Date().toISOString().slice(0, 10)): Blob {
  return buildXlsx([ks2For1CSheet(args), ks3For1CSheet(args), m29For1CSheet(args, today), instruction1CSheet()]);
}

export function buildKs2For1CCsv(args: OneCExportArgs): Blob {
  const rows = oneCKsRows(args);
  return csvBlob(
    ['НомерСтроки', 'КодРаботы', 'Наименование', 'ЕдИзм', 'Количество', 'Цена', 'Сумма'],
    rows.map((row, index) => [index + 1, row.code, row.name, row.unit, row.periodQty, row.unitPrice, row.periodAmount]),
  );
}

export function buildKs3For1CCsv(args: OneCExportArgs): Blob {
  const rows = oneCKsRows(args);
  const vatRate = (args.vatPct ?? 20) / 100;
  return csvBlob(
    ['НомерСтроки', 'Наименование', 'СуммаСНачала', 'СуммаЗаПериод', 'НДСЗаПериод', 'ВсегоЗаПериод'],
    rows.map((row, index) => [
      index + 1,
      `${row.code} · ${row.name}`,
      row.cumulativeAmount,
      row.periodAmount,
      round2(row.periodAmount * vatRate),
      round2(row.periodAmount * (1 + vatRate)),
    ]),
  );
}

export function buildM29For1CCsv(args: OneCExportArgs): Blob {
  const summary = buildWarehouseM29Balance({
    workItems: args.workItems,
    acceptances: args.acceptances,
    batches: args.batches,
  });
  return csvBlob(
    ['НомерСтроки', 'КодМатериала', 'Наименование', 'ЕдИзм', 'НормаПлан', 'НормаПоКС6а', 'Приход', 'Списано', 'Остаток', 'Перерасход', 'КДозаказу'],
    summary.rows.map((row, index) => [
      index + 1,
      row.code,
      row.name,
      row.unitLabel,
      round2(row.normativeTotalQty),
      round2(row.normativeAllowedForCompletedQty),
      round2(row.deliveredByJvkQty),
      round2(row.actualWrittenOffQty),
      round2(row.stockOnSiteQty),
      round2(row.overrunQty),
      round2(row.needToOrderQty),
    ]),
  );
}

// ---------------------------------------------------------------------------
// Импорт из Excel
// ---------------------------------------------------------------------------

export interface ParsedImportRow {
  line: number;
  values: Record<string, string | number | null>;
}

export interface ParsedImportResult {
  rows: ParsedImportRow[];
  errors: string[];
}

function parseImportNumber(raw: string): number | null {
  const cleaned = raw.replace(/[\s\u00A0]/g, '').replace(/%$/, '').replace(',', '.');
  if (!/^[-+]?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

function isValidIsoDate(iso: string): boolean {
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
}

function parseImportDate(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return isValidIsoDate(text) ? text : null;
  const dotted = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text);
  if (dotted) {
    const iso = `${dotted[3]}-${dotted[2].padStart(2, '0')}-${dotted[1].padStart(2, '0')}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  if (/^\d{5}(?:[.,]\d+)?$/.test(text)) {
    const serial = Number(text.replace(',', '.'));
    if (serial > 20000 && serial < 80000) {
      const ms = Math.round((serial - 25569) * 86400 * 1000);
      const date = new Date(ms);
      if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
    }
  }
  return null;
}

function headerMapForRow(spec: RegistrySpec, row: readonly string[]): Map<string, number> {
  const map = new Map<string, number>();
  row.forEach((cell, colIndex) => {
    const token = normalizeToken(cell ?? '');
    if (!token) return;
    for (const column of spec.columns) {
      if (map.has(column.key)) continue;
      if (normalizeToken(column.title) === token || normalizeToken(column.key) === token) {
        map.set(column.key, colIndex);
        break;
      }
    }
  });
  return map;
}

/** Разбирает строки листа Excel в строки реестра по описанию шаблона (заголовки, типы, обязательность). */
export function parseRegistryImportRows(kind: RegistryKind, sheetRows: readonly (readonly string[])[]): ParsedImportResult {
  const spec = REGISTRY_SPECS[kind];
  const errors: string[] = [];
  if (sheetRows.length === 0) return { rows: [], errors: ['Лист Excel пуст.'] };

  let headerIndex = -1;
  let headerMap = new Map<string, number>();
  const scanLimit = Math.min(sheetRows.length, 20);
  for (let i = 0; i < scanLimit; i += 1) {
    const map = headerMapForRow(spec, sheetRows[i] ?? []);
    if (map.size > headerMap.size) {
      headerMap = map;
      headerIndex = i;
    }
  }
  if (headerIndex < 0 || headerMap.size === 0) {
    return {
      rows: [],
      errors: [`Не найдена строка заголовков реестра «${spec.label}». Скопируйте заголовки из шаблона импорта.`],
    };
  }
  for (const column of spec.columns) {
    if (column.required && !headerMap.has(column.key)) {
      errors.push(`Не найдена обязательная колонка «${column.title}».`);
    }
  }

  const rows: ParsedImportRow[] = [];
  for (let rowIndex = headerIndex + 1; rowIndex < sheetRows.length; rowIndex += 1) {
    const rawRow = sheetRows[rowIndex] ?? [];
    const cells = rawRow.map(cell => String(cell ?? '').trim());
    if (cells.every(cell => !cell)) continue;
    const firstNonEmpty = cells.find(cell => cell) ?? '';
    if (/^(#|пример(?:\s*:|\s*$))/i.test(firstNonEmpty)) continue;
    if (cells.filter(cell => cell).length === 1 && /^[—–-]$/.test(firstNonEmpty)) continue;

    const values: Record<string, string | number | null> = {};
    const rowErrors: string[] = [];
    for (const column of spec.columns) {
      const colIndex = headerMap.get(column.key);
      const raw = colIndex === undefined ? '' : cells[colIndex] ?? '';
      if (!raw) {
        if (column.required) rowErrors.push(`не заполнена обязательная колонка «${column.title}»`);
        values[column.key] = null;
        continue;
      }
      if (column.type === 'number') {
        const parsed = parseImportNumber(raw);
        if (parsed === null) rowErrors.push(`колонка «${column.title}»: «${raw}» не является числом`);
        else values[column.key] = parsed;
      } else if (column.type === 'date') {
        const iso = parseImportDate(raw);
        if (!iso) rowErrors.push(`колонка «${column.title}»: «${raw}» не является датой (ДД.ММ.ГГГГ)`);
        else values[column.key] = iso;
      } else {
        values[column.key] = raw;
      }
    }
    const line = rowIndex + 1;
    if (rowErrors.length > 0) {
      errors.push(...rowErrors.map(message => `Строка ${line}: ${message}.`));
    } else {
      rows.push({ line, values });
    }
  }
  return { rows, errors };
}

/** Выбирает в книге Excel лист нужного реестра и разбирает его строки. */
export function parseRegistryWorkbook(
  kind: RegistryKind,
  sheets: readonly XlsxSheetData[],
): { sheetName: string; result: ParsedImportResult } {
  if (sheets.length === 0) {
    return { sheetName: '', result: { rows: [], errors: ['В файле нет листов.'] } };
  }
  const dataSheet = sheets.find(sheet => normalizeToken(sheet.name) === normalizeToken('Данные'));
  if (dataSheet) {
    return { sheetName: dataSheet.name, result: parseRegistryImportRows(kind, dataSheet.rows) };
  }
  const spec = REGISTRY_SPECS[kind];
  const labelToken = normalizeToken(spec.label);
  const named = sheets.find(sheet => {
    const token = normalizeToken(sheet.name);
    return token.length > 0 && (token.startsWith(labelToken) || labelToken.startsWith(token));
  });
  const candidates = named ? [named, ...sheets.filter(sheet => sheet !== named)] : [...sheets];
  let best: { sheetName: string; result: ParsedImportResult; score: number } | null = null;
  for (const sheet of candidates) {
    const result = parseRegistryImportRows(kind, sheet.rows);
    const headerMissing = result.errors.some(message => message.includes('заголовков'));
    const score = (headerMissing ? 0 : 1000) + result.rows.length;
    if (!best || score > best.score) best = { sheetName: sheet.name, result, score };
  }
  return { sheetName: best?.sheetName ?? '', result: best?.result ?? { rows: [], errors: ['Не удалось прочитать листы книги.'] } };
}

export interface ImportContext {
  projectId: string;
  projectName: string;
  objectName?: string;
  participants?: ProjectParticipantsTemplate | null;
  workItems?: readonly WorkVolumeItem[];
  now?: string;
}

export type RegistryRecord =
  | WorkVolumeItem
  | WorkScheduleTask
  | ExecutiveActRecord
  | MaterialBatchRecord
  | GeodeticMeasurement
  | FieldInspectionRecord
  | TestReportRecord;

export interface RegistryImportResult {
  kind: RegistryKind;
  records: RegistryRecord[];
  errors: string[];
}

/**
 * Превращает разобранные строки Excel в записи реестра с проверкой обязательных полей, справочников и допустимых значений.
 * Некорректные строки пропускаются и попадают в errors с номером строки Excel.
 */
export function importRegistryRecords(
  kind: RegistryKind,
  parsedRows: readonly ParsedImportRow[],
  ctx: ImportContext,
): RegistryImportResult {
  const now = ctx.now ?? new Date().toISOString();
  const today = now.slice(0, 10);
  const records: RegistryRecord[] = [];
  const errors: string[] = [];

  switch (kind) {
    case 'vor': {
      parsedRows.forEach((row, index) => {
        const v = row.values;
        const rowErrors: string[] = [];
        const unitCode = matchOption(asText(v.unitLabel), UNIT_OPTIONS);
        if (!unitCode) {
          rowErrors.push(`неизвестная единица измерения «${asText(v.unitLabel)}» (допустимо: ${WORK_UNIT_LABELS.join(', ')})`);
        }
        const item: WorkVolumeItem = {
          id: newId(),
          projectId: ctx.projectId,
          elementId: null,
          code: asText(v.code) || `ВОР-${String(index + 1).padStart(2, '0')}`,
          name: asText(v.name),
          unitLabel: (unitCode ?? 'шт') as WorkUnitLabel,
          plannedQuantity: numOf(v.plannedQuantity) ?? 0,
          completedQuantity: numOf(v.completedQuantity) ?? 0,
          normativeMaterialQty: numOf(v.normativeMaterialQty) ?? 0,
          actualMaterialQty: numOf(v.actualMaterialQty) ?? 0,
          unitRateCost: v.unitRateCost === null || v.unitRateCost === undefined ? null : numOf(v.unitRateCost),
          sourceSolidId: null,
          sourceSolidRevision: null,
          note: asText(v.note),
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        rowErrors.push(...validateWorkVolumeItem(item).errors);
        if (rowErrors.length > 0) errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
        else records.push(item);
      });
      break;
    }
    case 'schedule': {
      for (const row of parsedRows) {
        const v = row.values;
        const rowErrors: string[] = [];
        const startDate = asText(v.startDate);
        const endDate = asText(v.endDate);
        if (startDate && endDate && endDate < startDate) rowErrors.push('дата окончания раньше даты начала');
        const progress = numOf(v.progressPercent) ?? 0;
        if (progress < 0 || progress > 100) rowErrors.push('готовность должна быть от 0 до 100%');
        const labor = numOf(v.laborManHours) ?? 0;
        const machine = numOf(v.machineHours) ?? 0;
        if (labor < 0) rowErrors.push('трудозатраты не могут быть отрицательными');
        if (machine < 0) rowErrors.push('машино-часы не могут быть отрицательными');
        let workItemId: string | null = null;
        const code = asText(v.workItemCode);
        if (code) {
          const linked = (ctx.workItems ?? []).find(item => item.code.trim().toLowerCase() === code.toLowerCase());
          if (linked) workItemId = linked.id;
          else rowErrors.push(`код ВОР «${code}» не найден в проекте`);
        }
        if (rowErrors.length > 0) {
          errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
          continue;
        }
        const task: WorkScheduleTask = {
          id: newId(),
          projectId: ctx.projectId,
          workItemId,
          elementId: null,
          title: asText(v.title),
          startDate,
          endDate,
          progressPercent: progress,
          laborManHours: labor,
          machineHours: machine,
          assignedCrew: asText(v.assignedCrew),
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        records.push(task);
      }
      break;
    }
    case 'acts': {
      const p = ctx.participants ?? null;
      for (const row of parsedRows) {
        const v = row.values;
        const rowErrors: string[] = [];
        let templateId: ActFormTemplateId = 'aosr-344';
        const templateRaw = asText(v.templateId);
        if (templateRaw) {
          const matched = matchOption(templateRaw, ACT_TEMPLATE_OPTIONS);
          if (matched) templateId = matched as ActFormTemplateId;
          else rowErrors.push(`неизвестная форма акта «${templateRaw}» (допустимо: ${ACT_TEMPLATE_CATALOG.map(tpl => tpl.id).join(', ')})`);
        }
        const actDate = asText(v.actDate);
        const meta = getActTemplateMeta(templateId);
        const record: ExecutiveActRecord = {
          id: newId(),
          projectId: ctx.projectId,
          elementId: null,
          templateId,
          actNumber: asText(v.actNumber),
          actDate,
          objectName: asText(v.objectName) || ctx.objectName || ctx.projectName,
          locationAxis: asText(v.locationAxis),
          workDescription: asText(v.workDescription),
          projectDocsRef: asText(v.projectDocsRef),
          materialsAndCerts: asText(v.materialsAndCerts),
          testingAndSurveys: asText(v.testingAndSurveys),
          startDate: asText(v.startDate) || actDate,
          endDate: asText(v.endDate) || actDate,
          normComplianceRef: asText(v.normComplianceRef) || meta.defaultNormRef,
          nextWorkAllowed: asText(v.nextWorkAllowed) || 'Разрешается производство последующих работ согласно проекту и СП',
          attachmentsNote: asText(v.attachmentsNote) || 'Исполнительная геодезическая схема, паспорта и сертификаты качества',
          copiesCount: 3,
          developerOrg: p?.developerOrg ?? '',
          contractorOrg: p?.contractorOrg ?? '',
          subcontractorOrg: p?.subcontractorOrg ?? '',
          designerOrg: p?.designerOrg ?? '',
          repDeveloper: p?.repDeveloper ?? '',
          repDeveloperBasis: p?.repDeveloperBasis ?? '',
          repContractor: p?.repContractor ?? '',
          repContractorBasis: p?.repContractorBasis ?? '',
          repContractorQuality: p?.repContractorQuality ?? '',
          repContractorQualityBasis: p?.repContractorQualityBasis ?? '',
          repDesigner: p?.repDesigner ?? '',
          repDesignerBasis: p?.repDesignerBasis ?? '',
          repSubcontractor: p?.repSubcontractor ?? '',
          repSubcontractorBasis: p?.repSubcontractorBasis ?? '',
          attachmentIds: [],
          status: 'draft',
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        rowErrors.push(...validateExecutiveAct(record).errors);
        if (rowErrors.length > 0) errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
        else records.push(record);
      }
      break;
    }
    case 'batches': {
      for (const row of parsedRows) {
        const v = row.values;
        const rowErrors: string[] = [];
        const statusRaw = asText(v.status);
        const statusCode = statusRaw ? matchOption(statusRaw, BATCH_STATUS_OPTIONS) : 'pending';
        if (!statusCode) {
          rowErrors.push(`неизвестный статус входного контроля «${statusRaw}» (допустимо: ${BATCH_STATUS_OPTIONS.map(o => o.labels[0]).join(', ')})`);
        }
        const unitCode = matchOption(asText(v.unitLabel), UNIT_OPTIONS);
        if (!unitCode) {
          rowErrors.push(`неизвестная единица измерения «${asText(v.unitLabel)}» (допустимо: ${WORK_UNIT_LABELS.join(', ')})`);
        }
        const record: MaterialBatchRecord = {
          id: newId(),
          projectId: ctx.projectId,
          elementId: null,
          materialName: asText(v.materialName),
          supplier: asText(v.supplier),
          batchNumber: asText(v.batchNumber),
          invoiceRef: asText(v.invoiceRef),
          deliveryDate: asText(v.deliveryDate),
          quantity: numOf(v.quantity) ?? 0,
          unitLabel: (unitCode ?? 'шт') as WorkUnitLabel,
          strength7dMPa: v.strength7dMPa === null || v.strength7dMPa === undefined ? null : numOf(v.strength7dMPa),
          strength28dMPa: v.strength28dMPa === null || v.strength28dMPa === undefined ? null : numOf(v.strength28dMPa),
          targetClass: asText(v.targetClass),
          status: (statusCode ?? 'pending') as MaterialBatchStatus,
          note: asText(v.note),
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        rowErrors.push(...validateMaterialBatch(record).errors);
        if (rowErrors.length > 0) errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
        else records.push(record);
      }
      break;
    }
    case 'geodetic': {
      for (const row of parsedRows) {
        const v = row.values;
        const record: GeodeticMeasurement = {
          id: newId(),
          projectId: ctx.projectId,
          elementId: null,
          axisLabel: asText(v.axisLabel),
          designXM: numOf(v.designXM) ?? 0,
          designYM: numOf(v.designYM) ?? 0,
          dxMm: numOf(v.dxMm) ?? 0,
          dyMm: numOf(v.dyMm) ?? 0,
          dhMm: numOf(v.dhMm) ?? 0,
          allowedPlanMm: numOf(v.allowedPlanMm) ?? 10,
          allowedElevMm: numOf(v.allowedElevMm) ?? 10,
          measuredDate: asText(v.measuredDate) || today,
          note: asText(v.note),
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        const rowErrors = validateGeodeticMeasurement(record).errors;
        if (rowErrors.length > 0) errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
        else records.push(record);
      }
      break;
    }
    case 'inspections': {
      for (const row of parsedRows) {
        const v = row.values;
        const rowErrors: string[] = [];
        const kindRaw = asText(v.kind);
        const kindCode = kindRaw ? matchOption(kindRaw, INSPECTION_KIND_OPTIONS) : 'defect';
        if (!kindCode) {
          rowErrors.push(`неизвестный тип записи «${kindRaw}» (допустимо: ${INSPECTION_KIND_OPTIONS.map(o => o.labels[0]).join(', ')})`);
        }
        const statusRaw = asText(v.status);
        const statusCode = statusRaw ? matchOption(statusRaw, INSPECTION_STATUS_OPTIONS) : 'open';
        if (!statusCode) {
          rowErrors.push(`неизвестный статус «${statusRaw}» (допустимо: ${INSPECTION_STATUS_OPTIONS.map(o => o.labels[0]).join(', ')})`);
        }
        const record: FieldInspectionRecord = {
          id: newId(),
          projectId: ctx.projectId,
          elementId: null,
          kind: (kindCode ?? 'defect') as InspectionKind,
          title: asText(v.title),
          locationAxis: asText(v.locationAxis),
          description: asText(v.description),
          normativeRef: asText(v.normativeRef),
          responsible: asText(v.responsible),
          dueDate: asText(v.dueDate) || null,
          status: (statusCode ?? 'open') as InspectionStatus,
          attachmentIds: [],
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        rowErrors.push(...validateFieldInspection(record).errors);
        if (rowErrors.length > 0) errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
        else records.push(record);
      }
      break;
    }
    case 'test-reports': {
      for (const row of parsedRows) {
        const v = row.values;
        const rowErrors: string[] = [];
        const kindRaw = asText(v.kind);
        const kindCode = matchOption(kindRaw, TEST_KIND_OPTIONS);
        if (!kindCode) {
          rowErrors.push(`неизвестный вид испытания «${kindRaw}» (допустимо: ${TEST_KIND_OPTIONS.map(o => o.labels[0]).join(', ')})`);
          errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
          continue;
        }
        const kindCodeTyped = kindCode as TestReportKind;
        const protocolDate = asText(v.protocolDate);
        const base = createTestReport({
          projectId: ctx.projectId,
          projectName: ctx.projectName,
          objectName: asText(v.objectName) || ctx.objectName,
          kind: kindCodeTyped,
          elements: [],
          participants: ctx.participants ?? null,
          number: asText(v.protocolNumber),
          today: protocolDate || today,
        });
        const record: TestReportRecord = {
          ...base,
          protocolNumber: asText(v.protocolNumber),
          protocolDate: protocolDate || today,
          objectName: asText(v.objectName) || ctx.objectName || ctx.projectName,
          locationAxis: asText(v.locationAxis),
          normRef: asText(v.normRef) || base.normRef,
          labName: asText(v.labName) || base.labName,
          performer: asText(v.performer) || base.performer,
          conclusion: asText(v.conclusion),
          concreteClass: asText(v.concreteClass) || base.concreteClass,
          batchNumber: asText(v.batchNumber),
          sampleCount: v.sampleCount === null || v.sampleCount === undefined ? base.sampleCount : numOf(v.sampleCount),
          strength7dMPa: numOf(v.strength7dMPa),
          strength28dMPa: numOf(v.strength28dMPa),
          testPressureMPa: numOf(v.testPressureMPa) ?? base.testPressureMPa,
          holdMinutes: numOf(v.holdMinutes) ?? base.holdMinutes,
          pressureDropMPa: v.pressureDropMPa === null || v.pressureDropMPa === undefined ? null : numOf(v.pressureDropMPa),
          allowedDropMPa: numOf(v.allowedDropMPa) ?? base.allowedDropMPa,
          insulationResistanceMOhm: numOf(v.insulationResistanceMOhm),
          requiredResistanceMOhm: numOf(v.requiredResistanceMOhm) ?? base.requiredResistanceMOhm,
          compactionFactor: numOf(v.compactionFactor),
          requiredCompactionFactor: numOf(v.requiredCompactionFactor) ?? base.requiredCompactionFactor,
          note: asText(v.note),
          createdAt: now,
          updatedAt: now,
          revision: 1,
        };
        rowErrors.push(...validateTestReport(record).errors);
        if (rowErrors.length > 0) errors.push(`Строка ${row.line}: ${rowErrors.join('; ')}.`);
        else records.push(record);
      }
      break;
    }
  }

  return { kind, records, errors };
}
