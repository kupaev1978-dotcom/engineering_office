import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../core/projects/model';
import type { LoadCase } from '../../core/loads/model';
import { COMBINATION_KIND_LABELS, COMBINATION_ROLE_LABELS, type CombinationKind, type CombinationRole, type LoadCombination, type LoadCombinationItem } from '../../core/loads/combinationModel';
import { validateLoadCombination, getCombinationFactor } from '../../core/loads/combinationOperations';
import { loadRepository } from '../../infrastructure/database/loadRepository';
import { loadCombinationRepository } from '../../infrastructure/database/loadCombinationRepository';
const stamp = () => new Date().toISOString();
const uid = () => crypto.randomUUID();
type RowDraft = { selected: boolean; role: CombinationRole; gammaF: string; psi: string; sourceReference: string; note: string };
const initialRole = (kind: LoadCase['kind']): CombinationRole => kind === 'permanent' ? 'permanent' : kind === 'seismic' ? 'special' : 'leading';
export function CombinationsWorkspace({ projects, activeProjectId, onNotify, refreshVersion = 0 }: { projects: Project[]; activeProjectId?: string; onNotify: (message: string) => void; refreshVersion?: number }) {
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [cases, setCases] = useState<LoadCase[]>([]);
  const [combinations, setCombinations] = useState<LoadCombination[]>([]);
  const [editingCombId, setEditingCombId] = useState<string | null>(null);
  const [name, setName] = useState('Основное сочетание № 1');
  const [kind, setKind] = useState<CombinationKind>('ultimate');
  const [normDesignation, setNormDesignation] = useState('СП 20.13330.2016');
  const [normEdition, setNormEdition] = useState('');
  const [normClause, setNormClause] = useState('');
  const [status, setStatus] = useState<'unverified' | 'checked'>('unverified');
  const [rows, setRows] = useState<Record<string, RowDraft>>({});
  const [busy, setBusy] = useState(false);
  const projectCases = useMemo(() => cases.filter(item => item.projectId === projectId), [cases, projectId]);
  const refresh = async () => { const [allCases, allCombinations] = await Promise.all([loadRepository.listCases(projectId), loadCombinationRepository.list(projectId)]); setCases(allCases); setCombinations(allCombinations); setRows(previous => { const next = { ...previous }; for (const item of allCases) if (!next[item.id]) next[item.id] = { selected: false, role: initialRole(item.kind), gammaF: '1.0', psi: '1.0', sourceReference: '', note: '' }; return next; }); };
  useEffect(() => { void refresh().catch(() => onNotify('Не удалось загрузить сочетания нагрузок.')); }, [projectId, refreshVersion]);
  useEffect(() => { if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId); else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? ''); }, [activeProjectId, projects, projectId]);
  const updateRow = (id: string, patch: Partial<RowDraft>) => setRows(current => ({ ...current, [id]: { ...current[id], ...patch } }));
  const startEdit = (comb: LoadCombination) => {
    setEditingCombId(comb.id);
    setName(comb.name);
    setKind(comb.kind);
    setNormDesignation(comb.normDesignation);
    setNormEdition(comb.normEdition);
    setNormClause(comb.normClause);
    setStatus(comb.verificationStatus);
    const nextRows: Record<string, RowDraft> = {};
    for (const c of projectCases) {
      const hit = comb.items.find(i => i.loadCaseId === c.id);
      nextRows[c.id] = hit
        ? { selected: true, role: hit.role, gammaF: String(hit.gammaF), psi: String(hit.psi), sourceReference: hit.sourceReference, note: hit.note }
        : { selected: false, role: initialRole(c.kind), gammaF: '1.0', psi: '1.0', sourceReference: '', note: '' };
    }
    setRows(nextRows);
  };
  const create = async () => {
    const selected = projectCases.filter(item => rows[item.id]?.selected);
    const items: LoadCombinationItem[] = selected.map(item => ({ loadCaseId: item.id, role: rows[item.id].role, gammaF: Number(rows[item.id].gammaF.replace(',', '.')), psi: Number(rows[item.id].psi.replace(',', '.')), sourceReference: rows[item.id].sourceReference.trim(), note: rows[item.id].note.trim() }));
    const t = stamp();
    const existing = editingCombId ? combinations.find(c => c.id === editingCombId) ?? null : null;
    const combination: LoadCombination = { id: existing?.id ?? uid(), projectId, name: name.trim(), kind, limitState: kind === 'ultimate' ? 'first' : kind === 'serviceability' ? 'second' : 'special', items, normDocumentId: null, normDesignation: normDesignation.trim(), normEdition: normEdition.trim(), normClause: normClause.trim(), verificationStatus: status, createdAt: existing?.createdAt ?? t, updatedAt: t, revision: (existing?.revision ?? 0) + 1 };
    const validation = validateLoadCombination(combination, projectCases);
    if (!validation.valid) { onNotify(validation.errors.join(' ')); return; }
    setBusy(true);
    try { await loadCombinationRepository.save(combination, { id: uid(), combinationId: combination.id, revision: combination.revision, snapshot: combination, createdAt: t }); await refresh(); setEditingCombId(null); setName(`Основное сочетание № ${combinations.length + 2}`); onNotify(validation.warnings.length ? `Сочетание сохранено. ${validation.warnings.join(' ')}` : `Сочетание ${existing ? `р${combination.revision} ` : ''}сохранено.`); }
    catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось сохранить сочетание.'); }
    finally { setBusy(false); }
  };
  const removeCombination = async (combination: LoadCombination) => {
    if (!window.confirm(`Удалить сочетание «${combination.name}»?`)) return;
    try { await loadCombinationRepository.delete(combination.id); await refresh(); onNotify('Сочетание нагрузок удалено.'); }
    catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось удалить сочетание.'); }
  };
  return <section className="surface-card settings-section">
    <div className="card-title"><div><span className="kicker">ШАГ 3 · СОЧЕТАНИЯ</span><h3>Сборка сочетания нагрузок</h3><p className="muted-copy">Коэффициенты вводятся вручную и сохраняются с источником. Автоматического нормативного подбора пока нет.</p></div></div>
    {projects.length === 0 ? <p className="muted-copy">Сначала создайте проект.</p> : <>
      <div className="form-grid">
        <label>Проект<select value={projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <label>Тип сочетания<select value={kind} onChange={e => setKind(e.target.value as CombinationKind)}>{Object.entries(COMBINATION_KIND_LABELS).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label className="form-wide">Название<input value={name} onChange={e => setName(e.target.value)} /></label>
        <label>Нормативный документ<input value={normDesignation} onChange={e => setNormDesignation(e.target.value)} placeholder="СП 20.13330.2016" /></label>
        <label>Редакция / изменения<input value={normEdition} onChange={e => setNormEdition(e.target.value)} placeholder="Например, изменения №…" /></label>
        <label>Пункт / таблица<input value={normClause} onChange={e => setNormClause(e.target.value)} placeholder="Пункт или таблица" /></label>
        <label>Статус проверки<select value={status} onChange={e => setStatus(e.target.value as 'unverified' | 'checked')}><option value="unverified">Не проверено</option><option value="checked">Проверено вручную</option></select></label>
      </div>
      <h4>Включить загружения и назначить коэффициенты</h4>
      {projectCases.length === 0 ? <p className="muted-copy">В выбранном проекте пока нет загружений.</p> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Включить</th><th>Загружение</th><th>Роль</th><th>γf</th><th>ψ</th><th>Источник коэффициентов</th></tr></thead><tbody>{projectCases.map(item => { const row = rows[item.id] ?? { selected: false, role: initialRole(item.kind), gammaF: '1', psi: '1', sourceReference: '', note: '' }; return <tr key={item.id}><td><input type="checkbox" checked={row.selected} onChange={e => updateRow(item.id, { selected: e.target.checked })}/></td><td>{item.name}<small className="muted-copy">{item.kind}</small></td><td><select value={row.role} onChange={e => updateRow(item.id, { role: e.target.value as CombinationRole })}>{Object.entries(COMBINATION_ROLE_LABELS).map(([roleKey, roleLabel]) => <option key={roleKey} value={roleKey}>{roleLabel}</option>)}</select></td><td><input aria-label={`γf ${item.name}`} inputMode="decimal" value={row.gammaF} onChange={e => updateRow(item.id, { gammaF: e.target.value })}/></td><td><input aria-label={`ψ ${item.name}`} inputMode="decimal" value={row.psi} onChange={e => updateRow(item.id, { psi: e.target.value })}/></td><td><input aria-label={`Источник коэффициентов ${item.name}`} value={row.sourceReference} onChange={e => updateRow(item.id, { sourceReference: e.target.value })} placeholder="Пункт СП / задание"/></td></tr>; })}</tbody></table></div>}
      <div className="section-actions"><button className="primary-button" disabled={busy || !projectId || !projectCases.some(item => rows[item.id]?.selected)} onClick={() => void create()}>{busy ? 'Сохранение…' : editingCombId ? 'Сохранить новую ревизию' : 'Сохранить сочетание'}</button>{editingCombId && <button className="secondary-button" onClick={() => setEditingCombId(null)}>Отмена</button>}</div>
      <div className="info-banner">Расчётный множитель строки = γf × ψ. Статус «Проверено вручную» фиксирует вашу проверку коэффициентов, не заменяя расчётное обоснование.</div>
      <h4>Сохранённые сочетания · {combinations.length}</h4>
      {combinations.length === 0 ? <p className="muted-copy">Сочетаний пока нет.</p> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Название</th><th>Тип</th><th>Загружений</th><th>Нормативное основание</th><th>Статус</th><th>Рев.</th><th></th></tr></thead><tbody>{combinations.map(item => <tr key={item.id}><td>{item.name}<small className="muted-copy">{item.items.map(line => `${projectCases.find(c => c.id === line.loadCaseId)?.name ?? 'Загружение'}: ${getCombinationFactor(line).toFixed(3)}`).join(' · ')}</small></td><td>{COMBINATION_KIND_LABELS[item.kind]}</td><td>{item.items.length}</td><td>{[item.normDesignation,item.normEdition,item.normClause].filter(Boolean).join(' · ') || 'Не указано'}</td><td>{item.verificationStatus === 'checked' ? 'Проверено вручную' : 'Не проверено'}</td><td>{item.revision}</td><td style={{ display: 'flex', gap: 10 }}><button className="text-button" onClick={() => startEdit(item)}>Ред.</button><button className="text-button" onClick={() => void removeCombination(item)}>Удалить</button></td></tr>)}</tbody></table></div>}
    </>}
  </section>;
}
