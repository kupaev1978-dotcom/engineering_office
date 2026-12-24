import { useEffect, useMemo, useState } from 'react';
import { Activity, Calculator, ChevronRight, ClipboardList, Layers, ListChecks, Ruler } from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import { formatLoadUnit, LOAD_CASE_KIND_LABELS, LOAD_DISTRIBUTION_LABELS, LOAD_UNIT_BY_DISTRIBUTION, type LoadAction, type LoadActionRevision, type LoadAxis, type LoadCase, type LoadCaseKind, type LoadDistribution } from '../../core/loads/model';
import { validateLoadAction, validateLoadCase } from '../../core/loads/operations';
import { loadRepository } from '../../infrastructure/database/loadRepository';
import { loadCombinationRepository } from '../../infrastructure/database/loadCombinationRepository';
import { CombinationsWorkspace } from './CombinationsWorkspace';
import { StructuralModelWorkspace } from './StructuralModelWorkspace';
import { StructuralLoadAssignmentsWorkspace } from './StructuralLoadAssignmentsWorkspace';
import { AxialAnalysisWorkspace } from './AxialAnalysisWorkspace';
import { BeamBendingWorkspace } from './BeamBendingWorkspace';
import { DesignerChecksWorkspace } from './DesignerChecksWorkspace';
import { DesignerChecksHub } from './DesignerChecksHub';
import { getDesignerGroup } from './designerChecksGroups';
import { useAppNav } from '../navigation/AppNav';
import { ScreenHeader } from '../navigation/ScreenHeader';

/** Экраны раздела «Нагрузки и МКЭ»: по одному инструменту на экран вместо простыни. */
const LOADS_SCREENS = [
  { id: 'cases', title: 'Загружения и воздействия', detail: 'Реестр загружений, нагрузки и привязка к элементам', Icon: Layers },
  { id: 'combinations', title: 'Сочетания нагрузок', detail: 'Основные и особые сочетания с коэффициентами', Icon: ListChecks },
  { id: 'model', title: 'Расчётная схема', detail: 'Узлы, стержни, опоры и жёсткости', Icon: Ruler },
  { id: 'assignments', title: 'Назначение нагрузок', detail: 'Распределение воздействий по схеме', Icon: ClipboardList },
  { id: 'axial', title: 'Осевой расчёт', detail: 'Продольные усилия, перемещения и реакции', Icon: Activity },
  { id: 'beam', title: 'Расчёт балки', detail: 'Эпюры, прогибы и подбор сечения', Icon: Activity },
  { id: 'checks', title: 'Проверки конструктора', detail: 'СП 20 / 63 / 16 / 22 / 15 / 2.13130 / 14: группы проверок и пакетный режим', Icon: Calculator },
] as const;

type LoadsScreen = typeof LOADS_SCREENS[number]['id'] | `checks-${string}`;

