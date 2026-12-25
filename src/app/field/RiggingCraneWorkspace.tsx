import { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Plus, Save, Send, Trash2, Weight } from 'lucide-react';
import {
  calculateCraneOutriggerSupport,
  calculateSlingTension,
} from '../../core/field/riggingSurvey';
import { selectCraneByLoadChart } from '../../core/field/craneSelection';
import {
  LOOP_DIAMETERS_MM,
  LOOP_STEEL_GRADES,
  TRAVERSE_STEELS,
  TRAVERSE_TUBES,
  checkLiftingTraverse,
  checkMountingLoop,
  type LoopSteelGrade,
  type TraverseSteel,
} from '../../core/field/mountingLoopsAndTraverse';
import { findRebarAssortmentItem } from '../../core/norms/steelAssortment';
import { AssortmentPicker } from '../shared/AssortmentPicker';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');
const uid = () => crypto.randomUUID();

type RiggingSub = 'rigging' | 'crane' | 'loops' | 'traverse';

interface ChartRow {
  id: string;
  reachM: string;
  capacityTons: string;
  hookHeightM: string;
}

const DEFAULT_CHART_ROWS: ChartRow[] = [
  { id: 'cr-6', reachM: '6', capacityTons: '18', hookHeightM: '20' },
  { id: 'cr-8', reachM: '8', capacityTons: '13', hookHeightM: '20' },
  { id: 'cr-10', reachM: '10', capacityTons: '10', hookHeightM: '19.5' },
  { id: 'cr-12', reachM: '12', capacityTons: '8', hookHeightM: '19' },
  { id: 'cr-14', reachM: '14', capacityTons: '6.5', hookHeightM: '18' },
  { id: 'cr-16', reachM: '16', capacityTons: '5.2', hookHeightM: '17' },
  { id: 'cr-18', reachM: '18', capacityTons: '4.2', hookHeightM: '15.5' },
  { id: 'cr-20', reachM: '20', capacityTons: '3.4', hookHeightM: '14' },
];

