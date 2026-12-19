import { useEffect, useMemo, useState } from 'react';
import type { Project } from '../../core/projects/model';
import type { MaterialDefinition } from '../../core/geometry/solids/model';
import type { SectionModel } from '../../core/geometry/sections/model';
import { BUILT_IN_MATERIALS } from '../../core/geometry/solids/operations';
import { calculateSectionSecondMoments } from '../../core/geometry/sections/operations';
import type { StructuralModel, StructuralNode, StructuralMember, StructuralSupport } from '../../core/structural/model';
import { memberLength, validateStructuralModel } from '../../core/structural/operations';
import { structuralRepository } from '../../infrastructure/database/structuralRepository';
import { structuralLoadAssignmentRepository } from '../../infrastructure/database/structuralLoadAssignmentRepository';
import { solidRepository } from '../../infrastructure/database/solidRepository';
import { sectionRepository } from '../../infrastructure/database/sectionRepository';

const uid = () => crypto.randomUUID(), stamp = () => new Date().toISOString();
const blank = (projectId: string): StructuralModel => ({ id: uid(), projectId, name: 'Расчётная схема № 1', description: '', nodes: [], members: [], supports: [], createdAt: stamp(), updatedAt: stamp(), revision: 1 });

const defaultEForCategory = (cat: MaterialDefinition['category']) =>
  cat === 'steel' ? '206000' : cat === 'concrete' ? '30000' : cat === 'timber' ? '10000' : '25000';

