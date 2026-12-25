import { useMemo, useState } from 'react';
import { ArrowUpRight, Droplets, FileSpreadsheet, FileText, Layers, Plus, Save, Send, Shield, Trash2, Weight } from 'lucide-react';
import {
  buildMetalRollSpecification,
  calculateMetalSheetMassPerM2,
  calculatePipeInsulationAndFittings,
  calculateRectangularTubeMassPerM,
  calculateRoundPipeMassPerM,
  calculateSheetPileAndDewatering,
  calculateSlopeStability,
  calculateSolidRoundBarMassPerM,
  calculateStaircaseAndRamp,
  calculateWeldedMeshMassPerM2,
  lookupRebarMassSpec,
  lookupSteelProfileSpec,
  type MetalRollItemKind,
  type MetalRollSpecItem,
  type SheetPileSupportScheme,
} from '../../core/field/siteEngineeringPro';
import { REBAR_DIAMETERS_MM } from '../../core/field/rebar';
import { ALL_STEEL_PROFILES_CATALOG } from '../../core/structural/beamBending';
import type { WorkVolumeItem } from '../../core/pto/model';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { buildXlsx, deliverExportFile } from '../../infrastructure/export/ooxml';
import { exportCalculationReport } from '../calculations/reportExport';
import { AssortmentPicker } from '../shared/AssortmentPicker';

type SubTool = 'sheet-pile' | 'slope-stability' | 'stairs-ramps' | 'pipe-insulation' | 'metal-mass';

