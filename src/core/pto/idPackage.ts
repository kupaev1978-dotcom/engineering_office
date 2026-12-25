import { getActTemplateMeta, getActSignatureSummary, type ExecutiveActRecord, type ProjectParticipantsTemplate } from './acts';
import { customerRequisiteFields, resolveCustomerDocTemplate, type CustomerDocTemplate } from './docTemplates';
import { evaluateConcreteMaturity, type ConcretePourLog } from './concreteMaturity';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from './model';
import { BATCH_STATUS_LABELS, type MaterialBatchRecord } from './workLogs';
import { buildActDocx, buildActXlsx } from './actExport';
import { buildDocx, buildXlsx, type DocxBlock, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import { createZip, utf8 } from '../../infrastructure/backup/zip';
import { base64ToBytes } from '../../infrastructure/media/imageCompression';

export interface SmartAosrDraft {
  workDescription: string;
  locationAxis: string;
  elementId: string;
  materialsAndCerts: string;
  testingAndSurveys: string;
  startDate: string;
  endDate: string;
  normComplianceRef: string;
  carriedAttachmentIds: string[];
  sourceLabel: string;
}

export function buildDraftActFromPourLog(args: {
  pour: ConcretePourLog;
  batches: readonly MaterialBatchRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
}): SmartAosrDraft {
  const ev = evaluateConcreteMaturity(args.pour);
  const matchedBatches = args.batches.filter(
    b => b.status !== 'rejected' && (!args.pour.elementId || !b.elementId || b.elementId === args.pour.elementId),
  );
  const matStr = matchedBatches.length > 0
    ? matchedBatches.map(b => `${b.materialName} (${b.targetClass || args.pour.concreteClass}, партия № ${b.batchNumber || '—'}, док. ${b.invoiceRef || '—'})`).join('; ')
    : `Бетонная смесь класса ${args.pour.concreteClass} (объём укладки ${args.pour.volumeM3} м³)`;

  const geoStr = args.geodeticPoints
    .filter(g => !args.pour.elementId || g.elementId === args.pour.elementId)
    .map(g => `Ось ${g.axisLabel}: ΔX=${g.dxMm} мм, ΔY=${g.dyMm} мм, ΔH=${g.dhMm} мм`)
    .join('; ');

  return {
    workDescription: `Бетонирование и уход за бетоном конструкции «${args.pour.structureName}» (класс ${args.pour.concreteClass}, объём ${args.pour.volumeM3} м³)`,
    locationAxis: args.pour.structureName,
    elementId: args.pour.elementId ?? '',
    materialsAndCerts: matStr,
    testingAndSurveys: `Журнал бетонирования и прогрева: зрелость ~${ev.estimatedPercentR28.toFixed(0)}% R28 (цель ${args.pour.targetStrengthPercent}%)${geoStr ? `. Геодезия: ${geoStr}` : ''}`,
    startDate: args.pour.pourDate,
    endDate: new Date().toISOString().slice(0, 10),
    normComplianceRef: 'СП 63.13330.2018, СП 70.13330.2012, ГОСТ 18105-2018',
    carriedAttachmentIds: [],
    sourceLabel: `из прогрева бетона (${args.pour.structureName})`,
  };
}

export function buildDraftActFromWorkItem(args: {
  item: WorkVolumeItem;
  batches: readonly MaterialBatchRecord[];
  elementLabel?: string;
}): SmartAosrDraft {
  const matStr = args.batches
    .filter(b => b.status !== 'rejected' && (!args.item.elementId || !b.elementId || b.elementId === args.item.elementId))
    .map(b => `${b.materialName} (партия ${b.batchNumber || '—'}, док. ${b.invoiceRef || '—'})`)
    .join('; ');

  return {
    workDescription: `${args.item.name} (шифр ${args.item.code}, выполнено ${args.item.completedQuantity} ${args.item.unitLabel} из ${args.item.plannedQuantity} ${args.item.unitLabel})`,
    locationAxis: args.elementLabel || '',
    elementId: args.item.elementId ?? '',
    materialsAndCerts: matStr || `По ведомости ВОР ${args.item.code} (расход ${args.item.actualMaterialQty || args.item.normativeMaterialQty} ${args.item.unitLabel})`,
    testingAndSurveys: args.item.note || 'Исполнительная схема, журнал работ КС-6а',
    startDate: args.item.createdAt.slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    normComplianceRef: 'СП 70.13330.2012, СП 48.13330.2019',
    carriedAttachmentIds: [],
    sourceLabel: `из позиции ВОР ${args.item.code}`,
  };
}

export function buildDraftActFromInspection(args: {
  inspection: FieldInspectionRecord;
}): SmartAosrDraft {
  return {
    workDescription: `${args.inspection.title}: ${args.inspection.description}`,
    locationAxis: args.inspection.locationAxis,
    elementId: args.inspection.elementId ?? '',
    materialsAndCerts: 'Применённые материалы согласно проекту и паспортам качества',
    testingAndSurveys: `Устранение замечания стройконтроля (${args.inspection.status === 'verified' ? 'проверено' : 'устранено'}), фотофиксация прилагается`,
    startDate: args.inspection.createdAt.slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    normComplianceRef: args.inspection.normativeRef || 'СП 48.13330.2019, СП 70.13330.2012',
    carriedAttachmentIds: [...args.inspection.attachmentIds],
    sourceLabel: `из замечания «${args.inspection.title}»`,
  };
}

export interface IdRegistryEntry {
  /** Стабильный ключ документа для статусов передачи (акт: id, партия: id и т.п.). */
  key: string;
  index: number;
  category: 'Акт ИД' | 'Паспорт / сертификат' | 'Геодезия' | 'Прогрев бетона' | 'Сварка';
  numberAndDate: string;
  title: string;
  statusLabel: string;
}

export interface IdCompletenessReport {
  entries: IdRegistryEntry[];
  missingChecklist: string[];
  signedActsCount: number;
  draftActsCount: number;
  batchCertsCount: number;
  completenessPercent: number;
}

/** Собирает опись (реестр) исполнительной документации и аудит «чего не хватает к закрытию этапа». */
export function buildIdCompletenessReport(args: {
  acts: readonly ExecutiveActRecord[];
  workItems: readonly WorkVolumeItem[];
  batches: readonly MaterialBatchRecord[];
  attachments: readonly FieldAttachment[];
  inspections: readonly FieldInspectionRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
}): IdCompletenessReport {
  const entries: IdRegistryEntry[] = [];
  let idx = 1;

  for (const act of args.acts) {
    const meta = getActTemplateMeta(act.templateId);
    const signatureSummary = getActSignatureSummary(act);
    entries.push({
      key: `act:${act.id}`,
      index: idx++,
      category: 'Акт ИД',
      numberAndDate: `№ ${act.actNumber} от ${act.actDate}`,
      title: `${meta.shortName}: ${act.workDescription}`,
      statusLabel: signatureSummary.allSigned ? 'Подписано всеми сторонами' : `Ждут подписи: ${signatureSummary.missingRoles.length}`,
    });
  }

  for (const batch of args.batches) {
    const certs = args.attachments.filter(a => a.ownerKind === 'batch' && a.ownerId === batch.id);
    entries.push({
      key: `batch:${batch.id}`,
      index: idx++,
      category: 'Паспорт / сертификат',
      numberAndDate: `${batch.batchNumber || 'б/н'} от ${batch.deliveryDate}`,
      title: `${batch.materialName} (${batch.supplier || 'поставщик не указан'}, файлов: ${certs.length})`,
      statusLabel: certs.length > 0 ? 'Скан приложен' : BATCH_STATUS_LABELS[batch.status],
    });
  }

  if (args.geodeticPoints.length > 0) {
    const failed = args.geodeticPoints.filter(g => !evaluateGeodeticPoint(g).passes).length;
    entries.push({
      key: 'geo:summary',
      index: idx++,
      category: 'Геодезия',
      numberAndDate: `${args.geodeticPoints.length} точек`,
      title: 'Исполнительная геодезическая схема по СП 70 / СП 126',
      statusLabel: failed === 0 ? 'В допуске' : `Отклонения (${failed})`,
    });
  }

  for (const pour of args.pourLogs) {
    const ev = evaluateConcreteMaturity(pour);
    entries.push({
      key: `pour:${pour.id}`,
      index: idx++,
      category: 'Прогрев бетона',
      numberAndDate: pour.pourDate,
      title: `${pour.structureName} (${pour.concreteClass}, ${pour.volumeM3} м³)`,
      statusLabel: ev.targetReached ? `Готов (~${ev.estimatedPercentR28.toFixed(0)}%)` : `Набор (~${ev.estimatedPercentR28.toFixed(0)}%)`,
    });
  }

  if (args.weldingLogs.length > 0) {
    const rework = args.weldingLogs.filter(w => w.result === 'rework').length;
    entries.push({
      key: 'weld:summary',
      index: idx++,
      category: 'Сварка',
      numberAndDate: `${args.weldingLogs.length} стыков`,
      title: 'Журнал сварочных работ и контроля ВИК/УЗК',
      statusLabel: rework === 0 ? 'Все стыки приняты' : `На исправлении: ${rework}`,
    });
  }

  const missingChecklist: string[] = [];
  const unsignedActs = args.acts
    .map(act => ({ act, summary: getActSignatureSummary(act) }))
    .filter(item => !item.summary.allSigned);
  if (unsignedActs.length > 0) {
    missingChecklist.push(
      `Не подписаны акты всеми сторонами (${unsignedActs.length} шт.): ${unsignedActs.map(({ act, summary }) => `№${act.actNumber} — ${summary.missingLabel}`).join('; ')}.`,
    );
  }
  const actsSignedByAll = args.acts.filter(act => getActSignatureSummary(act).allSigned).length;

  const actElementIds = new Set(args.acts.map(a => a.elementId).filter(Boolean));
  const acceptedWorkWithoutAct = args.workItems.filter(w => w.completedQuantity > 0 && w.elementId && !actElementIds.has(w.elementId));
  for (const wi of acceptedWorkWithoutAct) {
    missingChecklist.push(`По выполненной позиции ВОР ${wi.code} («${wi.name}») не оформлен АОСР на элемент.`);
  }
  if (args.workItems.some(w => w.completedQuantity > 0) && args.acts.length === 0) {
    missingChecklist.push('В ВОР зафиксированы выполненные работы, но по объекту нет ни одного акта АОСР/АООК.');
  }

  const batchesMissingScan = args.batches.filter(
    b => b.status !== 'rejected' && !args.attachments.some(a => a.ownerKind === 'batch' && a.ownerId === b.id),
  );
  if (batchesMissingScan.length > 0) {
    missingChecklist.push(`Нет скан-копий паспортов/сертификатов (PDF/фото) для партий (${batchesMissingScan.length}): ${batchesMissingScan.map(b => b.materialName).join(', ')}.`);
  }

  const openDefects = args.inspections.filter(i => i.kind === 'defect' && (i.status === 'open' || i.status === 'in_progress'));
  if (openDefects.length > 0) {
    missingChecklist.push(`Не закрыты замечания стройконтроля (${openDefects.length}): ${openDefects.map(d => d.title).join(', ')}.`);
  }

  const outOfTolGeo = args.geodeticPoints.filter(g => !evaluateGeodeticPoint(g).passes);
  if (outOfTolGeo.length > 0) {
    missingChecklist.push(`Есть геодезические превышения допуска (${outOfTolGeo.length}): ${outOfTolGeo.map(g => g.axisLabel).join(', ')}.`);
  }

  const reworkWelds = args.weldingLogs.filter(w => w.result === 'rework');
  if (reworkWelds.length > 0) {
    missingChecklist.push(`Не исправлены сварочные стыки (${reworkWelds.length}): ${reworkWelds.map(w => w.jointLocation).join(', ')}.`);
  }

  const totalChecks = Math.max(1, entries.length + missingChecklist.length);
  const completenessPercent = missingChecklist.length === 0 && entries.length > 0
    ? 100
    : Math.max(0, Math.round(((totalChecks - missingChecklist.length) / totalChecks) * 100));

  return {
    entries,
    missingChecklist,
    signedActsCount: actsSignedByAll,
    draftActsCount: args.acts.length - actsSignedByAll,
    batchCertsCount: args.attachments.filter(a => a.ownerKind === 'batch').length,
    completenessPercent,
  };
}

export function exportIdRegistryDocx(projectName: string, report: IdCompletenessReport, participants: ProjectParticipantsTemplate | null): Blob {
  const docTpl = resolveCustomerDocTemplate(participants);
  const reqFields = customerRequisiteFields(docTpl);
  const blocks: DocxBlock[] = [
    ...(docTpl.headerNote
      ? [{ kind: 'paragraph' as const, text: docTpl.headerNote, align: 'center' as const, bold: true, small: true }]
      : []),
    { kind: 'paragraph', text: 'ОПИСЬ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ · ГОСТ Р 21.101-2026', align: 'right', small: true },
    { kind: 'title', text: 'Реестр исполнительной документации для сдачи объекта', subtitle: `Объект: ${participants?.objectFullName || projectName}` },
    { kind: 'field', label: 'Застройщик / техн. заказчик', value: participants?.developerOrg || '—' },
    { kind: 'field', label: 'Генподрядчик', value: participants?.contractorOrg || '—' },
    ...reqFields.map(req => ({ kind: 'field' as const, label: req.label, value: req.value })),
    { kind: 'field', label: 'Готовность комплекта к сдаче этапа', value: `${report.completenessPercent}% (подписанных актов: ${report.signedActsCount}, паспортов: ${report.batchCertsCount})` },
    { kind: 'heading', text: '1. Перечень документов тома ИД', level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Раздел', 'Номер и дата', 'Наименование документа', 'Статус'],
      colWidthsPct: [7, 18, 19, 38, 18],
      rows: report.entries.length
        ? report.entries.map(e => [e.index, e.category, e.numberAndDate, e.title, e.statusLabel])
        : [['—', '—', '—', 'Документы пока не сформированы', '—']],
    },
    { kind: 'heading', text: '2. Проверка полноты комплекта (чего не хватает)', level: 1 },
    ...(report.missingChecklist.length > 0
      ? report.missingChecklist.map((item, idx) => ({ kind: 'paragraph' as const, text: `${idx + 1}. ${item}` }))
      : [{ kind: 'paragraph' as const, text: 'Все обязательные документы и сертификаты укомплектованы, незакрытых замечаний не выявлено.', bold: true }]),
  ];
  return buildDocx({ blocks });
}

export function exportIdRegistryXlsx(projectName: string, report: IdCompletenessReport): Blob {
  const regRows: XlsxSheetSpec['rows'] = [
    [{ value: `Опись исполнительной документации · ${projectName}`, style: 'banner' }, '', '', '', ''],
    [
      { value: '№ п/п', style: 'header' },
      { value: 'Раздел', style: 'header' },
      { value: 'Номер и дата', style: 'header' },
      { value: 'Наименование документа', style: 'header' },
      { value: 'Статус', style: 'header' },
    ],
    ...report.entries.map(e => [e.index, e.category, e.numberAndDate, e.title, e.statusLabel]),
  ];
  const gapRows: XlsxSheetSpec['rows'] = [
    [{ value: `Аудит готовности этапа (${report.completenessPercent}%)`, style: 'banner' }, ''],
    [{ value: '№', style: 'header' }, { value: 'Недостающий документ / замечание', style: 'header' }],
    ...(report.missingChecklist.length > 0
      ? report.missingChecklist.map((m, i) => [i + 1, m])
      : [[1, 'Комплект полностью укомплектован']]),
  ];
  return buildXlsx([
    { name: 'Опись ИД', colWidths: [8, 22, 20, 44, 18], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 4 }], rows: regRows },
    { name: 'Что не хватает', colWidths: [8, 68], merges: [{ sRow: 0, sCol: 0, eRow: 0, eCol: 1 }], rows: gapRows },
  ]);
}

