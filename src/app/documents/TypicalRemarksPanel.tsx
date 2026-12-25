import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, ClipboardList, Copy, Mic, Plus } from 'lucide-react';
import type { ConstructionElement } from '../../core/projects/model';
import {
  INSPECTION_STATUS_LABELS,
  type FieldInspectionRecord,
} from '../../core/pto/model';
import { validateFieldInspection } from '../../core/pto/operations';
import {
  TYPICAL_REMARKS,
  TYPICAL_REMARK_CATEGORIES,
  TYPICAL_REMARK_CATEGORY_LABELS,
  createInspectionFromTypicalRemark,
  searchTypicalRemarks,
  typicalRemarkDueDate,
  type TypicalRemarkCategory,
  type TypicalRemarkTemplate,
} from '../../core/pto/typicalRemarks';
import {
  buildReminderDigest,
  collectInspectionReminders,
  reminderText,
} from '../../core/pto/reminders';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import {
  isVoiceInputSupported,
  startVoiceInput,
  type VoiceInputSession,
} from '../../infrastructure/speech/voiceInput';
import {
  loadStoredWebPushSubscription,
  notificationSupportState,
  requestNotificationPermission,
  showReminderNotificationsOnce,
  startReminderScheduler,
  subscribeWebPush,
  type NotificationSupportState,
} from '../../infrastructure/notifications/reminders';

const stamp = () => new Date().toISOString();
const todayIso = () => new Date().toISOString().slice(0, 10);

const PERMISSION_LABELS: Record<NotificationSupportState, string> = {
  unsupported: 'Не поддерживается браузером',
  default: 'Разрешение не запрошено',
  granted: 'Уведомления разрешены',
  denied: 'Уведомления запрещены',
};

