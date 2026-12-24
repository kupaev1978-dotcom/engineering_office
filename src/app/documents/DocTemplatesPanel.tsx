import { useEffect, useMemo, useState } from 'react';
import { FileText, RefreshCw, Save, Trash2 } from 'lucide-react';
import { emptyParticipantsTemplate, type ProjectParticipantsTemplate } from '../../core/pto/acts';
import {
  DEFAULT_CUSTOMER_DOC_FIELDS,
  customerRequisiteFields,
  isCustomerDocTemplateConfigured,
  normalizeCustomerDocTemplate,
  resolveCustomerDocTemplate,
  splitWordingParagraphs,
  validateCustomerDocTemplate,
  type CustomerDocFields,
  type CustomerDocTemplate,
} from '../../core/pto/docTemplates';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';

const FIELD_GROUPS: Array<{
  id: 'act' | 'test' | 'shift';
  title: string;
  hint: string;
  items: Array<{ key: keyof CustomerDocFields; label: string }>;
}> = [
  {
    id: 'act',
    title: 'Акты освидетельствования (АОСР, АООК, АОУС, геодезия, входной контроль)',
    hint: 'Блоки, которые включаются в Word, Excel и печатную форму акта.',
    items: [
      { key: 'actCustomerRequisites', label: 'Реквизиты заказчика и договор в шапке акта' },
      { key: 'actRepresentatives', label: 'Таблица представителей участников строительства' },
      { key: 'actSigningControl', label: 'Контроль подписания акта сторонами (статус и таблица подписей)' },
      { key: 'actSignatures', label: 'Блок подписей представителей сторон' },
      { key: 'actPhotos', label: 'Приложение с фотофиксацией освидетельствования' },
    ],
  },
  {
    id: 'test',
    title: 'Протоколы испытаний',
    hint: 'Блоки протоколов бетона, гидро/пневмоиспытаний, изоляции и грунта.',
    items: [
      { key: 'testCustomerRequisites', label: 'Реквизиты заказчика и договор в шапке протокола' },
      { key: 'testWarnings', label: 'Раздел «Допущения и предупреждения»' },
    ],
  },
  {
    id: 'shift',
    title: 'Отчёт за смену',
    hint: 'Блоки отчёта прораба за смену.',
    items: [
      { key: 'shiftCustomerRequisites', label: 'Реквизиты заказчика и договор в шапке отчёта' },
      { key: 'shiftSignatures', label: 'Блок подписей прораба и стройконтроля' },
    ],
  },
];

