import type { SolidModel } from '../geometry/solids/model';
import type { GeometryModel } from '../geometry/model';
import type { CalculationTask } from '../calculations/model';
import type { FieldInspectionRecord, DrawingOverlayMarkup, WeldingLogEntry, WorkScheduleTask, WorkVolumeItem } from './model';

export interface PtoValidationResult {
  valid: boolean;
  errors: string[];
}

export interface WorkScheduleSummary {
  itemCount: number;
  plannedCost: number | null;
  completedCost: number | null;
  completionByCostPercent: number | null;
  averageVolumeProgressPercent: number;
  materialVarianceTotal: number;
  overconsumedItems: number;
}

const hasText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const nonNeg = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function validateWorkVolumeItem(item: WorkVolumeItem): PtoValidationResult {
  const errors: string[] = [];
  if (!hasText(item.id) || !hasText(item.projectId)) errors.push('Укажите проект и идентификатор позиции.');
  if (!hasText(item.name)) errors.push('Укажите наименование работы или позиции ВОР.');
  if (!['м³', 'м²', 'м', 'т', 'кг', 'шт'].includes(item.unitLabel)) errors.push('Недопустимая единица измерения.');
  if (!nonNeg(item.plannedQuantity) || !nonNeg(item.completedQuantity)) errors.push('Объёмы должны быть неотрицательными числами.');
  if (!nonNeg(item.normativeMaterialQty) || !nonNeg(item.actualMaterialQty)) errors.push('Расход материалов должен быть неотрицательным числом.');
  if (item.unitRateCost !== null && !nonNeg(item.unitRateCost)) errors.push('Расценка должна быть неотрицательной.');
  if (!Number.isInteger(item.revision) || item.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

export function validateFieldInspection(record: FieldInspectionRecord): PtoValidationResult {
  const errors: string[] = [];
  if (!hasText(record.id) || !hasText(record.projectId)) errors.push('Укажите проект и идентификатор записи.');
  if (!['defect', 'aosr', 'input-control'].includes(record.kind)) errors.push('Неизвестный тип записи журнала.');
  if (!['open', 'in_progress', 'resolved', 'verified'].includes(record.status)) errors.push('Неизвестный статус записи.');
  if (!hasText(record.title)) errors.push('Укажите заголовок замечания или акта.');
  if (!Array.isArray(record.attachmentIds)) errors.push('Некорректный список вложений.');
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

export function summarizeWorkSchedule(items: readonly WorkVolumeItem[]): WorkScheduleSummary {
  if (items.length === 0) {
    return {
      itemCount: 0,
      plannedCost: null,
      completedCost: null,
      completionByCostPercent: null,
      averageVolumeProgressPercent: 0,
      materialVarianceTotal: 0,
      overconsumedItems: 0,
    };
  }
  let hasAllRates = true;
  let plannedCost = 0;
  let completedCost = 0;
  let progressSum = 0;
  let progressCount = 0;
  let materialVarianceTotal = 0;
  let overconsumedItems = 0;

  for (const item of items) {
    if (item.unitRateCost === null) {
      hasAllRates = false;
    } else {
      plannedCost += item.plannedQuantity * item.unitRateCost;
      completedCost += item.completedQuantity * item.unitRateCost;
    }
    if (item.plannedQuantity > 0) {
      progressSum += Math.min(100, (item.completedQuantity / item.plannedQuantity) * 100);
      progressCount += 1;
    }
    const variance = item.actualMaterialQty - item.normativeMaterialQty;
    materialVarianceTotal += variance;
    if (variance > 1e-9) overconsumedItems += 1;
  }

  return {
    itemCount: items.length,
    plannedCost: hasAllRates ? plannedCost : null,
    completedCost: hasAllRates ? completedCost : null,
    completionByCostPercent: hasAllRates && plannedCost > 0 ? (completedCost / plannedCost) * 100 : null,
    averageVolumeProgressPercent: progressCount > 0 ? progressSum / progressCount : 0,
    materialVarianceTotal,
    overconsumedItems,
  };
}

export function buildWorkItemsFromSolids(
  solids: readonly SolidModel[],
  existingItems: readonly WorkVolumeItem[],
  projectId: string,
): WorkVolumeItem[] {
  const existingSolidIds = new Set(existingItems.map(item => item.sourceSolidId).filter(Boolean));
  const now = new Date().toISOString();
  const created: WorkVolumeItem[] = [];

  for (const solid of solids) {
    if (solid.projectId !== projectId || existingSolidIds.has(solid.id)) continue;
    const ratePerM3 = solid.unitPricePerM3Snapshot;
    created.push({
      id: globalThis.crypto.randomUUID(),
      projectId,
      elementId: solid.elementId,
      code: `ВОР-${existingItems.length + created.length + 1}`,
      name: `${solid.name} (${solid.materialNameSnapshot})`,
      unitLabel: 'м³',
      plannedQuantity: Number(solid.metrics.volumeM3.toFixed(4)),
      completedQuantity: 0,
      normativeMaterialQty: Number(solid.metrics.volumeM3.toFixed(4)),
      actualMaterialQty: 0,
      unitRateCost: ratePerM3,
      sourceSolidId: solid.id,
      sourceSolidRevision: solid.revision,
      note: `Импорт из 3D-модели р${solid.revision}; расчётная масса ${solid.metrics.massKg.toFixed(1)} кг`,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    });
  }
  return created;
}

export function workScheduleToCsv(items: readonly WorkVolumeItem[]): string {
  const esc = (v: string | number | null) => {
    const s = v === null ? '' : String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Код', 'Наименование', 'Ед.', 'План', 'Факт', 'Выполнение %', 'Норма мат.', 'Факт мат.', 'Перерасход', 'Расценка', 'Примечание'];
  const rows = items.map(item => {
    const pct = item.plannedQuantity > 0 ? ((item.completedQuantity / item.plannedQuantity) * 100).toFixed(1) : '0';
    const diff = (item.actualMaterialQty - item.normativeMaterialQty).toFixed(3);
    return [
      item.code, item.name, item.unitLabel, item.plannedQuantity, item.completedQuantity, pct,
      item.normativeMaterialQty, item.actualMaterialQty, diff, item.unitRateCost, item.note,
    ].map(esc).join(';');
  });
  return '\uFEFF' + [header.join(';'), ...rows].join('\n');
}

export interface StaleWorkItemReport {
  item: WorkVolumeItem;
  solid: SolidModel;
  previousRevision: number;
  currentVolumeM3: number;
}

/** Находит позиции ВОР, связанные с 3D-моделями, которые получили новую ревизию. */
export function findStaleWorkItems(
  workItems: readonly WorkVolumeItem[],
  solids: readonly SolidModel[],
): StaleWorkItemReport[] {
  const solidMap = new Map(solids.map(s => [s.id, s]));
  const stale: StaleWorkItemReport[] = [];
  for (const item of workItems) {
    if (!item.sourceSolidId || item.sourceSolidRevision === null) continue;
    const solid = solidMap.get(item.sourceSolidId);
    if (!solid) continue;
    if (solid.revision > item.sourceSolidRevision) {
      stale.push({
        item,
        solid,
        previousRevision: item.sourceSolidRevision,
        currentVolumeM3: Number(solid.metrics.volumeM3.toFixed(4)),
      });
    }
  }
  return stale;
}

/** Обновляет плановый объём и норму расхода в устаревших позициях ВОР по актуальной ревизии 3D-модели. */
export function syncWorkItemsWithSolids(
  workItems: readonly WorkVolumeItem[],
  solids: readonly SolidModel[],
): WorkVolumeItem[] {
  const stale = findStaleWorkItems(workItems, solids);
  if (!stale.length) return [];
  const now = new Date().toISOString();
  return stale.map(({ item, solid, currentVolumeM3 }) => ({
    ...item,
    plannedQuantity: currentVolumeM3,
    normativeMaterialQty: currentVolumeM3,
    unitRateCost: solid.unitPricePerM3Snapshot ?? item.unitRateCost,
    sourceSolidRevision: solid.revision,
    note: `Обновлено из 3D-модели «${solid.name}» р${solid.revision} (${solid.metrics.massKg.toFixed(1)} кг)`,
    updatedAt: now,
    revision: item.revision + 1,
  }));
}

export interface StaleCalculationReport {
  task: CalculationTask;
  sourceName: string;
  referencedRevision: number;
  latestRevision: number;
}

/** Выявляет расчётные задачи, ссылающиеся на устаревшие ревизии геометрии или 3D-тел. */
export function findStaleCalculationTasks(
  tasks: readonly CalculationTask[],
  geometries: readonly GeometryModel[],
  solids: readonly SolidModel[],
): StaleCalculationReport[] {
  const geomMap = new Map(geometries.map(g => [g.id, g]));
  const solidMap = new Map(solids.map(s => [s.id, s]));
  const reports: StaleCalculationReport[] = [];

  for (const task of tasks) {
    const refs = task.currentSnapshot?.geometryReferences ?? task.geometryReferences ?? [];
    for (const ref of refs) {
      const latest = ref.sourceKind === 'solid'
        ? solidMap.get(ref.sourceId)?.revision
        : geomMap.get(ref.sourceId)?.revision;
      if (latest !== undefined && latest > ref.revision) {
        reports.push({
          task,
          sourceName: ref.sourceName,
          referencedRevision: ref.revision,
          latestRevision: latest,
        });
        break;
      }
    }
  }
  return reports;
}

export function validateWorkScheduleTask(task: WorkScheduleTask): PtoValidationResult {
  const errors: string[] = [];
  if (!hasText(task.id) || !hasText(task.projectId)) errors.push('Укажите проект и идентификатор задачи графика.');
  if (!hasText(task.title)) errors.push('Укажите наименование задачи графика.');
  if (!hasText(task.startDate) || !hasText(task.endDate)) errors.push('Укажите плановые даты начала и окончания.');
  if (hasText(task.startDate) && hasText(task.endDate) && task.startDate > task.endDate) errors.push('Дата начала не может быть позже даты окончания.');
  if (!nonNeg(task.progressPercent) || task.progressPercent > 100) errors.push('Процент выполнения должен быть в диапазоне 0…100.');
  if (!nonNeg(task.laborManHours) || !nonNeg(task.machineHours)) errors.push('Трудозатраты и машиночасы не могут быть отрицательными.');
  if (!Number.isInteger(task.revision) || task.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

export function validateWeldingLogEntry(entry: WeldingLogEntry): PtoValidationResult {
  const errors: string[] = [];
  if (!hasText(entry.id) || !hasText(entry.projectId)) errors.push('Укажите проект и идентификатор записи журнала сварки.');
  if (!hasText(entry.weldDate)) errors.push('Укажите дату сварки.');
  if (!hasText(entry.jointLocation)) errors.push('Укажите номер/расположение стыка.');
  if (!hasText(entry.steelGrade)) errors.push('Укажите марку стали.');
  if (!hasText(entry.electrodeOrWire)) errors.push('Укажите электрод или сварочную проволоку.');
  if (!hasText(entry.welderStamp)) errors.push('Укажите клеймо сварщика.');
  if (!['ВИК', 'УЗК', 'РК', 'ВИК + УЗК'].includes(entry.inspectionMethod)) errors.push('Неизвестный метод контроля сварного шва.');
  if (!['accepted', 'rework'].includes(entry.result)) errors.push('Неизвестный результат контроля сварного шва.');
  if (!Number.isInteger(entry.revision) || entry.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

export function validateDrawingOverlayMarkup(markup: DrawingOverlayMarkup): PtoValidationResult {
  const errors: string[] = [];
  if (!hasText(markup.id) || !hasText(markup.projectId)) errors.push('Укажите проект и идентификатор разметки чертежа.');
  if (!hasText(markup.attachmentId)) errors.push('Не указан файл подложки чертежа.');
  if (!hasText(markup.title)) errors.push('Укажите заголовок разметки.');
  if (markup.pixelsPerMeter !== null && (!Number.isFinite(markup.pixelsPerMeter) || markup.pixelsPerMeter <= 0)) {
    errors.push('Масштаб пикселей на метр должен быть положительным числом.');
  }
  if (!Number.isInteger(markup.revision) || markup.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

