import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Activity, FileSpreadsheet, FileText, Flame, Play, Plus, Save, Send, ShieldAlert, Trash2 } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { LoadAction, LoadCase } from '../../core/loads/model';
import type { LoadCombination } from '../../core/loads/combinationModel';
import type { StructuralModel } from '../../core/structural/model';
import type { StructuralLoadAssignment } from '../../core/structural/loadAssignments';
import { assembleAxialStiffnessMatrix } from '../../core/structural/axialSolver';
import { analyzeAxialCombination, analyzeAxialModel, type AxialAnalysisResult } from '../../core/structural/axialAnalysis';
import {
  analyzeFrame2DCase,
  analyzeFrame2DCombination,
  analyzeFrame2DEnvelope,
  type FrameAnalysis2DResult,
  type FrameEnvelope2DResult,
  type FrameMemberPointLoad,
  type FrameMemberSample2D,
  type FrameThermalLoad,
} from '../../core/structural/frameSolver2d';
import { createAxialCalculationRecord, createFrame2DCalculationRecord } from '../../core/structural/calculationIntegration';
import { buildCalculationDocx, buildCalculationXlsx, buildFrameAnalysisXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { structuralRepository } from '../../infrastructure/database/structuralRepository';
import { loadRepository } from '../../infrastructure/database/loadRepository';
import { loadCombinationRepository } from '../../infrastructure/database/loadCombinationRepository';
import { structuralLoadAssignmentRepository } from '../../infrastructure/database/structuralLoadAssignmentRepository';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { publishLoadTransfer } from '../../core/structural/loadLinking';

type SolverMode = 'axial-2d' | 'axial-3d' | 'frame-2d';
type ProjectionPlane = 'xy' | 'xz' | 'yz';
type FrameDiagramKind = 'moment' | 'shear' | 'axial' | 'deflection' | 'none';

const fmt = (value: number, digits = 3) =>
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—';

function projectCoords(x: number, y: number, z: number, plane: ProjectionPlane): [number, number] {
  if (plane === 'xz') return [x, z];
  if (plane === 'yz') return [y, z];
  return [x, y];
}

async function renderSvgElementToPngBytes(svgEl: SVGSVGElement | null): Promise<Uint8Array | null> {
  if (!svgEl || typeof document === 'undefined' || typeof XMLSerializer === 'undefined') return null;
  try {
    const rawXml = new XMLSerializer().serializeToString(svgEl).replace(/currentColor/g, '#0f172a');
    const svgBlob = new Blob([rawXml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('svg-img-error'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 1720;
      canvas.height = 780;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const pngBlob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!pngBlob) return null;
      return new Uint8Array(await pngBlob.arrayBuffer());
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export function AxialAnalysisWorkspace({
  projects,
  activeProjectId,
  refreshVersion = 0,
  onNotify,
  onCalculationSaved,
}: {
  projects: Project[];
  activeProjectId?: string;
  refreshVersion?: number;
  onNotify: (message: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [models, setModels] = useState<StructuralModel[]>([]);
  const [cases, setCases] = useState<LoadCase[]>([]);
  const [combinations, setCombinations] = useState<LoadCombination[]>([]);
  const [actions, setActions] = useState<LoadAction[]>([]);
  const [assignments, setAssignments] = useState<StructuralLoadAssignment[]>([]);
  const [modelId, setModelId] = useState('');
  const [solverMode, setSolverMode] = useState<SolverMode>('frame-2d');
  const [sourceKind, setSourceKind] = useState<'load-case' | 'load-combination'>('load-case');
  const [sourceId, setSourceId] = useState('');
  const [plane, setPlane] = useState<ProjectionPlane>('xy');
  const [frameOverlay, setFrameOverlay] = useState<FrameDiagramKind>('moment');
  const [showDeformed, setShowDeformed] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [axialResult, setAxialResult] = useState<AxialAnalysisResult | null>(null);
  const [frameResult, setFrameResult] = useState<FrameAnalysis2DResult | null>(null);
  const [envelopeResult, setEnvelopeResult] = useState<FrameEnvelope2DResult | null>(null);
  const [saving, setSaving] = useState(false);

  // Thermal loads for 2D frame
  const [thermalLoads, setThermalLoads] = useState<FrameThermalLoad[]>([]);
  const [thermMemberId, setThermMemberId] = useState('');
  const [thermAxialC, setThermAxialC] = useState('25');
  const [thermGradC, setThermGradC] = useState('0');
  const [thermHeightM, setThermHeightM] = useState('0.3');

  // Intermediate point loads on members for 2D frame
  const [memberPointLoads, setMemberPointLoads] = useState<FrameMemberPointLoad[]>([]);
  const [mplMemberId, setMplMemberId] = useState('');
  const [mplXM, setMplXM] = useState('1.5');
  const [mplAxis, setMplAxis] = useState<FrameMemberPointLoad['axis']>('global-y');
  const [mplForceKN, setMplForceKN] = useState('-20');

  // Interactive diagram hover probe
  const svgRef = useRef<SVGSVGElement>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    memberName: string;
    svgX: number;
    svgY: number;
    sample: FrameMemberSample2D;
  } | null>(null);

  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) {
      setProjectId(activeProjectId);
    } else if (!projects.some(p => p.id === projectId)) {
      setProjectId(projects[0]?.id ?? '');
    }
  }, [activeProjectId, projects, projectId]);

  const refresh = async () => {
    if (!projectId) {
      setModels([]); setCases([]); setCombinations([]); setActions([]); setAssignments([]);
      return;
    }
    const [nextModels, nextCases, nextCombs, nextActions, nextAssigns] = await Promise.all([
      structuralRepository.list(projectId),
      loadRepository.listCases(projectId),
      loadCombinationRepository.list(projectId),
      loadRepository.listActions(),
      structuralLoadAssignmentRepository.list(projectId),
    ]);
    setModels(nextModels);
    setCases(nextCases);
    setCombinations(nextCombs);
    setActions(nextActions.filter(a => a.projectId === projectId));
    setAssignments(nextAssigns);
    setModelId(curr => nextModels.some(m => m.id === curr) ? curr : nextModels[0]?.id ?? '');
  };

  useEffect(() => {
    void refresh().catch(() => onNotify('Не удалось загрузить данные для расчёта схемы.'));
  }, [projectId, refreshVersion]);

  useEffect(() => {
    const candidates = sourceKind === 'load-case' ? cases : combinations;
    setSourceId(curr => candidates.some(item => item.id === curr) ? curr : candidates[0]?.id ?? '');
  }, [sourceKind, cases, combinations]);

  useEffect(() => {
    setAxialResult(null);
    setFrameResult(null);
    setEnvelopeResult(null);
    setHoverInfo(null);
    setErrors([]);
    if (solverMode === 'frame-2d') setPlane('xy');
  }, [modelId, solverMode, sourceKind, sourceId]);

  const model = models.find(m => m.id === modelId) ?? null;
  const selectedCase = sourceKind === 'load-case' ? cases.find(c => c.id === sourceId) ?? null : null;
  const selectedCombination = sourceKind === 'load-combination' ? combinations.find(c => c.id === sourceId) ?? null : null;
  const modelAssignments = useMemo(
    () => assignments.filter(a => a.structuralModelId === modelId),
    [assignments, modelId],
  );

  const addMemberPointLoad = () => {
    if (!model) return;
    const targetId = mplMemberId || model.members[0]?.id || '';
    const xM = Number(mplXM.replace(',', '.'));
    const forceKN = Number(mplForceKN.replace(',', '.'));
    if (!targetId || !Number.isFinite(xM) || xM < 0 || !Number.isFinite(forceKN)) {
      onNotify('Выберите стержень и введите корректные координату x (м) и силу P (кН).');
      return;
    }
    setMemberPointLoads(old => [...old, { memberId: targetId, xM, axis: mplAxis, forceKN }]);
  };

  const addThermalLoad = () => {
    const dt = Number(thermAxialC.replace(',', '.'));
    const dg = Number(thermGradC.replace(',', '.'));
    const h = Number(thermHeightM.replace(',', '.'));
    if (!Number.isFinite(dt) || !Number.isFinite(dg) || (dg !== 0 && (!Number.isFinite(h) || h <= 0))) {
      onNotify('Проверьте температурные перепады ΔT и высоту сечения h.');
      return;
    }
    setThermalLoads(old => [
      ...old,
      {
        memberId: thermMemberId || undefined,
        deltaTAxialC: dt,
        deltaTGradientC: dg,
        sectionHeightM: dg !== 0 ? h : undefined,
        alphaPerC: 1.2e-5,
      },
    ]);
  };

  const runAnalysis = () => {
    if (!model) { onNotify('Выберите расчётную схему.'); return; }
    if (sourceKind === 'load-case' && !selectedCase) { onNotify('Выберите загружение.'); return; }
    if (sourceKind === 'load-combination' && !selectedCombination) { onNotify('Выберите сочетание нагрузок.'); return; }

    setHoverInfo(null);
    setEnvelopeResult(null);
    if (solverMode === 'frame-2d') {
      const outcome = sourceKind === 'load-case'
        ? analyzeFrame2DCase(model, selectedCase!, actions, modelAssignments, thermalLoads, memberPointLoads)
        : analyzeFrame2DCombination(model, selectedCombination!, cases, actions, modelAssignments, thermalLoads, memberPointLoads);
      if (!outcome.ok) {
        setAxialResult(null);
        setFrameResult(null);
        setErrors(outcome.errors);
        onNotify('Расчёт рамы завершился с ошибками.');
        return;
      }
      setErrors([]);
      setAxialResult(null);
      setFrameResult(outcome.result);
      onNotify('Расчёт 2D рамы (N, Q, M, w) выполнен.');
      return;
    }

    const dim = solverMode === 'axial-3d' ? '3d' : '2d';
    const assembled = assembleAxialStiffnessMatrix(model, dim);
    if (!assembled.ok) {
      setAxialResult(null);
      setFrameResult(null);
      setErrors(assembled.errors);
      onNotify('Схема не прошла проверку для осевого решателя.');
      return;
    }
    const outcome = sourceKind === 'load-case'
      ? analyzeAxialModel(assembled.assembly, model, selectedCase!, actions, modelAssignments)
      : analyzeAxialCombination(assembled.assembly, model, selectedCombination!, cases, actions, modelAssignments);
    if (!outcome.ok) {
      setAxialResult(null);
      setFrameResult(null);
      setErrors(outcome.errors);
      onNotify('Осевой расчёт завершился с ошибками.');
      return;
    }
    setErrors([]);
    setFrameResult(null);
    setAxialResult(outcome.result);
    onNotify(`Линейный осевой расчёт (${dim.toUpperCase()}) выполнен.`);
  };

  const runEnvelope = () => {
    if (!model) { onNotify('Выберите расчётную схему.'); return; }
    if (combinations.length === 0) { onNotify('Создайте хотя бы одно сочетание нагрузок для построения огибающей РСУ.'); return; }
    setHoverInfo(null);
    const out = analyzeFrame2DEnvelope(model, combinations, cases, actions, modelAssignments, thermalLoads, memberPointLoads);
    if (!out.ok) {
      setEnvelopeResult(null);
      setErrors(out.errors);
      onNotify('Расчёт огибающей РСУ завершился с ошибками.');
      return;
    }
    setErrors([]);
    setAxialResult(null);
    setFrameResult(null);
    setEnvelopeResult(out.result);
    onNotify(`Огибающая РСУ по ${out.result.combinationNames.length} сочетаниям построена.`);
  };

  const buildRecord = async () => {
    if (!model || (!axialResult && !frameResult)) return null;
    const sourceName = selectedCase?.name ?? selectedCombination?.name ?? 'Нагрузка';
    const sourceRevision = selectedCase?.revision ?? selectedCombination?.revision ?? 1;
    return frameResult
      ? createFrame2DCalculationRecord({ model, sourceKind, sourceName, sourceRevision, result: frameResult })
      : createAxialCalculationRecord({
          model,
          dimension: solverMode === 'axial-3d' ? '3d' : '2d',
          sourceKind,
          sourceName,
          sourceRevision,
          result: axialResult!,
        });
  };

  const saveSnapshot = async () => {
    if (!model || (!axialResult && !frameResult)) return;
    setSaving(true);
    try {
      const record = await buildRecord();
      if (!record) return;
      await calculationRepository.save(record.task, record.revision);
      onCalculationSaved?.();
      onNotify('Расчётный снимок сохранён в журнал «Расчёты».');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить расчётный снимок.');
    } finally {
      setSaving(false);
    }
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const record = await buildRecord();
    if (!record) return;
    const project = projects.find(p => p.id === projectId);
    await exportCalculationReport({
      format,
      task: record.task,
      revisions: [record.revision],
      context: {
        projectName: project?.name ?? 'Проект',
        objectName: project ? `${project.code} · ${project.name}` : undefined,
      },
      onNotify,
    });
  };

  const exportFea = async (format: 'docx' | 'xlsx', share: boolean) => {
    if (!model || (!axialResult && !frameResult)) return;
    const sourceName = selectedCase?.name ?? selectedCombination?.name ?? 'Нагрузка';
    const projName = projects.find(p => p.id === projectId)?.name ?? 'Проект';
    if (format === 'xlsx' && frameResult) {
      const blob = buildFrameAnalysisXlsx({ model, sourceName, result: frameResult });
      const fileName = `frame-2d-${model.name.replace(/[^\p{L}\p{N}-]+/gu, '_')}.xlsx`;
      const outcome = await deliverExportFile(blob, fileName, share, `2D рама: ${model.name}`);
      if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
      else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
      return;
    }
    const record = await buildRecord();
    if (!record) return;
    let embeddedImages: Array<{ bytes: Uint8Array; mimeType: 'image/png'; caption?: string }> = [];
    if (format === 'docx') {
      const pngBytes = await renderSvgElementToPngBytes(svgRef.current);
      if (pngBytes) {
        const labelMap: Record<FrameDiagramKind, string> = {
          moment: 'Эпюра M (кН·м)',
          shear: 'Эпюра Q (кН)',
          axial: 'Эпюра N (кН)',
          deflection: 'Эпюра перемещений w (мм)',
          none: 'Без эпюры',
        };
        embeddedImages = [{
          bytes: pngBytes,
          mimeType: 'image/png',
          caption: `Расчётная схема «${model.name}» (${frameResult ? labelMap[frameOverlay] : 'Осевая схема'})`,
        }];
      }
    }
    const blob = format === 'docx'
      ? buildCalculationDocx(record.task, projName, [record.revision], embeddedImages)
      : buildCalculationXlsx(record.task, projName, [record.revision]);
    const fileName = `fea-${model.name.replace(/[^\p{L}\p{N}-]+/gu, '_')}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, record.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const diagram = useMemo(() => {
    if (!model || model.nodes.length === 0) return null;
    const activePlane: ProjectionPlane = solverMode === 'frame-2d' ? 'xy' : plane;
    const pts = model.nodes.map(n => {
      const [u, v] = projectCoords(n.x, n.y, n.z, activePlane);
      return { node: n, u, v };
    });
    const minU = Math.min(...pts.map(p => p.u));
    const maxU = Math.max(...pts.map(p => p.u));
    const minV = Math.min(...pts.map(p => p.v));
    const maxV = Math.max(...pts.map(p => p.v));
    const span = Math.max(maxU - minU, maxV - minV, 1);
    const pad = span * 0.28;
    const W = 860;
    const H = 390;
    const scale = Math.min((W - 80) / (maxU - minU + 2 * pad), (H - 70) / (maxV - minV + 2 * pad));
    const cx = (minU + maxU) / 2;
    const cy = (minV + maxV) / 2;
    const toSvg = (u: number, v: number) => ({
      x: W / 2 + (u - cx) * scale,
      y: H / 2 - (v - cy) * scale,
    });

    const maxDispMm = frameResult
      ? frameResult.displacements.reduce((m, d) => Math.max(m, Math.hypot(d.uxMm, d.uyMm)), 0)
      : axialResult
        ? axialResult.displacements.reduce((m, d) => Math.max(m, Math.hypot(d.uxMm, d.uyMm, d.uzMm ?? 0)), 0)
        : 0;
    const dispExaggeration = maxDispMm > 1e-9 ? (span * 0.12 * 1000) / maxDispMm : 0;

    const svgNodes = pts.map(p => {
      const base = toSvg(p.u, p.v);
      const disp = frameResult
        ? frameResult.displacements.find(d => d.nodeId === p.node.id)
        : axialResult?.displacements.find(d => d.nodeId === p.node.id);
      const dxM = disp ? (disp.uxMm / 1000) * dispExaggeration : 0;
      const dyM = disp ? (disp.uyMm / 1000) * dispExaggeration : 0;
      const dzM = disp && 'uzMm' in disp ? ((disp.uzMm ?? 0) / 1000) * dispExaggeration : 0;
      const [du, dv] = projectCoords(p.node.x + dxM, p.node.y + dyM, p.node.z + dzM, activePlane);
      const def = toSvg(du, dv);
      const support = model.supports.find(s => s.nodeId === p.node.id);
      return { node: p.node, base, def, support, disp };
    });

    const nodeSvgMap = new Map(svgNodes.map(item => [item.node.id, item]));
    const maxOverlayVal = frameResult
      ? Math.max(
          1e-6,
          ...frameResult.memberDiagrams.map(d =>
            frameOverlay === 'moment'
              ? d.maxAbsMomentKNM
              : frameOverlay === 'shear'
                ? d.maxAbsShearKN
                : frameOverlay === 'deflection'
                  ? d.maxAbsDeflectionMm
                  : d.maxAbsAxialKN,
          ),
        )
      : 1;

    const svgMembers = model.members.map(member => {
      const a = nodeSvgMap.get(member.startNodeId);
      const b = nodeSvgMap.get(member.endNodeId);
      const axialForce = axialResult?.memberForces.find(f => f.memberId === member.id);
      const frameDiag = frameResult?.memberDiagrams.find(d => d.memberId === member.id);
      const avgForceN = axialForce ? (axialForce.axialForceStartN + axialForce.axialForceEndN) / 2 : 0;

      let diagramPolygon = '';
      if (a && b && frameDiag && frameOverlay !== 'none') {
        const dxSvg = b.base.x - a.base.x;
        const dySvg = b.base.y - a.base.y;
        const lenSvg = Math.max(Math.hypot(dxSvg, dySvg), 1e-6);
        const nxSvg = -dySvg / lenSvg;
        const nySvg = dxSvg / lenSvg;
        const amp = 46;
        const polyPts = frameDiag.samples.map(smp => {
          const t = frameDiag.lengthM > 0 ? smp.xM / frameDiag.lengthM : 0;
          const bx = a.base.x + dxSvg * t;
          const by = a.base.y + dySvg * t;
          const val = frameOverlay === 'moment'
            ? smp.momentKNM
            : frameOverlay === 'shear'
              ? -smp.shearKN
              : frameOverlay === 'deflection'
                ? -smp.localDeflectionMm
                : -smp.axialKN;
          const off = (val / maxOverlayVal) * amp;
          return `${(bx + nxSvg * off).toFixed(1)},${(by + nySvg * off).toFixed(1)}`;
        });
        diagramPolygon = `M ${a.base.x.toFixed(1)},${a.base.y.toFixed(1)} L ${polyPts.join(' L ')} L ${b.base.x.toFixed(1)},${b.base.y.toFixed(1)} Z`;
      }

      // Hinge ring coordinates inset 10px from node along member
      let startHingePt: { x: number; y: number } | null = null;
      let endHingePt: { x: number; y: number } | null = null;
      if (a && b) {
        const dx = b.base.x - a.base.x;
        const dy = b.base.y - a.base.y;
        const len = Math.max(Math.hypot(dx, dy), 1);
        const ux = dx / len, uy = dy / len;
        if (member.kind === 'beam' && member.startHinge) {
          startHingePt = { x: a.base.x + ux * 11, y: a.base.y + uy * 11 };
        }
        if (member.kind === 'beam' && member.endHinge) {
          endHingePt = { x: b.base.x - ux * 11, y: b.base.y - uy * 11 };
        }
      }

      return { member, a, b, axialForce, frameDiag, avgForceN, diagramPolygon, startHingePt, endHingePt };
    });

    const activeCaseIds = new Set(
      sourceKind === 'load-case'
        ? (selectedCase ? [selectedCase.id] : [])
        : (selectedCombination?.items.map(i => i.loadCaseId) ?? []),
    );
    const nodalLoads = modelAssignments.filter(
      a => a.targetKind === 'node' && activeCaseIds.has(a.loadCaseId),
    );

    return { W, H, svgNodes, svgMembers, nodalLoads, nodeSvgMap, dispExaggeration, activePlane };
  }, [model, plane, solverMode, axialResult, frameResult, frameOverlay, modelAssignments, sourceKind, selectedCase, selectedCombination]);

  const onSvgPointerMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!diagram || !frameResult || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) * diagram.W) / rect.width;
    const py = ((e.clientY - rect.top) * diagram.H) / rect.height;

    let bestDist = 24;
    let bestHit: typeof hoverInfo = null;

    for (const item of diagram.svgMembers) {
      if (!item.a || !item.b || !item.frameDiag) continue;
      const ax = item.a.base.x, ay = item.a.base.y;
      const bx = item.b.base.x, by = item.b.base.y;
      const abx = bx - ax, aby = by - ay;
      const ab2 = abx * abx + aby * aby;
      if (ab2 <= 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / ab2));
      const projX = ax + t * abx;
      const projY = ay + t * aby;
      const d = Math.hypot(px - projX, py - projY);
      if (d < bestDist) {
        bestDist = d;
        const samples = item.frameDiag.samples;
        const sIdx = Math.round(t * (samples.length - 1));
        const sample = samples[sIdx];
        bestHit = {
          memberName: item.member.name,
          svgX: projX,
          svgY: projY,
          sample,
        };
      }
    }
    setHoverInfo(bestHit);
  };

  const hasResult = Boolean(axialResult || frameResult);
  const overlayColors: Record<FrameDiagramKind, string> = {
    moment: '#38bdf8',
    shear: '#f97316',
    axial: '#a78bfa',
    deflection: '#10b981',
    none: '#7dd3fc',
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">ШАГ 6 · РАСЧЁТ КОНСТРУКТИВНОЙ СХЕМЫ</span>
          <h3>МКЭ-расчёт (2D рама N/Q/M/w и 2D/3D фермы)</h3>
          <p className="muted-copy">
            Плоский рамно-балочный решатель 2D поддерживает шарниры на концах стержней, температурные нагрузки, эпюры M, Q, N и перемещений w с наведением.
          </p>
        </div>
        <Activity size={19} />
      </div>

      {projects.length === 0 ? (
        <p className="muted-copy">Сначала создайте проект.</p>
      ) : (
        <>
          <div className="form-grid">
            <label>
              Проект
              <select value={projectId} onChange={e => setProjectId(e.target.value)}>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>
              Расчётная схема
              <select value={modelId} onChange={e => setModelId(e.target.value)}>
                <option value="">— выберите —</option>
                {models.map(m => <option key={m.id} value={m.id}>{m.name} (р{m.revision})</option>)}
              </select>
            </label>
            <label>
              Режим расчёта
              <select value={solverMode} onChange={e => setSolverMode(e.target.value as SolverMode)}>
                <option value="frame-2d">Плоская рама 2D (N, Q, M, w, θz)</option>
                <option value="axial-2d">Осевая ферма 2D (UX, UY)</option>
                <option value="axial-3d">Пространственная ферма 3D (UX, UY, UZ)</option>
              </select>
            </label>
            <label>
              Режим нагрузки
              <select value={sourceKind} onChange={e => setSourceKind(e.target.value as 'load-case' | 'load-combination')}>
                <option value="load-case">Отдельное загружение</option>
                <option value="load-combination">Сочетание нагрузок (γf × ψ)</option>
              </select>
            </label>
            <label className="form-wide">
              {sourceKind === 'load-case' ? 'Загружение' : 'Сочетание нагрузок'}
              <select value={sourceId} onChange={e => setSourceId(e.target.value)}>
                <option value="">— выберите —</option>
                {(sourceKind === 'load-case' ? cases : combinations).map(item => (
                  <option key={item.id} value={item.id}>{item.name} · р{item.revision}</option>
                ))}
              </select>
            </label>
          </div>

          {solverMode === 'frame-2d' && model && (
            <>
              <div className="info-banner" style={{ marginTop: 12 }}>
                <b><Flame size={14} style={{ verticalAlign: 'text-bottom' }} /> Температурные нагрузки для 2D рамы (опционально):</b>
                <div className="form-grid" style={{ marginTop: 8 }}>
                  <label>Элемент схемы
                    <select value={thermMemberId} onChange={e => setThermMemberId(e.target.value)}>
                      <option value="">Вся рама (все стержни)</option>
                      {model.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                  <label>Осевой нагрев ΔT, °C<input inputMode="decimal" value={thermAxialC} onChange={e => setThermAxialC(e.target.value)} /></label>
                  <label>Перепад по высоте ΔT_grad, °C<input inputMode="decimal" value={thermGradC} onChange={e => setThermGradC(e.target.value)} /></label>
                  <label>Высота сечения h, м<input inputMode="decimal" value={thermHeightM} onChange={e => setThermHeightM(e.target.value)} /></label>
                </div>
                <div className="section-actions" style={{ marginTop: 8 }}>
                  <button className="secondary-button compact-button" onClick={addThermalLoad}><Plus size={14} /> Добавить температуру</button>
                  {thermalLoads.map((tl, idx) => (
                    <button key={idx} className="secondary-button compact-button" onClick={() => setThermalLoads(old => old.filter((_, i) => i !== idx))}>
                      {tl.memberId ? model.members.find(m => m.id === tl.memberId)?.name : 'Вся рама'}: ΔT={tl.deltaTAxialC}°C{tl.deltaTGradientC ? `, ΔT_g=${tl.deltaTGradientC}°C` : ''} <Trash2 size={13} />
                    </button>
                  ))}
                </div>
              </div>

              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Пролётные сосредоточенные силы на стержнях (2D рама):</b>
                <div className="form-grid" style={{ marginTop: 8 }}>
                  <label>Стержень / балка
                    <select value={mplMemberId || model.members[0]?.id || ''} onChange={e => setMplMemberId(e.target.value)}>
                      {model.members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                    </select>
                  </label>
                  <label>От начала x, м<input inputMode="decimal" value={mplXM} onChange={e => setMplXM(e.target.value)} /></label>
                  <label>Ось силы
                    <select value={mplAxis} onChange={e => setMplAxis(e.target.value as FrameMemberPointLoad['axis'])}>
                      <option value="global-y">Глобальная Y (+вверх / −вниз)</option>
                      <option value="global-x">Глобальная X (+вправо)</option>
                      <option value="local-y">Локальная Y (перпенд. стержню)</option>
                      <option value="local-x">Локальная X (вдоль стержня)</option>
                    </select>
                  </label>
                  <label>Сила P, кН<input inputMode="decimal" value={mplForceKN} onChange={e => setMplForceKN(e.target.value)} /></label>
                </div>
                <div className="section-actions" style={{ marginTop: 8 }}>
                  <button className="secondary-button compact-button" onClick={addMemberPointLoad}><Plus size={14} /> Добавить силу в пролёт</button>
                  {memberPointLoads.map((pl, idx) => (
                    <button key={idx} className="secondary-button compact-button" onClick={() => setMemberPointLoads(old => old.filter((_, i) => i !== idx))}>
                      {model.members.find(m => m.id === pl.memberId)?.name ?? 'Стержень'} @ x={pl.xM}м: {pl.forceKN} кН ({pl.axis}) <Trash2 size={13} />
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="section-actions" style={{ marginTop: 14 }}>
            <button className="primary-button" disabled={!model || !sourceId} onClick={runAnalysis}>
              <Play size={16} /> Выполнить расчёт
            </button>
            {solverMode === 'frame-2d' && (
              <button className="secondary-button" disabled={!model || combinations.length === 0} onClick={runEnvelope}>
                <Activity size={15} /> Огибающая РСУ ({combinations.length})
              </button>
            )}
            {hasResult && (
              <>
                <button className="secondary-button" onClick={() => void exportFea('docx', false)}><FileText size={15} /> Word (со схемой)</button>
                <button className="secondary-button" onClick={() => void exportFea('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
                <button className="secondary-button" onClick={() => void exportReport('docx')}><FileText size={15} /> Отчёт</button>
                <button className="secondary-button" onClick={() => void exportReport('pdf')}><FileText size={15} /> Отчёт PDF</button>
                <button className="secondary-button" onClick={() => void exportFea('docx', true)}><Send size={15} /> На ноутбук</button>
                <button className="secondary-button" disabled={saving} onClick={() => void saveSnapshot()}>
                  <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить снимок в журнал'}
                </button>
              </>
            )}
          </div>

          {errors.length > 0 && (
            <div className="project-form-errors" role="alert" style={{ marginTop: 14 }}>
              {errors.map((err, i) => <p key={i}>{err}</p>)}
            </div>
          )}

          {diagram && (
            <div className="structural-diagram-card">
              <div className="structural-diagram-bar">
                <span>Схема конструкции ({diagram.activePlane.toUpperCase()})</span>
                <div className="structural-diagram-controls">
                  {solverMode !== 'frame-2d' && (
                    <select aria-label="Плоскость проекции" value={plane} onChange={e => setPlane(e.target.value as ProjectionPlane)}>
                      <option value="xy">Вид XY</option>
                      <option value="xz">Вид XZ</option>
                      <option value="yz">Вид YZ</option>
                    </select>
                  )}
                  {frameResult && (
                    <select aria-label="Эпюра усилий" value={frameOverlay} onChange={e => setFrameOverlay(e.target.value as FrameDiagramKind)}>
                      <option value="moment">Эпюра M (кН·м)</option>
                      <option value="shear">Эпюра Q (кН)</option>
                      <option value="axial">Эпюра N (кН)</option>
                      <option value="deflection">Эпюра перемещений w (мм)</option>
                      <option value="none">Без эпюры</option>
                    </select>
                  )}
                  {hasResult && (
                    <label className="snap-toggle">
                      <input type="checkbox" checked={showDeformed} onChange={e => setShowDeformed(e.target.checked)} />
                      Деформация (×{fmt(diagram.dispExaggeration, 0)})
                    </label>
                  )}
                </div>
              </div>
              <svg
                ref={svgRef}
                viewBox={`0 0 ${diagram.W} ${diagram.H}`}
                className="structural-svg"
                role="img"
                aria-label="Визуализация стержневой и рамной схемы"
                onPointerMove={onSvgPointerMove}
                onPointerLeave={() => setHoverInfo(null)}
              >
                {diagram.svgMembers.map(({ member, a, b, axialForce, frameDiag, avgForceN, diagramPolygon, startHingePt, endHingePt }) => {
                  if (!a || !b) return null;
                  const stroke = frameDiag
                    ? overlayColors[frameOverlay]
                    : !axialForce
                      ? '#7fa3c4'
                      : avgForceN > 1e-6
                        ? '#38bdf8'
                        : avgForceN < -1e-6
                          ? '#f97316'
                          : '#94a3b8';
                  const midX = (a.base.x + b.base.x) / 2;
                  const midY = (a.base.y + b.base.y) / 2;
                  const labelText = frameDiag
                    ? frameOverlay === 'deflection'
                      ? `${member.name}: wmax=${fmt(frameDiag.maxAbsDeflectionMm, 2)} мм`
                      : `${member.name}: Mmax=${fmt(frameDiag.maxAbsMomentKNM, 1)} кН·м`
                    : axialForce
                      ? `${member.name}: ${fmt(avgForceN / 1000, 2)} кН`
                      : member.name;
                  return (
                    <g key={member.id}>
                      {diagramPolygon && (
                        <path
                          d={diagramPolygon}
                          fill={`${overlayColors[frameOverlay]}30`}
                          stroke={overlayColors[frameOverlay]}
                          strokeWidth={1.7}
                        />
                      )}
                      <line
                        x1={a.base.x} y1={a.base.y} x2={b.base.x} y2={b.base.y}
                        stroke={hasResult && showDeformed ? '#64748b' : stroke}
                        strokeWidth={hasResult && showDeformed ? 1.8 : 3.2}
                        strokeDasharray={hasResult && showDeformed ? '5 4' : undefined}
                      />
                      {hasResult && showDeformed && (
                        <line x1={a.def.x} y1={a.def.y} x2={b.def.x} y2={b.def.y} stroke={stroke} strokeWidth={3.2} />
                      )}
                      {startHingePt && <circle cx={startHingePt.x} cy={startHingePt.y} r={4} fill="#0f172a" stroke="#facc15" strokeWidth={2} />}
                      {endHingePt && <circle cx={endHingePt.x} cy={endHingePt.y} r={4} fill="#0f172a" stroke="#facc15" strokeWidth={2} />}
                      <text x={midX} y={midY - 8} fontSize="11" textAnchor="middle" fill={stroke}>
                        {labelText}
                      </text>
                    </g>
                  );
                })}

                {diagram.nodalLoads.map(asg => {
                  const target = diagram.nodeSvgMap.get(asg.targetId);
                  if (!target) return null;
                  const [dx, dy] = projectCoords(
                    asg.axis === 'x' ? asg.sign : 0,
                    asg.axis === 'y' ? asg.sign : 0,
                    asg.axis === 'z' ? asg.sign : 0,
                    diagram.activePlane,
                  );
                  if (dx === 0 && dy === 0) return null;
                  const len = 32;
                  const x2 = target.base.x + dx * len;
                  const y2 = target.base.y - dy * len;
                  return (
                    <g key={asg.id}>
                      <line x1={target.base.x} y1={target.base.y} x2={x2} y2={y2} stroke="#eab308" strokeWidth={2.5} />
                      <circle cx={x2} cy={y2} r={3.5} fill="#eab308" />
                      <text x={x2 + 6} y={y2 - 4} fontSize="10.5" fill="#eab308">
                        {asg.sign > 0 ? '+' : '−'}{fmt(asg.value, 1)} кН
                      </text>
                    </g>
                  );
                })}

                {diagram.svgNodes.map(({ node, base, support }) => (
                  <g key={node.id}>
                    {support && (
                      <polygon
                        points={`${base.x},${base.y + 5} ${base.x - 9},${base.y + 18} ${base.x + 9},${base.y + 18}`}
                        fill="none"
                        stroke="#4ade80"
                        strokeWidth={1.8}
                      />
                    )}
                    <circle cx={base.x} cy={base.y} r={4.5} fill="#e2edf7" stroke="#0f172a" strokeWidth={1.5} />
                    <text x={base.x + 8} y={base.y - 8} fontSize="11" fill="currentColor">{node.name}</text>
                  </g>
                ))}

                {hoverInfo && (
                  <g>
                    <circle cx={hoverInfo.svgX} cy={hoverInfo.svgY} r={6} fill="#facc15" stroke="#0f172a" strokeWidth={2} />
                  </g>
                )}
              </svg>
              {hoverInfo && (
                <div className="drawing-coordinate-readout" style={{ marginTop: 6 }}>
                  <b>{hoverInfo.memberName}</b> · x = {fmt(hoverInfo.sample.xM, 2)} м · M = {fmt(hoverInfo.sample.momentKNM, 2)} кН·м · Q = {fmt(hoverInfo.sample.shearKN, 2)} кН · N = {fmt(hoverInfo.sample.axialKN, 2)} кН · прогиб w = {fmt(hoverInfo.sample.localDeflectionMm, 3)} мм
                </div>
              )}
            </div>
          )}

          {frameResult && (
            <div className="structural-results">
              <div className="metric-grid" style={{ marginTop: 16 }}>
                <div className="metric-card"><span>Макс. перемещение</span><b>{fmt(frameResult.displacements.reduce((m, d) => Math.max(m, Math.hypot(d.uxMm, d.uyMm)), 0), 3)} мм</b><small>По узлам рамы</small></div>
                <div className="metric-card"><span>Макс. момент |M|max</span><b>{fmt(frameResult.memberDiagrams.reduce((m, d) => Math.max(m, d.maxAbsMomentKNM), 0), 2)} кН·м</b><small>Изгибающий момент</small></div>
                <div className="metric-card"><span>Макс. сила |Q| / |N|</span><b>{fmt(frameResult.memberDiagrams.reduce((m, d) => Math.max(m, d.maxAbsShearKN), 0), 2)} / {fmt(frameResult.memberDiagrams.reduce((m, d) => Math.max(m, d.maxAbsAxialKN), 0), 2)} кН</b><small>Сдвиг / продольная</small></div>
                <div className="metric-card"><span>Невязка равновесия</span><b>{fmt(frameResult.equilibrium.imbalanceNorm, 5)}</b><small>Отн. СЛАУ: {frameResult.relativeResidual.toExponential(2)}</small></div>
              </div>

              <h4>Перемещения и повороты узлов</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Узел</th><th>UX, мм</th><th>UY, мм</th><th>Угол θz, мрад</th></tr></thead><tbody>{frameResult.displacements.map(d => <tr key={d.nodeId}><td>{model?.nodes.find(n => n.id === d.nodeId)?.name ?? d.nodeId}</td><td>{fmt(d.uxMm, 3)}</td><td>{fmt(d.uyMm, 3)}</td><td>{fmt(d.rzRad * 1000, 3)}</td></tr>)}</tbody></table></div>

              <h4>Реакции опор</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Узел</th><th>Rx, кН</th><th>Ry, кН</th><th>Mz, кН·м</th><th>Связь «сверху вниз»</th></tr></thead><tbody>{frameResult.reactions.map(r => { const nodeLabel = model?.nodes.find(n => n.id === r.nodeId)?.name ?? r.nodeId; return <tr key={r.nodeId}><td>{nodeLabel}</td><td>{fmt(r.rxKN, 3)}</td><td>{fmt(r.ryKN, 3)}</td><td>{fmt(r.mzKNM, 3)}</td><td><button type="button" className="secondary-button compact-button" onClick={() => { publishLoadTransfer({ projectId, sourceModule: 'frame-2d', sourceTitle: `2D рама «${model?.name ?? ''}»`, supportLabel: nodeLabel, axialForceKN: Number(Math.abs(r.ryKN).toFixed(2)), shearForceKN: Number(Math.abs(r.rxKN).toFixed(2)), momentKNM: Number(Math.abs(r.mzKNM).toFixed(2)) }); onNotify(`Реакция опоры ${nodeLabel} (N=${fmt(Math.abs(r.ryKN), 1)} кН) передана ниже.`); }}>Передать ниже →</button></td></tr>; })}</tbody></table></div>

              <h4>Усилия по стержням (N, Q, M, w)</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Элемент</th><th>Шарниры</th><th>|N|max, кН</th><th>|Q|max, кН</th><th>|M|max, кН·м</th><th>|w|max, мм</th></tr></thead><tbody>{frameResult.memberDiagrams.map(d => <tr key={d.memberId}><td>{model?.members.find(m => m.id === d.memberId)?.name ?? d.memberId}</td><td>{d.kind === 'bar' ? 'Ферма' : `${d.startHinge ? '○' : '■'}—${d.endHinge ? '○' : '■'}`}</td><td>{fmt(d.maxAbsAxialKN, 2)}</td><td>{fmt(d.maxAbsShearKN, 2)}</td><td><b>{fmt(d.maxAbsMomentKNM, 2)}</b></td><td>{fmt(d.maxAbsDeflectionMm, 3)}</td></tr>)}</tbody></table></div>

              <div className="info-banner"><b><ShieldAlert size={14} style={{ verticalAlign: 'text-bottom' }} /> Примечания решателя:</b><ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>{frameResult.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
            </div>
          )}

          {envelopeResult && (
            <div className="structural-results">
              <div className="metric-grid" style={{ marginTop: 16 }}>
                <div className="metric-card"><span>Сочетаний в огибающей РСУ</span><b>{envelopeResult.combinationNames.length}</b><small>{envelopeResult.combinationNames.join(', ')}</small></div>
                <div className="metric-card"><span>Макс. перемещение узла</span><b>{fmt(envelopeResult.maxDisplacementMm, 3)} мм</b><small>Ведущее: {envelopeResult.maxDisplacementComb}</small></div>
                <div className="metric-card"><span>Огибающий |M|max</span><b>{fmt(envelopeResult.members.reduce((m, d) => Math.max(m, Math.abs(d.maxMomentPosKNM), Math.abs(d.maxMomentNegKNM)), 0), 2)} кН·м</b><small>По всем сочетаниям</small></div>
                <div className="metric-card"><span>Огибающий |Q|max</span><b>{fmt(envelopeResult.members.reduce((m, d) => Math.max(m, d.maxAbsShearKN), 0), 2)} кН</b><small>Поперечная сила</small></div>
              </div>

              <h4>Огибающая усилий РСУ по элементам</h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Элемент</th><th>M+ max (кН·м)</th><th>M− min (кН·м)</th><th>|Q|max (кН)</th><th>N_min / N_max (кН)</th><th>|w|max (мм)</th></tr></thead>
                  <tbody>
                    {envelopeResult.members.map(d => (
                      <tr key={d.memberId}>
                        <td><b>{model?.members.find(m => m.id === d.memberId)?.name ?? d.memberId}</b></td>
                        <td>{fmt(d.maxMomentPosKNM, 2)} <small className="muted-copy">({d.maxMomentPosComb})</small></td>
                        <td>{fmt(d.maxMomentNegKNM, 2)} <small className="muted-copy">({d.maxMomentNegComb})</small></td>
                        <td>{fmt(d.maxAbsShearKN, 2)} <small className="muted-copy">({d.maxAbsShearComb})</small></td>
                        <td>{fmt(d.maxCompressionKN, 2)} / {fmt(d.maxTensionKN, 2)}</td>
                        <td>{fmt(d.maxAbsDeflectionMm, 3)} <small className="muted-copy">({d.maxAbsDeflectionComb})</small></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h4>Диапазон опорных реакций РСУ</h4>
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Опора (узел)</th><th>Rx min / max, кН</th><th>Ry min / max, кН</th><th>Mz min / max, кН·м</th><th>Связь «сверху вниз»</th></tr></thead>
                  <tbody>
                    {envelopeResult.reactions.map(r => {
                      const nodeLabel = model?.nodes.find(n => n.id === r.nodeId)?.name ?? r.nodeId;
                      const maxRy = Math.max(Math.abs(r.ryMinKN), Math.abs(r.ryMaxKN));
                      const maxRx = Math.max(Math.abs(r.rxMinKN), Math.abs(r.rxMaxKN));
                      const maxMz = Math.max(Math.abs(r.mzMinKNM), Math.abs(r.mzMaxKNM));
                      return (
                        <tr key={r.nodeId}>
                          <td>{nodeLabel}</td>
                          <td>{fmt(r.rxMinKN, 2)} / {fmt(r.rxMaxKN, 2)}</td>
                          <td>{fmt(r.ryMinKN, 2)} / {fmt(r.ryMaxKN, 2)}</td>
                          <td>{fmt(r.mzMinKNM, 2)} / {fmt(r.mzMaxKNM, 2)}</td>
                          <td>
                            <button
                              type="button"
                              className="secondary-button compact-button"
                              onClick={() => {
                                publishLoadTransfer({
                                  projectId,
                                  sourceModule: 'frame-2d',
                                  sourceTitle: `РСУ «${model?.name ?? ''}»`,
                                  supportLabel: `${nodeLabel} (огибающая)`,
                                  axialForceKN: Number(maxRy.toFixed(2)),
                                  shearForceKN: Number(maxRx.toFixed(2)),
                                  momentKNM: Number(maxMz.toFixed(2)),
                                });
                                onNotify(`Огибающая реакция ${nodeLabel} (N=${fmt(maxRy, 1)} кН) передана ниже.`);
                              }}
                            >
                              Передать max →
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {axialResult && (
            <div className="structural-results">
              <div className="metric-grid" style={{ marginTop: 16 }}>
                <div className="metric-card"><span>Макс. перемещение</span><b>{fmt(axialResult.displacements.reduce((m, d) => Math.max(m, Math.hypot(d.uxMm, d.uyMm, d.uzMm ?? 0)), 0), 4)} мм</b><small>Векторно по узлам</small></div>
                <div className="metric-card"><span>Макс. напряжение |σ|</span><b>{fmt(axialResult.memberForces.reduce((m, f) => Math.max(m, Math.abs(f.stressStartMPa), Math.abs(f.stressEndMPa)), 0), 2)} МПа</b><small>Осевое N/A</small></div>
                <div className="metric-card"><span>Невязка равновесия</span><b>{fmt(axialResult.equilibrium.imbalanceNormN, 5)} Н</b><small>|ΣF + ΣR|</small></div>
                <div className="metric-card"><span>Отн. невязка СЛАУ</span><b>{axialResult.relativeResidual.toExponential(2)}</b><small>Гаусс с выбором элемента</small></div>
              </div>
              <h4>Перемещения узлов</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Узел</th><th>UX, мм</th><th>UY, мм</th>{axialResult.dimension === '3d' && <th>UZ, мм</th>}</tr></thead><tbody>{axialResult.displacements.map(d => <tr key={d.nodeId}><td>{model?.nodes.find(n => n.id === d.nodeId)?.name ?? d.nodeId}</td><td>{fmt(d.uxMm, 4)}</td><td>{fmt(d.uyMm, 4)}</td>{axialResult.dimension === '3d' && <td>{fmt(d.uzMm ?? 0, 4)}</td>}</tr>)}</tbody></table></div>
              <h4>Реакции опор</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Узел</th><th>Rx, кН</th><th>Ry, кН</th>{axialResult.dimension === '3d' && <th>Rz, кН</th>}<th>Равнодейств., кН</th></tr></thead><tbody>{axialResult.reactions.map(r => <tr key={r.nodeId}><td>{model?.nodes.find(n => n.id === r.nodeId)?.name ?? r.nodeId}</td><td>{fmt(r.rxN / 1000, 3)}</td><td>{fmt(r.ryN / 1000, 3)}</td>{axialResult.dimension === '3d' && <td>{fmt((r.rzN ?? 0) / 1000, 3)}</td>}<td>{fmt(r.resultantN / 1000, 3)}</td></tr>)}</tbody></table></div>
              <h4>Продольные усилия в стержнях</h4>
              <div className="table-wrap"><table className="data-table"><thead><tr><th>Стержень</th><th>Длина, м</th><th>N нач., кН</th><th>N кон., кН</th><th>σ нач., МПа</th><th>σ кон., МПа</th></tr></thead><tbody>{axialResult.memberForces.map(f => <tr key={f.memberId}><td>{model?.members.find(m => m.id === f.memberId)?.name ?? f.memberId}</td><td>{fmt(f.lengthMm / 1000, 3)}</td><td>{fmt(f.axialForceStartN / 1000, 3)}</td><td>{fmt(f.axialForceEndN / 1000, 3)}</td><td>{fmt(f.stressStartMPa, 2)}</td><td>{fmt(f.stressEndMPa, 2)}</td></tr>)}</tbody></table></div>
              <div className="info-banner"><b><ShieldAlert size={14} style={{ verticalAlign: 'text-bottom' }} /> Ограничения расчёта:</b><ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>{axialResult.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul></div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
