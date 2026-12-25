import { useEffect, useMemo, useState } from 'react';
import { Activity, FileSpreadsheet, FileText, Plus, Save, Send, Trash2 } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { SectionModel } from '../../core/geometry/sections/model';
import { calculateSectionSecondMoments } from '../../core/geometry/sections/operations';
import type { ConcreteClassId } from '../../core/field/rebar';
import {
  ALL_STEEL_PROFILES_CATALOG,
  buildBeamBendingSteps,
  calculateRcFlexuralRebar,
  evaluateSteelIBeamCatalog,
  solveBeamBending,
  STEEL_ANGLE_CATALOG,
  STEEL_CHANNEL_CATALOG,
  STEEL_IBEAM_CATALOG,
  STEEL_PROFILE_FAMILY_LABELS,
  STEEL_TUBE_CATALOG,
  type BeamPointLoad,
  type BeamSupportKind,
  type SteelIBeamProfile,
  type SteelProfileFamily,
} from '../../core/structural/beamBending';
import { AssortmentPicker } from '../shared/AssortmentPicker';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import {
  RC_DEFLECTION_SCHEME_LABELS,
  checkRcServiceability,
  type RcDeflectionScheme,
} from '../../core/structural/rcServiceability';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { SP_EXAMPLES, type SpExampleId } from '../../core/calculations/spExamples';
import { SpExampleCard } from '../shared/SpExampleCard';
import { sectionRepository } from '../../infrastructure/database/sectionRepository';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { publishLoadTransfer } from '../../core/structural/loadLinking';