export function StructuralModelWorkspace({
  projects,
  activeProjectId,
  onNotify,
  onDataChanged,
}: {
  projects: Project[];
  activeProjectId?: string;
  onNotify: (message: string) => void;
  onDataChanged?: () => void;
}) {
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [models, setModels] = useState<StructuralModel[]>([]);
  const [materials, setMaterials] = useState<MaterialDefinition[]>([]);
  const [sections, setSections] = useState<SectionModel[]>([]);
  const [modelId, setModelId] = useState('');
  const [busy, setBusy] = useState(false);

  const [modelName, setModelName] = useState('Расчётная схема № 1');
  const [nodeName, setNodeName] = useState('Узел 1'), [x, setX] = useState('0'), [y, setY] = useState('0'), [z, setZ] = useState('0');
  const [memberName, setMemberName] = useState('Стержень 1'), [start, setStart] = useState(''), [end, setEnd] = useState('');
  const [kind, setKind] = useState<'bar' | 'beam'>('bar');
  const [selectedMaterialId, setSelectedMaterialId] = useState('manual');
  const [selectedSectionId, setSelectedSectionId] = useState('manual');
  const [e, setE] = useState('206000'), [area, setArea] = useState('2000'), [inertia, setInertia] = useState('20000000');
  const [startHinge, setStartHinge] = useState(false);
  const [endHinge, setEndHinge] = useState(false);
  const [supportNode, setSupportNode] = useState(''), [supportKind, setSupportKind] = useState<'fixed' | 'pinned' | 'roller-x' | 'roller-y' | 'custom'>('pinned');
  const [springKx, setSpringKx] = useState(''), [springKy, setSpringKy] = useState('25000'), [springKrz, setSpringKrz] = useState('');

  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId);
    else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? '');
  }, [activeProjectId, projects, projectId]);

  const current = models.find(m => m.id === modelId) ?? null;
  const projectSections = useMemo(() => sections.filter(s => s.projectId === projectId), [sections, projectId]);

  const refresh = async (preferred?: string) => {
    await solidRepository.seedMaterials(BUILT_IN_MATERIALS);
    const [all, mats, secs] = await Promise.all([
      structuralRepository.list(projectId),
      solidRepository.listMaterials(),
      sectionRepository.list(),
    ]);
    setModels(all);
    setMaterials(mats);
    setSections(secs);
    const chosen = preferred ?? (all.some(m => m.id === modelId) ? modelId : all[0]?.id ?? '');
    setModelId(chosen);
  };

  useEffect(() => { void refresh().catch(() => onNotify('Не удалось загрузить расчётные схемы.')); }, [projectId]);
  useEffect(() => {
    if (current) {
      setModelName(current.name);
      setStart(current.nodes[0]?.id ?? '');
      setEnd(current.nodes[1]?.id ?? '');
      setSupportNode(current.nodes[0]?.id ?? '');
    }
  }, [modelId, models.length]);

  const onMaterialPick = (id: string) => {
    setSelectedMaterialId(id);
    const mat = materials.find(m => m.id === id);
    if (mat) setE(defaultEForCategory(mat.category));
  };

  const onSectionPick = (id: string) => {
    setSelectedSectionId(id);
    const sec = projectSections.find(s => s.id === id);
    if (sec) {
      const inertiaRes = calculateSectionSecondMoments(sec.geometry);
      setArea(String(Math.round(sec.metrics.areaM2 * 1e6)));
      setInertia(String(Math.round(inertiaRes.ixM4 * 1e12)));
    }
  };

  const save = async (next: StructuralModel, removedTargets?: { nodeIds?: string[]; memberIds?: string[] }) => {
    const v = validateStructuralModel(next);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      const t = stamp(), exists = models.some(item => item.id === next.id);
      const updated = { ...next, updatedAt: t, revision: exists ? next.revision + 1 : 1 };
      await structuralRepository.save(updated, { id: uid(), modelId: updated.id, revision: updated.revision, snapshot: updated, createdAt: t });
      const removedCount = removedTargets
        ? await structuralLoadAssignmentRepository.deleteByTargets(updated.id, removedTargets.nodeIds ?? [], removedTargets.memberIds ?? [])
        : 0;
      await refresh(updated.id);
      onDataChanged?.();
      const extra = removedCount ? ` Удалено связанных назначений нагрузок: ${removedCount}.` : '';
      onNotify(v.warnings.length ? `Схема сохранена.${extra} ${v.warnings.join(' ')}` : `Схема сохранена.${extra}`);
    } catch (err) { onNotify(err instanceof Error ? err.message : 'Не удалось сохранить схему.'); }
    finally { setBusy(false); }
  };

  const update = (patch: Partial<StructuralModel>) => { if (current) void save({ ...current, ...patch }); };

  const addNode = () => {
    if (!current) return;
    const n: StructuralNode = { id: uid(), modelId: current.id, name: nodeName.trim(), x: Number(x.replace(',', '.')), y: Number(y.replace(',', '.')), z: Number(z.replace(',', '.')), createdAt: stamp(), updatedAt: stamp() };
    if (!n.name || ![n.x, n.y, n.z].every(Number.isFinite)) { onNotify('Проверьте имя и координаты узла.'); return; }
    void save({ ...current, nodes: [...current.nodes, n] });
    setNodeName(`Узел ${current.nodes.length + 2}`);
  };

  const addMember = () => {
    if (!current) return;
    const mat = materials.find(m => m.id === selectedMaterialId);
    const m: StructuralMember = {
      id: uid(),
      modelId: current.id,
      name: memberName.trim(),
      startNodeId: start,
      endNodeId: end,
      kind,
      materialName: mat ? mat.name : 'Задан вручную',
      elasticModulusMPa: Number(e.replace(',', '.')),
      areaMm2: Number(area.replace(',', '.')),
      inertiaMm4: kind === 'beam' ? Number(inertia.replace(',', '.')) : null,
      startHinge: kind === 'beam' ? startHinge : true,
      endHinge: kind === 'beam' ? endHinge : true,
      createdAt: stamp(),
      updatedAt: stamp(),
    };
    void save({ ...current, members: [...current.members, m] });
    setMemberName(`Стержень ${current.members.length + 2}`);
  };

  const addSupport = () => {
    if (!current) return;
    const parseSpring = (raw: string) => {
      if (!raw.trim()) return null;
      const val = Number(raw.replace(',', '.'));
      return Number.isFinite(val) && val > 0 ? val : null;
    };
    const s: StructuralSupport = {
      id: uid(), modelId: current.id, nodeId: supportNode, kind: supportKind,
      ux: supportKind === 'fixed' || supportKind === 'pinned' || supportKind === 'roller-y',
      uy: supportKind === 'fixed' || supportKind === 'pinned' || supportKind === 'roller-x',
      uz: supportKind === 'fixed' || supportKind === 'pinned' || supportKind === 'roller-x' || supportKind === 'roller-y',
      rx: supportKind === 'fixed', ry: supportKind === 'fixed', rz: supportKind === 'fixed',
      rigidRz: supportKind === 'fixed',
      ...(supportKind === 'custom' ? {
        springKxKNPerM: parseSpring(springKx),
        springKyKNPerM: parseSpring(springKy),
        springRzKNMPerRad: parseSpring(springKrz),
      } : {}),
      createdAt: stamp(), updatedAt: stamp(),
    };
    void save({ ...current, supports: [...current.supports, s] });
  };

  const removeNode = (nodeId: string) => {
    if (!current) return;
    const removedMembers = current.members.filter(m => m.startNodeId === nodeId || m.endNodeId === nodeId).map(m => m.id);
    void save({ ...current, nodes: current.nodes.filter(v => v.id !== nodeId), members: current.members.filter(m => m.startNodeId !== nodeId && m.endNodeId !== nodeId), supports: current.supports.filter(s => s.nodeId !== nodeId) }, { nodeIds: [nodeId], memberIds: removedMembers });
  };
  const removeMember = (memberId: string) => { if (!current) return; void save({ ...current, members: current.members.filter(m => m.id !== memberId) }, { memberIds: [memberId] }); };
  const removeSupport = (supportId: string) => { if (!current) return; void save({ ...current, supports: current.supports.filter(s => s.id !== supportId) }); };
  const validation = useMemo(() => current ? validateStructuralModel(current) : null, [current]);

  return (
    <section className="surface-card settings-section">
      <div className="card-title"><div><span className="kicker">ШАГ 4 · РАСЧЁТНАЯ СХЕМА</span><h3>Узлы, стержни и опоры</h3><p className="muted-copy">Координаты в м; E в МПа; A в мм²; I в мм⁴. Поддерживается выбор материалов и сечений из базы проекта.</p></div></div>
      {projects.length === 0 ? <p className="muted-copy">Сначала создайте проект.</p> : (
        <>
          <div className="form-grid">
            <label>Проект<select value={projectId} onChange={ev => setProjectId(ev.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
            <label>Существующая схема<select value={modelId} onChange={ev => setModelId(ev.target.value)}><option value="">— выберите —</option>{models.map(m => <option key={m.id} value={m.id}>{m.name} (р{m.revision})</option>)}</select></label>
            <label className="form-wide">Название схемы<input value={modelName} onChange={ev => setModelName(ev.target.value)} /></label>
            <button className="primary-button" disabled={busy || !projectId} onClick={() => { const m = blank(projectId); m.name = modelName.trim() || m.name; void save(m); }}>Создать схему</button>
            {current && <button className="secondary-button" disabled={busy} onClick={() => update({ name: modelName.trim() })}>Сохранить название</button>}
          </div>
          {current && (
            <>
              <div className="form-grid" style={{ marginTop: 14 }}>
                <label>Имя узла<input value={nodeName} onChange={ev => setNodeName(ev.target.value)} /></label>
                <label>X, м<input value={x} onChange={ev => setX(ev.target.value)} /></label>
                <label>Y, м<input value={y} onChange={ev => setY(ev.target.value)} /></label>
                <label>Z, м<input value={z} onChange={ev => setZ(ev.target.value)} /></label>
                <button className="secondary-button" onClick={addNode} disabled={busy}>Добавить узел</button>
              </div>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Узел</th><th>X, м</th><th>Y, м</th><th>Z, м</th><th></th></tr></thead><tbody>{current.nodes.map(n => <tr key={n.id}><td>{n.name}</td><td>{n.x}</td><td>{n.y}</td><td>{n.z}</td><td><button className="text-button" onClick={() => removeNode(n.id)}>Удалить</button></td></tr>)}</tbody></table></div>

              <h4>Стержневые и балочные элементы</h4>
              <div className="form-grid">
                <label>Название<input value={memberName} onChange={ev => setMemberName(ev.target.value)} /></label>
                <label>Тип элемента<select value={kind} onChange={ev => setKind(ev.target.value as 'bar' | 'beam')}><option value="bar">Стержень фермы (осевой)</option><option value="beam">Балка / ригель / стойка (изгиб + ось)</option></select></label>
                <label>Начальный узел<select value={start} onChange={ev => setStart(ev.target.value)}>{current.nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
                <label>Конечный узел<select value={end} onChange={ev => setEnd(ev.target.value)}>{current.nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
                <label>Материал из справочника<select value={selectedMaterialId} onChange={ev => onMaterialPick(ev.target.value)}><option value="manual">Задать E вручную</option>{materials.map(mat => <option key={mat.id} value={mat.id}>{mat.name}</option>)}</select></label>
                <label>Сечение из «Геометрии PRO»<select value={selectedSectionId} onChange={ev => onSectionPick(ev.target.value)}><option value="manual">Задать A и I вручную</option>{projectSections.map(sec => <option key={sec.id} value={sec.id}>{sec.name} (A={Math.round(sec.metrics.areaM2 * 1e6)} мм²)</option>)}</select></label>
                <label>Модуль E, МПа<input value={e} onChange={ev => setE(ev.target.value)} /></label>
                <label>Площадь A, мм²<input value={area} onChange={ev => setArea(ev.target.value)} /></label>
                {kind === 'beam' && (
                  <>
                    <label>Момент инерции I, мм⁴<input value={inertia} onChange={ev => setInertia(ev.target.value)} /></label>
                    <label className="snap-toggle"><input type="checkbox" checked={startHinge} onChange={ev => setStartHinge(ev.target.checked)} /> Шарнир в начале (i)</label>
                    <label className="snap-toggle"><input type="checkbox" checked={endHinge} onChange={ev => setEndHinge(ev.target.checked)} /> Шарнир в конце (j)</label>
                  </>
                )}
                <button className="secondary-button" disabled={busy || current.nodes.length < 2} onClick={addMember}>Добавить элемент</button>
              </div>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Элемент</th><th>Тип</th><th>Материал</th><th>Узлы / шарниры</th><th>L, м</th><th>E, МПа</th><th>A, мм²</th><th></th></tr></thead><tbody>{current.members.map(m => <tr key={m.id}><td>{m.name}</td><td>{m.kind === 'bar' ? 'Стержень' : 'Балка/рама'}</td><td>{m.materialName}</td><td>{m.startHinge && m.kind === 'beam' ? '○ ' : ''}{current.nodes.find(n => n.id === m.startNodeId)?.name} — {current.nodes.find(n => n.id === m.endNodeId)?.name}{m.endHinge && m.kind === 'beam' ? ' ○' : ''}</td><td>{memberLength(current, m.id)?.toFixed(3) ?? '—'}</td><td>{m.elasticModulusMPa}</td><td>{m.areaMm2}</td><td><button className="text-button" onClick={() => removeMember(m.id)}>Удалить</button></td></tr>)}</tbody></table></div>

              <h4>Опоры и закрепления</h4>
              <div className="form-grid">
                <label>Узел<select value={supportNode} onChange={ev => setSupportNode(ev.target.value)}>{current.nodes.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}</select></label>
                <label>Тип опоры<select value={supportKind} onChange={ev => setSupportKind(ev.target.value as typeof supportKind)}><option value="fixed">Жёсткая заделка (UX, UY, RZ)</option><option value="pinned">Шарнирная неподвижная (UX, UY)</option><option value="roller-x">Подвижная по X (UY)</option><option value="roller-y">Подвижная по Y (UX)</option><option value="custom">Упругая опора / пружины (kx, ky, krz)</option></select></label>
                {supportKind === 'custom' && (
                  <>
                    <label>Пружина kx, кН/м<input inputMode="decimal" value={springKx} onChange={ev => setSpringKx(ev.target.value)} placeholder="напр. 15000" /></label>
                    <label>Пружина ky, кН/м<input inputMode="decimal" value={springKy} onChange={ev => setSpringKy(ev.target.value)} placeholder="напр. 25000" /></label>
                    <label>Поворот krz, кН·м/рад<input inputMode="decimal" value={springKrz} onChange={ev => setSpringKrz(ev.target.value)} placeholder="опционально" /></label>
                  </>
                )}
                <button className="secondary-button" disabled={busy || !current.nodes.length} onClick={addSupport}>Добавить опору</button>
              </div>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Узел</th><th>Тип</th><th>Закрепления / пружины</th><th></th></tr></thead><tbody>{current.supports.map(s => <tr key={s.id}><td>{current.nodes.find(n => n.id === s.nodeId)?.name}</td><td>{{ fixed: 'Жёсткое закрепление', pinned: 'Шарнирное', 'roller-x': 'Подвижная по X', 'roller-y': 'Подвижная по Y', custom: 'Упругая (пружины)' }[s.kind]}</td><td>{[s.ux, s.uy, s.uz, s.rx, s.ry, s.rz].map(v => v ? '●' : '—').join(' ')}{[s.springKxKNPerM ? `kx=${s.springKxKNPerM}` : null, s.springKyKNPerM ? `ky=${s.springKyKNPerM}` : null, s.springRzKNMPerRad ? `krz=${s.springRzKNMPerRad}` : null].filter(Boolean).join(', ') ? ` · ${[s.springKxKNPerM ? `kx=${s.springKxKNPerM}` : null, s.springKyKNPerM ? `ky=${s.springKyKNPerM}` : null, s.springRzKNMPerRad ? `krz=${s.springRzKNMPerRad}` : null].filter(Boolean).join(', ')}` : ''}</td><td><button className="text-button" onClick={() => removeSupport(s.id)}>Удалить</button></td></tr>)}</tbody></table></div>
              <div className="status-note">{validation?.valid ? 'Ошибок целостности модели не обнаружено.' : 'Есть ошибки модели.'} {validation?.warnings.join(' ')}</div>
            </>
          )}
        </>
      )}
    </section>
  );
}