/** Экран «Шаблоны документов»: настройка шаблонов актов, протоколов и отчётов под требования заказчика. */
export function DocTemplatesPanel({
  projectId,
  projectName,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [template, setTemplate] = useState<CustomerDocTemplate>(() => resolveCustomerDocTemplate(null));
  const [saved, setSaved] = useState<CustomerDocTemplate | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async (targetProjectId: string) => {
    if (!targetProjectId) {
      setTemplate(resolveCustomerDocTemplate(null));
      setSaved(null);
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const tpl = await ptoRepository.getParticipantsTemplate(targetProjectId);
      const resolved = resolveCustomerDocTemplate(tpl);
      setTemplate(resolved);
      setSaved(isCustomerDocTemplateConfigured(resolved) ? resolved : null);
      setLoadError('');
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить шаблон документов.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(projectId);
  }, [projectId]);

  const patch = (partial: Partial<CustomerDocTemplate>) => setTemplate(prev => ({ ...prev, ...partial }));
  const patchField = (key: keyof CustomerDocFields, value: boolean) => {
    setTemplate(prev => ({ ...prev, fields: { ...prev.fields, [key]: value } }));
  };

  const preview = useMemo(() => {
    const reqFields = customerRequisiteFields(template);
    return {
      reqFields,
      actWording: splitWordingParagraphs(template.actWording),
      testWording: splitWordingParagraphs(template.testWording),
      shiftWording: splitWordingParagraphs(template.shiftWording),
    };
  }, [template]);

  const configured = isCustomerDocTemplateConfigured(template);
  const dirty = !saved || JSON.stringify(normalizeCustomerDocTemplate(template)) !== JSON.stringify(saved);

  const save = async () => {
    if (!projectId) return;
    const validation = validateCustomerDocTemplate(template);
    if (!validation.valid) {
      onNotify(validation.errors.join(' '));
      return;
    }
    setBusy(true);
    try {
      const existing = await ptoRepository.getParticipantsTemplate(projectId);
      const now = new Date().toISOString();
      const base: ProjectParticipantsTemplate = existing ?? emptyParticipantsTemplate(projectId, projectName);
      const normalized = normalizeCustomerDocTemplate(template);
      const updated: ProjectParticipantsTemplate = {
        ...base,
        projectId,
        docTemplate: normalized,
        updatedAt: now,
        revision: (base.revision || 0) + 1,
      };
      await ptoRepository.saveParticipantsTemplate(updated);
      setTemplate(normalized);
      setSaved(normalized);
      onNotify('Шаблон документов заказчика сохранён — применяется к актам, протоколам и отчёту за смену.');
      await onChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить шаблон документов.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const existing = await ptoRepository.getParticipantsTemplate(projectId);
      if (existing) {
        const { docTemplate: _removed, ...rest } = existing;
        await ptoRepository.saveParticipantsTemplate({
          ...rest,
          updatedAt: new Date().toISOString(),
          revision: (existing.revision || 0) + 1,
        });
      }
      const defaults = resolveCustomerDocTemplate(null);
      setTemplate(defaults);
      setSaved(null);
      onNotify('Шаблон документов сброшен к типовым формам.');
      await onChanged?.();
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сбросить шаблон документов.');
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ШАБЛОНЫ ДОКУМЕНТОВ ПОД ЗАКАЗЧИКА</span>
            <h3>Настройка шаблонов актов, протоколов и отчётов</h3>
          </div>
          <FileText size={18} />
        </div>
        <p className="muted-copy">
          Создайте проект — здесь можно будет указать реквизиты заказчика и договор, дополнительные формулировки и
          состав полей документов под требования конкретного заказчика.
        </p>
      </section>
    );
  }

  if (loadError) {
    return (
      <div className="info-banner">
        <b>Не удалось загрузить шаблон документов.</b> {loadError}
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Повторить
          </button>
        </div>
      </div>
    );
  }

  if (loading) {
    return <p className="muted-copy">Загрузка шаблона документов…</p>;
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ШАБЛОНЫ ДОКУМЕНТОВ ПОД ЗАКАЗЧИКА</span>
            <h3>Акты, протоколы и отчёты — {projectName}</h3>
            <p className="muted-copy">
              Настройте реквизиты и формулировки один раз: они подставляются в акты освидетельствования, протоколы
              испытаний и отчёт за смену этого проекта. Состав полей позволяет отключать ненужные заказчику блоки.
            </p>
          </div>
          <FileText size={19} />
        </div>
        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Статус шаблона</span>
            <b>{configured ? 'Настроен' : 'Типовые формы'}</b>
            <small>{configured ? 'Применяется к документам проекта' : 'Документы формируются по типовым бланкам'}</small>
          </div>
          <div className="metric-card">
            <span>Реквизитов в шапке</span>
            <b>{preview.reqFields.length}</b>
            <small>Заказчик и договор</small>
          </div>
          <div className="metric-card">
            <span>Доп. формулировок</span>
            <b>{preview.actWording.length + preview.testWording.length + preview.shiftWording.length}</b>
            <small>Акты, протоколы, отчёт</small>
          </div>
          <div className="metric-card">
            <span>Блоков включено</span>
            <b>{Object.values(template.fields).filter(Boolean).length} из {Object.keys(DEFAULT_CUSTOMER_DOC_FIELDS).length}</b>
            <small>Состав полей документов</small>
          </div>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РЕКВИЗИТЫ ЗАКАЗЧИКА И ДОГОВОР</span>
            <h3>Шапка документов</h3>
          </div>
        </div>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label>Заказчик / технический заказчик
            <input
              value={template.customerName}
              onChange={event => patch({ customerName: event.target.value })}
              placeholder="Например, ГКУ «Управление капитального строительства»"
            />
          </label>
          <label>Договор / шифр объекта
            <input
              value={template.contractRef}
              onChange={event => patch({ contractRef: event.target.value })}
              placeholder="Например, № 14/2026-КЖ или шифр объекта"
            />
          </label>
          <label className="form-wide">Дополнительные реквизиты заказчика
            <textarea
              rows={2}
              value={template.customerDetails}
              onChange={event => patch({ customerDetails: event.target.value })}
              placeholder="Адрес, ИНН/ОГРН, контакты службы заказчика, требования к оформлению"
            />
          </label>
          <label className="form-wide">Вводная строка (шапка) всех документов
            <input
              value={template.headerNote}
              onChange={event => patch({ headerNote: event.target.value })}
              placeholder="Например: Документация оформлена по требованиям технического заказчика"
            />
          </label>
          <label>Нормативная ссылка для новых актов
            <input
              value={template.defaultNormRef}
              onChange={event => patch({ defaultNormRef: event.target.value })}
              placeholder="Пусто — из шаблона формы (СП / ГОСТ)"
            />
          </label>
          <label>Префикс номера акта
            <input
              value={template.actNumberPrefix}
              onChange={event => patch({ actNumberPrefix: event.target.value })}
              placeholder="Например, 14/ или АОСР-"
            />
          </label>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ФОРМУЛИРОВКИ ДОКУМЕНТОВ</span>
            <h3>Дополнительные требования заказчика</h3>
            <p className="muted-copy">
              Каждая строка добавляется отдельным абзацем в раздел «Дополнительные требования заказчика» нужного
              документа.
            </p>
          </div>
        </div>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label className="form-wide">Для актов освидетельствования
            <textarea
              rows={3}
              value={template.actWording}
              onChange={event => patch({ actWording: event.target.value })}
              placeholder="Например: Акт оформляется на захватку с обязательным приложением исполнительной схемы"
            />
          </label>
          <label className="form-wide">Для протоколов испытаний
            <textarea
              rows={3}
              value={template.testWording}
              onChange={event => patch({ testWording: event.target.value })}
              placeholder="Например: Протокол действителен при наличии поверки лаборатории"
            />
          </label>
          <label className="form-wide">Для отчёта за смену
            <textarea
              rows={3}
              value={template.shiftWording}
              onChange={event => patch({ shiftWording: event.target.value })}
              placeholder="Например: Отчёт согласовывается представителем технического заказчика ежедневно до 18:00"
            />
          </label>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СОСТАВ ПОЛЕЙ ДОКУМЕНТОВ</span>
            <h3>Какие блоки включать в документы</h3>
          </div>
        </div>
        <div style={{ display: 'grid', gap: 12, marginTop: 8 }}>
          {FIELD_GROUPS.map(group => (
            <div key={group.id} className="doc-template-group">
              <b>{group.title}</b>
              <p className="muted-copy" style={{ margin: '4px 0 8px' }}>{group.hint}</p>
              <div style={{ display: 'grid', gap: 6 }}>
                {group.items.map(item => (
                  <label key={item.key} className="checkbox-inline doc-template-toggle">
                    <input
                      type="checkbox"
                      checked={template.fields[item.key]}
                      onChange={event => patchField(item.key, event.target.checked)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПРЕДПРОСМОТР ШАПКИ ДОКУМЕНТА</span>
            <h3>Что увидят в документе</h3>
          </div>
        </div>
        <div className="doc-template-preview">
          {template.headerNote && <div className="doc-template-preview-head">{template.headerNote}</div>}
          <div>Объект капитального строительства: «{projectName}»</div>
          {preview.reqFields.length > 0 ? (
            preview.reqFields.map(field => (
              <div key={field.label}><b>{field.label}:</b> {field.value}</div>
            ))
          ) : (
            <div className="muted-copy">Реквизиты заказчика и договор не заполнены — блоки шапки не добавляются.</div>
          )}
          {preview.actWording.length > 0 && (
            <div><b>Доп. требования в актах:</b> {preview.actWording.join(' / ')}</div>
          )}
          {preview.testWording.length > 0 && (
            <div><b>Доп. требования в протоколах:</b> {preview.testWording.join(' / ')}</div>
          )}
          {preview.shiftWording.length > 0 && (
            <div><b>Доп. требования в отчёте за смену:</b> {preview.shiftWording.join(' / ')}</div>
          )}
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" disabled={busy || !dirty} onClick={() => void save()}>
            <Save size={15} /> {busy ? 'Сохранение…' : 'Сохранить шаблон'}
          </button>
          <button type="button" className="secondary-button" disabled={busy || !saved} onClick={() => void reset()}>
            <Trash2 size={15} /> Сбросить к типовым
          </button>
          <button type="button" className="secondary-button" disabled={busy || loading} onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Обновить
          </button>
        </div>
      </section>
    </div>
  );
}
