import { useMemo, useState } from 'react';
import { BookOpen, Building2, ClipboardList, Compass, DraftingCompass, FileText, HardHat, Printer, Search, ShieldCheck, Smartphone, X } from 'lucide-react';
import {
  buildUserGuideDocx,
  buildUserGuideHtml,
  HELP_QUICK_ROUTES,
  HELP_TOPICS,
  type HelpRoleTab,
} from '../core/helpGuideExport';
import { deliverExportFile } from '../infrastructure/export/ooxml';

export function HelpGuideModal({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: 'overview' | 'projects' | 'geometry' | 'field' | 'loads' | 'calculations' | 'documents' | 'settings') => void;
}) {
  const [tab, setTab] = useState<HelpRoleTab>('start');
  const [query, setQuery] = useState('');

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return HELP_TOPICS.filter(t => `${t.title} ${t.where} ${t.steps.join(' ')} ${t.tip ?? ''}`.toLowerCase().includes(q));
    }
    if (tab === 'routes') return [];
    return HELP_TOPICS.filter(t => t.tab === tab);
  }, [tab, query]);

  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return HELP_QUICK_ROUTES;
    return HELP_QUICK_ROUTES.filter(r => `${r.task} ${r.path} ${r.output}`.toLowerCase().includes(q));
  }, [query]);

  const downloadDocx = async () => {
    const blob = buildUserGuideDocx();
    await deliverExportFile(blob, 'Инженерный-офис-PRO-2.9.0-Справка.docx', false, 'Справка пользователя');
  };

  const printGuide = () => {
    const win = window.open('', '_blank', 'width=960,height=720');
    if (!win) return;
    win.document.write(buildUserGuideHtml());
    win.document.close();
    win.focus();
    win.print();
  };

  if (!open) return null;

  return (
    <div className="project-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="project-modal" style={{ maxWidth: 860, maxHeight: '90vh', overflowY: 'auto' }} role="dialog" aria-modal="true" aria-label="Справка по программе">
        <div className="project-modal-head">
          <div>
            <span className="kicker">РУКОВОДСТВО ПОЛЬЗОВАТЕЛЯ · ВЕРСИЯ 2.9.0</span>
            <h2>Как пользоваться «Инженерным офисом PRO»</h2>
          </div>
          <div className="section-actions">
            <button type="button" className="secondary-button compact-button" onClick={() => void downloadDocx()}><FileText size={14} /> Word (.docx)</button>
            <button type="button" className="secondary-button compact-button" onClick={printGuide}><Printer size={14} /> Печать А4</button>
            <button className="icon-button" aria-label="Закрыть" onClick={onClose}><X size={18} /></button>
          </div>
        </div>

        <div className="thermal-search-box" style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Search size={15} />
            <input
              className="thermal-search-input"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Поиск по инструкции: фото со штампом, КОКК, М-29, XML, продавливание, iPhone…"
            />
          </div>
          <div className="section-actions">
            <button type="button" className={tab === 'start' && !query ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => { setQuery(''); setTab('start'); }}>
              <BookOpen size={14} /> Быстрый старт
            </button>
            <button type="button" className={tab === 'routes' && !query ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => { setQuery(''); setTab('routes'); }}>
              <Compass size={14} /> Куда нажать
            </button>
            <button type="button" className={tab === 'site' && !query ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => { setQuery(''); setTab('site'); }}>
              <HardHat size={14} /> Прорабу
            </button>
            <button type="button" className={tab === 'pto' && !query ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => { setQuery(''); setTab('pto'); }}>
              <ClipboardList size={14} /> ПТО и М-29
            </button>
            <button type="button" className={tab === 'designer' && !query ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => { setQuery(''); setTab('designer'); }}>
              <DraftingCompass size={14} /> Конструктору
            </button>
            <button type="button" className={tab === 'offline' && !query ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => { setQuery(''); setTab('offline'); }}>
              <Smartphone size={14} /> Бэкап и Офлайн
            </button>
          </div>
        </div>

        {(tab === 'routes' || query.trim() !== '') && filteredRoutes.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Что нужно сделать</th><th>Куда зайти</th><th>Результат</th></tr></thead>
              <tbody>
                {filteredRoutes.map(r => (
                  <tr key={r.task}><td><b>{r.task}</b></td><td>{r.path}</td><td>{r.output}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div style={{ display: 'grid', gap: 12, marginTop: 12 }}>
          {filteredTopics.length === 0 && filteredRoutes.length === 0 ? (
            <p className="muted-copy">По запросу «{query}» разделов справки не найдено.</p>
          ) : (
            filteredTopics.map(topic => (
              <article key={topic.title} className="site-quick-drawer" style={{ marginTop: 0 }}>
                <span className="kicker">{topic.where}</span>
                <h4 style={{ margin: '2px 0 8px' }}>{topic.title}</h4>
                <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 5, fontSize: 13 }}>
                  {topic.steps.map((s, idx) => <li key={idx}>{s}</li>)}
                </ol>
                {topic.tip && (
                  <div className="status-note" style={{ marginTop: 8 }}>
                    <ShieldCheck size={13} style={{ verticalAlign: 'text-bottom' }} /> {topic.tip}
                  </div>
                )}
              </article>
            ))
          )}
        </div>

        <div className="project-modal-actions" style={{ marginTop: 14, flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="secondary-button compact-button" onClick={() => { onNavigate('projects'); onClose(); }}><Building2 size={14} /> Проекты</button>
          <button type="button" className="secondary-button compact-button" onClick={() => { onNavigate('field'); onClose(); }}><HardHat size={14} /> Полевые расчёты</button>
          <button type="button" className="secondary-button compact-button" onClick={() => { onNavigate('documents'); onClose(); }}><ClipboardList size={14} /> Документы и ПТО</button>
          <button type="button" className="secondary-button compact-button" onClick={() => { onNavigate('settings'); onClose(); }}>Настройки / Бэкап</button>
          <button type="button" className="primary-button" onClick={onClose}>Закрыть справку</button>
        </div>
      </section>
    </div>
  );
}
