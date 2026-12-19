import type { WorkUnitLabel, WorkVolumeItem } from './model';

export type MaterialBatchStatus = 'pending' | 'accepted' | 'rejected';

export interface WorkAcceptanceEntry {
  id: string;
  projectId: string;
  workItemId: string;
  acceptedDate: string;
  quantity: number;
  actRef: string;
  performer: string;
  note: string;
  createdAt: string;
}

export interface MaterialBatchRecord {
  id: string;
  projectId: string;
  elementId: string | null;
  materialName: string;
  supplier: string;
  batchNumber: string;
  invoiceRef: string;
  deliveryDate: string;
  quantity: number;
  unitLabel: WorkUnitLabel;
  strength7dMPa: number | null;
  strength28dMPa: number | null;
  targetClass: string;
  status: MaterialBatchStatus;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export const BATCH_STATUS_LABELS: Record<MaterialBatchStatus, string> = {
  pending: 'На проверке',
  accepted: 'Принято (входной контроль)',
  rejected: 'Забраковано',
};

export function validateWorkAcceptance(entry: WorkAcceptanceEntry): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!entry.id?.trim() || !entry.projectId?.trim() || !entry.workItemId?.trim()) {
    errors.push('Укажите проект и позицию ВОР для акта приёмки.');
  }
  if (!entry.acceptedDate?.trim()) errors.push('Укажите дату приёмки.');
  if (!Number.isFinite(entry.quantity) || entry.quantity <= 0) errors.push('Принимаемый объём должен быть больше нуля.');
  return { valid: errors.length === 0, errors };
}

export function validateMaterialBatch(batch: MaterialBatchRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!batch.id?.trim() || !batch.projectId?.trim()) errors.push('Укажите проект и идентификатор партии.');
  if (!batch.materialName?.trim()) errors.push('Укажите наименование материала / изделия.');
  if (!Number.isFinite(batch.quantity) || batch.quantity <= 0) errors.push('Объём / количество партии должно быть больше нуля.');
  if (batch.strength7dMPa !== null && (!Number.isFinite(batch.strength7dMPa) || batch.strength7dMPa < 0)) {
    errors.push('Прочность на 7 сутки должна быть неотрицательной.');
  }
  if (batch.strength28dMPa !== null && (!Number.isFinite(batch.strength28dMPa) || batch.strength28dMPa < 0)) {
    errors.push('Прочность на 28 сутки должна быть неотрицательной.');
  }
  if (!['pending', 'accepted', 'rejected'].includes(batch.status)) errors.push('Неизвестный статус входного контроля.');
  if (!Number.isInteger(batch.revision) || batch.revision < 1) errors.push('Некорректный номер ревизии.');
  return { valid: errors.length === 0, errors };
}

export function sumAcceptancesForItem(
  acceptances: readonly WorkAcceptanceEntry[],
  workItemId: string,
  fromDate?: string,
  toDate?: string,
): number {
  let sum = 0;
  for (const entry of acceptances) {
    if (entry.workItemId !== workItemId) continue;
    if (fromDate && entry.acceptedDate < fromDate) continue;
    if (toDate && entry.acceptedDate > toDate) continue;
    sum += entry.quantity;
  }
  return sum;
}

export function acceptancesToCsv(
  acceptances: readonly WorkAcceptanceEntry[],
  workItems: readonly WorkVolumeItem[],
  fromDate?: string,
  toDate?: string,
): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const itemMap = new Map(workItems.map(w => [w.id, w]));
  const filtered = acceptances.filter(a => {
    if (fromDate && a.acceptedDate < fromDate) return false;
    if (toDate && a.acceptedDate > toDate) return false;
    return true;
  });
  const header = ['Дата', 'Код ВОР', 'Наименование работы', 'Объём', 'Ед.', 'Акт / документ', 'Исполнитель', 'Примечание'];
  const rows = filtered
    .slice()
    .sort((a, b) => a.acceptedDate.localeCompare(b.acceptedDate))
    .map(a => {
      const item = itemMap.get(a.workItemId);
      return [
        a.acceptedDate,
        item?.code ?? '—',
        item?.name ?? a.workItemId,
        a.quantity,
        item?.unitLabel ?? '',
        a.actRef,
        a.performer,
        a.note,
      ].map(esc).join(';');
    });
  return '\uFEFF' + [header.join(';'), ...rows].join('\n');
}
