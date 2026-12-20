import { useMemo, useState } from 'react';
import { Anchor, Boxes, Compass, FileSpreadsheet, FileText, Grid, HardHat, Layers, Save, Scissors, Send, Shield, Shovel, Weight, Zap } from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import {
  calculateRebarAnchorageAndLap,
  calculateRebarCountSubstitution,
  calculateRebarSpacingSubstitution,
  getRebarSectionSpec,
  REBAR_DIAMETERS_MM,
  REBAR_GRADE_PARAMS,
  type ConcreteClassId,
  type RebarGradeId,
  type RebarSpliceCondition,
} from '../../core/field/rebar';
import {
  calculateConcreteOrder,
  calculateExcavationVolume,
  evaluateFormworkPourSpeedAndTies,
  type ConcreteElementShape,
} from '../../core/field/concreteEarth';
import {
  calculateSlopeConversion,
  checkGeodeticTolerance,
  type SlopeInputMode,
} from '../../core/field/riggingSurvey';
import { NormChecksWorkspace } from './NormChecksWorkspace';
import { RebarProWorkspace } from './RebarProWorkspace';
import { BuildingModulesWorkspace } from './BuildingModulesWorkspace';
import { MaterialNormsWorkspace } from './MaterialNormsWorkspace';
import { SheetNesting2dWorkspace } from './SheetNesting2dWorkspace';
import { SiteEngineeringProWorkspace } from './SiteEngineeringProWorkspace';
import { SitePlanWorkspace } from './SitePlanWorkspace';
import { RiggingCraneWorkspace } from './RiggingCraneWorkspace';
import { ToleranceQuickCard } from './ToleranceQuickCard';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { useAppNav } from '../navigation/AppNav';
import { ScreenHeader } from '../navigation/ScreenHeader';
import { exportCalculationReport } from '../calculations/reportExport';

type FieldTab = 'rebar-sub' | 'rebar-lap' | 'rebar-pro' | 'concrete' | 'formwork' | 'earth' | 'rigging' | 'survey' | 'sheet-nesting' | 'site-eng-pro' | 'site-plan' | 'norm-checks' | 'building-modules' | 'norms-field';

/** Названия экранов для шапки с кнопкой возврата. */
const FIELD_SCREEN_TITLES: Record<FieldTab, string> = {
  'rebar-sub': 'Замена арматуры',
  'rebar-lap': 'Анкеровка и нахлёст',
  'rebar-pro': 'Арматура PRO (BBS)',
  concrete: 'Бетон и миксеры',
  formwork: 'Давление опалубки',
  earth: 'Котлован и грунт',
  rigging: 'Строповка и кран',
  survey: 'Уклоны и допуски',
  'sheet-nesting': '2D-раскрой листов',
  'site-eng-pro': 'Шпунт, откос, марши и металл',
  'site-plan': 'Стройгенплан',
  'norm-checks': 'Проверки СП 63/16/22',
  'building-modules': 'Строймодули и СП 50',
  'norms-field': 'Нормы, ПНСВ и нивелир',
};

const parseNum = (raw: string): number => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (value: number, digits = 2) =>
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—';

