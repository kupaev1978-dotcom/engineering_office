import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare, FileSpreadsheet, FileText, Flame, Home, PaintBucket, Plus, Printer, Save, Search, Send, Thermometer, Trash2, Wind, Zap,
} from 'lucide-react';
import {
  calculateElectricalLineModule,
  calculateFacadeModule,
  calculateFinishingModule,
  calculatePipeDuctModule,
  calculateRoofModule,
  calculateSp50_2024RequiredR,
  calculateThermalBridgesAndVor,
  calculateWallThermalSp50,
  deriveSp50MoistureClimateFromCity,
  determineThermalOperatingMode,
  QUALITY_CHECKLISTS,
  SP131_2025_CITIES,
  SP50_THERMAL_MATERIALS,
  THERMAL_MATERIAL_CATEGORY_LABELS,
  type MaterialHatchType,
  type SlabJointThermoOption,
  type Sp50MoistureClimate,
  type ThermalBuildingCategory,
  type ThermalEnclosureType,
  type ThermalHumidityZone,
  type ThermalMaterialCategory,
  type WallThermalLayer,
} from '../../core/field/buildingModules';
import {
  HEATER_PRESETS,
  calculateRoomHeatLossAndRadiators,
  type HeaterKind,
} from '../../core/field/heatLossRadiators';
import {
  balanceVentilationBranches,
  calculateNaturalDraft,
  calculateVentilationAirExchange,
} from '../../core/field/ventilation';
import {
  FIRE_BUILDING_KIND_LABELS,
  WATER_INLET_MIN_DIAMETER_MM,
  WATER_MAX_VELOCITY_MS,
  balanceWaterRisers,
  calculateFireWaterSupply,
  calculateWaterSupplyAndInlet,
  suggestFireJets,
  type FireBuildingKind,
} from '../../core/field/waterSupply';
import type { WorkVolumeItem } from '../../core/pto/model';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { SP_EXAMPLES, type SpExampleId } from '../../core/calculations/spExamples';
import { SpExampleCard } from '../shared/SpExampleCard';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { CityClimatePicker } from '../shared/CityClimatePicker';
import { CITY_CLIMATE_WITH_SP131 } from '../../core/norms/cityClimate';

const escPrintHtml = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const THERMAL_ZONE_GROUP_ORDER: readonly { zone: ThermalHumidityZone; label: string }[] = [
  { zone: 'dry', label: 'Сухая зона влажности (3)' },
  { zone: 'normal', label: 'Нормальная зона влажности (2)' },
  { zone: 'wet', label: 'Влажная зона влажности (1)' },
];

const THERMAL_MATERIAL_CATEGORY_ORDER: readonly ThermalMaterialCategory[] = [
  'insulation',
  'concrete',
  'masonry',
  'plaster',
  'wood',
  'membrane',
];

type SubMod = 'thermal-sp50' | 'roof' | 'facade' | 'finish' | 'mep' | 'electric' | 'heat-loss' | 'ventilation' | 'water-supply' | 'checklist';
const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

const THERMAL_EXAMPLE_LAYERS: WallThermalLayer[] = [
  { name: 'Штукатурка 20 мм', thicknessMm: 20, lambdaWMK: 0.81, muMgMhPa: 0.12, densityKgM3: 1600, deltaWMaxPct: 2, hatch: 'plaster' },
  { name: 'Газобетон D500 300 мм', thicknessMm: 300, lambdaWMK: 0.162, muMgMhPa: 0.11, densityKgM3: 500, deltaWMaxPct: 6, hatch: 'aerated' },
  { name: 'Минвата 100 мм', thicknessMm: 100, lambdaWMK: 0.044, muMgMhPa: 0.32, densityKgM3: 100, deltaWMaxPct: 3, hatch: 'insulation' },
];

interface HeatLossRoomRow {
  id: string;
  name: string;
  indoorTempC: string;
  volumeM3: string;
  wallAreaM2: string;
  windowAreaM2: string;
  roofAreaM2: string;
  infiltrationAch: string;
  ventilationAch: string;
}

const DEFAULT_HEAT_LOSS_ROOMS: HeatLossRoomRow[] = [
  { id: 'hl-101', name: '101 · Кабинет', indoorTempC: '20', volumeM3: '48', wallAreaM2: '14', windowAreaM2: '3.2', roofAreaM2: '24', infiltrationAch: '0.3', ventilationAch: '1' },
  { id: 'hl-102', name: '102 · Коридор', indoorTempC: '18', volumeM3: '30', wallAreaM2: '8', windowAreaM2: '1.5', roofAreaM2: '12', infiltrationAch: '0.3', ventilationAch: '0.5' },
  { id: 'hl-201', name: '201 · Зал заседаний', indoorTempC: '20', volumeM3: '120', wallAreaM2: '36', windowAreaM2: '9', roofAreaM2: '60', infiltrationAch: '0.3', ventilationAch: '1.5' },
];

interface VentilationRoomRow {
  id: string;
  name: string;
  volumeM3: string;
  supplyAch: string;
  exhaustAch: string;
  heatGainW: string;
  ductLengthM: string;
}

const DEFAULT_VENTILATION_ROOMS: VentilationRoomRow[] = [
  { id: 'vn-101', name: '101 · Кабинет', volumeM3: '48', supplyAch: '3', exhaustAch: '3', heatGainW: '300', ductLengthM: '12' },
  { id: 'vn-102', name: '102 · Коридор', volumeM3: '30', supplyAch: '2', exhaustAch: '3', heatGainW: '150', ductLengthM: '8' },
  { id: 'vn-201', name: '201 · Зал заседаний', volumeM3: '120', supplyAch: '3', exhaustAch: '3.2', heatGainW: '1800', ductLengthM: '16' },
];

interface VentBranchRow {
  id: string;
  name: string;
  flowM3PerHour: string;
  diameterMm: string;
  lengthM: string;
  localLossCoeff: string;
}

const DEFAULT_VENT_BRANCHES: VentBranchRow[] = [
  { id: 'vb-1', name: 'Ветвь 1 (ближняя)', flowM3PerHour: '600', diameterMm: '200', lengthM: '8', localLossCoeff: '2' },
  { id: 'vb-2', name: 'Ветвь 2 (удалённая)', flowM3PerHour: '450', diameterMm: '160', lengthM: '16', localLossCoeff: '3' },
];

interface WaterRiserRow {
  id: string;
  name: string;
  flowLPerSec: string;
  diameterMm: string;
  lengthM: string;
  localLossCoeff: string;
}

const DEFAULT_WATER_RISERS: WaterRiserRow[] = [
  { id: 'wr-1', name: 'Стояк В1-1', flowLPerSec: '1.6', diameterMm: '32', lengthM: '18', localLossCoeff: '3' },
  { id: 'wr-2', name: 'Стояк В1-2', flowLPerSec: '1.6', diameterMm: '25', lengthM: '30', localLossCoeff: '4' },
];

const LAYER_COLORS: Record<MaterialHatchType, { fill: string; patId: string; legend: string }> = {
  plaster: { fill: '#cbd5e1', patId: 'pat-plaster', legend: 'Штукатурка / стяжка / ГКЛ' },
  aerated: { fill: '#e2e8f0', patId: 'pat-aerated', legend: 'Ячеистый бетон (газобетон)' },
  brick: { fill: '#fca5a5', patId: 'pat-brick', legend: 'Кирпичная кладка' },
  concrete: { fill: '#94a3b8', patId: 'pat-concrete', legend: 'Железобетон' },
  insulation: { fill: '#fde68a', patId: 'pat-insulation', legend: 'Теплоизоляция (минвата / ППС / ЭППС)' },
  wood: { fill: '#fdba74', patId: 'pat-wood', legend: 'Древесина' },
  membrane: { fill: '#334155', patId: 'pat-membrane', legend: 'Паро-/гидроизоляция' },
  air: { fill: '#f8fafc', patId: 'pat-air', legend: 'Воздушная прослойка' },
};

function wrapLayerLegendLines(
  items: readonly { name: string; thicknessMm: number; lambdaWMK: number; mu: number }[],
  prefix: string,
  maxChars = 94,
): string[] {
  const parts = items.map((l, i) => `${i + 1}) ${l.name} — ${l.thicknessMm} мм (λ=${l.lambdaWMK}, μ=${l.mu})`);
  const lines: string[] = [];
  let current = prefix;
  for (let i = 0; i < parts.length; i += 1) {
    const sep = current === prefix ? '' : ' · ';
    const candidate = `${current}${sep}${parts[i]}`;
    if (candidate.length > maxChars && current !== prefix) {
      lines.push(current);
      current = parts[i];
    } else {
      current = candidate;
    }
  }
  if (current.trim().length > 0) lines.push(current);
  return lines;
}

async function renderSvgToPngBytes(svgEl: SVGSVGElement | null): Promise<Uint8Array | null> {
  if (!svgEl || typeof document === 'undefined' || typeof XMLSerializer === 'undefined') return null;
  try {
    const rawXml = new XMLSerializer().serializeToString(svgEl).replace(/currentColor/g, '#0f172a');
    const vb = svgEl.viewBox?.baseVal;
    const vbW = vb && vb.width > 0 ? vb.width : 900;
    const vbH = vb && vb.height > 0 ? vb.height : 520;
    const url = URL.createObjectURL(new Blob([rawXml], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('svg-img-error'));
        el.src = url;
      });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vbW * 2);
      canvas.height = Math.round(vbH * 2);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return null;
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/**
 * Числовое поле для таблицы слоёв: хранит черновик строки, чтобы можно было
 * стереть значение и набрать новое. Применяется по Enter или при уходе с поля;
 * некорректный/пустой ввод возвращает предыдущее значение.
 */
