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

export interface FieldAttachment {
  id: string;
  projectId: string;
  ownerKind: 'inspection' | 'element' | 'batch' | 'act' | 'drawing' | 'scheme';
  ownerId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  dataBase64: string;
  createdAt: string;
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
}

export interface DrawingAnnotationPin {
  id: string;
  xNorm: number;
  yNorm: number;
  text: string;
  severity: 'info' | 'defect';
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