export function FieldCalculatorsWorkspace({
  projects,
  elements,
  activeProjectId,
  onNotify,
  onCalculationSaved,
}: {
  projects: Project[];
  elements: ConstructionElement[];
  activeProjectId?: string;
  onNotify: (message: string) => void;
  onCalculationSaved?: () => void;
}) {
  const nav = useAppNav();
  const screen = (nav.screen ?? '') as FieldTab | '';
  // На хабе раздела ни один калькулятор не открыт: экран выбирается карточкой.
  const tab: FieldTab | '' = screen;
  const setTab = (next: FieldTab) => nav.go('field', next);
  const [siteEngInitialSub, setSiteEngInitialSub] = useState<'sheet-pile' | 'metal-mass'>('sheet-pile');
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [elementId, setElementId] = useState('');
  const [saving, setSaving] = useState(false);

  // Sync active project
  const effectiveProjectId = projects.some(p => p.id === (activeProjectId || projectId))
    ? (activeProjectId || projectId)
    : (projects[0]?.id ?? '');
  const projectElements = useMemo(
    () => elements.filter(e => e.projectId === effectiveProjectId),
    [elements, effectiveProjectId],
  );

  // 1. Rebar substitution
  const [subMode, setSubMode] = useState<'spacing' | 'count'>('spacing');
  const [fromDia, setFromDia] = useState('12');
  const [fromVal, setFromVal] = useState('200');
  const [toDia, setToDia] = useState('14');
  const [customToVal, setCustomToVal] = useState('');

  // 2. Rebar anchorage & lap
  const [lapDia, setLapDia] = useState('16');
  const [concreteClass, setConcreteClass] = useState<ConcreteClassId>('B25');
  const [rebarGrade, setRebarGrade] = useState<RebarGradeId>('A500C');
  const [spliceCond, setSpliceCond] = useState<RebarSpliceCondition>('tension-50');
  const [areaRatio, setAreaRatio] = useState('1.0');

  // 3. Concrete & mixers
  const [concShape, setConcShape] = useState<ConcreteElementShape>('slab');
  const [concL, setConcL] = useState('12');
  const [concW, setConcW] = useState('8');
  const [concH, setConcH] = useState('0.22');
  const [concDia, setConcDia] = useState('0.6');
  const [concCount, setConcCount] = useState('1');
  const [concVoid, setConcVoid] = useState('0');
  const [concWaste, setConcWaste] = useState('2.5');
  const [mixerCap, setMixerCap] = useState('8');

  // 4. Formwork pressure + pour rate + ties
  const [fwHeight, setFwHeight] = useState('3.2');
  const [fwRate, setFwRate] = useState('2.0');
  const [fwTemp, setFwTemp] = useState('15');
  const [fwSelfCompact, setFwSelfCompact] = useState(false);
  const [fwShieldMax, setFwShieldMax] = useState('60');
  const [fwTieSx, setFwTieSx] = useState('0.9');
  const [fwTieSy, setFwTieSy] = useState('1.1');
  const [fwTieCap, setFwTieCap] = useState('90');
  const [fwSlabT, setFwSlabT] = useState('0.25');
  const [fwDeckLive, setFwDeckLive] = useState('2.5');
  const [fwShoreSx, setFwShoreSx] = useState('1.2');
  const [fwShoreSy, setFwShoreSy] = useState('1.2');
  const [fwShoreCap, setFwShoreCap] = useState('25');
  const [fwShoreH, setFwShoreH] = useState('3.0');
  const [fwShoreDia, setFwShoreDia] = useState('60');
  const [fwShoreWall, setFwShoreWall] = useState('3.0');
  const [fwLedgerW, setFwLedgerW] = useState('100');
  const [fwLedgerH, setFwLedgerH] = useState('150');
  const [fwLedgerR, setFwLedgerR] = useState('13');
  const [fwLedgerE, setFwLedgerE] = useState('10000');
  const [fwPourDays, setFwPourDays] = useState('30');
  const [fwCycleDays, setFwCycleDays] = useState('7');

  // 5. Excavation
  const [excL, setExcL] = useState('18');
  const [excW, setExcW] = useState('12');
  const [excH, setExcH] = useState('2.8');
  const [excSlope, setExcSlope] = useState('0.5');
  const [excLoosen, setExcLoosen] = useState('1.2');
  const [excTruck, setExcTruck] = useState('15');
  const [excSub, setExcSub] = useState('80');
  const [excComp, setExcComp] = useState('1.1');

  // 6. Geodetic slope & tolerance
  const [slopeMode, setSlopeMode] = useState<SlopeInputMode>('percent');
  const [slopeVal, setSlopeVal] = useState('2.0');
  const [slopeRun, setSlopeRun] = useState('6.0');
  const [tolMeasured, setTolMeasured] = useState('12');
  const [tolAllowed, setTolAllowed] = useState('15');

  const computed = useMemo(() => {
    try {
      if (!tab) return { ok: false as const, error: 'Выберите расчёт в разделе «Полевые расчёты».' };
      if (tab === 'rebar-sub') {
        if (subMode === 'spacing') {
          const res = calculateRebarSpacingSubstitution({
            fromDiameterMm: parseNum(fromDia),
            fromSpacingMm: parseNum(fromVal),
            toDiameterMm: parseNum(toDia),
            customSpacingMm: customToVal.trim() ? parseNum(customToVal) : null,
          });
          return { ok: true as const, kind: 'rebar-spacing' as const, res };
        }
        const res = calculateRebarCountSubstitution({
          fromDiameterMm: parseNum(fromDia),
          fromCount: parseNum(fromVal),
          toDiameterMm: parseNum(toDia),
          customCount: customToVal.trim() ? parseNum(customToVal) : null,
        });
        return { ok: true as const, kind: 'rebar-count' as const, res };
      }
      if (tab === 'rebar-lap') {
        const res = calculateRebarAnchorageAndLap({
          diameterMm: parseNum(lapDia),
          concreteClass,
          rebarGrade,
          condition: spliceCond,
          areaRatio: parseNum(areaRatio),
        });
        return { ok: true as const, kind: 'rebar-lap' as const, res };
      }
      if (tab === 'concrete') {
        const res = calculateConcreteOrder({
          shape: concShape,
          lengthM: parseNum(concL),
          widthM: parseNum(concW),
          heightM: parseNum(concH),
          diameterM: parseNum(concDia),
          count: parseNum(concCount),
          voidVolumeM3: parseNum(concVoid || '0'),
          wastePercent: parseNum(concWaste || '0'),
          mixerCapacityM3: parseNum(mixerCap),
        });
        return { ok: true as const, kind: 'concrete' as const, res };
      }
      if (tab === 'formwork') {
        const res = evaluateFormworkPourSpeedAndTies({
          pourHeightM: parseNum(fwHeight),
          pourRateMPerHour: parseNum(fwRate),
          concreteTempC: parseNum(fwTemp),
          selfCompacting: fwSelfCompact,
          shieldMaxPressureKPa: parseNum(fwShieldMax),
          tieSpacingHorizontalM: parseNum(fwTieSx),
          tieSpacingVerticalM: parseNum(fwTieSy),
          tieCapacityKN: parseNum(fwTieCap),
          slabThicknessM: parseNum(fwSlabT),
          deckLiveLoadKPa: parseNum(fwDeckLive),
          shoreSpacingXM: parseNum(fwShoreSx),
          shoreSpacingYM: parseNum(fwShoreSy),
          shoreCapacityKN: parseNum(fwShoreCap),
          shoreHeightM: parseNum(fwShoreH),
          shoreOuterDiaMm: parseNum(fwShoreDia),
          shoreWallMm: parseNum(fwShoreWall),
          ledgerWidthMm: parseNum(fwLedgerW),
          ledgerHeightMm: parseNum(fwLedgerH),
          ledgerStrengthMPa: parseNum(fwLedgerR),
          ledgerEMPa: parseNum(fwLedgerE),
          pouringDurationDays: parseNum(fwPourDays),
          turnoverCycleDays: parseNum(fwCycleDays),
        });
        return { ok: true as const, kind: 'formwork' as const, res };
      }
      if (tab === 'earth') {
        const res = calculateExcavationVolume({
          bottomLengthM: parseNum(excL),
          bottomWidthM: parseNum(excW),
          depthM: parseNum(excH),
          slopeRatioM: parseNum(excSlope),
          looseningFactor: parseNum(excLoosen),
          truckCapacityM3: parseNum(excTruck),
          substructureVolumeM3: parseNum(excSub || '0'),
          compactionFactor: parseNum(excComp),
        });
        return { ok: true as const, kind: 'earth' as const, res };
      }
      if (tab === 'norm-checks' || tab === 'rebar-pro' || tab === 'building-modules' || tab === 'norms-field' || tab === 'sheet-nesting' || tab === 'site-plan' || tab === 'rigging') {
        return { ok: true as const, kind: 'norm-checks' as const };
      }
      const slope = calculateSlopeConversion({
        mode: slopeMode,
        value: parseNum(slopeVal),
        runLengthM: parseNum(slopeRun),
      });
      const tolerance = checkGeodeticTolerance(parseNum(tolMeasured), parseNum(tolAllowed));
      return { ok: true as const, kind: 'survey' as const, slope, tolerance };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : 'Проверьте числовые значения.',
      };
    }
  }, [
    tab, subMode, fromDia, fromVal, toDia, customToVal,
    lapDia, concreteClass, rebarGrade, spliceCond, areaRatio,
    concShape, concL, concW, concH, concDia, concCount, concVoid, concWaste, mixerCap,
    fwHeight, fwRate, fwTemp, fwSelfCompact,
    excL, excW, excH, excSlope, excLoosen, excTruck, excSub, excComp,
    fwShieldMax, fwTieSx, fwTieSy, fwTieCap,
    fwSlabT, fwDeckLive, fwShoreSx, fwShoreSy, fwShoreCap, fwShoreH, fwShoreDia, fwShoreWall,
    fwLedgerW, fwLedgerH, fwLedgerR, fwLedgerE, fwPourDays, fwCycleDays,
    slopeMode, slopeVal, slopeRun, tolMeasured, tolAllowed,
  ]);

  const buildSnapshotRecord = async (projId: string) => {
    if (!computed.ok || computed.kind === 'norm-checks') return null;
    let title = 'Полевой расчёт';
    let moduleId = `field-${tab}`;
    let inputs: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string }> = [];
    let results: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string; precision?: number }> = [];
    let warnings: string[] = [];

    if (computed.kind === 'rebar-spacing') {
      title = `Замена арматуры Ø${fromDia} ш.${fromVal} → Ø${toDia} ш.${computed.res.selectedSpacingMm}`;
      inputs = [
        { key: 'fromDia', label: 'Исходный диаметр', value: parseNum(fromDia), unitId: 'mm' },
        { key: 'fromSpacing', label: 'Исходный шаг', value: parseNum(fromVal), unitId: 'mm' },
        { key: 'toDia', label: 'Новый диаметр', value: parseNum(toDia), unitId: 'mm' },
      ];
      results = [
        { key: 'reqArea', label: 'Требуемая площадь As', value: computed.res.requiredAreaMm2PerM, unitId: 'mm2', precision: 1 },
        { key: 'selSpacing', label: 'Принятый шаг', value: computed.res.selectedSpacingMm, unitId: 'mm', precision: 0 },
        { key: 'actArea', label: 'Фактическая площадь As', value: computed.res.actualAreaMm2PerM, unitId: 'mm2', precision: 1 },
        { key: 'delta', label: 'Запас / отклонение', value: computed.res.deltaPercent, precision: 2 },
      ];
      warnings = computed.res.warnings;
    } else if (computed.kind === 'rebar-count') {
      title = `Замена стержней ${fromVal}Ø${fromDia} → ${computed.res.selectedCount}Ø${toDia}`;
      inputs = [
        { key: 'fromDia', label: 'Исходный диаметр', value: parseNum(fromDia), unitId: 'mm' },
        { key: 'fromCount', label: 'Исходное число', value: parseNum(fromVal) },
        { key: 'toDia', label: 'Новый диаметр', value: parseNum(toDia), unitId: 'mm' },
      ];
      results = [
        { key: 'reqArea', label: 'Требуемая As', value: computed.res.requiredAreaMm2, unitId: 'mm2', precision: 1 },
        { key: 'selCount', label: 'Принятое число стержней', value: computed.res.selectedCount, precision: 0 },
        { key: 'actArea', label: 'Фактическая As', value: computed.res.actualAreaMm2, unitId: 'mm2', precision: 1 },
      ];
      warnings = computed.res.warnings;
    } else if (computed.kind === 'rebar-lap') {
      title = `Анкеровка и нахлёст Ø${lapDia} ${rebarGrade} / ${concreteClass}`;
      inputs = [
        { key: 'dia', label: 'Диаметр', value: parseNum(lapDia), unitId: 'mm' },
        { key: 'concrete', label: 'Класс бетона', value: concreteClass },
        { key: 'grade', label: 'Класс арматуры', value: rebarGrade },
      ];
      results = [
        { key: 'l0an', label: 'Базовая длина l0,an', value: computed.res.baseAnchorageMm, unitId: 'mm', precision: 0 },
        { key: 'lan', label: 'Анкеровка с округлением', value: computed.res.anchorageRoundedMm, unitId: 'mm', precision: 0 },
        { key: 'llap', label: 'Нахлёст с округлением', value: computed.res.lapRoundedMm, unitId: 'mm', precision: 0 },
      ];
      warnings = computed.res.warnings;
    } else if (computed.kind === 'concrete') {
      title = `Заказ бетона (${concShape}) · ${fmt(computed.res.orderVolumeM3, 2)} м³`;
      inputs = [
        { key: 'shape', label: 'Тип элемента', value: concShape },
        { key: 'waste', label: 'Запас на потери (%)', value: parseNum(concWaste) },
        { key: 'mixer', label: 'Объём миксера', value: parseNum(mixerCap), unitId: 'm3' },
      ];
      results = [
        { key: 'net', label: 'Чистый объём по чертежу', value: computed.res.netVolumeM3, unitId: 'm3', precision: 2 },
        { key: 'order', label: 'Объём к заказу', value: computed.res.orderVolumeM3, unitId: 'm3', precision: 2 },
        { key: 'trips', label: 'Рейсов миксера', value: computed.res.totalTrips, precision: 0 },
        { key: 'mass', label: 'Масса бетона', value: computed.res.massTons, unitId: 't', precision: 2 },
      ];
      warnings = computed.res.warnings;
    } else if (computed.kind === 'formwork') {
      title = `Давление бетона на опалубку (H=${fwHeight} м) · стойки ${fmt(parseNum(fwShoreSx), 2)}×${fmt(parseNum(fwShoreSy), 2)} м`;
      inputs = [
        { key: 'h', label: 'Высота заливки', value: parseNum(fwHeight), unitId: 'm' },
        { key: 'rate', label: 'Скорость подъёма', value: parseNum(fwRate) },
        { key: 'temp', label: 'Температура смеси °C', value: parseNum(fwTemp) },
        { key: 'slabThickness', label: 'Толщина перекрытия', value: parseNum(fwSlabT), unitId: 'm' },
        { key: 'deckLive', label: 'Нагрузка на настил (рабочие, оборудование)', value: parseNum(fwDeckLive), unitId: 'kPa' },
        { key: 'shoreSpacingX', label: 'Шаг стоек вдоль прогона', value: parseNum(fwShoreSx), unitId: 'm' },
        { key: 'shoreSpacingY', label: 'Шаг рядов стоек', value: parseNum(fwShoreSy), unitId: 'm' },
        { key: 'shoreCapacity', label: 'Несущая способность стойки', value: parseNum(fwShoreCap), unitId: 'kN' },
        { key: 'shoreHeight', label: 'Высота стойки', value: parseNum(fwShoreH), unitId: 'm' },
        { key: 'shoreDia', label: 'Наружный диаметр стойки', value: parseNum(fwShoreDia), unitId: 'mm' },
        { key: 'shoreWall', label: 'Толщина стенки стойки', value: parseNum(fwShoreWall), unitId: 'mm' },
        { key: 'ledger', label: 'Сечение прогона b×h', value: `${fwLedgerW}×${fwLedgerH}`, unitId: 'mm' },
        { key: 'pourDays', label: 'Продолжительность бетонирования по графику', value: parseNum(fwPourDays), unitId: 'day' },
        { key: 'cycleDays', label: 'Цикл оборота комплекта опалубки', value: parseNum(fwCycleDays), unitId: 'day' },
      ];
      results = [
        { key: 'tech', label: 'Оценочное макс. давление', value: computed.res.estimatedMaxKPa, unitId: 'kPa', precision: 1 },
        { key: 'hydro', label: 'Полное гидростатическое', value: computed.res.hydrostaticKPa, unitId: 'kPa', precision: 1 },
        { key: 'deck', label: 'Нагрузка на стойку (настил)', value: computed.res.deckLoadKPa, unitId: 'kPa', precision: 2 },
        { key: 'shoreN', label: 'Нагрузка на стойку', value: computed.res.shoreLoadKN, unitId: 'kN', precision: 2 },
        { key: 'shoreUtil', label: 'Использование стойки по несущей способности', value: computed.res.shoreUtilizationPct, precision: 0 },
        { key: 'shoreCapPass', label: 'Стойка по несущей способности', value: computed.res.passesShoreCapacity ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ' },
        { key: 'shoreMaxStep', label: 'Макс. шаг стоек', value: computed.res.maxShoreSpacingM, unitId: 'm', precision: 2 },
        { key: 'shoreLambda', label: 'Гибкость стойки λ', value: computed.res.shoreSlenderness, precision: 0 },
        { key: 'shoreNcr', label: 'Критическая нагрузка стойки N_кр', value: computed.res.shoreCriticalLoadKN, unitId: 'kN', precision: 1 },
        { key: 'shoreSafety', label: 'Запас устойчивости стойки', value: computed.res.shoreStabilitySafety, precision: 2 },
        { key: 'shoreStabPass', label: 'Устойчивость стойки', value: computed.res.passesShoreStability ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ' },
        { key: 'ledgerQ', label: 'Погонная нагрузка на прогон', value: computed.res.ledgerLineLoadKNPerM, unitId: 'kN/m', precision: 2 },
        { key: 'ledgerM', label: 'Момент в прогоне', value: computed.res.ledgerMomentKNM, unitId: 'kN*m', precision: 2 },
        { key: 'ledgerSigma', label: 'Напряжение в прогоне σ', value: computed.res.ledgerBendingStressMPa, unitId: 'MPa', precision: 2 },
        { key: 'ledgerF', label: 'Прогиб прогона f', value: computed.res.ledgerDeflectionMm, unitId: 'mm', precision: 2 },
        { key: 'ledgerFlim', label: 'Предельный прогиб L/400', value: computed.res.ledgerDeflectionLimitMm, unitId: 'mm', precision: 1 },
        { key: 'ledgerSpan', label: 'Макс. пролёт прогона', value: computed.res.maxLedgerSpanM, unitId: 'm', precision: 2 },
        { key: 'ledgerPass', label: 'Прогон', value: computed.res.ledgerPasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ' },
        { key: 'turnover', label: 'Оборачиваемость комплекта', value: computed.res.formworkTurnover, precision: 2 },
        { key: 'sets', label: 'Комплектов опалубки', value: computed.res.formworkSetsNeeded, precision: 0 },
      ];
      warnings = computed.res.warnings;
    } else if (computed.kind === 'earth') {
      title = `Котлован ${excL}×${excW}×${excH} м · ${fmt(computed.res.denseVolumeM3, 1)} м³`;
      inputs = [
        { key: 'l', label: 'Длина дна', value: parseNum(excL), unitId: 'm' },
        { key: 'w', label: 'Ширина дна', value: parseNum(excW), unitId: 'm' },
        { key: 'h', label: 'Глубина', value: parseNum(excH), unitId: 'm' },
        { key: 'slope', label: 'Заложение откоса m', value: parseNum(excSlope) },
      ];
      results = [
        { key: 'dense', label: 'Выемка в плотном теле', value: computed.res.denseVolumeM3, unitId: 'm3', precision: 2 },
        { key: 'loose', label: 'В рыхлом теле (вывоз)', value: computed.res.looseVolumeM3, unitId: 'm3', precision: 2 },
        { key: 'trips', label: 'Рейсов самосвала', value: computed.res.dumpTruckTrips, precision: 0 },
        { key: 'backfill', label: 'Обратная засыпка (рыхл.)', value: computed.res.backfillCompactedInputM3, unitId: 'm3', precision: 2 },
      ];
      warnings = computed.res.warnings;
    } else {
      moduleId = 'field-survey';
      title = `Уклон ${fmt(computed.slope.percent, 2)}% на L=${slopeRun} м`;
      inputs = [
        { key: 'run', label: 'Длина участка', value: parseNum(slopeRun), unitId: 'm' },
        { key: 'measured', label: 'Изм. отклонение', value: parseNum(tolMeasured), unitId: 'mm' },
        { key: 'allowed', label: 'Допуск', value: parseNum(tolAllowed), unitId: 'mm' },
      ];
      results = [
        { key: 'rise', label: 'Превышение ΔH', value: computed.slope.riseMm, unitId: 'mm', precision: 1 },
        { key: 'permille', label: 'Уклон ‰', value: computed.slope.permille, precision: 2 },
        { key: 'within', label: 'В пределах допуска', value: computed.tolerance.withinTolerance },
      ];
    }

    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId,
      title,
      inputs,
      results,
      steps: computed.kind === 'formwork' ? computed.res.steps : undefined,
      warnings,
    });
  };

  const saveToCalculations = async () => {
    if (!effectiveProjectId) {
      onNotify('Для сохранения снимка сначала создайте проект. Выгрузить в Word/Excel можно и без проекта.');
      return;
    }
    if (!computed.ok) { onNotify(computed.error); return; }
    if (computed.kind === 'norm-checks') return;
    setSaving(true);
    try {
      const record = await buildSnapshotRecord(effectiveProjectId);
      if (!record) return;
      await calculationRepository.save(record.task, record.revision);
      onCalculationSaved?.();
      onNotify('Полевой расчёт сохранён в журнал расчётов проекта.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить расчёт.');
    } finally {
      setSaving(false);
    }
  };

  const exportField = async (format: 'docx' | 'xlsx', share: boolean) => {
    if (!computed.ok) { onNotify(computed.error); return; }
    const record = await buildSnapshotRecord(effectiveProjectId || 'field-standalone');
    if (!record) return;
    const projName = projects.find(p => p.id === effectiveProjectId)?.name ?? 'Полевой расчёт (без проекта)';
    const blob = format === 'docx'
      ? buildCalculationDocx(record.task, projName, [record.revision])
      : buildCalculationXlsx(record.task, projName, [record.revision]);
    const fileName = `${record.task.moduleId}-${new Date().toISOString().slice(0, 10)}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, record.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  /** Расчётная записка с формулами, пунктами норм, выводами и подписями. */
  const exportReport = async (format: 'docx' | 'pdf', share = false) => {
    if (!computed.ok) { onNotify(computed.error); return; }
    const record = await buildSnapshotRecord(effectiveProjectId || 'field-standalone');
    if (!record) return;
    const project = projects.find(p => p.id === effectiveProjectId);
    await exportCalculationReport({
      format,
      share,
      task: record.task,
      revisions: [record.revision],
      context: {
        projectName: project?.name ?? 'Полевой расчёт (без проекта)',
        objectName: project ? `${project.code} · ${project.name}` : undefined,
        executor: elementId ? projectElements.find(el => el.id === elementId)?.name : undefined,
      },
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

  const exportActionBar = (
    <div className="section-actions">
      <button className="secondary-button" disabled={!computed.ok} onClick={() => void exportField('docx', false)}>
        <FileText size={15} /> Word
      </button>
      <button className="secondary-button" disabled={!computed.ok} onClick={() => void exportField('xlsx', false)}>
        <FileSpreadsheet size={15} /> Excel
      </button>
      <button className="secondary-button" disabled={!computed.ok} onClick={() => void exportReport('docx')}>
        <FileText size={15} /> Отчёт
      </button>
      <button className="secondary-button" disabled={!computed.ok} onClick={() => void exportReport('pdf')}>
        <FileText size={15} /> Отчёт PDF
      </button>
      <button className="secondary-button" disabled={!computed.ok} onClick={() => void exportField('docx', true)}>
        <Send size={15} /> На ноутбук
      </button>
      <button className="primary-button" disabled={saving || !computed.ok} onClick={() => void saveToCalculations()}>
        <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить в проект'}
      </button>
    </div>
  );

  return (
    <>
      {tab ? (
        <ScreenHeader
          kicker="Стройплощадка · Конструктор / ПТО"
          title={FIELD_SCREEN_TITLES[tab]}
          onBack={() => nav.back()}
        />
      ) : (
        <div className="page-heading">
          <div>
            <div className="breadcrumb">Стройплощадка · Конструктор / ПТО</div>
            <h1>Полевые расчёты</h1>
            <p>Быстрые инженерные расчёты без обязательной привязки к структуре проекта — с возможностью фиксации снимка.</p>
          </div>
        </div>
      )}

      {tab && tab !== 'norm-checks' && tab !== 'rebar-pro' && tab !== 'building-modules' && tab !== 'norms-field' && tab !== 'sheet-nesting' && tab !== 'site-eng-pro' && tab !== 'site-plan' && tab !== 'rigging' && exportActionBar}

      {tab && projects.length > 0 && (
        <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
          <div className="form-grid">
            <label>
              Проект для сохранения снимка (опционально)
              <select value={effectiveProjectId} onChange={e => { setProjectId(e.target.value); setElementId(''); }}>
                {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label>
              Конструктивный элемент (опционально)
              <select value={elementId} onChange={e => setElementId(e.target.value)}>
                <option value="">Без привязки к элементу</option>
                {projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}
              </select>
            </label>
          </div>
        </section>
      )}

      {!tab && (
      <>
      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div>
            <span className="kicker">БЫСТРЫЙ ДОСТУП НА ПЛОЩАДКЕ</span>
            <h3>Быстрые расчёты</h3>
            <p className="muted-copy">Один тап — и нужный калькулятор открыт. Возврат — кнопкой «Назад» в шапке экрана.</p>
          </div>
        </div>
        <div className="quick-grid">
          {([
            { id: 'rebar-sub', title: 'Замена арматуры', detail: 'Равнопрочная замена Ø и шага/числа', Icon: Layers },
            { id: 'rebar-lap', title: 'Анкеровка и нахлёст', detail: 'СП 63 · длина анкеровки и перепуска', Icon: Anchor },
            { id: 'rebar-pro', title: 'Арматура PRO (BBS)', detail: 'Спецификация, раскрой и отходы', Icon: Scissors },
            { id: 'concrete', title: 'Бетон и миксеры', detail: 'Объём, потери, рейсы миксера', Icon: Boxes },
            { id: 'formwork', title: 'Давление опалубки', detail: 'Скорость заливки и стяжные винты', Icon: HardHat },
            { id: 'earth', title: 'Котлован и грунт', detail: 'Объём выемки, вывоз, засыпка', Icon: Shovel },
            { id: 'rigging', title: 'Строповка и кран', detail: 'Усилия в ветвях и аутригер', Icon: Weight },
            { id: 'survey', title: 'Уклоны и допуски', detail: 'Пересчёт уклонов и проверка допуска', Icon: Compass },
            { id: 'sheet-nesting', title: '2D-раскрой листов', detail: 'Фанера, профлист, ГКЛ — КИМ и карта', Icon: Grid },
            { id: 'building-modules', title: 'ТеплоРасчёт СП 50', detail: 'Стены, кровли, теплопотери, вентиляция, водоснабжение', Icon: Boxes },
            { id: 'site-eng-pro', title: 'Шпунт, откос и металл', detail: 'Шпунт и водоотлив, устойчивость откоса, марши, ОВ, массы → ВОР', Icon: Weight, sub: 'metal-mass' },
            { id: 'site-plan', title: 'Стройгенплан', detail: 'Электро- и водоснабжение площадки · ПОС / ППР', Icon: Zap },
            { id: 'norm-checks', title: 'Проверки СП 63/16/22', detail: 'Колонны, плиты, фундаменты и пакетный режим', Icon: Shield },
            { id: 'norms-field', title: 'Нормы, ПНСВ и нивелир', detail: 'Расход материалов, прогрев и отметки', Icon: HardHat },
          ] as const).map(({ id, title, detail, Icon, ...rest }) => (
            <button
              key={id}
              type="button"
              className="quick-action"
              onClick={() => {
                if ('sub' in rest && rest.sub === 'metal-mass') setSiteEngInitialSub('metal-mass');
                setTab(id as FieldTab);
              }}
            >
              <span className="quick-icon"><Icon size={19} /></span>
              <span>
                <b>{title}</b>
                <small>{detail}</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div>
            <span className="kicker">КОНСТРУКТОР PRO · СП 20 / 63 / 16 / 22 / 24</span>
            <h3>Проверки конструктора</h3>
            <p className="muted-copy">Поэлементные проверки с Load Linking и SVG-схемами открываются в разделе «Нагрузки и МКЭ».</p>
          </div>
        </div>
        <div className="quick-grid">
          {([
            { page: 'loads', title: 'Нагрузки и МКЭ', detail: 'Снег/ветер, плита, колонна, N–M диаграмма', Icon: Layers },
            { page: 'calculations', title: 'Журнал расчётов', detail: 'Снимки с SHA-256, ревизии, экспорт Word/Excel', Icon: Save },
          ] as const).map(({ page, title, detail, Icon }) => (
            <button
              key={page}
              type="button"
              className="quick-action"
              onClick={() => window.dispatchEvent(new CustomEvent('eo:navigate', { detail: page }))}
            >
              <span className="quick-icon"><Icon size={19} /></span>
              <span>
                <b>{title}</b>
                <small>{detail}</small>
              </span>
            </button>
          ))}
        </div>
      </section>
      </>
      )}

      {tab === 'norm-checks' ? (
        <NormChecksWorkspace
          projectId={effectiveProjectId}
          elementId={elementId}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab === 'rebar-pro' ? (
        <RebarProWorkspace
          projectId={effectiveProjectId}
          projectName={projects.find(p => p.id === effectiveProjectId)?.name ?? 'Свободный проект'}
          elementId={elementId}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab === 'building-modules' ? (
        <BuildingModulesWorkspace
          projectId={effectiveProjectId}
          elementId={elementId}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab === 'norms-field' ? (
        <MaterialNormsWorkspace
          projectId={effectiveProjectId}
          elementId={elementId}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab === 'sheet-nesting' ? (
        <SheetNesting2dWorkspace
          projectId={effectiveProjectId}
          elementId={elementId}
          onNotify={onNotify}
        />
      ) : tab === 'site-eng-pro' ? (
        <SiteEngineeringProWorkspace
          key={siteEngInitialSub}
          projectId={effectiveProjectId}
          elementId={elementId}
          initialSub={siteEngInitialSub}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab === 'site-plan' ? (
        <SitePlanWorkspace
          projectId={effectiveProjectId}
          elementId={elementId}
          projectName={projects.find(p => p.id === effectiveProjectId)?.name}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab === 'rigging' ? (
        <RiggingCraneWorkspace
          projectId={effectiveProjectId}
          elementId={elementId}
          projectName={projects.find(p => p.id === effectiveProjectId)?.name}
          onNotify={onNotify}
          onCalculationSaved={onCalculationSaved}
        />
      ) : tab ? (
      <section className="surface-card settings-section">
        {tab === 'rebar-sub' && (
          <>
            <div className="card-title"><div><span className="kicker">АРМАТУРА · ГОСТ 34028 / СП 63</span><h3>Равнопрочная замена диаметра и шага</h3></div><ToleranceQuickCard topic="rebar" /></div>
            <div className="form-grid">
              <label>Схема раскладки<select value={subMode} onChange={e => { setSubMode(e.target.value as 'spacing' | 'count'); setFromVal(e.target.value === 'spacing' ? '200' : '4'); setCustomToVal(''); }}><option value="spacing">Плита / стена (по шагу, мм)</option><option value="count">Балка / колонна (по числу стержней)</option></select></label>
              <label>Исходный диаметр (мм)<select value={fromDia} onChange={e => setFromDia(e.target.value)}>{REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d} ({getRebarSectionSpec(d).areaMm2.toFixed(1)} мм²)</option>)}</select></label>
              <label>{subMode === 'spacing' ? 'Исходный шаг, мм' : 'Исходное количество стержней'}<input inputMode="decimal" value={fromVal} onChange={e => setFromVal(e.target.value)} /></label>
              <label>Новый диаметр (мм)<select value={toDia} onChange={e => setToDia(e.target.value)}>{REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d} ({getRebarSectionSpec(d).massKgPerM.toFixed(3)} кг/м)</option>)}</select></label>
              <label className="form-wide">{subMode === 'spacing' ? 'Свой шаг для проверки, мм (пусто = авто подбор)' : 'Своё число стержней (пусто = авто округление вверх)'}<input inputMode="decimal" value={customToVal} onChange={e => setCustomToVal(e.target.value)} placeholder="Автоматически" /></label>
            </div>
          </>
        )}

        {tab === 'rebar-lap' && (
          <>
            <div className="card-title"><div><span className="kicker">СП 63.13330.2018 · РАЗДЕЛ 10.3</span><h3>Длина анкеровки и перепуска (нахлёста)</h3></div><ToleranceQuickCard topic="rebar" /></div>
            <div className="form-grid">
              <label>Диаметр арматуры, мм<select value={lapDia} onChange={e => setLapDia(e.target.value)}>{REBAR_DIAMETERS_MM.map(d => <option key={d} value={d}>Ø{d} мм</option>)}</select></label>
              <label>Класс бетона<select value={concreteClass} onChange={e => setConcreteClass(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
              <label>Класс арматуры<select value={rebarGrade} onChange={e => setRebarGrade(e.target.value as RebarGradeId)}>{(Object.keys(REBAR_GRADE_PARAMS) as RebarGradeId[]).map(g => <option key={g} value={g}>{REBAR_GRADE_PARAMS[g].label}</option>)}</select></label>
              <label>Условия стыка<select value={spliceCond} onChange={e => setSpliceCond(e.target.value as RebarSpliceCondition)}><option value="tension-50">Растяжение · стык до 50% в 1 сечении (α=1.2)</option><option value="tension-100">Растяжение · стык до 100% в 1 сечении (α=2.0)</option><option value="compression">Сжатие (α=0.75 анк. / 0.9 нахл.)</option></select></label>
              <label className="form-wide">Коэф. использования As,cal / As,ef (0.1–1.0)<input inputMode="decimal" value={areaRatio} onChange={e => setAreaRatio(e.target.value)} /></label>
            </div>
          </>
        )}

        {tab === 'concrete' && (
          <>
            <div className="card-title"><div><span className="kicker">МОНОЛИТНЫЕ РАБОТЫ</span><h3>Объём бетона, потери и заказ миксеров</h3></div><ToleranceQuickCard topic="concrete" /></div>
            <div className="form-grid">
              <label>Тип элемента<select value={concShape} onChange={e => setConcShape(e.target.value as ConcreteElementShape)}><option value="slab">Плита / стена (Д×Ш×Т)</option><option value="beam-column">Колонна / балка (серия)</option><option value="cylinder-pile">Круглая свая / колонна</option><option value="custom-volume">Заданный объём, м³</option></select></label>
              <label>Количество элементов<input inputMode="numeric" value={concCount} onChange={e => setConcCount(e.target.value)} /></label>
              {concShape === 'custom-volume' ? (
                <label className="form-wide">Объём 1 элемента, м³<input inputMode="decimal" value={concL} onChange={e => setConcL(e.target.value)} /></label>
              ) : concShape === 'cylinder-pile' ? (
                <><label>Диаметр, м<input inputMode="decimal" value={concDia} onChange={e => setConcDia(e.target.value)} /></label><label>Высота / глубина, м<input inputMode="decimal" value={concH} onChange={e => setConcH(e.target.value)} /></label></>
              ) : (
                <><label>Длина, м<input inputMode="decimal" value={concL} onChange={e => setConcL(e.target.value)} /></label><label>Ширина, м<input inputMode="decimal" value={concW} onChange={e => setConcW(e.target.value)} /></label><label>Высота / толщина, м<input inputMode="decimal" value={concH} onChange={e => setConcH(e.target.value)} /></label></>
              )}
              <label>Вычет проёмов / пустот, м³<input inputMode="decimal" value={concVoid} onChange={e => setConcVoid(e.target.value)} /></label>
              <label>Запас на потери / уплотнение, %<input inputMode="decimal" value={concWaste} onChange={e => setConcWaste(e.target.value)} /></label>
              <label>Вместимость миксера, м³<input inputMode="decimal" value={mixerCap} onChange={e => setMixerCap(e.target.value)} /></label>
            </div>
          </>
        )}

        {tab === 'formwork' && (
          <>
            <div className="card-title"><div><span className="kicker">ОПАЛУБКА И БЕТОНИРОВАНИЕ · СП 70</span><h3>Боковое давление бетона, макс. скорость заливки и стяжные винты</h3></div><ToleranceQuickCard topic="concrete" /></div>
            <div className="form-grid">
              <label>Высота заливки H, м<input inputMode="decimal" value={fwHeight} onChange={e => setFwHeight(e.target.value)} /></label>
              <label>Скорость подъёма смеси v, м/ч<input inputMode="decimal" value={fwRate} onChange={e => setFwRate(e.target.value)} /></label>
              <label>Температура смеси, °C<input inputMode="decimal" value={fwTemp} onChange={e => setFwTemp(e.target.value)} /></label>
              <label>Допустимое давление на щит, кПа<input inputMode="decimal" value={fwShieldMax} onChange={e => setFwShieldMax(e.target.value)} /></label>
              <label>Шаг стяжек по горизонт., м<input inputMode="decimal" value={fwTieSx} onChange={e => setFwTieSx(e.target.value)} /></label>
              <label>Шаг стяжек по вертикали, м<input inputMode="decimal" value={fwTieSy} onChange={e => setFwTieSy(e.target.value)} /></label>
              <label>Несущая спос. стяжного винта, кН<input inputMode="decimal" value={fwTieCap} onChange={e => setFwTieCap(e.target.value)} /></label>
              <label className="snap-toggle" style={{ minHeight: 42 }}><input type="checkbox" checked={fwSelfCompact} onChange={e => setFwSelfCompact(e.target.checked)} /> Самоуплотняющийся бетон (СУБ — полное гидростат. давление)</label>
            </div>
            <div className="card-title" style={{ marginTop: 14 }}><div><span className="kicker">СТОЙКИ И ПРОГОНЫ ПЕРЕКРЫТИЯ · СП 20 / СП 16 / ГОСТ Р 52085</span><h3>Нагрузка на стойку, устойчивость, прогон и оборачиваемость комплектов</h3></div></div>
            <div className="form-grid">
              <label>Толщина перекрытия h_пл, м<input inputMode="decimal" value={fwSlabT} onChange={e => setFwSlabT(e.target.value)} /></label>
              <label>Нагрузка на настил q_раб, кПа<input inputMode="decimal" value={fwDeckLive} onChange={e => setFwDeckLive(e.target.value)} /></label>
              <label>Шаг стоек вдоль прогона, м<input inputMode="decimal" value={fwShoreSx} onChange={e => setFwShoreSx(e.target.value)} /></label>
              <label>Шаг рядов стоек, м<input inputMode="decimal" value={fwShoreSy} onChange={e => setFwShoreSy(e.target.value)} /></label>
              <label>Несущая способность стойки, кН<input inputMode="decimal" value={fwShoreCap} onChange={e => setFwShoreCap(e.target.value)} /></label>
              <label>Высота стойки, м<input inputMode="decimal" value={fwShoreH} onChange={e => setFwShoreH(e.target.value)} /></label>
              <label>Наружный диаметр стойки, мм<input inputMode="decimal" value={fwShoreDia} onChange={e => setFwShoreDia(e.target.value)} /></label>
              <label>Толщина стенки стойки, мм<input inputMode="decimal" value={fwShoreWall} onChange={e => setFwShoreWall(e.target.value)} /></label>
              <label>Прогон: ширина b, мм<input inputMode="decimal" value={fwLedgerW} onChange={e => setFwLedgerW(e.target.value)} /></label>
              <label>Прогон: высота h, мм<input inputMode="decimal" value={fwLedgerH} onChange={e => setFwLedgerH(e.target.value)} /></label>
              <label>R_и древесины, МПа<input inputMode="decimal" value={fwLedgerR} onChange={e => setFwLedgerR(e.target.value)} /></label>
              <label>E древесины, МПа<input inputMode="decimal" value={fwLedgerE} onChange={e => setFwLedgerE(e.target.value)} /></label>
              <label>Продолжительность бетонирования, сут<input inputMode="decimal" value={fwPourDays} onChange={e => setFwPourDays(e.target.value)} /></label>
              <label>Цикл оборота комплекта, сут<input inputMode="decimal" value={fwCycleDays} onChange={e => setFwCycleDays(e.target.value)} /></label>
            </div>
          </>
        )}

        {tab === 'earth' && (
          <>
            <div className="card-title"><div><span className="kicker">ЗЕМЛЯНЫЕ РАБОТЫ · СП 45.13330</span><h3>Котлован с откосами, вывоз и обратная засыпка</h3></div></div>
            <div className="form-grid">
              <label>Длина по дну, м<input inputMode="decimal" value={excL} onChange={e => setExcL(e.target.value)} /></label>
              <label>Ширина по дну, м<input inputMode="decimal" value={excW} onChange={e => setExcW(e.target.value)} /></label>
              <label>Глубина H, м<input inputMode="decimal" value={excH} onChange={e => setExcH(e.target.value)} /></label>
              <label>Заложение откоса m (1:m, 0 = верт.)<input inputMode="decimal" value={excSlope} onChange={e => setExcSlope(e.target.value)} /></label>
              <label>Коэф. остат. разрыхления (вывоз)<input inputMode="decimal" value={excLoosen} onChange={e => setExcLoosen(e.target.value)} /></label>
              <label>Кузов самосвала, м³<input inputMode="decimal" value={excTruck} onChange={e => setExcTruck(e.target.value)} /></label>
              <label>Объём подземной конструкции, м³<input inputMode="decimal" value={excSub} onChange={e => setExcSub(e.target.value)} /></label>
              <label>Коэф. уплотнения засыпки<input inputMode="decimal" value={excComp} onChange={e => setExcComp(e.target.value)} /></label>
            </div>
          </>
        )}

        {tab === 'survey' && (
          <>
            <div className="card-title"><div><span className="kicker">ГЕОДЕЗИЯ И КОНТРОЛЬ КАЧЕСТВА</span><h3>Пересчёт уклонов и проверка допуска</h3></div><ToleranceQuickCard topic="geodesy" /></div>
            <div className="form-grid">
              <label>Формат уклона<select value={slopeMode} onChange={e => setSlopeMode(e.target.value as SlopeInputMode)}><option value="percent">Проценты (%)</option><option value="permille">Промилле (‰)</option><option value="degrees">Градусы (°)</option><option value="ratio">Отношение 1 : X</option><option value="rise-run">Превышение ΔH (мм) на длине L</option></select></label>
              <label>Значение уклона<input inputMode="decimal" value={slopeVal} onChange={e => setSlopeVal(e.target.value)} /></label>
              <label>Базовая длина L, м<input inputMode="decimal" value={slopeRun} onChange={e => setSlopeRun(e.target.value)} /></label>
              <label>Фактическое отклонение, мм<input inputMode="decimal" value={tolMeasured} onChange={e => setTolMeasured(e.target.value)} /></label>
              <label className="form-wide">Допустимое отклонение по проекту / СП 70, мм<input inputMode="decimal" value={tolAllowed} onChange={e => setTolAllowed(e.target.value)} /></label>
            </div>
          </>
        )}

        <div style={{ marginTop: 18 }}>
          {!computed.ok ? (
            <div className="project-form-errors" role="alert"><p>{computed.error}</p></div>
          ) : (
            <>
              {computed.kind === 'rebar-spacing' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Принятый шаг Ø{toDia}</span><b>{fmt(computed.res.selectedSpacingMm, 0)} мм</b><small>Точный: {fmt(computed.res.exactSpacingMm, 1)} мм</small></div>
                    <div className="metric-card"><span>Площадь факт / треб</span><b>{fmt(computed.res.actualAreaMm2PerM, 1)} мм²/м</b><small>Треб: {fmt(computed.res.requiredAreaMm2PerM, 1)} мм²/м</small></div>
                    <div className="metric-card"><span>Запас сечения</span><b>{computed.res.deltaPercent >= 0 ? '+' : ''}{fmt(computed.res.deltaPercent, 2)}%</b><small>По площади As</small></div>
                    <div className="metric-card"><span>Масса сетки (1 слой)</span><b>{fmt(computed.res.replacedMassKgPerM2, 2)} кг/м²</b><small>Было: {fmt(computed.res.originalMassKgPerM2, 2)} кг/м²</small></div>
                  </div>
                  {computed.res.warnings.length > 0 && <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>}
                </>
              )}

              {computed.kind === 'rebar-count' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Принято Ø{toDia}</span><b>{computed.res.selectedCount} шт.</b><small>Расчётное: {fmt(computed.res.exactCount, 2)} шт.</small></div>
                    <div className="metric-card"><span>Площадь факт / треб</span><b>{fmt(computed.res.actualAreaMm2, 1)} мм²</b><small>Треб: {fmt(computed.res.requiredAreaMm2, 1)} мм²</small></div>
                    <div className="metric-card"><span>Запас сечения</span><b>{computed.res.deltaPercent >= 0 ? '+' : ''}{fmt(computed.res.deltaPercent, 2)}%</b><small>По площади As</small></div>
                    <div className="metric-card"><span>Масса 1 п.м.</span><b>{fmt(computed.res.replacedMassKgPerM, 2)} кг/м</b><small>Было: {fmt(computed.res.originalMassKgPerM, 2)} кг/м</small></div>
                  </div>
                  {computed.res.warnings.length > 0 && <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>}
                </>
              )}

              {computed.kind === 'rebar-lap' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Базовая l₀,an</span><b>{fmt(computed.res.baseAnchorageMm, 0)} мм</b><small>Rbond = {fmt(computed.res.rBondMPa, 2)} МПа</small></div>
                    <div className="metric-card"><span>Анкеровка l_an</span><b>{fmt(computed.res.anchorageRoundedMm, 0)} мм</b><small>Мин.: {fmt(computed.res.anchorageMinMm, 0)} мм ({Math.round(computed.res.anchorageRoundedMm / computed.res.diameterMm)}d)</small></div>
                    <div className="metric-card"><span>Нахлёст l_lap</span><b>{fmt(computed.res.lapRoundedMm, 0)} мм</b><small>Мин.: {fmt(computed.res.lapMinMm, 0)} мм ({Math.round(computed.res.lapRoundedMm / computed.res.diameterMm)}d)</small></div>
                    <div className="metric-card"><span>Rs / Rbt</span><b>{computed.res.rsMPa} / {computed.res.rbtMPa} МПа</b><small>η₁={computed.res.eta1} · η₂={computed.res.eta2}</small></div>
                  </div>
                  <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>
                </>
              )}

              {computed.kind === 'concrete' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Чистый объём</span><b>{fmt(computed.res.netVolumeM3, 2)} м³</b><small>По геометрии и вычетам</small></div>
                    <div className="metric-card"><span>Заказ с запасом</span><b>{fmt(computed.res.orderVolumeM3, 2)} м³</b><small>Масса ~ {fmt(computed.res.massTons, 2)} т</small></div>
                    <div className="metric-card"><span>Рейсов миксеров</span><b>{computed.res.totalTrips} шт.</b><small>Полных: {computed.res.fullMixers} × {mixerCap} м³</small></div>
                    <div className="metric-card"><span>Последний миксер</span><b>{fmt(computed.res.lastMixerVolumeM3, 2)} м³</b><small>Остаток на дозаливку</small></div>
                  </div>
                  {computed.res.warnings.length > 0 && <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>}
                </>
              )}

              {computed.kind === 'formwork' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Макс. боковое давление</span><b>{fmt(computed.res.estimatedMaxKPa, 1)} кПа</b><small>Щит до {fwShieldMax} кПа ({computed.res.passesShield ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'})</small></div>
                    <div className="metric-card"><span>Допустимая скорость v_max</span><b>{fmt(computed.res.maxAllowedPourRateMPerHour, 2)} м/ч</b><small>При T={fwTemp} °C (гидростат. {fmt(computed.res.hydrostaticKPa, 1)} кПа)</small></div>
                    <div className="metric-card"><span>Усилие на стяжной винт</span><b>{fmt(computed.res.tieLoadKN, 1)} кН</b><small>Загрузка {fmt(computed.res.tieUtilizationPct, 0)}% от {fwTieCap} кН</small></div>
                    <div className="metric-card"><span>Активный слой смеси</span><b>{fmt(computed.res.effectiveHeadM, 2)} м</b><small>Приведённая высота</small></div>
                    <div className="metric-card"><span>Нагрузка на стойку</span><b>{fmt(computed.res.shoreLoadKN, 2)} кН</b><small>Настил q = {fmt(computed.res.deckLoadKPa, 2)} кПа · шаг {fmt(parseNum(fwShoreSx), 2)}×{fmt(parseNum(fwShoreSy), 2)} м · {computed.res.passesShoreCapacity ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'} ({fmt(computed.res.shoreUtilizationPct, 0)}% от {fwShoreCap} кН)</small></div>
                    <div className="metric-card"><span>Устойчивость стойки</span><b>{computed.res.passesShoreStability ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b><small>λ = {fmt(computed.res.shoreSlenderness, 0)} · N_кр = {fmt(computed.res.shoreCriticalLoadKN, 1)} кН · запас n = {fmt(computed.res.shoreStabilitySafety, 2)}</small></div>
                    <div className="metric-card"><span>Прогон {fwLedgerW}×{fwLedgerH} мм</span><b>{computed.res.ledgerPasses ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b><small>σ = {fmt(computed.res.ledgerBendingStressMPa, 2)} ≤ {fwLedgerR} МПа · f = {fmt(computed.res.ledgerDeflectionMm, 2)} ≤ {fmt(computed.res.ledgerDeflectionLimitMm, 1)} мм · макс. пролёт {fmt(computed.res.maxLedgerSpanM, 2)} м</small></div>
                    <div className="metric-card"><span>Комплекты опалубки</span><b>{computed.res.formworkSetsNeeded} шт.</b><small>Оборачиваемость {fmt(computed.res.formworkTurnover, 2)} раз · цикл {fwCycleDays} сут при сроке {fwPourDays} сут</small></div>
                  </div>
                  {stepsBlock(computed.res.steps)}
                  <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>
                </>
              )}

              {computed.kind === 'earth' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Выемка (плотное тело)</span><b>{fmt(computed.res.denseVolumeM3, 2)} м³</b><small>Верх: {fmt(computed.res.topLengthM, 2)} × {fmt(computed.res.topWidthM, 2)} м</small></div>
                    <div className="metric-card"><span>Вывоз (рыхлое тело)</span><b>{fmt(computed.res.looseVolumeM3, 2)} м³</b><small>Самосвалов: {computed.res.dumpTruckTrips} рейс.</small></div>
                    <div className="metric-card"><span>Засыпка (плотн.)</span><b>{fmt(computed.res.backfillDenseM3, 2)} м³</b><small>С учётом подземной части</small></div>
                    <div className="metric-card"><span>Завоз грунта засыпки</span><b>{fmt(computed.res.backfillCompactedInputM3, 2)} м³</b><small>С коэф. уплотнения</small></div>
                  </div>
                  {computed.res.warnings.length > 0 && <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>}
                </>
              )}

              {computed.kind === 'survey' && (
                <>
                  <div className="metric-grid">
                    <div className="metric-card"><span>Превышение ΔH</span><b>{fmt(computed.slope.riseMm, 1)} мм</b><small>На длине {fmt(computed.slope.runM, 2)} м (накл. {fmt(computed.slope.inclinedLengthM, 3)} м)</small></div>
                    <div className="metric-card"><span>Уклон (% / ‰)</span><b>{fmt(computed.slope.percent, 3)}% · {fmt(computed.slope.permille, 2)}‰</b><small>Угол: {fmt(computed.slope.degrees, 3)}°{computed.slope.ratioDenominator ? ` · 1:${fmt(computed.slope.ratioDenominator, 1)}` : ''}</small></div>
                    <div className="metric-card"><span>Контроль допуска</span><b>{computed.tolerance.withinTolerance ? 'В ДОПУСКЕ' : `ПРЕВЫШЕНИЕ +${fmt(computed.tolerance.excessMm, 1)} мм`}</b><small>Использование: {fmt(computed.tolerance.utilizationPercent, 1)}%</small></div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </section>
      ) : null}
    </>
  );
}