/** Пакетная выгрузка выбранных актов в один .zip (Word + Excel + опись выбранных). */
export async function buildExecutiveActsBatchZip(args: {
  projectName: string;
  acts: readonly ExecutiveActRecord[];
  attachments: readonly FieldAttachment[];
  batches: readonly MaterialBatchRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  includeWord?: boolean;
  includeExcel?: boolean;
  docTemplate?: CustomerDocTemplate | null;
}): Promise<Blob> {
  const entries: Array<{ path: string; data: Uint8Array }> = [];
  for (const act of args.acts) {
    const safeNum = act.actNumber.replace(/[^\p{L}\p{N}-]+/gu, '_') || act.id.slice(0, 6);
    const actAtts = args.attachments.filter(a => act.attachmentIds.includes(a.id));
    if (args.includeWord !== false) {
      const docxBlob = buildActDocx(act, actAtts, args.docTemplate);
      entries.push({ path: `Word/${act.templateId}-${safeNum}.docx`, data: new Uint8Array(await docxBlob.arrayBuffer()) });
    }
    if (args.includeExcel !== false) {
      const xlsxBlob = buildActXlsx(act, {
        materialsList: args.batches.filter(b => !act.elementId || b.elementId === act.elementId),
        geodeticList: args.geodeticPoints.filter(g => !act.elementId || g.elementId === act.elementId),
        docTemplate: args.docTemplate,
      });
      entries.push({ path: `Excel/${act.templateId}-${safeNum}.xlsx`, data: new Uint8Array(await xlsxBlob.arrayBuffer()) });
    }
  }
  const zipBytes = createZip(entries);
  return new Blob([zipBytes], { type: 'application/zip' });
}

