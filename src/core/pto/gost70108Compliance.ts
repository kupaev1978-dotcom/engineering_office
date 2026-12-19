import { buildDocx, buildXlsx, type DocxBlock, type XlsxSheetSpec } from '../../infrastructure/export/ooxml';
import type { ConstructionElement } from '../projects/model';
import type { ExecutiveActRecord } from './acts';
import type { ConcretePourLog } from './concreteMaturity';
import type { GeodeticMeasurement } from './geodeticSurvey';
import type { FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from './model';
import type { KokkInspectionRecord } from './ttkKokk';
import type { MaterialBatchRecord } from './workLogs';

export interface IdElementTrafficRow {
  elementId: string;
  elementCode: string;
  elementName: string;
  hasJvkAccepted: boolean;
  hasKokkPassed: boolean;
  hasPourOrWeldingDone: boolean;
  hasGeodeticDone: boolean;
  openDefectsCount: number;
  hasAosrSigned: boolean;
  readinessPct: number;
  trafficStatus: 'ready' | 'partial' | 'blocked';
}

export interface IdTrafficLightSummary {
  rows: IdElementTrafficRow[];
  readyCount: number;
  partialCount: number;
  blockedCount: number;
  overallCompletionPct: number;
}

/**
 * «Светофор комплектности ИД» (ГОСТ Р 70108-2025): сводит готовность по каждой конструкции проекта.
 */
export function buildIdTrafficLightMatrix(args: {
  elements: readonly ConstructionElement[];
  batches: readonly MaterialBatchRecord[];
  kokkList: readonly KokkInspectionRecord[];
  pourLogs: readonly ConcretePourLog[];
  weldingLogs: readonly WeldingLogEntry[];
  geodeticPoints: readonly GeodeticMeasurement[];
  inspections: readonly FieldInspectionRecord[];
  acts: readonly ExecutiveActRecord[];
}): IdTrafficLightSummary {
  const rows: IdElementTrafficRow[] = args.elements.map(el => {
    const hasJvkAccepted = args.batches.some(b => b.elementId === el.id && b.status === 'accepted');
    const hasKokkPassed = args.kokkList.some(k => k.elementId === el.id && k.overallStatus === 'passed');
    const hasPourOrWeldingDone =
      args.pourLogs.some(p => p.elementId === el.id) ||
      args.weldingLogs.some(w => w.elementId === el.id && w.result === 'accepted');
    const hasGeodeticDone = args.geodeticPoints.some(g => g.elementId === el.id);
    const openDefectsCount = args.inspections.filter(
      ins => ins.elementId === el.id && ins.status !== 'verified',
    ).length;
    const hasAosrSigned = args.acts.some(a => a.elementId === el.id);

    const gates = [
      hasJvkAccepted,
      hasKokkPassed,
      hasPourOrWeldingDone,
      hasGeodeticDone,
      openDefectsCount === 0,
      hasAosrSigned,
    ];
    const done = gates.filter(Boolean).length;
    const readinessPct = Math.round((done / gates.length) * 100);
    const trafficStatus: IdElementTrafficRow['trafficStatus'] =
      openDefectsCount > 0 ? 'blocked' : readinessPct === 100 ? 'ready' : 'partial';

    return {
      elementId: el.id,
      elementCode: el.code,
      elementName: el.name,
      hasJvkAccepted,
      hasKokkPassed,
      hasPourOrWeldingDone,
      hasGeodeticDone,
      openDefectsCount,
      hasAosrSigned,
      readinessPct,
      trafficStatus,
    };
  });

  const readyCount = rows.filter(r => r.trafficStatus === 'ready').length;
  const partialCount = rows.filter(r => r.trafficStatus === 'partial').length;
  const blockedCount = rows.filter(r => r.trafficStatus === 'blocked').length;
  const overallCompletionPct = rows.length > 0
    ? Math.round(rows.reduce((s, r) => s + r.readinessPct, 0) / rows.length)
    : 0;

  return { rows, readyCount, partialCount, blockedCount, overallCompletionPct };
}

/**
 * Автосборка АООК (Акта освидетельствования ответственных конструкций, Приказ № 344/пр)
 * на основании перечня закрытых/оформленных АОСР участка/этажа.
 */
export function buildAookFromAosrRecords(args: {
  projectId: string;
  aookNumber: string;
  structureLabel: string;
  selectedAosrActs: readonly ExecutiveActRecord[];
  geodeticCount: number;
  labNote?: string;
}): ExecutiveActRecord {
  if (args.selectedAosrActs.length === 0) {
    throw new Error('Выберите хотя бы 1 оформленный АОСР для включения в АООК.');
  }
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const first = args.selectedAosrActs[0];
  const actRefs = args.selectedAosrActs.map(a => `АОСР № ${a.actNumber} от ${a.actDate} (${a.workDescription})`).join('; ');
  const mats = [...new Set(args.selectedAosrActs.map(a => a.materialsAndCerts).filter(Boolean))].join('; ');
  const norms = [...new Set(args.selectedAosrActs.map(a => a.normComplianceRef).filter(Boolean))].join(', ') || 'СП 63.13330, СП 70.13330';
  const startDates = args.selectedAosrActs.map(a => a.startDate).filter(Boolean).sort();
  const endDates = args.selectedAosrActs.map(a => a.endDate).filter(Boolean).sort();
  const attachmentIds = [...new Set(args.selectedAosrActs.flatMap(a => a.attachmentIds))];

  return {
    ...first,
    id: crypto.randomUUID(),
    projectId: args.projectId,
    elementId: first.elementId ?? null,
    templateId: 'aook-344',
    actNumber: args.aookNumber.trim() || `АООК-${today}`,
    actDate: today,
    workDescription: args.structureLabel.trim() || `Ответственные конструкции (на основании ${args.selectedAosrActs.length} АОСР)`,
    locationAxis: first.locationAxis || 'Оси проекта',
    projectDocsRef: first.projectDocsRef || 'Рабочая документация КЖ/КМ',
    materialsAndCerts: mats || 'См. реестр сертификатов в составе входящих АОСР',
    testingAndSurveys: [
      `Предъявлены АОСР: ${actRefs}`,
      args.geodeticCount > 0 ? `Исполнительная геодезическая схема (${args.geodeticCount} точек)` : '',
      args.labNote ? `Лаборатория: ${args.labNote}` : '',
    ].filter(Boolean).join('; '),
    normComplianceRef: norms,
    nextWorkAllowed: 'Разрешается нагружение конструкций и выполнение последующих строительно-монтажных работ по графику.',
    startDate: startDates[0] || today,
    endDate: endDates[endDates.length - 1] || today,
    attachmentsNote: `Входящие АОСР (${args.selectedAosrActs.length} шт.), исполнительные схемы, протоколы испытаний.`,
    attachmentIds,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

export interface Gost70108InventoryItem {
  index: number;
  category: string;
  docNumber: string;
  docDate: string;
  title: string;
  pagesEstimate: number;
  fileFormat: string;
}

export function buildGost70108Inventory(args: {
  acts: readonly ExecutiveActRecord[];
  kokkList: readonly KokkInspectionRecord[];
  batches: readonly MaterialBatchRecord[];
  pourLogs: readonly ConcretePourLog[];
  geodeticPoints: readonly GeodeticMeasurement[];
  weldingLogs: readonly WeldingLogEntry[];
  workItems: readonly WorkVolumeItem[];
}): Gost70108InventoryItem[] {
  const items: Gost70108InventoryItem[] = [];
  let n = 1;

  for (const act of args.acts) {
    items.push({
      index: n++,
      category: act.templateId === 'aook-344' ? 'АООК (№ 344/пр)' : 'АОСР (№ 344/пр)',
      docNumber: act.actNumber,
      docDate: act.actDate,
      title: `${act.workDescription} (${act.locationAxis})`,
      pagesEstimate: Math.max(2, 2 + act.attachmentIds.length),
      fileFormat: 'XML / DOCX / PDF',
    });
  }
  for (const kokk of args.kokkList) {
    items.push({
      index: n++,
      category: 'Карта КОКК',
      docNumber: kokk.ttkCode,
      docDate: kokk.inspectionDate,
      title: `${kokk.ttkTitle} — ${kokk.locationAxis}`,
      pagesEstimate: 2,
      fileFormat: 'DOCX / PDF',
    });
  }
  if (args.geodeticPoints.length > 0) {
    items.push({
      index: n++,
      category: 'Исполнит. геодезическая схема',
      docNumber: 'ИГС-1',
      docDate: args.geodeticPoints[0].measuredDate,
      title: `Сводная исполнительная схема по осям и отметкам (${args.geodeticPoints.length} точек, СП 70)`,
      pagesEstimate: 1,
      fileFormat: 'DXF / PDF',
    });
  }
  for (const pour of args.pourLogs) {
    items.push({
      index: n++,
      category: 'Журнал бетонирования (ЖБР)',
      docNumber: `ЖБР-${pour.pourDate}`,
      docDate: pour.pourDate,
      title: `Укладка и прогрев ${pour.structureName} (${pour.concreteClass}, ${pour.volumeM3} м³)`,
      pagesEstimate: 1,
      fileFormat: 'XML / PDF',
    });
  }
  if (args.weldingLogs.length > 0) {
    items.push({
      index: n++,
      category: 'Журнал сварочных работ',
      docNumber: 'ЖСР-1',
      docDate: args.weldingLogs[0].weldDate,
      title: `Реестр монтажных сварных соединений ВИК/УЗК (${args.weldingLogs.length} стыков)`,
      pagesEstimate: Math.max(1, Math.ceil(args.weldingLogs.length / 15)),
      fileFormat: 'XML / PDF',
    });
  }
  for (const b of args.batches.filter(x => x.status === 'accepted')) {
    items.push({
      index: n++,
      category: 'Паспорт / Сертификат (ЖВК)',
      docNumber: b.invoiceRef || b.batchNumber || 'б/н',
      docDate: b.deliveryDate,
      title: `${b.materialName} (${b.quantity} ${b.unitLabel}, ${b.supplier || 'поставщик'})`,
      pagesEstimate: 1,
      fileFormat: 'PDF / XML ЖВК',
    });
  }
  if (args.workItems.length > 0) {
    items.push({
      index: n++,
      category: 'ВОР / КС-6а / М-29',
      docNumber: 'ВОР-М29',
      docDate: new Date().toISOString().slice(0, 10),
      title: `Сводная ведомость объёмов работ и списания материалов (${args.workItems.length} позиций)`,
      pagesEstimate: Math.max(1, Math.ceil(args.workItems.length / 25)),
      fileFormat: 'XLSX',
    });
  }
  return items;
}

export function buildGost70108InventoryDocx(projectName: string, items: readonly Gost70108InventoryItem[]): Blob {
  const totalPages = items.reduce((s, i) => s + i.pagesEstimate, 0);
  const blocks: DocxBlock[] = [
    { kind: 'title', text: 'ОПИСЬ И РЕЕСТР ТОМА ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ', subtitle: `По ГОСТ Р 70108-2025 и Приказам Минстроя РФ № 344/пр, № 1026/пр` },
    { kind: 'field', label: 'Объект строительства', value: projectName },
    { kind: 'field', label: 'Всего документов / ориентировочно листов', value: `${items.length} док. / ${totalPages} л.` },
    {
      kind: 'table',
      headers: ['№', 'Вид документа ИД', 'Номер / шифр', 'Дата', 'Наименование / участок', 'Листов', 'Формат'],
      rows: items.map(it => [it.index, it.category, it.docNumber, it.docDate, it.title, it.pagesEstimate, it.fileFormat]),
    },
    {
      kind: 'signatures',
      items: [
        { role: 'Сдал: Инженер ПТО (подрядчик)', signer: '____________________' },
        { role: 'Принял: Строительный контроль (заказчик)', signer: '____________________' },
      ],
    },
  ];
  return buildDocx({ blocks, landscape: true });
}

export function buildGost70108InventoryXlsx(projectName: string, items: readonly Gost70108InventoryItem[]): Blob {
  const sheet: XlsxSheetSpec = {
    name: 'Опись ИД ГОСТ 70108-2025',
    colWidths: [6, 26, 16, 13, 48, 10, 16],
    rows: [
      [{ value: `РЕЕСТР ТОМА ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ (ГОСТ Р 70108-2025) — ${projectName}`, style: 'banner' }, null, null, null, null, null, null],
      [
        { value: '№', style: 'header' },
        { value: 'Вид документа', style: 'header' },
        { value: 'Номер', style: 'header' },
        { value: 'Дата', style: 'header' },
        { value: 'Наименование документа и участок', style: 'header' },
        { value: 'Листов', style: 'header' },
        { value: 'Формат', style: 'header' },
      ],
      ...items.map(it => [it.index, it.category, it.docNumber, it.docDate, it.title, it.pagesEstimate, it.fileFormat]),
    ],
  };
  return buildXlsx([sheet]);
}
