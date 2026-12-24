import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../core/projects/model';
import type { LoadAction, LoadCase } from '../../core/loads/model';
import { formatLoadUnit } from '../../core/loads/model';
import type { StructuralModel } from '../../core/structural/model';
import type { StructuralLoadAssignment } from '../../core/structural/loadAssignments';
import { validateStructuralLoadAssignment } from '../../core/structural/loadAssignments';
import { formatQuantity } from '../../core/units/model';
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
  const [tributaryWidth, setTributaryWidth] = useState('');
  const [busy, setBusy] = useState(false);

  const model = models.find(item => item.id === modelId);
  const loadCase = cases.find(item => item.id === caseId);
  const action = actions.find(item => item.id === actionId);
  const parsedWidth = Number(tributaryWidth.replace(',', '.'));
  const widthValid = Number.isFinite(parsedWidth) && parsedWidth > 0;
  const effectiveLineLoad = action?.distribution === 'area' && widthValid ? action.value * parsedWidth : null;
  const candidates = action?.distribution === 'point'
    ? (model?.nodes ?? []).map(item => ({ id: item.id, name: item.name, kind: 'node' as const }))
    : action?.distribution === 'line' || action?.distribution === 'area'
      ? (model?.members ?? []).map(item => ({ id: item.id, name: item.name, kind: 'member' as const }))
      : [];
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
  useEffect(() => { setTargetId(''); setTributaryWidth(''); }, [modelId, actionId]);

  const create = async () => {
    if (!model || !loadCase || !action) { onNotify('Выберите расчётную схему, загружение и воздействие.'); return; }
    if (action.distribution === 'area' && !widthValid) {
      onNotify('Укажите грузовую ширину b > 0, м: площадная нагрузка преобразуется в линейную q = p·b.');
      return;
    }
    const target = candidates.find(item => item.id === targetId);
    if (!target) { onNotify('Выберите допустимую цель назначения.'); return; }
    const isArea = action.distribution === 'area';
    const width = isArea ? parsedWidth : undefined;
    const value = isArea && width !== undefined ? action.value * width : action.value;
    const t = stamp();
    const item: StructuralLoadAssignment = {
      id: uid(), projectId, structuralModelId: model.id, loadCaseId: loadCase.id, loadActionId: action.id,
      targetKind: target.kind, targetId: target.id,
      assignmentKind: target.kind === 'node' ? 'nodal-force' : 'member-line-load',
      sourceValue: action.value, sourceUnit: action.unit, value,
      unit: target.kind === 'node' ? 'kN' : 'kN/m',
      ...(isArea && width !== undefined ? { tributaryWidthM: width } : {}),
      axis: action.axis, sign: action.sign,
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
      <p className="muted-copy">Сосредоточенная сила → узел (кН); линейная нагрузка → стержень (кН/м); площадная нагрузка → стержень через грузовую ширину b: q = p · b (кН/м).</p></div></div>
    {projects.length === 0 ? <p className="muted-copy">Сначала создайте проект.</p> : <>
      <div className="form-grid">
        <label>Проект<select value={projectId} onChange={event => setProjectId(event.target.value)}>{projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Расчётная схема<select value={modelId} onChange={event => setModelId(event.target.value)}><option value="">— выберите —</option>{models.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Загружение<select value={caseId} onChange={event => setCaseId(event.target.value)}><option value="">— выберите —</option>{cases.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Воздействие<select value={actionId} onChange={event => setActionId(event.target.value)}><option value="">— выберите —</option>{actions.map(item => <option key={item.id} value={item.id}>{item.name} · {item.value} {formatLoadUnit(item.unit)}</option>)}</select></label>
        <label className="form-wide">Цель назначения<select value={targetId} onChange={event => setTargetId(event.target.value)}><option value="">— выберите —</option>{candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {action?.distribution === 'area' && (
          <label>Грузовая ширина b, м<input inputMode="decimal" value={tributaryWidth} onChange={event => setTributaryWidth(event.target.value)} placeholder="Например, 3.0" /></label>
        )}
        <button className="primary-button" disabled={busy || !model || !action || !targetId || (action.distribution === 'area' && !widthValid)} onClick={() => void create()}>Назначить нагрузку</button>
      </div>
      {action?.distribution === 'area' && (
        <p className={effectiveLineLoad !== null ? 'info-banner' : 'status-note'} style={{ marginTop: 10 }}>
          {effectiveLineLoad !== null
            ? <>Преобразование через грузовую ширину: <b>q = p · b = {formatQuantity(action.value, 3)} × {formatQuantity(parsedWidth, 3)} = {formatQuantity(effectiveLineLoad, 3)} кН/м</b> — на стержень будет передана линейная нагрузка {formatQuantity(effectiveLineLoad, 3)} кН/м.</>
            : 'Укажите грузовую ширину b — линейная нагрузка на стержень q = p · b появится здесь.'}
        </p>
      )}
      <h4>Сохранённые назначения</h4>
      {assigned.length === 0 ? <p className="muted-copy">Для выбранной схемы назначений пока нет.</p> : <div className="table-wrap"><table className="data-table"><thead><tr><th>Воздействие</th><th>Цель</th><th>Значение</th><th>Направление</th><th></th></tr></thead><tbody>
        {assigned.map(item => {
          const areaConverted = item.sourceUnit === 'kN/m2' && typeof item.tributaryWidthM === 'number';
          const valueLabel = areaConverted
            ? `${item.sign > 0 ? '+' : '−'}p = ${formatQuantity(item.sourceValue, 2)} кН/м² × b = ${formatQuantity(item.tributaryWidthM!, 2)} м = ${formatQuantity(item.value, 2)} кН/м`
            : `${item.sign > 0 ? '+' : '−'}${formatQuantity(item.value, 3)} ${formatLoadUnit(item.unit)}`;
          return <tr key={item.id}><td>{item.sourceName}</td><td>{item.targetKind === 'node' ? 'Узел' : 'Стержень'} · {model?.nodes.find(node => node.id === item.targetId)?.name ?? model?.members.find(member => member.id === item.targetId)?.name ?? 'цель недоступна'}</td><td>{valueLabel}</td><td>{item.axis.toUpperCase()}</td><td><button className="text-button" onClick={() => void structuralLoadAssignmentRepository.delete(item.id).then(refresh).then(() => onNotify('Назначение удалено.')).catch(() => onNotify('Не удалось удалить назначение.'))}>Удалить</button></td></tr>;
        })}
      </tbody></table></div>}
    </>}
  </section>;
}
