import { BUILTIN_TTK_TEMPLATES, createKokkFromTemplate, type KokkInspectionRecord } from '../pto/ttkKokk';
import { createPprDocument, parseCrewSize, type PprDocumentRecord } from '../pto/ppr';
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
  type StarterKitCategory,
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
  ttk: number;
  pprDocuments: number;
  acts: number;
  batches: number;
  notices: number;
  remarks: number;
}

export function starterKitStats(kit: StarterKit): StarterKitStats {
  const durationDays = kit.works.reduce((sum, work) => sum + Math.max(1, work.durationDays), 0);
  const estimatedCost = kit.works.reduce((sum, work) => sum + work.quantity * starterKitWorkUnitCost(work), 0);
  return {
    works: kit.works.length,
    elements: kit.elements.length,
    levels: kit.levels.length,
    scheduleTasks: kit.works.length,
    durationDays,
    estimatedCost,
    kokk: kit.kokk.length,
    ttk: kit.ttkIds.length,
    pprDocuments: kit.ttkIds.length > 0 ? 2 : 1,
    acts: kit.acts.length,
    batches: kit.batches?.length ?? 0,
    notices: (kit.notices ?? ['start']).length,
    remarks: kit.remarks?.length ?? 0,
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

/** Собирает готовые записи проекта по стартовому набору: ВОР, график, КОКК, ППР, акты, ЖВК, извещения. */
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
    kokkInspections.push({ ...record, inspectionDate: today });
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
  generalPpr.sections.characteristics.body = [
    `Объект: ${kit.objectName}.`,
    kit.description,
    `Тип объекта: ${kit.objectType}. Адрес: ${args.objectAddress}.`,
    `Календарный график: ${scheduleTasks.length} позиций, продолжительность ${cursor} дн.`,
  ].join('\n');
  generalPpr.sections.schedule.body = scheduleTasks
    .map((task, index) => `${index + 1}. ${task.title} — с ${task.startDate} по ${task.endDate} (${task.assignedCrew}).`)
    .join('\n');
  generalPpr.sections.materials.body = workItems
    .map((item, index) => `${index + 1}. ${item.name} — ${item.plannedQuantity} ${item.unitLabel} (потребность материалов по ВОР).`)
    .join('\n');
  generalPpr.sections.transport.body = 'Въезд на площадку с существующей дороги, разгрузка на отведённой площадке, движение транспорта по утверждённой схеме.';
  generalPpr.sections.attachments.body = `Приложения: ТТК (${ttkTemplates.map(template => template.code).join(', ') || 'по библиотеке'}); программа контроля качества; календарный график; стройгенплан.`;
  pprDocuments.push(generalPpr);
  if (ttkTemplates.length > 0) {
    pprDocuments.push(createPprDocument({
      projectId: args.projectId,
      kind: 'work-kind',
      template: ttkTemplates[0],
    }));
  }

  const participants = args.participants;
  const acts: ExecutiveActRecord[] = kit.acts.map((spec, index) => {
    const meta = getActTemplateMeta(spec.templateId);
    const actDate = today;
    const base: ExecutiveActRecord = {
      id: uid(),
      projectId: args.projectId,
      elementId: elementIdOf(spec.element),
      templateId: spec.templateId,
      actNumber: String(index + 1),
      actDate,
      objectName: args.objectName,
      locationAxis: spec.axis,
      workDescription: spec.work,
      projectDocsRef: 'Рабочая документация проекта, раздел КЖ/КМ',
      materialsAndCerts: 'Паспорта и сертификаты качества — в журнале входного контроля (ЖВК)',
      testingAndSurveys: 'Исполнительная геодезическая схема — прилагается',
      startDate: addDaysIso(today, -Math.max(7, index * 2 + 3)),
      endDate: actDate,
      normComplianceRef: spec.norm?.trim() || meta.defaultNormRef,
      nextWorkAllowed: 'Разрешается производство последующих работ',
      attachmentsNote: 'Схемы, сертификаты и протоколы — по описи приложений',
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
    inspections.push(createInspectionFromTypicalRemark({
      template,
      projectId: args.projectId,
      today,
      elementId: elementIdOf(remark.element),
      locationAxis: remark.axis,
    }));
  }

  return {
    workItems,
    scheduleTasks,
    kokkInspections,
    pprDocuments,
    acts,
    batches,
    notices,
    inspections,
    ttkTemplateIds: ttkTemplates.map(template => template.id),
  };
}

/** Краткий текст о составе созданного набора для уведомления пользователю. */
export function describeStarterKitResult(kit: StarterKit): string {
  const stats = starterKitStats(kit);
  return `${kit.name}: ВОР ${stats.works}, график ${stats.scheduleTasks} задач (${stats.durationDays} дн.), КОКК ${stats.kokk}, ТТК ${stats.ttk}, ППР ${stats.pprDocuments}, акты ${stats.acts}`;
}