/** Полная сборка тома ИД объекта в единый ZIP-архив с подпапками (опись + акты + сертификаты/паспорта + фото). */
export async function buildFullIdPackageZip(args: {
  projectName: string;
  participants: ProjectParticipantsTemplate | null;
  acts: readonly ExecutiveActRecord[];
  workItems: readonly WorkVolumeItem[];
  batches: readonly MaterialBatchRecord[];
  attachments: readonly FieldAttachment[];
  inspections: readonly FieldInspectionRecord[];
  geodeticPoints: readonly GeodeticMeasurement[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
  docTemplate?: CustomerDocTemplate | null;
}): Promise<Blob> {
  const report = buildIdCompletenessReport(args);
  const entries: Array<{ path: string; data: Uint8Array }> = [
    { path: '01_Опись_ИД/Опись_ИД.docx', data: new Uint8Array(await exportIdRegistryDocx(args.projectName, report, args.participants).arrayBuffer()) },
    { path: '01_Опись_ИД/Опись_ИД.xlsx', data: new Uint8Array(await exportIdRegistryXlsx(args.projectName, report).arrayBuffer()) },
    { path: '01_Опись_ИД/Аудит_комплектности.txt', data: utf8.encode(report.missingChecklist.length ? report.missingChecklist.join('\n') : 'Комплект готов на 100%') },
  ];

  for (const act of args.acts) {
    const safeNum = act.actNumber.replace(/[^\p{L}\p{N}-]+/gu, '_') || act.id.slice(0, 6);
    const actAtts = args.attachments.filter(a => act.attachmentIds.includes(a.id));
    entries.push({
      path: `02_Акты_освидетельствования/${act.templateId}-N${safeNum}.docx`,
      data: new Uint8Array(await buildActDocx(act, actAtts, args.docTemplate).arrayBuffer()),
    });
    entries.push({
      path: `02_Акты_освидетельствования/${act.templateId}-N${safeNum}.xlsx`,
      data: new Uint8Array(await buildActXlsx(act, {
        materialsList: args.batches.filter(b => !act.elementId || b.elementId === act.elementId),
        geodeticList: args.geodeticPoints.filter(g => !act.elementId || g.elementId === act.elementId),
        docTemplate: args.docTemplate,
      }).arrayBuffer()),
    });
  }

  for (const att of args.attachments) {
    const bytes = base64ToBytes(att.dataBase64);
    if (att.ownerKind === 'batch' || att.ownerKind === 'act') {
      entries.push({ path: `03_Сертификаты_и_паспорта/${att.id.slice(0, 6)}_${att.fileName}`, data: bytes });
    } else if (att.ownerKind === 'scheme') {
      entries.push({ path: `05_Схемы/${att.fileName}`, data: bytes });
    } else if (att.ownerKind !== 'drawing' && att.ownerKind !== 'plan') {
      entries.push({ path: `04_Фотофиксация/${att.id.slice(0, 6)}_${att.fileName}`, data: bytes });
    }
  }

  const zipBytes = createZip(entries);
  return new Blob([zipBytes], { type: 'application/zip' });
}