/** Экран «Строповка и кран»: усилия в ветвях стропа, давление под аутригером и подбор монтажного крана. */
export function RiggingCraneWorkspace({
  projectId,
  elementId,
  projectName,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  projectName?: string;
  onNotify: (message: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sub, setSub] = useState<RiggingSub>('rigging');
  const [saving, setSaving] = useState(false);

  // Строповка и аутригер
  const [slingMass, setSlingMass] = useState('4.5');
  const [slingBranches, setSlingBranches] = useState<'1' | '2' | '3' | '4'>('4');
  const [slingAngle, setSlingAngle] = useState('30');
  const [slingDyn, setSlingDyn] = useState('1.1');
  const [slingEqual4, setSlingEqual4] = useState(false);
  const [craneOutLoad, setCraneOutLoad] = useState('28');
  const [craneGroundR, setCraneGroundR] = useState('180');
  const [cranePadL, setCranePadL] = useState('1.5');
  const [cranePadW, setCranePadW] = useState('1.5');

  // Подбор крана по грузовой характеристике
  const [crElMass, setCrElMass] = useState('3.2');
  const [crRigMass, setCrRigMass] = useState('0.15');
  const [crMountH, setCrMountH] = useState('9.6');
  const [crRigH, setCrRigH] = useState('4.2');
  const [crMargin, setCrMargin] = useState('0.5');
  const [crAxisToBuilding, setCrAxisToBuilding] = useState('4');
  const [crBuildingToElement, setCrBuildingToElement] = useState('8.5');
  const [crTailRadius, setCrTailRadius] = useState('3');
  const [crMinGap, setCrMinGap] = useState('0.5');
  const [crElementSize, setCrElementSize] = useState('3');
  const [chartRows, setChartRows] = useState<ChartRow[]>(DEFAULT_CHART_ROWS);

  // Монтажные петли ЖБ изделий
  const [loopMass, setLoopMass] = useState('4.2');
  const [loopCount, setLoopCount] = useState('4');
  const [loopWorking, setLoopWorking] = useState('3');
  const [loopAngle, setLoopAngle] = useState('0');
  const [loopDyn, setLoopDyn] = useState('1.4');
  const [loopGrade, setLoopGrade] = useState<LoopSteelGrade>('A240');
  const [loopDia, setLoopDia] = useState('14');
  const [loopAnchor, setLoopAnchor] = useState('450');

  // Траверса
  const [trMass, setTrMass] = useState('6.0');
  const [trDyn, setTrDyn] = useState('1.1');
  const [trSpan, setTrSpan] = useState('2.4');
  const [trAngle, setTrAngle] = useState('20');
  const [trTubeId, setTrTubeId] = useState('108x5');
  const [trSteel, setTrSteel] = useState<TraverseSteel>('C245');
  const [trEye, setTrEye] = useState('160');
  const [trWeldKf, setTrWeldKf] = useState('6');
  const [trWeldLen, setTrWeldLen] = useState('240');
  const [trWeldRwz, setTrWeldRwz] = useState('170');

  const rigging = useMemo(() => {
    try {
      const sling = calculateSlingTension({
        massTons: parseNum(slingMass),
        branchCount: Number(slingBranches) as 1 | 2 | 3 | 4,
        angleFromVerticalDeg: parseNum(slingAngle),
        dynamicFactor: parseNum(slingDyn),
        assumeEqualFourBranches: slingEqual4,
      });
      const outrigger = calculateCraneOutriggerSupport({
        outriggerLoadTons: parseNum(craneOutLoad),
        groundBearingKPa: parseNum(craneGroundR),
        padLengthM: parseNum(cranePadL),
        padWidthM: parseNum(cranePadW),
      });
      return { ok: true as const, sling, outrigger };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры строповки.' };
    }
  }, [slingMass, slingBranches, slingAngle, slingDyn, slingEqual4, craneOutLoad, craneGroundR, cranePadL, cranePadW]);

  const crane = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: selectCraneByLoadChart({
          elementMassTons: parseNum(crElMass),
          riggingMassTons: parseNum(crRigMass),
          mountingHeightM: parseNum(crMountH),
          riggingHeightM: parseNum(crRigH),
          heightMarginM: parseNum(crMargin),
          craneToBuildingM: parseNum(crAxisToBuilding),
          buildingToElementM: parseNum(crBuildingToElement),
          craneTailRadiusM: parseNum(crTailRadius),
          minBuildingGapM: parseNum(crMinGap),
          elementSizeM: parseNum(crElementSize),
          loadChart: chartRows.map(r => ({
            reachM: parseNum(r.reachM),
            capacityTons: parseNum(r.capacityTons),
            hookHeightM: parseNum(r.hookHeightM),
          })),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры подбора крана.' };
    }
  }, [crElMass, crRigMass, crMountH, crRigH, crMargin, crAxisToBuilding, crBuildingToElement, crTailRadius, crMinGap, crElementSize, chartRows]);

  const loops = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: checkMountingLoop({
          elementMassTons: parseNum(loopMass),
          loopCount: Math.round(parseNum(loopCount)),
          workingLoops: Math.round(parseNum(loopWorking)),
          slingAngleDeg: parseNum(loopAngle || '0'),
          dynamicFactor: parseNum(loopDyn || '1.4'),
          steelGrade: loopGrade,
          providedDiameterMm: parseNum(loopDia),
          anchorageLengthMm: parseNum(loopAnchor),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры монтажных петель.' };
    }
  }, [loopMass, loopCount, loopWorking, loopAngle, loopDyn, loopGrade, loopDia, loopAnchor]);

  const loopDiameterOptions = useMemo(() => LOOP_DIAMETERS_MM.map(diameterMm => {
    const rebar = findRebarAssortmentItem(diameterMm);
    try {
      const res = checkMountingLoop({
        elementMassTons: parseNum(loopMass),
        loopCount: Math.round(parseNum(loopCount)),
        workingLoops: Math.round(parseNum(loopWorking)),
        slingAngleDeg: parseNum(loopAngle || '0'),
        dynamicFactor: parseNum(loopDyn || '1.4'),
        steelGrade: loopGrade,
        providedDiameterMm: diameterMm,
        anchorageLengthMm: parseNum(loopAnchor),
      });
      return {
        id: String(diameterMm),
        label: `Ø${diameterMm} мм · A=${fmt(res.providedAreaMm2, 1)} мм²${rebar ? ` · ${fmt(rebar.massKgPerM, 3)} кг/м` : ''}`,
        details: `Класс ${LOOP_STEEL_GRADES[loopGrade].label} · R_s = ${LOOP_STEEL_GRADES[loopGrade].rsMPa} МПа · ${rebar?.standard ?? 'сортамент арматуры'}`,
        statusLabel: `${res.passes ? 'проходит' : 'не проходит'} · использование ${fmt(res.utilization * 100, 0)}%`,
        statusTone: res.passes ? 'verified' as const : 'warning' as const,
      };
    } catch {
      return { id: String(diameterMm), label: `Ø${diameterMm} мм` };
    }
  }), [loopMass, loopCount, loopWorking, loopAngle, loopDyn, loopGrade, loopAnchor]);

  const traverse = useMemo(() => {
    const tube = TRAVERSE_TUBES.find(t => t.id === trTubeId) ?? TRAVERSE_TUBES[4];
    try {
      return {
        ok: true as const,
        tube,
        res: checkLiftingTraverse({
          loadMassTons: parseNum(trMass),
          dynamicFactor: parseNum(trDyn || '1.1'),
          spanM: parseNum(trSpan),
          branchAngleDeg: parseNum(trAngle),
          tube,
          steel: trSteel,
          eyeHeightMm: parseNum(trEye),
          weldLegMm: parseNum(trWeldKf),
          weldLengthMm: parseNum(trWeldLen),
          rwzMPa: trWeldRwz.trim() ? parseNum(trWeldRwz) : undefined,
        }),
      };
    } catch (error) {
      return { ok: false as const, tube, error: error instanceof Error ? error.message : 'Проверьте параметры траверсы.' };
    }
  }, [trMass, trDyn, trSpan, trAngle, trTubeId, trSteel, trEye, trWeldKf, trWeldLen, trWeldRwz]);

  const patchChartRow = (id: string, patch: Partial<ChartRow>) =>
    setChartRows(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addChartRow = () => {
    const last = chartRows[chartRows.length - 1];
    const nextReach = last && Number.isFinite(parseNum(last.reachM)) ? String(parseNum(last.reachM) + 2) : '10';
    setChartRows(rows => [...rows, { id: uid(), reachM: nextReach, capacityTons: '5', hookHeightM: '18' }]);
  };
  const removeChartRow = (id: string) => setChartRows(rows => rows.filter(r => r.id !== id));

  const buildRecord = async (projId: string) => {
    if (sub === 'loops') {
      if (!loops.ok) return null;
      const res = loops.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'field-mounting-loops',
        title: `Монтажные петли G=${loopMass} т (${loopCount} шт., Ø${loopDia} ${loopGrade})`,
        inputs: [
          { key: 'mass', label: 'Масса изделия G', value: parseNum(loopMass), unitId: 't' },
          { key: 'loops', label: 'Петель по проекту', value: Math.round(parseNum(loopCount)) },
          { key: 'working', label: 'Рабочих петель в расчёте', value: res.effectiveLoops },
          { key: 'angle', label: 'Угол ветви от вертикали α', value: parseNum(loopAngle || '0'), unitId: 'deg' },
          { key: 'dyn', label: 'Коэффициент динамичности', value: parseNum(loopDyn || '1.4') },
          { key: 'grade', label: 'Класс стали петли', value: loopGrade },
          { key: 'dia', label: 'Диаметр петли по проекту', value: parseNum(loopDia), unitId: 'mm' },
          { key: 'anchor', label: 'Длина анкеровки по проекту', value: parseNum(loopAnchor), unitId: 'mm' },
        ],
        results: [
          { key: 'tension', label: 'Растяжение в одной петле', value: res.tensionPerLoopKN, unitId: 'kN', precision: 2 },
          { key: 'reqArea', label: 'Требуемая площадь петли A_s,тр', value: res.requiredAreaMm2, unitId: 'mm2', precision: 1 },
          { key: 'selDia', label: 'Требуемый диаметр по сортаменту', value: res.selectedDiameterMm, unitId: 'mm', precision: 0 },
          { key: 'provArea', label: 'Площадь петли по проекту', value: res.providedAreaMm2, unitId: 'mm2', precision: 1 },
          { key: 'minAnchor', label: 'Минимальная длина анкеровки', value: res.minAnchorageMm, unitId: 'mm', precision: 0 },
          { key: 'util', label: 'Использование', value: res.utilization, precision: 3 },
          { key: 'passes', label: 'Петли проходят', value: res.passes },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (sub === 'traverse') {
      if (!traverse.ok) return null;
      const res = traverse.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'field-lifting-traverse',
        title: `Траверса G=${trMass} т, труба ${traverse.tube.outerMm}×${traverse.tube.wallMm} (β=${trAngle}°)`,
        inputs: [
          { key: 'mass', label: 'Масса груза G', value: parseNum(trMass), unitId: 't' },
          { key: 'dyn', label: 'Коэффициент динамичности', value: parseNum(trDyn || '1.1') },
          { key: 'span', label: 'Длина траверсы (между ветвями)', value: parseNum(trSpan), unitId: 'm' },
          { key: 'angle', label: 'Угол ветви от вертикали β', value: parseNum(trAngle), unitId: 'deg' },
          { key: 'tube', label: 'Труба траверсы', value: `${traverse.tube.outerMm}×${traverse.tube.wallMm}` },
          { key: 'steel', label: 'Сталь траверсы', value: trSteel },
          { key: 'eye', label: 'Высота проушины над осью трубы', value: parseNum(trEye), unitId: 'mm' },
          { key: 'kf', label: 'Катет шва проушины k_f', value: parseNum(trWeldKf), unitId: 'mm' },
          { key: 'lw', label: 'Суммарная длина швов проушины', value: parseNum(trWeldLen), unitId: 'mm' },
          { key: 'rwz', label: 'R_wz границы сплавления', value: parseNum(trWeldRwz || '170'), unitId: 'MPa' },
        ],
        results: [
          { key: 'branch', label: 'Усилие в ветви N_в', value: res.branchTensionKN, unitId: 'kN', precision: 2 },
          { key: 'thrust', label: 'Горизонтальный распор H', value: res.horizontalThrustKN, unitId: 'kN', precision: 2 },
          { key: 'moment', label: 'Момент в траверсе M', value: res.momentKNM, unitId: 'kN_m', precision: 3 },
          { key: 'sigma', label: 'Напряжение σ = N/A + M/W', value: res.totalStressMPa, unitId: 'MPa', precision: 1 },
          { key: 'tau', label: 'Срез стенки трубы τ', value: res.shearStressMPa, unitId: 'MPa', precision: 1 },
          { key: 'weld', label: 'Напряжение в шве проушины τ_w (R_wf)', value: res.weldStressMPa, unitId: 'MPa', precision: 1 },
          { key: 'weldZ', label: 'Напряжение по границе сплавления τ_w,z (R_wz)', value: res.weldStressZMPa, unitId: 'MPa', precision: 1 },
          { key: 'reserve', label: 'Запас по прочности Ry/σ', value: res.reserveRatio, precision: 2 },
          { key: 'passes', label: 'Траверса проходит', value: res.passes },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (sub === 'rigging') {
      if (!rigging.ok) return null;
      const { sling, outrigger } = rigging;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'field-rigging',
        title: `Строповка ${slingMass} т (${slingBranches} ветви, α=${slingAngle}°)`,
        inputs: [
          { key: 'mass', label: 'Масса груза', value: parseNum(slingMass), unitId: 't' },
          { key: 'branches', label: 'Ветвей стропа', value: Number(slingBranches) },
          { key: 'angle', label: 'Угол от вертикали °', value: parseNum(slingAngle), unitId: 'deg' },
        ],
        results: [
          { key: 'tension', label: 'Усилие на 1 ветвь', value: sling.tensionPerBranchKN, unitId: 'kN', precision: 2 },
          { key: 'cap', label: 'Треб. г/п на 1 ветвь', value: sling.requiredCapacityTonsPerBranch, unitId: 't', precision: 2 },
          { key: 'factor', label: 'Коэф. перегрузки 1/cos α', value: sling.overloadFactor, precision: 3 },
          { key: 'ground', label: 'Давление под аутригером', value: outrigger.actualGroundPressureKPa, unitId: 'kPa', precision: 0 },
          { key: 'pad', label: 'Мин. площадь подкладки', value: outrigger.padAreaRequiredM2, unitId: 'm2', precision: 2 },
        ],
        warnings: [...sling.warnings, ...outrigger.warnings],
      });
    }
    if (!crane.ok) return null;
    const res = crane.res;
    const results: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string; precision?: number }> = [
      { key: 'reqCap', label: 'Требуемая грузоподъёмность Q_тр', value: res.requiredCapacityTons, unitId: 't', precision: 2 },
      { key: 'reqHeight', label: 'Требуемая высота подъёма H_тр', value: res.requiredHeightM, unitId: 'm', precision: 2 },
      { key: 'reqReach', label: 'Требуемый вылет L_тр', value: res.requiredReachM, unitId: 'm', precision: 2 },
      { key: 'capPass', label: 'Проверка грузоподъёмности на вылете', value: res.capacityPasses },
      { key: 'heightPass', label: 'Проверка высоты подъёма', value: res.heightPasses },
      { key: 'cranePass', label: 'Кран проходит по грузовой характеристике', value: res.cranePasses },
      { key: 'gap', label: 'Зазор от поворотной платформы до здания', value: res.buildingGapM, unitId: 'm', precision: 2 },
      { key: 'gapPass', label: 'Проверка расстояния до здания', value: res.buildingGapPasses },
      { key: 'danger', label: 'Граница опасной зоны работы крана R_оп', value: res.dangerZoneRadiusM, unitId: 'm', precision: 2 },
    ];
    if (res.chartCapacityTons !== null) {
      results.push({ key: 'chartCap', label: 'Грузоподъёмность крана на вылете Q_табл', value: res.chartCapacityTons, unitId: 't', precision: 2 });
    }
    if (res.chartHookHeightM !== null) {
      results.push({ key: 'chartHeight', label: 'Высота крюка на вылете H_табл', value: res.chartHookHeightM, unitId: 'm', precision: 2 });
    }
    if (res.capacityReservePct !== null) {
      results.push({ key: 'reserve', label: 'Запас по грузоподъёмности', value: res.capacityReservePct, unitId: '%', precision: 1 });
    }
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: 'field-crane-selection',
      title: `Подбор крана · Q=${fmt(res.requiredCapacityTons, 2)} т, H=${fmt(res.requiredHeightM, 2)} м, L=${fmt(res.requiredReachM, 2)} м`,
      inputs: [
        { key: 'elMass', label: 'Масса монтируемого элемента Q_эл', value: parseNum(crElMass), unitId: 't' },
        { key: 'rigMass', label: 'Масса стропов и захватных устройств q_строп', value: parseNum(crRigMass), unitId: 't' },
        { key: 'mountH', label: 'Высота монтажного горизонта h_монтажа', value: parseNum(crMountH), unitId: 'm' },
        { key: 'rigH', label: 'Высота строповки h_строп', value: parseNum(crRigH), unitId: 'm' },
        { key: 'heightMargin', label: 'Запас по высоте h_зап', value: parseNum(crMargin), unitId: 'm' },
        { key: 'axisToBuilding', label: 'Расстояние от оси крана до здания a', value: parseNum(crAxisToBuilding), unitId: 'm' },
        { key: 'buildingToElement', label: 'Расстояние от здания до точки строповки b', value: parseNum(crBuildingToElement), unitId: 'm' },
        { key: 'tailRadius', label: 'Радиус поворотной платформы r_пов', value: parseNum(crTailRadius), unitId: 'm' },
        { key: 'minGap', label: 'Минимальный зазор до здания b_мин', value: parseNum(crMinGap), unitId: 'm' },
        { key: 'elementSize', label: 'Габарит монтируемого элемента l_эл', value: parseNum(crElementSize), unitId: 'm' },
      ],
      results,
      steps: res.steps,
      warnings: res.warnings,
    });
  };

  const saveCalc = async () => {
    if (!projectId) { onNotify('Выберите проект для сохранения снимка.'); return; }
    const rec = await buildRecord(projectId);
    if (!rec) return;
    setSaving(true);
    try {
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт сохранён в журнал расчётов проекта.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить расчёт.');
    } finally {
      setSaving(false);
    }
  };

  const exportCalc = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, projectName ?? 'Строповка и кран', [rec.revision])
      : buildCalculationXlsx(rec.task, projectName ?? 'Строповка и кран', [rec.revision]);
    const fileName = `${rec.task.moduleId}-${new Date().toISOString().slice(0, 10)}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: { projectName: projectName ?? 'Строповка и кран' },
      onNotify,
    });
  };

  const activeOk = sub === 'rigging'
    ? rigging.ok
    : sub === 'crane'
      ? crane.ok
      : sub === 'loops'
        ? loops.ok
        : traverse.ok;

  const stepsBlock = (res: { steps: Array<{ stepTitle: string; formula: string; substitution?: string; result: string; clauseRef?: string }> }) => (
    <div className="table-wrap" style={{ marginTop: 12 }}>
      <table className="data-table">
        <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
        <tbody>
          {res.steps.map((s, idx) => (
            <tr key={idx}>
              <td>{s.stepTitle}</td>
              <td><code>{s.formula}</code>{s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td>
              <td><b>{s.result}</b></td>
              <td>{s.clauseRef ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ГРУЗОПОДЪЁМНЫЕ РАБОТЫ И КРАНОВАЯ ЗОНА</span>
            <h3>Строповка груза, давление под аутригером и подбор крана</h3>
            <p className="muted-copy">
              Усилия в ветвях стропа, давление под аутригером и подбор монтажного крана по грузовой характеристике: грузоподъёмность, высота подъёма, вылет, расстояние до здания и опасная зона.
            </p>
          </div>
        </div>

        <div className="field-tab-bar" style={{ marginTop: 10 }}>
          <button className={`field-tab-btn ${sub === 'rigging' ? 'active' : ''}`} onClick={() => setSub('rigging')}><Weight size={15} /> Строповка и аутригер</button>
          <button className={`field-tab-btn ${sub === 'crane' ? 'active' : ''}`} onClick={() => setSub('crane')}>Подбор крана</button>
          <button className={`field-tab-btn ${sub === 'loops' ? 'active' : ''}`} onClick={() => setSub('loops')}>Монтажные петли</button>
          <button className={`field-tab-btn ${sub === 'traverse' ? 'active' : ''}`} onClick={() => setSub('traverse')}>Траверса</button>
        </div>

        {sub === 'rigging' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Масса груза, т<input inputMode="decimal" value={slingMass} onChange={e => setSlingMass(e.target.value)} /></label>
              <label>Количество ветвей<select value={slingBranches} onChange={e => setSlingBranches(e.target.value as '1' | '2' | '3' | '4')}><option value="1">1 ветвь</option><option value="2">2 ветви</option><option value="3">3 ветви</option><option value="4">4 ветви</option></select></label>
              <label>Угол ветви от вертикали α, °<input inputMode="decimal" value={slingAngle} onChange={e => setSlingAngle(e.target.value)} /></label>
              <label>Коэффициент динамичности<input inputMode="decimal" value={slingDyn} onChange={e => setSlingDyn(e.target.value)} /></label>
              <label>Реакция на 1 аутригер крана, т<input inputMode="decimal" value={craneOutLoad} onChange={e => setCraneOutLoad(e.target.value)} /></label>
              <label>Расч. сопротивление грунта R_гр, кПа<input inputMode="decimal" value={craneGroundR} onChange={e => setCraneGroundR(e.target.value)} /></label>
              <label>Длина инвентарной подкладки, м<input inputMode="decimal" value={cranePadL} onChange={e => setCranePadL(e.target.value)} /></label>
              <label>Ширина инвентарной подкладки, м<input inputMode="decimal" value={cranePadW} onChange={e => setCranePadW(e.target.value)} /></label>
              {slingBranches === '4' && (
                <label className="form-wide snap-toggle"><input type="checkbox" checked={slingEqual4} onChange={e => setSlingEqual4(e.target.checked)} /> Равномерная загрузка всех 4 ветвей (балансирная траверса)</label>
              )}
            </div>

            <div style={{ marginTop: 18 }}>
              {!rigging.ok ? (
                <div className="project-form-errors" role="alert"><p>{rigging.error}</p></div>
              ) : (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Усилие на 1 ветвь</span><b>{fmt(rigging.sling.tensionPerBranchKN, 2)} кН</b><small>Треб. г/п ветви: {fmt(rigging.sling.requiredCapacityTonsPerBranch, 2)} тс</small></div>
                    <div className="metric-card"><span>Коэф. 1 / cos α ({rigging.sling.effectiveBranches} в.)</span><b>{fmt(rigging.sling.overloadFactor, 3)}</b><small>Вес груза: {fmt(rigging.sling.loadWeightKN, 1)} кН · 2α={fmt(rigging.sling.includedAngleDeg, 0)}°</small></div>
                    <div className="metric-card"><span>Давление под аутригером</span><b>{fmt(rigging.outrigger.actualGroundPressureKPa, 0)} кПа</b><small>Загрузка грунта {fmt(rigging.outrigger.groundUtilizationPct, 0)}% ({rigging.outrigger.passesGround ? 'OK' : 'МАЛА ПЛОЩАДЬ'})</small></div>
                    <div className="metric-card"><span>Мин. подкладка крана</span><b>{fmt(rigging.outrigger.padAreaRequiredM2, 2)} м²</b><small>Квадрат ≥ {fmt(rigging.outrigger.minSquarePadSideM, 2)}×{fmt(rigging.outrigger.minSquarePadSideM, 2)} м</small></div>
                  </div>
                  <div className="info-banner" style={{ marginTop: 10 }}>{[...rigging.sling.warnings, ...rigging.outrigger.warnings].map((w, i) => <div key={i}>• {w}</div>)}</div>
                </>
              )}
            </div>
          </>
        ) : sub === 'loops' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Масса изделия G, т<input inputMode="decimal" value={loopMass} onChange={e => setLoopMass(e.target.value)} /></label>
              <label>Петель по проекту<input inputMode="numeric" value={loopCount} onChange={e => setLoopCount(e.target.value)} /></label>
              <label>Рабочих петель в расчёте<input inputMode="numeric" value={loopWorking} onChange={e => setLoopWorking(e.target.value)} /></label>
              <label>Угол ветви от вертикали α, °<input inputMode="decimal" value={loopAngle} onChange={e => setLoopAngle(e.target.value)} /></label>
              <label>Коэффициент динамичности k_д<input inputMode="decimal" value={loopDyn} onChange={e => setLoopDyn(e.target.value)} /></label>
              <label>Класс стали петли
                <select value={loopGrade} onChange={e => setLoopGrade(e.target.value as LoopSteelGrade)}>
                  {(Object.keys(LOOP_STEEL_GRADES) as LoopSteelGrade[]).map(g => (
                    <option key={g} value={g}>{LOOP_STEEL_GRADES[g].label} · R_s = {LOOP_STEEL_GRADES[g].rsMPa} МПа</option>
                  ))}
                </select>
              </label>
              <AssortmentPicker
                label="Диаметр петли по проекту, мм"
                wide
                value={loopDia}
                options={loopDiameterOptions}
                onChange={setLoopDia}
                searchPlaceholder="Поиск диаметра: 12, 16, 20…"
                recommendedLabel={loops.ok ? `Принять Ø${loops.res.selectedDiameterMm} мм по расчёту (A_s,тр = ${fmt(loops.res.requiredAreaMm2, 1)} мм²)` : undefined}
                onPickRecommended={loops.ok ? () => setLoopDia(String(loops.res.selectedDiameterMm)) : undefined}
              />
              <label>Длина анкеровки по проекту, мм<input inputMode="decimal" value={loopAnchor} onChange={e => setLoopAnchor(e.target.value)} /></label>
            </div>

            <div style={{ marginTop: 18 }}>
              {!loops.ok ? (
                <div className="project-form-errors" role="alert"><p>{loops.error}</p></div>
              ) : (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Растяжение в одной петле</span><b>{fmt(loops.res.tensionPerLoopKN, 2)} кН</b><small>Рабочих петель {loops.res.effectiveLoops} из {loopCount} · вес {fmt(loops.res.loadWeightKN, 1)} кН</small></div>
                    <div className="metric-card"><span>Требуемая площадь петли</span><b>{fmt(loops.res.requiredAreaMm2, 1)} мм²</b><small>По проекту Ø{loopDia} мм — {fmt(loops.res.providedAreaMm2, 1)} мм²</small></div>
                    <div className="metric-card"><span>Требуемый диаметр</span><b>Ø{loops.res.selectedDiameterMm} мм</b><small>Из расчёта Ø{fmt(loops.res.requiredDiameterMm, 2)} мм, минимум для класса {LOOP_STEEL_GRADES[loopGrade].minDiameterMm} мм</small></div>
                    <div className="metric-card"><span>Анкеровка и итог</span><b>{fmt(loops.res.minAnchorageMm, 0)} мм</b><small>{loops.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'} · использование {fmt(loops.res.utilization * 100, 0)} %</small></div>
                  </div>
                  {stepsBlock(loops.res)}
                  <div className="info-banner" style={{ marginTop: 10 }}>{loops.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>
                </>
              )}
            </div>
          </>
        ) : sub === 'traverse' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Масса груза G, т<input inputMode="decimal" value={trMass} onChange={e => setTrMass(e.target.value)} /></label>
              <label>Коэффициент динамичности k_д<input inputMode="decimal" value={trDyn} onChange={e => setTrDyn(e.target.value)} /></label>
              <label>Длина траверсы (между ветвями), м<input inputMode="decimal" value={trSpan} onChange={e => setTrSpan(e.target.value)} /></label>
              <label>Угол ветви от вертикали β, °<input inputMode="decimal" value={trAngle} onChange={e => setTrAngle(e.target.value)} /></label>
              <label>Труба траверсы
                <select value={trTubeId} onChange={e => setTrTubeId(e.target.value)}>
                  {TRAVERSE_TUBES.map(t => <option key={t.id} value={t.id}>Труба {t.outerMm}×{t.wallMm} мм</option>)}
                </select>
              </label>
              <label>Сталь траверсы
                <select value={trSteel} onChange={e => setTrSteel(e.target.value as TraverseSteel)}>
                  {(Object.keys(TRAVERSE_STEELS) as TraverseSteel[]).map(s => (
                    <option key={s} value={s}>{TRAVERSE_STEELS[s].label} · Ry = {TRAVERSE_STEELS[s].ryMPa} МПа</option>
                  ))}
                </select>
              </label>
              <label>Высота проушины над осью трубы h, мм<input inputMode="decimal" value={trEye} onChange={e => setTrEye(e.target.value)} /></label>
              <label>Катет шва проушины k_f, мм<input inputMode="decimal" value={trWeldKf} onChange={e => setTrWeldKf(e.target.value)} /></label>
              <label>Суммарная длина швов проушины, мм<input inputMode="decimal" value={trWeldLen} onChange={e => setTrWeldLen(e.target.value)} /></label>
              <label>R_wz границы сплавления, МПа<input inputMode="decimal" value={trWeldRwz} onChange={e => setTrWeldRwz(e.target.value)} /></label>
            </div>

            <div style={{ marginTop: 18 }}>
              {!traverse.ok ? (
                <div className="project-form-errors" role="alert"><p>{traverse.error}</p></div>
              ) : (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Усилие в ветви</span><b>{fmt(traverse.res.branchTensionKN, 2)} кН</b><small>{fmt(traverse.res.branchTensionKN / 9.80665, 2)} тс на ветвь · вертикально {fmt(traverse.res.branchVerticalKN, 2)} кН</small></div>
                    <div className="metric-card"><span>Горизонтальный распор H</span><b>{fmt(traverse.res.horizontalThrustKN, 2)} кН</b><small>Момент от проушины M = {fmt(traverse.res.momentKNM, 3)} кН·м</small></div>
                    <div className="metric-card"><span>Напряжение в трубе</span><b>{fmt(traverse.res.totalStressMPa, 1)} МПа</b><small>сжатие {fmt(traverse.res.axialStressMPa, 1)} + изгиб {fmt(traverse.res.bendingStressMPa, 1)} · Ry = {TRAVERSE_STEELS[trSteel].ryMPa} МПа</small></div>
                    <div className="metric-card"><span>Срез и шов проушины</span><b>{fmt(traverse.res.shearStressMPa, 1)} / {fmt(traverse.res.weldStressMPa, 1)} МПа</b><small>шов по сплавлению {fmt(traverse.res.weldStressZMPa, 1)} / {fmt(traverse.res.rwzMPa, 0)} МПа · {traverse.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'} · запас Ry/σ = {fmt(traverse.res.reserveRatio, 2)}</small></div>
                  </div>
                  {stepsBlock(traverse.res)}
                  <div className="info-banner" style={{ marginTop: 10 }}>{traverse.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Масса монтируемого элемента Q_эл, т<input inputMode="decimal" value={crElMass} onChange={e => setCrElMass(e.target.value)} /></label>
              <label>Масса стропов и захватных устройств q_строп, т<input inputMode="decimal" value={crRigMass} onChange={e => setCrRigMass(e.target.value)} /></label>
              <label>Высота монтажного горизонта (верх элемента) h_монтажа, м<input inputMode="decimal" value={crMountH} onChange={e => setCrMountH(e.target.value)} /></label>
              <label>Высота строповки h_строп, м<input inputMode="decimal" value={crRigH} onChange={e => setCrRigH(e.target.value)} /></label>
              <label>Запас по высоте h_зап, м<input inputMode="decimal" value={crMargin} onChange={e => setCrMargin(e.target.value)} /></label>
              <label>Расстояние от оси крана до здания a, м<input inputMode="decimal" value={crAxisToBuilding} onChange={e => setCrAxisToBuilding(e.target.value)} /></label>
              <label>Расстояние от здания до точки строповки b, м<input inputMode="decimal" value={crBuildingToElement} onChange={e => setCrBuildingToElement(e.target.value)} /></label>
              <label>Радиус поворотной платформы r_пов, м<input inputMode="decimal" value={crTailRadius} onChange={e => setCrTailRadius(e.target.value)} /></label>
              <label>Минимальный зазор до здания b_мин, м<input inputMode="decimal" value={crMinGap} onChange={e => setCrMinGap(e.target.value)} /></label>
              <label>Габарит монтируемого элемента l_эл, м<input inputMode="decimal" value={crElementSize} onChange={e => setCrElementSize(e.target.value)} /></label>
            </div>

            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead><tr><th>Вылет крюка, м</th><th>Грузоподъёмность, т</th><th>Высота крюка, м</th><th /></tr></thead>
                <tbody>
                  {chartRows.map(row => (
                    <tr key={row.id}>
                      <td><input inputMode="decimal" style={{ width: 84 }} aria-label="Вылет крюка, м" value={row.reachM} onChange={e => patchChartRow(row.id, { reachM: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 84 }} aria-label="Грузоподъёмность на вылете, т" value={row.capacityTons} onChange={e => patchChartRow(row.id, { capacityTons: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 84 }} aria-label="Высота подъёма крюка, м" value={row.hookHeightM} onChange={e => patchChartRow(row.id, { hookHeightM: e.target.value })} /></td>
                      <td><button type="button" className="secondary-button compact-button" onClick={() => removeChartRow(row.id)} aria-label={`Удалить строку с вылетом ${row.reachM} м`}><Trash2 size={14} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addChartRow}><Plus size={15} /> Добавить строку ГХ</button>
            </div>
            <p className="muted-copy" style={{ marginTop: 6 }}>
              Таблица грузовой характеристики выбранного крана «вылет — грузоподъёмность — высота крюка» — по паспорту или инструкции крана; между строками применяется линейная интерполяция.
            </p>

            <div style={{ marginTop: 18 }}>
              {!crane.ok ? (
                <div className="project-form-errors" role="alert"><p>{crane.error}</p></div>
              ) : (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Требуемая грузоподъёмность Q_тр</span><b>{fmt(crane.res.requiredCapacityTons, 2)} т</b><small>Q_эл + q_строп</small></div>
                    <div className="metric-card"><span>Требуемая высота подъёма H_тр</span><b>{fmt(crane.res.requiredHeightM, 2)} м</b><small>h_монтажа + h_строп + h_зап</small></div>
                    <div className="metric-card"><span>Требуемый вылет L_тр</span><b>{fmt(crane.res.requiredReachM, 2)} м</b><small>a + b по месту установки</small></div>
                    <div className="metric-card"><span>Грузоподъёмность крана на вылете</span><b>{crane.res.chartCapacityTons !== null ? `${fmt(crane.res.chartCapacityTons, 2)} т` : 'ВНЕ ТАБЛИЦЫ'}</b><small>{crane.res.capacityUtilizationPct !== null ? `Использование ${fmt(crane.res.capacityUtilizationPct, 1)} % · запас ${fmt(crane.res.capacityReservePct ?? 0, 1)} %` : `Таблица до ${fmt(crane.res.maxChartReachM, 1)} м`}</small></div>
                    <div className="metric-card"><span>Высота крюка на вылете</span><b>{crane.res.chartHookHeightM !== null ? `${fmt(crane.res.chartHookHeightM, 2)} м` : '—'}</b><small>{crane.res.heightUtilizationPct !== null ? `Использование ${fmt(crane.res.heightUtilizationPct, 1)} %` : 'Нет данных по высоте'}</small></div>
                    <div className="metric-card"><span>Проверка крана</span><b>{crane.res.cranePasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b><small>Г/п: {crane.res.capacityPasses ? 'OK' : 'не проходит'} · Высота: {crane.res.heightPasses ? 'OK' : 'не проходит'}</small></div>
                    <div className="metric-card"><span>Зазор до здания</span><b>{fmt(crane.res.buildingGapM, 2)} м</b><small>{crane.res.buildingGapPasses ? 'OK' : 'МАЛО'} · минимум {fmt(crane.res.minBuildingGapM, 2)} м</small></div>
                    <div className="metric-card"><span>Опасная зона крана R_оп</span><b>{fmt(crane.res.dangerZoneRadiusM, 2)} м</b><small>L_max {fmt(crane.res.maxChartReachM, 1)} м · отлёт груза {fmt(crane.res.fallOffsetM, 0)} м</small></div>
                  </div>
                  {stepsBlock(crane.res)}
                  {crane.res.warnings.length > 0 && (
                    <div className="info-banner" style={{ marginTop: 10 }}>
                      {crane.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}
      </section>

      <div className="section-actions" style={{ marginTop: 14 }}>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportCalc('docx', false)}>
          <FileText size={15} /> Word
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportCalc('xlsx', false)}>
          <FileSpreadsheet size={15} /> Excel
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportReport('docx')}>
          <FileText size={15} /> Отчёт
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportReport('pdf')}>
          <FileText size={15} /> Отчёт PDF
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportCalc('docx', true)}>
          <Send size={15} /> На ноутбук
        </button>
        <button className="primary-button" disabled={saving || !activeOk} onClick={() => void saveCalc()}>
          <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
        </button>
      </div>
    </>
  );
}
