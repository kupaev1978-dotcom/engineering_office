import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../core/projects/model';
import type { LoadAction, LoadCase } from '../../core/loads/model';
import { formatLoadUnit } from '../../core/loads/model';
import type { StructuralModel } from '../../core/structural/model';
import type { StructuralLoadAssignment } from '../../core/structural/loadAssignments';
import { validateStructuralLoadAssignment } from '../../core/structural/loadAssignments';
import { loadRepository } from '../../infrastructure/database/loadRepository';
import { structuralRepository } from '../../infrastructure/database/structuralRepository';
import { structuralLoadAssignmentRepository } from '../../infrastructure/database/structuralLoadAssignmentRepository';

const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();

export function StructuralLoadAssignmentsWorkspace({ projects, activeProjectId, onNotify, refreshVersion = 0 }: { projects: Project[]; activeProjectId?: string; onNotify: (message: string) => void; refreshVersion?: number }) {
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [models, setModels] = useState<StructuralModel[]>([]);
  const [cases, setCases] = useState<LoadCase[]>([]);
  const [actions, setActions] = useState<LoadAction[]>([]);
  const [items, setItems] = useState<StructuralLoadAssignment[]>([]);
  const [modelId, setModelId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [actionId, setActionId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);

  const model = models.find(item => item.id === modelId);
  const loadCase = cases.find(item => item.id === caseId);
  const action = actions.find(item => item.id === actionId);
  const candidates = action?.distribution === 'point' ? (model?.nodes ?? []).map(item => ({ id: item.id, name: item.name, kind: 'node' as const }))
    : action?.distribution === 'line' ? (model?.members ?? []).map(item => ({ id: item.id, name: item.name, kind: 'member' as const })) : [];
  const assigned = useMemo(() => items.filter(item => item.structuralModelId === modelId), [items, modelId]);

  const refresh = async () => {
    const [nextModels, nextCases, nextItems] = await Promise.all([
      structuralRepository.list(projectId), loadRepository.listCases(projectId), structuralLoadAssignmentRepository.list(projectId),
    ]);
    setModels(nextModels); setCases(nextCases); setItems(nextItems);
    setModelId(current => nextModels.some(item => item.id === current) ? current : nextModels[0]?.id ?? '');
    setCaseId(current => nextCases.some(item => item.id === current) ? current : nextCases[0]?.id ?? '');
  };
  useEffect(() => { if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId); else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? ''); }, [activeProjectId, projects, projectId]);
  useEffect(() => { void refresh().catch(() => onNotify('Не удалось загрузить назначения нагрузок.')); }, [projectId, refreshVersion]);
  useEffect(() => {
    if (!caseId) { setActions([]); setActionId(''); return; }
    void loadRepository.listActions(caseId).then(next => { setActions(next); setActionId(current => next.some(item => item.id === current) ? current : next[0]?.id ?? ''); })
      .catch(() => onNotify('Не удалось загрузить воздействия выбранного загружения.'));
  }, [caseId, refreshVersion]);
  useEffect(() => { setTargetId(''); }, [modelId, actionId]);

  const create = async () => {
    if (!model || !loadCase || !action) { onNotify('Выберите расчётную схему, загружение и воздействие.'); return; }
    const target = candidates.find(item => item.id === targetId);
    if (!target) { onNotify('Выберите допустимую цель назначения.'); return; }
    const t = stamp();
    const item: StructuralLoadAssignment = {
      id: uid(), projectId, structuralModelId: model.id, loadCaseId: loadCase.id, loadActionId: action.id,
      targetKind: target.kind, targetId: target.id,
      assignmentKind: target.kind === 'node' ? 'nodal-force' : 'member-line-load',
      sourceValue: action.value, sourceUnit: action.unit, value: action.value,
      unit: target.kind === 'node' ? 'kN' : 'kN/m', axis: action.axis, sign: action.sign,
      sourceName: action.name, sourceRevision: action.revision, note: action.note,
      createdAt: t, updatedAt: t, revision: 1,
    };
    const validation = validateStructuralLoadAssignment(item, model, loadCase, action, items);
    if (!validation.valid) { onNotify(validation.errors.join(' ')); return; }
    setBusy(true);
    try {
      await structuralLoadAssignmentRepository.save(item, { id: uid(), assignmentId: item.id, revision: 1, snapshot: item, createdAt: t });
      await refresh(); onNotify(validation.warnings.length ? `Назначение сохранено. ${validation.warnings.join(' ')}` : 'Нагрузка назначена расчётной схеме.');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось сохранить назначение.'); }
    finally { setBusy(false); }
  };

  return <section className="surface-card settings-section">
    <div className="card-title"><div><span className="kicker">ШАГ 5 · СВЯЗЬ НАГРУЗОК</span><h3>Назначение воздействий расчётной схеме</h3>
      <p className="muted-copy">Сосредоточенная сила → узел (кН); линейная нагрузка → стержень (кН/м). Площадные нагрузки и преобразования через грузовую ширину пока не поддерживаются.</p></div></div>
    {projects.length === 0 ? <p className="muted-copy">Сначала создайте проект.</p> : <>
      <div className="form-grid">
        <label>Проект<select value={projectId} onChange={event => setProjectId(event.target.value)}>{projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Расчётная схема<select value={modelId} onChange={event => setModelId(event.target.value)}><option value="">— выберите —</option>{models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Загружение<select value={caseId} onChange={event => setCaseId(event.target.value)}><option value="">— выберите —</option>{cases.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Воздействие<select value={actionId} onChange={event => setActionId(event.target.value)}><option value="">— выберите —</option>{actions.map(item => <option key={item.id} value={item.id}>{item.name} · {item.value} {formatLoadUnit(item.unit)}</option>)}</select></label>
        <label className="form-wide">Цель назначения<select value={targetId} onChange={event => setTargetId(event.target.value)}><option value="">— выберите —</option>{candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button className="primary-button" disabled={busy || !model || !action || !targetId || action.distribution === 'area'} onClick={() => void create()}>Назначить нагрузку</button>
      </div>
      {action?.distribution === 'area' && <p className="status-note">Площадное воздействие нельзя напрямую назначить одномерному стержню. Сначала потребуется задать грузовую ширину и отдельное правило преобразования.</p>}
      <h4>Сохранённые назначения</h4>
      {assigned.length === 0 ? <p className="muted-copy">Для выбранной схемы назначений пока нет.</p> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Воздействие</th><th>Цель</th><th>Значение</th><th>Направление</th><th></th></tr></thead><tbody>
        {assigned.map(item => <tr key={item.id}><td>{item.sourceName}</td><td>{item.targetKind === 'node' ? 'Узел' : 'Стержень'} · {model?.nodes.find(node => node.id === item.targetId)?.name ?? model?.members.find(member => member.id === item.targetId)?.name ?? 'цель недоступна'}</td><td>{item.sign > 0 ? '+' : '−'}{item.value} {formatLoadUnit(item.unit)}</td><td>{item.axis.toUpperCase()}</td><td><button className="text-button" onClick={() => void structuralLoadAssignmentRepository.delete(item.id).then(refresh).then(() => onNotify('Назначение удалено.')).catch(() => onNotify('Не удалось удалить назначение.'))}>Удалить</button></td></tr>)}
      </tbody></table></div>}
    </>}
  </section>;
}