const SUPPORT_LABELS: Record<BeamSupportKind, string> = {
  'pinned-pinned': 'Шарнирно опёртая (A-шарнир, B-шарнир)',
  cantilever: 'Консольная (A-заделка, B-свободно)',
  'fixed-pinned': 'Заделка слева, шарнир справа',
  'fixed-fixed': 'Жёстко защемлённая с двух сторон',
};

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function BeamBendingWorkspace({
  projects,
  activeProjectId,
  onNotify,
  onCalculationSaved,
}: {
  projects: Project[];
  activeProjectId?: string;
  onNotify: (message: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sections, setSections] = useState<SectionModel[]>([]);
  const [supportKind, setSupportKind] = useState<BeamSupportKind>('pinned-pinned');
  const [spanM, setSpanM] = useState('6');
  const [uniformLoad, setUniformLoad] = useState('18');
  const [pointLoads, setPointLoads] = useState<BeamPointLoad[]>([{ id: 'pl-1', positionM: 3, forceKN: 25 }]);
  const [newPlPos, setNewPlPos] = useState('2');
  const [newPlForce, setNewPlForce] = useState('15');

  const [sectionSource, setSectionSource] = useState<'steel-catalog' | 'geometry-section' | 'manual'>('steel-catalog');
  const [steelFamily, setSteelFamily] = useState<SteelProfileFamily>('i-beam');
  const [steelProfileId, setSteelProfileId] = useState('25B1');
  const [savedSectionId, setSavedSectionId] = useState('');
  const [manualEMPa, setManualEMPa] = useState('206000');
  const [manualICm4, setManualICm4] = useState('3541');
  const [manualWCm3, setManualWCm3] = useState('285.5');
  const [steelRyMPa, setSteelRyMPa] = useState('240');
  const [deflLimitDenom, setDeflLimitDenom] = useState('250');

  // RC flexure sizing inputs
  const [rcWidthMm, setRcWidthMm] = useState('250');
  const [rcHeightMm, setRcHeightMm] = useState('500');
  const [rcCoverMm, setRcCoverMm] = useState('40');
  const [rcConcrete, setRcConcrete] = useState<ConcreteClassId>('B25');
  const [rcGrade, setRcGrade] = useState<'A400' | 'A500C'>('A500C');
  const [saving, setSaving] = useState(false);
  const [appliedExampleId, setAppliedExampleId] = useState<SpExampleId | null>(null);
  const spExample = SP_EXAMPLES['beam-simple'];

  const effectiveProjectId = projects.some(p => p.id === activeProjectId) ? (activeProjectId ?? '') : (projects[0]?.id ?? '');

  useEffect(() => {
    void sectionRepository.list().then(rows => {
      setSections(rows);
      if (rows.length && !rows.some(r => r.id === savedSectionId)) setSavedSectionId(rows[0].id);
    }).catch(() => undefined);
  }, []);

  const activeProfiles = useMemo<readonly SteelIBeamProfile[]>(() => (
    steelFamily === 'channel'
      ? STEEL_CHANNEL_CATALOG
      : steelFamily === 'tube'
        ? STEEL_TUBE_CATALOG
        : steelFamily === 'angle'
          ? STEEL_ANGLE_CATALOG
          : STEEL_IBEAM_CATALOG
  ), [steelFamily]);

  const changeFamily = (family: SteelProfileFamily) => {
    setSteelFamily(family);
    const nextProfiles = family === 'channel'
      ? STEEL_CHANNEL_CATALOG
      : family === 'tube'
        ? STEEL_TUBE_CATALOG
        : family === 'angle'
          ? STEEL_ANGLE_CATALOG
          : STEEL_IBEAM_CATALOG;
    if (!nextProfiles.some(profile => profile.id === steelProfileId) && nextProfiles[0]) {
      setSteelProfileId(nextProfiles[0].id);
    }
  };

  const sectionParams = useMemo(() => {
    if (sectionSource === 'steel-catalog') {
      const p = ALL_STEEL_PROFILES_CATALOG.find(item => item.id === steelProfileId) ?? activeProfiles[0] ?? STEEL_IBEAM_CATALOG[3];
      return {
        label: `Прокат ${p.name}`,
        eMPa: 206000,
        inertiaM4: p.ixCm4 * 1e-8,
        wxM3: p.wxCm3 * 1e-6,
      };
    }
    if (sectionSource === 'geometry-section') {
      const sec = sections.find(s => s.id === savedSectionId);
      if (sec) {
        const inertia = calculateSectionSecondMoments(sec.geometry);
        return {
          label: `Сечение «${sec.name}»`,
          eMPa: parseNum(manualEMPa),
          inertiaM4: inertia.ixM4,
          wxM3: inertia.wxMinM3,
        };
      }
    }
    return {
      label: 'Пользовательское сечение',
      eMPa: parseNum(manualEMPa),
      inertiaM4: parseNum(manualICm4) * 1e-8,
      wxM3: parseNum(manualWCm3) * 1e-6,
    };
  }, [sectionSource, steelProfileId, activeProfiles, sections, savedSectionId, manualEMPa, manualICm4, manualWCm3]);

  const analysis = useMemo(() => {
    try {
      const L = parseNum(spanM);
      const q = parseNum(uniformLoad);
      const beam = solveBeamBending({
        spanM: L,
        supportKind,
        uniformLoadKNM: q,
        pointLoads,
        elasticModulusMPa: sectionParams.eMPa,
        inertiaM4: sectionParams.inertiaM4,
        sectionModulusM3: sectionParams.wxM3,
      });
      const catalogChecks = evaluateSteelIBeamCatalog({
        spanM: L,
        supportKind,
        uniformLoadKNM: q,
        pointLoads,
        ryMPa: parseNum(steelRyMPa),
        deflectionLimitDenom: parseNum(deflLimitDenom),
        profiles: activeProfiles,
      });
      const rc = calculateRcFlexuralRebar({
        momentKNM: beam.maxAbsMomentKNM,
        widthMm: parseNum(rcWidthMm),
        heightMm: parseNum(rcHeightMm),
        coverMm: parseNum(rcCoverMm),
        concreteClass: rcConcrete,
        rebarGrade: rcGrade,
      });
      // II группа предельных состояний: кривизна по трещиноватому сечению, прогиб и трещины
      const serviceScheme: RcDeflectionScheme = supportKind === 'cantilever'
        ? (pointLoads.length > 0 ? 'cantilever-end' : 'cantilever-uniform')
        : (pointLoads.length > 0 && q <= 0 ? 'point-mid' : 'uniform-simple');
      const rcBarDiameterMm = rc.suggestions.length > 0 ? rc.suggestions[0].diameterMm : 16;
      const serviceability = checkRcServiceability({
        concreteClass: rcConcrete,
        serviceMomentKNM: beam.maxAbsMomentKNM / 1.2,
        widthMm: parseNum(rcWidthMm),
        heightMm: parseNum(rcHeightMm),
        coverMm: parseNum(rcCoverMm),
        providedAreaMm2: rc.adoptedAreaMm2,
        barDiameterMm: rcBarDiameterMm,
        spanM: L,
        scheme: serviceScheme,
        deflectionLimitDenom: 200,
      });
      return { ok: true as const, beam, catalogChecks, rc, serviceability };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры балки.' };
    }
  }, [spanM, supportKind, uniformLoad, pointLoads, sectionParams, activeProfiles, steelFamily, steelRyMPa, deflLimitDenom, rcWidthMm, rcHeightMm, rcCoverMm, rcConcrete, rcGrade]);

  const profileChecksById = new Map(analysis.ok ? analysis.catalogChecks.map(check => [check.profile.id, check] as const) : []);
  const passingProfiles = analysis.ok
    ? [...analysis.catalogChecks].filter(check => check.passes).sort((a, b) => a.profile.massKgPerM - b.profile.massKgPerM)
    : [];
  const recommendedProfile = passingProfiles[0] ?? null;
  const profilePickerOptions = activeProfiles.map(profile => {
    const check = profileChecksById.get(profile.id);
    return {
      id: profile.id,
      label: `${profile.name} · ${STEEL_PROFILE_FAMILY_LABELS[profile.family ?? 'i-beam']} · Wx=${fmt(profile.wxCm3, 1)} см³`,
      details: `A=${fmt(profile.areaCm2, 2)} см² · Ix=${fmt(profile.ixCm4, 1)} см⁴ · ${fmt(profile.massKgPerM, 2)} кг/м`,
      statusLabel: check ? `${check.passes ? 'проходит' : 'не проходит'} · использование ${(Math.max(check.stressRatio, check.lateralRatio) * 100).toFixed(0)}%` : undefined,
      statusTone: check ? (check.passes ? 'verified' as const : 'warning' as const) : undefined,
    };
  });

  const addPointLoad = () => {
    const pos = parseNum(newPlPos);
    const force = parseNum(newPlForce);
    const L = parseNum(spanM);
    if (!Number.isFinite(pos) || !Number.isFinite(force) || pos < 0 || pos > L) {
      onNotify(`Координата силы должна быть в пределах [0; ${spanM}] м.`);
      return;
    }
    setPointLoads(old => [...old, { id: crypto.randomUUID(), positionM: pos, forceKN: force }]);
  };

  const buildBeamRecord = async (projId: string) => {
    if (!analysis.ok) return null;
    const b = analysis.beam;
    return createFieldCalculationRecord({
      projectId: projId,
      moduleId: 'beam-bending',
      title: `Балка L=${spanM} м · ${sectionParams.label}`,
      inputs: [
        { key: 'supportKind', label: 'Схема опирания', value: SUPPORT_LABELS[supportKind] },
        { key: 'spanM', label: 'Пролёт L', value: b.spanM, unitId: 'm' },
        { key: 'uniformLoad', label: 'Нагрузка q (кН/м)', value: parseNum(uniformLoad) },
        { key: 'section', label: 'Сечение', value: sectionParams.label },
      ],
      results: [
        { key: 'maxMoment', label: 'Макс. момент |M|max', value: b.maxAbsMomentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'maxShear', label: 'Макс. поперечная сила |Q|max', value: b.maxAbsShearKN, unitId: 'kN', precision: 2 },
        { key: 'maxDefl', label: 'Макс. прогиб |w|max', value: b.maxAbsDeflectionMm, unitId: 'mm', precision: 2 },
        { key: 'stress', label: 'Макс. нормальное напряжение', value: b.maxStressMPa, unitId: 'MPa', precision: 2 },
        { key: 'rcAs', label: 'Требуемая арматура ЖБ (для Mmax)', value: analysis.rc.adoptedAreaMm2, unitId: 'mm2', precision: 0 },
        { key: 'crc', label: 'Момент трещинообразования M_crc', value: analysis.serviceability.crackingMomentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'acrc', label: 'Ширина раскрытия трещин a_crc', value: analysis.serviceability.crackWidthMm, unitId: 'mm', precision: 3 },
        { key: 'rcDefl', label: 'Прогиб по кривизне ЖБ', value: analysis.serviceability.deflectionMm, unitId: 'mm', precision: 2 },
        { key: 'rcDeflPass', label: 'II группа (прогиб и трещины)', value: analysis.serviceability.passes },
      ],
      steps: [
        ...buildBeamBendingSteps({
          beam: b,
          uniformLoadKNM: parseNum(uniformLoad),
          pointLoads,
          elasticModulusMPa: sectionParams.eMPa,
          inertiaCm4: sectionParams.inertiaM4 * 1e8,
          sectionModulusCm3: sectionParams.wxM3 * 1e6,
          ryMPa: parseNum(steelRyMPa),
          rc: analysis.rc,
          rcSection: {
            widthMm: parseNum(rcWidthMm),
            heightMm: parseNum(rcHeightMm),
            coverMm: parseNum(rcCoverMm),
          },
          rebarGrade: rcGrade,
        }),
        ...analysis.serviceability.steps,
      ],
      warnings: [...b.warnings, ...analysis.rc.warnings, ...analysis.serviceability.warnings],
    });
  };

  const saveSnapshot = async () => {
    if (!effectiveProjectId) {
      onNotify('Для сохранения снимка сначала создайте проект.');
      return;
    }
    if (!analysis.ok) return;
    setSaving(true);
    try {
      const rec = await buildBeamRecord(effectiveProjectId);
      if (!rec) return;
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт балки сохранён в журнал расчётов.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить расчёт балки.');
    } finally {
      setSaving(false);
    }
  };

  const exportBeam = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildBeamRecord(effectiveProjectId || 'standalone');
    if (!rec) return;
    const projName = projects.find(p => p.id === effectiveProjectId)?.name ?? 'Расчёт балки';
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, projName, [rec.revision])
      : buildCalculationXlsx(rec.task, projName, [rec.revision]);
    const fileName = `beam-L${spanM}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildBeamRecord(effectiveProjectId || 'standalone');
    if (!rec) return;
    const project = projects.find(p => p.id === effectiveProjectId);
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: {
        projectName: project?.name ?? 'Расчёт балки',
        objectName: project ? `${project.code} · ${project.name}` : undefined,
      },
      onNotify,
    });
  };

  const applySpExample = () => {
    const i = spExample.inputs;
    setSupportKind(String(i.supportKind) as BeamSupportKind);
    setSpanM(String(i.spanM));
    setUniformLoad(String(i.uniformLoad));
    setPointLoads([]);
    setSectionSource('manual');
    setManualEMPa(String(i.manualEMPa));
    setManualICm4(String(i.manualICm4));
    setManualWCm3(String(i.manualWCm3));
    setSteelRyMPa(String(i.steelRyMPa));
    setDeflLimitDenom(String(i.deflLimitDenom));
    setAppliedExampleId(spExample.id);
    onNotify('Подставлен пример из СП: шарнирная балка q = 12 кН/м, L = 6 м — сравните результат с эталоном.');
  };

  const renderSvgDiagrams = () => {
    if (!analysis.ok) return null;
    const { samples, spanM: L, maxAbsMomentKNM, maxAbsShearKN, maxAbsDeflectionMm } = analysis.beam;
    const W = 820;
    const padX = 48;
    const plotW = W - 2 * padX;
    const toX = (x: number) => padX + (x / L) * plotW;

    const buildPath = (yBase: number, scaleH: number, maxVal: number, getter: (s: typeof samples[number]) => number) => {
      const denom = Math.max(maxVal, 1e-6);
      const pts = samples.map(s => `${toX(s.xM).toFixed(1)},${(yBase + (getter(s) / denom) * scaleH).toFixed(1)}`);
      return `M ${padX},${yBase} L ${pts.join(' L ')} L ${padX + plotW},${yBase} Z`;
    };

    const recommendedSteel = analysis.catalogChecks.find(c => c.passes);

    return (
      <div className="structural-diagram-card" style={{ marginTop: 16 }}>
        <div className="structural-diagram-bar">
          <span>Эпюры M(x), Q(x) и прогиб w(x) · {sectionParams.label}</span>
          {recommendedSteel && <span className="status-pill verified">Мин. двутавр: {recommendedSteel.profile.name}</span>}
        </div>
        <svg viewBox="0 0 820 350" className="structural-svg" role="img" aria-label="Эпюры моментов, перерезывающих сил и прогиба балки">
          {/* Beam axis + point loads */}
          <line x1={padX} y1={45} x2={padX + plotW} y2={45} stroke="#94a3b8" strokeWidth={4} />
          {pointLoads.map(pl => {
            const px = toX(pl.positionM);
            return (
              <g key={pl.id}>
                <line x1={px} y1={12} x2={px} y2={42} stroke="#eab308" strokeWidth={2.5} />
                <polygon points={`${px},44 ${px - 4},35 ${px + 4},35`} fill="#eab308" />
                <text x={px + 5} y={24} fontSize="11" fill="#eab308">{fmt(pl.forceKN, 1)} кН</text>
              </g>
            );
          })}

          {/* Moment M(x): positive downward */}
          <text x={10} y={120} fontSize="12" fontWeight="600" fill="#38bdf8">M, кН·м</text>
          <line x1={padX} y1={125} x2={padX + plotW} y2={125} stroke="#475569" strokeDasharray="4 4" />
          <path d={buildPath(125, 38, maxAbsMomentKNM, s => s.momentKNM)} fill="#38bdf833" stroke="#38bdf8" strokeWidth={2} />

          {/* Shear Q(x) */}
          <text x={10} y={215} fontSize="12" fontWeight="600" fill="#f97316">Q, кН</text>
          <line x1={padX} y1={220} x2={padX + plotW} y2={220} stroke="#475569" strokeDasharray="4 4" />
          <path d={buildPath(220, -34, maxAbsShearKN, s => s.shearKN)} fill="#f9731633" stroke="#f97316" strokeWidth={2} />

          {/* Deflection w(x): positive downward */}
          <text x={10} y={296} fontSize="12" fontWeight="600" fill="#4ade80">w, мм</text>
          <line x1={padX} y1={300} x2={padX + plotW} y2={300} stroke="#475569" strokeDasharray="4 4" />
          <path d={buildPath(300, 32, maxAbsDeflectionMm, s => s.deflectionMm)} fill="#4ade802b" stroke="#4ade80" strokeWidth={2} />
        </svg>
      </div>
    );
  };

  return (
    <section className="surface-card settings-section" style={{ marginTop: 18 }}>
      <div className="card-title">
        <div>
          <span className="kicker">СОПРОМАТ И СП 63 · 2D БАЛКА</span>
          <h3>Расчёт балки на изгиб, эпюры M/Q/w и подбор сечения</h3>
          <p className="muted-copy">
            Аналитический расчёт однопролётной балки с одновременной проверкой двутавров по сортаменту и подбором продольной арматуры ЖБ сечения.
          </p>
        </div>
        <Activity size={19} />
      </div>

      <SpExampleCard
        example={spExample}
        onApply={applySpExample}
        applied={appliedExampleId === spExample.id}
        actualValues={analysis.ok ? {
          maxMoment: analysis.beam.maxAbsMomentKNM,
          maxDeflection: analysis.beam.maxAbsDeflectionMm,
        } : {}}
      />

      <div className="form-grid">
        <label className="form-wide">
          Схема опирания
          <select value={supportKind} onChange={e => setSupportKind(e.target.value as BeamSupportKind)}>
            {(Object.keys(SUPPORT_LABELS) as BeamSupportKind[]).map(k => (
              <option key={k} value={k}>{SUPPORT_LABELS[k]}</option>
            ))}
          </select>
        </label>
        <label>Пролёт L, м<input inputMode="decimal" value={spanM} onChange={e => setSpanM(e.target.value)} /></label>
        <label>Равномерная нагрузка q, кН/м<input inputMode="decimal" value={uniformLoad} onChange={e => setUniformLoad(e.target.value)} /></label>
        <label>Источник сечения<select value={sectionSource} onChange={e => setSectionSource(e.target.value as 'steel-catalog' | 'geometry-section' | 'manual')}><option value="steel-catalog">Сортамент проката (двутавр, швеллер, труба, уголок)</option>{sections.length > 0 && <option value="geometry-section">Сечение из «Геометрии PRO»</option>}<option value="manual">Задать Ix и Wx вручную</option></select></label>
        {sectionSource === 'steel-catalog' ? (
          <>
            <label>Семейство проката
              <select value={steelFamily} onChange={e => changeFamily(e.target.value as SteelProfileFamily)}>
                {(Object.keys(STEEL_PROFILE_FAMILY_LABELS) as SteelProfileFamily[]).map(family => (
                  <option key={family} value={family}>{STEEL_PROFILE_FAMILY_LABELS[family]}</option>
                ))}
              </select>
            </label>
            <AssortmentPicker
              label="Профиль из сортамента"
              wide
              value={steelProfileId}
              options={profilePickerOptions}
              onChange={setSteelProfileId}
              searchPlaceholder="Поиск марки: 30Б1, швеллер 20П, труба 100…"
              recommendedLabel={recommendedProfile ? `Подобрать минимальный по прочности: ${recommendedProfile.profile.name}` : undefined}
              onPickRecommended={recommendedProfile ? () => setSteelProfileId(recommendedProfile.profile.id) : undefined}
            />
          </>
        ) : sectionSource === 'geometry-section' ? (
          <label>Сохранённое сечение<select value={savedSectionId} onChange={e => setSavedSectionId(e.target.value)}>{sections.map(s => { const inertia = calculateSectionSecondMoments(s.geometry); return <option key={s.id} value={s.id}>{s.name} (Ix={(inertia.ixM4 * 1e8).toFixed(1)} см⁴)</option>; })}</select></label>
        ) : (
          <><label>Ix, см⁴<input inputMode="decimal" value={manualICm4} onChange={e => setManualICm4(e.target.value)} /></label><label>Wx, см³<input inputMode="decimal" value={manualWCm3} onChange={e => setManualWCm3(e.target.value)} /></label></>
        )}
        {sectionSource !== 'steel-catalog' && (
          <label>Модуль упругости E, МПа<input inputMode="decimal" value={manualEMPa} onChange={e => setManualEMPa(e.target.value)} /></label>
        )}
        <label>Расч. сопротивление стали Ry, МПа<input inputMode="decimal" value={steelRyMPa} onChange={e => setSteelRyMPa(e.target.value)} /></label>
        <label>Предельный прогиб L / …<input inputMode="numeric" value={deflLimitDenom} onChange={e => setDeflLimitDenom(e.target.value)} /></label>
      </div>

      <div className="info-banner">
        <b>Сосредоточенные силы Pᵢ (кН) по длине балки:</b>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label>Координата a, м<input inputMode="decimal" value={newPlPos} onChange={e => setNewPlPos(e.target.value)} /></label>
          <label>Сила P, кН<input inputMode="decimal" value={newPlForce} onChange={e => setNewPlForce(e.target.value)} /></label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button className="secondary-button" onClick={addPointLoad}><Plus size={15} /> Добавить силу</button>
          {pointLoads.map(pl => (
            <button key={pl.id} className="secondary-button" onClick={() => setPointLoads(old => old.filter(v => v.id !== pl.id))}>
              P={fmt(pl.forceKN, 1)} кН @ {fmt(pl.positionM, 2)} м <Trash2 size={13} />
            </button>
          ))}
        </div>
      </div>

      {!analysis.ok ? (
        <div className="project-form-errors" style={{ marginTop: 14 }}><p>{analysis.error}</p></div>
      ) : (
        <>
          <div className="metric-grid" style={{ marginTop: 16 }}>
            <div className="metric-card"><span>Макс. момент |M|max</span><b>{fmt(analysis.beam.maxAbsMomentKNM, 2)} кН·м</b><small>+{fmt(analysis.beam.maxMomentPosKNM, 2)} / {fmt(analysis.beam.maxMomentNegKNM, 2)} кН·м</small></div>
            <div className="metric-card"><span>Макс. поперечная сила |Q|</span><b>{fmt(analysis.beam.maxAbsShearKN, 2)} кН</b><small>Ra={fmt(analysis.beam.reactionLeftKN, 1)} · Rb={fmt(analysis.beam.reactionRightKN, 1)} кН</small></div>
            <div className="metric-card"><span>Прогиб fmax</span><b>{fmt(analysis.beam.maxAbsDeflectionMm, 2)} мм</b><small>{analysis.beam.deflectionRatio ? `L / ${Math.round(analysis.beam.deflectionRatio)}` : 'Нет прогиба'}</small></div>
            <div className="metric-card"><span>Напряжение σmax</span><b>{analysis.beam.maxStressMPa !== null ? `${fmt(analysis.beam.maxStressMPa, 1)} МПа` : '—'}</b><small>Выбранное сечение</small></div>
          </div>

          {renderSvgDiagrams()}

          <div className="section-actions" style={{ marginTop: 14 }}>
            <button className="secondary-button" onClick={() => void exportBeam('docx', false)}><FileText size={15} /> Word (.docx)</button>
            <button className="secondary-button" onClick={() => void exportBeam('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
            <button className="secondary-button" onClick={() => void exportReport('docx')}><FileText size={15} /> Отчёт</button>
            <button className="secondary-button" onClick={() => void exportReport('pdf')}><FileText size={15} /> Отчёт PDF</button>
            <button className="secondary-button" onClick={() => void exportBeam('docx', true)}><Send size={15} /> На ноутбук</button>
            <button
              className="secondary-button"
              disabled={!effectiveProjectId}
              onClick={() => {
                const maxR = Math.max(Math.abs(analysis.beam.reactionLeftKN), Math.abs(analysis.beam.reactionRightKN));
                const supportName = Math.abs(analysis.beam.reactionLeftKN) >= Math.abs(analysis.beam.reactionRightKN) ? 'Опора A' : 'Опора B';
                publishLoadTransfer({
                  projectId: effectiveProjectId,
                  sourceModule: 'beam-bending',
                  sourceTitle: `Балка L=${spanM} м (${sectionParams.label})`,
                  supportLabel: supportName,
                  axialForceKN: Number(maxR.toFixed(2)),
                  shearForceKN: 0,
                  momentKNM: supportKind === 'cantilever' || supportKind === 'fixed-fixed' || (supportKind === 'fixed-pinned' && supportName === 'Опора A')
                    ? Number(analysis.beam.maxAbsMomentKNM.toFixed(2))
                    : 0,
                });
                onNotify(`Реакция ${supportName} (${fmt(maxR, 1)} кН) передана вниз в Колонны / Анкеры / Фундаменты.`);
              }}
            >
              Передать реакцию опоры ниже →
            </button>
            <button className="primary-button" disabled={saving || !effectiveProjectId} onClick={() => void saveSnapshot()}>
              <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить расчёт балки в журнал'}
            </button>
          </div>

          <h4 style={{ marginTop: 22 }}>Оценочный подбор продольной арматуры ЖБ балки по |M|max = {fmt(analysis.beam.maxAbsMomentKNM, 2)} кН·м (СП 63)</h4>
          <div className="form-grid">
            <label>Ширина b, мм<input inputMode="numeric" value={rcWidthMm} onChange={e => setRcWidthMm(e.target.value)} /></label>
            <label>Высота h, мм<input inputMode="numeric" value={rcHeightMm} onChange={e => setRcHeightMm(e.target.value)} /></label>
            <label>Привязка ц.т. арматуры a, мм<input inputMode="numeric" value={rcCoverMm} onChange={e => setRcCoverMm(e.target.value)} /></label>
            <label>Класс бетона<select value={rcConcrete} onChange={e => setRcConcrete(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label className="form-wide">Арматура<select value={rcGrade} onChange={e => setRcGrade(e.target.value as 'A400' | 'A500C')}><option value="A500C">А500С (Rs=435 МПа)</option><option value="A400">А400 (Rs=350 МПа)</option></select></label>
          </div>
          <div className="metric-grid" style={{ marginTop: 12 }}>
            <div className="metric-card"><span>Требуемая As (с учётом min)</span><b>{fmt(analysis.rc.adoptedAreaMm2, 0)} мм²</b><small>Расч.: {fmt(analysis.rc.requiredAreaMm2, 0)} · min: {fmt(analysis.rc.minAreaMm2, 0)} мм²</small></div>
            <div className="metric-card"><span>Относит. сжатая зона ξ</span><b>{fmt(analysis.rc.xi, 3)}</b><small>Предел ξR = {fmt(analysis.rc.xiR, 3)}</small></div>
            <div className="metric-card">
              <span>Варианты армирования</span>
              <b>{analysis.rc.suggestions.slice(0, 3).map(s => `${s.count}Ø${s.diameterMm}`).join(' · ') || 'Увеличьте сечение'}</b>
              <small>{analysis.rc.suggestions.slice(0, 3).map(s => `${fmt(s.areaMm2, 0)} мм²`).join(' · ')}</small>
            </div>
          </div>

          <h4 style={{ marginTop: 18 }}>Вторая группа предельных состояний (СП 63.13330 п. 8.2.15–8.2.31)</h4>
          <div className="metric-grid" style={{ marginTop: 8 }}>
            <div className="metric-card">
              <span>Момент трещинообразования M_crc</span>
              <b>{fmt(analysis.serviceability.crackingMomentKNM, 2)} кН·м</b>
              <small>M_ser = {fmt(analysis.beam.maxAbsMomentKNM / 1.2, 2)} кН·м · {analysis.serviceability.cracked ? 'сечение с трещинами' : 'трещины не образуются'}</small>
            </div>
            <div className="metric-card">
              <span>Ширина раскрытия трещин a_crc</span>
              <b>{fmt(analysis.serviceability.crackWidthMm, 3)} мм</b>
              <small className={`status-pill ${analysis.serviceability.crackPasses ? 'verified' : 'warning'}`}>
                {analysis.serviceability.crackPasses ? '≤' : '>'} {fmt(analysis.serviceability.crackLimitMm, 2)} мм
              </small>
            </div>
            <div className="metric-card">
              <span>Прогиб по кривизне</span>
              <b>{fmt(analysis.serviceability.deflectionMm, 1)} мм</b>
              <small>σ_s = {fmt(analysis.serviceability.stressMPa, 0)} МПа · ψ_s = {fmt(analysis.serviceability.psiS, 2)} · {RC_DEFLECTION_SCHEME_LABELS[supportKind === 'cantilever' ? (pointLoads.length > 0 ? 'cantilever-end' : 'cantilever-uniform') : (pointLoads.length > 0 && parseNum(uniformLoad) <= 0 ? 'point-mid' : 'uniform-simple')]}</small>
            </div>
            <div className="metric-card">
              <span>II группа предельных состояний</span>
              <b>{analysis.serviceability.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
              <small>{analysis.serviceability.deflectionPasses ? 'прогиб в норме' : 'прогиб превышает предел'} · {analysis.serviceability.crackPasses ? 'трещины в норме' : 'трещины сверх предела'}</small>
            </div>
          </div>

          {(() => {
            const bVal = Math.max(100, parseNum(rcWidthMm) || 300);
            const hVal = Math.max(150, parseNum(rcHeightMm) || 500);
            const cov = Math.max(20, parseNum(rcCoverMm) || 40);
            const bestBar = analysis.rc.suggestions[0] ?? { count: 3, diameterMm: 16, areaMm2: 603 };
            const scale = Math.min(180 / bVal, 200 / hVal);
            const rw = bVal * scale;
            const rh = hVal * scale;
            const x0 = (260 - rw) / 2;
            const y0 = (230 - rh) / 2;
            const covPx = Math.min(rw * 0.2, Math.max(8, cov * scale * 0.7));
            const barXs = Array.from({ length: bestBar.count }, (_, idx) =>
              bestBar.count === 1 ? x0 + rw / 2 : x0 + covPx + ((rw - 2 * covPx) * idx) / (bestBar.count - 1),
            );
            return (
              <div className="structural-diagram-card" style={{ marginTop: 12 }}>
                <div className="structural-diagram-bar">
                  <span>Схема армирования сечения {bVal}×{hVal} мм (низ: {bestBar.count}Ø{bestBar.diameterMm}, верх: 2Ø10, хомут Ø8)</span>
                </div>
                <svg viewBox="0 0 260 230" className="structural-svg" style={{ maxHeight: 210 }} role="img" aria-label="Схема армирования ЖБ сечения">
                  <rect x={x0} y={y0} width={rw} height={rh} fill="#1e293b" stroke="#94a3b8" strokeWidth={2} />
                  <rect x={x0 + covPx * 0.65} y={y0 + covPx * 0.65} width={rw - covPx * 1.3} height={rh - covPx * 1.3} fill="none" stroke="#eab308" strokeWidth={2} rx={4} />
                  <circle cx={x0 + covPx} cy={y0 + covPx} r={4} fill="#94a3b8" />
                  <circle cx={x0 + rw - covPx} cy={y0 + covPx} r={4} fill="#94a3b8" />
                  {barXs.map((bx, idx) => (
                    <circle key={idx} cx={bx} cy={y0 + rh - covPx} r={5.2} fill="#38bdf8" stroke="#0f172a" strokeWidth={1} />
                  ))}
                  <text x={130} y={y0 + rh + 14} fontSize="10.5" textAnchor="middle" fill="currentColor">b = {bVal} мм · {bestBar.count}Ø{bestBar.diameterMm} ({rcGrade})</text>
                  <text x={x0 - 8} y={115} fontSize="10.5" textAnchor="end" fill="currentColor">h={hVal}</text>
                </svg>
              </div>
            );
          })()}

          <div className="card-title" style={{ marginTop: 18 }}>
            <h4>Подбор стального проката (Ry={steelRyMPa} МПа, f ≤ L/{deflLimitDenom})</h4>
            <select aria-label="Семейство проката" value={steelFamily} onChange={e => changeFamily(e.target.value as SteelProfileFamily)}>
              <option value="i-beam">Двутавры (ГОСТ 35087-2024)</option>
              <option value="channel">Швеллеры (ГОСТ 8240-97)</option>
              <option value="tube">Профильные трубы (ГОСТ 30245-2012)</option>
              <option value="angle">Уголки равнополочные (ГОСТ 8509-93)</option>
            </select>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Профиль</th><th>σmax, МПа</th><th>Кисп. (σ/Ry)</th><th>Прогиб, мм</th><th>Лимит, мм</th><th>φ_b</th><th>Плоская форма</th><th>Вердикт</th></tr></thead>
              <tbody>
                {analysis.catalogChecks.map(c => (
                  <tr key={c.profile.id}>
                    <td><b>{c.profile.name}</b> ({c.profile.massKgPerM} кг/м)</td>
                    <td>{fmt(c.stressMPa, 1)}</td>
                    <td>{(c.stressRatio * 100).toFixed(0)}%</td>
                    <td>{fmt(c.deflectionMm, 2)}</td>
                    <td>{fmt(c.deflectionLimitMm, 2)}</td>
                    <td>{fmt(c.phiB, 2)}</td>
                    <td><span className={`status-pill ${c.lateralPasses ? 'verified' : 'warning'}`}>{c.lateralPasses ? 'Обеспечена' : 'Не обеспечена'} · {fmt(c.lateralStressMPa, 0)} МПа</span></td>
                    <td><span className={`status-pill ${c.passes ? 'verified' : 'warning'}`}>{c.passes ? 'Проходит' : 'Не проходит'}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
