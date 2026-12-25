import { INSPECTION_STATUS_LABELS, type FieldInspectionRecord, type InspectionStatus } from './model';

export interface ReminderItem {
  recordId: string;
  kind: FieldInspectionRecord['kind'];
  title: string;
  locationAxis: string;
  responsible: string;
  status: InspectionStatus;
  dueDate: string;
  daysLeft: number;
  overdue: boolean;
}

export function isoDateDiffDays(targetIso: string, todayIso: string): number | null {
  const target = /^(\d{4})-(\d{2})-(\d{2})$/.exec(targetIso);
  const today = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso);
  if (!target || !today) return null;
  const targetMs = Date.UTC(Number(target[1]), Number(target[2]) - 1, Number(target[3]));
  const todayMs = Date.UTC(Number(today[1]), Number(today[2]) - 1, Number(today[3]));
  return Math.round((targetMs - todayMs) / 86400000);
}

/** Напоминания по открытым замечаниям: просроченные и со сроком в ближайшие дни. */
export function collectInspectionReminders(
  inspections: readonly FieldInspectionRecord[],
  options?: { today?: string; horizonDays?: number },
): ReminderItem[] {
  const today = options?.today ?? new Date().toISOString().slice(0, 10);
  const horizon = options?.horizonDays ?? 3;
  const items: ReminderItem[] = [];
  for (const record of inspections) {
    if (record.status !== 'open' && record.status !== 'in_progress') continue;
    if (!record.dueDate) continue;
    const daysLeft = isoDateDiffDays(record.dueDate, today);
    if (daysLeft === null || daysLeft > horizon) continue;
    items.push({
      recordId: record.id,
      kind: record.kind,
      title: record.title,
      locationAxis: record.locationAxis,
      responsible: record.responsible,
      status: record.status,
      dueDate: record.dueDate,
      daysLeft,
      overdue: daysLeft < 0,
    });
  }
  return items.sort((left, right) =>
    left.daysLeft - right.daysLeft || left.title.localeCompare(right.title, 'ru'));
}

export function reminderText(item: Pick<ReminderItem, 'daysLeft' | 'overdue' | 'dueDate' | 'status'>): string {
  const status = INSPECTION_STATUS_LABELS[item.status];
  if (item.overdue) return `Просрочено на ${Math.abs(item.daysLeft)} дн. (срок ${item.dueDate}, ${status})`;
  if (item.daysLeft === 0) return `Срок устранения сегодня (${item.dueDate}, ${status})`;
  return `Срок через ${item.daysLeft} дн. (${item.dueDate}, ${status})`;
}

export function buildReminderNotificationTitle(item: ReminderItem): string {
  return item.overdue ? `Просрочено: ${item.title}` : `Напоминание: ${item.title}`;
}

export function buildReminderNotificationBody(item: ReminderItem, projectName?: string): string {
  return [reminderText(item), item.responsible, projectName].filter(Boolean).join(' · ');
}

export function buildReminderDigest(items: readonly ReminderItem[], today: string): string {
  if (items.length === 0) return `Напоминаний на ${today} нет: сроки замечаний не подходят.`;
  const lines = [`Напоминания на ${today}: просрочено ${items.filter(item => item.overdue).length}, всего ${items.length}.`];
  for (const item of items.slice(0, 20)) {
    lines.push(`• ${item.title} — ${reminderText(item)}${item.responsible ? ` · ${item.responsible}` : ''}`);
  }
  if (items.length > 20) lines.push(`…и ещё ${items.length - 20}.`);
  return lines.join('\n');
}
