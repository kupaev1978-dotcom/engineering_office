import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Send } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import {
  BLANK_CATEGORIES,
  BLANK_CATEGORY_LABELS,
  BLANK_FORMS,
  BLANK_KIND_LABELS,
  blankFormsByCategory,
  buildBlankFormDocx,
  buildBlankFormHtml,
  buildBlankFormXlsx,
  getBlankForm,
  type BlankCategory,
} from '../../core/pto/blankForms';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';

/** Библиотека пустых бланков актов по видам работ: заполнить в приложении или отправить на ноутбук. */
export function BlankFormsPanel({ project, onNotify }: { project?: Project; onNotify: (message: string) => void }) {
  const [category, setCategory] = useState<BlankCategory | 'all'>('all');
  const [formId, setFormId] = useState(BLANK_FORMS[0].id);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const forms = useMemo(() => blankFormsByCategory(category), [category]);
  const form = useMemo(() => getBlankForm(formId), [formId]);

  // При смене вида работ переключаем бланк на первый из этого вида, если текущий в него не входит.
  const pickCategory = (id: BlankCategory | 'all') => {
    setCategory(id);
    const next = blankFormsByCategory(id);
    if (next.length > 0 && !next.some(f => f.id === formId)) setFormId(next[0].id);
  };

  const fill = (key: string) => values[key] ?? '';
  const setField = (key: string, value: string) => setValues(old => ({ ...old, [key]: value }));

  const withDefaults = (): Record<string, string> => ({
    object: project ? `${project.code} · ${project.name}` : '',
    ...values,
  });

  const exportBlank = async (format: 'docx' | 'xlsx' | 'pdf', share: boolean) => {
    setBusy(true);
    try {
      const payload = withDefaults();
      if (format === 'pdf') {
        if (!printHtmlDocument(buildBlankFormHtml(form, payload))) {
          onNotify('Не удалось открыть печать бланка в этом браузере.');
        }
        return;
      }
      const blob = format === 'docx' ? buildBlankFormDocx(form, payload) : buildBlankFormXlsx(form, payload);
      const safe = form.id.replace(/[^\p{L}\p{N}-]+/gu, '_');
      const fileName = `blank-${safe}.${format}`;
      const outcome = await deliverExportFile(blob, fileName, share, form.shortTitle);
      if (outcome === 'shared') onNotify(`Бланк ${fileName} отправлен на ноутбук.`);
      else if (outcome === 'downloaded') onNotify(`Бланк ${fileName} скачан.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div>
            <span className="kicker">БИБЛИОТЕКА БЛАНКОВ · СП / РД</span>
            <h3>Выберите вид работ и бланк</h3>
            <p className="muted-copy">Пустой бланк можно заполнить здесь и выгрузить в Word/Excel либо отправить файл на ноутбук для заполнения.</p>
          </div>
        </div>
        <div className="quick-chip-row">
          {(['all', ...BLANK_CATEGORIES] as const).map(id => (
            <button
              key={id}
              type="button"
              className="quick-chip"
              style={category === id ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
              onClick={() => pickCategory(id)}
            >
              {id === 'all' ? 'Все виды работ' : BLANK_CATEGORY_LABELS[id]}
            </button>
          ))}
        </div>
        <div className="form-grid">
          <label className="form-wide">
            Бланк акта
            <select value={formId} onChange={e => setFormId(e.target.value)}>
              {forms.map(f => <option key={f.id} value={f.id}>{f.shortTitle} — {f.norm}</option>)}
            </select>
          </label>
          <label className="form-wide">
            Дата составления
            <input type="date" value={values.date ?? ''} onChange={e => setField('date', e.target.value)} />
          </label>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          {BLANK_KIND_LABELS[form.kind ?? 'act']} · {BLANK_CATEGORY_LABELS[form.category]} · {form.purpose} · Основание: {form.norm}
        </p>
      </section>

      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div><span className="kicker">ЗАПОЛНЕНИЕ БЛАНКА</span><h3>{form.title}</h3></div>
        </div>
        <div className="form-grid">
          {form.fields.map(field => (
            <label key={field.key} className={field.label.length > 42 ? 'form-wide' : undefined}>
              {field.label}
              <input
                value={fill(field.key)}
                onChange={e => setField(field.key, e.target.value)}
                placeholder={field.placeholder ?? 'Заполните или оставьте пустым'}
              />
            </label>
          ))}
        </div>

        <div className="act-export-bar" style={{ marginTop: 14 }}>
          <button className="primary-button" disabled={busy} onClick={() => void exportBlank('docx', false)}>
            <FileText size={15} /> Word
          </button>
          <button className="secondary-button" disabled={busy} onClick={() => void exportBlank('xlsx', false)}>
            <FileSpreadsheet size={15} /> Excel
          </button>
          <button className="secondary-button" disabled={busy} onClick={() => void exportBlank('pdf', false)}>
            <Download size={15} /> Печать / PDF
          </button>
          <button className="secondary-button" disabled={busy} onClick={() => void exportBlank('docx', true)}>
            <Send size={15} /> Отправить на ноутбук
          </button>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Пустые поля сохраняются как линии для заполнения — бланк можно дозаполнить в Word, Excel или от руки после печати.
        </p>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">СОСТАВ БЛАНКА</span><h3>Таблицы и подписи</h3></div></div>
        {form.tables.map(table => (
          <div key={table.caption ?? table.headers[0]} style={{ marginBottom: 12 }}>
            <b style={{ fontSize: 13 }}>{table.caption ?? 'Таблица'}</b>
            <div className="table-wrap" style={{ marginTop: 6 }}>
              <table className="data-table">
                <thead><tr>{table.headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {Array.from({ length: Math.min(table.rows, 3) }, (_, rowIdx) => (
                    <tr key={rowIdx}>{table.headers.map(h => <td key={`${h}-${rowIdx}`}>—</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
        <p className="muted-copy">Подписи: {form.signatures.join(' · ')}</p>
        {form.notes.length > 0 && (
          <ul className="muted-copy" style={{ paddingLeft: 18 }}>
            {form.notes.map(note => <li key={note}>{note}</li>)}
          </ul>
        )}
      </section>
    </>
  );
}