interface SlopeLayerRow {
  id: string;
  thicknessM: string;
  phiDeg: string;
  cohesionKPa: string;
  unitWeightKNM3: string;
}

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function SiteEngineeringProWorkspace({
  projectId,
  elementId,
  initialSub = 'sheet-pile',
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  initialSub?: SubTool;
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sub, setSub] = useState<SubTool>(initialSub);
  const [saving, setSaving] = useState(false);
  const [sendingVor, setSendingVor] = useState(false);

  // 1. Шпунт и водоотлив
  const [spScheme, setSpScheme] = useState<SheetPileSupportScheme>('single-strut');
  const [spDepth, setSpDepth] = useState('4.2');
  const [spStrutDepth, setSpStrutDepth] = useState('1.1');
  const [spPhi, setSpPhi] = useState('28');
  const [spGamma, setSpGamma] = useState('18.5');
  const [spQ, setSpQ] = useState('12');
  const [spSpacing, setSpSpacing] = useState('1.2');
  const [spWx, setSpWx] = useState('480');
  const [spRy, setSpRy] = useState('240');
  const [spPitArea, setSpPitArea] = useState('220');
  const [spPitPerim, setSpPitPerim] = useState('64');
  const [spWaterHead, setSpWaterHead] = useState('1.2');
  const [spKf, setSpKf] = useState('2.5');
  const [spRain, setSpRain] = useState('15');
  const [spPumpCap, setSpPumpCap] = useState('18');

  // 2. Лестницы и пандусы
  const [stFloorH, setStFloorH] = useState('3000');
  const [stTargetH, setStTargetH] = useState('150');
  const [stTreadB, setStTreadB] = useState('300');
  const [stWidth, setStWidth] = useState('1.20');
  const [stSlabT, setStSlabT] = useState('160');
  const [stRebarRate, setStRebarRate] = useState('105');
  const [rmpHeight, setRmpHeight] = useState('600');
  const [rmpSlope, setRmpSlope] = useState('5');
  const [rmpWidth, setRmpWidth] = useState('1.2');

  // 2а. Прочность марша, косоура и перемычка
  const [stLiveLoad, setStLiveLoad] = useState('3');
  const [stLoadFactor, setStLoadFactor] = useState('1.2');
  const [stCover, setStCover] = useState('25');
  const [stMainDia, setStMainDia] = useState('14');
  const [stMainStep, setStMainStep] = useState('200');
  const [stRs, setStRs] = useState('435');
  const [stStrCount, setStStrCount] = useState('2');
  const [stStrB, setStStrB] = useState('250');
  const [stStrH, setStStrH] = useState('350');
  const [stStrDia, setStStrDia] = useState('16');
  const [stStrBars, setStStrBars] = useState('2');
  const [stOpeningW, setStOpeningW] = useState('1.5');
  const [stLintelSupport, setStLintelSupport] = useState('250');
  const [stLintelLoad, setStLintelLoad] = useState('12');
  const [stMasonryR, setStMasonryR] = useState('2.0');

  // 3. Трубная изоляция от конденсата и фитинги ОВ/ВК
  const [piDia, setPiDia] = useState('89');
  const [piMedT, setPiMedT] = useState('5');
  const [piAmbT, setPiAmbT] = useState('25');
  const [piAmbRh, setPiAmbRh] = useState('65');
  const [piLambda, setPiLambda] = useState('0.036');
  const [piLen, setPiLen] = useState('65');
  const [piElbows, setPiElbows] = useState('8');
  const [piTees, setPiTees] = useState('4');
  const [piHangerStep, setPiHangerStep] = useState('2.0');

  // 4. Справочник-калькулятор масс металлопроката и арматуры PRO
  const [mmKind, setMmKind] = useState<MetalRollItemKind>('profile');
  const [mmProfileId, setMmProfileId] = useState('25B1');
  const [mmRebarDia, setMmRebarDia] = useState('16');
  const [mmSheetThick, setMmSheetThick] = useState('10');
  const [mmPipeD, setMmPipeD] = useState('159');
  const [mmPipeT, setMmPipeT] = useState('6');
  const [mmRectW, setMmRectW] = useState('100');
  const [mmRectH, setMmRectH] = useState('100');
  const [mmRectT, setMmRectT] = useState('4');
  const [mmRoundBarDia, setMmRoundBarDia] = useState('20');
  const [mmMeshDia, setMmMeshDia] = useState('5');
  const [mmMeshCell, setMmMeshCell] = useState('100');
  const [mmBarLength, setMmBarLength] = useState('12');
  const [mmPricePerTon, setMmPricePerTon] = useState('84000');
  const [mmPaintPricePerM2, setMmPaintPricePerM2] = useState('420');
  const [mmQty, setMmQty] = useState('48');
  const [mmItems, setMmItems] = useState<MetalRollSpecItem[]>([
    { id: 'mm-1', kind: 'profile', name: 'Двутавр 25Б1 (ГОСТ Р 57837)', unitWeightKgPerUnit: 25.7, surfaceM2PerUnit: 0.942, quantityOrLength: 36, barLengthM: 12 },
    { id: 'mm-2', kind: 'rebar', name: 'Арматура Ø16 мм', unitWeightKgPerUnit: 1.578, surfaceM2PerUnit: 0.0503, quantityOrLength: 180, barLengthM: 11.7 },
  ]);

  // 5. Устойчивость откоса и дна котлована
  const [slHeight, setSlHeight] = useState('4');
  const [slAngle, setSlAngle] = useState('30');
  const [slQ, setSlQ] = useState('10');
  const [slGw, setSlGw] = useState('0');
  const [slEmbed, setSlEmbed] = useState('2.5');
  const [slNorm, setSlNorm] = useState('1.3');
  const [slLayers, setSlLayers] = useState<SlopeLayerRow[]>([
    { id: 'sl-1', thicknessM: '2.5', phiDeg: '22', cohesionKPa: '12', unitWeightKNM3: '18.5' },
    { id: 'sl-2', thicknessM: '6', phiDeg: '30', cohesionKPa: '2', unitWeightKNM3: '19' },
  ]);
  const patchSlopeLayer = (id: string, patch: Partial<SlopeLayerRow>) =>
    setSlLayers(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addSlopeLayer = () =>
    setSlLayers(rows => [...rows, { id: crypto.randomUUID(), thicknessM: '2', phiDeg: '20', cohesionKPa: '10', unitWeightKNM3: '18.5' }]);
  const removeSlopeLayer = (id: string) => setSlLayers(rows => rows.filter(r => r.id !== id));

  const computed = useMemo(() => {
    try {
      if (sub === 'sheet-pile') {
        return {
          ok: true as const,
          kind: 'sheet-pile' as const,
          res: calculateSheetPileAndDewatering({
            scheme: spScheme,
            excavationDepthM: parseNum(spDepth),
            strutDepthM: parseNum(spStrutDepth),
            soilFrictionPhiDeg: parseNum(spPhi),
            soilUnitWeightKNM3: parseNum(spGamma),
            surchargeQKPa: parseNum(spQ || '0'),
            pileSpacingM: parseNum(spSpacing),
            profileWxCm3: parseNum(spWx),
            steelRyMPa: parseNum(spRy),
            pitAreaM2: parseNum(spPitArea),
            pitPerimeterM: parseNum(spPitPerim),
            groundwaterHeadAboveBottomM: parseNum(spWaterHead || '0'),
            soilPermeabilityMPerDay: parseNum(spKf || '0'),
            rainIntensityMmPerHour: parseNum(spRain || '0'),
            singlePumpCapacityM3PerHour: parseNum(spPumpCap),
          }),
        };
      }
      if (sub === 'slope-stability') {
        return {
          ok: true as const,
          kind: 'slope-stability' as const,
          res: calculateSlopeStability({
            slopeHeightM: parseNum(slHeight),
            slopeAngleDeg: parseNum(slAngle),
            layers: slLayers.map(r => ({
              thicknessM: parseNum(r.thicknessM),
              frictionPhiDeg: parseNum(r.phiDeg),
              cohesionKPa: parseNum(r.cohesionKPa),
              unitWeightKNM3: parseNum(r.unitWeightKNM3),
            })),
            surchargeQKPa: parseNum(slQ || '0'),
            groundwaterLevelAboveBottomM: parseNum(slGw || '0'),
            sheetPileEmbedmentBelowBottomM: parseNum(slEmbed || '2.5'),
            normativeFactor: parseNum(slNorm || '1.3'),
          }),
        };
      }
      if (sub === 'stairs-ramps') {
        return {
          ok: true as const,
          kind: 'stairs-ramps' as const,
          res: calculateStaircaseAndRamp({
            floorHeightMm: parseNum(stFloorH),
            targetRiserHeightMm: parseNum(stTargetH),
            treadWidthMm: parseNum(stTreadB),
            stairWidthM: parseNum(stWidth),
            waistSlabThicknessMm: parseNum(stSlabT),
            rebarKgPerM3: parseNum(stRebarRate || '105'),
            rampHeightMm: parseNum(rmpHeight || '600'),
            rampSlopePercent: parseNum(rmpSlope || '5'),
            rampWidthM: parseNum(rmpWidth || '1.2'),
            flightLiveLoadKPa: parseNum(stLiveLoad || '3'),
            loadFactor: parseNum(stLoadFactor || '1.2'),
            coverMm: parseNum(stCover || '25'),
            rebarDiaMm: parseNum(stMainDia),
            rebarStepMm: parseNum(stMainStep),
            steelStrengthMPa: parseNum(stRs || '435'),
            stringerCount: parseNum(stStrCount || '2'),
            stringerWidthMm: parseNum(stStrB),
            stringerHeightMm: parseNum(stStrH),
            stringerRebarDiaMm: parseNum(stStrDia),
            stringerRebarCount: parseNum(stStrBars || '2'),
            openingWidthM: parseNum(stOpeningW),
            lintelSupportDepthMm: parseNum(stLintelSupport),
            lintelLoadKNPerM: parseNum(stLintelLoad || '0'),
            masonryResistanceMPa: parseNum(stMasonryR || '2'),
          }),
        };
      }
      if (sub === 'pipe-insulation') {
        return {
          ok: true as const,
          kind: 'pipe-insulation' as const,
          res: calculatePipeInsulationAndFittings({
            pipeOuterDiameterMm: parseNum(piDia),
            mediumTempC: parseNum(piMedT),
            ambientTempC: parseNum(piAmbT),
            ambientRelHumidityPct: parseNum(piAmbRh),
            insulationLambdaWMK: parseNum(piLambda),
            pipeLengthM: parseNum(piLen),
            elbows90Count: Math.round(parseNum(piElbows || '0')),
            teesCount: Math.round(parseNum(piTees || '0')),
            hangerSpacingM: parseNum(piHangerStep || '2'),
          }),
        };
      }
      return {
        ok: true as const,
        kind: 'metal-mass' as const,
        res: buildMetalRollSpecification(mmItems, {
          pricePerTonRub: Math.max(0, parseNum(mmPricePerTon || '0') || 0),
          paintPricePerM2Rub: Math.max(0, parseNum(mmPaintPricePerM2 || '0') || 0),
        }),
      };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Проверьте числовые значения.' };
    }
  }, [
    sub, spScheme, spDepth, spStrutDepth, spPhi, spGamma, spQ, spSpacing, spWx, spRy, spPitArea, spPitPerim, spWaterHead, spKf, spRain, spPumpCap,
    slHeight, slAngle, slQ, slGw, slEmbed, slNorm, slLayers,
    stFloorH, stTargetH, stTreadB, stWidth, stSlabT, stRebarRate, rmpHeight, rmpSlope, rmpWidth,
    stLiveLoad, stLoadFactor, stCover, stMainDia, stMainStep, stRs, stStrCount, stStrB, stStrH, stStrDia, stStrBars,
    stOpeningW, stLintelSupport, stLintelLoad, stMasonryR,
    piDia, piMedT, piAmbT, piAmbRh, piLambda, piLen, piElbows, piTees, piHangerStep,
    mmItems, mmPricePerTon, mmPaintPricePerM2,
  ]);

  const addMetalRow = () => {
    try {
      const q = parseNum(mmQty);
      const barL = parseNum(mmBarLength || '12');
      if (!(q > 0)) throw new Error('Укажите положительную длину / площадь.');
      let next: MetalRollSpecItem | null = null;
      if (mmKind === 'profile') {
        const spec = lookupSteelProfileSpec(mmProfileId);
        if (!spec) return;
        next = { id: `mm-${Date.now()}`, kind: 'profile', name: spec.name, unitWeightKgPerUnit: spec.massKgPerM, surfaceM2PerUnit: spec.approxPaintM2PerM, quantityOrLength: q, barLengthM: barL };
      } else if (mmKind === 'rebar') {
        const spec = lookupRebarMassSpec(Number(mmRebarDia));
        next = { id: `mm-${Date.now()}`, kind: 'rebar', name: spec.name, unitWeightKgPerUnit: spec.massKgPerM, surfaceM2PerUnit: spec.approxPaintM2PerM, quantityOrLength: q, barLengthM: barL };
      } else if (mmKind === 'sheet') {
        const t = parseNum(mmSheetThick);
        const w = calculateMetalSheetMassPerM2(t);
        next = { id: `mm-${Date.now()}`, kind: 'sheet', name: `Лист стальной δ=${t} мм`, unitWeightKgPerUnit: w, surfaceM2PerUnit: 2.0, quantityOrLength: q };
      } else if (mmKind === 'rect-tube') {
        const wMm = parseNum(mmRectW), hMm = parseNum(mmRectH), tMm = parseNum(mmRectT);
        const rt = calculateRectangularTubeMassPerM(wMm, hMm, tMm);
        next = { id: `mm-${Date.now()}`, kind: 'rect-tube', name: `Профтруба ${wMm}×${hMm}×${tMm} мм`, unitWeightKgPerUnit: rt.massKgPerM, surfaceM2PerUnit: rt.perimeterM2PerM, quantityOrLength: q, barLengthM: barL };
      } else if (mmKind === 'round-bar') {
        const d = parseNum(mmRoundBarDia);
        const kg = calculateSolidRoundBarMassPerM(d);
        next = { id: `mm-${Date.now()}`, kind: 'round-bar', name: `Круг / пруток Ø${d} мм`, unitWeightKgPerUnit: kg, surfaceM2PerUnit: (Math.PI * d) / 1000, quantityOrLength: q, barLengthM: barL };
      } else if (mmKind === 'mesh') {
        const d = parseNum(mmMeshDia), c = parseNum(mmMeshCell);
        const kg = calculateWeldedMeshMassPerM2(d, c);
        next = { id: `mm-${Date.now()}`, kind: 'mesh', name: `Сетка сварная Вр-1 Ø${d} яч.${c}×${c}`, unitWeightKgPerUnit: kg, surfaceM2PerUnit: 0.4, quantityOrLength: q };
      } else {
        const d = parseNum(mmPipeD);
        const t = parseNum(mmPipeT);
        const w = calculateRoundPipeMassPerM(d, t);
        next = { id: `mm-${Date.now()}`, kind: 'round-pipe', name: `Труба Ø${d}×${t} мм`, unitWeightKgPerUnit: w, surfaceM2PerUnit: (Math.PI * d) / 1000, quantityOrLength: q, barLengthM: barL };
      }
      if (next) setMmItems(prev => [...prev, next!]);
    } catch (e) {
      onNotify(e instanceof Error ? e.message : 'Проверьте параметры проката.');
    }
  };

  const sendVorItems = async (itemsToPush: Array<{ code: string; name: string; unitLabel: WorkVolumeItem['unitLabel']; qty: number; note: string }>) => {
    if (!projectId) { onNotify('Выберите проект для передачи в ВОР / ПТО.'); return; }
    setSendingVor(true);
    try {
      const existing = await ptoRepository.listWorkItems(projectId);
      const now = new Date().toISOString();
      const baseIdx = existing.length;
      const rows: WorkVolumeItem[] = itemsToPush.map((it, i) => ({
        id: crypto.randomUUID(),
        projectId,
        elementId: elementId || null,
        code: `${it.code}-${baseIdx + i + 1}`,
        name: it.name,
        unitLabel: it.unitLabel,
        plannedQuantity: Number(it.qty.toFixed(2)),
        completedQuantity: 0,
        normativeMaterialQty: Number(it.qty.toFixed(2)),
        actualMaterialQty: 0,
        unitRateCost: null,
        sourceSolidId: null,
        sourceSolidRevision: null,
        note: it.note,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      }));
      await ptoRepository.bulkSaveWorkItems(rows);
      onNotify(`В ВОР / ПТО проекта передано позиций: ${rows.length}.`);
    } finally {
      setSendingVor(false);
    }
  };

  const buildSnapshot = async (projId: string) => {
    if (!computed.ok || computed.kind === 'metal-mass') return null;
    const titleMap: Record<Exclude<SubTool, 'metal-mass'>, string> = {
      'sheet-pile': `Шпунт и водоотлив котлована H=${spDepth} м`,
      'slope-stability': `Устойчивость откоса H=${slHeight} м (β=${slAngle}°)`,
      'stairs-ramps': `Лестничный марш ΔH=${stFloorH} мм и пандус`,
      'pipe-insulation': `Изоляция трубы Ø${piDia} от конденсата (L=${piLen} м)`,
    };
    const inputs = computed.kind === 'slope-stability'
      ? [
        { key: 'h', label: 'Высота откоса H', value: parseNum(slHeight), unitId: 'm' },
        { key: 'beta', label: 'Угол откоса к горизонту β', value: parseNum(slAngle), unitId: 'deg' },
        { key: 'q', label: 'Нагрузка на бровке q', value: parseNum(slQ || '0'), unitId: 'kPa' },
        { key: 'gw', label: 'Уровень грунтовых вод над дном', value: parseNum(slGw || '0'), unitId: 'm' },
        { key: 'embed', label: 'Заделка шпунта ниже дна t', value: parseNum(slEmbed || '2.5'), unitId: 'm' },
        { key: 'norm', label: 'Нормативный коэффициент K_н', value: parseNum(slNorm || '1.3') },
        ...slLayers.map((r, i) => ({
          key: `layer${i + 1}`,
          label: `Слой ${i + 1}: мощность / φ / c / γ`,
          value: `${r.thicknessM} м / ${r.phiDeg}° / ${r.cohesionKPa} кПа / ${r.unitWeightKNM3} кН/м³`,
        })),
      ]
      : computed.kind === 'stairs-ramps'
        ? [
            { key: 'floorH', label: 'Высота марша ΔH, мм', value: parseNum(stFloorH) },
            { key: 'tread', label: 'Проступь b, мм', value: parseNum(stTreadB) },
            { key: 'stairWidth', label: 'Ширина марша B, м', value: parseNum(stWidth) },
            { key: 'slabT', label: 'Толщина плиты марша δ, мм', value: parseNum(stSlabT) },
            { key: 'qLive', label: 'Полезная нагрузка на марш q, кПа', value: parseNum(stLiveLoad || '3') },
            { key: 'gammaF', label: 'Коэффициент надёжности γ_f', value: parseNum(stLoadFactor || '1.2') },
            { key: 'cover', label: 'Защитный слой a, мм', value: parseNum(stCover || '25') },
            { key: 'rebar', label: 'Арматура плиты марша Ø / шаг, мм', value: `Ø${stMainDia} / ${stMainStep}` },
            { key: 'stringers', label: 'Косоуры: количество / сечение / арматура', value: `${stStrCount} × ${stStrB}×${stStrH} мм / ${stStrBars}×Ø${stStrDia}` },
            { key: 'lintel', label: 'Проём и нагрузка на перемычку', value: `${stOpeningW} м / ${stLintelLoad} кН/м · опирание ${stLintelSupport} мм · кладка R=${stMasonryR} МПа` },
          ]
        : [];
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: `site-pro-${computed.kind}`,
      title: titleMap[computed.kind],
      inputs,
      results: computed.res.steps.map((s, idx) => ({ key: `r${idx}`, label: s.stepTitle, value: s.result })),
      steps: computed.res.steps,
      warnings: computed.res.warnings,
    });
  };

  const saveCalc = async () => {
    if (!projectId) { onNotify('Выберите проект для сохранения.'); return; }
    const rec = await buildSnapshot(projectId);
    if (!rec) return;
    setSaving(true);
    try {
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт сохранён в журнал «Расчёты».');
    } finally { setSaving(false); }
  };

  const exportCalc = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildSnapshot(projectId || 'standalone');
    if (!rec) return;
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, 'Полевая инженерия PRO', [rec.revision])
      : buildCalculationXlsx(rec.task, 'Полевая инженерия PRO', [rec.revision]);
    const fileName = `${rec.task.moduleId}.${format}`;
    const res = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (res === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (res === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildSnapshot(projectId || 'standalone');
    if (!rec) return;
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: { projectName: 'Полевая инженерия PRO' },
      onNotify,
    });
  };

  const stepsBlock = (steps: Array<{ stepTitle: string; formula: string; substitution?: string; result: string; clauseRef?: string }>) => (
    <div className="table-wrap" style={{ marginTop: 12 }}>
      <table className="data-table">
        <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
        <tbody>
          {steps.map((s, idx) => (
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
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">ПОЛЕВАЯ ИНЖЕНЕРИЯ PRO · 2.8.0</span>
          <h3>Шпунт и водоотлив · Устойчивость откоса · Лестницы и пандусы · Изоляция ОВ/ВК · Сортамент проката</h3>
        </div>
      </div>

      <div className="field-tab-bar" style={{ marginTop: 10 }}>
        <button className={`field-tab-btn ${sub === 'sheet-pile' ? 'active' : ''}`} onClick={() => setSub('sheet-pile')}><Shield size={15} /> Шпунт и водоотлив</button>
        <button className={`field-tab-btn ${sub === 'slope-stability' ? 'active' : ''}`} onClick={() => setSub('slope-stability')}>Устойчивость откоса</button>
        <button className={`field-tab-btn ${sub === 'stairs-ramps' ? 'active' : ''}`} onClick={() => setSub('stairs-ramps')}><ArrowUpRight size={15} /> Лестницы и пандусы → ВОР</button>
        <button className={`field-tab-btn ${sub === 'pipe-insulation' ? 'active' : ''}`} onClick={() => setSub('pipe-insulation')}><Droplets size={15} /> Изоляция труб (точка росы) → ВОР</button>
        <button className={`field-tab-btn ${sub === 'metal-mass' ? 'active' : ''}`} onClick={() => setSub('metal-mass')}><Weight size={15} /> Справочник масс МК / арматуры → ВОР</button>
      </div>

      {sub === 'sheet-pile' && (
        <div className="form-grid">
          <label>Схема работы шпунта
            <select value={spScheme} onChange={e => setSpScheme(e.target.value as SheetPileSupportScheme)}>
              <option value="single-strut">С 1 ярусом распорок / анкеров</option>
              <option value="cantilever">Консольный шпунт (без распорок)</option>
            </select>
          </label>
          <label>Глубина котлована H, м<input inputMode="decimal" value={spDepth} onChange={e => setSpDepth(e.target.value)} /></label>
          {spScheme === 'single-strut' && (
            <label>Уровень распорки от верха h_s, м<input inputMode="decimal" value={spStrutDepth} onChange={e => setSpStrutDepth(e.target.value)} /></label>
          )}
          <label>Угол трения грунта φ, °<input inputMode="decimal" value={spPhi} onChange={e => setSpPhi(e.target.value)} /></label>
          <label>Удельный вес грунта γ, кН/м³<input inputMode="decimal" value={spGamma} onChange={e => setSpGamma(e.target.value)} /></label>
          <label>Нагрузка на бровке q, кПа<input inputMode="decimal" value={spQ} onChange={e => setSpQ(e.target.value)} /></label>
          <label>Шаг свай/труб (1.0 для шпунта), м<input inputMode="decimal" value={spSpacing} onChange={e => setSpSpacing(e.target.value)} /></label>
          <label>Wx выбранной стойки, см³<input inputMode="decimal" value={spWx} onChange={e => setSpWx(e.target.value)} /></label>
          <label>Сталь стойки Ry, МПа<input inputMode="decimal" value={spRy} onChange={e => setSpRy(e.target.value)} /></label>
          <label>Площадь котлована, м²<input inputMode="decimal" value={spPitArea} onChange={e => setSpPitArea(e.target.value)} /></label>
          <label>Периметр котлована, м<input inputMode="decimal" value={spPitPerim} onChange={e => setSpPitPerim(e.target.value)} /></label>
          <label>Напор грунт. воды над дном, м<input inputMode="decimal" value={spWaterHead} onChange={e => setSpWaterHead(e.target.value)} /></label>
          <label>Коэф. фильтрации k_ф, м/сут<input inputMode="decimal" value={spKf} onChange={e => setSpKf(e.target.value)} /></label>
          <label>Дождевой сток, мм/ч<input inputMode="decimal" value={spRain} onChange={e => setSpRain(e.target.value)} /></label>
          <label>Подача 1 насоса, м³/ч<input inputMode="decimal" value={spPumpCap} onChange={e => setSpPumpCap(e.target.value)} /></label>
        </div>
      )}

      {sub === 'slope-stability' && (
        <>
          <div className="form-grid">
            <label>Высота откоса H, м<input inputMode="decimal" value={slHeight} onChange={e => setSlHeight(e.target.value)} /></label>
            <label>Угол откоса к горизонту β, °<input inputMode="decimal" value={slAngle} onChange={e => setSlAngle(e.target.value)} /></label>
            <label>Нагрузка на бровке q, кПа<input inputMode="decimal" value={slQ} onChange={e => setSlQ(e.target.value)} /></label>
            <label>Уровень грунтовых вод над дном H_гв, м<input inputMode="decimal" value={slGw} onChange={e => setSlGw(e.target.value)} /></label>
            <label>Заделка шпунта ниже дна t, м<input inputMode="decimal" value={slEmbed} onChange={e => setSlEmbed(e.target.value)} /></label>
            <label>Нормативный коэффициент K_н<input inputMode="decimal" value={slNorm} onChange={e => setSlNorm(e.target.value)} /></label>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Слои грунта задаются горизонтальными пластами от поверхности (бровки) вниз; последний слой продолжается до дна и ниже.
          </p>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>Слой</th><th>Мощность, м</th><th>φ, °</th><th>c, кПа</th><th>γ, кН/м³</th><th /></tr></thead>
              <tbody>
                {slLayers.map((row, index) => (
                  <tr key={row.id}>
                    <td><b>Слой {index + 1}</b></td>
                    <td><input inputMode="decimal" style={{ width: 78 }} aria-label={`Слой ${index + 1}: мощность, м`} value={row.thicknessM} onChange={e => patchSlopeLayer(row.id, { thicknessM: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 66 }} aria-label={`Слой ${index + 1}: угол внутреннего трения φ, °`} value={row.phiDeg} onChange={e => patchSlopeLayer(row.id, { phiDeg: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 72 }} aria-label={`Слой ${index + 1}: сцепление c, кПа`} value={row.cohesionKPa} onChange={e => patchSlopeLayer(row.id, { cohesionKPa: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 72 }} aria-label={`Слой ${index + 1}: удельный вес γ, кН/м³`} value={row.unitWeightKNM3} onChange={e => patchSlopeLayer(row.id, { unitWeightKNM3: e.target.value })} /></td>
                    <td><button type="button" className="secondary-button compact-button" onClick={() => removeSlopeLayer(row.id)} aria-label={`Удалить слой ${index + 1}`}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="section-actions" style={{ marginTop: 8 }}>
            <button type="button" className="secondary-button" onClick={addSlopeLayer}><Plus size={15} /> Добавить слой</button>
          </div>
        </>
      )}

      {sub === 'stairs-ramps' && (
        <>
        <div className="form-grid">
          <label>Высота марша / этажа ΔH, мм<input inputMode="numeric" value={stFloorH} onChange={e => setStFloorH(e.target.value)} /></label>
          <label>Целевой подступенок, мм<input inputMode="numeric" value={stTargetH} onChange={e => setStTargetH(e.target.value)} /></label>
          <label>Ширина проступи b, мм<input inputMode="numeric" value={stTreadB} onChange={e => setStTreadB(e.target.value)} /></label>
          <label>Ширина марша B, м<input inputMode="decimal" value={stWidth} onChange={e => setStWidth(e.target.value)} /></label>
          <label>Толщина плиты марша δ, мм<input inputMode="numeric" value={stSlabT} onChange={e => setStSlabT(e.target.value)} /></label>
          <label>Ориент. армирование, кг/м³<input inputMode="numeric" value={stRebarRate} onChange={e => setStRebarRate(e.target.value)} /></label>
          <label>Высота пандуса ΔH_п, мм<input inputMode="numeric" value={rmpHeight} onChange={e => setRmpHeight(e.target.value)} /></label>
          <label>Уклон пандуса, % (СП 59 ≤5–8%)<input inputMode="decimal" value={rmpSlope} onChange={e => setRmpSlope(e.target.value)} /></label>
          <label>Ширина пандуса, м<input inputMode="decimal" value={rmpWidth} onChange={e => setRmpWidth(e.target.value)} /></label>
        </div>
        <div className="card-title" style={{ marginTop: 14 }}>
          <div>
            <span className="kicker">ПРОЧНОСТЬ МАРША, КОСОУРА И ПЕРЕМЫЧКА · СП 63 / СП 15</span>
            <h4 style={{ margin: '2px 0 0' }}>Арматура плиты марша, косоур и подбор перемычки над проёмом</h4>
          </div>
        </div>
        <div className="form-grid">
          <label>Полезная нагрузка на марш q, кПа<input inputMode="decimal" value={stLiveLoad} onChange={e => setStLiveLoad(e.target.value)} /></label>
          <label>Коэффициент надёжности γ_f<input inputMode="decimal" value={stLoadFactor} onChange={e => setStLoadFactor(e.target.value)} /></label>
          <label>Защитный слой a, мм<input inputMode="decimal" value={stCover} onChange={e => setStCover(e.target.value)} /></label>
          <label>Рабочая арматура марша Ø, мм
            <select value={stMainDia} onChange={e => setStMainDia(e.target.value)}>
              {[8, 10, 12, 14, 16, 18, 20, 22, 25].map(d => <option key={d} value={d}>Ø{d}</option>)}
            </select>
          </label>
          <label>Шаг арматуры марша, мм<input inputMode="decimal" value={stMainStep} onChange={e => setStMainStep(e.target.value)} /></label>
          <label>Rs арматуры, МПа<input inputMode="decimal" value={stRs} onChange={e => setStRs(e.target.value)} /></label>
          <label>Косоуров, шт<input inputMode="numeric" value={stStrCount} onChange={e => setStStrCount(e.target.value)} /></label>
          <label>Ширина косоура b, мм<input inputMode="decimal" value={stStrB} onChange={e => setStStrB(e.target.value)} /></label>
          <label>Высота косоура h, мм<input inputMode="decimal" value={stStrH} onChange={e => setStStrH(e.target.value)} /></label>
          <label>Арматура косоура Ø, мм
            <select value={stStrDia} onChange={e => setStStrDia(e.target.value)}>
              {[10, 12, 14, 16, 18, 20, 22, 25, 28, 32].map(d => <option key={d} value={d}>Ø{d}</option>)}
            </select>
          </label>
          <label>Стержней арматуры косоура, шт<input inputMode="numeric" value={stStrBars} onChange={e => setStStrBars(e.target.value)} /></label>
          <label>Ширина проёма под перемычку l, м<input inputMode="decimal" value={stOpeningW} onChange={e => setStOpeningW(e.target.value)} /></label>
          <label>Глубина опирания перемычки a, мм<input inputMode="decimal" value={stLintelSupport} onChange={e => setStLintelSupport(e.target.value)} /></label>
          <label>Нагрузка на перемычку q, кН/м<input inputMode="decimal" value={stLintelLoad} onChange={e => setStLintelLoad(e.target.value)} /></label>
          <label>Расчётное сопротивление кладки R, МПа<input inputMode="decimal" value={stMasonryR} onChange={e => setStMasonryR(e.target.value)} /></label>
        </div>
        </>
      )}

      {sub === 'pipe-insulation' && (
        <div className="form-grid">
          <label>Наружный диаметр трубы D_н, мм<input inputMode="numeric" value={piDia} onChange={e => setPiDia(e.target.value)} /></label>
          <label>Температура среды в трубе, °C<input inputMode="decimal" value={piMedT} onChange={e => setPiMedT(e.target.value)} /></label>
          <label>Температура воздуха в помещении, °C<input inputMode="decimal" value={piAmbT} onChange={e => setPiAmbT(e.target.value)} /></label>
          <label>Относительная влажность φ, %<input inputMode="decimal" value={piAmbRh} onChange={e => setPiAmbRh(e.target.value)} /></label>
          <label>Теплопроводность изоляции λ, Вт/(м·К)<input inputMode="decimal" value={piLambda} onChange={e => setPiLambda(e.target.value)} /></label>
          <label>Длина трассы, м<input inputMode="decimal" value={piLen} onChange={e => setPiLen(e.target.value)} /></label>
          <label>Количество отводов 90°, шт<input inputMode="numeric" value={piElbows} onChange={e => setPiElbows(e.target.value)} /></label>
          <label>Количество тройников, шт<input inputMode="numeric" value={piTees} onChange={e => setPiTees(e.target.value)} /></label>
          <label>Шаг опор / хомутов, м<input inputMode="decimal" value={piHangerStep} onChange={e => setPiHangerStep(e.target.value)} /></label>
        </div>
      )}

      {sub === 'metal-mass' && (
        <div className="thermal-search-box" style={{ marginTop: 10 }}>
          <div className="form-grid">
            <label>Вид проката
              <select value={mmKind} onChange={e => setMmKind(e.target.value as MetalRollItemKind)}>
                <option value="profile">Фасонный прокат (двутавр / швеллер / уголок)</option>
                <option value="rebar">Арматура ГОСТ 34028 (Ø6–40)</option>
                <option value="rect-tube">Профтруба квадратная / прямоуг. A×B×t</option>
                <option value="round-pipe">Труба стальная круглая D×t</option>
                <option value="round-bar">Круг / пруток Ø мм</option>
                <option value="sheet">Лист стальной г/к (м²)</option>
                <option value="mesh">Сетка сварная Вр-1 (м²)</option>
              </select>
            </label>
            {mmKind === 'profile' ? (
              <AssortmentPicker
                label="Профиль ГОСТ"
                wide
                value={mmProfileId}
                options={ALL_STEEL_PROFILES_CATALOG.map(p => ({
                  id: p.id,
                  label: `${p.name} · ${p.massKgPerM} кг/м`,
                  details: `A=${p.areaCm2} см² · Ix=${p.ixCm4} см⁴ · Wx=${p.wxCm3} см³${p.standard ? ` · ${p.standard}` : ''}`,
                }))}
                onChange={setMmProfileId}
                searchPlaceholder="Поиск профиля: 30Б1, швеллер 20П, уголок 75…"
              />
            ) : mmKind === 'rebar' ? (
              <label>Диаметр арматуры, мм
                <select value={mmRebarDia} onChange={e => setMmRebarDia(e.target.value)}>
                  {REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d} мм</option>)}
                </select>
              </label>
            ) : mmKind === 'rect-tube' ? (
              <>
                <label>Ширина A, мм<input inputMode="decimal" value={mmRectW} onChange={e => setMmRectW(e.target.value)} /></label>
                <label>Высота B, мм<input inputMode="decimal" value={mmRectH} onChange={e => setMmRectH(e.target.value)} /></label>
                <label>Стенка t, мм<input inputMode="decimal" value={mmRectT} onChange={e => setMmRectT(e.target.value)} /></label>
              </>
            ) : mmKind === 'round-bar' ? (
              <label>Диаметр круга Ø, мм<input inputMode="decimal" value={mmRoundBarDia} onChange={e => setMmRoundBarDia(e.target.value)} /></label>
            ) : mmKind === 'sheet' ? (
              <label>Толщина листа δ, мм<input inputMode="decimal" value={mmSheetThick} onChange={e => setMmSheetThick(e.target.value)} /></label>
            ) : mmKind === 'mesh' ? (
              <>
                <label>Диаметр проволоки Вр-1, мм<input inputMode="decimal" value={mmMeshDia} onChange={e => setMmMeshDia(e.target.value)} /></label>
                <label>Ячейка сетки, мм<input inputMode="decimal" value={mmMeshCell} onChange={e => setMmMeshCell(e.target.value)} /></label>
              </>
            ) : (
              <>
                <label>Наружный D, мм<input inputMode="decimal" value={mmPipeD} onChange={e => setMmPipeD(e.target.value)} /></label>
                <label>Толщина стенки t, мм<input inputMode="decimal" value={mmPipeT} onChange={e => setMmPipeT(e.target.value)} /></label>
              </>
            )}
            <label>{mmKind === 'sheet' || mmKind === 'mesh' ? 'Суммарная площадь, м²' : 'Суммарная длина, м'}<input inputMode="decimal" value={mmQty} onChange={e => setMmQty(e.target.value)} /></label>
            {mmKind !== 'sheet' && mmKind !== 'mesh' && (
              <label>Длина хлыста (6 / 11.7 / 12 м)
                <select value={mmBarLength} onChange={e => setMmBarLength(e.target.value)}>
                  <option value="6">6.0 м (прокат / трубы)</option>
                  <option value="11.7">11.7 м (арматура мерная)</option>
                  <option value="12">12.0 м (фасонный / балка)</option>
                </select>
              </label>
            )}
            <label>Цена металла, ₽/т<input inputMode="decimal" value={mmPricePerTon} onChange={e => setMmPricePerTon(e.target.value)} /></label>
            <label>Цена АКЗ / окраски, ₽/м²<input inputMode="decimal" value={mmPaintPricePerM2} onChange={e => setMmPaintPricePerM2(e.target.value)} /></label>
          </div>
          <div className="section-actions" style={{ marginTop: 8 }}>
            <button type="button" className="secondary-button compact-button" onClick={addMetalRow}><Plus size={14} /> Добавить в партию</button>
          </div>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead><tr><th>Позиция металла</th><th>Кол-во</th><th>Масса ед.</th><th>Итого кг</th><th>Хлыстов / ост.</th><th>Окраска м²</th><th></th></tr></thead>
              <tbody>
                {(computed.ok && computed.kind === 'metal-mass' ? computed.res.items : []).map(it => (
                  <tr key={it.id}>
                    <td><b>{it.name}</b></td>
                    <td>{fmt(it.quantityOrLength, 2)} {it.kind === 'sheet' || it.kind === 'mesh' ? 'м²' : 'м'}</td>
                    <td>{fmt(it.unitWeightKgPerUnit, 3)} кг/{it.kind === 'sheet' || it.kind === 'mesh' ? 'м²' : 'м'}</td>
                    <td><b>{fmt(it.totalMassKg, 1)}</b></td>
                    <td>{it.stockBarsCount > 0 ? `${it.stockBarsCount} шт × ${it.barLengthM ?? 12}м (ост. ${fmt(it.scrapLengthM, 1)} м)` : 'Лист / карта'}</td>
                    <td>{fmt(it.totalPaintAreaM2, 1)}</td>
                    <td><button type="button" className="icon-button" onClick={() => setMmItems(prev => prev.filter(x => x.id !== it.id))}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!computed.ok ? (
        <div className="project-form-errors" style={{ marginTop: 14 }}><p>{computed.error}</p></div>
      ) : (
        <>
          {computed.kind === 'sheet-pile' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Длина шпунта / сваи L</span><b>{fmt(computed.res.recommendedPileLengthM, 2)} м</b><small>Заделка t={fmt(computed.res.minEmbedmentDepthM, 2)} м (+15%)</small></div>
                <div className="metric-card"><span>Макс. момент / распорка</span><b>{fmt(computed.res.maxBendingMomentKNMPerM, 1)} кН·м/м</b><small>{spScheme === 'single-strut' ? `Распорка: ${fmt(computed.res.strutReactionKNPerM, 1)} кН/м` : 'Консольная схема'}</small></div>
                <div className="metric-card"><span>Загрузка профиля Wx</span><b>{fmt(computed.res.profileUtilizationPct, 0)}%</b><small>Треб. Wx ≥ {fmt(computed.res.requiredSectionModulusCm3, 0)} см³</small></div>
                <div className="metric-card"><span>Приток воды и насосы</span><b>{computed.res.pumpsNeededCount} насос.</b><small>Приток {fmt(computed.res.totalWaterInflowM3PerHour, 1)} м³/ч · Зумпф {fmt(computed.res.recommendedSumpVolumeM3, 1)} м³</small></div>
              </div>
              <div className="structural-diagram-card" style={{ marginTop: 10 }}>
                <div className="structural-diagram-bar"><span>Эскиз шпунта H={spDepth} м · заделка {fmt(computed.res.minEmbedmentDepthM, 2)} м</span><span className={`status-pill ${computed.res.passesProfile ? 'verified' : 'warning'}`}>{computed.res.passesProfile ? 'Стойка проходит' : 'Увеличить Wx'}</span></div>
                <svg viewBox="0 0 360 155" className="structural-svg" style={{ maxHeight: 155 }}>
                  <rect x="20" y="20" width="135" height="65" fill="rgba(217,119,6,0.22)" />
                  <rect x="20" y="85" width="320" height="55" fill="rgba(217,119,6,0.14)" />
                  <line x1="20" y1="20" x2="155" y2="20" stroke="#facc15" strokeWidth={2} />
                  <line x1="155" y1="85" x2="340" y2="85" stroke="#38bdf8" strokeWidth={2} />
                  <rect x="152" y="16" width="8" height="118" fill="#94a3b8" stroke="#f8fafc" />
                  {spScheme === 'single-strut' && <line x1="160" y1="42" x2="290" y2="42" stroke="#ef4444" strokeWidth={4} />}
                  <text x="166" y="36" fill="#ef4444" fontSize="10.5">{spScheme === 'single-strut' ? `Распорка ${fmt(computed.res.strutReactionKNPerM, 1)} кН/м` : 'Консоль'}</text>
                  <text x="168" y="108" fill="#38bdf8" fontSize="10.5">Заделка t={fmt(computed.res.minEmbedmentDepthM, 2)} м</text>
                  <text x="270" y="78" fill="#38bdf8" fontSize="10.5">Водоотлив: {computed.res.pumpsNeededCount}×{spPumpCap} м³/ч</text>
                </svg>
              </div>
            </>
          )}

          {computed.kind === 'slope-stability' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Минимальный коэффициент устойчивости K_min</span><b>{fmt(computed.res.minStabilityFactor, 2)}</b><small>Норматив K_н = {fmt(computed.res.normativeFactor, 2)} · поверхностей {computed.res.circlesChecked}</small></div>
                <div className="metric-card"><span>Проверка устойчивости откоса</span><b>{computed.res.passesStability ? 'УСТОЙЧИВ' : 'НЕУСТОЙЧИВ'}</b><small>{computed.res.passesStability ? `Запас ${fmt((computed.res.minStabilityFactor / computed.res.normativeFactor - 1) * 100, 0)}%` : 'Выположите откос или усильте'}</small></div>
                <div className="metric-card"><span>Критическая поверхность скольжения</span><b>R = {fmt(computed.res.criticalRadiusM, 2)} м</b><small>Центр x = {fmt(computed.res.criticalCenterXM, 2)} м · y = {fmt(computed.res.criticalCenterYM, 2)} м</small></div>
                <div className="metric-card"><span>Допустимая крутизна откоса</span><b>{computed.res.allowableAngleDeg !== null ? `β ≤ ${computed.res.allowableAngleDeg}°` : '—'}</b><small>{computed.res.allowableSlopeRatioM !== null ? `Заложение m ≥ ${fmt(computed.res.allowableSlopeRatioM, 2)} · факт m = ${fmt(computed.res.actualSlopeRatioM, 2)} (${computed.res.steepnessPasses ? 'OK' : 'КРУЧЕ'})` : 'Посмотрите нагрузку на бровке'}</small></div>
                <div className="metric-card"><span>Выпор дна котлована</span><b>{computed.res.bottomHeaveFos !== null ? `K_вып = ${fmt(computed.res.bottomHeaveFos, 2)}` : 'Не требуется'}</b><small>{computed.res.bottomHeaveFos !== null ? `УГВ ${slGw} м · заделка шпунта ${slEmbed} м · ${computed.res.bottomHeavePasses ? 'OK' : 'ВЫПОР ДНА'}` : 'УГВ на уровне дна'}</small></div>
              </div>
            </>
          )}

          {computed.kind === 'stairs-ramps' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Ступени (подъём × проступь)</span><b>{computed.res.riserCount} × {fmt(computed.res.actualRiserHeightMm, 1)} мм</b><small>Проступь {computed.res.actualTreadWidthMm} мм · Угол {fmt(computed.res.slopeDegrees, 1)}°</small></div>
                <div className="metric-card"><span>Формула шага (2h + b)</span><b>{fmt(computed.res.blondelSumMm, 0)} мм</b><small>{computed.res.blondelComfortable ? 'Комфорт (600–640 мм)' : 'Вне коридора 600–640'}</small></div>
                <div className="metric-card"><span>Бетон и арматура марша</span><b>{fmt(computed.res.concreteVolumeM3, 2)} м³</b><small>Арматура ~{fmt(computed.res.estimatedRebarKg, 0)} кг · Дл. гор. {fmt(computed.res.horizontalRunM, 2)} м</small></div>
                <div className="metric-card"><span>Пандус (уклон {rmpSlope}%)</span><b>{fmt(computed.res.rampLengthM, 2)} м</b><small>Бетон {fmt(computed.res.rampConcreteVolumeM3, 2)} м³ ({computed.res.rampPassesSlope ? '≤ 8% норма' : 'круто!'})</small></div>
              </div>
              {computed.res.structure && (
                <div className="metric-grid" style={{ marginTop: 10 }}>
                  <div className="metric-card"><span>Плита марша: арматура Ø{stMainDia} шаг {stMainStep} мм</span><b>{fmt(computed.res.structure.flightProvidedAsMm2PerM, 0)} ≥ {fmt(computed.res.structure.flightRequiredAsMm2PerM, 0)} мм²/м</b><small>M = {fmt(computed.res.structure.flightMomentKNM, 1)} кН·м · h0 = {fmt(computed.res.structure.flightEffectiveDepthMm, 0)} мм · {computed.res.structure.flightRebarPasses ? 'OK' : 'НЕДОБОР АРМАТУРЫ'}</small></div>
                  <div className="metric-card"><span>Прогиб плиты марша</span><b>{fmt(computed.res.structure.flightDeflectionMm, 2)} мм</b><small>Предел L/200 = {fmt(computed.res.structure.flightDeflectionLimitMm, 1)} мм · {computed.res.structure.flightDeflectionPasses ? 'OK' : 'ПРЕВЫШЕНИЕ'}</small></div>
                  <div className="metric-card"><span>Косоур: {stStrBars}×Ø{stStrDia} в сечении {stStrB}×{stStrH} мм</span><b>{fmt(computed.res.structure.stringerProvidedAsMm2, 0)} ≥ {fmt(computed.res.structure.stringerRequiredAsMm2, 0)} мм²</b><small>M = {fmt(computed.res.structure.stringerMomentKNM, 1)} кН·м · f = {fmt(computed.res.structure.stringerDeflectionMm, 2)} / {fmt(computed.res.structure.stringerDeflectionLimitMm, 1)} мм · {computed.res.structure.stringerPasses ? 'OK' : 'НЕ ПРОХОДИТ'}</small></div>
                  <div className="metric-card"><span>Перемычка над проёмом {stOpeningW} м</span><b>{computed.res.structure.lintel.code} · {computed.res.structure.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b><small>M {fmt(computed.res.structure.lintelMomentUtilizationPct, 0)} % · Q {fmt(computed.res.structure.lintelShearUtilizationPct, 0)} % · опирание {fmt(computed.res.structure.bearingUtilizationPct, 0)} % (N_оп {fmt(computed.res.structure.bearingReactionKN, 1)} ≤ {fmt(computed.res.structure.bearingCapacityKN, 1)} кН)</small></div>
                </div>
              )}
              <div className="section-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="primary-button compact-button"
                  disabled={!projectId || sendingVor}
                  onClick={() =>
                    void sendVorItems([
                      { code: 'ЛМ-БЕТ', name: `Монолитный лестничный марш (${computed.res.riserCount} ступ., ΔH=${stFloorH} мм): бетон`, unitLabel: 'м³', qty: computed.res.concreteVolumeM3, note: `Угол ${computed.res.slopeDegrees.toFixed(1)}°, δ=${stSlabT} мм` },
                      { code: 'ЛМ-АРМ', name: 'Армирование лестничного марша (ориентир)', unitLabel: 'кг', qty: computed.res.estimatedRebarKg, note: `${stRebarRate} кг/м³` },
                    ])
                  }
                >
                  <Save size={14} /> {sendingVor ? 'Передача…' : 'Передать марш в ВОР / ПТО'}
                </button>
              </div>
            </>
          )}

          {computed.kind === 'pipe-insulation' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Точка росы воздуха</span><b>{fmt(computed.res.dewPointC, 1)} °C</b><small>При T={piAmbT} °C, φ={piAmbRh}%</small></div>
                <div className="metric-card"><span>Толщина изоляции (станд.)</span><b>{computed.res.recommendedStandardThicknessMm} мм</b><small>Расч. min {computed.res.minInsulationThicknessMm} мм · T_пов={fmt(computed.res.surfaceTempAtRecommendedC, 1)} °C</small></div>
                <div className="metric-card"><span>Заказ трубной изоляции</span><b>{fmt(computed.res.insulationOrderM, 1)} м</b><small>Лента ПВХ/клей: {computed.res.tapeRollsCount} рул.</small></div>
                <div className="metric-card"><span>Хомуты / фитинги</span><b>{computed.res.hangersCount} опор</b><small>Отводы/тройники: {computed.res.estimatedElbowsAndTeesCount} шт · {fmt(computed.res.heatGainOrLossWPerM, 1)} Вт/м</small></div>
              </div>
              <div className="section-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="primary-button compact-button"
                  disabled={!projectId || sendingVor}
                  onClick={() =>
                    void sendVorItems([
                      { code: 'ОВК-ИЗ', name: `Трубная теплоизоляция Ø${piDia} мм, толщ. ${computed.res.recommendedStandardThicknessMm} мм`, unitLabel: 'м', qty: computed.res.insulationOrderM, note: `Защита от конденсата (T_росы=${computed.res.dewPointC.toFixed(1)} °C)` },
                      { code: 'ОВК-ХМ', name: `Хомуты / опоры крепления трубы Ø${piDia} мм`, unitLabel: 'шт', qty: computed.res.hangersCount, note: `Шаг ${piHangerStep} м` },
                      { code: 'ОВК-ЛН', name: 'Лента ПВХ/армированная для стыков изоляции (рул. 15 м)', unitLabel: 'шт', qty: computed.res.tapeRollsCount, note: 'Герметизация стыков от пара' },
                    ])
                  }
                >
                  <Layers size={14} /> {sendingVor ? 'Передача…' : 'Передать изоляцию и опоры в ВОР / ПТО'}
                </button>
              </div>
            </>
          )}

          {computed.kind === 'metal-mass' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Общая масса партии</span><b>{fmt(computed.res.totalMassTons, 3)} т</b><small>{fmt(computed.res.totalMassKg, 1)} кг</small></div>
                <div className="metric-card"><span>Загрузка длинномера (20 т)</span><b>{fmt(computed.res.truck20tUtilizationPct, 1)}%</b><small>{Math.max(1, Math.ceil(computed.res.totalMassTons / 20))} рейс(а)</small></div>
                <div className="metric-card"><span>Площадь окраски АКЗ / ОГН</span><b>{fmt(computed.res.totalPaintAreaM2, 1)} м²</b><small>АКЗ: {fmt(computed.res.estimatedPaintCostRub, 0)} ₽</small></div>
                <div className="metric-card"><span>Ориентир стоимости (металл + АКЗ)</span><b>{fmt(computed.res.totalCostRub, 0)} ₽</b><small>Прокат: {fmt(computed.res.estimatedMetalCostRub, 0)} ₽</small></div>
              </div>
              <div className="section-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="secondary-button compact-button"
                  disabled={computed.res.items.length === 0}
                  onClick={() => {
                    const blob = buildXlsx([{
                      name: 'Спецификация металла',
                      colWidths: [34, 12, 12, 14, 16, 14],
                      rows: [
                        [{ value: 'СПЕЦИФИКАЦИЯ МЕТАЛЛОПРОКАТА И АРМАТУРЫ', style: 'banner' }, null, null, null, null, null],
                        [{ value: 'Наименование', style: 'header' }, { value: 'Кол-во', style: 'header' }, { value: 'Ед.', style: 'header' }, { value: 'Масса, кг', style: 'header' }, { value: 'Хлысты (шт × м)', style: 'header' }, { value: 'Окраска, м²', style: 'header' }],
                        ...computed.res.items.map(it => [it.name, Number(it.quantityOrLength.toFixed(2)), it.kind === 'sheet' || it.kind === 'mesh' ? 'м²' : 'м', Number(it.totalMassKg.toFixed(1)), it.stockBarsCount > 0 ? `${it.stockBarsCount} × ${it.barLengthM ?? 12}` : '—', Number(it.totalPaintAreaM2.toFixed(2))]),
                        ['ИТОГО', '', '', Number(computed.res.totalMassKg.toFixed(1)), `${fmt(computed.res.totalCostRub, 0)} ₽`, Number(computed.res.totalPaintAreaM2.toFixed(2))],
                      ],
                    }]);
                    void deliverExportFile(blob, 'Спецификация-металла.xlsx', false, 'Металлокалькулятор').then(() => onNotify('Ведомость металла Excel скачана.'));
                  }}
                >
                  <FileSpreadsheet size={14} /> Excel (.xlsx)
                </button>
                <button
                  type="button"
                  className="primary-button compact-button"
                  disabled={!projectId || sendingVor || computed.res.items.length === 0}
                  onClick={() =>
                    void sendVorItems(
                      computed.res.items.map(it => ({
                        code: 'МК-СПЕЦ',
                        name: it.name,
                        unitLabel: 'т',
                        qty: it.totalMassKg / 1000,
                        note: `Длина/площадь ${it.quantityOrLength} ${it.kind === 'sheet' || it.kind === 'mesh' ? 'м²' : 'м'}, хлыстов ${it.stockBarsCount}, окр. ${it.totalPaintAreaM2.toFixed(1)} м²`,
                      })),
                    )
                  }
                >
                  <Save size={14} /> {sendingVor ? 'Передача…' : 'Передать спецификацию металла (т) в ВОР / ПТО'}
                </button>
              </div>
            </>
          )}

          {computed.kind !== 'metal-mass' && (
            <>
              {stepsBlock(computed.res.steps)}
              {computed.res.warnings.length > 0 && (
                <div className="info-banner" style={{ marginTop: 10 }}>
                  {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}
              <div className="section-actions" style={{ marginTop: 12 }}>
                <button className="secondary-button" onClick={() => void exportCalc('docx', false)}><FileText size={15} /> Word (.docx)</button>
                <button className="secondary-button" onClick={() => void exportCalc('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
                <button className="secondary-button" onClick={() => void exportReport('docx')}><FileText size={15} /> Отчёт</button>
                <button className="secondary-button" onClick={() => void exportReport('pdf')}><FileText size={15} /> Отчёт PDF</button>
                <button className="secondary-button" onClick={() => void exportCalc('docx', true)}><Send size={15} /> На ноутбук</button>
                <button className="primary-button" disabled={saving || !projectId} onClick={() => void saveCalc()}>
                  <Save size={15} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
