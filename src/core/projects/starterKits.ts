import { BUILTIN_TTK_TEMPLATES, createKokkFromTemplate, type KokkInspectionRecord, type TtkTemplate } from '../pto/ttkKokk';
import { createPprDocument, parseCrewSize, PPR_SECTIONS, type PprDocumentRecord } from '../pto/ppr';
import {
  emptyParticipantsTemplate,
  ensureActSignatures,
  getActTemplateMeta,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../pto/acts';
import { addDaysIso, createInspectionFromTypicalRemark, getTypicalRemark } from '../pto/typicalRemarks';
import {
  applyParticipantsToNotice,
  createConstructionNotice,
  type ConstructionNoticeRecord,
} from '../pto/notices';
import type { FieldInspectionRecord, WorkScheduleTask, WorkUnitLabel, WorkVolumeItem } from '../pto/model';
import type { MaterialBatchRecord } from '../pto/workLogs';
import {
  createTestReport,
  defaultTestReportNormRef,
  type TestReportRecord,
} from '../pto/testReports';
import { estimateUnitRate, matchEstimateRate, type EstimateRateEntry } from '../norms/estimateRates';
import {
  STARTER_KITS_INDUSTRIAL,
} from './starterKitsIndustrial';
import { STARTER_KITS_RESIDENTIAL } from './starterKitsResidential';
import { STARTER_KITS_PUBLIC } from './starterKitsPublic';
import { STARTER_KITS_INFRASTRUCTURE } from './starterKitsInfrastructure';
import { STARTER_KITS_MEP } from './starterKitsMep';
import { STARTER_KITS_RECONSTRUCTION } from './starterKitsReconstruction';
import {
  STARTER_KIT_CATEGORY_LABELS,
  type StarterKit,
  type StarterKitAct,
  type StarterKitCategory,
  type StarterKitTestReport,
} from './starterKitTypes';

export * from './starterKitTypes';

/** Все стартовые наборы объектов: демо-проекты и шаблоны по типам объектов. */
export const STARTER_KITS: readonly StarterKit[] = [
  ...STARTER_KITS_INDUSTRIAL,
  ...STARTER_KITS_RESIDENTIAL,
  ...STARTER_KITS_PUBLIC,
  ...STARTER_KITS_INFRASTRUCTURE,
  ...STARTER_KITS_MEP,
  ...STARTER_KITS_RECONSTRUCTION,
];

export function getStarterKit(id: string): StarterKit | null {
  return STARTER_KITS.find(kit => kit.id === id) ?? null;
}

export function searchStarterKits(query: string, category: StarterKitCategory | 'all' = 'all'): StarterKit[] {
  const q = query.trim().toLowerCase();
  return STARTER_KITS.filter(kit => {
    if (category !== 'all' && kit.category !== category) return false;
    if (!q) return true;
    const haystack = [
      kit.name,
      kit.objectName,
      kit.objectType,
      kit.description,
      kit.code,
      STARTER_KIT_CATEGORY_LABELS[kit.category],
      ...kit.tags,
    ].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

export interface StarterKitStats {
  works: number;
  elements: number;
  levels: number;
  scheduleTasks: number;
  durationDays: number;
  estimatedCost: number;
  kokk: number;
  kokkPoints: number;
  ttk: number;
  pprDocuments: number;
  acts: number;
  testReports: number;
  batches: number;
  notices: number;
  remarks: number;
  showcase: boolean;
}

export function starterKitStats(kit: StarterKit): StarterKitStats {
  const durationDays = kit.works.reduce((sum, work) => sum + Math.max(1, work.durationDays), 0);
  const estimatedCost = kit.works.reduce((sum, work) => sum + work.quantity * starterKitWorkUnitCost(work), 0);
  const kokkPoints = kit.kokk.reduce((sum, entry) => sum + (ttkById.get(entry.ttkId)?.checks.length ?? 0), 0);
  const testReports = kit.testReports?.length ? kit.testReports.length : autoStarterKitTestReports(kit).length;
  return {
    works: kit.works.length,
    elements: kit.elements.length,
    levels: kit.levels.length,
    scheduleTasks: kit.works.length,
    durationDays,
    estimatedCost,
    kokk: kit.kokk.length,
    kokkPoints,
    ttk: kit.ttkIds.length,
    pprDocuments: kit.ttkIds.length > 0 ? 2 : 1,
    acts: kit.acts.length,
    testReports,
    batches: kit.batches?.length ?? 0,
    notices: (kit.notices ?? ['start']).length,
    remarks: kit.remarks?.length ?? 0,
    showcase: Boolean(kit.showcase),
  };
}

/** Реквизиты участников стартового набора: заполнены шаблонно, пользователь уточняет под свой объект. */
export function buildStarterKitParticipants(
  projectId: string,
  objectName: string,
): ProjectParticipantsTemplate {
  const template = emptyParticipantsTemplate(projectId, objectName);
  return {
    ...template,
    developerOrg: 'ООО «Заказчик-Инвест»',
    contractorOrg: 'ООО «Генеральный подрядчик»',
    subcontractorOrg: 'ООО «Специализированный подрядчик»',
    designerOrg: 'ООО «Проектная мастерская»',
    repDeveloper: 'Смирнов А.В.',
    repDeveloperBasis: 'Приказ № 1 от 10.01.2026',
    repContractor: 'Иванов И.И.',
    repContractorBasis: 'Приказ № 2 от 10.01.2026',
    repContractorQuality: 'Петров П.П.',
    repContractorQualityBasis: 'Приказ № 3 от 10.01.2026',
    repDesigner: 'Сидоров С.С.',
    repDesignerBasis: 'Договор авторского надзора № 1-АН',
    repSubcontractor: 'Кузнецов К.К.',
    repSubcontractorBasis: 'Договор субподряда № 1-СП',
  };
}

export interface StarterKitElementRef {
  id: string;
  code: string;
  name: string;
}

export interface StarterKitBuildArgs {
  projectId: string;
  projectCode: string;
  projectName: string;
  objectName: string;
  objectAddress: string;
  /** Дата начала графика (ГГГГ-ММ-ДД); по умолчанию сегодня. */
  today?: string;
  elements: readonly StarterKitElementRef[];
  participants: ProjectParticipantsTemplate;
}

export interface StarterKitRecordSet {
  workItems: WorkVolumeItem[];
  scheduleTasks: WorkScheduleTask[];
  kokkInspections: KokkInspectionRecord[];
  pprDocuments: PprDocumentRecord[];
  acts: ExecutiveActRecord[];
  testReports: TestReportRecord[];
  batches: MaterialBatchRecord[];
  notices: ConstructionNoticeRecord[];
  inspections: FieldInspectionRecord[];
  ttkTemplateIds: string[];
}

const round2 = (value: number) => Number(value.toFixed(2));
const uid = () => globalThis.crypto.randomUUID();
const ttkById = new Map(BUILTIN_TTK_TEMPLATES.map(template => [template.id, template]));

/** Укрупнённая расценка из справочника для работы стартового набора. */
export function starterKitWorkRate(work: { name: string; unit: WorkUnitLabel }): EstimateRateEntry {
  return matchEstimateRate(work.name, work.unit);
}

/** Расценка за единицу для сметы стартового набора по базовому уровню цен (РФ, без НДС). */
export function starterKitWorkUnitCost(work: { name: string; unit: WorkUnitLabel }): number {
  return estimateUnitRate(starterKitWorkRate(work), 1, 1);
}

function normalizeConcreteClass(raw: string | undefined, fallback = 'B25'): string {
  const match = /B\s*(\d+(?:[.,]\d+)?)/i.exec(raw ?? '');
  if (!match) return fallback;
  return `B${match[1].replace(',', '.')}`;
}

function autoStarterKitTestReports(kit: StarterKit): StarterKitTestReport[] {
  const reports: StarterKitTestReport[] = [];
  const elementLabel = (code?: string | null): string => {
    const element = code ? kit.elements.find(item => item.code === code) : undefined;
    return element ? `${element.code} · ${element.name}` : kit.objectName;
  };
  const concreteWork = kit.works.find(work => work.unit === 'м³' && /бетон|фундамент|ростверк|каркас|перекрыт|плит|стен|мост|сва/i.test(work.name));
  if (concreteWork) {
    const batch = kit.batches?.find(item => /бетон|смесь/i.test(item.materialName));
    const concreteClass = normalizeConcreteClass(
      batch?.targetClass || /B\s*\d+/i.exec(batch?.materialName ?? '')?.[0],
      'B25',
    );
    const required = Number(concreteClass.slice(1)) || 25;
    reports.push({
      kind: 'concrete',
      element: concreteWork.element ?? kit.elements[0]?.code ?? null,
      locationAxis: elementLabel(concreteWork.element),
      concreteClass,
      batchNumber: batch?.batchNumber ?? 'П-01',
      sampleCount: 3,
      strength7dMPa: batch?.strength7MPa ?? round2(required * 0.74),
      strength28dMPa: batch?.strength28MPa ?? round2(required * 1.18),
      dateOffsetDays: 7,
      note: `Контроль прочности бетона по работе «${concreteWork.name}»`,
    });
  }
  const soilWork = kit.works.find(work => work.unit === 'м³' && /котлован|грунт|насып|засыпк|полотно|основани|подсыпк/i.test(work.name));
  if (soilWork) {
    reports.push({
      kind: 'soil',
      element: soilWork.element ?? null,
      locationAxis: elementLabel(soilWork.element),
      compactionFactor: 0.97,
      requiredCompactionFactor: 0.95,
      dateOffsetDays: 4,
      note: `Контроль уплотнения основания по работе «${soilWork.name}»`,
    });
  }
  const pressureWork = kit.works.find(work => /водоснабж|канализ|отоплен|теплоснабж|трубопровод|пожаротуш|испытан/i.test(work.name) && work.unit !== 'м²');
  if (pressureWork) {
    reports.push({
      kind: 'pressure',
      element: pressureWork.element ?? null,
      locationAxis: elementLabel(pressureWork.element),
      pressureKind: 'hydraulic',
      testPressureMPa: 1.0,
      holdMinutes: 10,
      pressureDropMPa: 0.02,
      allowedDropMPa: 0.05,
      dateOffsetDays: 10,
      note: `Гидравлическое испытание по работе «${pressureWork.name}»`,
    });
  }
  const electricWork = kit.works.find(work => /электр|кабел|освещен|слаботоч|заземлен|сигнализац/i.test(work.name));
  if (electricWork) {
    reports.push({
      kind: 'insulation',
      element: electricWork.element ?? null,
      locationAxis: elementLabel(electricWork.element),
      insulationResistanceMOhm: 1.2,
      requiredResistanceMOhm: 0.5,
      labName: 'Электротехническая лаборатория',
      dateOffsetDays: 12,
      note: `Измерение сопротивления изоляции по работе «${electricWork.name}»`,
    });
  }
  if (reports.length === 0) {
    const first = kit.works[0];
    reports.push({
      kind: 'concrete',
      element: first?.element ?? kit.elements[0]?.code ?? null,
      locationAxis: elementLabel(first?.element),
      concreteClass: 'B25',
      batchNumber: 'П-01',
      sampleCount: 3,
      strength7dMPa: 18.5,
      strength28dMPa: 29.5,
      dateOffsetDays: 7,
      note: `Контроль качества по работе «${first?.name ?? kit.objectName}»`,
    });
  }
  return reports.slice(0, 4);
}

function formatKokkNumber(value: number): string {
  return Number(value.toFixed(2)).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}

function kokkActualValue(entry: KokkInspectionRecord['entries'][number], index: number): string {
  const unit = entry.unitHint.trim().toLowerCase();
  const numbers = entry.tolerance.match(/\d+(?:[.,]\d+)?/g)
    ?.map(value => Number(value.replace(',', '.')))
    .filter(value => Number.isFinite(value)) ?? [];
  const first = numbers.find(value => value > 0);
  if (unit === 'k') return '0,96';
  if (unit === 'мм') {
    if (entry.tolerance.includes('±') && first !== undefined) return `±${formatKokkNumber(first)}`;
    if (/[≥>]|не менее/i.test(entry.tolerance) && first !== undefined) return formatKokkNumber(first + 2);
    if (first !== undefined) return String(Math.max(1, Math.round(first * 0.5)));
    return '5';
  }
  if (unit === '%') {
    if (/[≥>]|не менее/i.test(entry.tolerance) && first !== undefined) return formatKokkNumber(first * 1.2);
    if (first !== undefined) return formatKokkNumber(first * 0.5);
    return '0,4';
  }
  if (unit === 'м') return '0,005';
  if (unit === '1:m') return '1:1';
  if (unit === 'мпа') return '36,5';
  if (unit === 'шт') return String(Math.max(1, index + 1));
  if (unit.includes('кг/м²') || unit === 'м²' || unit === 'м³') return 'по проекту';
  if (['акт', 'док.', 'парт.', 'компл.'].includes(unit)) return 'Комплект ИД';
  return 'Соответствует проекту';
}

function fillKokkResults(args: {
  kit: StarterKit;
  record: KokkInspectionRecord;
  today: string;
  nowIso: string;
}): KokkInspectionRecord {
  const { kit, record, today, nowIso } = args;
  return {
    ...record,
    inspectionDate: today,
    overallStatus: 'passed',
    entries: record.entries.map((entry, index) => ({
      ...entry,
      actualValue: kokkActualValue(entry, index),
      status: 'passed' as const,
      comment: `Факт в пределах допуска (${entry.tolerance}); проверено по ТТК ${record.ttkCode}.`,
      checkedAt: nowIso,
    })),
    notes: `Карта КОКК заполнена по стартовому набору ${kit.code}${kit.showcase ? ' (флагманский набор)' : ''}: контрольные точки в допуске; фактические замеры подтвердить исполнительной схемой и журналом.`,
    updatedAt: nowIso,
  };
}

function starterKitActTexts(
  kit: StarterKit,
  spec: StarterKitAct,
  meta: ReturnType<typeof getActTemplateMeta>,
): Required<Pick<ExecutiveActRecord, 'workDescription' | 'projectDocsRef' | 'materialsAndCerts' | 'testingAndSurveys' | 'nextWorkAllowed' | 'attachmentsNote'>> {
  const element = spec.element ? kit.elements.find(item => item.code === spec.element) : undefined;
  const ttkCodes = kit.ttkIds
    .map(id => ttkById.get(id)?.code)
    .filter((code): code is string => Boolean(code));
  const rawBatches = kit.batches ?? [];
  const scopedBatches = spec.element
    ? rawBatches.filter(batch => !batch.element || batch.element === spec.element)
    : rawBatches;
  const batches = (scopedBatches.length > 0 ? scopedBatches : rawBatches).slice(0, 4);
  const materials = batches.map(batch => `${batch.materialName} (партия ${batch.batchNumber || '—'}, ${batch.supplier})`);
  return {
    workDescription: spec.workDescription?.trim()
      || `${spec.work}${element ? ` — элемент ${element.code} «${element.name}»` : ''}`,
    projectDocsRef: spec.projectDocsRef?.trim()
      || `Рабочая документация проекта (разделы КЖ/КМ/АР по элементу ${spec.element ?? 'объекта'}); ППР и ТТК: ${ttkCodes.slice(0, 4).join(', ') || 'по проекту'}; норматив: ${spec.norm?.trim() || meta.defaultNormRef}.`,
    materialsAndCerts: spec.materialsAndCerts?.trim()
      || (materials.length > 0
        ? `Входной контроль пройден (ЖВК): ${materials.join('; ')}. Паспорта и сертификаты — в приложении.`
        : `Материалы и изделия прошли входной контроль (ЖВК); паспорта и сертификаты — в приложении.`),
    testingAndSurveys: spec.testingAndSurveys?.trim()
      || `Исполнительная геодезическая схема (СП 126.13330); карты КОКК по ТТК ${ttkCodes.slice(0, 3).join(', ') || 'по проекту'}; протоколы испытаний — в приложении.`,
    nextWorkAllowed: spec.nextWorkAllowed?.trim()
      || `Разрешается производство последующих работ по захватке «${spec.axis}» после устранения замечаний стройконтроля.`,
    attachmentsNote: spec.attachmentsNote?.trim()
      || `Приложения: исполнительная схема; сертификаты и протоколы испытаний; карты КОКК${ttkCodes.length ? ` (${ttkCodes.join(', ')})` : ''}; фотофиксация скрытых работ.`,
  };
}

function fillStarterKitPprDocument(args: {
  doc: PprDocumentRecord;
  kit: StarterKit;
  args: StarterKitBuildArgs;
  today: string;
  durationDays: number;
  scheduleTasks: readonly WorkScheduleTask[];
  workItems: readonly WorkVolumeItem[];
  kokkInspections: readonly KokkInspectionRecord[];
  ttkTemplates: readonly TtkTemplate[];
  workKindTemplate?: TtkTemplate;
}): void {
  const { doc, kit, args: buildArgs, today, durationDays, scheduleTasks, workItems, kokkInspections, ttkTemplates, workKindTemplate } = args;
  const set = (id: keyof PprDocumentRecord['sections'], body: string) => {
    const current = doc.sections[id];
    doc.sections[id] = { enabled: current?.enabled ?? true, body: body.trim() };
  };
  const totalLabor = scheduleTasks.reduce((sum, task) => sum + task.laborManHours, 0);
  const totalMachine = scheduleTasks.reduce((sum, task) => sum + task.machineHours, 0);
  const peakCrew = scheduleTasks.reduce((max, task) => Math.max(max, parseCrewSize(task.assignedCrew)), 0);
  const crews = [...new Set(scheduleTasks.map(task => task.assignedCrew).filter(Boolean))];
  const planStart = scheduleTasks[0]?.startDate ?? today;
  const planEnd = scheduleTasks[scheduleTasks.length - 1]?.endDate ?? today;
  const batches = kit.batches ?? [];
  const testReportCount = kit.testReports?.length ? kit.testReports.length : autoStarterKitTestReports(kit).length;
  const kokkPoints = kokkInspections.reduce((sum, kokk) => sum + kokk.entries.length, 0);
  const passedKokk = kokkInspections.filter(kokk => kokk.overallStatus === 'passed').length;
  const allChecks = ttkTemplates.flatMap(template => template.checks);
  const stageCount = (stage: TtkTemplate['checks'][number]['stage']) => allChecks.filter(check => check.stage === stage).length;
  const safetyRules = [...new Set((workKindTemplate ? [workKindTemplate] : ttkTemplates).flatMap(template => template.safetyRules))];

  set('title', `ППР на объект «${kit.objectName}» (${kit.objectType}), адрес: ${buildArgs.objectAddress}. Застройщик: ${buildArgs.participants.developerOrg}; генподрядчик: ${buildArgs.participants.contractorOrg}; проектировщик: ${buildArgs.participants.designerOrg}.`);
  set('composition', `Состав ППР по СП 48.13330.2019: ${PPR_SECTIONS.map(section => `${section.number}. ${section.title}`).join('; ')}. В документ включены ВОР (${workItems.length} позиций), календарный план (${scheduleTasks.length} задач), ТТК (${ttkTemplates.length}), КОКК (${kokkInspections.length} карт, ${kokkPoints} контрольных точек), акты (${kit.acts.length}), протоколы испытаний (${testReportCount}), ЖВК (${batches.length}).`);
  set('characteristics', [
    `Объект: ${kit.objectName}.`,
    kit.description,
    `Тип объекта: ${kit.objectType}. Адрес: ${buildArgs.objectAddress}.`,
    `Здание / сооружение: ${kit.building.name} — ${kit.building.purpose}.`,
    `Календарный график: ${scheduleTasks.length} позиций, продолжительность ${durationDays} дн. (${planStart} — ${planEnd}).`,
    `Особые условия и теги объекта: ${kit.tags.join(', ')}.`,
  ].join('\n'));
  set('schedule', [
    `Календарный план производства работ на ${durationDays} дн. (${planStart} — ${planEnd}), задач: ${scheduleTasks.length}.`,
    ...scheduleTasks.map((task, index) => `${index + 1}. ${task.title} — с ${task.startDate} по ${task.endDate} (${task.assignedCrew}).`),
  ].join('\n'));
  set('siteplan', `Стройгенплан: объект «${kit.objectName}», ${buildArgs.objectAddress}. Въезд и выезд с существующей дороги, движение транспорта по утверждённой схеме; зоны складирования материалов и конструкций, стоянка техники и бытовой городок; ограждение площадки и опасных зон, временное электроснабжение и водоснабжение, пожарный пост. Опасные зоны работы крана, экскаватора и подъёмников обозначаются знаками и ограждаются.`);
  set('workers', `График движения рабочих: общие трудозатраты ${totalLabor.toFixed(1)} чел.-ч по ${scheduleTasks.length} задачам календарного плана; максимальная численность бригады ${peakCrew} чел.; состав звеньев: ${crews.slice(0, 6).join('; ')}${crews.length > 6 ? ' и др.' : ''}.`);
  set('machines', `График работы машин и механизмов: ${scheduleTasks.length} задач, суммарно ${totalMachine.toFixed(1)} маш.-ч. Машины и механизмы по ТТК: ${[...new Set(ttkTemplates.map(template => template.crewAndTools))].slice(0, 4).join('; ') || 'экскаватор, автокран, бетононасос — по ППР'}.`);
  set('materials', [
    `Потребность материалов и конструкций по ВОР (${workItems.length} позиций):`,
    ...workItems.map((item, index) => `${index + 1}. ${item.name} — ${item.plannedQuantity} ${item.unitLabel} (норма расхода ${item.normativeMaterialQty} ${item.unitLabel}).`),
    batches.length > 0
      ? `Запланированные партии входного контроля (ЖВК): ${batches.map(batch => `${batch.materialName} — партия ${batch.batchNumber} (${batch.quantity} ${batch.unitLabel})`).join('; ')}.`
      : 'Партии материалов и конструкций подтверждаются входным контролем (ЖВК) по мере поставки.',
  ].join('\n'));
  set('ttk', workKindTemplate
    ? [
      `${workKindTemplate.code} · ${workKindTemplate.title} (${workKindTemplate.normRef}).`,
      `Область применения: ${workKindTemplate.scopeConditions}`,
      `Состав звена и инструмент: ${workKindTemplate.crewAndTools}`,
      'Операции:',
      ...workKindTemplate.operations.map((operation, index) => `${index + 1}. ${operation}`),
      `Контрольных точек по ТТК: ${workKindTemplate.checks.length}.`,
    ].join('\n')
    : ttkTemplates.map(template => `${template.code} · ${template.title} — ${template.normRef}; контрольных точек: ${template.checks.length}.`).join('\n'));
  set('quality', [
    `Программа контроля качества: контрольных точек ${kokkPoints} по ${ttkTemplates.length} ТТК (входной контроль — ${stageCount('incoming')}, операционный — ${stageCount('operational')}, приёмочный — ${stageCount('acceptance')}).`,
    `Карт КОКК: ${kokkInspections.length}, заполнено с результатами: ${passedKokk}; партий входного контроля (ЖВК): ${batches.length}; протоколов испытаний: ${testReportCount}; геодезический контроль — СП 126.13330.`,
    allChecks.length > 0
      ? `Основные контролируемые параметры: ${allChecks.slice(0, 8).map(check => check.parameter).join('; ')}${allChecks.length > 8 ? ' и др.' : ''}.`
      : 'Контролируемые параметры назначаются по ТТК и рабочей документации.',
  ].join('\n'));
  set('safety', [
    'Охрана труда, пожарная и экологическая безопасность:',
    ...safetyRules.map((rule, index) => `${index + 1}. ${rule}`),
    'Общие требования: допуск персонала после инструктажа и проверки СИЗ; ограждение опасных зон и перепадов высот; наряд-допуск на огневые работы и работу на высоте; пожарная безопасность и наличие огнетушителей; своевременный вывоз строительного мусора и защита окружающей среды.',
  ].join('\n'));
  set('transport', `Схема движения транспорта и временные дороги: въезд на площадку по адресу ${buildArgs.objectAddress}; движение транспорта по утверждённой схеме с односторонним движением, разгрузка в отведённой зоне, запрет стоянки на путях эвакуации и в опасных зонах работы техники.`);
  set('attachments', `Приложения: ВОР (${workItems.length} позиций); календарный график (${scheduleTasks.length} задач); график движения рабочих; график работы машин и механизмов; график поступления материалов; ТТК (${ttkTemplates.length}); программа контроля качества (${kokkInspections.length} карт КОКК, ${kokkPoints} контрольных точек); исполнительные акты (${kit.acts.length}); протоколы испытаний (${testReportCount}); ЖВК (${batches.length}); извещения (${(kit.notices ?? ['start']).length}); замечания (${kit.remarks?.length ?? 0}); стройгенплан.`);
  set('acknowledgement', `Лист ознакомления: разработал (ПТО) — ${buildArgs.participants.repContractor || 'инженер ПТО'}; проверил качество — ${buildArgs.participants.repContractorQuality || 'стройконтроль'}; утвердил — ${buildArgs.participants.repDeveloper || 'заказчик'}; производитель работ — ${buildArgs.participants.repSubcontractor || buildArgs.participants.repContractor || 'прораб'}; ИТР и рабочие ознакомлены под подпись в журнале ознакомления на объекте.`);
}

function buildStarterKitTestReports(args: {
  kit: StarterKit;
  buildArgs: StarterKitBuildArgs;
  acts: readonly ExecutiveActRecord[];
  elementByCode: Map<string, StarterKitElementRef>;
  today: string;
  nowIso: string;
}): TestReportRecord[] {
  const { kit, buildArgs, acts, elementByCode, today, nowIso } = args;
  const specs = kit.testReports?.length ? kit.testReports : autoStarterKitTestReports(kit);
  return specs.map((spec, index) => {
    const element = spec.element ? elementByCode.get(spec.element) : undefined;
    const protocolDate = addDaysIso(today, spec.dateOffsetDays ?? Math.min(14, index * 2 + 3));
    const linkedAct = (element ? acts.find(act => act.elementId === element.id) : undefined)
      ?? acts.find(act => ['aosr-344', 'aosr-rd11', 'aook-344', 'aous-344'].includes(act.templateId));
    const base = createTestReport({
      projectId: buildArgs.projectId,
      projectName: buildArgs.projectName,
      objectName: buildArgs.objectName,
      kind: spec.kind,
      participants: buildArgs.participants,
      number: spec.protocolNumber ?? String(index + 1),
      today: protocolDate,
    });
    const record: TestReportRecord = {
      ...base,
      id: uid(),
      protocolDate,
      protocolNumber: spec.protocolNumber ?? String(index + 1),
      elementId: element?.id ?? null,
      actId: linkedAct?.id ?? null,
      locationAxis: spec.locationAxis?.trim() || (element ? `${element.code} · ${element.name}` : buildArgs.objectName),
      normRef: defaultTestReportNormRef(spec.kind),
      labName: spec.labName?.trim() || (spec.kind === 'insulation' ? 'Электротехническая лаборатория' : 'Строительная лаборатория (аккредитована)'),
      performer: spec.performer?.trim() || buildArgs.participants.repContractorQuality || buildArgs.participants.repContractor || 'Инженер стройконтроля',
      conclusion: spec.conclusion?.trim() || starterKitTestReportConclusion(spec),
      note: spec.note?.trim() || `Протокол стартового набора ${kit.code}; реквизиты и фактические замеры уточняются по журналу испытаний.`,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
    };
    if (spec.kind === 'concrete') {
      const cls = normalizeConcreteClass(spec.concreteClass, 'B25');
      const required = Number(cls.slice(1)) || 25;
      record.concreteClass = cls;
      record.batchNumber = spec.batchNumber?.trim() || 'П-01';
      record.sampleCount = spec.sampleCount ?? 3;
      record.strength7dMPa = spec.strength7dMPa ?? round2(required * 0.74);
      record.strength28dMPa = spec.strength28dMPa ?? round2(required * 1.18);
    } else if (spec.kind === 'pressure') {
      record.pressureKind = spec.pressureKind ?? 'hydraulic';
      record.testPressureMPa = spec.testPressureMPa ?? 1.0;
      record.holdMinutes = spec.holdMinutes ?? 10;
      record.pressureDropMPa = spec.pressureDropMPa ?? 0.02;
      record.allowedDropMPa = spec.allowedDropMPa ?? 0.05;
    } else if (spec.kind === 'insulation') {
      record.insulationResistanceMOhm = spec.insulationResistanceMOhm ?? 1.2;
      record.requiredResistanceMOhm = spec.requiredResistanceMOhm ?? 0.5;
    } else {
      record.compactionFactor = spec.compactionFactor ?? 0.97;
      record.requiredCompactionFactor = spec.requiredCompactionFactor ?? 0.95;
    }
    return record;
  });
}

function starterKitTestReportConclusion(spec: StarterKitTestReport): string {
  switch (spec.kind) {
    case 'concrete': {
      const cls = normalizeConcreteClass(spec.concreteClass, 'B25');
      return `Прочность бетона в проектном возрасте соответствует классу ${cls} (ГОСТ 18105-2018).`;
    }
    case 'pressure':
      return 'Испытание выдержано: падение давления не превышает допустимого (СП 73.13330.2016).';
    case 'insulation':
      return 'Сопротивление изоляции соответствует требованиям ПУЭ и проекту.';
    default:
      return 'Коэффициент уплотнения грунта соответствует проектному требованию (СП 45.13330.2017).';
  }
}

/** Собирает готовые записи проекта по стартовому набору: ВОР, график, КОКК, ППР, акты, протоколы испытаний, ЖВК, извещения и замечания. */
export function buildStarterKitRecords(kit: StarterKit, args: StarterKitBuildArgs): StarterKitRecordSet {
  const nowIso = new Date().toISOString();
  const today = args.today ?? nowIso.slice(0, 10);
  const elementByCode = new Map(args.elements.map(element => [element.code, element]));
  const elementIdOf = (code: string | null | undefined): string | null => (
    code ? elementByCode.get(code)?.id ?? null : null
  );

  const workItems: WorkVolumeItem[] = kit.works.map((work, index) => {
    const percent = Math.max(0, Math.min(100, work.completedPercent ?? 0));
    const completedQuantity = round2((work.quantity * percent) / 100);
    const rate = starterKitWorkRate(work);
    const unitCost = estimateUnitRate(rate, 1, 1);
    return {
      id: uid(),
      projectId: args.projectId,
      elementId: elementIdOf(work.element),
      code: `ВОР-${String(index + 1).padStart(2, '0')}`,
      name: work.name,
      unitLabel: work.unit,
      plannedQuantity: work.quantity,
      completedQuantity,
      normativeMaterialQty: round2(work.quantity * 1.02),
      actualMaterialQty: round2(completedQuantity * 1.03),
      unitRateCost: unitCost,
      rateCode: rate.id,
      sourceSolidId: null,
      sourceSolidRevision: null,
      note: `Стартовый набор ${kit.code} · расценка ${rate.code}`,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
    };
  });

  let cursor = 0;
  const scheduleTasks: WorkScheduleTask[] = kit.works.map((work, index) => {
    const durationDays = Math.max(1, Math.round(work.durationDays));
    const startOffset = cursor;
    const endOffset = cursor + durationDays - 1;
    cursor = endOffset + 1;
    const crewSize = Math.max(1, parseCrewSize(work.crew));
    const percent = Math.max(0, Math.min(100, work.completedPercent ?? 0));
    return {
      id: uid(),
      projectId: args.projectId,
      workItemId: workItems[index].id,
      elementId: elementIdOf(work.element),
      title: work.name,
      startDate: addDaysIso(today, startOffset),
      endDate: addDaysIso(today, endOffset),
      progressPercent: percent,
      laborManHours: durationDays * 8 * crewSize,
      machineHours: round2(durationDays * 8 * 0.35),
      assignedCrew: work.crew,
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
    };
  });

  const kokkInspections: KokkInspectionRecord[] = [];
  for (const entry of kit.kokk) {
    const template = ttkById.get(entry.ttkId);
    if (!template) continue;
    const record = createKokkFromTemplate({
      template,
      projectId: args.projectId,
      elementId: elementIdOf(entry.element),
      locationAxis: entry.axis,
      masterName: args.participants.repSubcontractor || 'Прораб',
      techSupervisionName: args.participants.repContractorQuality || 'Инженер стройконтроля',
    });
    kokkInspections.push(fillKokkResults({ kit, record, today, nowIso }));
  }

  const ttkTemplates = kit.ttkIds
    .map(id => ttkById.get(id))
    .filter((template): template is NonNullable<typeof template> => Boolean(template));

  const pprDocuments: PprDocumentRecord[] = [];
  const generalPpr = createPprDocument({
    projectId: args.projectId,
    kind: 'general',
    title: `ППР на ${kit.objectName}`,
  });
  generalPpr.ttkTemplateIds = ttkTemplates.map(template => template.id);
  fillStarterKitPprDocument({
    doc: generalPpr,
    kit,
    args,
    today,
    durationDays: cursor,
    scheduleTasks,
    workItems,
    kokkInspections,
    ttkTemplates,
  });
  pprDocuments.push(generalPpr);
  if (ttkTemplates.length > 0) {
    const workKindPpr = createPprDocument({
      projectId: args.projectId,
      kind: 'work-kind',
      template: ttkTemplates[0],
    });
    fillStarterKitPprDocument({
      doc: workKindPpr,
      kit,
      args,
      today,
      durationDays: cursor,
      scheduleTasks,
      workItems,
      kokkInspections,
      ttkTemplates,
      workKindTemplate: ttkTemplates[0],
    });
    pprDocuments.push(workKindPpr);
  }

  const participants = args.participants;
  const acts: ExecutiveActRecord[] = kit.acts.map((spec, index) => {
    const meta = getActTemplateMeta(spec.templateId);
    const actDate = today;
    const texts = starterKitActTexts(kit, spec, meta);
    const base: ExecutiveActRecord = {
      id: uid(),
      projectId: args.projectId,
      elementId: elementIdOf(spec.element),
      templateId: spec.templateId,
      actNumber: String(index + 1),
      actDate,
      objectName: args.objectName,
      locationAxis: spec.axis,
      workDescription: texts.workDescription,
      projectDocsRef: texts.projectDocsRef,
      materialsAndCerts: texts.materialsAndCerts,
      testingAndSurveys: texts.testingAndSurveys,
      startDate: addDaysIso(today, -Math.max(7, index * 2 + 3)),
      endDate: actDate,
      normComplianceRef: spec.norm?.trim() || meta.defaultNormRef,
      nextWorkAllowed: texts.nextWorkAllowed,
      attachmentsNote: texts.attachmentsNote,
      copiesCount: 3,
      developerOrg: participants.developerOrg,
      contractorOrg: participants.contractorOrg,
      subcontractorOrg: participants.subcontractorOrg,
      designerOrg: participants.designerOrg,
      repDeveloper: participants.repDeveloper,
      repDeveloperBasis: participants.repDeveloperBasis,
      repContractor: participants.repContractor,
      repContractorBasis: participants.repContractorBasis,
      repContractorQuality: participants.repContractorQuality,
      repContractorQualityBasis: participants.repContractorQualityBasis,
      repDesigner: participants.repDesigner,
      repDesignerBasis: participants.repDesignerBasis,
      repSubcontractor: participants.repSubcontractor,
      repSubcontractorBasis: participants.repSubcontractorBasis,
      attachmentIds: [],
      status: 'draft',
      createdAt: nowIso,
      updatedAt: nowIso,
      revision: 1,
    };
    return { ...base, signatures: ensureActSignatures(base) };
  });

  const testReports = buildStarterKitTestReports({
    kit,
    buildArgs: args,
    acts,
    elementByCode,
    today,
    nowIso,
  });

  const batches: MaterialBatchRecord[] = (kit.batches ?? []).map((batch, index) => ({
    id: uid(),
    projectId: args.projectId,
    elementId: elementIdOf(batch.element),
    materialName: batch.materialName,
    supplier: batch.supplier,
    batchNumber: batch.batchNumber,
    invoiceRef: `№ ${index + 1}`,
    deliveryDate: addDaysIso(today, -3),
    quantity: batch.quantity,
    unitLabel: batch.unitLabel,
    strength7dMPa: batch.strength7MPa ?? null,
    strength28dMPa: batch.strength28MPa ?? null,
    targetClass: batch.targetClass ?? '',
    status: 'accepted',
    note: `Партия стартового набора ${kit.code} — проверьте документы качества`,
    createdAt: nowIso,
    updatedAt: nowIso,
    revision: 1,
  }));

  const notices: ConstructionNoticeRecord[] = (kit.notices ?? ['start']).map((kind, index) => {
    const created = createConstructionNotice({
      projectId: args.projectId,
      projectName: args.projectName,
      objectName: args.objectName,
      objectAddress: args.objectAddress,
      participants,
      kind,
      number: index + 1,
      today,
    });
    const applied = applyParticipantsToNotice(created, participants, args.objectName, args.objectAddress);
    return {
      ...applied,
      noticeDate: today,
      eventDate: today,
      workScope: `${kit.objectType}: ${kit.objectName}`,
    };
  });

  const inspections: FieldInspectionRecord[] = [];
  for (const remark of kit.remarks ?? []) {
    const template = getTypicalRemark(remark.remarkId);
    if (!template) continue;
    const element = remark.element ? kit.elements.find(item => item.code === remark.element) : undefined;
    inspections.push(createInspectionFromTypicalRemark({
      template,
      projectId: args.projectId,
      today,
      elementId: elementIdOf(remark.element),
      locationAxis: remark.axis,
      title: remark.title?.trim() || undefined,
      description: remark.description?.trim()
        || `${template.description} Место контроля: ${remark.axis}${element ? `, элемент ${element.code} «${element.name}»` : ''}.`,
      normativeRef: remark.normativeRef?.trim() || undefined,
      responsible: remark.responsible?.trim() || undefined,
      dueDate: remark.dueDays !== undefined ? addDaysIso(today, remark.dueDays) : undefined,
    }));
  }

  return {
    workItems,
    scheduleTasks,
    kokkInspections,
    pprDocuments,
    acts,
    testReports,
    batches,
    notices,
    inspections,
    ttkTemplateIds: ttkTemplates.map(template => template.id),
  };
}

/** Перечень документов, которые уже заполнены и лежат внутри стартового набора. */
export function starterKitDocumentSummary(kit: StarterKit): string {
  const stats = starterKitStats(kit);
  return `Документы в наборе: ВОР — ${stats.works} поз., календарный график — ${stats.scheduleTasks} задач, акты — ${stats.acts} (с заполненными формулировками), протоколы испытаний — ${stats.testReports}, карты КОКК — ${stats.kokk} (${stats.kokkPoints} проверок с результатами), ППР — ${stats.pprDocuments} (разделы заполнены), ТТК — ${stats.ttk}, ЖВК — ${stats.batches}, извещения — ${stats.notices}, замечания — ${stats.remarks} (с описанием).`;
}

/** Краткий текст о составе созданного набора для уведомления пользователю. */
export function describeStarterKitResult(kit: StarterKit): string {
  const stats = starterKitStats(kit);
  const flagship = kit.showcase ? ' · флагманский набор, готов к показу' : '';
  return `${kit.name}: ВОР ${stats.works}, график ${stats.scheduleTasks} задач (${stats.durationDays} дн.), КОКК ${stats.kokk} карт (${stats.kokkPoints} проверок), ТТК ${stats.ttk}, ППР ${stats.pprDocuments}, акты ${stats.acts}, протоколы испытаний ${stats.testReports}${flagship}. ${starterKitDocumentSummary(kit)}`;
}
