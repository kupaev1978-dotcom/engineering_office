import {
  buildReminderNotificationBody,
  buildReminderNotificationTitle,
  type ReminderItem,
} from '../../core/pto/reminders';

export type NotificationSupportState = 'unsupported' | 'default' | 'granted' | 'denied';

export function notificationSupportState(): NotificationSupportState {
  if (typeof Notification === 'undefined') return 'unsupported';
  const permission = Notification.permission;
  return permission === 'granted' || permission === 'denied' ? permission : 'default';
}

export async function requestNotificationPermission(): Promise<NotificationSupportState> {
  if (typeof Notification === 'undefined') return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result === 'granted' || result === 'denied' ? result : 'default';
  } catch {
    return notificationSupportState();
  }
}

export function showLocalReminderNotification(item: ReminderItem, projectName?: string): boolean {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    const notification = new Notification(buildReminderNotificationTitle(item), {
      body: buildReminderNotificationBody(item, projectName),
      tag: `eo-reminder-${item.recordId}`,
      icon: './favicon.png',
      badge: './favicon.png',
    });
    notification.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

function reminderShownKey(recordId: string, today: string): string {
  return `eo-reminder-shown:${recordId}:${today}`;
}

/** Показывает локальные уведомления по напоминаниям один раз в день для каждой записи. */
export function showReminderNotificationsOnce(
  items: readonly ReminderItem[],
  options?: { today?: string; projectName?: string },
): number {
  const today = options?.today ?? new Date().toISOString().slice(0, 10);
  let shown = 0;
  for (const item of items) {
    const key = reminderShownKey(item.recordId, today);
    try {
      if (window.localStorage.getItem(key) === '1') continue;
    } catch { /* ignore */ }
    if (!showLocalReminderNotification(item, options?.projectName)) continue;
    try { window.localStorage.setItem(key, '1'); } catch { /* ignore */ }
    shown += 1;
  }
  return shown;
}

/** Периодическая проверка напоминаний, пока приложение открыто. */
export function startReminderScheduler(args: {
  getItems: () => ReminderItem[];
  projectName?: string;
  intervalMs?: number;
}): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const run = () => {
    try {
      const items = args.getItems();
      if (items.length > 0) showReminderNotificationsOnce(items, { projectName: args.projectName });
    } catch {
      // игнорируем ошибки уведомлений
    }
  };
  run();
  const timer = window.setInterval(run, Math.max(15_000, args.intervalMs ?? 60_000));
  return () => window.clearInterval(timer);
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export interface WebPushSubscribeResult {
  supported: boolean;
  subscriptionJson?: string;
  error?: string;
}

/** Подписка на Web Push через PushManager с публичным VAPID-ключом пользователя. */
export async function subscribeWebPush(publicKey: string): Promise<WebPushSubscribeResult> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || typeof PushManager === 'undefined') {
    return { supported: false, error: 'Web Push не поддерживается этим браузером.' };
  }
  const key = publicKey.trim();
  if (!key) return { supported: false, error: 'Укажите публичный VAPID-ключ.' };
  try {
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key) as unknown as BufferSource,
      });
    }
    const json = JSON.stringify(subscription.toJSON(), null, 2);
    try { window.localStorage.setItem('eo-web-push-subscription', json); } catch { /* ignore */ }
    return { supported: true, subscriptionJson: json };
  } catch (error) {
    return {
      supported: false,
      error: error instanceof Error ? error.message : 'Не удалось оформить подписку Web Push.',
    };
  }
}

export function loadStoredWebPushSubscription(): string {
  try {
    return window.localStorage.getItem('eo-web-push-subscription') ?? '';
  } catch {
    return '';
  }
}