/** Экран «Типовые замечания и напоминания»: библиотека формулировок, голосовой ввод, напоминания и Web Push. */
export function TypicalRemarksPanel({
  projectId,
  projectName,
  elements,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [inspections, setInspections] = useState<FieldInspectionRecord[]>([]);
  const inspectionsRef = useRef<FieldInspectionRecord[]>([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<TypicalRemarkCategory | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: '',
    description: '',
    normativeRef: '',
    responsible: '',
    dueDate: '',
    elementId: '',
    locationAxis: '',
  });
  const [listening, setListening] = useState<'title' | 'description' | null>(null);
  const voiceRef = useRef<VoiceInputSession | null>(null);
  const [busy, setBusy] = useState(false);
  const [permission, setPermission] = useState<NotificationSupportState>(() => notificationSupportState());
  const [vapidKey, setVapidKey] = useState('');
  const [subscriptionJson, setSubscriptionJson] = useState('');
  const [pushBusy, setPushBusy] = useState(false);

  const today = todayIso();
  const selectedTemplate = useMemo(
    () => TYPICAL_REMARKS.find(template => template.id === selectedId) ?? null,
    [selectedId],
  );
  const filteredTemplates = useMemo(
    () => searchTypicalRemarks(search, category),
    [search, category],
  );
  const reminders = useMemo(
    () => collectInspectionReminders(inspections, { today, horizonDays: 3 }),
    [inspections, today],
  );
  const remindersRef = useRef(reminders);
  remindersRef.current = reminders;

  const loadInspections = async (): Promise<void> => {
    if (!projectId) {
      setInspections([]);
      return;
    }
    const rows = await ptoRepository.listInspections(projectId);
    inspectionsRef.current = rows;
    setInspections(rows);
  };

  useEffect(() => {
    void loadInspections().catch(() => onNotify('Не удалось загрузить замечания проекта.'));
    setPermission(notificationSupportState());
    setSelectedId(null);
    setForm({ title: '', description: '', normativeRef: '', responsible: '', dueDate: '', elementId: '', locationAxis: '' });
  }, [projectId]);

  useEffect(() => {
    try {
      setVapidKey(window.localStorage.getItem('eo-web-push-vapid') ?? '');
      setSubscriptionJson(loadStoredWebPushSubscription());
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    inspectionsRef.current = inspections;
  }, [inspections]);

  useEffect(() => {
    if (!projectId) return undefined;
    const stop = startReminderScheduler({
      getItems: () => remindersRef.current,
      projectName,
      intervalMs: 60_000,
    });
    return stop;
  }, [projectId, projectName]);

  useEffect(() => {
    if (projectId && notificationSupportState() === 'granted' && reminders.length > 0) {
      showReminderNotificationsOnce(reminders, { today, projectName });
    }
  }, [reminders, today, projectName, projectId]);

  useEffect(() => () => {
    voiceRef.current?.stop();
    voiceRef.current = null;
  }, []);

  const patchForm = (patch: Partial<typeof form>) => setForm(previous => ({ ...previous, ...patch }));

  const selectTemplate = (template: TypicalRemarkTemplate) => {
    setSelectedId(template.id);
    setForm({
      title: template.title,
      description: template.description,
      normativeRef: template.normativeRef,
      responsible: template.defaultResponsible,
      dueDate: typicalRemarkDueDate(template, today),
      elementId: '',
      locationAxis: '',
    });
    window.setTimeout(() => {
      const editor = document.getElementById('typical-remark-editor');
      if (editor) editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const startVoice = (target: 'title' | 'description') => {
    if (listening) {
      voiceRef.current?.stop();
      voiceRef.current = null;
      setListening(null);
      return;
    }
    if (!isVoiceInputSupported()) {
      onNotify('Голосовой ввод не поддерживается этим браузером — введите текст вручную.');
      return;
    }
    setListening(target);
    const session = startVoiceInput({
      onResult: text => {
        setForm(previous => {
          const current = target === 'title' ? previous.title : previous.description;
          const next = current.trim() ? `${current.trim()} ${text}` : text;
          return { ...previous, [target]: next };
        });
      },
      onError: message => onNotify(message),
      onEnd: () => {
        setListening(null);
        voiceRef.current = null;
      },
    }, { lang: 'ru-RU' });
    if (!session) {
      setListening(null);
      return;
    }
    voiceRef.current = session;
  };

  const saveRemark = async (): Promise<void> => {
    if (!projectId || !selectedTemplate) return;
    const record = createInspectionFromTypicalRemark({
      template: selectedTemplate,
      projectId,
      today,
      now: stamp(),
      elementId: form.elementId || null,
      locationAxis: form.locationAxis,
      title: form.title,
      description: form.description,
      normativeRef: form.normativeRef,
      responsible: form.responsible,
      dueDate: form.dueDate || null,
    });
    const validation = validateFieldInspection(record);
    if (!validation.valid) {
      onNotify(validation.errors.join(' '));
      return;
    }
    setBusy(true);
    try {
      await ptoRepository.saveInspection(record);
      await loadInspections();
      await onChanged?.();
      onNotify(`Замечание «${record.title}» создано, срок устранения ${record.dueDate}.`);
      setSelectedId(null);
      setForm({ title: '', description: '', normativeRef: '', responsible: '', dueDate: '', elementId: '', locationAxis: '' });
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить замечание.');
    } finally {
      setBusy(false);
    }
  };

  const enableNotifications = async (): Promise<void> => {
    const state = await requestNotificationPermission();
    setPermission(state);
    if (state === 'granted') {
      const shown = showReminderNotificationsOnce(reminders, { today, projectName });
      onNotify(shown > 0
        ? `Уведомления включены, показано напоминаний: ${shown}.`
        : 'Уведомления включены. Напоминания будут приходить при открытом приложении и PWA.');
    } else if (state === 'denied') {
      onNotify('Уведомления запрещены в настройках браузера или устройства.');
    } else if (state === 'unsupported') {
      onNotify('Этот браузер не поддерживает локальные уведомления.');
    }
  };

  const checkRemindersNow = (): void => {
    if (notificationSupportState() !== 'granted') {
      onNotify(buildReminderDigest(reminders, today));
      return;
    }
    const shown = showReminderNotificationsOnce(reminders, { today, projectName });
    onNotify(shown > 0
      ? `Показано напоминаний: ${shown}.`
      : (reminders.length > 0 ? 'Все напоминания на сегодня уже показаны.' : 'Срочных напоминаний нет.'));
  };

  const copyDigest = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(buildReminderDigest(reminders, today));
      onNotify('Сводка напоминаний скопирована.');
    } catch {
      onNotify(buildReminderDigest(reminders, today));
    }
  };

  const saveVapidKey = (value: string): void => {
    setVapidKey(value);
    try { window.localStorage.setItem('eo-web-push-vapid', value); } catch { /* ignore */ }
  };

  const subscribePush = async (): Promise<void> => {
    setPushBusy(true);
    try {
      const result = await subscribeWebPush(vapidKey);
      if (result.error) {
        onNotify(result.error);
        return;
      }
      setSubscriptionJson(result.subscriptionJson ?? '');
      onNotify('Подписка Web Push оформлена. Скопируйте её для отправки с вашего push-сервера.');
    } finally {
      setPushBusy(false);
    }
  };

  const copySubscription = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(subscriptionJson);
      onNotify('JSON подписки Web Push скопирован.');
    } catch {
      onNotify('Не удалось скопировать — выделите текст подписки вручную.');
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ТИПОВЫЕ ЗАМЕЧАНИЯ И НАПОМИНАНИЯ</span>
            <h3>Библиотека формулировок, голосовой ввод и уведомления</h3>
          </div>
          <ClipboardList size={19} />
        </div>
        <p className="muted-copy" style={{ marginTop: 10 }}>
          Выберите проект — типовые замечания, сроки и напоминания ведутся по проекту.
        </p>
      </section>
    );
  }

  const projectElements = elements.filter(element => element.projectId === projectId);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ТИПОВЫЕ ЗАМЕЧАНИЯ · ГОЛОСОВОЙ ВВОД</span>
            <h3>Библиотека формулировок с нормой, сроком и ответственным</h3>
            <p className="muted-copy">
              Проект «{projectName}». Выберите типовую формулировку, при необходимости уточните текст голосом или
              вручную — замечание сохранится в журнал с нормативом, сроком устранения и ответственным.
            </p>
          </div>
          <ClipboardList size={19} />
        </div>
        <div className="form-grid" style={{ marginTop: 12 }}>
          <label className="form-wide">
            Поиск по формулировкам, нормам и тегам
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="защитный слой, сварка, ГОСТ, входной контроль…" />
          </label>
          <label>
            Категория
            <select value={category} onChange={event => setCategory(event.target.value as TypicalRemarkCategory | 'all')}>
              <option value="all">Все категории ({TYPICAL_REMARKS.length})</option>
              {TYPICAL_REMARK_CATEGORIES.map(item => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Найдено формулировок: {filteredTemplates.length} из {TYPICAL_REMARKS.length}.
        </p>
      </section>

      {selectedTemplate && (
        <section id="typical-remark-editor" className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">ЗАМЕЧАНИЕ ПО ТИПОВОЙ ФОРМУЛИРОВКЕ · {TYPICAL_REMARK_CATEGORY_LABELS[selectedTemplate.category]}</span>
              <h3>{selectedTemplate.title}</h3>
            </div>
            <ClipboardList size={18} />
          </div>
          <div className="form-grid mobile-single-col" style={{ marginTop: 10 }}>
            <label className="form-wide">
              Заголовок замечания
              <div style={{ display: 'flex', gap: 6 }}>
                <input value={form.title} onChange={event => patchForm({ title: event.target.value })} />
                <button type="button" className="secondary-button compact-button" onClick={() => startVoice('title')}>
                  <Mic size={14} /> {listening === 'title' ? 'Стоп' : 'Голосом'}
                </button>
              </div>
            </label>
            <label className="form-wide">
              Описание и требование по устранению
              <textarea rows={4} value={form.description} onChange={event => patchForm({ description: event.target.value })} />
              <button type="button" className="secondary-button compact-button" style={{ marginTop: 6 }} onClick={() => startVoice('description')}>
                <Mic size={14} /> {listening === 'description' ? 'Остановить ввод' : 'Продиктовать описание голосом'}
              </button>
            </label>
            <label>
              Нормативное основание
              <input value={form.normativeRef} onChange={event => patchForm({ normativeRef: event.target.value })} />
            </label>
            <label>
              Ответственный
              <input value={form.responsible} onChange={event => patchForm({ responsible: event.target.value })} />
            </label>
            <label>
              Срок устранения
              <input type="date" value={form.dueDate} onChange={event => patchForm({ dueDate: event.target.value })} />
            </label>
            <label>
              Элемент проекта
              <select value={form.elementId} onChange={event => patchForm({ elementId: event.target.value })}>
                <option value="">Без привязки</option>
                {projectElements.map(element => <option key={element.id} value={element.id}>{element.code} · {element.name}</option>)}
              </select>
            </label>
            <label className="form-wide">
              Оси / место (захватка, этаж)
              <input value={form.locationAxis} onChange={event => patchForm({ locationAxis: event.target.value })} placeholder="Оси 2–4 / Б–В, этаж 3" />
            </label>
          </div>
          {listening && (
            <p className="status-note" style={{ marginTop: 8 }}>
              Идёт голосовой ввод ({listening === 'title' ? 'заголовок' : 'описание'})… Говорите отчётливо, затем нажмите «Стоп».
            </p>
          )}
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary-button" disabled={busy} onClick={() => void saveRemark()}>
              <Plus size={15} /> Сохранить замечание в журнал
            </button>
            <button type="button" className="secondary-button" onClick={() => setSelectedId(null)}>Отмена</button>
          </div>
        </section>
      )}

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">БИБЛИОТЕКА ТИПОВЫХ ФОРМУЛИРОВОК</span>
            <h3>Выберите формулировку для нового замечания</h3>
          </div>
          <ClipboardList size={18} />
        </div>
        {filteredTemplates.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>По запросу формулировок нет — измените поиск или категорию.</p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 10 }}>
            {filteredTemplates.map(template => (
              <article key={template.id} className="geometry-item" style={selectedId === template.id ? { borderColor: '#60a5fa' } : undefined}>
                <div className="geometry-item-head">
                  <div>
                    <b>{template.title}</b>
                    <small>
                      {TYPICAL_REMARK_CATEGORY_LABELS[template.category]} · срок {template.defaultDueDays} дн. · {template.defaultResponsible}
                    </small>
                  </div>
                  <div className="section-actions">
                    <button type="button" className="secondary-button compact-button" onClick={() => selectTemplate(template)}>
                      Выбрать
                    </button>
                  </div>
                </div>
                <p className="muted-copy" style={{ margin: '6px 0 0' }}>{template.description}</p>
                <small className="muted-copy">Норматив: {template.normativeRef}</small>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">НАПОМИНАНИЯ · ЛОКАЛЬНЫЕ УВЕДОМЛЕНИЯ</span>
            <h3>Сроки замечаний: просроченные и ближайшие 3 дня</h3>
            <p className="muted-copy">
              Состояние уведомлений: <b>{PERMISSION_LABELS[permission]}</b>. Напоминания проверяются каждую минуту,
              пока приложение или установленная PWA открыты; повторное уведомление по одной записи показывается один раз в день.
            </p>
          </div>
          <Bell size={19} />
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" onClick={() => void enableNotifications()}>
            <Bell size={15} /> Включить уведомления
          </button>
          <button type="button" className="secondary-button" onClick={checkRemindersNow}>
            Проверить напоминания сейчас
          </button>
          <button type="button" className="secondary-button" onClick={() => void copyDigest()}>
            <Copy size={14} /> Скопировать сводку
          </button>
        </div>
        {reminders.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 10 }}>Срочных напоминаний нет: открытых замечаний со сроком в ближайшие 3 дня не найдено.</p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 10 }}>
            {reminders.map(item => (
              <article key={item.recordId} className="geometry-item" data-record-id={item.recordId} style={item.overdue ? { borderColor: '#f97316' } : undefined}>
                <div className="geometry-item-head">
                  <div>
                    <b>{item.title}</b>
                    <small>{reminderText(item)}</small>
                    <small>
                      {INSPECTION_STATUS_LABELS[item.status]}
                      {item.responsible ? ` · ${item.responsible}` : ''}
                      {item.locationAxis ? ` · ${item.locationAxis}` : ''}
                    </small>
                  </div>
                  <span className={`status-pill ${item.overdue ? 'warning' : ''}`}>
                    {item.overdue ? `−${Math.abs(item.daysLeft)} дн.` : item.daysLeft === 0 ? 'сегодня' : `+${item.daysLeft} дн.`}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">WEB PUSH · ФОНОВЫЕ УВЕДОМЛЕНИЯ</span>
            <h3>Подписка на Web Push для уведомлений при закрытом приложении</h3>
            <p className="muted-copy">
              Web Push требует ваш push-сервер с VAPID-ключами: приложение оформит подписку браузера, а сервер отправляет
              push-сообщения на её endpoint (service worker обработает push и покажет уведомление). Без сервера
              локальные напоминания выше работают, пока приложение открыто.
            </p>
          </div>
          <Bell size={18} />
        </div>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="form-wide">
            Публичный VAPID-ключ (base64url)
            <input value={vapidKey} onChange={event => saveVapidKey(event.target.value)} placeholder="BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U" />
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" disabled={pushBusy} onClick={() => void subscribePush()}>
            <Bell size={15} /> {pushBusy ? 'Подписка…' : 'Подписать на Web Push'}
          </button>
          {subscriptionJson && (
            <button type="button" className="secondary-button" onClick={() => void copySubscription()}>
              <Copy size={14} /> Скопировать JSON подписки
            </button>
          )}
        </div>
        {subscriptionJson && (
          <label className="form-wide" style={{ display: 'block', marginTop: 10 }}>
            Подписка браузера (endpoint и ключи для отправки с сервера)
            <textarea readOnly rows={6} value={subscriptionJson} />
          </label>
        )}
      </section>
    </div>
  );
}