const stamp = () => new Date().toISOString();
const id = () => crypto.randomUUID();
export function LoadsWorkspace({ projects, elements, activeProjectId, onNotify, onCalculationSaved }: { projects: Project[]; elements: ConstructionElement[]; activeProjectId?: string; onNotify: (message: string) => void; onCalculationSaved?: () => void }) {
 const nav = useAppNav();
 const screen = (nav.screen ?? '') as LoadsScreen | '';
 const checksGroup = screen.startsWith('checks-') ? getDesignerGroup(screen.slice('checks-'.length)) : null;
 const isChecksBatch = screen === 'checks-batch';
 const isChecksHub = screen === 'checks' || (screen.startsWith('checks-') && !checksGroup && !isChecksBatch);
 const screenMeta = LOADS_SCREENS.find(s => s.id === screen);
 const checksTitle = screen === 'checks'
   ? 'Проверки конструктора'
   : isChecksBatch
     ? 'Пакетный прогон по элементам'
     : checksGroup?.title;
 const headerTitle = checksTitle ?? screenMeta?.title ?? 'Нагрузки и МКЭ';
 const headerSubtitle = screen === 'checks'
   ? 'Группы проверок СП 20 / 63 / 16 / 22 / 15 / 2.13130 / 14 и пакетный режим'
   : isChecksBatch
     ? 'Все применимые проверки СП по элементам проекта разом, сводка и сохранение'
     : checksGroup?.detail ?? screenMeta?.detail;
 const [cases,setCases]=useState<LoadCase[]>([]),[actions,setActions]=useState<LoadAction[]>([]),[counts,setCounts]=useState<Record<string,number>>({}),[projectId,setProjectId]=useState(projects[0]?.id??''),[selectedId,setSelectedId]=useState('');
 const [caseName,setCaseName]=useState('Постоянные нагрузки'),[kind,setKind]=useState<LoadCaseKind>('permanent'),[description,setDescription]=useState('');
 const [name,setName]=useState('Распределённая нагрузка'),[distribution,setDistribution]=useState<LoadDistribution>('area'),[value,setValue]=useState(''),[axis,setAxis]=useState<LoadAxis>('z'),[sign,setSign]=useState<'1'|'-1'>('-1'),[elementId,setElementId]=useState(''),[source,setSource]=useState(''),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[syncVersion,setSyncVersion]=useState(0);
 const bumpSync=()=>setSyncVersion(v=>v+1);
 const selected=cases.find(c=>c.id===selectedId);
 const actionElements=useMemo(()=>elements.filter(e=>e.projectId===(selected?.projectId??projectId)),[elements,selected?.projectId,projectId]);
 const refresh=async(preferred?:string)=>{const all=await loadRepository.listCases();setCases(all);const allActions=await loadRepository.listActions();setCounts(allActions.reduce<Record<string,number>>((acc,item)=>{acc[item.loadCaseId]=(acc[item.loadCaseId]??0)+1;return acc;},{}));const chosen=preferred&&all.some(c=>c.id===preferred)?preferred:selectedId&&all.some(c=>c.id===selectedId)?selectedId:all[0]?.id??'';setSelectedId(chosen);setActions(chosen?await loadRepository.listActions(chosen):[]);};
 useEffect(()=>{void refresh().catch(()=>onNotify('Не удалось загрузить реестр нагрузок.'));},[]);
 useEffect(()=>{if(selectedId){void loadRepository.listActions(selectedId).then(setActions).catch(()=>onNotify('Не удалось загрузить воздействия.'));const current=cases.find(c=>c.id===selectedId);if(current)setProjectId(current.projectId);}else setActions([]);},[selectedId]);
 useEffect(()=>{setElementId('');},[selectedId]);
 useEffect(()=>{if(!projects.some(p=>p.id===projectId))setProjectId(projects[0]?.id??'');},[projects,projectId]);
 const createCase=async()=>{if(!projectId){onNotify('Сначала создайте проект.');return;}const t=stamp();const item:LoadCase={id:id(),projectId,name:caseName.trim(),kind,description:description.trim(),normDocumentId:null,normReference:'',createdAt:t,updatedAt:t,revision:1};const v=validateLoadCase(item);if(!v.valid){onNotify(v.errors.join(' '));return;}setBusy(true);try{await loadRepository.saveCase(item,{id:id(),loadCaseId:item.id,revision:1,snapshot:item,createdAt:t});setCaseName('');setDescription('');await refresh(item.id);bumpSync();onNotify('Загружение сохранено. Нормативное основание пока не назначено.');}catch(e){onNotify(e instanceof Error?e.message:'Не удалось сохранить загружение.');}finally{setBusy(false);}};
 const createAction=async()=>{if(!selected){onNotify('Сначала создайте или выберите загружение.');return;}const t=stamp();const item:LoadAction={id:id(),loadCaseId:selected.id,projectId:selected.projectId,elementId:elementId||null,name:name.trim(),distribution,value:Number(value.replace(',','.')),unit:LOAD_UNIT_BY_DISTRIBUTION[distribution],axis,sign:Number(sign) as 1|-1,sourceReference:source.trim(),note:note.trim(),createdAt:t,updatedAt:t,revision:1};const v=validateLoadAction(item);if(!v.valid){onNotify(v.errors.join(' '));return;}if(item.elementId&&!elements.some(e=>e.id===item.elementId&&e.projectId===item.projectId)){onNotify('Элемент не принадлежит проекту загружения.');return;}setBusy(true);try{const revision:LoadActionRevision={id:id(),loadActionId:item.id,revision:1,snapshot:item,createdAt:t};await loadRepository.saveAction(item,revision);setValue('');setNote('');setSource('');await refresh(selected.id);bumpSync();onNotify('Нагрузочное воздействие сохранено.');}catch(e){onNotify(e instanceof Error?e.message:'Не удалось сохранить воздействие.');}finally{setBusy(false);}};
 const deleteCase=async()=>{if(!selected)return;const combinations=await loadCombinationRepository.list(selected.projectId);const usedIn=combinations.filter(c=>c.items.some(i=>i.loadCaseId===selected.id));if(usedIn.length){onNotify(`Нельзя удалить загружение: оно используется в сочетаниях (${usedIn.map(c=>c.name).join(', ')}). Сначала удалите эти сочетания.`);return;}if(!window.confirm(`Удалить загружение «${selected.name}», все его воздействия и связанные назначения?`))return;try{await loadRepository.deleteCase(selected.id);await refresh();bumpSync();onNotify('Загружение и связанные воздействия удалены.');}catch(e){onNotify(e instanceof Error?e.message:'Не удалось удалить загружение.');}};
 return <>{screen ? <ScreenHeader kicker="Конструктор · Нагрузки и МКЭ" title={headerTitle} subtitle={headerSubtitle} onBack={screen.startsWith('checks-') ? () => nav.go('loads', 'checks') : () => nav.back()} /> : <div className="page-heading"><div><div className="breadcrumb">Конструктор / Расчётная модель</div><h1>Нагрузки и МКЭ</h1><p>Воздействия, сочетания, расчётные схемы, балка и проверки СП.</p></div></div>}
 {!screen && (<div className="quick-grid">{LOADS_SCREENS.map(card=>(<button key={card.id} type="button" className="quick-action" onClick={()=>nav.go('loads',card.id)}><span className="quick-icon"><card.Icon size={19}/></span><span><b>{card.title}</b><small>{card.detail}</small></span><ChevronRight size={16}/></button>))}</div>)}
 {screen === 'cases' && (<>
 <section className="surface-card settings-section"><div className="card-title"><div><span className="kicker">ШАГ 1 · ЗАГРУЖЕНИЕ</span><h3>Создать загружение</h3></div></div>{projects.length===0?<p className="muted-copy">Сначала создайте проект в разделе «Проекты и объекты».</p>:<div className="form-grid"><label>Проект<select value={projectId} onChange={e=>setProjectId(e.target.value)}>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Тип загружения<select value={kind} onChange={e=>setKind(e.target.value as LoadCaseKind)}>{Object.entries(LOAD_CASE_KIND_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label className="form-wide">Название<input value={caseName} onChange={e=>setCaseName(e.target.value)}/></label><label className="form-wide">Описание<textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)}/></label><button className="primary-button" disabled={busy||!projectId} onClick={()=>void createCase()}>Создать загружение</button></div>}</section>
 <section className="surface-card settings-section"><div className="card-title"><div><span className="kicker">ШАГ 2 · ВОЗДЕЙСТВИЕ</span><h3>Добавить нагрузку</h3></div></div>{cases.length===0?<p className="muted-copy">Сначала создайте загружение.</p>:<div className="form-grid"><label className="form-wide">Загружение<select value={selectedId} onChange={e=>setSelectedId(e.target.value)}>{cases.map(c=><option key={c.id} value={c.id}>{c.name} · {LOAD_CASE_KIND_LABELS[c.kind]}</option>)}</select></label><label>Форма<select value={distribution} onChange={e=>setDistribution(e.target.value as LoadDistribution)}>{Object.entries(LOAD_DISTRIBUTION_LABELS).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Величина ({formatLoadUnit(LOAD_UNIT_BY_DISTRIBUTION[distribution])})<input inputMode="decimal" value={value} onChange={e=>setValue(e.target.value)} placeholder="5.0"/></label><label>Ось<select value={axis} onChange={e=>setAxis(e.target.value as LoadAxis)}><option value="x">Глобальная X</option><option value="y">Глобальная Y</option><option value="z">Глобальная Z</option></select></label><label>Знак<select value={sign} onChange={e=>setSign(e.target.value as '1'|'-1')}><option value="-1">−1 · против оси</option><option value="1">+1 · по оси</option></select></label><label>Элемент<select value={elementId} onChange={e=>setElementId(e.target.value)}><option value="">Без привязки</option>{actionElements.map(e=><option key={e.id} value={e.id}>{e.code} · {e.name}</option>)}</select></label><label>Название воздействия<input value={name} onChange={e=>setName(e.target.value)}/></label><label className="form-wide">Источник / документ<input value={source} onChange={e=>setSource(e.target.value)} placeholder="Чертёж, расчёт, ведомость или пункт нормы"/></label><label className="form-wide">Примечание<textarea rows={2} value={note} onChange={e=>setNote(e.target.value)}/></label><button className="primary-button" disabled={busy||!selectedId} onClick={()=>void createAction()}>Сохранить воздействие</button></div>}</section>
 <section className="surface-card settings-section"><div className="card-title"><div><span className="kicker">ЛОКАЛЬНЫЙ РЕЕСТР</span><h3>Загружения · {cases.length}</h3></div></div>{cases.length===0?<p className="muted-copy">Загружений пока нет.</p>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Название</th><th>Тип</th><th>Воздействий</th><th>Ревизия</th></tr></thead><tbody>{cases.map(c=><tr key={c.id} className={selectedId===c.id?'selected-row':''} onClick={()=>setSelectedId(c.id)}><td>{c.name}</td><td>{LOAD_CASE_KIND_LABELS[c.kind]}</td><td>{counts[c.id]??0}</td><td>{c.revision}</td></tr>)}</tbody></table></div>}{selected&&<div className="load-case-detail"><div className="card-title"><div><span className="kicker">ВЫБРАННОЕ ЗАГРУЖЕНИЕ</span><h3>{selected.name}</h3><p className="muted-copy">{selected.description||'Описание не задано'} · Ревизия {selected.revision}</p></div><button className="secondary-button danger-button" onClick={()=>void deleteCase()}>Удалить загружение</button></div>{actions.length===0?<p className="muted-copy">Воздействий пока нет.</p>:<div className="table-wrap"><table className="data-table"><thead><tr><th>Воздействие</th><th>Форма</th><th>Величина</th><th>Направление</th><th>Элемент</th><th>Рев.</th></tr></thead><tbody>{actions.map(a=><tr key={a.id}><td>{a.name}</td><td>{LOAD_DISTRIBUTION_LABELS[a.distribution]}</td><td>{a.sign>0?'+':'−'}{a.value} {formatLoadUnit(a.unit)}</td><td>{a.axis.toUpperCase()}</td><td>{elements.find(e=>e.id===a.elementId)?.code??'—'}</td><td>{a.revision}</td></tr>)}</tbody></table></div>}</div>}</section>
 <div className="info-banner">Здесь сохраняются исходные воздействия, сочетания, расчётные схемы и расчёт МКЭ (осевой и 2D рама).</div>
 </>)}
 {screen === 'combinations' && <CombinationsWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} refreshVersion={syncVersion}/>}
 {screen === 'model' && <StructuralModelWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} onDataChanged={bumpSync}/>}
 {screen === 'assignments' && <StructuralLoadAssignmentsWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} refreshVersion={syncVersion}/>}
 {screen === 'axial' && <AxialAnalysisWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} refreshVersion={syncVersion} onNotify={onNotify} onCalculationSaved={onCalculationSaved}/>}
 {screen === 'beam' && <BeamBendingWorkspace projects={projects} activeProjectId={activeProjectId ?? projectId} onNotify={onNotify} onCalculationSaved={onCalculationSaved}/>}
 {isChecksHub && <DesignerChecksHub onOpenGroup={(group) => nav.go('loads', group === 'batch' ? 'checks-batch' : `checks-${group}`)}/>}
 {screen.startsWith('checks-') && (checksGroup || isChecksBatch) && <DesignerChecksWorkspace projects={projects} elements={elements} activeProjectId={activeProjectId ?? projectId} group={isChecksBatch ? 'batch' : checksGroup!.id} onNotify={onNotify} onCalculationSaved={onCalculationSaved}/>}
 </>;
}
