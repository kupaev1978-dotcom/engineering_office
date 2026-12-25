import { useEffect, useState } from 'react';
import { Edit3, Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { NormDocument, NormVerification, NormativeProfile } from '../../core/norms/model';
import { NORM_CATALOG_ACTUALITY_LABEL, NORM_CATALOG_SOURCE_NOTE, formatNormDate, normStatusLabel } from '../../core/norms/normCatalog';
import { normativeRepository } from '../../infrastructure/database/calculationRepository';
import { ReferenceBasePanel } from './ReferenceBasePanel';
import { NormCatalogPanel } from './NormCatalogPanel';

const VERIFICATION_LABELS: Record<NormVerification, string> = {
  unverified: 'Не проверен',
  verified: 'Проверен',
  superseded: 'Заменён',
};

export function NormsWorkspace({ onNotify }: { onNotify: (message: string) => void }) {
  const [view, setView] = useState<'catalog' | 'reference' | 'registry'>('catalog');
  const [documents, setDocuments] = useState<NormDocument[]>([]);
  const [profiles, setProfiles] = useState<NormativeProfile[]>([]);
  const [syncing, setSyncing] = useState(false);

  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [type, setType] = useState<'SP' | 'GOST' | 'OTHER'>('SP');
  const [designation, setDesignation] = useState('');
  const [title, setTitle] = useState('');
  const [edition, setEdition] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [copyVerifiedAt, setCopyVerifiedAt] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [amendments, setAmendments] = useState('');
  const [clauses, setClauses] = useState('');
  const [usedInModulesText, setUsedInModulesText] = useState('');
  const [verification, setVerification] = useState<NormVerification>('unverified');
  const [notes, setNotes] = useState('');

  const [profileName, setProfileName] = useState('');
  const [profileJurisdiction, setProfileJurisdiction] = useState('РФ (СП / ГОСТ Р 21.101-2026)');
  const [profileDesc, setProfileDesc] = useState('');
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);

  const refresh = async () => {
    try {
      const [docs, profs] = await Promise.all([
        normativeRepository.listDocuments(),
        normativeRepository.listProfiles(),
      ]);
      setDocuments(docs);
      setProfiles(profs);
    } catch {
      onNotify('Не удалось загрузить нормативный реестр.');
    }
  };

  useEffect(() => { void refresh(); }, []);

  const resetDocForm = () => {
    setEditingDocId(null);
    setDesignation(''); setTitle(''); setEdition(''); setEffectiveFrom('');
    setCopyVerifiedAt(''); setSourceUrl(''); setAmendments(''); setClauses(''); setUsedInModulesText('');
    setVerification('unverified'); setNotes('');
  };

  const saveDocument = async () => {
    if (!designation.trim() || !title.trim() || !edition.trim()) {
      onNotify('Заполните обозначение, название и редакцию.');
      return;
    }
    const existing = editingDocId ? documents.find(d => d.id === editingDocId) ?? null : null;
    const timestamp = new Date().toISOString();
    const usedInModules = usedInModulesText.split(',').map(s => s.trim()).filter(Boolean);
    const doc: NormDocument = {
      id: existing?.id ?? crypto.randomUUID(),
      type,
      designation: designation.trim(),
      title: title.trim(),
      edition: edition.trim(),
      effectiveFrom: effectiveFrom || null,
      effectiveTo: existing?.effectiveTo ?? null,
      verification,
      sourceUrl: sourceUrl.trim() || existing?.sourceUrl || null,
      amendments: amendments.trim() || undefined,
      copyVerifiedAt: copyVerifiedAt || null,
      clauses: clauses.trim() || undefined,
      usedInModules: usedInModules.length ? usedInModules : undefined,
      relatedDocIds: existing?.relatedDocIds,
      notes: notes.trim() || 'Добавлен пользователем. Актуальность требует сверки по официальному источнику.',
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    try {
      await normativeRepository.saveDocument(doc);
      resetDocForm();
      await refresh();
      onNotify(existing ? 'Нормативный документ обновлён.' : 'Документ добавлен в реестр.');
    } catch {
      onNotify('Не удалось сохранить документ.');
    }
  };

  const startEditDoc = (doc: NormDocument) => {
    setEditingDocId(doc.id);
    setType(doc.type);
    setDesignation(doc.designation);
    setTitle(doc.title);
    setEdition(doc.edition);
    setEffectiveFrom(doc.effectiveFrom ?? '');
    setCopyVerifiedAt(doc.copyVerifiedAt ?? '');
    setSourceUrl(doc.sourceUrl ?? '');
    setAmendments(doc.amendments ?? '');
    setClauses(doc.clauses ?? '');
    setUsedInModulesText((doc.usedInModules ?? []).join(', '));
    setVerification(doc.verification);
    setNotes(doc.notes);
  };

  const saveProfile = async () => {
    if (!profileName.trim()) { onNotify('Укажите название нормативного профиля.'); return; }
    const timestamp = new Date().toISOString();
    const profile: NormativeProfile = {
      id: crypto.randomUUID(),
      name: profileName.trim(),
      description: profileDesc.trim(),
      jurisdiction: profileJurisdiction.trim() || 'РФ',
      documentIds: selectedDocIds,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await normativeRepository.saveProfile(profile);
    setProfileName(''); setProfileDesc(''); setSelectedDocIds([]);
    await refresh();
    onNotify('Нормативный профиль сохранён.');
  };

  const toggleDocInProfile = (id: string) =>
    setSelectedDocIds(old => (old.includes(id) ? old.filter(x => x !== id) : [...old, id]));

  const syncBuiltInCatalog = async () => {
    setSyncing(true);
    try {
      const result = await normativeRepository.syncCatalogDocuments();
      await refresh();
      onNotify(`Встроенный каталог синхронизирован: добавлено ${result.added}, обновлено ${result.updated}, всего ${result.total} документов.`);
    } catch {
      onNotify('Не удалось синхронизировать встроенный каталог.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <div className="page-heading">
        <div>
          <div className="breadcrumb">Общие справочники</div>
          <h1>Нормативная база и профили</h1>
          <p>Каталог СП и ГОСТ с действующими редакциями и изменениями (актуальность {NORM_CATALOG_ACTUALITY_LABEL}), реестр документов, дата актуальности копии, применяемые пункты и профили. Оформление отчётов учитывает ГОСТ Р 21.101-2026.</p>
        </div>
      </div>

      <div className="info-banner" style={{ marginBottom: 14 }}>
        <b>СПДС / ГОСТ Р 21.101-2026:</b> каждый расчётный снимок фиксирует применённую редакцию норм и не пересчитывается автоматически при изменении справочника. Встроенный каталог актуален на {NORM_CATALOG_ACTUALITY_LABEL}; при использовании заменённого документа расчёт выводит предупреждение в блоке границ применимости. {NORM_CATALOG_SOURCE_NOTE}
      </div>

      <div className="quick-chip-row" style={{ marginBottom: 14 }}>
        <button type="button" className="quick-chip" style={view === 'catalog' ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined} onClick={() => setView('catalog')}>
          Каталог норм и изменений
        </button>
        <button type="button" className="quick-chip" style={view === 'reference' ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined} onClick={() => setView('reference')}>
          Справочники СП 20, климат, расценки, сортаменты и допуски
        </button>
        <button type="button" className="quick-chip" style={view === 'registry' ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined} onClick={() => setView('registry')}>
          Реестр документов и профили · {documents.length}
        </button>
      </div>

      {view === 'catalog' && <NormCatalogPanel />}

      {view === 'reference' && <ReferenceBasePanel />}

      {view === 'registry' && (
      <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ВСТРОЕННЫЙ РЕЕСТР · КАТАЛОГ ОТ {NORM_CATALOG_ACTUALITY_LABEL}</span>
            <h3>Заполнить реестр документами из каталога</h3>
          </div>
          <RefreshCw size={18} />
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Переносит встроенный каталог СП и ГОСТ в личный реестр для профилей и снимков расчётов. Пользовательские документы не изменяются;
          записи каталога обновляются до версии от {NORM_CATALOG_ACTUALITY_LABEL}. В реестре сейчас встроенных записей: {documents.filter(doc => doc.builtIn).length}.
        </p>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="primary-button" disabled={syncing} onClick={() => void syncBuiltInCatalog()}>
            <RefreshCw size={15} /> {syncing ? 'Синхронизация…' : 'Заполнить / обновить встроенный реестр'}
          </button>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">РЕЕСТР ДОКУМЕНТОВ</span><h3>{editingDocId ? 'Редактировать документ' : 'Добавить нормативный документ'}</h3></div></div>
        <div className="form-grid">
          <label>Тип<select value={type} onChange={e => setType(e.target.value as typeof type)}><option value="SP">СП</option><option value="GOST">ГОСТ</option><option value="OTHER">Другой</option></select></label>
          <label>Обозначение<input value={designation} onChange={e => setDesignation(e.target.value)} placeholder="СП 63.13330.2018 / ГОСТ Р 21.101-2026" /></label>
          <label>Редакция<input value={edition} onChange={e => setEdition(e.target.value)} placeholder="2018 (с Изм. 1, 2)" /></label>
          <label>Дата введения<input type="date" value={effectiveFrom} onChange={e => setEffectiveFrom(e.target.value)} /></label>
          <label className="form-wide">Наименование<input value={title} onChange={e => setTitle(e.target.value)} placeholder="Бетонные и железобетонные конструкции" /></label>
          <label>Изменения и поправки<input value={amendments} onChange={e => setAmendments(e.target.value)} placeholder="Изм. № 1 от 2021, Изм. № 2" /></label>
          <label>Дата актуальности копии<input type="date" value={copyVerifiedAt} onChange={e => setCopyVerifiedAt(e.target.value)} /></label>
          <label>Источник (ссылка на официальную публикацию)<input value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} placeholder="https://…" /></label>
          <label>Ключевые пункты и таблицы<input value={clauses} onChange={e => setClauses(e.target.value)} placeholder="п. 8.1.8, 8.1.32, табл. 6.7" /></label>
          <label>Использующие модули<input value={usedInModulesText} onChange={e => setUsedInModulesText(e.target.value)} placeholder="ЖБ балка, Срез/трещины, ПТО" /></label>
          <label>Статус проверки<select value={verification} onChange={e => setVerification(e.target.value as NormVerification)}>{Object.entries(VERIFICATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Примечание<input value={notes} onChange={e => setNotes(e.target.value)} /></label>
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="primary-button" onClick={() => void saveDocument()}><Plus size={15} /> {editingDocId ? 'Сохранить изменения' : 'Добавить в реестр'}</button>
          {editingDocId && <button className="secondary-button" onClick={resetDocForm}>Отмена</button>}
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ДОКУМЕНТЫ</span><h3>Записи · {documents.length}</h3></div></div>
        {documents.length === 0 ? <p className="muted-copy">Реестр пока пуст. Нажмите «Заполнить / обновить встроенный реестр», чтобы перенести документы из каталога, или добавьте документ вручную.</p> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Тип</th><th>Обозначение</th><th>Наименование / пункты</th><th>Редакция и поправки</th><th>Статус</th><th></th></tr></thead>
              <tbody>
                {documents.map(doc => (
                  <tr key={doc.id}>
                    <td>{doc.type === 'SP' ? 'СП' : doc.type === 'GOST' ? 'ГОСТ' : 'Другой'}</td>
                    <td>
                      <b>{doc.designation}</b>{doc.builtIn && <span className="status-pill" style={{ marginLeft: 6 }}>каталог</span>}
                      {doc.effectiveFrom && <small className="muted-copy">введён {formatNormDate(doc.effectiveFrom)}</small>}
                      {doc.effectiveTo && <small className="muted-copy">действовал до {formatNormDate(doc.effectiveTo)}</small>}
                      {doc.copyVerifiedAt && <small className="muted-copy">копия от {formatNormDate(doc.copyVerifiedAt)}</small>}
                      {doc.supersededBy && <small className="muted-copy">заменён на {doc.supersededBy}</small>}
                    </td>
                    <td>{doc.title}{doc.clauses && <small className="muted-copy">Пункты: {doc.clauses}</small>}{doc.usedInModules?.length ? <small className="muted-copy">Модули: {doc.usedInModules.join(', ')}</small> : null}</td>
                    <td>{doc.edition}{doc.amendments && <small className="muted-copy">{doc.amendments}</small>}{doc.sourceUrl && <small className="muted-copy">Источник: {doc.sourceUrl}</small>}{doc.notes && <small className="muted-copy">{doc.notes}</small>}</td>
                    <td>
                      {doc.status && <div style={{ marginBottom: 6 }}><span className={`status-pill ${doc.verification === 'verified' && doc.status === 'active' ? 'verified' : doc.status === 'active' ? 'warning' : 'superseded'}`}>{normStatusLabel(doc.status)}{doc.status === 'superseded' && doc.supersededBy ? ` → ${doc.supersededBy}` : ''}</span></div>}
                      <select
                        aria-label={`Статус ${doc.designation}`}
                        value={doc.verification}
                        onChange={e => void normativeRepository.saveDocument({ ...doc, verification: e.target.value as NormVerification, updatedAt: new Date().toISOString() }).then(refresh)}
                      >
                        {Object.entries(VERIFICATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button className="mini-icon-button" title="Изменить" onClick={() => startEditDoc(doc)}><Edit3 size={14} /></button>
                      <button className="mini-icon-button danger" title="Удалить" onClick={() => { if (window.confirm(`Удалить «${doc.designation}»?`)) void normativeRepository.deleteDocument(doc.id).then(refresh); }}><Trash2 size={14} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">НОРМАТИВНЫЕ ПРОФИЛИ</span><h3>Сборка комплектов норм для объектов</h3></div><Layers size={18} /></div>
        <div className="form-grid">
          <label>Название профиля<input value={profileName} onChange={e => setProfileName(e.target.value)} placeholder="Комплект КЖ / Стройконтроль" /></label>
          <label>Юрисдикция<input value={profileJurisdiction} onChange={e => setProfileJurisdiction(e.target.value)} /></label>
          <label className="form-wide">Описание<input value={profileDesc} onChange={e => setProfileDesc(e.target.value)} placeholder="Набор стандартов, применяемых на объекте" /></label>
        </div>
        {documents.length > 0 && (
          <div className="section-actions" style={{ marginTop: 10 }}>
            {documents.map(doc => (
              <label key={doc.id} className="snap-toggle">
                <input type="checkbox" checked={selectedDocIds.includes(doc.id)} onChange={() => toggleDocInProfile(doc.id)} />
                {doc.designation}
              </label>
            ))}
          </div>
        )}
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="primary-button" onClick={() => void saveProfile()}><Plus size={15} /> Создать профиль</button>
        </div>
        {profiles.length > 0 && (
          <div className="geometry-list" style={{ marginTop: 14 }}>
            {profiles.map(p => (
              <article className="geometry-item" key={p.id}>
                <div className="geometry-item-head">
                  <div><b>{p.name}</b><small>{p.jurisdiction} · документов: {p.documentIds.length}</small></div>
                  <button className="mini-icon-button danger" title="Удалить профиль" aria-label="Удалить профиль" onClick={() => void normativeRepository.deleteProfile(p.id).then(refresh)}><Trash2 size={14} /></button>
                </div>
                {p.description && <p className="muted-copy" style={{ margin: '6px 0 0' }}>{p.description}</p>}
              </article>
            ))}
          </div>
        )}
      </section>
      </>
      )}
    </>
  );
}
