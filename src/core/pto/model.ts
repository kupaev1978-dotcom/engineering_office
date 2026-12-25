export type WorkUnitLabel = 'м³' | 'м²' | 'м' | 'т' | 'кг' | 'шт';
export type InspectionKind = 'defect' | 'aosr' | 'input-control';
export type InspectionStatus = 'open' | 'in_progress' | 'resolved' | 'verified';

export interface WorkVolumeItem {
  id: string;
  projectId: string;
  elementId: string | null;
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  plannedQuantity: number;
  completedQuantity: number;
  normativeMaterialQty: number;
  actualMaterialQty: number;
  unitRateCost: number | null;
  /** Код укрупнённой расценки из справочника; null/undefined — ручная расценка. */
  rateCode?: string | null;
  sourceSolidId: string | null;
  sourceSolidRevision: number | null;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface FieldInspectionRecord {
  id: string;
  projectId: string;
  elementId: string | null;
  kind: InspectionKind;
  title: string;
  locationAxis: string;
  description: string;
  normativeRef: string;
  responsible: string;
  dueDate: string | null;
  status: InspectionStatus;
  attachmentIds: string[];
  createdAt: string;
  updatedAt: string;
  revision: number;
}

/** Стадия фото в паре «до/после». */
export type PhotoStage = 'before' | 'after';

/** Геометка точки съёмки. */
export interface PhotoGeo {
  lat: number;
  lon: number;
  accuracyM?: number | null;
  source?: 'exif' | 'gps' | 'manual';
}

/** Метаданные фотофиксации: место и время съёмки, привязка к объекту, альбом и пара «до/после». */
export interface PhotoCaptureMeta {
  capturedAt?: string;
  geo?: PhotoGeo | null;
  /** Ось / участок / захватка в осях. */
  axis?: string;
  /** Этаж / отметка. */
  level?: string;
  /** Конструктивный элемент проекта. */
  elementId?: string | null;
  /** Альбом по захватке. */
  album?: string;
  stage?: PhotoStage | null;
  comment?: string;
  author?: string;
  source?: 'camera' | 'file';
  /** Геометка или время подставлены из EXIF снимка. */
  exif?: boolean;
}

export interface FieldAttachment {
  id: string;
  projectId: string;
  ownerKind: 'inspection' | 'element' | 'batch' | 'act' | 'drawing' | 'scheme' | 'photo' | 'plan';
  ownerId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  dataBase64: string;
  createdAt: string;
  /** Данные фотофиксации 2.0 (для фото с площадки). */
  photo?: PhotoCaptureMeta;
  /** Метаданные листа плана (подложка PDF/растр, версия и формат страницы). */
  plan?: PlanSheetMeta;
}

/** Метаданные версии плана-подложки. */
export interface PlanSheetMeta {
  /** Общий идентификатор плана для всех его версий. */
  groupId: string;
  /** Название плана / марки листа. */
  name: string;
  /** Обозначение редакции: «Р-1», «Изм. 2» и т.п. */
  versionLabel: string;
  /** Число страниц PDF (для растрового плана — 1). */
  pageCount: number;
  /** Соотношение сторон страницы (ширина / высота). */
  pageAspect: number;
  importedAt?: string;
  importedBy?: string;
  note?: string;
}

/** Калибровка масштаба плана по эталонному отрезку. */
export interface PlanCalibration {
  x1Norm: number;
  y1Norm: number;
  x2Norm: number;
  y2Norm: number;
  /** Известное расстояние между точками, метры. */
  meters: number;
}

export interface WorkScheduleTask {
  id: string;
  projectId: string;
  workItemId: string | null;
  elementId: string | null;
  title: string;
  startDate: string;
  endDate: string;
  progressPercent: number;
  laborManHours: number;
  machineHours: number;
  assignedCrew: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface WeldingLogEntry {
  id: string;
  projectId: string;
  elementId: string | null;
  weldDate: string;
  jointLocation: string;
  steelGrade: string;
  electrodeOrWire: string;
  welderStamp: string;
  inspectionMethod: 'ВИК' | 'УЗК' | 'РК' | 'ВИК + УЗК';
  result: 'accepted' | 'rework';
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface DrawingMeasurement {
  id: string;
  label: string;
  x1Norm: number;
  y1Norm: number;
  x2Norm: number;
  y2Norm: number;
  lengthM: number;
  /** Страница плана/PDF (с 1); для растрового плана — 1. */
  page?: number;
}

export interface DrawingAnnotationPin {
  id: string;
  xNorm: number;
  yNorm: number;
  text: string;
  severity: 'info' | 'defect';
  /** Страница плана/PDF (с 1); для растрового плана — 1. */
  page?: number;
  /** Связанное замечание полевого журнала. */
  inspectionId?: string | null;
  /** Связанные фото (FieldAttachment.id). */
  photoIds?: string[];
  /** Порядковый номер пина на плане. */
  number?: number;
  author?: string;
  createdAt?: string;
}

export interface DrawingOverlayMarkup {
  id: string;
  projectId: string;
  attachmentId: string;
  title: string;
  pixelsPerMeter: number | null;
  measurements: DrawingMeasurement[];
  annotations: DrawingAnnotationPin[];
  createdAt: string;
  updatedAt: string;
  revision: number;
  /** Идентификатор плана (общий для всех версий). */
  planGroupId?: string;
  planName?: string;
  versionLabel?: string;
  pageAspect?: number;
  pageCount?: number;
  /** Предыдущая версия плана, от которой перенесены пины. */
  previousAttachmentId?: string | null;
  /** Калибровка масштаба плана. */
  calibration?: PlanCalibration | null;
  note?: string;
}

export const WORK_UNIT_LABELS: readonly WorkUnitLabel[] = ['м³', 'м²', 'м', 'т', 'кг', 'шт'];

export const INSPECTION_KIND_LABELS: Record<InspectionKind, string> = {
  defect: 'Замечание / дефект',
  aosr: 'Акт скрытых работ (АОСР)',
  'input-control': 'Входной контроль',
};

export const INSPECTION_STATUS_LABELS: Record<InspectionStatus, string> = {
  open: 'Открыто',
  in_progress: 'В работе',
  resolved: 'Устранено',
  verified: 'Принято / проверено',
};