function LayerNumberField({
  value, label, width, step, onCommit,
}: {
  value: number;
  label: string;
  width: number;
  step?: number;
  onCommit: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => { setDraft(String(value)); }, [value]);
  const commit = () => {
    const parsed = Number(draft.replace(',', '.').trim());
    if (Number.isFinite(parsed) && parsed > 0) onCommit(parsed);
    else setDraft(String(value));
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      title={step ? `Шаг: ${step}` : undefined}
      style={{ width }}
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}

export function BuildingModulesWorkspace({
  projectId,
  elementId,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sub, setSub] = useState<SubMod>('thermal-sp50');
  const [saving, setSaving] = useState(false);
  const [appliedExampleId, setAppliedExampleId] = useState<SpExampleId | null>(null);
  const thermalSvgRef = useRef<SVGSVGElement | null>(null);

  // SP 50.13330.2024 + SP 131.13330.2025 Thermal state
  const initCity = SP131_2025_CITIES[0]; // Москва (СП 131.13330.2025)
  const initMoisture = deriveSp50MoistureClimateFromCity(initCity);
  const [cityId, setCityId] = useState<string>(initCity.id);
  const [cityQuery, setCityQuery] = useState('');
  const [baseClimateCityId, setBaseClimateCityId] = useState<string>(initCity.id);
  const [enclosureType, setEnclosureType] = useState<ThermalEnclosureType>('wall');
  const [buildingCategory, setBuildingCategory] = useState<ThermalBuildingCategory>('cat1-residential');
  const [humidityZone, setHumidityZone] = useState<ThermalHumidityZone>(initCity.humidityZone);
  // По умолчанию параметры Б (в запас по прим. к табл. 2 СП 50.13330.2024), с возможностью ручного переключения на Авто / А
  const [condModeOverride, setCondModeOverride] = useState<'auto' | 'A' | 'B'>('B');

  const [materialSearchOpen, setMaterialSearchOpen] = useState(false);
  const [materialQuery, setMaterialQuery] = useState('');
  const [materialCatFilter, setMaterialCatFilter] = useState<'all' | ThermalMaterialCategory>('all');
  const [targetLayerIdx, setTargetLayerIdx] = useState<number>(1);
  const [showSection8Climate, setShowSection8Climate] = useState(false);

  // Thermal bridges, thermo-breaks, and VOR export
  const [showBridgesVor, setShowBridgesVor] = useState(true);
  const [vorAreaM2, setVorAreaM2] = useState('240');
  const [slabJointM, setSlabJointM] = useState('42');
  const [slabJointOpt, setSlabJointOpt] = useState<SlabJointThermoOption>('perforated-thermo');
  const [concBridgePct, setConcBridgePct] = useState('25');
  const [tbDepthMm, setTbDepthMm] = useState('120');
  const [slabThkMm, setSlabThkMm] = useState('200');
  const [winRevealM, setWinRevealM] = useState('36');
  const [customPsi, setCustomPsi] = useState('0.22');
  const [sendingVor, setSendingVor] = useState(false);

  const [tIn, setTIn] = useState('20');
  const [rhIn, setRhIn] = useState('55');
  const [tOut, setTOut] = useState(String(initCity.t5_092C));
  const [rhOut, setRhOut] = useState(String(initCity.phiColdMonthPct));
  const [tOt, setTOt] = useState(String(initCity.tOt8C));
  const [zOt, setZOt] = useState(String(initCity.zOt8Days));
  const [mpManual, setMpManual] = useState('1.0');
  const [rHomog, setRHomog] = useState('1.0');
  const [alphaIn, setAlphaIn] = useState('8.7');
  const [alphaOut, setAlphaOut] = useState('23');
  const [rReqManual, setRReqManual] = useState('');

  // Ручные поля климата для раздела 8 (синхронизируются с выбранным городом)
  const [z0Manual, setZ0Manual] = useState(String(initMoisture.z0Days));
  const [tNegManual, setTNegManual] = useState(initMoisture.tNegAvgC.toFixed(1));
  const [eNegManual, setENegManual] = useState(String(Math.round(initMoisture.eNegAvgPa)));
  const [eYearManual, setEYearManual] = useState(String(Math.round(initMoisture.eYearAvgPa)));

  const [layers, setLayers] = useState<WallThermalLayer[]>([
    { name: 'Штукатурка известково-песчаная (Прил. М.1, поз. 220)', thicknessMm: 20, lambdaWMK: 0.81, muMgMhPa: 0.12, densityKgM3: 1600, deltaWMaxPct: 2.0, hatch: 'plaster', materialId: 'plaster-lime' },
    { name: 'Газобетон автоклавный D500 (Прил. М.1, поз. 192)', thicknessMm: 300, lambdaWMK: 0.162, muMgMhPa: 0.11, densityKgM3: 500, deltaWMaxPct: 6.0, hatch: 'aerated', materialId: 'aerated-d500' },
    { name: 'Минвата каменная фасадная ρ=80–125 (Прил. М.1, поз. 25)', thicknessMm: 100, lambdaWMK: 0.044, muMgMhPa: 0.32, densityKgM3: 100, deltaWMaxPct: 3.0, hatch: 'insulation', materialId: 'mineral-wool-facade' },
  ]);

  const opMode = useMemo(() => {
    const auto = determineThermalOperatingMode(parseNum(tIn) || 20, parseNum(rhIn) || 55, humidityZone);
    return {
      ...auto,
      effectiveCondition: condModeOverride === 'auto' ? auto.operatingCondition : condModeOverride,
    };
  }, [tIn, rhIn, humidityZone, condModeOverride]);

  const filteredCities = useMemo(() => {
    const q = cityQuery.trim().toLowerCase();
    if (!q) return SP131_2025_CITIES;
    return SP131_2025_CITIES.filter(c =>
      c.name.toLowerCase().includes(q) || (c.region && c.region.toLowerCase().includes(q)),
    );
  }, [cityQuery]);

  const filteredMaterials = useMemo(() => {
    const q = materialQuery.trim().toLowerCase();
    return SP50_THERMAL_MATERIALS.filter(m => {
      if (materialCatFilter !== 'all' && m.category !== materialCatFilter) return false;
      if (!q) return true;
      const catLabel = THERMAL_MATERIAL_CATEGORY_LABELS[m.category].toLowerCase();
      return m.name.toLowerCase().includes(q) || catLabel.includes(q);
    });
  }, [materialQuery, materialCatFilter]);

  const selectedCityObj = useMemo(
    () => (cityId === 'custom' ? undefined : SP131_2025_CITIES.find(c => c.id === cityId)),
    [cityId],
  );

  const sp50Req = useMemo(() => {
    return calculateSp50_2024RequiredR({
      buildingCategory,
      enclosureType,
      tempInsideC: parseNum(tIn) || 20,
      tOtC: parseNum(tOt) || -1.7,
      zOtDays: Math.max(1, parseNum(zOt) || 202),
      mpFactor: parseNum(mpManual) || 1.0,
    });
  }, [buildingCategory, enclosureType, tIn, tOt, zOt, mpManual]);

  const effectiveRReq = rReqManual.trim() ? Math.max(0.1, parseNum(rReqManual) || sp50Req.rNormRequired) : sp50Req.rNormRequired;

  const activeMoistureClimate = useMemo<Sp50MoistureClimate>(() => {
    const baseCity = SP131_2025_CITIES.find(c => c.id === (cityId === 'custom' ? baseClimateCityId : cityId)) ?? SP131_2025_CITIES[0];
    const base = deriveSp50MoistureClimateFromCity(baseCity);
    const parsedZ0 = parseNum(z0Manual);
    const parsedTNeg = parseNum(tNegManual);
    const parsedENeg = parseNum(eNegManual);
    const parsedEYear = parseNum(eYearManual);
    return {
      ...base,
      z0Days: Number.isFinite(parsedZ0) && parsedZ0 >= 0 ? parsedZ0 : base.z0Days,
      tNegAvgC: Number.isFinite(parsedTNeg) ? parsedTNeg : base.tNegAvgC,
      eNegAvgPa: Number.isFinite(parsedENeg) && parsedENeg >= 0 ? parsedENeg : base.eNegAvgPa,
      eYearAvgPa: Number.isFinite(parsedEYear) && parsedEYear >= 0 ? parsedEYear : base.eYearAvgPa,
    };
  }, [cityId, baseClimateCityId, z0Manual, tNegManual, eNegManual, eYearManual]);

  const handleCitySelect = (nextCityId: string) => {
    setCityId(nextCityId);
    if (nextCityId === 'custom') return;
    const c = SP131_2025_CITIES.find(item => item.id === nextCityId);
    if (!c) return;
    setBaseClimateCityId(c.id);
    setTOut(String(c.t5_092C));
    setRhOut(String(c.phiColdMonthPct));
    setHumidityZone(c.humidityZone);
    if (buildingCategory === 'cat1-social10') {
      setTOt(String(c.tOt10C));
      setZOt(String(c.zOt10Days));
    } else {
      setTOt(String(c.tOt8C));
      setZOt(String(c.zOt8Days));
    }
    const mc = deriveSp50MoistureClimateFromCity(c);
    setZ0Manual(String(mc.z0Days));
    setTNegManual(mc.tNegAvgC.toFixed(1));
    setENegManual(String(Math.round(mc.eNegAvgPa)));
    setEYearManual(String(Math.round(mc.eYearAvgPa)));
  };

  const handleCategoryChange = (nextCat: ThermalBuildingCategory) => {
    setBuildingCategory(nextCat);
    const c = SP131_2025_CITIES.find(item => item.id === cityId);
    if (!c) return;
    if (nextCat === 'cat1-social10') {
      setTOt(String(c.tOt10C));
      setZOt(String(c.zOt10Days));
    } else {
      setTOt(String(c.tOt8C));
      setZOt(String(c.zOt8Days));
    }
  };

  const handleEnclosureChange = (nextEnc: ThermalEnclosureType) => {
    setEnclosureType(nextEnc);
    if (nextEnc === 'slab-basement') setAlphaOut('6');
    else if (nextEnc === 'slab-attic') setAlphaOut('12');
    else setAlphaOut('23');
  };

  const applyMaterialToLayer = (idx: number, matId: string) => {
    if (!matId) return;
    const mat = SP50_THERMAL_MATERIALS.find(m => m.id === matId);
    if (!mat) return;
    const condLambda = opMode.effectiveCondition === 'A' ? mat.lambdaA : mat.lambdaB;
    setLayers(old => old.map((l, i) => (i === idx ? {
      ...l,
      materialId: mat.id,
      name: mat.name,
      lambdaWMK: condLambda,
      muMgMhPa: mat.muMgMhPa,
      densityKgM3: mat.densityKgM3,
      deltaWMaxPct: mat.deltaWMaxPct,
      vaporResistanceRvp: mat.vaporResistanceRvp,
      hatch: mat.hatch,
      thicknessMm: mat.defaultThicknessMm,
    } : l)));
  };

  const syncLambdasToCondition = (targetCond: 'A' | 'B' = opMode.effectiveCondition, onlyUntouched = false) => {
    setLayers(old => old.map(l => {
      if (!l.materialId) return l;
      const mat = SP50_THERMAL_MATERIALS.find(m => m.id === l.materialId);
      if (!mat) return l;
      if (onlyUntouched) {
        const matchesCatalog = Math.abs(l.lambdaWMK - mat.lambdaA) < 1e-4 || Math.abs(l.lambdaWMK - mat.lambdaB) < 1e-4;
        if (!matchesCatalog) return l;
      }
      return {
        ...l,
        lambdaWMK: targetCond === 'A' ? mat.lambdaA : mat.lambdaB,
        muMgMhPa: mat.muMgMhPa,
        densityKgM3: mat.densityKgM3,
        deltaWMaxPct: mat.deltaWMaxPct,
        vaporResistanceRvp: mat.vaporResistanceRvp,
      };
    }));
  };

  const handleCondModeChange = (nextOverride: 'auto' | 'A' | 'B') => {
    setCondModeOverride(nextOverride);
    const auto = determineThermalOperatingMode(parseNum(tIn) || 20, parseNum(rhIn) || 55, humidityZone);
    const nextEff = nextOverride === 'auto' ? auto.operatingCondition : nextOverride;
    syncLambdasToCondition(nextEff, true);
  };

  const addLayerFromMaterial = (matId: string) => {
    const mat = SP50_THERMAL_MATERIALS.find(m => m.id === matId);
    if (!mat) return;
    const condLambda = opMode.effectiveCondition === 'A' ? mat.lambdaA : mat.lambdaB;
    setLayers(old => [...old, {
      materialId: mat.id,
      name: mat.name,
      thicknessMm: mat.defaultThicknessMm,
      lambdaWMK: condLambda,
      muMgMhPa: mat.muMgMhPa,
      densityKgM3: mat.densityKgM3,
      deltaWMaxPct: mat.deltaWMaxPct,
      vaporResistanceRvp: mat.vaporResistanceRvp,
      hatch: mat.hatch,
    }]);
  };

  // Автосинхронизация λ/μ каталожных слоёв при смене условий эксплуатации (А/Б)
  useEffect(() => {
    setLayers(old => old.map(l => {
      if (!l.materialId) return l;
      const mat = SP50_THERMAL_MATERIALS.find(m => m.id === l.materialId);
      if (!mat) return l;
      // Обновляем только если λ ещё совпадает с каталожным значением (не тронуто вручную)
      const matchesCatalog = Math.abs(l.lambdaWMK - mat.lambdaA) < 1e-4 || Math.abs(l.lambdaWMK - mat.lambdaB) < 1e-4;
      if (!matchesCatalog) return l;
      return {
        ...l,
        lambdaWMK: opMode.effectiveCondition === 'A' ? mat.lambdaA : mat.lambdaB,
        muMgMhPa: mat.muMgMhPa,
      };
    }));
  }, [opMode.effectiveCondition]);

  const printThermalPdf = () => {
    if (!computed.ok || computed.kind !== 'thermal-sp50') return;
    const w = window.open('', '_blank', 'width=960,height=780');
    if (!w) { onNotify('Разрешите всплывающие окна для формирования PDF/печати.'); return; }
    const res = computed.res;
    const cityLabel = selectedCityObj ? `${selectedCityObj.name}${selectedCityObj.region ? ` (${selectedCityObj.region})` : ''}` : 'Ручной ввод климата';
    const rawSvg = thermalSvgRef.current ? new XMLSerializer().serializeToString(thermalSvgRef.current) : '';
    const svgClean = rawSvg
      .replace(/class="[^"]*"/g, '')
      .replace(/style="[^"]*"/g, 'style="width:100%;height:auto;max-height:105mm;background:#fff"')
      .replace(/currentColor/g, '#0f172a');
    const s8 = res.moistureSection8;
    const s8Line = s8
      ? (s8.applicable
          ? `Плоскость макс. увлажнения: ${s8.planeDescription}; Rп = ${s8.rVaporToPlane.toFixed(2)} ${s8.passesMoistureProtection ? '≥' : '<'} Rп^тр = ${Number.isFinite(s8.rPRequired) ? s8.rPRequired.toFixed(2) : '∞'} (Rп1^тр=${Number.isFinite(s8.rP1Required) ? s8.rP1Required.toFixed(2) : '∞'}, Rп2^тр=${Number.isFinite(s8.rP2Required) ? s8.rP2Required.toFixed(2) : '∞'})`
          : (s8.reasonIfNotApplicable ?? 'Не применимо'))
      : '—';
    const layerRows = res.layerBreakdown.map((l, i) => `<tr><td>${i + 1}</td><td>${escPrintHtml(l.name)}</td><td>${l.thicknessMm}</td><td>${l.lambdaWMK}</td><td>${l.mu}</td><td>${l.rLayer.toFixed(3)}</td><td>${l.rVapor.toFixed(3)}</td></tr>`).join('');
    const stepRows = res.steps.map(s => `<tr><td>${escPrintHtml(s.stepTitle)}</td><td><code>${escPrintHtml(s.formula)}</code></td><td><b>${escPrintHtml(s.result)}</b></td><td>${escPrintHtml(s.clauseRef ?? '—')}</td></tr>`).join('');
    const fontOrigin = window.location.origin;
    w.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>ТеплоРасчёт СП 50.13330.2024 — ${escPrintHtml(cityLabel)}</title><style>
      @font-face{font-family:"EOP Sans";src:url("${fontOrigin}/fonts/LiberationSans-Regular.ttf") format("truetype");font-weight:400}
      @font-face{font-family:"EOP Sans";src:url("${fontOrigin}/fonts/LiberationSans-Bold.ttf") format("truetype");font-weight:700}
      @page{size:A4;margin:12mm}
      body{font-family:"EOP Sans",Arial,sans-serif;font-size:9.5pt;line-height:1.35;color:#0f172a;margin:0}
      h1{font-size:13pt;margin:0 0 4px}
      .sub{font-size:8.5pt;color:#475569;margin-bottom:10px}
      .kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px}
      .kpi div{border:1px solid #cbd5e1;border-radius:6px;padding:6px 8px;background:#f8fafc}
      .kpi b{display:block;font-size:11pt;margin:2px 0}
      .kpi small{font-size:7.5pt;color:#475569}
      table{width:100%;border-collapse:collapse;margin:8px 0 10px;font-size:8.5pt}
      th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left;vertical-align:top}
      th{background:#f1f5f9;font-weight:700}
      code{font-family:monospace;font-size:8pt}
      .svg-box{border:1px solid #cbd5e1;border-radius:6px;padding:6px;margin:8px 0;text-align:center}
      .note{font-size:8pt;color:#475569;border-left:3px solid #0284c7;padding-left:8px;margin-top:8px}
    </style></head><body>
      <h1>Теплотехнический расчёт ограждающей конструкции (СП 50.13330.2024, СП 131.13330.2025)</h1>
      <div class="sub">Пункт: ${escPrintHtml(cityLabel)} · Условия эксплуатации: ${escPrintHtml(opMode.effectiveCondition)} (${condModeOverride === 'B' ? 'по умолчанию в запас' : condModeOverride === 'A' ? 'ручной А' : 'авто'}) · ГСОП = ${sp50Req.gsop} °C·сут · t_в=${escPrintHtml(tIn)}°C / φ_в=${escPrintHtml(rhIn)}% · t5=${escPrintHtml(tOut)}°C · Дата: ${new Date().toLocaleString('ru-RU')}</div>
      <div class="kpi">
        <div><small>Требуемое R_норм</small><b>${effectiveRReq.toFixed(2)} м²·°C/Вт</b><small>R_тр=${sp50Req.rBaseRequired} × m_p=${sp50Req.mpFactorApplied}</small></div>
        <div><small>Приведённое R0</small><b>${res.rTotal.toFixed(2)} м²·°C/Вт</b><small>${res.passesR ? 'Соответствует нормам' : 'Ниже нормы'}</small></div>
        <div><small>Внутр. поверхность τ_в</small><b>${res.tempInnerSurfaceC.toFixed(1)} °C</b><small>Точка росы t_р = ${res.dewPointC.toFixed(1)} °C</small></div>
        <div><small>Влагозащита (Разд. 8)</small><b>${s8?.applicable ? (s8.passesMoistureProtection ? 'Обеспечена' : 'Не обеспечена') : 'z0 = 0'}</b><small>${s8?.applicable ? `Rп=${s8.rVaporToPlane.toFixed(2)} / тр.=${Number.isFinite(s8.rPRequired) ? s8.rPRequired.toFixed(2) : '∞'}` : 'Без влагонакопления'}</small></div>
      </div>
      ${svgClean ? `<div class="svg-box">${svgClean}</div>` : ''}
      <table><thead><tr><th>№</th><th>Материал слоя (справочно из Прил. М.1/Ж)</th><th>δ, мм</th><th>λ, Вт/(м·°C)</th><th>μ, мг/(м·ч·Па)</th><th>R_i</th><th>R_п,i</th></tr></thead><tbody>${layerRows}</tbody></table>
      <div style="font-size:8.5pt;margin-bottom:6px"><b>Раздел 8 СП 50.13330.2024:</b> ${escPrintHtml(s8Line)}</div>
      <table><thead><tr><th>Этап расчёта</th><th>Формула</th><th>Результат</th><th>Пункт норм</th></tr></thead><tbody>${stepRows}</tbody></table>
      <div class="note">Справочные показатели городов и материалов должны быть сверены инженером с проектной документацией и действующими редакциями СП перед выпуском рабочей документации.</div>
      <script>window.onload=()=>setTimeout(()=>window.print(),150)<\/script>
    </body></html>`);
    w.document.close();
  };

  // Roof / Facade / Finish / MEP / Electric / Checklists
  const [rWidth, setRWidth] = useState('10'), [rLen, setRLen] = useState('14'), [rPitch, setRPitch] = useState('25'), [rEave, setREave] = useState('0.6'), [rStep, setRStep] = useState('0.6'), [rPurlin, setRPurlin] = useState('0.35');
  const [fGross, setFGross] = useState('320'), [fOpen, setFOpen] = useState('48'), [fThick, setFThick] = useState('120');
  const [finArea, setFinArea] = useState('85'), [tileW, setTileW] = useState('600'), [tileH, setTileH] = useState('600'), [finWaste, setFinWaste] = useState('10');
  const [mMedium, setMMedium] = useState<'water' | 'air'>('water'), [mFlow, setMFlow] = useState('3.6'), [mDia, setMDia] = useState('32');
  const [elP, setElP] = useState('15'), [elPhases, setElPhases] = useState<1 | 3>(3), [elLen, setElLen] = useState('45'), [elS, setElS] = useState('6'), [elCond, setElCond] = useState<'copper' | 'aluminum'>('copper');
  const [chkId, setChkId] = useState(QUALITY_CHECKLISTS[0].id);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});

  // 8. Теплопотери помещений и подбор отопительных приборов
  const [hlCityId, setHlCityId] = useState('');
  const [hlTout, setHlTout] = useState('-25');
  const [hlRwall, setHlRwall] = useState('3.2');
  const [hlRwin, setHlRwin] = useState('0.56');
  const [hlRroof, setHlRroof] = useState('4.6');
  const [hlSupply, setHlSupply] = useState('95');
  const [hlReturn, setHlReturn] = useState('85');
  const [hlReserve, setHlReserve] = useState('15');
  const [hlHeater, setHlHeater] = useState<HeaterKind>('bi-metal');
  const [hlRooms, setHlRooms] = useState<HeatLossRoomRow[]>(DEFAULT_HEAT_LOSS_ROOMS);
  const patchHlRoom = (id: string, patch: Partial<HeatLossRoomRow>) =>
    setHlRooms(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addHlRoom = () =>
    setHlRooms(rows => [...rows, {
      id: crypto.randomUUID(), name: 'Новое помещение', indoorTempC: '20', volumeM3: '40',
      wallAreaM2: '12', windowAreaM2: '3', roofAreaM2: '20', infiltrationAch: '0.3', ventilationAch: '1',
    }]);
  const removeHlRoom = (id: string) => setHlRooms(rows => rows.filter(r => r.id !== id));

  // 9. Воздухообмен и подбор вентиляции
  const [vnSupplyT, setVnSupplyT] = useState('18');
  const [vnExtractT, setVnExtractT] = useState('26');
  const [vnMaxV, setVnMaxV] = useState('4');
  const [vnZeta, setVnZeta] = useState('2');
  const [vnRooms, setVnRooms] = useState<VentilationRoomRow[]>(DEFAULT_VENTILATION_ROOMS);
  const patchVnRoom = (id: string, patch: Partial<VentilationRoomRow>) =>
    setVnRooms(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addVnRoom = () =>
    setVnRooms(rows => [...rows, {
      id: crypto.randomUUID(), name: 'Новое помещение', volumeM3: '40', supplyAch: '3', exhaustAch: '3', heatGainW: '500', ductLengthM: '10',
    }]);
  const removeVnRoom = (id: string) => setVnRooms(rows => rows.filter(r => r.id !== id));
  const [vnMode, setVnMode] = useState<'exchange' | 'natural-draft' | 'branch-balance'>('exchange');
  const [ndHeight, setNdHeight] = useState('6');
  const [ndIn, setNdIn] = useState('18');
  const [ndOut, setNdOut] = useState('-15');
  const [ndArea, setNdArea] = useState('0.5');
  const [ndMu, setNdMu] = useState('0.65');
  const [ndReqFlow, setNdReqFlow] = useState('1200');
  const [ndLoss, setNdLoss] = useState('2');
  const [vnBranches, setVnBranches] = useState<VentBranchRow[]>(DEFAULT_VENT_BRANCHES);
  const patchVnBranch = (id: string, patch: Partial<VentBranchRow>) =>
    setVnBranches(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addVnBranch = () => setVnBranches(rows => [...rows, {
    id: crypto.randomUUID(), name: `Ветвь ${rows.length + 1}`, flowM3PerHour: '400', diameterMm: '160', lengthM: '10', localLossCoeff: '2',
  }]);
  const removeVnBranch = (id: string) => setVnBranches(rows => rows.filter(r => r.id !== id));

  // 10. Внутреннее водоснабжение, водоотведение и подбор ввода
  const [wsFixtures, setWsFixtures] = useState('36');
  const [wsConsumers, setWsConsumers] = useState('40');
  const [wsHourly, setWsHourly] = useState('5.6');
  const [wsFixtureFlow, setWsFixtureFlow] = useState('0.2');
  const [wsGeomHead, setWsGeomHead] = useState('12');
  const [wsFreeHead, setWsFreeHead] = useState('3');
  const [wsInletLen, setWsInletLen] = useState('25');
  const [wsNetLen, setWsNetLen] = useState('30');
  const [wsOtherWaste, setWsOtherWaste] = useState('0');
  const [wsGuarHead, setWsGuarHead] = useState('25');
  const [wsMode, setWsMode] = useState<'inlet' | 'riser-balance' | 'fire-water'>('inlet');
  const [wsRisers, setWsRisers] = useState<WaterRiserRow[]>(DEFAULT_WATER_RISERS);
  const patchWsRiser = (id: string, patch: Partial<WaterRiserRow>) =>
    setWsRisers(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addWsRiser = () => setWsRisers(rows => [...rows, {
    id: crypto.randomUUID(), name: `Стояк В1-${rows.length + 1}`, flowLPerSec: '1.2', diameterMm: '25', lengthM: '20', localLossCoeff: '3',
  }]);
  const removeWsRiser = (id: string) => setWsRisers(rows => rows.filter(r => r.id !== id));
  const [fwKind, setFwKind] = useState<FireBuildingKind>('public');
  const [fwVolume, setFwVolume] = useState('12000');
  const [fwJets, setFwJets] = useState('');
  const [fwJetFlow, setFwJetFlow] = useState('');
  const [fwDia, setFwDia] = useState('');
  const [fwRiserH, setFwRiserH] = useState('18');
  const [fwHorizL, setFwHorizL] = useState('12');
  const [fwHoseLen, setFwHoseLen] = useState('20');
  const [fwHoseDia, setFwHoseDia] = useState('51');
  const [fwFreeHead, setFwFreeHead] = useState('14');
  const [fwZeta, setFwZeta] = useState('2');
  const [fwGuarHead, setFwGuarHead] = useState('30');

  const computed = useMemo(() => {
    try {
      if (sub === 'thermal-sp50') {
        return {
          ok: true as const,
          kind: sub,
          res: calculateWallThermalSp50({
            layers,
            tempInsideC: parseNum(tIn),
            tempOutsideC: parseNum(tOut),
            relHumidityInsidePct: parseNum(rhIn),
            relHumidityOutsidePct: parseNum(rhOut),
            requiredRM2KW: effectiveRReq,
            alphaInside: parseNum(alphaIn) || 8.7,
            alphaOutside: parseNum(alphaOut) || 23,
            homogeneityFactorR: parseNum(rHomog) || 1.0,
            enclosureType,
            moistureClimate: activeMoistureClimate,
          }),
        };
      }
      if (sub === 'roof') {
        return { ok: true as const, kind: sub, res: calculateRoofModule({ buildingWidthM: parseNum(rWidth), roofLengthM: parseNum(rLen), pitchDeg: parseNum(rPitch), eaveOverhangM: parseNum(rEave), rafterStepM: parseNum(rStep), purlinStepM: parseNum(rPurlin) }) };
      }
      if (sub === 'facade') {
        return { ok: true as const, kind: sub, res: calculateFacadeModule({ grossAreaM2: parseNum(fGross), openingsM2: parseNum(fOpen), insulationThickMm: parseNum(fThick) }) };
      }
      if (sub === 'finish') {
        return { ok: true as const, kind: sub, res: calculateFinishingModule({ areaM2: parseNum(finArea), tileWidthMm: parseNum(tileW), tileHeightMm: parseNum(tileH), wastePercent: parseNum(finWaste) }) };
      }
      if (sub === 'mep') {
        return { ok: true as const, kind: sub, res: calculatePipeDuctModule({ medium: mMedium, flowRateValue: parseNum(mFlow), diameterMm: parseNum(mDia) }) };
      }
      if (sub === 'electric') {
        return { ok: true as const, kind: sub, res: calculateElectricalLineModule({ powerKW: parseNum(elP), phases: elPhases, lengthM: parseNum(elLen), crossSectionMm2: parseNum(elS), conductor: elCond }) };
      }
      if (sub === 'heat-loss') {
        return {
          ok: true as const,
          kind: sub,
          res: calculateRoomHeatLossAndRadiators({
            outdoorTempC: parseNum(hlTout),
            wallResistanceM2KPerW: parseNum(hlRwall),
            windowResistanceM2KPerW: parseNum(hlRwin),
            roofResistanceM2KPerW: parseNum(hlRroof),
            supplyTempC: parseNum(hlSupply),
            returnTempC: parseNum(hlReturn),
            heaterKind: hlHeater,
            reservePercent: parseNum(hlReserve || '15'),
            rooms: hlRooms.map(r => ({
              id: r.id,
              name: r.name,
              indoorTempC: parseNum(r.indoorTempC),
              volumeM3: parseNum(r.volumeM3 || '0'),
              wallAreaM2: parseNum(r.wallAreaM2 || '0'),
              windowAreaM2: parseNum(r.windowAreaM2 || '0'),
              roofAreaM2: parseNum(r.roofAreaM2 || '0'),
              infiltrationAch: parseNum(r.infiltrationAch || '0'),
              ventilationAch: parseNum(r.ventilationAch || '0'),
            })),
          }),
        };
      }
      if (sub === 'ventilation') {
        if (vnMode === 'natural-draft') {
          return {
            ok: true as const,
            kind: 'natural-draft' as const,
            res: calculateNaturalDraft({
              heightM: parseNum(ndHeight),
              indoorTempC: parseNum(ndIn),
              outdoorTempC: parseNum(ndOut),
              openingAreaM2: parseNum(ndArea || '0.5'),
              dischargeCoeff: parseNum(ndMu || '0.65'),
              requiredFlowM3PerHour: ndReqFlow.trim() ? parseNum(ndReqFlow) : undefined,
              pressureLossPa: parseNum(ndLoss || '0'),
            }),
          };
        }
        if (vnMode === 'branch-balance') {
          return {
            ok: true as const,
            kind: 'vent-balance' as const,
            res: balanceVentilationBranches({
              branches: vnBranches.map(r => ({
                id: r.id,
                name: r.name,
                flowM3PerHour: parseNum(r.flowM3PerHour),
                diameterMm: parseNum(r.diameterMm),
                lengthM: parseNum(r.lengthM),
                localLossCoeff: parseNum(r.localLossCoeff || '2'),
              })),
            }),
          };
        }
        return {
          ok: true as const,
          kind: sub,
          res: calculateVentilationAirExchange({
            supplyTempC: parseNum(vnSupplyT),
            extractTempC: parseNum(vnExtractT),
            maxVelocityMS: parseNum(vnMaxV || '4'),
            localLossCoeff: parseNum(vnZeta || '0'),
            rooms: vnRooms.map(r => ({
              id: r.id,
              name: r.name,
              volumeM3: parseNum(r.volumeM3 || '0'),
              supplyAch: parseNum(r.supplyAch || '0'),
              exhaustAch: parseNum(r.exhaustAch || '0'),
              heatGainW: parseNum(r.heatGainW || '0'),
              ductLengthM: parseNum(r.ductLengthM || '0'),
            })),
          }),
        };
      }
      if (sub === 'water-supply') {
        if (wsMode === 'riser-balance') {
          return {
            ok: true as const,
            kind: 'riser-balance' as const,
            res: balanceWaterRisers({
              risers: wsRisers.map(r => ({
                id: r.id,
                name: r.name,
                flowLPerSec: parseNum(r.flowLPerSec),
                diameterMm: parseNum(r.diameterMm),
                lengthM: parseNum(r.lengthM),
                localLossCoeff: parseNum(r.localLossCoeff || '3'),
              })),
            }),
          };
        }
        if (wsMode === 'fire-water') {
          return {
            ok: true as const,
            kind: 'fire-water' as const,
            res: calculateFireWaterSupply({
              buildingKind: fwKind,
              buildingVolumeM3: parseNum(fwVolume),
              jetsCount: fwJets.trim() ? Math.round(parseNum(fwJets)) : undefined,
              jetFlowLPerSec: fwJetFlow.trim() ? parseNum(fwJetFlow) : undefined,
              standpipeDiameterMm: fwDia.trim() ? parseNum(fwDia) : undefined,
              riserHeightM: parseNum(fwRiserH),
              horizontalLengthM: parseNum(fwHorizL || '0'),
              hoseLengthM: parseNum(fwHoseLen || '20'),
              hoseDiameterMm: parseNum(fwHoseDia || '51'),
              freeHeadM: parseNum(fwFreeHead || '14'),
              localLossCoeff: parseNum(fwZeta || '2'),
              guaranteedHeadM: fwGuarHead.trim() ? parseNum(fwGuarHead) : undefined,
            }),
          };
        }
        return {
          ok: true as const,
          kind: sub,
          res: calculateWaterSupplyAndInlet({
            fixtureCount: parseNum(wsFixtures),
            consumerCount: parseNum(wsConsumers),
            hourlyDemandLPerHour: parseNum(wsHourly),
            fixtureFlowLPerSec: parseNum(wsFixtureFlow),
            geometricHeadM: parseNum(wsGeomHead || '0'),
            freeHeadM: parseNum(wsFreeHead || '0'),
            inletLengthM: parseNum(wsInletLen || '0'),
            networkLengthM: parseNum(wsNetLen || '0'),
            otherWastewaterLPerSec: parseNum(wsOtherWaste || '0'),
            guaranteedHeadM: parseNum(wsGuarHead || '0'),
          }),
        };
      }
      return { ok: true as const, kind: 'checklist' as const };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Проверьте параметры.' };
    }
  }, [sub, layers, tIn, tOut, rhIn, rhOut, effectiveRReq, alphaIn, alphaOut, rHomog, enclosureType, activeMoistureClimate, rWidth, rLen, rPitch, rEave, rStep, rPurlin, fGross, fOpen, fThick, finArea, tileW, tileH, finWaste, mMedium, mFlow, mDia, elP, elPhases, elLen, elS, elCond, hlTout, hlRwall, hlRwin, hlRroof, hlSupply, hlReturn, hlReserve, hlHeater, hlRooms, vnSupplyT, vnExtractT, vnMaxV, vnZeta, vnRooms, vnMode, ndHeight, ndIn, ndOut, ndArea, ndMu, ndReqFlow, ndLoss, vnBranches, wsFixtures, wsConsumers, wsHourly, wsFixtureFlow, wsGeomHead, wsFreeHead, wsInletLen, wsNetLen, wsOtherWaste, wsGuarHead, wsMode, wsRisers, fwKind, fwVolume, fwJets, fwJetFlow, fwDia, fwRiserH, fwHorizL, fwHoseLen, fwHoseDia, fwFreeHead, fwZeta, fwGuarHead]);

  useEffect(() => {
    setAppliedExampleId(null);
  }, [sub]);

  useEffect(() => {
    setAppliedExampleId(null);
  }, [sub]);

  const applyThermalExample = () => {
    const example = SP_EXAMPLES['thermal-wall-sp50'];
    const i = example.inputs;
    const city = SP131_2025_CITIES.find(c => c.id === 'msk') ?? SP131_2025_CITIES[0];
    handleCitySelect(city.id);
    setBuildingCategory('cat1-residential');
    setEnclosureType('wall');
    setCondModeOverride('B');
    setTIn(String(i.tIn ?? '20'));
    setRhIn(String(i.rhIn ?? '55'));
    setTOut(String(i.tOut ?? '-23'));
    setRhOut(String(i.rhOut ?? '82'));
    setTOt(String(i.tOt ?? '-1.7'));
    setZOt(String(i.zOt ?? '202'));
    setMpManual('1.0');
    setRHomog(String(i.rHomog ?? '1.0'));
    setAlphaIn(String(i.alphaIn ?? '8.7'));
    setAlphaOut(String(i.alphaOut ?? '23'));
    setRReqManual('');
    setLayers(THERMAL_EXAMPLE_LAYERS);
    setAppliedExampleId(example.id);
    onNotify('Подставлен пример из СП 50: многослойная стена для Москвы — сравните R0 с эталоном.');
  };

  const applyHeatLossExample = () => {
    const example = SP_EXAMPLES['heat-loss-room'];
    const i = example.inputs;
    setHlCityId('');
    setHlTout(String(i.outdoorTemp ?? '-25'));
    setHlRwall(String(i.wallResistance ?? '3.2'));
    setHlRwin(String(i.windowResistance ?? '0.56'));
    setHlRroof(String(i.roofResistance ?? '4.6'));
    setHlSupply(String(i.supplyTemp ?? '95'));
    setHlReturn(String(i.returnTemp ?? '85'));
    setHlReserve(String(i.reservePercent ?? '15'));
    setHlHeater(String(i.heaterKind ?? 'bi-metal') as HeaterKind);
    setHlRooms([{
      id: 'sp-example-hl',
      name: '101 · Кабинет',
      indoorTempC: String(i.indoorTemp ?? '20'),
      volumeM3: String(i.volumeM3 ?? '48'),
      wallAreaM2: String(i.wallAreaM2 ?? '14'),
      windowAreaM2: String(i.windowAreaM2 ?? '3.2'),
      roofAreaM2: String(i.roofAreaM2 ?? '24'),
      infiltrationAch: String(i.infiltrationAch ?? '0.3'),
      ventilationAch: String(i.ventilationAch ?? '1'),
    }]);
    setAppliedExampleId(example.id);
    onNotify('Подставлен пример из СП: теплопотери кабинета 101 — сравните результат с эталоном.');
  };

  const applyVentilationExample = () => {
    const example = SP_EXAMPLES['ventilation-air-exchange'];
    const i = example.inputs;
    setVnMode('exchange');
    setVnSupplyT(String(i.supplyTemp ?? '18'));
    setVnExtractT(String(i.extractTemp ?? '26'));
    setVnMaxV(String(i.maxVelocity ?? '4'));
    setVnZeta(String(i.localLossCoeff ?? '2'));
    setVnRooms([{
      id: 'sp-example-vn',
      name: String(i.roomName ?? '101 · Кабинет'),
      volumeM3: String(i.volumeM3 ?? '48'),
      supplyAch: String(i.supplyAch ?? '3'),
      exhaustAch: String(i.exhaustAch ?? '3'),
      heatGainW: String(i.heatGainW ?? '300'),
      ductLengthM: String(i.ductLengthM ?? '12'),
    }]);
    setAppliedExampleId(example.id);
    onNotify('Подставлен пример из СП 60: воздухообмен помещения 48 м³ — сравните расход и воздуховод с эталоном.');
  };

  const buildSnapshotRecord = async (projId: string) => {
    if (!computed.ok || computed.kind === 'checklist') return null;
    const steps = computed.res.steps;
    const cityLabel = cityId === 'custom' ? 'Ручной ввод' : (SP131_2025_CITIES.find(c => c.id === cityId)?.name ?? '—');
    const titleMap: Record<string, string> = {
      'thermal-sp50': `ТеплоРасчёт СП 50.2024 (${cityLabel}, R0=${fmt(computed.kind === 'thermal-sp50' ? computed.res.rTotal : 0, 2)})`,
      roof: `Кровля PRO (${rWidth}×${rLen} м)`,
      facade: `Фасад PRO (${fGross} м²)`,
      finish: `Отделка PRO (${finArea} м²)`,
      mep: `Сети (${mMedium === 'water' ? 'вода' : 'воздух'} Ø${mDia})`,
      electric: `Электрика (${elP} кВт, ${elS} мм²)`,
      'heat-loss': `Теплопотери помещений и радиаторы (${hlRooms.length} пом.)`,
      ventilation: `Вентиляция и воздухообмен (${vnRooms.length} пом.)`,
      'natural-draft': `Естественная тяга (h=${ndHeight} м, Δt=${parseNum(ndIn) - parseNum(ndOut)} °C)`,
      'vent-balance': `Аэродинамическая увязка ветвей (${vnBranches.length} ветв.)`,
      'water-supply': `Водоснабжение и ввод (${wsFixtures} приб., ${wsConsumers} потр.)`,
      'riser-balance': `Гидравлическая увязка стояков (${wsRisers.length} стояк.)`,
      'fire-water': `Пожарный водопровод (${FIRE_BUILDING_KIND_LABELS[fwKind]}, ${fwVolume} м³)`,
    };
    const encLabels: Record<ThermalEnclosureType, string> = {
      wall: 'Наружная стена',
      'slab-basement': 'Перекрытие над подвалом / техподпольем',
      'slab-attic': 'Чердачное перекрытие',
      'slab-passage': 'Перекрытие над проездом',
      roof: 'Покрытие / совмещённая кровля',
    };
    const catLabels: Record<ThermalBuildingCategory, string> = {
      'cat1-residential': 'Кат. 1: жилые, гостиницы (≤8 °C)',
      'cat1-social10': 'Кат. 1: ДОО, школы, больницы (≤10 °C)',
      'cat2-public': 'Кат. 2: общественные, административные',
      'cat3-industrial': 'Кат. 3: производственные',
    };
    const zoneLabels: Record<ThermalHumidityZone, string> = {
      dry: 'Сухая (3)',
      normal: 'Нормальная (2)',
      wet: 'Влажная (1)',
    };
    const inputs = computed.kind === 'thermal-sp50'
      ? [
          { key: 'city', label: 'Город (СП 131.13330.2025)', value: cityLabel },
          { key: 'enclosureType', label: 'Тип ограждения', value: encLabels[enclosureType] },
          { key: 'buildingCategory', label: 'Категория здания (табл. 3)', value: catLabels[buildingCategory] },
          { key: 'humidityZone', label: 'Зона влажности (Прил. А)', value: zoneLabels[humidityZone] },
          { key: 'cond', label: 'Условия эксплуатации (табл. 2)', value: `${opMode.roomRegimeLabel} → ${opMode.effectiveCondition} (${condModeOverride === 'auto' ? 'авто' : 'ручной'})` },
          { key: 'gsop', label: 'ГСОП', value: sp50Req.gsop, unitId: '°C·сут' },
          { key: 'tOt', label: 'Параметры отоп. периода t_от / z_от', value: `${tOt} °C / ${zOt} сут` },
          { key: 'tIn', label: 'Внутренний воздух t_в / φ_в', value: `${tIn} °C / ${rhIn}%` },
          { key: 'tOut', label: 'Холодная пятидневка t5,0.92 / φ_н', value: `${tOut} °C / ${rhOut}%` },
          { key: 'alpha', label: 'Коэффициенты теплоотдачи α_в / α_н', value: `${alphaIn} / ${alphaOut} Вт/(м²·°C)` },
          { key: 'mpR', label: 'Коэффициенты m_p / r_однородн', value: `${sp50Req.mpFactorApplied} / ${rHomog}` },
          { key: 'rReq', label: 'Нормируемое R_норм', value: `${effectiveRReq.toFixed(2)} м²·°C/Вт (${rReqManual.trim() ? 'ручной ввод' : sp50Req.calculationMethod === 'formula' ? 'формула табл. 3' : 'интерп. табл. 3'})` },
          { key: 'moistureClimate', label: 'Климат разд. 8 (z0 / t_н,отр / e_н,отр / e_н)', value: `${activeMoistureClimate.z0Days} сут / ${activeMoistureClimate.tNegAvgC.toFixed(1)} °C / ${Math.round(activeMoistureClimate.eNegAvgPa)} Па / ${Math.round(activeMoistureClimate.eYearAvgPa)} Па` },
          { key: 'layers', label: 'Слои конструкции', value: layers.map((l, i) => `${i + 1}) ${l.name} (${l.thicknessMm} мм, λ=${l.lambdaWMK}, μ=${l.muMgMhPa ?? 0.12})`).join('; ') },
        ]
      : computed.kind === 'heat-loss'
        ? [
            { key: 'tOut', label: 'Расчётная температура наружного воздуха t_н, °C', value: parseNum(hlTout) },
            { key: 'rWall', label: 'Сопротивление теплопередаче стен R_ст, м²·°C/Вт', value: parseNum(hlRwall) },
            { key: 'rWin', label: 'Сопротивление теплопередаче окон R_ок, м²·°C/Вт', value: parseNum(hlRwin) },
            { key: 'rRoof', label: 'Сопротивление теплопередаче покрытия R_покр, м²·°C/Вт', value: parseNum(hlRroof) },
            { key: 'tSupply', label: 'Температура подачи t_п, °C', value: parseNum(hlSupply) },
            { key: 'tReturn', label: 'Температура обратки t_о, °C', value: parseNum(hlReturn) },
            { key: 'reserve', label: 'Запас на подбор приборов, %', value: parseNum(hlReserve || '15') },
            { key: 'heater', label: 'Отопительный прибор', value: HEATER_PRESETS[hlHeater].label },
            ...hlRooms.map(r => ({
              key: `room-${r.id}`,
              label: `Помещение «${r.name}»: t_в / V / стены / окна / покрытие / инф. / вент.`,
              value: `${r.indoorTempC} °C / ${r.volumeM3} м³ / ${r.wallAreaM2} м² / ${r.windowAreaM2} м² / ${r.roofAreaM2} м² / ${r.infiltrationAch} 1/ч / ${r.ventilationAch} 1/ч`,
            })),
          ]
        : computed.kind === 'ventilation'
          ? [
              { key: 'tSupply', label: 'Температура приточного воздуха t_пр, °C', value: parseNum(vnSupplyT) },
              { key: 'tExtract', label: 'Температура удаляемого воздуха t_у, °C', value: parseNum(vnExtractT) },
              { key: 'vMax', label: 'Допустимая скорость воздуха v_max, м/с', value: parseNum(vnMaxV || '4') },
              { key: 'zeta', label: 'Сумма КМС ветви Σζ', value: parseNum(vnZeta || '0') },
              ...vnRooms.map(r => ({
                key: `room-${r.id}`,
                label: `Помещение «${r.name}»: V / n_пр / n_выт / Q_изб / l`,
                value: `${r.volumeM3} м³ / ${r.supplyAch} 1/ч / ${r.exhaustAch} 1/ч / ${r.heatGainW} Вт / ${r.ductLengthM} м`,
              })),
            ]
          : computed.kind === 'water-supply'
            ? [
                { key: 'n', label: 'Число водоразборных приборов N', value: parseNum(wsFixtures) },
                { key: 'u', label: 'Число потребителей U', value: parseNum(wsConsumers) },
                { key: 'qhr', label: 'Норма расхода q_hr,u, л/ч', value: parseNum(wsHourly) },
                { key: 'q0', label: 'Расход одним прибором q_0, л/с', value: parseNum(wsFixtureFlow) },
                { key: 'geom', label: 'Геометрическая высота подъёма H_г, м', value: parseNum(wsGeomHead || '0') },
                { key: 'free', label: 'Свободный напор H_раб, м', value: parseNum(wsFreeHead || '0') },
                { key: 'lin', label: 'Длина ввода L_вв, м', value: parseNum(wsInletLen || '0') },
                { key: 'lnet', label: 'Длина внутренней сети L_с, м', value: parseNum(wsNetLen || '0') },
                { key: 'other', label: 'Дополнительный расход стоков, л/с', value: parseNum(wsOtherWaste || '0') },
                { key: 'guar', label: 'Гарантированный напор H_гар, м', value: parseNum(wsGuarHead || '0') },
              ]
            : computed.kind === 'natural-draft'
              ? [
                  { key: 'h', label: 'Высота между проёмами h, м', value: parseNum(ndHeight) },
                  { key: 'tin', label: 'Температура внутреннего воздуха t_в, °C', value: parseNum(ndIn) },
                  { key: 'tout', label: 'Температура наружного воздуха t_н, °C', value: parseNum(ndOut) },
                  { key: 'f', label: 'Площадь проёма F, м²', value: parseNum(ndArea || '0.5') },
                  { key: 'mu', label: 'Коэффициент расхода μ', value: parseNum(ndMu || '0.65') },
                  { key: 'loss', label: 'Сопротивление тракта, Па', value: parseNum(ndLoss || '0') },
                  { key: 'req', label: 'Требуемый расход L_тр, м³/ч', value: ndReqFlow.trim() ? parseNum(ndReqFlow) : 'не задан' },
                ]
              : computed.kind === 'vent-balance'
                ? vnBranches.map(r => ({
                    key: `br-${r.id}`,
                    label: `Ветвь «${r.name}»: Q / Ø / l / Σζ`,
                    value: `${r.flowM3PerHour} м³/ч / Ø${r.diameterMm} мм / ${r.lengthM} м / ${r.localLossCoeff}`,
                  }))
                : computed.kind === 'riser-balance'
                  ? wsRisers.map(r => ({
                      key: `rs-${r.id}`,
                      label: `Стояк «${r.name}»: q / Ø / l / Σζ`,
                      value: `${r.flowLPerSec} л/с / Ø${r.diameterMm} мм / ${r.lengthM} м / ${r.localLossCoeff}`,
                    }))
                  : computed.kind === 'fire-water'
                    ? [
                        { key: 'kind', label: 'Назначение здания', value: FIRE_BUILDING_KIND_LABELS[fwKind] },
                        { key: 'vol', label: 'Строительный объём, м³', value: parseNum(fwVolume) },
                        { key: 'jets', label: 'Число струй / расход на струю', value: `${fwJets || 'авто'} / ${fwJetFlow || 'авто'} л/с` },
                        { key: 'pipe', label: 'Диаметр стояка (если задан), мм', value: fwDia || 'подбор по скорости' },
                        { key: 'hg', label: 'Высота подъёма H_г, м', value: parseNum(fwRiserH) },
                        { key: 'lhor', label: 'Длина горизонтальной части, м', value: parseNum(fwHorizL || '0') },
                        { key: 'hose', label: 'Рукав: длина / диаметр, м / мм', value: `${fwHoseLen || '20'} / ${fwHoseDia || '51'}` },
                        { key: 'free', label: 'Свободное давление у крана, м', value: parseNum(fwFreeHead || '14') },
                        { key: 'guar', label: 'Гарантированный напор, м', value: fwGuarHead || 'не задан' },
                      ]
                    : [];
    const results = computed.kind === 'thermal-sp50'
      ? [
          { key: 'rTotal', label: 'Приведённое сопротивление R0', value: `${computed.res.rTotal.toFixed(2)} м²·°C/Вт (норма ${effectiveRReq.toFixed(2)})` },
          { key: 'tauIn', label: 'Температура внутр. поверхности τ_в', value: `${computed.res.tempInnerSurfaceC.toFixed(1)} °C (t_р = ${computed.res.dewPointC.toFixed(1)} °C)` },
          ...(computed.res.moistureSection8 ? [{
            key: 'moistureSec8',
            label: 'Влагозащита по разд. 8 СП 50.13330.2024',
            value: computed.res.moistureSection8.applicable
              ? `R_п = ${computed.res.moistureSection8.rVaporToPlane.toFixed(2)} ${computed.res.moistureSection8.passesMoistureProtection ? '≥' : '<'} R_п^тр = ${Number.isFinite(computed.res.moistureSection8.rPRequired) ? computed.res.moistureSection8.rPRequired.toFixed(2) : '∞'} (${computed.res.moistureSection8.planeDescription})`
              : (computed.res.moistureSection8.reasonIfNotApplicable ?? 'z0 = 0 сут'),
          }] : []),
          ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
        ]
      : computed.kind === 'heat-loss'
        ? [
            ...computed.res.rooms.map(r => ({
              key: `room-${r.id}`,
              label: `${r.name}: теплопотери / приборов / расход`,
              value: `${r.totalLossW.toFixed(0)} Вт / ${r.deviceCount} ${HEATER_PRESETS[hlHeater].unitLabel} / ${r.flowKgPerHour.toFixed(0)} кг/ч`,
            })),
            ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
          ]
        : computed.kind === 'ventilation'
          ? [
              ...computed.res.rooms.map(r => ({
                key: `room-${r.id}`,
                label: `${r.name}: приток / вытяжка / Ø / Δp`,
                value: `${r.supplyFlowM3PerHour.toFixed(0)} / ${r.exhaustFlowM3PerHour.toFixed(0)} м³/ч / Ø${r.designDiameterMm} мм / ${r.pressureLossPa.toFixed(1)} Па`,
              })),
              { key: 'imbalance', label: 'Дисбаланс притока и вытяжки', value: `${computed.res.imbalancePct.toFixed(1)} % (${computed.res.imbalancePasses ? 'OK' : 'ДИСБАЛАНС'})` },
              { key: 'fan', label: 'Вентилятор (ориентир)', value: `${computed.res.fanFlowM3PerHour.toFixed(0)} м³/ч × ${computed.res.fanPressurePa.toFixed(0)} Па` },
              ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
            ]
          : computed.kind === 'water-supply'
            ? [
                { key: 'prob', label: 'Вероятность действия приборов P', value: computed.res.probability, precision: 5 },
                { key: 'alpha', label: 'Коэффициент α при N·P', value: computed.res.demandAlpha, precision: 3 },
                { key: 'q', label: 'Расчётный расход воды q, л/с', value: computed.res.designFlowLPerSec, precision: 3 },
                { key: 'waste', label: 'Расход сточных вод (водоотведение), л/с', value: computed.res.wastewaterFlowLPerSec, precision: 3 },
                { key: 'inlet', label: 'Принятый диаметр ввода, мм', value: computed.res.adoptedInletDiameterMm },
                { key: 'v', label: 'Скорость воды во вводе, м/с', value: computed.res.actualVelocityMS, precision: 3 },
                { key: 'meter', label: 'Водомер (Ду / q_ном)', value: `Ду${computed.res.meter.du} · ${computed.res.meter.nominalFlowM3PerHour} м³/ч (${computed.res.meter.kind === 'vane' ? 'крыльчатый' : 'турбинный'})` },
                { key: 'hMeter', label: 'Потери напора в водомере, м', value: computed.res.meterLossM, precision: 2 },
                { key: 'hInlet', label: 'Потери напора в трубах (ввод + сеть), м', value: computed.res.inletHeadLossM, precision: 3 },
                { key: 'hReq', label: 'Требуемый напор на вводе H_тр, м', value: computed.res.requiredHeadM, precision: 2 },
                { key: 'headOk', label: 'Гарантированный напор обеспечен', value: computed.res.headPasses },
                ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
              ]
            : computed.kind === 'natural-draft'
              ? [
                  { key: 'dp', label: 'Гравитационное давление Δp, Па', value: computed.res.availablePressurePa, precision: 2 },
                  { key: 'flow', label: 'Расход через проём L, м³/ч', value: computed.res.flowM3PerHour, precision: 1 },
                  { key: 'pressureOk', label: 'Давление достаточно', value: computed.res.pressurePasses },
                  { key: 'flowOk', label: 'Расход не ниже требуемого', value: computed.res.flowPasses },
                  ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
                ]
              : computed.kind === 'vent-balance'
                ? [
                    ...computed.res.branches.map(b => ({
                      key: `br-${b.id}`,
                      label: `${b.name}: Δp / Δp_рег / диафрагма`,
                      value: `${b.pressureLossPa.toFixed(1)} Па / ${b.requiredRegulationPa.toFixed(1)} Па / ${b.requiredOrificeAreaMm2 !== null ? `${b.requiredOrificeAreaMm2.toFixed(0)} мм²` : '—'}`,
                    })),
                    { key: 'disposing', label: 'Диктующая ветвь', value: `${computed.res.disposingBranchName} (${computed.res.availablePressurePa.toFixed(1)} Па)` },
                    { key: 'passes', label: 'Скорости в норме', value: computed.res.passes },
                    ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
                  ]
                : computed.kind === 'riser-balance'
                  ? [
                      ...computed.res.risers.map(r => ({
                        key: `rs-${r.id}`,
                        label: `${r.name}: v / h / h_рег / шайба`,
                        value: `${r.velocityMS.toFixed(2)} м/с / ${r.headLossM.toFixed(2)} м / ${r.requiredThrottleM.toFixed(2)} м / ${r.requiredWasherDiameterMm !== null ? `Ø${r.requiredWasherDiameterMm.toFixed(1)} мм` : '—'}`,
                      })),
                      { key: 'disposing', label: 'Диктующий стояк', value: `${computed.res.disposingRiserName} (${computed.res.availableHeadM.toFixed(2)} м)` },
                      { key: 'passes', label: 'Скорости в норме', value: computed.res.passes },
                      ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
                    ]
                  : computed.kind === 'fire-water'
                    ? [
                        { key: 'jets', label: 'Число струй / расход на струю', value: `${computed.res.jetsCount} × ${computed.res.jetFlowLPerSec} л/с` },
                        { key: 'qtot', label: 'Суммарный расход Q, л/с', value: computed.res.totalFlowLPerSec, precision: 2 },
                        { key: 'd', label: 'Принятый диаметр стояка, мм', value: computed.res.adoptedDiameterMm },
                        { key: 'v', label: 'Скорость в стояке, м/с', value: computed.res.actualVelocityMS, precision: 3 },
                        { key: 'hreq', label: 'Требуемый напор H_тр, м', value: computed.res.requiredHeadM, precision: 2 },
                        { key: 'headOk', label: 'Напор обеспечен', value: computed.res.headPasses },
                        { key: 'passes', label: 'Пожарный водопровод проходит', value: computed.res.passes },
                        ...steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result })),
                      ]
                    : steps.map((s, idx) => ({ key: `s${idx}`, label: s.stepTitle, value: s.result }));
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: `building-${computed.kind}`,
      title: titleMap[computed.kind] ?? 'Строймодуль',
      inputs,
      results,
      steps,
      warnings: computed.kind === 'heat-loss'
        ? computed.res.warnings
        : computed.kind === 'ventilation'
          ? computed.res.warnings
          : computed.kind === 'water-supply'
            ? computed.res.warnings
            : computed.kind === 'natural-draft' || computed.kind === 'vent-balance'
              || computed.kind === 'riser-balance' || computed.kind === 'fire-water'
              ? computed.res.warnings
              : undefined,
    });
  };

  const saveCalc = async () => {
    if (!projectId) { onNotify('Выберите проект для сохранения снимка.'); return; }
    const rec = await buildSnapshotRecord(projectId);
    if (!rec) return;
    setSaving(true);
    try {
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт строймодуля сохранён в «Расчёты».');
    } finally { setSaving(false); }
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildSnapshotRecord(projectId || 'standalone');
    if (!rec) return;
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: { projectName: 'Теплотехнический и строительный расчёт' },
      onNotify,
    });
  };

  const exportCalc = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildSnapshotRecord(projectId || 'standalone');
    if (!rec) return;
    const embedded: Array<{ bytes: Uint8Array; mimeType: 'image/png'; caption?: string }> = [];
    if (format === 'docx' && sub === 'thermal-sp50') {
      const pngBytes = await renderSvgToPngBytes(thermalSvgRef.current);
      if (pngBytes) {
        embedded.push({
          bytes: pngBytes,
          mimeType: 'image/png',
          caption: 'Рисунок 1 — Разрез ограждающей конструкции, условные обозначения слоёв, температурная кривая t(x) и положение точки росы.',
        });
      }
    }
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, 'Теплотехнический и строительный расчёт', [rec.revision], embedded)
      : buildCalculationXlsx(rec.task, 'Теплотехнический и строительный расчёт', [rec.revision]);
    const fileName = `${sub}-sp50-2024.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const renderThermalDrawing = () => {
    if (!computed.ok || computed.kind !== 'thermal-sp50') return null;
    const res = computed.res;
    const isWall = enclosureType === 'wall';

    // Shared temperature axis range
    const tMin = Math.min(parseNum(tOut) || -25, res.dewPointC - 3) - 3;
    const tMax = Math.max(parseNum(tIn) || 20, res.dewPointC + 3) + 3;
    const totalMm = Math.max(1, res.totalThicknessMm);

    // Visual scaling for thin membranes so every layer stays clearly visible and clickable
    const rawWidths = res.layerBreakdown.map(l => Math.max(16, (l.thicknessMm / totalMm) * 460));
    const sumRawW = rawWidths.reduce((s, w) => s + w, 0);
    const visualWidths = rawWidths.map(w => (w / sumRawW) * (isWall ? 540 : 250));

    // Helper: map physical xMm to visual coordinate along thickness axis
    const mapThicknessToCoord = (xMm: number, spanPx: number, offsetPx: number) => {
      let accPhys = 0;
      let accVis = 0;
      for (let i = 0; i < res.layerBreakdown.length; i += 1) {
        const l = res.layerBreakdown[i];
        const vw = (visualWidths[i] / (isWall ? 540 : 250)) * spanPx;
        if (xMm <= accPhys + l.thicknessMm + 1e-6 || i === res.layerBreakdown.length - 1) {
          const frac = l.thicknessMm > 0 ? Math.max(0, Math.min(1, (xMm - accPhys) / l.thicknessMm)) : 0;
          return offsetPx + accVis + frac * vw;
        }
        accPhys += l.thicknessMm;
        accVis += vw;
      }
      return offsetPx + spanPx;
    };

    const hatchPatterns = (
      <defs>
        <pattern id="pat-concrete" width="16" height="16" patternUnits="userSpaceOnUse">
          <rect width="16" height="16" fill="#94a3b8" fillOpacity="0.4" />
          <polygon points="3,12 7,5 11,12" fill="none" stroke="#334155" strokeWidth="1.1" />
          <circle cx="13" cy="5" r="1.3" fill="#334155" />
        </pattern>
        <pattern id="pat-brick" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="14" height="14" fill="#fca5a5" fillOpacity="0.35" />
          <line x1="0" y1="0" x2="0" y2="14" stroke="#991b1b" strokeWidth="1.6" />
          <line x1="7" y1="0" x2="7" y2="14" stroke="#991b1b" strokeWidth="0.9" strokeDasharray="3 2" />
        </pattern>
        <pattern id="pat-aerated" width="14" height="14" patternUnits="userSpaceOnUse">
          <rect width="14" height="14" fill="#e2e8f0" fillOpacity="0.7" />
          <circle cx="4" cy="4" r="1.4" fill="none" stroke="#475569" strokeWidth="1" />
          <circle cx="11" cy="10" r="1.6" fill="none" stroke="#475569" strokeWidth="1" />
          <line x1="0" y1="14" x2="14" y2="0" stroke="#94a3b8" strokeWidth="0.6" />
        </pattern>
        <pattern id="pat-insulation" width="16" height="16" patternUnits="userSpaceOnUse">
          <rect width="16" height="16" fill="#fef08a" fillOpacity="0.6" />
          <path d="M 0,4 Q 4,0 8,4 T 16,4 M 0,12 Q 4,8 8,12 T 16,12" fill="none" stroke="#a16207" strokeWidth="1.2" />
        </pattern>
        <pattern id="pat-wood" width="18" height="10" patternUnits="userSpaceOnUse">
          <rect width="18" height="10" fill="#fed7aa" fillOpacity="0.65" />
          <path d="M 0,3 Q 9,1 18,3 M 0,8 Q 9,6 18,8" fill="none" stroke="#9a3412" strokeWidth="1" />
        </pattern>
        <pattern id="pat-plaster" width="10" height="10" patternUnits="userSpaceOnUse">
          <rect width="10" height="10" fill="#cbd5e1" fillOpacity="0.6" />
          <circle cx="2" cy="3" r="1" fill="#475569" />
          <circle cx="7" cy="7" r="1" fill="#475569" />
        </pattern>
        <pattern id="pat-membrane" width="6" height="6" patternUnits="userSpaceOnUse">
          <rect width="6" height="6" fill="#1e293b" />
        </pattern>
        <pattern id="pat-air" width="12" height="12" patternUnits="userSpaceOnUse">
          <rect width="12" height="12" fill="#f8fafc" />
          <line x1="2" y1="6" x2="10" y2="6" stroke="#94a3b8" strokeWidth="0.8" strokeDasharray="2 2" />
        </pattern>
        <pattern id="pat-condense" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <rect width="10" height="10" fill="#38bdf8" fillOpacity="0.28" />
          <line x1="0" y1="0" x2="0" y2="10" stroke="#0284c7" strokeWidth="2.4" />
        </pattern>
      </defs>
    );

    const s8 = res.moistureSection8;
    const s8StatusText = !s8
      ? (res.condensationZoneMm ? `Оценочно t5: ${fmt(res.condensationZoneMm.startMm, 0)}–${fmt(res.condensationZoneMm.endMm, 0)} мм` : 'Конденсация по t5 исключена')
      : !s8.applicable
        ? 'Разд. 8: z0 = 0 (без влагонакопления)'
        : s8.passesMoistureProtection
          ? `Разд. 8: влагозащита обеспечена (Rп=${fmt(s8.rVaporToPlane, 2)} ≥ ${fmt(s8.rPRequired, 2)})`
          : `Разд. 8: требуется пароизоляция (Rп=${fmt(s8.rVaporToPlane, 2)} < ${Number.isFinite(s8.rPRequired) ? fmt(s8.rPRequired, 2) : '∞'})`;
    const s8Passes = !s8 || !s8.applicable || s8.passesMoistureProtection;

    if (isWall) {
      const W = 900;
      const xStart = 180;
      const wallSpan = 540;
      const yTop = 94;
      const wallH = 260;
      const legendLines = wrapLayerLegendLines(res.layerBreakdown, 'Слои: ', 92);
      const legendStartY = 472;
      const H = legendStartY + Math.max(1, legendLines.length) * 16 + 10;
      const toYTemp = (tC: number) => yTop + ((tMax - tC) / Math.max(1e-6, tMax - tMin)) * wallH;

      const tempPolyline = res.profilePoints.map(p => `${mapThicknessToCoord(p.xMm, wallSpan, xStart).toFixed(1)},${toYTemp(p.tempC).toFixed(1)}`).join(' ');
      const dewPolyline = res.profilePoints.map(p => `${mapThicknessToCoord(p.xMm, wallSpan, xStart).toFixed(1)},${toYTemp(p.dewPointC).toFixed(1)}`).join(' ');
      const yRoomDew = toYTemp(res.dewPointC);

      return (
        <div className="structural-diagram-card" style={{ marginTop: 14 }}>
          <div className="structural-diagram-bar">
            <span>Разрез наружной стены (мм), температура t(x) и точка росы · Толщина {fmt(totalMm, 0)} мм</span>
            <span className={`status-pill ${s8Passes ? 'verified' : 'warning'}`}>{s8StatusText}</span>
          </div>
          <div className="thermal-svg-scroll">
            <svg ref={thermalSvgRef} viewBox={`0 0 ${W} ${H}`} className="structural-svg thermal-svg" style={{ background: '#ffffff', color: '#0f172a' }} role="img" aria-label="Чертёж стены с условными обозначениями слоёв, размерами, температурой и точкой росы">
              {hatchPatterns}
              <rect width={W} height={H} fill="#ffffff" />

              {/* Ambient zones */}
              <rect x={16} y={yTop} width={xStart - 22} height={wallH} fill="#fff7ed" stroke="#fed7aa" rx={6} />
              <text x={95} y={yTop + 26} textAnchor="middle" fontSize="13" fontWeight="700" fill="#9a3412">ПОМЕЩЕНИЕ</text>
              <text x={95} y={yTop + 48} textAnchor="middle" fontSize="12" fill="#7c2d12">tв = {tIn} °C</text>
              <text x={95} y={yTop + 66} textAnchor="middle" fontSize="12" fill="#7c2d12">φв = {rhIn}%</text>
              <text x={95} y={yTop + 88} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0369a1">tр(комн) = {fmt(res.dewPointC, 1)} °C</text>
              <text x={95} y={yTop + 110} textAnchor="middle" fontSize="11" fill="#9a3412">τв = {fmt(res.tempInnerSurfaceC, 1)} °C</text>

              <rect x={xStart + wallSpan + 6} y={yTop} width={W - (xStart + wallSpan + 22)} height={wallH} fill="#eff6ff" stroke="#bfdbfe" rx={6} />
              <text x={xStart + wallSpan + 86} y={yTop + 26} textAnchor="middle" fontSize="13" fontWeight="700" fill="#1e3a8a">УЛИЦА</text>
              <text x={xStart + wallSpan + 86} y={yTop + 48} textAnchor="middle" fontSize="12" fill="#1e40af">tн = {tOut} °C</text>
              <text x={xStart + wallSpan + 86} y={yTop + 66} textAnchor="middle" fontSize="12" fill="#1e40af">φн = {rhOut}%</text>
              <text x={xStart + wallSpan + 86} y={yTop + 88} textAnchor="middle" fontSize="11" fill="#1e40af">αв={alphaIn} / αн={alphaOut}</text>

              {/* Wall layers with GOST hatches, staggered circle markers, and staggered dimension lines */}
              {(() => {
                let xCurr = xStart;
                let lastTopCircleX = -100;
                let lastDimTier0Right = -100;
                return res.layerBreakdown.map((l, idx) => {
                  const lw = visualWidths[idx];
                  const meta = LAYER_COLORS[l.hatch];
                  const xMid = xCurr + lw / 2;
                  const circleStagger = xMid - lastTopCircleX < 26;
                  const cy = circleStagger ? 50 : 24;
                  if (!circleStagger) lastTopCircleX = xMid;

                  const dimText = `${l.thicknessMm}`;
                  const needsStaggerDim = lw < 42 && xMid - 18 < lastDimTier0Right;
                  const dimY = needsStaggerDim ? yTop + wallH + 42 : yTop + wallH + 22;
                  if (!needsStaggerDim) lastDimTier0Right = xMid + 18;

                  const el = (
                    <g key={idx}>
                      <rect x={xCurr} y={yTop} width={lw} height={wallH} fill={`url(#${meta.patId})`} stroke="#0f172a" strokeWidth={1.6} />
                      <line x1={xMid} y1={yTop} x2={xMid} y2={cy + 11} stroke="#334155" strokeWidth={1} />
                      <circle cx={xMid} cy={cy} r={10.5} fill="#ffffff" stroke="#0f172a" strokeWidth={1.6} />
                      <text x={xMid} y={cy + 4} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">{idx + 1}</text>
                      <line x1={xCurr} y1={yTop + wallH + 4} x2={xCurr} y2={dimY + 6} stroke="#334155" strokeWidth={0.9} />
                      <line x1={xCurr + lw} y1={yTop + wallH + 4} x2={xCurr + lw} y2={dimY + 6} stroke="#334155" strokeWidth={0.9} />
                      <line x1={xCurr} y1={dimY} x2={xCurr + lw} y2={dimY} stroke="#0f172a" strokeWidth={1.2} />
                      <text x={xMid} y={dimY - 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#0f172a">{dimText}</text>
                    </g>
                  );
                  xCurr += lw;
                  return el;
                });
              })()}

              {/* Overall thickness dimension */}
              <line x1={xStart} y1={yTop + wallH + 48} x2={xStart} y2={yTop + wallH + 74} stroke="#0f172a" strokeWidth={1} />
              <line x1={xStart + wallSpan} y1={yTop + wallH + 48} x2={xStart + wallSpan} y2={yTop + wallH + 74} stroke="#0f172a" strokeWidth={1} />
              <line x1={xStart} y1={yTop + wallH + 66} x2={xStart + wallSpan} y2={yTop + wallH + 66} stroke="#0f172a" strokeWidth={1.6} />
              <text x={xStart + wallSpan / 2} y={yTop + wallH + 61} textAnchor="middle" fontSize="12" fontWeight="700" fill="#0f172a">
                Толщина Σδ = {fmt(totalMm, 0)} мм (R0 = {fmt(res.rTotal, 2)} м²·°C/Вт · норма {fmt(res.requiredRM2KW, 2)})
              </text>

              {/* Indicative t5 condensation zone highlight */}
              {res.condensationZoneMm && (() => {
                const xC1 = mapThicknessToCoord(res.condensationZoneMm.startMm, wallSpan, xStart);
                const xC2 = mapThicknessToCoord(res.condensationZoneMm.endMm, wallSpan, xStart);
                return (
                  <g>
                    <rect x={xC1} y={yTop} width={Math.max(6, xC2 - xC1)} height={wallH} fill="url(#pat-condense)" stroke="#0284c7" strokeWidth={1.8} strokeDasharray="5 3" />
                    <text x={(xC1 + xC2) / 2} y={yTop + wallH - 10} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#0369a1">e ≥ E (t5, справочно)</text>
                  </g>
                );
              })()}

              {/* Section 8 plane of maximum moisture accumulation */}
              {s8 && s8.applicable && s8.planeLocationKind !== 'outer-surface' && (() => {
                const xP = mapThicknessToCoord(s8.planePositionMm, wallSpan, xStart);
                const planeColor = s8.passesMoistureProtection ? '#15803d' : '#b45309';
                const labelX = Math.min(xStart + wallSpan - 175, Math.max(xStart + 4, xP - 85));
                return (
                  <g>
                    <line x1={xP} y1={yTop} x2={xP} y2={yTop + wallH} stroke={planeColor} strokeWidth={2.2} strokeDasharray="7 3 2 3" />
                    <rect x={labelX} y={yTop + 8} width={172} height={20} rx={4} fill={planeColor} />
                    <text x={labelX + 86} y={yTop + 22} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">
                      Плоск. Разд. 8 ({fmt(s8.planePositionMm, 0)} мм)
                    </text>
                  </g>
                );
              })()}

              {/* Horizontal reference lines: 0°C and indoor Dew Point t_p */}
              {0 >= tMin && 0 <= tMax && (
                <>
                  <line x1={xStart} y1={toYTemp(0)} x2={xStart + wallSpan} y2={toYTemp(0)} stroke="#64748b" strokeDasharray="3 3" strokeWidth={1} />
                  <text x={xStart - 6} y={toYTemp(0) + 4} textAnchor="end" fontSize="10.5" fill="#475569">0°C</text>
                </>
              )}
              <line x1={xStart} y1={yRoomDew} x2={xStart + wallSpan} y2={yRoomDew} stroke="#0284c7" strokeDasharray="6 4" strokeWidth={1.3} />

              {/* Local dew-point curve t_p(x) and Temperature curve t(x) */}
              <polyline points={dewPolyline} fill="none" stroke="#0284c7" strokeWidth={2.2} strokeDasharray="5 3" />
              <polyline points={tempPolyline} fill="none" stroke="#dc2626" strokeWidth={3.2} />

              {/* Boundary temperature points & non-overlapping labels */}
              {(() => {
                let prevLabelX = -100;
                let altBelow = false;
                return res.boundaries.map((b, idx) => {
                  const bx = mapThicknessToCoord(b.xMm, wallSpan, xStart);
                  const by = toYTemp(b.tempC);
                  if (bx - prevLabelX < 46) altBelow = !altBelow;
                  else altBelow = false;
                  prevLabelX = bx;
                  const boxY = altBelow ? Math.min(yTop + wallH - 18, by + 8) : Math.max(yTop + 4, by - 21);
                  const boxX = Math.min(xStart + wallSpan - 44, Math.max(xStart + 2, bx - 21));
                  return (
                    <g key={idx}>
                      <circle cx={bx} cy={by} r={4.3} fill="#dc2626" stroke="#ffffff" strokeWidth={1.5} />
                      <rect x={boxX} y={boxY} width={42} height={15} rx={3} fill="#ffffff" fillOpacity="0.92" stroke="#fca5a5" />
                      <text x={boxX + 21} y={boxY + 11} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#991b1b">{fmt(b.tempC, 1)}°</text>
                    </g>
                  );
                });
              })()}

              {/* Dew point marker where t(x) = t_p(indoor) */}
              {res.dewPointPositionMm !== null && (() => {
                const xDp = mapThicknessToCoord(res.dewPointPositionMm, wallSpan, xStart);
                const yDp = yRoomDew;
                const boxX = Math.min(xStart + wallSpan - 180, Math.max(xStart + 4, xDp - 90));
                const boxY = Math.min(yTop + wallH - 26, yDp + 12);
                return (
                  <g>
                    <line x1={xDp} y1={yTop} x2={xDp} y2={yTop + wallH} stroke="#0284c7" strokeWidth={1.5} strokeDasharray="3 3" />
                    <circle cx={xDp} cy={yDp} r={6} fill="#0284c7" stroke="#ffffff" strokeWidth={2} />
                    <rect x={boxX} y={boxY} width={178} height={21} rx={4} fill="#0284c7" />
                    <text x={boxX + 89} y={boxY + 14.5} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">
                      t(x)=tр {fmt(res.dewPointC, 1)}°C ({fmt(res.dewPointPositionMm, 0)} мм)
                    </text>
                  </g>
                );
              })()}

              {/* Legend footer with wrapped layer lines */}
              <line x1={18} y1={432} x2={W - 18} y2={432} stroke="#cbd5e1" strokeWidth={1} />
              <line x1={26} y1={450} x2={56} y2={450} stroke="#dc2626" strokeWidth={3} />
              <text x={62} y={454} fontSize="11.5" fontWeight="600" fill="#0f172a">Температура t(x), °C</text>
              <line x1={215} y1={450} x2={245} y2={450} stroke="#0284c7" strokeWidth={2.2} strokeDasharray="5 3" />
              <text x={251} y={454} fontSize="11.5" fontWeight="600" fill="#0369a1">Точка росы tр(x)</text>
              <rect x={375} y={442} width={22} height={14} fill="url(#pat-condense)" stroke="#0284c7" strokeWidth={1.2} />
              <text x={403} y={454} fontSize="11.5" fontWeight="600" fill="#0f172a">Справочно при t5 (e ≥ E)</text>
              <line x1={590} y1={450} x2={622} y2={450} stroke={s8Passes ? '#15803d' : '#b45309'} strokeWidth={2.2} strokeDasharray="7 3 2 3" />
              <text x={628} y={454} fontSize="11.5" fontWeight="600" fill={s8Passes ? '#15803d' : '#b45309'}>Плоскость Разд. 8 СП 50</text>
              {legendLines.map((line, lIdx) => (
                <text key={lIdx} x={lIdx === 0 ? 26 : 62} y={legendStartY + lIdx * 16} fontSize="11" fill="#475569">{line}</text>
              ))}
            </svg>
          </div>
          <div className="thermal-swipe-hint">Проведите пальцем по чертежу влево/вправо для просмотра всех деталей</div>
        </div>
      );
    }

    // Horizontal Slab / Roof Cross-Section + Synchronized Vertical Temperature & Dew-Point Graph
    const W = 900;
    const slabX = 95;
    const slabW = 335;
    const yStart = 88;
    const slabSpan = 250;
    const graphX = 535;
    const graphW = 325;
    const legendLines = wrapLayerLegendLines(res.layerBreakdown, 'Слои (сверху вниз): ', 92);
    const legendStartY = 458;
    const H = legendStartY + Math.max(1, legendLines.length) * 16 + 10;
    const toXTemp = (tC: number) => graphX + ((tC - tMin) / Math.max(1e-6, tMax - tMin)) * graphW;

    const tempPolyline = res.profilePoints.map(p => `${toXTemp(p.tempC).toFixed(1)},${mapThicknessToCoord(p.xMm, slabSpan, yStart).toFixed(1)}`).join(' ');
    const dewPolyline = res.profilePoints.map(p => `${toXTemp(p.dewPointC).toFixed(1)},${mapThicknessToCoord(p.xMm, slabSpan, yStart).toFixed(1)}`).join(' ');

    const encTitle = enclosureType === 'roof' ? 'покрытия / кровли' : enclosureType === 'slab-attic' ? 'чердачного перекрытия' : 'перекрытия';

    return (
      <div className="structural-diagram-card" style={{ marginTop: 14 }}>
        <div className="structural-diagram-bar">
          <span>Разрез {encTitle} (мм), t(y) и точка росы · Толщина {fmt(totalMm, 0)} мм</span>
          <span className={`status-pill ${s8Passes ? 'verified' : 'warning'}`}>{s8StatusText}</span>
        </div>
        <div className="thermal-svg-scroll">
          <svg ref={thermalSvgRef} viewBox={`0 0 ${W} ${H}`} className="structural-svg thermal-svg" style={{ background: '#ffffff', color: '#0f172a' }} role="img" aria-label="Разрез перекрытия с температурой и точкой росы">
            {hatchPatterns}
            <rect width={W} height={H} fill="#ffffff" />

            {/* Indoor / Outdoor bands */}
            <rect x={slabX} y={24} width={slabW} height={52} fill="#fff7ed" stroke="#fed7aa" rx={5} />
            <text x={slabX + slabW / 2} y={46} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#9a3412">
              ПОМЕЩЕНИЕ: tв = {tIn}°C · φв = {rhIn}% · tр = {fmt(res.dewPointC, 1)}°C
            </text>
            <text x={slabX + slabW / 2} y={66} textAnchor="middle" fontSize="11" fill="#7c2d12">Внутренняя поверхность τв = {fmt(res.tempInnerSurfaceC, 1)} °C</text>

            <rect x={slabX} y={yStart + slabSpan + 12} width={slabW} height={46} fill="#eff6ff" stroke="#bfdbfe" rx={5} />
            <text x={slabX + slabW / 2} y={yStart + slabSpan + 39} textAnchor="middle" fontSize="12" fontWeight="700" fill="#1e3a8a">
              НАРУЖНАЯ СРЕДА / ПОДПОЛЬЕ: tн = {tOut}°C · φн = {rhOut}%
            </text>

            {/* Horizontal layers stacked top-to-bottom with staggered circle & thickness labels */}
            {(() => {
              let yCurr = yStart;
              let lastLeftCircleY = -100;
              let lastRightDimY = -100;
              return res.layerBreakdown.map((l, idx) => {
                const lh = visualWidths[idx];
                const meta = LAYER_COLORS[l.hatch];
                const yMid = yCurr + lh / 2;
                const staggerCircle = yMid - lastLeftCircleY < 24;
                const cx = staggerCircle ? 60 : 30;
                if (!staggerCircle) lastLeftCircleY = yMid;
                const staggerDim = yMid - lastRightDimY < 16;
                const dimX = staggerDim ? slabX + slabW + 52 : slabX + slabW + 8;
                if (!staggerDim) lastRightDimY = yMid;
                const el = (
                  <g key={idx}>
                    <rect x={slabX} y={yCurr} width={slabW} height={lh} fill={`url(#${meta.patId})`} stroke="#0f172a" strokeWidth={1.6} />
                    <line x1={slabX + slabW} y1={yCurr + lh} x2={graphX + graphW} y2={yCurr + lh} stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth={1} />
                    <line x1={cx + 10} y1={yMid} x2={slabX} y2={yMid} stroke="#334155" strokeWidth={1} />
                    <circle cx={cx} cy={yMid} r={10.5} fill="#ffffff" stroke="#0f172a" strokeWidth={1.6} />
                    <text x={cx} y={yMid + 4} textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#0f172a">{idx + 1}</text>
                    <text x={dimX} y={yMid + 4} fontSize="11" fontWeight="700" fill="#0f172a">{l.thicknessMm} мм</text>
                  </g>
                );
                yCurr += lh;
                return el;
              });
            })()}

            {/* Temperature Graph Frame */}
            <rect x={graphX} y={yStart} width={graphW} height={slabSpan} fill="#f8fafc" stroke="#94a3b8" strokeWidth={1.2} />
            <text x={graphX + graphW / 2} y={46} textAnchor="middle" fontSize="13" fontWeight="700" fill="#0f172a">
              Распределение t(y) и точки росы tр(y)
            </text>
            <text x={toXTemp(tMin)} y={74} textAnchor="middle" fontSize="10.5" fill="#1e40af">{fmt(tMin, 0)}°C</text>
            <text x={toXTemp(tMax)} y={74} textAnchor="middle" fontSize="10.5" fill="#9a3412">{fmt(tMax, 0)}°C</text>
            {0 >= tMin && 0 <= tMax && (
              <>
                <line x1={toXTemp(0)} y1={yStart} x2={toXTemp(0)} y2={yStart + slabSpan} stroke="#64748b" strokeDasharray="3 3" strokeWidth={1} />
                <text x={toXTemp(0)} y={74} textAnchor="middle" fontSize="10.5" fill="#475569">0°C</text>
              </>
            )}
            <line x1={toXTemp(res.dewPointC)} y1={yStart} x2={toXTemp(res.dewPointC)} y2={yStart + slabSpan} stroke="#0284c7" strokeDasharray="6 4" strokeWidth={1.4} />

            {/* Indicative t5 condensation zone highlight */}
            {res.condensationZoneMm && (() => {
              const yC1 = mapThicknessToCoord(res.condensationZoneMm.startMm, slabSpan, yStart);
              const yC2 = mapThicknessToCoord(res.condensationZoneMm.endMm, slabSpan, yStart);
              const ch = Math.max(6, yC2 - yC1);
              return (
                <g>
                  <rect x={slabX} y={yC1} width={slabW} height={ch} fill="url(#pat-condense)" stroke="#0284c7" strokeWidth={1.8} />
                  <rect x={graphX} y={yC1} width={graphW} height={ch} fill="url(#pat-condense)" stroke="#0284c7" strokeWidth={1.4} />
                </g>
              );
            })()}

            {/* Section 8 plane across slab & graph */}
            {s8 && s8.applicable && s8.planeLocationKind !== 'outer-surface' && (() => {
              const yP = mapThicknessToCoord(s8.planePositionMm, slabSpan, yStart);
              const planeColor = s8.passesMoistureProtection ? '#15803d' : '#b45309';
              return (
                <g>
                  <line x1={slabX} y1={yP} x2={graphX + graphW} y2={yP} stroke={planeColor} strokeWidth={2.2} strokeDasharray="7 3 2 3" />
                  <rect x={slabX + 8} y={Math.max(yStart + 4, yP - 20)} width={174} height={18} rx={3} fill={planeColor} />
                  <text x={slabX + 95} y={Math.max(yStart + 16, yP - 8)} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#ffffff">
                    Плоск. Разд. 8 ({fmt(s8.planePositionMm, 0)} мм)
                  </text>
                </g>
              );
            })()}

            <polyline points={dewPolyline} fill="none" stroke="#0284c7" strokeWidth={2.2} strokeDasharray="5 3" />
            <polyline points={tempPolyline} fill="none" stroke="#dc2626" strokeWidth={3.2} />

            {(() => {
              let prevBy = -100;
              let shiftRight = false;
              return res.boundaries.map((b, idx) => {
                const bx = toXTemp(b.tempC);
                const by = mapThicknessToCoord(b.xMm, slabSpan, yStart);
                if (by - prevBy < 15) shiftRight = !shiftRight;
                else shiftRight = false;
                prevBy = by;
                const tx = shiftRight ? Math.min(graphX + graphW - 36, bx + 42) : Math.min(graphX + graphW - 36, bx + 8);
                return (
                  <g key={idx}>
                    <circle cx={bx} cy={by} r={4.2} fill="#dc2626" stroke="#ffffff" strokeWidth={1.5} />
                    <text x={tx} y={by + 4} fontSize="10.5" fontWeight="700" fill="#991b1b">{fmt(b.tempC, 1)}°</text>
                  </g>
                );
              });
            })()}

            {res.dewPointPositionMm !== null && (() => {
              const yDp = mapThicknessToCoord(res.dewPointPositionMm, slabSpan, yStart);
              const xDp = toXTemp(res.dewPointC);
              return (
                <g>
                  <line x1={slabX} y1={yDp} x2={graphX + graphW} y2={yDp} stroke="#0284c7" strokeWidth={1.4} strokeDasharray="3 3" />
                  <circle cx={xDp} cy={yDp} r={6} fill="#0284c7" stroke="#ffffff" strokeWidth={2} />
                  <text x={graphX + 8} y={Math.max(yStart + 14, yDp - 6)} fontSize="11" fontWeight="700" fill="#0369a1">
                    t(y)=tр {fmt(res.dewPointC, 1)}°C ({fmt(res.dewPointPositionMm, 0)} мм)
                  </text>
                </g>
              );
            })()}

            {/* Legend */}
            <line x1={18} y1={416} x2={W - 18} y2={416} stroke="#cbd5e1" strokeWidth={1} />
            <line x1={26} y1={436} x2={58} y2={436} stroke="#dc2626" strokeWidth={3} />
            <text x={64} y={440} fontSize="11.5" fontWeight="600" fill="#0f172a">Температура t(y), °C</text>
            <line x1={220} y1={436} x2={252} y2={436} stroke="#0284c7" strokeWidth={2.2} strokeDasharray="5 3" />
            <text x={258} y={440} fontSize="11.5" fontWeight="600" fill="#0369a1">Точка росы tр(y)</text>
            <line x1={405} y1={436} x2={437} y2={436} stroke={s8Passes ? '#15803d' : '#b45309'} strokeWidth={2.2} strokeDasharray="7 3 2 3" />
            <text x={443} y={440} fontSize="11.5" fontWeight="600" fill={s8Passes ? '#15803d' : '#b45309'}>Плоскость Разд. 8 СП 50</text>
            {legendLines.map((line, lIdx) => (
              <text key={lIdx} x={lIdx === 0 ? 26 : 136} y={legendStartY + lIdx * 16} fontSize="11" fill="#475569">{line}</text>
            ))}
          </svg>
        </div>
        <div className="thermal-swipe-hint">Проведите пальцем по чертежу влево/вправо для просмотра всех деталей</div>
      </div>
    );
  };

  const activeChecklist = QUALITY_CHECKLISTS.find(c => c.id === chkId) ?? QUALITY_CHECKLISTS[0];
  const checkedCount = activeChecklist.items.filter((_, idx) => checkedMap[`${chkId}:${idx}`]).length;

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">СТРОИТЕЛЬНЫЕ МОДУЛИ · СП 50.13330.2024 И СП 131.13330.2025 «ТЕПЛОРАСЧЁТ»</span>
          <h3>Специализированные калькуляторы, теплотехника и чек-листы</h3>
        </div>
      </div>

      <div className="field-tab-bar" style={{ marginTop: 10 }}>
        <button className={`field-tab-btn ${sub === 'thermal-sp50' ? 'active' : ''}`} onClick={() => setSub('thermal-sp50')}><Thermometer size={15} /> ТеплоРасчёт СП 50.2024</button>
        <button className={`field-tab-btn ${sub === 'roof' ? 'active' : ''}`} onClick={() => setSub('roof')}><Home size={15} /> Кровля</button>
        <button className={`field-tab-btn ${sub === 'facade' ? 'active' : ''}`} onClick={() => setSub('facade')}><Flame size={15} /> Фасад</button>
        <button className={`field-tab-btn ${sub === 'finish' ? 'active' : ''}`} onClick={() => setSub('finish')}><PaintBucket size={15} /> Отделка</button>
        <button className={`field-tab-btn ${sub === 'mep' ? 'active' : ''}`} onClick={() => setSub('mep')}><Wind size={15} /> Сети</button>
        <button className={`field-tab-btn ${sub === 'electric' ? 'active' : ''}`} onClick={() => setSub('electric')}><Zap size={15} /> Электрика</button>
        <button className={`field-tab-btn ${sub === 'heat-loss' ? 'active' : ''}`} onClick={() => setSub('heat-loss')}>Теплопотери и радиаторы</button>
        <button className={`field-tab-btn ${sub === 'ventilation' ? 'active' : ''}`} onClick={() => setSub('ventilation')}>Вентиляция</button>
        <button className={`field-tab-btn ${sub === 'water-supply' ? 'active' : ''}`} onClick={() => setSub('water-supply')}>Водоснабжение</button>
        <button className={`field-tab-btn ${sub === 'checklist' ? 'active' : ''}`} onClick={() => setSub('checklist')}><CheckSquare size={15} /> Чек-листы</button>
      </div>

      {sub === 'thermal-sp50' && (
        <>
          <div className="info-banner" style={{ marginBottom: 12 }}>
            <b>Нормативы СП 131.13330.2025 (табл. 5.1, 7.1, 11.1) и СП 50.13330.2024 (табл. 1–3, разд. 8).</b> По умолчанию применены расчётные теплотехнические характеристики для <b>условий эксплуатации Б</b> (в запас, прим. к табл. 2); при необходимости переключите на режим А или «Авто» и обновите λ слоёв. Все значения справочные и редактируются вручную.
          </div>

          <SpExampleCard
            example={SP_EXAMPLES['thermal-wall-sp50']}
            onApply={applyThermalExample}
            applied={appliedExampleId === 'thermal-wall-sp50'}
            actualValues={computed.ok && computed.kind === 'thermal-sp50'
              ? { rTotal: computed.res.rTotal, rNormRequired: sp50Req.rNormRequired }
              : {}}
          />

          <div className="thermal-search-box">
            <div className="field-inline-head">
              <label style={{ fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Search size={14} /> Быстрый поиск города (всего в каталоге: {SP131_2025_CITIES.length})
              </label>
              {cityQuery && (
                <button type="button" className="text-button" onClick={() => setCityQuery('')}>Сбросить поиск</button>
              )}
            </div>
            <input
              type="search"
              className="thermal-search-input"
              placeholder="Начните вводить город или регион (например: Казань, Крым, Тюмень, Сочи)…"
              value={cityQuery}
              onChange={e => setCityQuery(e.target.value)}
            />
            {cityQuery.trim().length > 0 && (
              <div className="quick-chip-row" style={{ margin: '4px 0 0' }}>
                {filteredCities.slice(0, 8).map(c => (
                  <button
                    key={c.id}
                    type="button"
                    className="quick-chip"
                    onClick={() => { handleCitySelect(c.id); setCityQuery(''); }}
                  >
                    <b>{c.name}</b>{c.region ? ` · ${c.region}` : ''} · t5={c.t5_092C}°C
                  </button>
                ))}
                {filteredCities.length === 0 && (
                  <span style={{ fontSize: 12, color: 'var(--text-secondary, #94a3b8)' }}>Совпадений нет — используйте «Ручной ввод» в списке ниже.</span>
                )}
              </div>
            )}
          </div>

          {selectedCityObj?.humidityZoneNote && (
            <div className="thermal-zone-note">
              <b>Пограничная зона по Прил. А СП 50.13330.2024 ({selectedCityObj.name}):</b> {selectedCityObj.humidityZoneNote}
            </div>
          )}

          <div className="form-grid mobile-single-col">
            <label>Город строительства (СП 131.13330.2025)
              <select value={cityId} onChange={e => handleCitySelect(e.target.value)}>
                {THERMAL_ZONE_GROUP_ORDER.map(grp => {
                  const groupCities = filteredCities.filter(c => c.humidityZone === grp.zone);
                  if (!groupCities.length) return null;
                  return (
                    <optgroup key={grp.zone} label={grp.label}>
                      {groupCities.map(c => (
                        <option key={c.id} value={c.id}>
                          {c.name}{c.region ? ` (${c.region})` : ''} · t5={c.t5_092C}°C, z={c.zOt8Days} сут
                        </option>
                      ))}
                    </optgroup>
                  );
                })}
                <option value="custom">Задать параметры города вручную</option>
              </select>
            </label>
            <label>Тип ограждения
              <select value={enclosureType} onChange={e => handleEnclosureChange(e.target.value as ThermalEnclosureType)}>
                <option value="wall">Наружная стена (чертёж вертикально)</option>
                <option value="slab-attic">Чердачное перекрытие (п. 8.2 ф. 8.6, αн=12)</option>
                <option value="slab-basement">Перекрытие над подвалом / техподпольем (αн=6)</option>
                <option value="slab-passage">Перекрытие над проездом (αн=23)</option>
                <option value="roof">Покрытие / совмещённая кровля (αн=23)</option>
              </select>
            </label>
            <label>Категория здания (табл. 3 СП 50.2024)
              <select value={buildingCategory} onChange={e => handleCategoryChange(e.target.value as ThermalBuildingCategory)}>
                <option value="cat1-residential">1. Жилые, гостиницы (≤ 8 °C)</option>
                <option value="cat1-social10">1. ДОО, школы, больницы (≤ 10 °C)</option>
                <option value="cat2-public">2. Общественные, админ. (интерп. табл. 3 для покр./перекр.)</option>
                <option value="cat3-industrial">3. Производственные</option>
              </select>
            </label>
            <label>Зона влажности района (Прил. А)
              <select value={humidityZone} onChange={e => setHumidityZone(e.target.value as ThermalHumidityZone)}>
                <option value="dry">Сухая зона (3)</option>
                <option value="normal">Нормальная зона (2)</option>
                <option value="wet">Влажная зона (1)</option>
              </select>
            </label>

            <label>t внутренняя tв, °C<input inputMode="decimal" value={tIn} onChange={e => setTIn(e.target.value)} /></label>
            <label>Влажность внутри φв, %<input inputMode="decimal" value={rhIn} onChange={e => setRhIn(e.target.value)} /></label>
            <label>t холодной пятидневки (0,92), °C<input inputMode="decimal" value={tOut} onChange={e => { setCityId('custom'); setTOut(e.target.value); }} /></label>
            <label>Влажность снаружи (холод. мес.), %<input inputMode="decimal" value={rhOut} onChange={e => { setCityId('custom'); setRhOut(e.target.value); }} /></label>
            <label>Ср. t отопит. периода tот, °C<input inputMode="decimal" value={tOt} onChange={e => { setCityId('custom'); setTOt(e.target.value); }} /></label>
            <label>Длит. отопит. периода zот, сут<input inputMode="numeric" value={zOt} onChange={e => { setCityId('custom'); setZOt(e.target.value); }} /></label>
            <label>Условия эксплуатации (табл. 2)
              <select value={condModeOverride} onChange={e => handleCondModeChange(e.target.value as 'auto' | 'A' | 'B')}>
                <option value="B">Б — по умолчанию (в запас)</option>
                <option value="auto">Авто ({opMode.roomRegimeLabel} → условия {opMode.operatingCondition})</option>
                <option value="A">А — принудительно</option>
              </select>
              <button
                type="button"
                className="text-button"
                style={{ justifySelf: 'start', marginTop: 4, fontSize: 11.5 }}
                onClick={() => syncLambdasToCondition(opMode.effectiveCondition, false)}
              >
                Обновить λ каталожных слоёв по «{opMode.effectiveCondition}»
              </button>
            </label>
            <label>Региональный коэфф. mp (≥ {sp50Req.mpMinAllowed})<input inputMode="decimal" value={mpManual} onChange={e => setMpManual(e.target.value)} /></label>
            <label>Коэфф. однородности r (≤ 1.0)<input inputMode="decimal" value={rHomog} onChange={e => setRHomog(e.target.value)} /></label>
            <label>α внутр. / α наруж., Вт/(м²·°C)
              <div style={{ display: 'flex', gap: 6 }}>
                <input inputMode="decimal" aria-label="alpha inside" value={alphaIn} onChange={e => setAlphaIn(e.target.value)} />
                <input inputMode="decimal" aria-label="alpha outside" value={alphaOut} onChange={e => setAlphaOut(e.target.value)} />
              </div>
              <div className="quick-chip-row" style={{ margin: '4px 0 0' }}>
                {[
                  { v: '6', lbl: '6 подвал' },
                  { v: '12', lbl: '12 чердак' },
                  { v: '17', lbl: '17 вентфасад' },
                  { v: '23', lbl: '23 улица' },
                ].map(ch => (
                  <button
                    key={ch.v}
                    type="button"
                    className="quick-chip"
                    style={{ minHeight: 28, padding: '3px 8px', fontSize: 11 }}
                    onClick={() => setAlphaOut(ch.v)}
                  >
                    αн={ch.lbl}
                  </button>
                ))}
              </div>
            </label>
            <label>R_норм ручной (пусто = авто {sp50Req.rNormRequired})<input inputMode="decimal" value={rReqManual} onChange={e => setRReqManual(e.target.value)} placeholder={`Авто: ${sp50Req.rNormRequired}`} /></label>
          </div>

          <div style={{ marginTop: 10 }}>
            <button
              type="button"
              className="secondary-button compact-button"
              onClick={() => setShowSection8Climate(v => !v)}
            >
              {showSection8Climate ? 'Скрыть климат Раздела 8' : 'Параметры Раздела 8 СП 50 (z0, t_отр, e_отр, e_год)'}
            </button>
            {showSection8Climate && (
              <div className="form-grid mobile-single-col" style={{ marginTop: 8 }}>
                <label>Длит. периода с t &lt; 0 °C (z0), сут
                  <input inputMode="numeric" value={z0Manual} onChange={e => setZ0Manual(e.target.value)} />
                </label>
                <label>Ср. температура t_н,отр, °C
                  <input inputMode="decimal" value={tNegManual} onChange={e => setTNegManual(e.target.value)} />
                </label>
                <label>Ср. давление пара e_н,отр, Па
                  <input inputMode="numeric" value={eNegManual} onChange={e => setENegManual(e.target.value)} />
                </label>
                <label>Среднегодовое e_н,год, Па
                  <input inputMode="numeric" value={eYearManual} onChange={e => setEYearManual(e.target.value)} />
                </label>
              </div>
            )}
          </div>

          <div className="field-inline-head" style={{ marginTop: 14, marginBottom: 8 }}>
            <h4 style={{ margin: 0 }}>Слои конструкции (от тёплого помещения наружу / сверху вниз)</h4>
            <button
              type="button"
              className="secondary-button compact-button"
              onClick={() => setMaterialSearchOpen(v => !v)}
            >
              <Search size={14} /> {materialSearchOpen ? 'Свернуть поиск материалов' : `Поиск материала из каталога (${SP50_THERMAL_MATERIALS.length})`}
            </button>
          </div>

          {materialSearchOpen && (
            <div className="thermal-search-box">
              <div className="field-inline-head">
                <input
                  type="search"
                  className="thermal-search-input"
                  style={{ flex: '1 1 240px' }}
                  placeholder="Поиск по материалам (газобетон, ЭППС, минвата, PIR, кирпич, пароизоляция)…"
                  value={materialQuery}
                  onChange={e => setMaterialQuery(e.target.value)}
                />
                <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  Заменять слой №:
                  <select
                    value={Math.min(targetLayerIdx, Math.max(0, layers.length - 1))}
                    onChange={e => setTargetLayerIdx(Number(e.target.value))}
                    style={{ height: 34, borderRadius: 6, padding: '0 8px' }}
                  >
                    {layers.map((l, idx) => (
                      <option key={idx} value={idx}>№ {idx + 1} ({l.name.slice(0, 22)})</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="quick-chip-row" style={{ margin: '2px 0' }}>
                <button
                  type="button"
                  className="quick-chip"
                  style={{ minHeight: 30, padding: '4px 10px', fontSize: 11.5, borderColor: materialCatFilter === 'all' ? '#60a5fa' : undefined }}
                  onClick={() => setMaterialCatFilter('all')}
                >
                  Все ({SP50_THERMAL_MATERIALS.length})
                </button>
                {THERMAL_MATERIAL_CATEGORY_ORDER.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    className="quick-chip"
                    style={{ minHeight: 30, padding: '4px 10px', fontSize: 11.5, borderColor: materialCatFilter === cat ? '#60a5fa' : undefined }}
                    onClick={() => setMaterialCatFilter(cat)}
                  >
                    {THERMAL_MATERIAL_CATEGORY_LABELS[cat]}
                  </button>
                ))}
              </div>
              <div className="thermal-mat-results">
                {filteredMaterials.map(m => (
                  <div key={m.id} className="thermal-mat-row">
                    <div style={{ flex: '1 1 280px' }}>
                      <b>{m.name}</b>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary, #94a3b8)' }}>
                        ρ={m.densityKgM3} кг/м³ · λБ={m.lambdaB} / λА={m.lambdaA} · μ={m.muMgMhPa} · Δw={m.deltaWMaxPct}%
                        {m.vaporResistanceRvp ? ` · Rп=${m.vaporResistanceRvp}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => applyMaterialToLayer(Math.min(targetLayerIdx, layers.length - 1), m.id)}
                      >
                        Заменить №{Math.min(targetLayerIdx, layers.length - 1) + 1}
                      </button>
                      <button
                        type="button"
                        className="primary-button compact-button"
                        onClick={() => addLayerFromMaterial(m.id)}
                      >
                        + Слой
                      </button>
                    </div>
                  </div>
                ))}
                {filteredMaterials.length === 0 && (
                  <div style={{ fontSize: 12, padding: 6, color: 'var(--text-secondary, #94a3b8)' }}>Материалы не найдены — проверьте запрос или сбросьте фильтр.</div>
                )}
              </div>
            </div>
          )}

          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>№</th><th>Выбор из каталога ({SP50_THERMAL_MATERIALS.length})</th><th>Название слоя</th><th>δ, мм</th><th>λ, Вт/(м·°C)</th><th>μ, мг/(м·ч·Па)</th><th></th></tr></thead>
              <tbody>
                {layers.map((l, idx) => (
                  <tr key={idx}>
                    <td><b>{idx + 1}</b></td>
                    <td>
                      <select
                        aria-label={`Материал слоя ${idx + 1}`}
                        value={l.materialId ?? ''}
                        onChange={e => applyMaterialToLayer(idx, e.target.value)}
                      >
                        <option value="">— свой материал —</option>
                        {THERMAL_MATERIAL_CATEGORY_ORDER.map(cat => (
                          <optgroup key={cat} label={THERMAL_MATERIAL_CATEGORY_LABELS[cat]}>
                            {SP50_THERMAL_MATERIALS.filter(m => m.category === cat).map(m => (
                              <option key={m.id} value={m.id}>
                                {m.name} (λ{opMode.effectiveCondition}={opMode.effectiveCondition === 'A' ? m.lambdaA : m.lambdaB})
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </td>
                    <td><input style={{ minWidth: 230 }} value={l.name} aria-label={`Название слоя ${idx + 1}`} onChange={e => setLayers(old => old.map((x, i) => i === idx ? { ...x, name: e.target.value } : x))} /></td>
                    <td><LayerNumberField value={l.thicknessMm} label={`Толщина слоя ${idx + 1}, мм`} width={86} step={0.5} onCommit={next => setLayers(old => old.map((x, i) => i === idx ? { ...x, thicknessMm: next } : x))} /></td>
                    <td><LayerNumberField value={l.lambdaWMK} label={`Коэффициент теплопроводности слоя ${idx + 1}`} width={86} step={0.005} onCommit={next => setLayers(old => old.map((x, i) => i === idx ? { ...x, lambdaWMK: next } : x))} /></td>
                    <td><LayerNumberField value={l.muMgMhPa ?? 0.12} label={`Коэффициент паропроницаемости слоя ${idx + 1}`} width={86} step={0.005} onCommit={next => setLayers(old => old.map((x, i) => i === idx ? { ...x, muMgMhPa: next } : x))} /></td>
                    <td>{layers.length > 1 && <button className="text-button" onClick={() => setLayers(old => old.filter((_, i) => i !== idx))}>Удалить</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="section-actions" style={{ marginTop: 8 }}>
            <button
              className="secondary-button compact-button"
              onClick={() => addLayerFromMaterial('mineral-wool-facade')}
            >
              + Добавить слой утеплителя
            </button>
          </div>
        </>
      )}

      {sub === 'roof' && (
        <div className="form-grid">
          <label>Ширина здания, м<input inputMode="decimal" value={rWidth} onChange={e => setRWidth(e.target.value)} /></label>
          <label>Длина кровли, м<input inputMode="decimal" value={rLen} onChange={e => setRLen(e.target.value)} /></label>
          <label>Угол ската, °<input inputMode="decimal" value={rPitch} onChange={e => setRPitch(e.target.value)} /></label>
          <label>Карнизный свес, м<input inputMode="decimal" value={rEave} onChange={e => setREave(e.target.value)} /></label>
          <label>Шаг стропил, м<input inputMode="decimal" value={rStep} onChange={e => setRStep(e.target.value)} /></label>
          <label>Шаг обрешётки, м<input inputMode="decimal" value={rPurlin} onChange={e => setRPurlin(e.target.value)} /></label>
        </div>
      )}

      {sub === 'facade' && (
        <div className="form-grid">
          <label>Площадь стен общая, м²<input inputMode="decimal" value={fGross} onChange={e => setFGross(e.target.value)} /></label>
          <label>Вычет проёмов, м²<input inputMode="decimal" value={fOpen} onChange={e => setFOpen(e.target.value)} /></label>
          <label>Толщина утеплителя, мм<input inputMode="numeric" value={fThick} onChange={e => setFThick(e.target.value)} /></label>
        </div>
      )}

      {sub === 'finish' && (
        <div className="form-grid">
          <label>Площадь отделки, м²<input inputMode="decimal" value={finArea} onChange={e => setFinArea(e.target.value)} /></label>
          <label>Ширина плитки, мм<input inputMode="numeric" value={tileW} onChange={e => setTileW(e.target.value)} /></label>
          <label>Высота плитки, мм<input inputMode="numeric" value={tileH} onChange={e => setTileH(e.target.value)} /></label>
          <label>Запас на подрезку, %<input inputMode="numeric" value={finWaste} onChange={e => setFinWaste(e.target.value)} /></label>
        </div>
      )}

      {sub === 'mep' && (
        <div className="form-grid">
          <label>Среда<select value={mMedium} onChange={e => setMMedium(e.target.value as 'water' | 'air')}><option value="water">Водопровод / теплосеть</option><option value="air">Вентиляция (воздуховод)</option></select></label>
          <label>Расход, м³/ч<input inputMode="decimal" value={mFlow} onChange={e => setMFlow(e.target.value)} /></label>
          <label>Внутренний диаметр, мм<input inputMode="decimal" value={mDia} onChange={e => setMDia(e.target.value)} /></label>
        </div>
      )}

      {sub === 'electric' && (
        <div className="form-grid">
          <label>Мощность P, кВт<input inputMode="decimal" value={elP} onChange={e => setElP(e.target.value)} /></label>
          <label>Сеть<select value={elPhases} onChange={e => setElPhases(Number(e.target.value) as 1 | 3)}><option value={3}>3 фазы (380 В)</option><option value={1}>1 фаза (220 В)</option></select></label>
          <label>Длина трассы, м<input inputMode="decimal" value={elLen} onChange={e => setElLen(e.target.value)} /></label>
          <label>Сечение жилы, мм²<input inputMode="decimal" value={elS} onChange={e => setElS(e.target.value)} /></label>
          <label>Материал<select value={elCond} onChange={e => setElCond(e.target.value as 'copper' | 'aluminum')}><option value="copper">Медь</option><option value="aluminum">Алюминий</option></select></label>
        </div>
      )}

      {sub === 'heat-loss' && (
        <>
          <SpExampleCard
            example={SP_EXAMPLES['heat-loss-room']}
            onApply={applyHeatLossExample}
            applied={appliedExampleId === 'heat-loss-room'}
            actualValues={computed.ok && computed.kind === 'heat-loss'
              ? { totalLoss: computed.res.rooms[0]?.totalLossW, devices: computed.res.rooms[0]?.deviceCount }
              : {}}
          />
          <div className="form-grid">
            <CityClimatePicker
              label="Город (СП 131 · расчётная температура холодного периода)"
              wide
              value={hlCityId || undefined}
              options={CITY_CLIMATE_WITH_SP131}
              onSelect={city => {
                setHlCityId(city.id);
                if (city.t5_092C !== undefined) setHlTout(String(city.t5_092C));
              }}
              placeholder="Например: Москва, Казань, Якутск…"
              hint="t₅ (наиболее холодная пятидневка 0,92) подставлена по СП 131.13330; поле t_н можно править вручную."
            />
            <label>Расчётная температура наружного воздуха t_н, °C<input inputMode="decimal" value={hlTout} onChange={e => setHlTout(e.target.value)} /></label>
            <label>R теплопередаче стен, м²·°C/Вт<input inputMode="decimal" value={hlRwall} onChange={e => setHlRwall(e.target.value)} /></label>
            <label>R теплопередаче окон, м²·°C/Вт<input inputMode="decimal" value={hlRwin} onChange={e => setHlRwin(e.target.value)} /></label>
            <label>R теплопередаче покрытия, м²·°C/Вт<input inputMode="decimal" value={hlRroof} onChange={e => setHlRroof(e.target.value)} /></label>
            <label>Температура подачи t_п, °C<input inputMode="decimal" value={hlSupply} onChange={e => setHlSupply(e.target.value)} /></label>
            <label>Температура обратки t_о, °C<input inputMode="decimal" value={hlReturn} onChange={e => setHlReturn(e.target.value)} /></label>
            <label>Запас на подбор приборов, %<input inputMode="decimal" value={hlReserve} onChange={e => setHlReserve(e.target.value)} /></label>
            <label className="form-wide">Отопительный прибор
              <select value={hlHeater} onChange={e => setHlHeater(e.target.value as HeaterKind)}>
                {(Object.keys(HEATER_PRESETS) as HeaterKind[]).map(k => <option key={k} value={k}>{HEATER_PRESETS[k].label}</option>)}
              </select>
            </label>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Площади вводятся по помещениям: наружные стены без окон, окна, покрытие (перекрытие над холодным); кратности — инфильтрация и вентиляция, 1/ч.
          </p>
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead>
                <tr><th>Помещение</th><th>t_в, °C</th><th>V, м³</th><th>Стены, м²</th><th>Окна, м²</th><th>Покрытие, м²</th><th>Инфильтр., 1/ч</th><th>Вентил., 1/ч</th><th /></tr>
              </thead>
              <tbody>
                {hlRooms.map((row, index) => (
                  <tr key={row.id}>
                    <td><input style={{ minWidth: 130 }} aria-label={`Помещение ${index + 1}: наименование`} value={row.name} onChange={e => patchHlRoom(row.id, { name: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 62 }} aria-label={`Помещение ${index + 1}: t_в, °C`} value={row.indoorTempC} onChange={e => patchHlRoom(row.id, { indoorTempC: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: объём, м³`} value={row.volumeM3} onChange={e => patchHlRoom(row.id, { volumeM3: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: стены, м²`} value={row.wallAreaM2} onChange={e => patchHlRoom(row.id, { wallAreaM2: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: окна, м²`} value={row.windowAreaM2} onChange={e => patchHlRoom(row.id, { windowAreaM2: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: покрытие, м²`} value={row.roofAreaM2} onChange={e => patchHlRoom(row.id, { roofAreaM2: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: инфильтрация, 1/ч`} value={row.infiltrationAch} onChange={e => patchHlRoom(row.id, { infiltrationAch: e.target.value })} /></td>
                    <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: вентиляция, 1/ч`} value={row.ventilationAch} onChange={e => patchHlRoom(row.id, { ventilationAch: e.target.value })} /></td>
                    <td><button type="button" className="secondary-button compact-button" onClick={() => removeHlRoom(row.id)} aria-label={`Удалить помещение ${row.name}`}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="section-actions" style={{ marginTop: 8 }}>
            <button type="button" className="secondary-button" onClick={addHlRoom}><Plus size={15} /> Добавить помещение</button>
          </div>
        </>
      )}

      {sub === 'ventilation' && (
        <>
          <div className="field-tab-bar" style={{ marginTop: 4 }}>
            <button className={`field-tab-btn ${vnMode === 'exchange' ? 'active' : ''}`} onClick={() => setVnMode('exchange')}>Воздухообмен</button>
            <button className={`field-tab-btn ${vnMode === 'natural-draft' ? 'active' : ''}`} onClick={() => setVnMode('natural-draft')}>Естественная тяга</button>
            <button className={`field-tab-btn ${vnMode === 'branch-balance' ? 'active' : ''}`} onClick={() => setVnMode('branch-balance')}>Увязка ветвей</button>
          </div>
          {vnMode === 'exchange' && (
            <SpExampleCard
              example={SP_EXAMPLES['ventilation-air-exchange']}
              onApply={applyVentilationExample}
              applied={appliedExampleId === 'ventilation-air-exchange'}
              actualValues={computed.ok && computed.kind === 'ventilation' ? {
                supplyFlow: computed.res.rooms[0]?.supplyFlowM3PerHour,
                heatGainFlow: computed.res.rooms[0]?.heatGainFlowM3PerHour,
                diameter: computed.res.rooms[0]?.designDiameterMm,
              } : {}}
            />
          )}
          {vnMode === 'exchange' ? (
            <>
              <div className="form-grid">
                <label>Температура приточного воздуха t_пр, °C<input inputMode="decimal" value={vnSupplyT} onChange={e => setVnSupplyT(e.target.value)} /></label>
                <label>Температура удаляемого воздуха t_у, °C<input inputMode="decimal" value={vnExtractT} onChange={e => setVnExtractT(e.target.value)} /></label>
                <label>Допустимая скорость v_max, м/с<input inputMode="decimal" value={vnMaxV} onChange={e => setVnMaxV(e.target.value)} /></label>
                <label>Сумма КМС ветви Σζ<input inputMode="decimal" value={vnZeta} onChange={e => setVnZeta(e.target.value)} /></label>
              </div>
              <p className="muted-copy" style={{ marginTop: 8 }}>
                Расход воздуха — максимум из расчёта по кратностям и по теплоизбыткам; сечение круглого воздуховода подбирается по допустимой скорости из стандартного ряда, потери давления — по формуле Альтшуля.
              </p>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Помещение</th><th>V, м³</th><th>Приток, 1/ч</th><th>Вытяжка, 1/ч</th><th>Теплоизбытки, Вт</th><th>Длина ветви, м</th><th /></tr>
                  </thead>
                  <tbody>
                    {vnRooms.map((row, index) => (
                      <tr key={row.id}>
                        <td><input style={{ minWidth: 130 }} aria-label={`Помещение ${index + 1}: наименование`} value={row.name} onChange={e => patchVnRoom(row.id, { name: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 68 }} aria-label={`Помещение ${index + 1}: объём, м³`} value={row.volumeM3} onChange={e => patchVnRoom(row.id, { volumeM3: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 66 }} aria-label={`Помещение ${index + 1}: кратность притока, 1/ч`} value={row.supplyAch} onChange={e => patchVnRoom(row.id, { supplyAch: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 66 }} aria-label={`Помещение ${index + 1}: кратность вытяжки, 1/ч`} value={row.exhaustAch} onChange={e => patchVnRoom(row.id, { exhaustAch: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 76 }} aria-label={`Помещение ${index + 1}: теплоизбытки, Вт`} value={row.heatGainW} onChange={e => patchVnRoom(row.id, { heatGainW: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 72 }} aria-label={`Помещение ${index + 1}: длина ветви, м`} value={row.ductLengthM} onChange={e => patchVnRoom(row.id, { ductLengthM: e.target.value })} /></td>
                        <td><button type="button" className="secondary-button compact-button" onClick={() => removeVnRoom(row.id)} aria-label={`Удалить помещение ${row.name}`}><Trash2 size={14} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="section-actions" style={{ marginTop: 8 }}>
                <button type="button" className="secondary-button" onClick={addVnRoom}><Plus size={15} /> Добавить помещение</button>
              </div>
            </>
          ) : vnMode === 'natural-draft' ? (
            <>
              <div className="form-grid">
                <label>Высота между проёмами h, м<input inputMode="decimal" value={ndHeight} onChange={e => setNdHeight(e.target.value)} /></label>
                <label>Температура внутри t_в, °C<input inputMode="decimal" value={ndIn} onChange={e => setNdIn(e.target.value)} /></label>
                <label>Температура снаружи t_н, °C<input inputMode="decimal" value={ndOut} onChange={e => setNdOut(e.target.value)} /></label>
                <label>Площадь проёма F, м²<input inputMode="decimal" value={ndArea} onChange={e => setNdArea(e.target.value)} /></label>
                <label>Коэффициент расхода μ<input inputMode="decimal" value={ndMu} onChange={e => setNdMu(e.target.value)} /></label>
                <label>Требуемый расход L_тр, м³/ч<input inputMode="decimal" value={ndReqFlow} onChange={e => setNdReqFlow(e.target.value)} placeholder="не задан" /></label>
                <label>Сопротивление тракта, Па<input inputMode="decimal" value={ndLoss} onChange={e => setNdLoss(e.target.value)} /></label>
              </div>
              <p className="muted-copy" style={{ marginTop: 8 }}>
                Естественная вентиляция: Δp = g·h·(ρ_н − ρ_в), ρ = 353/(273 + t), расход через проём L = 3600·μ·F·√(2·(Δp − Δp_тракта)/ρ_в) — СП 60.13330.
              </p>
            </>
          ) : (
            <>
              <p className="muted-copy" style={{ marginBottom: 8 }}>
                Параллельные ветви: потери Δp = (λ·l/d + Σζ)·ρv²/2 (Альтшуль), диктующая ветвь задаёт располагаемый перепад; для остальных подбираются диафрагмы/балансировочные клапаны.
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Ветвь</th><th>Расход, м³/ч</th><th>Ø, мм</th><th>Длина, м</th><th>Σζ</th><th /></tr>
                  </thead>
                  <tbody>
                    {vnBranches.map((row, index) => (
                      <tr key={row.id}>
                        <td><input style={{ minWidth: 120 }} aria-label={`Ветвь ${index + 1}: наименование`} value={row.name} onChange={e => patchVnBranch(row.id, { name: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 76 }} aria-label={`Ветвь ${index + 1}: расход, м³/ч`} value={row.flowM3PerHour} onChange={e => patchVnBranch(row.id, { flowM3PerHour: e.target.value })} /></td>
                        <td><input inputMode="numeric" style={{ width: 64 }} aria-label={`Ветвь ${index + 1}: диаметр, мм`} value={row.diameterMm} onChange={e => patchVnBranch(row.id, { diameterMm: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 64 }} aria-label={`Ветвь ${index + 1}: длина, м`} value={row.lengthM} onChange={e => patchVnBranch(row.id, { lengthM: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 56 }} aria-label={`Ветвь ${index + 1}: КМС`} value={row.localLossCoeff} onChange={e => patchVnBranch(row.id, { localLossCoeff: e.target.value })} /></td>
                        <td><button type="button" className="secondary-button compact-button" onClick={() => removeVnBranch(row.id)} aria-label={`Удалить ветвь ${row.name}`}><Trash2 size={14} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="section-actions" style={{ marginTop: 8 }}>
                <button type="button" className="secondary-button" onClick={addVnBranch}><Plus size={15} /> Добавить ветвь</button>
              </div>
            </>
          )}
        </>
      )}

      {sub === 'water-supply' && (
        <>
          <div className="field-tab-bar" style={{ marginTop: 4 }}>
            <button className={`field-tab-btn ${wsMode === 'inlet' ? 'active' : ''}`} onClick={() => setWsMode('inlet')}>Ввод и водомер</button>
            <button className={`field-tab-btn ${wsMode === 'riser-balance' ? 'active' : ''}`} onClick={() => setWsMode('riser-balance')}>Увязка стояков</button>
            <button className={`field-tab-btn ${wsMode === 'fire-water' ? 'active' : ''}`} onClick={() => setWsMode('fire-water')}>Пожарный водопровод</button>
          </div>
          {wsMode === 'inlet' ? (
            <>
              <div className="form-grid">
                <label>Число приборов N<input inputMode="numeric" value={wsFixtures} onChange={e => setWsFixtures(e.target.value)} /></label>
                <label>Число потребителей U<input inputMode="numeric" value={wsConsumers} onChange={e => setWsConsumers(e.target.value)} /></label>
                <label>Норма q_hr,u, л/ч<input inputMode="decimal" value={wsHourly} onChange={e => setWsHourly(e.target.value)} /></label>
                <label>Расход прибора q_0, л/с<input inputMode="decimal" value={wsFixtureFlow} onChange={e => setWsFixtureFlow(e.target.value)} /></label>
                <label>Геометрическая высота H_г, м<input inputMode="decimal" value={wsGeomHead} onChange={e => setWsGeomHead(e.target.value)} /></label>
                <label>Свободный напор H_раб, м<input inputMode="decimal" value={wsFreeHead} onChange={e => setWsFreeHead(e.target.value)} /></label>
                <label>Длина ввода L_вв, м<input inputMode="decimal" value={wsInletLen} onChange={e => setWsInletLen(e.target.value)} /></label>
                <label>Длина внутренней сети L_с, м<input inputMode="decimal" value={wsNetLen} onChange={e => setWsNetLen(e.target.value)} /></label>
                <label>Прочие стоки, л/с<input inputMode="decimal" value={wsOtherWaste} onChange={e => setWsOtherWaste(e.target.value)} /></label>
                <label>Гарантированный напор H_гар, м<input inputMode="decimal" value={wsGuarHead} onChange={e => setWsGuarHead(e.target.value)} /></label>
              </div>
              <p className="muted-copy" style={{ marginTop: 8 }}>
                P = q_hr,u·U/(q_0·N·3600), расчётный расход q = 5·q_0·α(N·P); ввод — не менее {WATER_INLET_MIN_DIAMETER_MM} мм, скорость воды не более {WATER_MAX_VELOCITY_MS} м/с.
              </p>
            </>
          ) : wsMode === 'riser-balance' ? (
            <>
              <p className="muted-copy" style={{ marginBottom: 8 }}>
                Гидравлическая увязка стояков: h_i = (λ·l/d + Σζ)·v²/(2g); диктующий стояк задаёт располагаемый напор, для остальных подбираются балансировочные клапаны/шайбы h_рег = h_дикт − h_i.
              </p>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Стояк</th><th>Расход, л/с</th><th>Ø, мм</th><th>Длина, м</th><th>Σζ</th><th /></tr>
                  </thead>
                  <tbody>
                    {wsRisers.map((row, index) => (
                      <tr key={row.id}>
                        <td><input style={{ minWidth: 120 }} aria-label={`Стояк ${index + 1}: наименование`} value={row.name} onChange={e => patchWsRiser(row.id, { name: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 70 }} aria-label={`Стояк ${index + 1}: расход, л/с`} value={row.flowLPerSec} onChange={e => patchWsRiser(row.id, { flowLPerSec: e.target.value })} /></td>
                        <td><input inputMode="numeric" style={{ width: 64 }} aria-label={`Стояк ${index + 1}: диаметр, мм`} value={row.diameterMm} onChange={e => patchWsRiser(row.id, { diameterMm: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 64 }} aria-label={`Стояк ${index + 1}: длина, м`} value={row.lengthM} onChange={e => patchWsRiser(row.id, { lengthM: e.target.value })} /></td>
                        <td><input inputMode="decimal" style={{ width: 56 }} aria-label={`Стояк ${index + 1}: КМС`} value={row.localLossCoeff} onChange={e => patchWsRiser(row.id, { localLossCoeff: e.target.value })} /></td>
                        <td><button type="button" className="secondary-button compact-button" onClick={() => removeWsRiser(row.id)} aria-label={`Удалить стояк ${row.name}`}><Trash2 size={14} /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="section-actions" style={{ marginTop: 8 }}>
                <button type="button" className="secondary-button" onClick={addWsRiser}><Plus size={15} /> Добавить стояк</button>
              </div>
            </>
          ) : (
            <>
              <div className="form-grid">
                <label>Назначение здания
                  <select value={fwKind} onChange={e => setFwKind(e.target.value as FireBuildingKind)}>
                    {(Object.keys(FIRE_BUILDING_KIND_LABELS) as FireBuildingKind[]).map(k => (
                      <option key={k} value={k}>{FIRE_BUILDING_KIND_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
                <label>Строительный объём, м³<input inputMode="decimal" value={fwVolume} onChange={e => setFwVolume(e.target.value)} /></label>
                <label>Число струй (пусто — авто {suggestFireJets(fwKind, parseNum(fwVolume) || 1).jets})<input inputMode="numeric" value={fwJets} onChange={e => setFwJets(e.target.value)} placeholder="авто" /></label>
                <label>Расход на струю, л/с (пусто — авто {suggestFireJets(fwKind, parseNum(fwVolume) || 1).flowPerJetLPerSec})<input inputMode="decimal" value={fwJetFlow} onChange={e => setFwJetFlow(e.target.value)} placeholder="авто" /></label>
                <label>Диаметр стояка, мм (пусто — подбор)<input inputMode="numeric" value={fwDia} onChange={e => setFwDia(e.target.value)} placeholder="по скорости" /></label>
                <label>Высота подъёма H_г, м<input inputMode="decimal" value={fwRiserH} onChange={e => setFwRiserH(e.target.value)} /></label>
                <label>Длина горизонтальной части, м<input inputMode="decimal" value={fwHorizL} onChange={e => setFwHorizL(e.target.value)} /></label>
                <label>Длина рукава, м<input inputMode="decimal" value={fwHoseLen} onChange={e => setFwHoseLen(e.target.value)} /></label>
                <label>Диаметр рукава, мм<input inputMode="numeric" value={fwHoseDia} onChange={e => setFwHoseDia(e.target.value)} /></label>
                <label>Свободное давление у крана, м<input inputMode="decimal" value={fwFreeHead} onChange={e => setFwFreeHead(e.target.value)} /></label>
                <label>КМС стояка Σζ<input inputMode="decimal" value={fwZeta} onChange={e => setFwZeta(e.target.value)} /></label>
                <label>Гарантированный напор на вводе, м<input inputMode="decimal" value={fwGuarHead} onChange={e => setFwGuarHead(e.target.value)} placeholder="не проверяется" /></label>
              </div>
              <p className="muted-copy" style={{ marginTop: 8 }}>
                СП 10.13130: Q = n_струй·q_струи; диаметр стояка по скорости ≤ {WATER_MAX_VELOCITY_MS} м/с; требуемый напор H_тр = H_г + h_стояка + h_рукава + H_своб.
              </p>
            </>
          )}
        </>
      )}

      {sub === 'checklist' ? (
        <div style={{ marginTop: 12 }}>
          <label className="field-label">Карта приёмки
            <select value={chkId} onChange={e => setChkId(e.target.value)}>
              {QUALITY_CHECKLISTS.map(c => <option key={c.id} value={c.id}>{c.title} ({c.normRef})</option>)}
            </select>
          </label>
          <div className="info-banner" style={{ marginTop: 8 }}>Отмечено пунктов: <b>{checkedCount} из {activeChecklist.items.length}</b></div>
          <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
            {activeChecklist.items.map((item, idx) => {
              const key = `${chkId}:${idx}`;
              return (
                <label key={key} className="snap-toggle" style={{ padding: '8px 10px', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>
                  <input type="checkbox" checked={Boolean(checkedMap[key])} onChange={e => setCheckedMap(old => ({ ...old, [key]: e.target.checked }))} />
                  {item}
                </label>
              );
            })}
          </div>
        </div>
      ) : !computed.ok ? (
        <div className="project-form-errors" style={{ marginTop: 14 }}><p>{computed.error}</p></div>
      ) : computed.kind !== 'checklist' && (
        <>
          {computed.kind === 'thermal-sp50' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card">
                  <span>ГСОП / Треб. R0 ({sp50Req.calculationMethod === 'formula' ? 'ф. табл. 3' : 'интерп. табл. 3'})</span>
                  <b>{sp50Req.gsop} · {fmt(effectiveRReq, 2)}</b>
                  <small>Rтр={sp50Req.rBaseRequired} × mp={sp50Req.mpFactorApplied}{sp50Req.outOfTableRange ? ' (вне шкалы ГСОП 1000..12000)' : ''}</small>
                </div>
                <div className="metric-card">
                  <span>Приведённое R0 факт ({opMode.effectiveCondition})</span>
                  <b>{fmt(computed.res.rTotal, 2)}</b>
                  <small>{computed.res.passesR ? 'Соответствует СП 50.13330.2024' : `Ниже нормы (${fmt(effectiveRReq, 2)})`}</small>
                </div>
                <div className="metric-card">
                  <span>Темп. поверхности / росы</span>
                  <b>{fmt(computed.res.tempInnerSurfaceC, 1)} °C</b>
                  <small>{computed.res.noSurfaceCondensation ? `Без конденсата (tр=${fmt(computed.res.dewPointC, 1)}°C)` : `Риск на поверхности! tр=${fmt(computed.res.dewPointC, 1)}°C`}</small>
                </div>
                <div className="metric-card">
                  <span>Защита от переувлажнения (Разд. 8)</span>
                  <b>
                    {computed.res.moistureSection8?.applicable
                      ? (computed.res.moistureSection8.passesMoistureProtection ? 'Обеспечена' : 'Нужна пароизоляция')
                      : 'Без накопления (z0=0)'}
                  </b>
                  <small>
                    {computed.res.moistureSection8?.applicable
                      ? `Rп=${fmt(computed.res.moistureSection8.rVaporToPlane, 2)} / Rп^тр=${Number.isFinite(computed.res.moistureSection8.rPRequired) ? fmt(computed.res.moistureSection8.rPRequired, 2) : '∞'}`
                      : `Справ. отм. tр при t5: ${computed.res.dewPointPositionMm !== null ? `${fmt(computed.res.dewPointPositionMm, 0)} мм` : 'вне стены'}`}
                  </small>
                </div>
              </div>
              {computed.res.moistureSection8 && (
                <div className="info-banner" style={{ marginTop: 10 }}>
                  <b>Влагозащита по Разделу 8 СП 50.13330.2024 (годовой баланс влаги):</b>{' '}
                  {computed.res.moistureSection8.applicable ? (
                    <>
                      {computed.res.moistureSection8.planeDescription}. Сопротивление до плоскости{' '}
                      <b>Rп = {fmt(computed.res.moistureSection8.rVaporToPlane, 2)}</b> (м²·ч·Па)/мг; нормируемое{' '}
                      <b>Rп^тр = {Number.isFinite(computed.res.moistureSection8.rPRequired) ? fmt(computed.res.moistureSection8.rPRequired, 2) : '∞'}</b>{' '}
                      (из условия недопустимости накопления за год Rп1^тр = {Number.isFinite(computed.res.moistureSection8.rP1Required) ? fmt(computed.res.moistureSection8.rP1Required, 2) : '∞'}, за период с t&lt;0 °C Rп2^тр = {Number.isFinite(computed.res.moistureSection8.rP2Required) ? fmt(computed.res.moistureSection8.rP2Required, 2) : '∞'}
                      {computed.res.moistureSection8.rAtticRequired !== null ? `, чердачное п.8.2 Rп^черд = ${fmt(computed.res.moistureSection8.rAtticRequired, 2)}` : ''}).
                    </>
                  ) : computed.res.moistureSection8.reasonIfNotApplicable}
                </div>
              )}
              {renderThermalDrawing()}

              {(() => {
                let bridgeRes: ReturnType<typeof calculateThermalBridgesAndVor> | null = null;
                let bridgeErr = '';
                try {
                  bridgeRes = calculateThermalBridgesAndVor({
                    rConditionalM2KW: computed.res.rPlain,
                    requiredRM2KW: effectiveRReq,
                    tempInsideC: parseNum(tIn) || 20,
                    tempOutsideC: parseNum(tOut) || -23,
                    dewPointC: computed.res.dewPointC,
                    facadeAreaM2: parseNum(vorAreaM2),
                    slabJointLengthM: parseNum(slabJointM),
                    slabJointOption: slabJointOpt,
                    concreteBridgeShare: (parseNum(concBridgePct) || 25) / 100,
                    thermoBreakDepthMm: parseNum(tbDepthMm) || 120,
                    slabThicknessMm: parseNum(slabThkMm) || 200,
                    customSlabPsiWPerMK: parseNum(customPsi) || 0.22,
                    windowRevealLengthM: parseNum(winRevealM) || 0,
                    layers,
                  });
                } catch (e) {
                  bridgeErr = e instanceof Error ? e.message : 'Проверьте параметры узлов опирания.';
                }

                const pushThermalToVor = async () => {
                  if (!projectId) { onNotify('Выберите проект для передачи спецификации в ВОР.'); return; }
                  if (!bridgeRes) return;
                  setSendingVor(true);
                  try {
                    const existing = await ptoRepository.listWorkItems(projectId);
                    const nowIso = new Date().toISOString();
                    const baseIdx = existing.length;
                    const items: WorkVolumeItem[] = bridgeRes.vorItems.map((draft, i) => ({
                      id: crypto.randomUUID(),
                      projectId,
                      elementId: elementId || null,
                      code: `${draft.code}-${baseIdx + i + 1}`,
                      name: draft.name,
                      unitLabel: draft.unitLabel,
                      plannedQuantity: draft.plannedQuantity,
                      completedQuantity: 0,
                      normativeMaterialQty: draft.normativeMaterialQty,
                      actualMaterialQty: 0,
                      unitRateCost: null,
                      sourceSolidId: null,
                      sourceSolidRevision: null,
                      note: `Из ТеплоРасчёта СП 50 (${selectedCityObj?.name ?? 'климат'}): ${draft.note}`,
                      createdAt: nowIso,
                      updatedAt: nowIso,
                      revision: 1,
                    }));
                    await ptoRepository.bulkSaveWorkItems(items);
                    onNotify(`В ВОР / ПТО проекта передано позиций: ${items.length} (включая слои и термовкладыши).`);
                  } finally {
                    setSendingVor(false);
                  }
                };

                return (
                  <div className="thermal-search-box" style={{ marginTop: 14 }}>
                    <div className="field-inline-head">
                      <div>
                        <span className="kicker">УЗЛЫ ОПИРАНИЯ, ТЕРМОВКЛАДЫШИ И СПЕЦИФИКАЦИЯ ВОР / ПТО</span>
                        <h4 style={{ margin: '2px 0 0' }}>Учёт теплопроводных включений (Прил. Е СП 50.13330.2024) и ведомость материалов</h4>
                      </div>
                      <button type="button" className="text-button" onClick={() => setShowBridgesVor(v => !v)}>
                        {showBridgesVor ? 'Свернуть' : 'Развернуть'}
                      </button>
                    </div>
                    {showBridgesVor && (
                      <>
                        <div className="form-grid" style={{ marginTop: 10 }}>
                          <label>Площадь ограждения A, м²<input inputMode="decimal" value={vorAreaM2} onChange={e => setVorAreaM2(e.target.value)} /></label>
                          <label>Протяжённость торцов плит L_пл, м<input inputMode="decimal" value={slabJointM} onChange={e => setSlabJointM(e.target.value)} /></label>
                          <label>Конструкция узла опирания плиты
                            <select value={slabJointOpt} onChange={e => setSlabJointOpt(e.target.value as SlabJointThermoOption)}>
                              <option value="perforated-thermo">С термовкладышами (ЭППС + ж/б шпонки)</option>
                              <option value="facade-slab-cover">Сплошное наружное утепление торца плиты</option>
                              <option value="none-solid">Сквозная ж/б плита без утепления (мостик)</option>
                              <option value="custom">Задать ψ плиты вручную</option>
                            </select>
                          </label>
                          {slabJointOpt === 'perforated-thermo' && (
                            <>
                              <label>Доля ж/б перемычек, %<input inputMode="decimal" value={concBridgePct} onChange={e => setConcBridgePct(e.target.value)} /></label>
                              <label>Ширина (глубина) термовкладыша, мм<input inputMode="numeric" value={tbDepthMm} onChange={e => setTbDepthMm(e.target.value)} /></label>
                              <label>Толщина ж/б плиты, мм<input inputMode="numeric" value={slabThkMm} onChange={e => setSlabThkMm(e.target.value)} /></label>
                            </>
                          )}
                          {slabJointOpt === 'custom' && (
                            <label>Линейная ψ_пл, Вт/(м·°C)<input inputMode="decimal" value={customPsi} onChange={e => setCustomPsi(e.target.value)} /></label>
                          )}
                          <label>Оконные откосы / перемычки, м<input inputMode="decimal" value={winRevealM} onChange={e => setWinRevealM(e.target.value)} /></label>
                        </div>

                        {bridgeErr ? (
                          <div className="project-form-errors" style={{ marginTop: 10 }}><p>{bridgeErr}</p></div>
                        ) : bridgeRes && (
                          <>
                            <div className="metric-grid" style={{ marginTop: 10 }}>
                              <div className="metric-card">
                                <span>Приведённое R0^пр (с узлами)</span>
                                <b>{fmt(bridgeRes.rReducedM2KW, 2)}</b>
                                <small>{bridgeRes.passesReducedR ? `Проходит ≥ ${fmt(effectiveRReq, 2)}` : `НИЖЕ НОРМЫ (${fmt(effectiveRReq, 2)})!`}</small>
                              </div>
                              <div className="metric-card">
                                <span>Однородность r_факт</span>
                                <b>{fmt(bridgeRes.homogeneityFactorR, 3)}</b>
                                <small>Потери в узлах: {fmt(bridgeRes.heatLossSharePct, 1)}% (ψ={fmt(bridgeRes.slabPsiWPerMK, 2)})</small>
                              </div>
                              <div className="metric-card">
                                <span>Темп. в узле τ_узел</span>
                                <b>{fmt(bridgeRes.estimatedNodeTempC, 1)} °C</b>
                                <small>{bridgeRes.nodeAboveDewPoint ? `Выше точки росы (${fmt(computed.res.dewPointC, 1)}°C)` : `РИСК КОНДЕНСАТА ≤ ${fmt(computed.res.dewPointC, 1)}°C`}</small>
                              </div>
                              <div className="metric-card">
                                <span>Термовкладыши ЭППС</span>
                                <b>{fmt(bridgeRes.thermoBreakLengthM, 1)} м</b>
                                <small>{bridgeRes.thermoBreakLengthM > 0 ? `Объём ${fmt(bridgeRes.thermoBreakVolumeM3, 3)} м³` : 'Не требуются / не заданы'}</small>
                              </div>
                            </div>

                            {bridgeRes.warnings.map((w, i) => (
                              <div key={i} className="thermal-zone-note" style={{ marginTop: 8 }}>{w}</div>
                            ))}

                            <div className="table-wrap" style={{ marginTop: 10 }}>
                              <table className="data-table">
                                <thead><tr><th>Код</th><th>Спецификация для ВОР / ПТО</th><th>Ед.</th><th>План (с запасом)</th><th>Примечание</th></tr></thead>
                                <tbody>
                                  {bridgeRes.vorItems.map(item => (
                                    <tr key={item.code}>
                                      <td><code>{item.code}</code></td>
                                      <td>{item.name}</td>
                                      <td>{item.unitLabel}</td>
                                      <td><b>{fmt(item.plannedQuantity, 3)}</b></td>
                                      <td>{item.note}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                            <div className="section-actions" style={{ marginTop: 10 }}>
                              <button className="primary-button" disabled={sendingVor || !projectId} onClick={() => void pushThermalToVor()}>
                                <Save size={15} /> {sendingVor ? 'Передача в ВОР…' : 'Передать спецификацию в ВОР / ПТО проекта'}
                              </button>
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}
            </>
          )}

          {computed.kind === 'heat-loss' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Суммарные теплопотери</span><b>{fmt(computed.res.totalLossW / 1000, 2)} кВт</b><small>{fmt(computed.res.totalLossW, 0)} Вт · ограждения {fmt(computed.res.totalEnvelopeW / 1000, 2)} кВт</small></div>
                <div className="metric-card"><span>С запасом {fmt(computed.res.reservePercent, 0)} %</span><b>{fmt(computed.res.totalRequiredW / 1000, 2)} кВт</b><small>Инфильтрация + вентиляция: {fmt((computed.res.totalInfiltrationW + computed.res.totalVentilationW) / 1000, 2)} кВт</small></div>
                <div className="metric-card"><span>Отопительные приборы</span><b>{computed.res.totalDevices} {computed.res.heaterUnitLabel}</b><small>{HEATER_PRESETS[computed.res.heaterKind].shortLabel} · уст. мощность {fmt(computed.res.totalInstalledOutputW / 1000, 2)} кВт</small></div>
                <div className="metric-card"><span>Расход теплоносителя</span><b>{fmt(computed.res.totalFlowM3PerHour, 2)} м³/ч</b><small>{fmt(computed.res.totalFlowKgPerHour, 0)} кг/ч · t_п/t_о = {hlSupply}/{hlReturn} °C</small></div>
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Помещение</th><th>t_в, °C</th><th>Стены, Вт</th><th>Окна, Вт</th><th>Покрытие, Вт</th><th>Инфильтр., Вт</th><th>Вентил., Вт</th><th>Теплопотери, Вт</th><th>Q_тр, Вт</th><th>Приборов</th><th>Уст. Вт</th><th>Расход, кг/ч</th></tr>
                  </thead>
                  <tbody>
                    {computed.res.rooms.map(r => (
                      <tr key={r.id}>
                        <td><b>{r.name}</b></td>
                        <td>{fmt(r.indoorTempC, 0)}</td>
                        <td>{fmt(r.wallsW, 0)}</td>
                        <td>{fmt(r.windowsW, 0)}</td>
                        <td>{fmt(r.roofW, 0)}</td>
                        <td>{fmt(r.infiltrationW, 0)}</td>
                        <td>{fmt(r.ventilationW, 0)}</td>
                        <td><b>{fmt(r.totalLossW, 0)}</b></td>
                        <td>{fmt(r.requiredOutputW, 0)}</td>
                        <td><b>{r.deviceCount}</b> {computed.res.heaterUnitLabel}</td>
                        <td>{fmt(r.installedOutputW, 0)}</td>
                        <td>{fmt(r.flowKgPerHour, 0)}</td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={2}><b>Итого</b></td>
                      <td><b>{fmt(computed.res.rooms.reduce((s, r) => s + r.wallsW, 0), 0)}</b></td>
                      <td><b>{fmt(computed.res.rooms.reduce((s, r) => s + r.windowsW, 0), 0)}</b></td>
                      <td><b>{fmt(computed.res.rooms.reduce((s, r) => s + r.roofW, 0), 0)}</b></td>
                      <td><b>{fmt(computed.res.totalInfiltrationW, 0)}</b></td>
                      <td><b>{fmt(computed.res.totalVentilationW, 0)}</b></td>
                      <td><b>{fmt(computed.res.totalLossW, 0)}</b></td>
                      <td><b>{fmt(computed.res.totalRequiredW, 0)}</b></td>
                      <td><b>{computed.res.totalDevices}</b> {computed.res.heaterUnitLabel}</td>
                      <td><b>{fmt(computed.res.totalInstalledOutputW, 0)}</b></td>
                      <td><b>{fmt(computed.res.totalFlowKgPerHour, 0)}</b></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          {computed.kind === 'ventilation' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Расход воздуха по помещениям</span><b>{fmt(computed.res.totalSupplyM3PerHour, 0)} / {fmt(computed.res.totalExhaustM3PerHour, 0)} м³/ч</b><small>Приток / вытяжка · помещений {computed.res.rooms.length}</small></div>
                <div className="metric-card"><span>Дисбаланс притока и вытяжки</span><b>{fmt(computed.res.imbalancePct, 1)} %</b><small>{fmt(computed.res.imbalanceM3PerHour, 0)} м³/ч · {computed.res.imbalancePasses ? `в пределах ${computed.res.imbalanceLimitPct} %` : `выше ${computed.res.imbalanceLimitPct} %`}</small></div>
                <div className="metric-card"><span>Потери давления по сети</span><b>{fmt(computed.res.networkPressureLossPa, 1)} Па</b><small>Макс. ветвь · v_max = {fmt(computed.res.maxVelocityMS, 1)} м/с · Σζ = {fmt(computed.res.localLossCoeff, 1)}</small></div>
                <div className="metric-card"><span>Вентилятор (ориентир)</span><b>{fmt(computed.res.fanFlowM3PerHour, 0)} м³/ч</b><small>Напор {fmt(computed.res.fanPressurePa, 0)} Па (запас 15 %)</small></div>
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr><th>Помещение</th><th>V, м³</th><th>L по кратн., пр / выт, м³/ч</th><th>L по теплоизб., м³/ч</th><th>L_пр / L_выт, м³/ч</th><th>Ø, мм</th><th>v, м/с</th><th>R, Па/м</th><th>Δp, Па</th></tr>
                  </thead>
                  <tbody>
                    {computed.res.rooms.map(r => (
                      <tr key={r.id}>
                        <td><b>{r.name}</b></td>
                        <td>{fmt(r.volumeM3, 0)}</td>
                        <td>{fmt(r.achSupplyFlowM3PerHour, 0)} / {fmt(r.achExhaustFlowM3PerHour, 0)}</td>
                        <td>{fmt(r.heatGainFlowM3PerHour, 0)}</td>
                        <td><b>{fmt(r.supplyFlowM3PerHour, 0)} / {fmt(r.exhaustFlowM3PerHour, 0)}</b>{r.controlFlow === 'heat' ? <small className="muted-copy" style={{ display: 'block' }}>по теплоизбыткам</small> : null}</td>
                        <td><b>Ø{fmt(r.designDiameterMm, 0)}</b></td>
                        <td>{fmt(r.actualVelocityMS, 2)}</td>
                        <td>{fmt(r.specificLossPaPerM, 2)}</td>
                        <td><b>{fmt(r.pressureLossPa, 1)}</b></td>
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={4}><b>Итого</b></td>
                      <td><b>{fmt(computed.res.totalSupplyM3PerHour, 0)} / {fmt(computed.res.totalExhaustM3PerHour, 0)}</b></td>
                      <td colSpan={3}>—</td>
                      <td><b>{fmt(computed.res.networkPressureLossPa, 1)}</b></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          {computed.kind === 'water-supply' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Расчётный расход воды q</span><b>{fmt(computed.res.designFlowLPerSec, 3)} л/с</b><small>{fmt(computed.res.designFlowM3PerHour, 2)} м³/ч · P = {fmt(computed.res.probability, 5)} · α = {fmt(computed.res.demandAlpha, 3)}</small></div>
                <div className="metric-card"><span>Расход стоков (водоотведение)</span><b>{fmt(computed.res.wastewaterFlowLPerSec, 3)} л/с</b><small>Бытовые стоки + производственные</small></div>
                <div className="metric-card"><span>Ввод водопровода</span><b>Ø{computed.res.adoptedInletDiameterMm} мм</b><small>v = {fmt(computed.res.actualVelocityMS, 3)} м/с (≤ {WATER_MAX_VELOCITY_MS}) · треб. Ø {fmt(computed.res.requiredDiameterMm, 1)} мм</small></div>
                <div className="metric-card"><span>Водомер и потери напора</span><b>Ду{computed.res.meter.du} · h = {fmt(computed.res.meterLossM, 2)} м</b><small>{computed.res.meter.kind === 'vane' ? 'Крыльчатый' : 'Турбинный'}, q_ном {computed.res.meter.nominalFlowM3PerHour} м³/ч · {computed.res.meterLossPasses ? 'OK' : 'МАЛО СЕЧЕНИЕ'}</small></div>
                <div className="metric-card"><span>Требуемый напор H_тр</span><b>{fmt(computed.res.requiredHeadM, 2)} м</b><small>H_г + H_раб + h_труб {fmt(computed.res.inletHeadLossM, 3)} + h_вод {fmt(computed.res.meterLossM, 2)}</small></div>
                <div className="metric-card"><span>Проверка напора</span><b>{computed.res.headPasses ? 'НАПОР ОК' : 'НЕ ХВАТАЕТ'}</b><small>{computed.res.headPasses ? `≤ H_гар ${fmt(computed.res.guaranteedHeadM, 1)} м` : `Дефицит ${fmt(computed.res.pumpHeadDeficitM, 2)} м при H_гар ${fmt(computed.res.guaranteedHeadM, 1)} м`}</small></div>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          {computed.kind === 'natural-draft' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Гравитационное давление Δp</span><b>{fmt(computed.res.availablePressurePa, 2)} Па</b><small>ρ_в = {fmt(computed.res.densityIndoorKgM3, 3)} · ρ_н = {fmt(computed.res.densityOutdoorKgM3, 3)} кг/м³</small></div>
                <div className="metric-card"><span>Расход через проём L</span><b>{fmt(computed.res.flowM3PerHour, 0)} м³/ч</b><small>F = {fmt(computed.res.openingAreaM2, 2)} м² · μ = {fmt(computed.res.dischargeCoeff, 2)} · Δp_тракта = {fmt(computed.res.pressureLossPa, 1)} Па</small></div>
                <div className="metric-card"><span>Проверка тяги</span><b>{computed.res.passes ? 'ТЯГА ОБЕСПЕЧЕНА' : 'НЕДОСТАТОЧНО'}</b><small>{computed.res.pressurePasses ? 'давление ≥ сопротивления' : 'давление ниже сопротивления'} · {computed.res.flowPasses ? 'расход ≥ требуемого' : 'расход ниже требуемого'}</small></div>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          {computed.kind === 'vent-balance' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Диктующая ветвь</span><b>{computed.res.disposingBranchName}</b><small>Располагаемый перепад {fmt(computed.res.availablePressurePa, 1)} Па</small></div>
                <div className="metric-card"><span>Суммарный расход</span><b>{fmt(computed.res.totalFlowM3PerHour, 0)} м³/ч</b><small>ветвей: {computed.res.branches.length}</small></div>
                <div className="metric-card"><span>Ветви к регулировке</span><b>{computed.res.regulatedBranchesCount}</b><small>диафрагмы/балансировочные клапаны</small></div>
                <div className="metric-card"><span>Максимальная скорость</span><b>{fmt(computed.res.maxVelocityMS, 2)} м/с</b><small>{computed.res.passes ? 'в норме' : 'выше допуска'}</small></div>
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Ветвь</th><th>Расход, м³/ч</th><th>v, м/с</th><th>Δp, Па</th><th>Δp_рег, Па</th><th>Диафрагма, мм²</th><th>Отклонение до увязки, %</th></tr></thead>
                  <tbody>
                    {computed.res.branches.map(b => (
                      <tr key={b.id}>
                        <td><b>{b.name}</b></td>
                        <td>{fmt(b.flowM3PerHour, 0)}</td>
                        <td>{fmt(b.velocityMS, 2)}</td>
                        <td>{fmt(b.pressureLossPa, 1)}</td>
                        <td><b>{fmt(b.requiredRegulationPa, 1)}</b></td>
                        <td>{b.requiredOrificeAreaMm2 !== null ? fmt(b.requiredOrificeAreaMm2, 0) : '—'}</td>
                        <td>{fmt(b.unregulatedDeviationPct, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          {computed.kind === 'riser-balance' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Диктующий стояк</span><b>{computed.res.disposingRiserName}</b><small>Располагаемый напор {fmt(computed.res.availableHeadM, 2)} м</small></div>
                <div className="metric-card"><span>Стояки к увязке</span><b>{computed.res.regulatedRisersCount}</b><small>из {computed.res.risers.length} · клапаны/шайбы</small></div>
                <div className="metric-card"><span>Максимальная скорость</span><b>{fmt(computed.res.maxVelocityMS, 2)} м/с</b><small>{computed.res.passes ? 'в норме' : 'выше допуска'}</small></div>
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Стояк</th><th>q, л/с</th><th>v, м/с</th><th>h, м</th><th>h_рег, м</th><th>Шайба Ø, мм</th><th>Отклонение до увязки, %</th></tr></thead>
                  <tbody>
                    {computed.res.risers.map(r => (
                      <tr key={r.id}>
                        <td><b>{r.name}</b></td>
                        <td>{fmt(r.flowLPerSec, 2)}</td>
                        <td>{fmt(r.velocityMS, 2)}</td>
                        <td>{fmt(r.headLossM, 2)}</td>
                        <td><b>{fmt(r.requiredThrottleM, 2)}</b></td>
                        <td>{r.requiredWasherDiameterMm !== null ? fmt(r.requiredWasherDiameterMm, 1) : '—'}</td>
                        <td>{fmt(r.unregulatedDeviationPct, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          {computed.kind === 'fire-water' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Расход пожарного водопровода</span><b>{computed.res.jetsCount} × {fmt(computed.res.jetFlowLPerSec, 1)} = {fmt(computed.res.totalFlowLPerSec, 2)} л/с</b><small>{FIRE_BUILDING_KIND_LABELS[computed.res.buildingKind]} · {fmt(computed.res.buildingVolumeM3, 0)} м³ · {fmt(computed.res.totalFlowM3PerHour, 1)} м³/ч</small></div>
                <div className="metric-card"><span>Пожарный стояк</span><b>Ø{computed.res.adoptedDiameterMm} мм · {fmt(computed.res.actualVelocityMS, 2)} м/с</b><small>треб. Ø {fmt(computed.res.requiredDiameterMm, 1)} мм · v ≤ {WATER_MAX_VELOCITY_MS} м/с</small></div>
                <div className="metric-card"><span>Требуемый напор H_тр</span><b>{fmt(computed.res.requiredHeadM, 2)} м</b><small>h_ст = {fmt(computed.res.standpipeLossM, 2)} м · h_рук = {fmt(computed.res.hoseLossM, 2)} м</small></div>
                <div className="metric-card"><span>Проверка напора</span><b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b><small>{computed.res.guaranteedHeadM !== null ? (computed.res.headPasses ? `≤ H_гар ${fmt(computed.res.guaranteedHeadM, 1)} м` : `дефицит ${fmt(computed.res.pumpDeficitM, 2)} м при H_гар ${fmt(computed.res.guaranteedHeadM, 1)} м`) : 'H_гар не задан'}</small></div>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
              </div>
            </>
          )}

          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Показатель / шаг</th><th>Формула</th><th>Итог</th></tr></thead>
              <tbody>
                {computed.res.steps.map((s, idx) => (
                  <tr key={idx}><td>{s.stepTitle}</td><td><code>{s.formula}</code></td><td><b>{s.result}</b></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="section-actions" style={{ marginTop: 12 }}>
            {computed.kind === 'thermal-sp50' && (
              <button className="secondary-button" onClick={printThermalPdf}><Printer size={15} /> Печать / PDF (А4)</button>
            )}
            <button className="secondary-button" onClick={() => void exportCalc('docx', false)}><FileText size={15} /> Word (.docx с чертежом)</button>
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
    </section>
  );
}
