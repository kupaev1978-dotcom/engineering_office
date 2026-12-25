import { useEffect, useMemo, useState } from 'react';
import { ArrowDownCircle, FileSpreadsheet, FileText, Save, Send, ShieldCheck } from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import type { ConcreteClassId, RebarGradeId } from '../../core/field/rebar';
import type { WorkVolumeItem } from '../../core/pto/model';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import {
  analyzeBilinearPlasticBeam,
  analyzeDynamicWindAndFrequency,
  analyzeSecondOrderColumnPDelta,
} from '../../core/structural/advancedMechanics';
import {
  checkCfrpStrengthening,
  checkRetainingWallAndBuildDxf,
  computeColumnInteractionDiagram,
  type CfrpStrengtheningMode,
} from '../../core/structural/advancedDesign290';
import {
  ANCHOR_BOLT_SPECS,
  checkAnchorGroupAndBaseplate,
  checkSlabPunchingSp63,
  type AnchorBoltClass,
  type PunchingColumnPosition,
} from '../../core/structural/anchorsAndPunching';
import {
  listLoadTransfers,
  publishLoadTransfer,
  subscribeLoadTransfers,
  type LoadTransferEntry,
} from '../../core/structural/loadLinking';
import {
  calculateSnowWindAndFloorLoads,
  calculateSoilSettlement,
  checkBoltedConnection,
  checkFilletWeld,
  checkFrictionConnection,
  checkPileFoundation,
  checkRcColumnEccentric,
  checkRcSlabTwoWay,
  checkRetainingWall,
  checkSteelColumnBase,
  checkStripFooting,
  checkTimberElementSp64,
  FRICTION_BOLT_CLASSES,
  FRICTION_SURFACES,
  TIMBER_GRADE_PARAMS,
  type FrictionBoltClass,
  type FrictionSurfaceKind,
  type TimberGradeId,
} from '../../core/structural/loadsAndElements';
import { checkPileFullSp24 } from '../../core/structural/pileChecksSp24';
import {
  SOIL_KIND_LABELS,
  STRUCTURE_RIGIDITY_LABELS,
  type SoilKindSp22,
  type StructureRigiditySp22,
} from '../../core/structural/soilFoundationSp22';
import {
  checkFootingBearing,
  checkRcAdoptedReinforcement,
  checkRcShearAndCracking,
  checkRcSlabShear,
  checkSteelColumnBuckling,
  type SteelBucklingCurve,
} from '../../core/structural/normChecks';
import {
  MASONRY_BRICK_GRADES,
  MASONRY_GROUP_LABELS,
  MASONRY_MATERIALS,
  MASONRY_MORTAR_GRADES,
  MASONRY_SHEAR_SECTION_LABELS,
  MASONRY_SUPPORT_LENGTH_FACTOR,
  checkMasonryLintel,
  checkMasonryLocalCompression,
  checkMasonryPier,
  checkMasonryReinforcedCompression,
  checkMasonryShear,
  checkMasonryWallStability,
  type MasonryGroup,
  type MasonryMaterialId,
  type MasonryShearSection,
  type MasonrySupportMode,
} from '../../core/structural/masonryChecks';
import {
  STEEL_LOCAL_MEMBER_LABELS,
  STEEL_WEB_PANEL_SUPPORT_LABELS,
  STEEL_WELD_SEAM_LABELS,
  checkSteelLocalStability,
  checkSteelWebPanel,
  type SteelLocalMemberKind,
  type SteelWebPanelFlangeSupport,
  type SteelWeldSeamType,
} from '../../core/structural/steelLocalStability';
import { checkSteelEccentricCompression } from '../../core/structural/steelEccentric';
import {
  MASONRY_ANCHOR_KINDS,
  MASONRY_ANCHOR_STEELS,
  checkMasonryAnchor,
  type MasonryAnchorKind,
  type MasonryAnchorSteel,
} from '../../core/structural/masonryAnchors';
import {
  CORBEL_LOAD_KIND_LABELS,
  checkSteelCorbel,
  type CorbelLoadKind,
} from '../../core/structural/steelCorbel';
import { ALL_STEEL_PROFILES_CATALOG } from '../../core/structural/beamBending';
import { profileMinInertiaCm4, steelBendingUtilization } from '../../core/norms/steelAssortment';
import { AssortmentPicker } from '../shared/AssortmentPicker';
import { CityClimatePicker } from '../shared/CityClimatePicker';
import {
  CITY_CLIMATE,
  CITY_CLIMATE_WITH_SNOW_WIND,
  citySeismicityNote,
  effectiveSeismicityPoints,
  findCityClimate,
} from '../../core/norms/cityClimate';
import {
  BUILDING_FIRE_DEGREE_REQUIREMENTS,
  FIRE_MEMBER_KIND_LABELS,
  checkFireResistance,
  type BuildingFireDegree,
  type FireMemberKind,
} from '../../core/structural/fireResistance';
import {
  analyzeStripOnElasticFoundation,
  checkFoundationSlabEccentric,
} from '../../core/structural/elasticFoundation';
import {
  SEISMIC_BUILDINGS,
  SEISMIC_SOILS,
  calculateSeismicLoadSp14,
  type SeismicBuildingType,
  type SeismicSoilCategory,
  type SeismicityPoints,
} from '../../core/structural/seismicSp14';
import {
  ALL_BATCH_CHECK_KINDS,
  BATCH_CHECK_ELEMENT_HINTS,
  BATCH_CHECK_ELEMENT_TYPES,
  BATCH_CHECK_LABELS,
  BATCH_CHECK_SHORT_LABELS,
  BATCH_LOAD_LABELS,
  runBatchCheck,
  runBatchChecksForAllKinds,
  summarizeBatchByKind,
  summarizeBatchOutcomes,
  type BatchCheckInput,
  type BatchCheckKind,
  type BatchCheckOutcome,
} from '../../core/structural/batchChecks';
import {
  LOOP_STEEL_GRADES,
  TRAVERSE_STEELS,
  TRAVERSE_TUBES,
  type LoopSteelGrade,
  type TraverseSteel,
} from '../../core/field/mountingLoopsAndTraverse';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { SP_EXAMPLES, type SpExampleId } from '../../core/calculations/spExamples';
import { SpExampleCard } from '../shared/SpExampleCard';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { countLabel } from '../../core/units/model';
import { DESIGNER_MODULE_LABELS, getDesignerGroup, type DesignerGroupId, type DesignerModule } from './designerChecksGroups';

/** Проверка пакетного режима → модуль формы, из которой берутся её общие параметры. */
const BATCH_KIND_MODULE: Partial<Record<BatchCheckKind, DesignerModule>> = {
  'rc-shear-crack': 'rc-shear-crack',
  'punching-shear': 'slab-punching',
  'rc-adopted-rebar': 'rc-adopted-rebar',
  'rc-slab-transverse': 'rc-slab-transverse',
  'steel-buckling': 'steel-buckling',
  'footing-bearing': 'footing-bearing',
  masonry: 'masonry',
  'steel-local': 'steel-local',
  'steel-web-panel': 'steel-web-panel',
  'steel-corbel': 'steel-corbel',
  'steel-bolts': 'steel-joints',
  'steel-friction': 'steel-friction',
  'steel-weld': 'steel-joints',
  'masonry-anchor': 'anchors-base',
  'fire-resistance': 'fire-resistance',
  'elastic-strip': 'elastic-foundation',
  'elastic-slab': 'elastic-foundation',
  'pile-sp24': 'piles-sp24',
  'timber-sp64': 'timber-sp64',
};

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

export function DesignerChecksWorkspace({
  projects,
  elements = [],
  activeProjectId,
  group,
  onNotify,
  onCalculationSaved,
}: {
  projects: Project[];
  elements?: ConstructionElement[];
  activeProjectId?: string;
  group?: DesignerGroupId | 'batch';
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const isBatchScreen = group === 'batch';
  const activeGroup = getDesignerGroup(group);
  const groupModules = activeGroup?.modules ?? [];
  const [mod, setMod] = useState<DesignerModule>(() => groupModules[0] ?? 'snow-wind-floor');
  const [saving, setSaving] = useState(false);
  const [linkedElementId, setLinkedElementId] = useState('');
  const [appliedExampleId, setAppliedExampleId] = useState<SpExampleId | null>(null);

  useEffect(() => {
    if (groupModules.length > 0 && !groupModules.includes(mod)) setMod(groupModules[0]);
  }, [group]);

  useEffect(() => {
    setAppliedExampleId(null);
  }, [mod]);

  const effectiveProjId = activeProjectId || projects[0]?.id || '';
  const projectElements = useMemo(
    () => elements.filter(e => e.projectId === effectiveProjId),
    [elements, effectiveProjId],
  );
  const [transfers, setTransfers] = useState<LoadTransferEntry[]>(() => listLoadTransfers(effectiveProjId));
  const [selectedTransferId, setSelectedTransferId] = useState('');

  useEffect(() => {
    const reload = () => {
      const next = listLoadTransfers(effectiveProjId);
      setTransfers(next);
      if (next.length && !next.some(t => t.id === selectedTransferId)) setSelectedTransferId(next[0].id);
    };
    reload();
    return subscribeLoadTransfers(reload);
  }, [effectiveProjId]);

  // 1. Snow/Wind/Floor
  const [sg, setSg] = useState('1.5'), [muSnow, setMuSnow] = useState('1.0');
  const [w0, setW0] = useState('0.30'), [kz, setKz] = useState('1.0'), [cWind, setCWind] = useState('1.4');
  const [snowWindCityId, setSnowWindCityId] = useState('');
  const [slabT, setSlabT] = useState('200'), [finishQ, setFinishQ] = useState('1.5'), [liveQ, setLiveQ] = useState('2.0');
  const [floors, setFloors] = useState('5'), [tribArea, setTribArea] = useState('36');

  // 2. RC Slab
  const [lx, setLx] = useState('4.5'), [ly, setLy] = useState('6.0'), [sh, setSh] = useState('200'), [scov, setScov] = useState('30');
  const [sq, setSq] = useState('10.5'), [sMode, setSMode] = useState<'four-sides' | 'one-way'>('four-sides');
  const [sConc, setSConc] = useState<ConcreteClassId>('B25'), [sGrade, setSGrade] = useState<'A400' | 'A500C'>('A500C');

  // 3. RC Column
  const [colN, setColN] = useState('1400'), [colM, setColM] = useState('85'), [colB, setColB] = useState('400'), [colH, setColH] = useState('400');
  const [colL0, setColL0] = useState('4.2'), [colCov, setColCov] = useState('40'), [colAsProv, setColAsProv] = useState('2512');

  // 3a-2. N-M Interaction Diagram (SP 63)
  const [nmB, setNmB] = useState('400'), [nmH, setNmH] = useState('500'), [nmCov, setNmCov] = useState('45');
  const [nmConc, setNmConc] = useState<ConcreteClassId>('B25'), [nmGrade, setNmGrade] = useState<RebarGradeId>('A500C');
  const [nmAs, setNmAs] = useState('1256'), [nmAsc, setNmAsc] = useState('1256');
  const [nmL0, setNmL0] = useState('3.6'), [nmN, setNmN] = useState('1600'), [nmM, setNmM] = useState('145');

  // 3a-3. CFRP Strengthening
  const [cfMode, setCfMode] = useState<CfrpStrengtheningMode>('beam-flexure');
  const [cfB, setCfB] = useState('300'), [cfH, setCfH] = useState('500'), [cfConc, setCfConc] = useState<ConcreteClassId>('B25');
  const [cfAs, setCfAs] = useState('1018'), [cfDemand, setCfDemand] = useState('240');
  const [cfThick, setCfThick] = useState('0.167'), [cfWidth, setCfWidth] = useState('250'), [cfEf, setCfEf] = useState('230000'), [cfLen, setCfLen] = useState('6.0');
  const [sendingCfrp, setSendingCfrp] = useState(false);

  // 5b. Retaining L/T-Wall + DXF
  const [rwdH, setRwdH] = useState('3.5'), [rwdB, setRwdB] = useState('2.4'), [rwdToe, setRwdToe] = useState('0.45');
  const [rwdStemT, setRwdStemT] = useState('0.35'), [rwdFootT, setRwdFootT] = useState('0.40');
  const [rwdPhi, setRwdPhi] = useState('28'), [rwdGamma, setRwdGamma] = useState('18.5'), [rwdRgr, setRwdRgr] = useState('220');
  const [rwdMu, setRwdMu] = useState('0.45'), [rwdQ, setRwdQ] = useState('10');

  // 3b. Slab Punching (SP 63, единый модуль)
  const [pchPos, setPchPos] = useState<PunchingColumnPosition>('interior');
  const [pchA, setPchA] = useState('400'), [pchB, setPchB] = useState('400');
  const [pchH, setPchH] = useState('220'), [pchCov, setPchCov] = useState('35');
  const [pchConc, setPchConc] = useState<ConcreteClassId>('B25');
  const [pchF, setPchF] = useState('520'), [pchMx, setPchMx] = useState('25'), [pchMy, setPchMy] = useState('10');
  const [pchHole, setPchHole] = useState('0');
  const [pchStirArea, setPchStirArea] = useState('50.3'), [pchRsw, setPchRsw] = useState('240');

  // 3c. Anchor Group & Baseplate / Embedded Plate
  const [ancClass, setAncClass] = useState<AnchorBoltClass>('M24-09G2S');
  const [ancConc, setAncConc] = useState<ConcreteClassId>('B25');
  const [ancRows, setAncRows] = useState('2'), [ancPerRow, setAncPerRow] = useState('2');
  const [ancS1, setAncS1] = useState('260'), [ancS2, setAncS2] = useState('240');
  const [ancC1, setAncC1] = useState('250'), [ancC2, setAncC2] = useState('250');
  const [ancHef, setAncHef] = useState('360');
  const [ancN, setAncN] = useState('320'), [ancM, setAncM] = useState('48'), [ancV, setAncV] = useState('45');
  const [ancCracked, setAncCracked] = useState(true);

  // Анкер в кладку (СП 15.13330 / СП 63.13330)
  const [ancMode, setAncMode] = useState<'concrete' | 'masonry'>('concrete');
  const [maMat, setMaMat] = useState<MasonryMaterialId>('brick-ceramic');
  const [maR, setMaR] = useState(String(MASONRY_MATERIALS['brick-ceramic'].defaultRMPa));
  const [maKind, setMaKind] = useState<MasonryAnchorKind>('chemical');
  const [maSteel, setMaSteel] = useState<MasonryAnchorSteel>('5.8');
  const [maD, setMaD] = useState('12'), [maHef, setMaHef] = useState('100');
  const [maWall, setMaWall] = useState('380');
  const [maCount, setMaCount] = useState('2');
  const [maStep, setMaStep] = useState('200'), [maEdge, setMaEdge] = useState('250');
  const [maN, setMaN] = useState('8'), [maV, setMaV] = useState('4');
  const [maE, setMaE] = useState('30'), [maWasher, setMaWasher] = useState('40');
  const [maRatedN, setMaRatedN] = useState('6'), [maRatedV, setMaRatedV] = useState('5');

  // 4. Steel joints (Bolts, Weld, Base)
  const [jointKind, setJointKind] = useState<'bolts' | 'weld' | 'base'>('bolts');
  const [bN, setBN] = useState('180'), [bCnt, setBCnt] = useState('4'), [bDia, setBDia] = useState('20'), [bPlanes, setBPlanes] = useState('1'), [bThick, setBThick] = useState('12'), [bRbs, setBRbs] = useState('320'), [bRbp, setBRbp] = useState('400');
  const [bTension, setBTension] = useState('0'), [bRbt, setBRbt] = useState('220');
  const [wForce, setWForce] = useState('240'), [wKf, setWKf] = useState('8'), [wLen, setWLen] = useState('300'), [wRwf, setWRwf] = useState('180'), [wRwz, setWRwz] = useState('170');
  const [bpN, setBpN] = useState('950'), [bpM, setBpM] = useState('45'), [bpB, setBpB] = useState('420'), [bpL, setBpL] = useState('480'), [bpT, setBpT] = useState('28'), [bpC, setBpC] = useState('110'), [bpRb, setBpRb] = useState('14.5'), [bpRy, setBpRy] = useState('240');

  // 5. Geotech (Settlement, Strip Footing, Piles, Retaining Wall)
  const [geoKind, setGeoKind] = useState<'settlement' | 'strip' | 'pile' | 'retaining'>('settlement');
  const [stripN, setStripN] = useState('220'), [stripM, setStripM] = useState('8'), [stripWall, setStripWall] = useState('0.3'), [stripB, setStripB] = useState('1.4'), [stripH, setStripH] = useState('400'), [stripD, setStripD] = useState('1.5'), [stripR, setStripR] = useState('210');

  // 6. Timber SP 64
  const [timGrade, setTimGrade] = useState<TimberGradeId>('grade-2'), [timB, setTimB] = useState('100'), [timH, setTimH] = useState('200'), [timL, setTimL] = useState('4.5'), [timQ, setTimQ] = useState('3.2'), [timN, setTimN] = useState('0'), [timLef, setTimLef] = useState('3.0');
  const [timBracing, setTimBracing] = useState('4.5'), [timSupport, setTimSupport] = useState('150');

  // Свайный фундамент по СП 24 (осадка, горизонтальная нагрузка, отрицательное трение)
  const [pfSide, setPfSide] = useState('300'), [pfLen, setPfLen] = useState('9');
  const [pfR, setPfR] = useState('3200'), [pfF, setPfF] = useState('38'), [pfGammaK, setPfGammaK] = useState('1.4');
  const [pfCount, setPfCount] = useState('4'), [pfNx, setPfNx] = useState('2'), [pfNy, setPfNy] = useState('2');
  const [pfSx, setPfSx] = useState('0.9'), [pfSy, setPfSy] = useState('0.9');
  const [pfN, setPfN] = useState('1400'), [pfM, setPfM] = useState('120'), [pfX, setPfX] = useState('0.5'), [pfSumX2, setPfSumX2] = useState('1.0');
  const [pfE, setPfE] = useState('20'), [pfNu, setPfNu] = useState('0.3'), [pfEb, setPfEb] = useState('30000');
  const [pfSlim, setPfSlim] = useState('100'), [pfH, setPfH] = useState('40'), [pfK, setPfK] = useState('8000'), [pfUlim, setPfUlim] = useState('10');
  const [pfNegL, setPfNegL] = useState('3'), [pfNegF, setPfNegF] = useState('15');

  // 7. Isolated Advanced Mechanics
  const [advKind, setAdvKind] = useState<'p-delta' | 'plastic' | 'wind-dyn'>('p-delta');
  const [pdScheme, setPdScheme] = useState<'cantilever' | 'pinned-pinned'>('cantilever');
  const [pdH, setPdH] = useState('6.0'), [pdE, setPdE] = useState('206000'), [pdI, setPdI] = useState('8748'), [pdN, setPdN] = useState('650'), [pdQ, setPdQ] = useState('2.5'), [pdTopH, setPdTopH] = useState('25');
  const [plSup, setPlSup] = useState<'pinned-pinned' | 'fixed-fixed' | 'cantilever'>('fixed-fixed');
  const [plL, setPlL] = useState('6.0'), [plQ, setPlQ] = useState('45'), [plE, setPlE] = useState('206000'), [plI, setPlI] = useState('6320'), [plWel, setPlWel] = useState('427'), [plWpl, setPlWpl] = useState('488'), [plRy, setPlRy] = useState('240');
  const [wdH, setWdH] = useState('42'), [wdB, setWdB] = useState('18'), [wdE, setWdE] = useState('30000'), [wdI, setWdI] = useState('24'), [wdMass, setWdMass] = useState('85'), [wdTopMass, setWdTopMass] = useState('40'), [wdW0, setWdW0] = useState('0.30'), [wdTerr, setWdTerr] = useState<'A' | 'B' | 'C'>('B');
  const [geoP, setGeoP] = useState('180'), [geoD, setGeoD] = useState('1.8'), [geoB, setGeoB] = useState('2.2'), [geoL, setGeoL] = useState('2.4');
  const [e1, setE1] = useState('14'), [h1, setH1] = useState('3.5'), [e2, setE2] = useState('24'), [h2, setH2] = useState('6.0');
  const [geoAboveGamma, setGeoAboveGamma] = useState('17.5');
  const [geoAllowS, setGeoAllowS] = useState('100');
  const [geoG1, setGeoG1] = useState('18.5'), [geoPhi1, setGeoPhi1] = useState('24'), [geoC1, setGeoC1] = useState('10');
  const [geoG2, setGeoG2] = useState('19.5'), [geoPhi2, setGeoPhi2] = useState('30'), [geoC2, setGeoC2] = useState('4');
  const [geoSoilKind, setGeoSoilKind] = useState<SoilKindSp22>('silty-sand');
  const [geoLiquidity, setGeoLiquidity] = useState('0.3');
  const [geoRigidity, setGeoRigidity] = useState<StructureRigiditySp22>('rigid-lh1_5');
  const [geoKappa, setGeoKappa] = useState<'tables' | 'tests'>('tables');
  // R по формуле (5.7) СП 22.13330 — альтернатива ручному вводу в ленте и подошве
  const [spRMode, setSpRMode] = useState<'manual' | 'sp22'>('manual');
  const [spRKind, setSpRKind] = useState<SoilKindSp22>('silty-sand');
  const [spRLiquidity, setSpRLiquidity] = useState('0.3');
  const [spRRigidity, setSpRRigidity] = useState<StructureRigiditySp22>('rigid-lh1_5');
  const [spRKappa, setSpRKappa] = useState<'tables' | 'tests'>('tables');
  const [spRPhi, setSpRPhi] = useState('24');
  const [spRC, setSpRC] = useState('10');
  const [spRGamma, setSpRGamma] = useState('18.5');
  const [spRGammaAbove, setSpRGammaAbove] = useState('17.5');
  const [spRThickness, setSpRThickness] = useState('6');
  const [pileSide, setPileSide] = useState('300'), [pileLen, setPileLen] = useState('9'), [pileR, setPileR] = useState('3200'), [pileF, setPileF] = useState('38'), [pileCnt, setPileCnt] = useState('4'), [pileN, setPileN] = useState('1600'), [pileM, setPileM] = useState('120'), [pileX, setPileX] = useState('0.5'), [pileSumX2, setPileSumX2] = useState('1.0');
  const [rwH, setRwH] = useState('3.2'), [rwB, setRwB] = useState('2.2'), [rwG, setRwG] = useState('135'), [rwPhi, setRwPhi] = useState('28'), [rwGamma, setRwGamma] = useState('18.5'), [rwQ, setRwQ] = useState('10'), [rwMu, setRwMu] = useState('0.45');

  // 8. Norm checks: RC shear & cracks, punching shear, steel buckling, footing bearing
  const [nscQ, setNscQ] = useState('120'), [nscM, setNscM] = useState('85');
  const [nscB, setNscB] = useState('250'), [nscH, setNscH] = useState('500'), [nscCov, setNscCov] = useState('40');
  const [nscClass, setNscClass] = useState<ConcreteClassId>('B25');
  const [nscStirDia, setNscStirDia] = useState('8'), [nscStirLegs, setNscStirLegs] = useState('2'), [nscStirStep, setNscStirStep] = useState('150');
  const [nscMainAs, setNscMainAs] = useState('1256'), [nscMainDia, setNscMainDia] = useState('20'), [nscCrackLim, setNscCrackLim] = useState('0.3');
  const [nscRsw, setNscRsw] = useState('280'), [nscBentAs, setNscBentAs] = useState('0'), [nscBentAngle, setNscBentAngle] = useState('45');

  // Проверка принятого армирования по прочности (СП 63)
  const [rabKind, setRabKind] = useState<'beam' | 'slab' | 'column'>('beam');
  const [rabB, setRabB] = useState('300'), [rabH, setRabH] = useState('550'), [rabCov, setRabCov] = useState('45');
  const [rabConc, setRabConc] = useState<ConcreteClassId>('B25'), [rabGrade, setRabGrade] = useState<RebarGradeId>('A500C');
  const [rabAs, setRabAs] = useState('1256'), [rabAsc, setRabAsc] = useState('0');
  const [rabM, setRabM] = useState('180'), [rabN, setRabN] = useState('0'), [rabL0, setRabL0] = useState('4.2');

  // Поперечная арматура плиты (срез плиты, СП 63)
  const [sltQ, setSltQ] = useState('95'), [sltH, setSltH] = useState('200'), [sltCov, setSltCov] = useState('30');
  const [sltConc, setSltConc] = useState<ConcreteClassId>('B25');
  const [sltDia, setSltDia] = useState(''), [sltLegs, setSltLegs] = useState('2'), [sltSpacing, setSltSpacing] = useState('');
  const [sltRsw, setSltRsw] = useState('280');

  // Устойчивость отсека стенки (СП 16 п. 8.5.2)
  const [swpH, setSwpH] = useState('900'), [swpTw, setSwpTw] = useState('6');
  const [swpBf, setSwpBf] = useState('250'), [swpTf, setSwpTf] = useState('14');
  const [swpRy, setSwpRy] = useState('240'), [swpM, setSwpM] = useState('320'), [swpQ, setSwpQ] = useState('120');
  const [swpA, setSwpA] = useState('1400'), [swpWeld, setSwpWeld] = useState<SteelWeldSeamType>('double');
  const [swpSupport, setSwpSupport] = useState<SteelWebPanelFlangeSupport>('other');
  const [swpF, setSwpF] = useState('0'), [swpLef, setSwpLef] = useState('');

  // Фрикционный стык (СП 16 п. 14.3)
  const [frClass, setFrClass] = useState<FrictionBoltClass>('10.9');
  const [frDia, setFrDia] = useState('20'), [frCount, setFrCount] = useState('8'), [frPlanes, setFrPlanes] = useState('1');
  const [frN, setFrN] = useState('320'), [frSurface, setFrSurface] = useState<FrictionSurfaceKind>('flame');
  const [frLoading, setFrLoading] = useState<'static' | 'dynamic'>('static');
  const [frRbt, setFrRbt] = useState('770'), [frTension, setFrTension] = useState('0');

  const [nsbProfileId, setNsbProfileId] = useState('30K1');
  const [nsbN, setNsbN] = useState('850'), [nsbLef, setNsbLef] = useState('4.2'), [nsbA, setNsbA] = useState('79.6');
  const [nsbImin, setNsbImin] = useState('2920'), [nsbRy, setNsbRy] = useState('240'), [nsbCurve, setNsbCurve] = useState<SteelBucklingCurve>('b');
  // Внецентренное сжатие стальной колонны (СП 16.13330, п. 9.2.2, формула 109)
  const [seProfile, setSeProfile] = useState('25K1');
  const [seN, setSeN] = useState('850'), [seM, setSeM] = useState('90'), [seLef, setSeLef] = useState('4.2');
  const [seRy, setSeRy] = useState('240'), [seGammaC, setSeGammaC] = useState('1');
  const [seEta, setSeEta] = useState('1');
  const [seCurve, setSeCurve] = useState<SteelBucklingCurve>('b');

  // Местная устойчивость стенки и пояса двутавра (СП 16, п. 8.5.1 / 8.5.9)
  const [slKind, setSlKind] = useState<SteelLocalMemberKind>('beam');
  const [slH, setSlH] = useState('500'), [slTw, setSlTw] = useState('8');
  const [slBf, setSlBf] = useState('200'), [slTf, setSlTf] = useState('12');
  const [slRy, setSlRy] = useState('240');
  const [slLambda, setSlLambda] = useState('60');
  const [slWeld, setSlWeld] = useState<SteelWeldSeamType>('double');
  const [slLocalStress, setSlLocalStress] = useState(false);
  const [slSpacing, setSlSpacing] = useState('');

  // Стальная консоль / кронштейн (СП 16)
  const [cbKind, setCbKind] = useState<CorbelLoadKind>('point');
  const [cbProfile, setCbProfile] = useState('30B1');
  const [cbL, setCbL] = useState('1.2');
  const [cbP, setCbP] = useState('40'), [cbQ, setCbQ] = useState('6');
  const [cbRy, setCbRy] = useState('240'), [cbGammaC, setCbGammaC] = useState('1');
  const [cbDefl, setCbDefl] = useState('200');
  const [cbKf, setCbKf] = useState('10'), [cbRwf, setCbRwf] = useState('180'), [cbRwz, setCbRwz] = useState('170');
  const [cbSelfWeight, setCbSelfWeight] = useState(true);
  const [cbTw, setCbTw] = useState(''), [cbTf, setCbTf] = useState('');
  const [cbBracing, setCbBracing] = useState('');
  const [cbTopFlange, setCbTopFlange] = useState(true);
  const [cbEcc, setCbEcc] = useState('0');

  const [nfbN, setNfbN] = useState('650'), [nfbMx, setNfbMx] = useState('45'), [nfbMy, setNfbMy] = useState('15');
  const [nfbB, setNfbB] = useState('2.0'), [nfbL, setNfbL] = useState('2.2'), [nfbD, setNfbD] = useState('1.5'), [nfbR, setNfbR] = useState('220');

  // 9. Masonry SP 15: pier compression, local compression, lintel bearing, shear, wall stability, mesh reinforcement
  const [masKind, setMasKind] = useState<'pier' | 'bearing' | 'lintel' | 'shear' | 'stability' | 'reinforced'>('pier');
  const [masMat, setMasMat] = useState<MasonryMaterialId>('brick-ceramic');
  const [masR, setMasR] = useState(String(MASONRY_MATERIALS['brick-ceramic'].defaultRMPa));
  const [masB, setMasB] = useState('1200'), [masH, setMasH] = useState('380');
  const [masWallH, setMasWallH] = useState('3.3'), [masSupport, setMasSupport] = useState<MasonrySupportMode>('floor');
  const [masN, setMasN] = useState('420'), [masM, setMasM] = useState('25');
  const [masBearW, setMasBearW] = useState('250'), [masBearL, setMasBearL] = useState('190');
  const [masPattern, setMasPattern] = useState<'uniform' | 'concentrated'>('uniform');
  const [masLq, setMasLq] = useState('14'), [masLspan, setMasLspan] = useState('1.5'), [masLsup, setMasLsup] = useState('150');
  // Срез кладки (п. 7.20) и устойчивость стены (п. 7.7, 9.20–9.24), армирование сетками (п. 7.31)
  const [masShearQ, setMasShearQ] = useState('45'), [masShearN, setMasShearN] = useState('180'), [masShearM, setMasShearM] = useState('0');
  const [masShearSection, setMasShearSection] = useState<MasonryShearSection>('unbonded');
  const [masMortar, setMasMortar] = useState('50'), [masBrick, setMasBrick] = useState('100');
  const [masHollow, setMasHollow] = useState(true), [masWet, setMasWet] = useState(false);
  const [masWallT, setMasWallT] = useState('380'), [masWallLen, setMasWallLen] = useState('1200');
  const [masFreeLen, setMasFreeLen] = useState('4.5'), [masGroup, setMasGroup] = useState<MasonryGroup>('I');
  const [masOpenings, setMasOpenings] = useState('0.8'), [masLongReinf, setMasLongReinf] = useState(false), [masTopUnbraced, setMasTopUnbraced] = useState(false), [masNonLoadBearing, setMasNonLoadBearing] = useState(false);
  const [masMIn, setMasMIn] = useState('18'), [masMOut, setMasMOut] = useState('12');
  const [masMeshD, setMasMeshD] = useState('4'), [masMeshC, setMasMeshC] = useState('100'), [masMeshS, setMasMeshS] = useState('200');
  const [masMeshRs, setMasMeshRs] = useState('263'), [masVoids, setMasVoids] = useState('8');

  // 10. Fire resistance SP 2.13130: RC slabs/columns and steel members
  const [frKind, setFrKind] = useState<FireMemberKind>('rc-slab');
  const [frDegree, setFrDegree] = useState<BuildingFireDegree>('II');
  const [frLoad, setFrLoad] = useState('0.7');
  const [frThickness, setFrThickness] = useState('120');
  const [frAxis, setFrAxis] = useState('30');
  const [frArea, setFrArea] = useState('32.7');
  const [frPerimeter, setFrPerimeter] = useState('95');

  // 11. Elastic (Winkler) foundation: strip/beam with epures and eccentric slab with tilt
  const [efKind, setEfKind] = useState<'strip' | 'slab'>('strip');
  const [efL, setEfL] = useState('12'), [efB, setEfB] = useState('1.0'), [efH, setEfH] = useState('0.4');
  const [efE, setEfE] = useState('30000'), [efK, setEfK] = useState('20000');
  const [efQ, setEfQ] = useState('150'), [efP, setEfP] = useState('300'), [efPa, setEfPa] = useState('6');
  const [efR, setEfR] = useState('250'), [efSlim, setEfSlim] = useState('100');
  const [efsB, setEfsB] = useState('6'), [efsL, setEfsL] = useState('8'), [efsN, setEfsN] = useState('4000');
  const [efsMx, setEfsMx] = useState('1200'), [efsMy, setEfsMy] = useState('800');
  const [efsK, setEfsK] = useState('20000'), [efsR, setEfsR] = useState('250');
  const [efsSlim, setEfsSlim] = useState('100'), [efsTilt, setEfsTilt] = useState('0.004');

  // 12. Seismic load SP 14: first-mode equivalent static loads and floor forces
  const [seisPoints, setSeisPoints] = useState<SeismicityPoints>(7);
  const [seisCityId, setSeisCityId] = useState('');
  const selectedSeisCity = useMemo(
    () => (seisCityId ? findCityClimate(seisCityId) : undefined),
    [seisCityId],
  );
  const [seisSoil, setSeisSoil] = useState<SeismicSoilCategory>('II');
  const [seisBuilding, setSeisBuilding] = useState<SeismicBuildingType>('frame-rc');
  const [seisFloors, setSeisFloors] = useState('9');
  const [seisFloorH, setSeisFloorH] = useState('3.0');
  const [seisFloorWeight, setSeisFloorWeight] = useState('800');
  const [seisPlanB, setSeisPlanB] = useState('24'), [seisEcc, setSeisEcc] = useState('0');

  // Пакетный прогон проверок СП по элементам проекта
  const [batchKind, setBatchKind] = useState<BatchCheckKind>('rc-shear-crack');
  const [batchIds, setBatchIds] = useState<string[]>([]);
  const [batchLoads, setBatchLoads] = useState<Record<string, string>>({});
  const [batchOutcomes, setBatchOutcomes] = useState<BatchCheckOutcome[] | null>(null);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchShowAll, setBatchShowAll] = useState(false);
  const [batchAllKinds, setBatchAllKinds] = useState(false);
  // Параметры петель и траверсы для пакетного режима (их формы — в «Строповка и кран»).
  const [bLoopMass, setBLoopMass] = useState('4.2');
  const [bLoopCount, setBLoopCount] = useState('4');
  const [bLoopWorking, setBLoopWorking] = useState('3');
  const [bLoopAngle, setBLoopAngle] = useState('0');
  const [bLoopDyn, setBLoopDyn] = useState('1.4');
  const [bLoopGrade, setBLoopGrade] = useState<LoopSteelGrade>('A240');
  const [bLoopDia, setBLoopDia] = useState('14');
  const [bLoopAnchor, setBLoopAnchor] = useState('450');
  const [bTraverseMass, setBTraverseMass] = useState('6.0');
  const [bTraverseDyn, setBTraverseDyn] = useState('1.1');
  const [bTraverseSpan, setBTraverseSpan] = useState('2.4');
  const [bTraverseAngle, setBTraverseAngle] = useState('20');
  const [bTraverseTubeId, setBTraverseTubeId] = useState('108x5');
  const [bTraverseSteel, setBTraverseSteel] = useState<TraverseSteel>('C245');
  const [bTraverseEye, setBTraverseEye] = useState('160');
  const [bTraverseWeldKf, setBTraverseWeldKf] = useState('6');
  const [bTraverseWeldLen, setBTraverseWeldLen] = useState('240');

  const batchKindSummary = useMemo(() => summarizeBatchByKind(batchOutcomes ?? []), [batchOutcomes]);
  const batchElementRows = useMemo(() => {
    const map = new Map<string, { code: string; name: string }>();
    for (const o of batchOutcomes ?? []) map.set(o.elementId, { code: o.code, name: o.name });
    return [...map.entries()];
  }, [batchOutcomes]);
  const batchCellOutcomes = useMemo(() => {
    const map = new Map<string, BatchCheckOutcome>();
    for (const o of batchOutcomes ?? []) map.set(`${o.elementId}||${o.kind}`, o);
    return map;
  }, [batchOutcomes]);

  const activeTransfer = transfers.find(t => t.id === selectedTransferId) ?? transfers[0] ?? null;

  const applyTransferToActiveModule = () => {
    if (!activeTransfer) return;
    const nVal = String(Math.abs(activeTransfer.axialForceKN));
    const vVal = String(Math.abs(activeTransfer.shearForceKN));
    const mVal = String(Math.abs(activeTransfer.momentKNM));
    if (mod === 'rc-column') {
      setColN(nVal);
      setColM(mVal);
    } else if (mod === 'nm-column') {
      setNmN(nVal);
      setNmM(mVal);
    } else if (mod === 'slab-punching') {
      setPchF(nVal);
      setPchMx(mVal);
    } else if (mod === 'anchors-base') {
      setAncN(nVal);
      setAncV(vVal);
      setAncM(mVal);
    } else if (mod === 'steel-joints') {
      if (jointKind === 'base') { setBpN(nVal); setBpM(mVal); }
      else if (jointKind === 'bolts') setBN(vVal !== '0' ? vVal : nVal);
      else setWForce(vVal !== '0' ? vVal : nVal);
    } else if (mod === 'geotech') {
      if (geoKind === 'pile') { setPileN(nVal); setPileM(mVal); }
      else if (geoKind === 'strip') { setStripN(nVal); setStripM(mVal); }
    } else if (mod === 'advanced-mech' && advKind === 'p-delta') {
      setPdN(nVal);
      if (activeTransfer.shearForceKN > 0) setPdTopH(vVal);
    }
    onNotify(`Нагрузка из «${activeTransfer.sourceTitle} · ${activeTransfer.supportLabel}» подставлена в текущий расчёт.`);
  };

  const computed = useMemo(() => {
    try {
      if (mod === 'snow-wind-floor') {
        return {
          ok: true as const, kind: mod,
          res: calculateSnowWindAndFloorLoads({
            snowSgKPa: parseNum(sg), snowMu: parseNum(muSnow), windW0KPa: parseNum(w0), windKHeight: parseNum(kz), windAeroC: parseNum(cWind),
            slabThicknessMm: parseNum(slabT), floorFinishKPa: parseNum(finishQ), liveFloorKPa: parseNum(liveQ), floorCount: parseNum(floors), tributaryAreaM2: parseNum(tribArea),
          }),
        };
      }
      if (mod === 'rc-slab') {
        return {
          ok: true as const, kind: mod,
          res: checkRcSlabTwoWay({
            spanXM: parseNum(lx), spanYM: parseNum(ly), thicknessMm: parseNum(sh), coverMm: parseNum(scov),
            designLoadKPa: parseNum(sq), supportMode: sMode, concreteClass: sConc, rebarGrade: sGrade,
          }),
        };
      }
      if (mod === 'rc-column') {
        return {
          ok: true as const, kind: mod,
          res: checkRcColumnEccentric({
            axialForceKN: parseNum(colN), momentKNM: parseNum(colM), widthMm: parseNum(colB), heightMm: parseNum(colH),
            effectiveLengthM: parseNum(colL0), coverMm: parseNum(colCov), concreteClass: sConc, rebarGrade: sGrade,
            providedTotalAsMm2: colAsProv.trim() ? parseNum(colAsProv) : undefined,
          }),
        };
      }
      if (mod === 'nm-column') {
        return {
          ok: true as const, kind: 'nm-column' as const,
          res: computeColumnInteractionDiagram({
            widthMm: parseNum(nmB), heightMm: parseNum(nmH), coverMm: parseNum(nmCov),
            concreteClass: nmConc, rebarGrade: nmGrade, asTensionMm2: parseNum(nmAs), asCompMm2: parseNum(nmAsc),
            effectiveLengthM: parseNum(nmL0), designAxialCompressionKN: parseNum(nmN), designMomentKNM: parseNum(nmM),
          }),
        };
      }
      if (mod === 'cfrp-strengthening') {
        return {
          ok: true as const, kind: 'cfrp-strengthening' as const,
          res: checkCfrpStrengthening({
            mode: cfMode, widthMm: parseNum(cfB), heightMm: parseNum(cfH), concreteClass: cfConc,
            existingRebarAreaMm2: parseNum(cfAs), rebarGrade: 'A500C', targetDemandValue: parseNum(cfDemand),
            cfrpThicknessMm: parseNum(cfThick), cfrpWidthMm: parseNum(cfWidth), cfrpModulusEfMPa: parseNum(cfEf), elementLengthM: parseNum(cfLen),
          }),
        };
      }
      if (mod === 'retaining-dxf') {
        return {
          ok: true as const, kind: 'retaining-dxf' as const,
          res: checkRetainingWallAndBuildDxf({
            wallHeightM: parseNum(rwdH), footingWidthM: parseNum(rwdB), toeLengthM: parseNum(rwdToe),
            stemThicknessBaseM: parseNum(rwdStemT), footingThicknessM: parseNum(rwdFootT),
            soilPhiDeg: parseNum(rwdPhi), soilUnitWeightKNM3: parseNum(rwdGamma), soilAllowableBearingKPa: parseNum(rwdRgr),
            baseFrictionMu: parseNum(rwdMu), surchargeQKPa: parseNum(rwdQ || '0'), concreteClass: 'B25', rebarGrade: 'A500C',
          }),
        };
      }
      if (mod === 'slab-punching') {
        return {
          ok: true as const, kind: 'slab-punching' as const,
          res: checkSlabPunchingSp63({
            columnPosition: pchPos,
            colWidthXMm: parseNum(pchA),
            colDepthYMm: parseNum(pchB),
            slabThicknessMm: parseNum(pchH),
            coverMm: parseNum(pchCov),
            concreteClass: pchConc,
            punchingForceKN: parseNum(pchF),
            momentXKNM: parseNum(pchMx || '0'),
            momentYKNM: parseNum(pchMy || '0'),
            openingDeductionMm: parseNum(pchHole || '0'),
            stirrupAreaPerPerimeterStepMm2: pchStirArea.trim() ? parseNum(pchStirArea) : undefined,
            rebarRswMPa: pchRsw.trim() ? parseNum(pchRsw) : undefined,
          }),
        };
      }
      if (mod === 'anchors-base') {
        if (ancMode === 'masonry') {
          return {
            ok: true as const, kind: 'masonry-anchor' as const,
            res: checkMasonryAnchor({
              material: maMat,
              resistanceMPa: parseNum(maR),
              anchorKind: maKind,
              steel: maSteel,
              diameterMm: parseNum(maD),
              embedmentMm: parseNum(maHef),
              wallThicknessMm: parseNum(maWall),
              anchorCount: Math.round(parseNum(maCount)),
              spacingMm: parseNum(maStep),
              edgeDistanceMm: parseNum(maEdge),
              tensionKN: parseNum(maN || '0'),
              shearKN: parseNum(maV || '0'),
              eccentricityMm: parseNum(maE || '0'),
              washerDiameterMm: parseNum(maWasher || '0') || undefined,
              ratedPulloutPerAnchorKN: maRatedN.trim() ? parseNum(maRatedN) : undefined,
              ratedShearPerAnchorKN: maRatedV.trim() ? parseNum(maRatedV) : undefined,
            }),
          };
        }
        return {
          ok: true as const, kind: 'anchors-base' as const,
          res: checkAnchorGroupAndBaseplate({
            boltClass: ancClass,
            concreteClass: ancConc,
            rowsAlongM: Math.round(parseNum(ancRows)),
            boltsPerRow: Math.round(parseNum(ancPerRow)),
            spacingAlongMMm: parseNum(ancS1),
            spacingAcrossMMm: parseNum(ancS2 || '200'),
            edgeDistC1Mm: parseNum(ancC1),
            edgeDistC2Mm: parseNum(ancC2),
            embedmentDepthHefMm: parseNum(ancHef),
            axialForceKN: parseNum(ancN),
            momentKNM: parseNum(ancM || '0'),
            shearForceKN: parseNum(ancV || '0'),
            crackedConcrete: ancCracked,
          }),
        };
      }
      if (mod === 'steel-joints') {
        if (jointKind === 'bolts') {
          return {
            ok: true as const, kind: 'bolts' as const,
            res: checkBoltedConnection({
              shearForceKN: parseNum(bN), boltCount: parseNum(bCnt), boltDiameterMm: parseNum(bDia),
              shearPlanes: parseNum(bPlanes), sumPlateThicknessMm: parseNum(bThick),
              rbsMPa: parseNum(bRbs), rbpMPa: parseNum(bRbp),
              tensionForceKN: parseNum(bTension || '0'),
              rbtMPa: bRbt.trim() ? parseNum(bRbt) : undefined,
            }),
          };
        }
        if (jointKind === 'weld') {
          return { ok: true as const, kind: 'weld' as const, res: checkFilletWeld({ forceKN: parseNum(wForce), legKfMm: parseNum(wKf), weldLengthMm: parseNum(wLen), rwfMPa: parseNum(wRwf), rwzMPa: parseNum(wRwz) }) };
        }
        return { ok: true as const, kind: 'base' as const, res: checkSteelColumnBase({ axialForceKN: parseNum(bpN), momentKNM: parseNum(bpM), plateWidthBMm: parseNum(bpB), plateLengthLMm: parseNum(bpL), plateThicknessMm: parseNum(bpT), cantileverMm: parseNum(bpC), concreteBearingRblocMPa: parseNum(bpRb), steelRyMPa: parseNum(bpRy) }) };
      }
      if (mod === 'timber-sp64') {
        return {
          ok: true as const, kind: 'timber-sp64' as const,
          res: checkTimberElementSp64({
            grade: timGrade, widthMm: parseNum(timB), heightMm: parseNum(timH),
            spanM: parseNum(timL), uniformLoadKNM: parseNum(timQ), axialCompressionKN: parseNum(timN), effectiveLengthM: parseNum(timLef),
            lateralBracingM: timBracing.trim() ? parseNum(timBracing) : undefined,
            supportLengthMm: timSupport.trim() ? parseNum(timSupport) : undefined,
          }),
        };
      }
      if (mod === 'piles-sp24') {
        return {
          ok: true as const, kind: 'piles-sp24' as const,
          res: checkPileFullSp24({
            pileSideMm: parseNum(pfSide), pileLengthM: parseNum(pfLen),
            tipResistanceR_KPa: parseNum(pfR), avgShaftFrictionF_KPa: parseNum(pfF),
            gammaK: parseNum(pfGammaK || '1.4'), pileCount: parseNum(pfCount),
            pilesAlongX: Math.round(parseNum(pfNx)), pilesAlongY: Math.round(parseNum(pfNy)),
            pileSpacingXM: parseNum(pfSx), pileSpacingYM: parseNum(pfSy),
            verticalLoadKN: parseNum(pfN), momentXKNM: parseNum(pfM || '0'),
            maxRowOffsetM: parseNum(pfX), sumX2M2: parseNum(pfSumX2),
            soilModulusMPa: parseNum(pfE), poissonRatio: parseNum(pfNu || '0.3'),
            concreteModulusMPa: parseNum(pfEb || '30000'), allowableSettlementMm: parseNum(pfSlim || '100'),
            horizontalForceKN: parseNum(pfH || '0'), proportionalCoefficientKNM4: parseNum(pfK || '8000'),
            horizontalAllowanceMm: parseNum(pfUlim || '10'),
            negativeFrictionLengthM: parseNum(pfNegL || '0'), negativeFrictionKPa: parseNum(pfNegF || '0'),
          }),
        };
      }
      if (mod === 'advanced-mech') {
        if (advKind === 'p-delta') {
          return {
            ok: true as const, kind: 'p-delta' as const,
            res: analyzeSecondOrderColumnPDelta({
              scheme: pdScheme, heightM: parseNum(pdH), elasticModulusMPa: parseNum(pdE),
              inertiaCm4: parseNum(pdI), axialCompressionKN: parseNum(pdN), transverseUniformKNM: parseNum(pdQ), topHorizontalForceKN: parseNum(pdTopH),
            }),
          };
        }
        if (advKind === 'plastic') {
          return {
            ok: true as const, kind: 'plastic' as const,
            res: analyzeBilinearPlasticBeam({
              supportKind: plSup, spanM: parseNum(plL), appliedUniformLoadKNM: parseNum(plQ),
              elasticModulusMPa: parseNum(plE), inertiaCm4: parseNum(plI), elasticSectionModulusCm3: parseNum(plWel),
              plasticSectionModulusCm3: parseNum(plWpl), yieldStrengthRyMPa: parseNum(plRy),
            }),
          };
        }
        return {
          ok: true as const, kind: 'wind-dyn' as const,
          res: analyzeDynamicWindAndFrequency({
            heightM: parseNum(wdH), widthAcrossWindM: parseNum(wdB), elasticModulusMPa: parseNum(wdE),
            inertiaM4: parseNum(wdI), linearMassTonsPerM: parseNum(wdMass), topLumpedMassTons: parseNum(wdTopMass || '0'),
            windW0KPa: parseNum(wdW0), terrainType: wdTerr,
          }),
        };
      }
      if (mod === 'geotech') {
        if (geoKind === 'settlement') {
          return {
            ok: true as const, kind: 'settlement' as const,
            res: calculateSoilSettlement({
              pressureKPa: parseNum(geoP),
              depthM: parseNum(geoD),
              widthBM: parseNum(geoB),
              lengthLM: parseNum(geoL),
              aboveBaseGammaKNM3: parseNum(geoAboveGamma || '17.5'),
              allowableSettlementMm: parseNum(geoAllowS || '100'),
              soilKind: geoSoilKind,
              liquidityIndex: parseNum(geoLiquidity || '0'),
              structureRigidity: geoRigidity,
              strengthByTables: geoKappa === 'tables',
              layers: [
                { name: 'Слой 1', thicknessM: parseNum(h1), modulusMPa: parseNum(e1), gammaKNM3: parseNum(geoG1 || '18.5'), phiDeg: parseNum(geoPhi1 || '0'), cohesionKPa: parseNum(geoC1 || '0') },
                { name: 'Слой 2', thicknessM: parseNum(h2), modulusMPa: parseNum(e2), gammaKNM3: parseNum(geoG2 || '19.5'), phiDeg: parseNum(geoPhi2 || '0'), cohesionKPa: parseNum(geoC2 || '0') },
              ],
            }),
          };
        }
        if (geoKind === 'strip') {
          return {
            ok: true as const, kind: 'strip' as const,
            res: checkStripFooting({
              linearLoadKNPerM: parseNum(stripN), momentKNMPerM: parseNum(stripM), wallThicknessM: parseNum(stripWall),
              footingWidthBM: parseNum(stripB), footingHeightMm: parseNum(stripH), embedmentDepthM: parseNum(stripD),
              soilRKPa: spRMode === 'sp22' ? undefined : parseNum(stripR),
              autoResistance: spRMode === 'sp22'
                ? {
                  layers: [{ name: 'Слой 1', thicknessM: parseNum(spRThickness), gammaKNM3: parseNum(spRGamma), phiDeg: parseNum(spRPhi), cohesionKPa: parseNum(spRC) }],
                  aboveBaseGammaKNM3: parseNum(spRGammaAbove), soilKind: spRKind, liquidityIndex: parseNum(spRLiquidity),
                  structureRigidity: spRRigidity, strengthByTables: spRKappa === 'tables',
                }
                : undefined,
            }),
          };
        }
        if (geoKind === 'pile') {
          return { ok: true as const, kind: 'pile' as const, res: checkPileFoundation({ pileSideMm: parseNum(pileSide), pileLengthM: parseNum(pileLen), tipResistanceR_KPa: parseNum(pileR), avgShaftFrictionF_KPa: parseNum(pileF), pileCount: parseNum(pileCnt), verticalLoadKN: parseNum(pileN), momentXKNM: parseNum(pileM), maxRowOffsetM: parseNum(pileX), sumX2M2: parseNum(pileSumX2) }) };
        }
      }
      if (mod === 'footing-bearing') {
        return {
          ok: true as const, kind: 'footing-bearing' as const,
          res: checkFootingBearing({
            verticalLoadKN: parseNum(nfbN), momentXKNM: parseNum(nfbMx), momentYKNM: parseNum(nfbMy),
            widthBM: parseNum(nfbB), lengthLM: parseNum(nfbL), depthM: parseNum(nfbD),
            soilResistanceKPa: spRMode === 'sp22' ? undefined : parseNum(nfbR),
            autoResistance: spRMode === 'sp22'
              ? {
                layers: [{ name: 'Слой 1', thicknessM: parseNum(spRThickness), gammaKNM3: parseNum(spRGamma), phiDeg: parseNum(spRPhi), cohesionKPa: parseNum(spRC) }],
                aboveBaseGammaKNM3: parseNum(spRGammaAbove), soilKind: spRKind, liquidityIndex: parseNum(spRLiquidity),
                structureRigidity: spRRigidity, strengthByTables: spRKappa === 'tables',
              }
              : undefined,
          }),
        };
      }
      if (mod === 'rc-shear-crack') {
        return {
          ok: true as const, kind: 'rc-shear-crack' as const,
          res: checkRcShearAndCracking({
            shearForceKN: parseNum(nscQ), serviceMomentKNM: parseNum(nscM), widthMm: parseNum(nscB), heightMm: parseNum(nscH),
            coverMm: parseNum(nscCov), concreteClass: nscClass, stirrupDiaMm: parseNum(nscStirDia),
            stirrupLegs: parseNum(nscStirLegs), stirrupSpacingMm: parseNum(nscStirStep),
            mainRebarAreaMm2: parseNum(nscMainAs), mainBarDiaMm: parseNum(nscMainDia), crackLimitMm: parseNum(nscCrackLim),
            rswMPa: nscRsw.trim() ? parseNum(nscRsw) : undefined,
            bentBarAreaMm2: parseNum(nscBentAs || '0'),
            bentBarAngleDeg: parseNum(nscBentAngle || '45'),
          }),
        };
      }
      if (mod === 'rc-adopted-rebar') {
        return {
          ok: true as const, kind: 'rc-adopted-rebar' as const,
          res: checkRcAdoptedReinforcement({
            sectionKind: rabKind,
            widthMm: parseNum(rabB), heightMm: parseNum(rabH), coverMm: parseNum(rabCov),
            concreteClass: rabConc, rebarGrade: rabGrade,
            providedAreaMm2: parseNum(rabAs),
            providedCompressionAreaMm2: rabAsc.trim() && parseNum(rabAsc) > 0 ? parseNum(rabAsc) : undefined,
            designMomentKNM: parseNum(rabM || '0'),
            designAxialForceKN: rabKind === 'column' ? parseNum(rabN || '0') : 0,
            effectiveLengthM: rabKind === 'column' && rabL0.trim() ? parseNum(rabL0) : undefined,
          }),
        };
      }
      if (mod === 'rc-slab-transverse') {
        return {
          ok: true as const, kind: 'rc-slab-transverse' as const,
          res: checkRcSlabShear({
            shearForceKNPerM: parseNum(sltQ),
            slabThicknessMm: parseNum(sltH), coverMm: parseNum(sltCov), concreteClass: sltConc,
            stirrupDiaMm: sltDia.trim() ? parseNum(sltDia) : undefined,
            stirrupLegs: parseInt(sltLegs, 10) || 2,
            stirrupSpacingMm: sltSpacing.trim() ? parseNum(sltSpacing) : undefined,
            rswMPa: sltRsw.trim() ? parseNum(sltRsw) : undefined,
          }),
        };
      }
      if (mod === 'steel-web-panel') {
        return {
          ok: true as const, kind: 'steel-web-panel' as const,
          res: checkSteelWebPanel({
            heightMm: parseNum(swpH), webThicknessMm: parseNum(swpTw),
            flangeWidthMm: parseNum(swpBf), flangeThicknessMm: parseNum(swpTf),
            ryMPa: parseNum(swpRy), momentKNM: parseNum(swpM || '0'), shearForceKN: parseNum(swpQ || '0'),
            panelLengthMm: parseNum(swpA),
            weldType: swpWeld,
            flangeSupport: swpSupport,
            localForceKN: parseNum(swpF || '0'),
            localLoadLengthMm: swpLef.trim() ? parseNum(swpLef) : undefined,
          }),
        };
      }
      if (mod === 'steel-friction') {
        return {
          ok: true as const, kind: 'steel-friction' as const,
          res: checkFrictionConnection({
            boltClass: frClass, boltDiameterMm: parseNum(frDia), boltCount: parseNum(frCount),
            frictionPlanes: parseNum(frPlanes), shearForceKN: parseNum(frN),
            surface: frSurface, loading: frLoading,
            rbtMPa: frRbt.trim() ? parseNum(frRbt) : undefined,
            tensionPerBoltKN: parseNum(frTension || '0'),
          }),
        };
      }
      if (mod === 'steel-buckling') {
        return { ok: true as const, kind: 'steel-buckling' as const, res: checkSteelColumnBuckling({ axialForceKN: parseNum(nsbN), effectiveLengthM: parseNum(nsbLef), areaCm2: parseNum(nsbA), inertiaMinCm4: parseNum(nsbImin), ryMPa: parseNum(nsbRy), curve: nsbCurve }) };
      }
      if (mod === 'steel-eccentric') {
        const profile = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === seProfile) ?? ALL_STEEL_PROFILES_CATALOG[0];
        return {
          ok: true as const, kind: 'steel-eccentric' as const,
          res: checkSteelEccentricCompression({
            axialForceKN: parseNum(seN),
            momentKNM: parseNum(seM),
            effectiveLengthM: parseNum(seLef),
            areaCm2: profile.areaCm2,
            inertiaCm4: profile.ixCm4,
            sectionModulusCm3: profile.wxCm3,
            ryMPa: parseNum(seRy),
            gammaC: parseNum(seGammaC || '1'),
            shapeFactor: parseNum(seEta || '1'),
            curve: seCurve,
          }),
        };
      }
      if (mod === 'steel-local') {
        return {
          ok: true as const, kind: 'steel-local' as const,
          res: checkSteelLocalStability({
            memberKind: slKind,
            heightMm: parseNum(slH), webThicknessMm: parseNum(slTw),
            flangeWidthMm: parseNum(slBf), flangeThicknessMm: parseNum(slTf),
            ryMPa: parseNum(slRy),
            memberSlenderness: slKind === 'column' ? parseNum(slLambda) : undefined,
            weldType: slWeld,
            hasLocalStress: slLocalStress,
            stiffenerSpacingMm: slSpacing.trim() ? parseNum(slSpacing) : null,
          }),
        };
      }
      if (mod === 'steel-corbel') {
        return {
          ok: true as const, kind: 'steel-corbel' as const,
          res: checkSteelCorbel({
            profileId: cbProfile,
            lengthM: parseNum(cbL),
            loadKind: cbKind,
            pointLoadKN: parseNum(cbP || '0'),
            uniformLoadKNM: parseNum(cbQ || '0'),
            ryMPa: parseNum(cbRy),
            gammaC: parseNum(cbGammaC || '1'),
            deflectionLimitDenom: parseNum(cbDefl || '200'),
            includeSelfWeight: cbSelfWeight,
            webThicknessMm: cbTw.trim() ? parseNum(cbTw) : undefined,
            flangeThicknessMm: cbTf.trim() ? parseNum(cbTf) : undefined,
            bracingSpacingM: cbBracing.trim() ? parseNum(cbBracing) : null,
            loadToTopFlange: cbTopFlange,
            loadEccentricityMm: parseNum(cbEcc || '0'),
            weldLegMm: parseNum(cbKf),
            rwfMPa: parseNum(cbRwf),
            rwzMPa: cbRwz.trim() ? parseNum(cbRwz) : undefined,
          }),
        };
      }
      if (mod === 'masonry') {
        if (masKind === 'pier') {
          return { ok: true as const, kind: 'masonry' as const, res: checkMasonryPier({ material: masMat, resistanceMPa: parseNum(masR), widthMm: parseNum(masB), heightMm: parseNum(masH), wallHeightM: parseNum(masWallH), support: masSupport, axialForceKN: parseNum(masN), momentKNM: parseNum(masM || '0') }) };
        }
        if (masKind === 'bearing') {
          return { ok: true as const, kind: 'masonry' as const, res: checkMasonryLocalCompression({ material: masMat, resistanceMPa: parseNum(masR), loadKN: parseNum(masN), bearingWidthMm: parseNum(masBearW), bearingLengthMm: parseNum(masBearL), loadPattern: masPattern }) };
        }
        if (masKind === 'lintel') {
          return { ok: true as const, kind: 'masonry' as const, res: checkMasonryLintel({ material: masMat, resistanceMPa: parseNum(masR), uniformLoadKNM: parseNum(masLq), spanM: parseNum(masLspan), supportDepthMm: parseNum(masLsup), wallThicknessMm: parseNum(masBearW) }) };
        }
        if (masKind === 'shear') {
          return {
            ok: true as const, kind: 'masonry' as const,
            res: checkMasonryShear({
              material: masMat, widthMm: parseNum(masWallLen), heightMm: parseNum(masWallT),
              shearForceKN: parseNum(masShearQ), axialForceKN: parseNum(masShearN || '0'), momentKNM: parseNum(masShearM || '0'),
              section: masShearSection, mortarGrade: parseNum(masMortar), brickGrade: parseNum(masBrick),
              hollow: masHollow, wet: masWet,
            }),
          };
        }
        if (masKind === 'stability') {
          return {
            ok: true as const, kind: 'masonry' as const,
            res: checkMasonryWallStability({
              material: masMat, resistanceMPa: parseNum(masR),
              thicknessMm: parseNum(masWallT), lengthMm: parseNum(masWallLen), storeyHeightM: parseNum(masWallH),
              freeLengthM: masFreeLen.trim() ? parseNum(masFreeLen) : undefined,
              support: masSupport, mortarGrade: parseNum(masMortar), masonryGroup: masGroup,
              openingsRatio: masOpenings.trim() ? parseNum(masOpenings) : undefined,
              longitudinalReinforcement: masLongReinf, topUnbraced: masTopUnbraced, nonLoadBearing: masNonLoadBearing,
              axialForceKN: parseNum(masN), momentInPlaneKNM: parseNum(masMIn || '0'), momentOutOfPlaneKNM: parseNum(masMOut || '0'),
            }),
          };
        }
        return {
          ok: true as const, kind: 'masonry' as const,
          res: checkMasonryReinforcedCompression({
            material: masMat, resistanceMPa: parseNum(masR),
            wireDiameterMm: parseNum(masMeshD), cellMm: parseNum(masMeshC), layerStepMm: parseNum(masMeshS),
            steelRsMPa: parseNum(masMeshRs || '0') || undefined, voidRatioPercent: parseNum(masVoids || '0'),
            mortarGrade: parseNum(masMortar),
            widthMm: parseNum(masB), heightMm: parseNum(masH), wallHeightM: parseNum(masWallH), support: masSupport,
            axialForceKN: parseNum(masN), momentKNM: parseNum(masM || '0'),
          }),
        };
      }
      if (mod === 'fire-resistance') {
        return {
          ok: true as const,
          kind: 'fire-resistance' as const,
          res: checkFireResistance({
            memberKind: frKind,
            buildingDegree: frDegree,
            loadUtilization: parseNum(frLoad),
            thicknessMm: parseNum(frThickness || '0'),
            axisDistanceMm: parseNum(frAxis || '0'),
            areaCm2: parseNum(frArea || '0'),
            heatedPerimeterCm: parseNum(frPerimeter || '0'),
          }),
        };
      }
      if (mod === 'elastic-foundation') {
        if (efKind === 'strip') {
          return {
            ok: true as const, kind: 'elastic-foundation' as const,
            res: analyzeStripOnElasticFoundation({
              lengthM: parseNum(efL), widthM: parseNum(efB), thicknessM: parseNum(efH),
              elasticModulusMPa: parseNum(efE), subgradeModulusKNM3: parseNum(efK),
              uniformLoadKNPerM: parseNum(efQ), pointLoadKN: parseNum(efP || '0'),
              pointLoadPositionM: parseNum(efPa || '0'), soilResistanceKPa: parseNum(efR),
              allowableSettlementMm: parseNum(efSlim),
            }),
          };
        }
        return {
          ok: true as const, kind: 'elastic-foundation' as const,
          res: checkFoundationSlabEccentric({
            widthBM: parseNum(efsB), lengthLM: parseNum(efsL), verticalLoadKN: parseNum(efsN),
            momentXKNM: parseNum(efsMx || '0'), momentYKNM: parseNum(efsMy || '0'),
            subgradeModulusKNM3: parseNum(efsK), soilResistanceKPa: parseNum(efsR),
            allowableTilt: parseNum(efsTilt), allowableSettlementMm: parseNum(efsSlim),
          }),
        };
      }
      if (mod === 'seismic-sp14') {
        return {
          ok: true as const, kind: 'seismic-sp14' as const,
          res: calculateSeismicLoadSp14({
            seismicityPoints: seisPoints,
            soilCategory: seisSoil,
            buildingType: seisBuilding,
            floorCount: parseNum(seisFloors),
            floorHeightM: parseNum(seisFloorH),
            floorWeightKN: parseNum(seisFloorWeight),
            planWidthM: seisPlanB.trim() ? parseNum(seisPlanB) : undefined,
            stiffnessEccentricityM: seisEcc.trim() ? parseNum(seisEcc) : undefined,
          }),
        };
      }
      return { ok: true as const, kind: 'retaining' as const, res: checkRetainingWall({ heightM: parseNum(rwH), baseWidthBM: parseNum(rwB), wallWeightKNPerM: parseNum(rwG), soilFrictionPhiDeg: parseNum(rwPhi), soilDensityKNM3: parseNum(rwGamma), surchargeQKPa: parseNum(rwQ), baseFrictionMu: parseNum(rwMu) }) };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте числовые параметры.' };
    }
  }, [
    mod, sg, muSnow, w0, kz, cWind, slabT, finishQ, liveQ, floors, tribArea,
    lx, ly, sh, scov, sq, sMode, sConc, sGrade,
    colN, colM, colB, colH, colL0, colCov, colAsProv,
    pchPos, pchA, pchB, pchH, pchCov, pchConc, pchF, pchMx, pchMy, pchHole, pchStirArea, pchRsw,
    ancClass, ancConc, ancRows, ancPerRow, ancS1, ancS2, ancC1, ancC2, ancHef, ancN, ancM, ancV, ancCracked,
    ancMode, maMat, maR, maKind, maSteel, maD, maHef, maWall, maCount, maStep, maEdge, maN, maV, maE, maWasher, maRatedN, maRatedV,
    jointKind, bN, bCnt, bDia, bPlanes, bThick, bRbs, bRbp, bTension, bRbt, wForce, wKf, wLen, wRwf, wRwz, bpN, bpM, bpB, bpL, bpT, bpC, bpRb, bpRy,
    geoKind, geoP, geoD, geoB, geoL, e1, h1, e2, h2, stripN, stripM, stripWall, stripB, stripH, stripD, stripR,
    geoAboveGamma, geoAllowS, geoG1, geoPhi1, geoC1, geoG2, geoPhi2, geoC2, geoSoilKind, geoLiquidity, geoRigidity, geoKappa,
    spRMode, spRKind, spRLiquidity, spRRigidity, spRKappa, spRPhi, spRC, spRGamma, spRGammaAbove, spRThickness,
    pileSide, pileLen, pileR, pileF, pileCnt, pileN, pileM, pileX, pileSumX2, rwH, rwB, rwG, rwPhi, rwGamma, rwQ, rwMu,
    timGrade, timB, timH, timL, timQ, timN, timLef, timBracing, timSupport,
    pfSide, pfLen, pfR, pfF, pfGammaK, pfCount, pfNx, pfNy, pfSx, pfSy, pfN, pfM, pfX, pfSumX2,
    pfE, pfNu, pfEb, pfSlim, pfH, pfK, pfUlim, pfNegL, pfNegF,
    advKind, pdScheme, pdH, pdE, pdI, pdN, pdQ, pdTopH, plSup, plL, plQ, plE, plI, plWel, plWpl, plRy, wdH, wdB, wdE, wdI, wdMass, wdTopMass, wdW0, wdTerr,
    nmB, nmH, nmCov, nmConc, nmGrade, nmAs, nmAsc, nmL0, nmN, nmM,
    cfMode, cfB, cfH, cfConc, cfAs, cfDemand, cfThick, cfWidth, cfEf, cfLen,
    rwdH, rwdB, rwdToe, rwdStemT, rwdFootT, rwdPhi, rwdGamma, rwdRgr, rwdMu, rwdQ,
    nscQ, nscM, nscB, nscH, nscCov, nscClass, nscStirDia, nscStirLegs, nscStirStep, nscMainAs, nscMainDia, nscCrackLim, nscRsw, nscBentAs, nscBentAngle,
    rabKind, rabB, rabH, rabCov, rabConc, rabGrade, rabAs, rabAsc, rabM, rabN, rabL0,
    sltQ, sltH, sltCov, sltConc, sltDia, sltLegs, sltSpacing, sltRsw,
    swpH, swpTw, swpBf, swpTf, swpRy, swpM, swpQ, swpA, swpWeld, swpSupport, swpF, swpLef,
    frClass, frDia, frCount, frPlanes, frN, frSurface, frLoading, frRbt, frTension,
    nsbN, nsbLef, nsbA, nsbImin, nsbRy, nsbCurve,
    seProfile, seN, seM, seLef, seRy, seGammaC, seEta, seCurve,
    slKind, slH, slTw, slBf, slTf, slRy, slLambda, slWeld, slLocalStress, slSpacing,
    cbKind, cbProfile, cbL, cbP, cbQ, cbRy, cbGammaC, cbDefl, cbKf, cbRwf, cbRwz,
    cbSelfWeight, cbTw, cbTf, cbBracing, cbTopFlange, cbEcc,
    nfbN, nfbMx, nfbMy, nfbB, nfbL, nfbD, nfbR,
    masKind, masMat, masR, masB, masH, masWallH, masSupport, masN, masM, masBearW, masBearL, masPattern, masLq, masLspan, masLsup,
    masShearQ, masShearN, masShearM, masShearSection, masMortar, masBrick, masHollow, masWet,
    masWallT, masWallLen, masFreeLen, masGroup, masOpenings, masLongReinf, masTopUnbraced, masMIn, masMOut,
    masMeshD, masMeshC, masMeshS, masMeshRs, masVoids,
    frKind, frDegree, frLoad, frThickness, frAxis, frArea, frPerimeter,
    efKind, efL, efB, efH, efE, efK, efQ, efP, efPa, efR, efSlim,
    efsB, efsL, efsN, efsMx, efsMy, efsK, efsR, efsSlim, efsTilt,
    seisPoints, seisSoil, seisBuilding, seisFloors, seisFloorH, seisFloorWeight, seisPlanB, seisEcc,
  ]);

  const spExample = useMemo(() => {
    if (isBatchScreen) return null;
    if (mod === 'rc-slab') return SP_EXAMPLES['rc-slab-two-way'];
    if (mod === 'rc-column') return SP_EXAMPLES['rc-column-eccentric'];
    if (mod === 'steel-buckling') return SP_EXAMPLES['steel-column-buckling'];
    if (mod === 'masonry' && masKind === 'pier') return SP_EXAMPLES['masonry-pier'];
    if (mod === 'footing-bearing') return SP_EXAMPLES['footing-bearing'];
    if (mod === 'fire-resistance') return SP_EXAMPLES['fire-rc-slab'];
    return null;
  }, [isBatchScreen, mod, masKind]);

  const spExampleActual = (() => {
    if (!spExample || !computed.ok) return {};
    const result = computed.res as unknown as Record<string, unknown>;
    const read = (key: string) => (typeof result[key] === 'number' ? result[key] as number : undefined);
    if (spExample.id === 'rc-slab-two-way') {
      return { mx: read('mxKNMPerM'), crackingMoment: read('crackingMomentKNM') };
    }
    if (spExample.id === 'rc-column-eccentric') {
      return { e0: read('e0Mm'), minAs: read('minTotalAsMm2') };
    }
    if (spExample.id === 'steel-column-buckling') {
      return { slenderness: read('slenderness') };
    }
    if (spExample.id === 'masonry-pier') {
      return { effectiveLength: read('effectiveLengthM'), capacity: read('capacityKN') };
    }
    if (spExample.id === 'footing-bearing') {
      return { pAvg: read('pAvgKPa'), pMax: read('pMaxKPa') };
    }
    if (spExample.id === 'fire-rc-slab') {
      return { requiredRating: read('requiredRatingMin'), actualResistance: read('actualResistanceMin') };
    }
    return {};
  })();

  const applySpExample = (exampleId: SpExampleId) => {
    const ex = SP_EXAMPLES[exampleId];
    const i = ex.inputs;
    const s = (key: string) => String(i[key] ?? '');
    if (exampleId === 'rc-slab-two-way') {
      setLx(s('spanX'));
      setLy(s('spanY'));
      setSh(s('thickness'));
      setScov(s('cover'));
      setSq(s('load'));
      setSMode(s('supportMode') === 'one-way' ? 'one-way' : 'four-sides');
      setSConc(s('concrete') as ConcreteClassId);
      setSGrade(s('rebar') === 'A400' ? 'A400' : 'A500C');
    } else if (exampleId === 'rc-column-eccentric') {
      setColN(s('N'));
      setColM(s('M'));
      setColB(s('b'));
      setColH(s('h'));
      setColL0(s('l0'));
      setColCov(s('cover'));
      setColAsProv(s('As'));
      setSConc(s('concrete') as ConcreteClassId);
      setSGrade(s('rebar') === 'A400' ? 'A400' : 'A500C');
    } else if (exampleId === 'steel-column-buckling') {
      setNsbN(s('N'));
      setNsbLef(s('lef'));
      setNsbA(s('A'));
      setNsbImin(s('Imin'));
      setNsbRy(s('Ry'));
      setNsbCurve(s('curve') as SteelBucklingCurve);
    } else if (exampleId === 'masonry-pier') {
      setMasKind('pier');
      setMasMat(s('material') as MasonryMaterialId);
      setMasR(s('resistanceMPa'));
      setMasB(s('widthMm'));
      setMasH(s('heightMm'));
      setMasWallH(s('wallHeightM'));
      setMasSupport(s('support') as MasonrySupportMode);
      setMasN(s('axialForceKN'));
      setMasM(s('momentKNM'));
    } else if (exampleId === 'footing-bearing') {
      setNfbN(s('N'));
      setNfbMx(s('Mx'));
      setNfbMy(s('My'));
      setNfbB(s('B'));
      setNfbL(s('L'));
      setNfbD(s('D'));
      setNfbR(s('R'));
    } else if (exampleId === 'fire-rc-slab') {
      setFrKind('rc-slab');
      setFrDegree(s('buildingDegree') as BuildingFireDegree);
      setFrLoad(s('loadUtilization'));
      setFrThickness(s('thicknessMm'));
      setFrAxis(s('axisDistanceMm'));
    }
    setAppliedExampleId(exampleId);
    onNotify('Пример из СП подставлен — поля заполнены, сравните расчёт с эталоном.');
  };

  const buildSnapshot = async (projId: string, elementId?: string | null) => {
    if (!computed.ok) return null;
    const steps = computed.res.steps;
    let title = 'Конструктивный расчёт';
    let results: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string; precision?: number }> = [];
    if (computed.kind === 'snow-wind-floor') {
      title = `СП 20 Снег/ветер и сбор нагрузок (${floors} эт.)`;
      results = [
        { key: 'S', label: 'Снеговая расчётная S', value: computed.res.snowDesignKPa, unitId: 'kPa', precision: 2 },
        { key: 'w', label: 'Ветровая расчётная w', value: computed.res.windDesignKPa, unitId: 'kPa', precision: 2 },
        { key: 'Ncol', label: 'Суммарная нагрузка на колонну', value: computed.res.totalColumnForceKN, unitId: 'kN', precision: 1 },
      ];
    } else if (computed.kind === 'rc-slab') {
      title = `СП 63 Плита ${lx}×${ly} м (h=${sh} мм)`;
      results = [
        { key: 'Asx', label: 'Арматура по lx', value: computed.res.asxMm2PerM, unitId: 'mm2', precision: 0 },
        { key: 'Asy', label: 'Арматура по ly', value: computed.res.asyMm2PerM, unitId: 'mm2', precision: 0 },
        { key: 'Mcrc', label: 'Момент трещинообразования M_crc', value: computed.res.crackingMomentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'acrc', label: 'Ширина раскрытия трещин a_crc', value: computed.res.crackWidthMm, unitId: 'mm', precision: 3 },
        { key: 'acrcLimit', label: 'Предельная ширина раскрытия', value: computed.res.crackLimitMm, unitId: 'mm', precision: 2 },
        { key: 'defl', label: 'Прогиб по кривизне', value: computed.res.deflectionMm, unitId: 'mm', precision: 2 },
        { key: 'deflLimit', label: 'Предельный прогиб L/200', value: computed.res.deflectionLimitMm, unitId: 'mm', precision: 1 },
        { key: 'crackPass', label: 'Трещины в норме', value: computed.res.passesCrack },
        { key: 'passes', label: 'II группа предельных состояний', value: computed.res.passesServiceability },
      ];
    } else if (computed.kind === 'rc-column') {
      title = `СП 63 ЖБ колонна ${colB}×${colH} (N=${colN} кН)`;
      results = [
        { key: 'eta', label: 'Коэффициент продольного изгиба η', value: computed.res.eta, precision: 3 },
        { key: 'As', label: 'Требуемая As,tot', value: computed.res.adoptedTotalAsMm2, unitId: 'mm2', precision: 0 },
        { key: 'passes', label: 'Сечение проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'nm-column') {
      title = `СП 63 N–M диаграмма колонны ${nmB}×${nmH}`;
      results = [
        { key: 'nmax', label: 'Макс. осевая сила N_max', value: computed.res.nMaxKN, unitId: 'kN', precision: 1 },
        { key: 'mult', label: 'Предельный момент M_ult(N)', value: computed.res.capacityAtDesignN_KNM, unitId: 'kN_m', precision: 1 },
        { key: 'passes', label: 'Точка (N, M·η) внутри кривой', value: computed.res.passes },
      ];
    } else if (computed.kind === 'cfrp-strengthening') {
      title = `Усиление углеволокном CFRP (${cfMode}, слоёв: ${computed.res.selectedLayersCount})`;
      results = [
        { key: 'layers', label: 'Требуемое число слоёв CFRP', value: computed.res.selectedLayersCount },
        { key: 'area', label: 'Расход холста', value: computed.res.fabricAreaM2, unitId: 'm2', precision: 2 },
        { key: 'passes', label: 'Усиление обеспечено', value: computed.res.passes },
      ];
    } else if (computed.kind === 'retaining-dxf') {
      title = `Подпорная L/T-стена H=${rwdH} м (B=${rwdB} м)`;
      results = [
        { key: 'kOvr', label: 'Запас опрокидывания K_опр', value: computed.res.overturningSafetyFactor, precision: 2 },
        { key: 'kSld', label: 'Запас сдвига K_сдв', value: computed.res.slidingSafetyFactor, precision: 2 },
        { key: 'pMax', label: 'Макс. давление на грунт p_max', value: computed.res.maxSoilPressureKPa, unitId: 'kPa', precision: 1 },
      ];
    } else if (computed.kind === 'slab-punching') {
      title = `СП 63 Продавливание плиты h=${pchH} мм (${pchPos}, F=${pchF} кН)`;
      results = [
        { key: 'u', label: 'Критический контур u', value: computed.res.perimeterM, unitId: 'm', precision: 3 },
        { key: 'fb', label: 'Несущая способность бетона F_b,ult', value: computed.res.fbUltKN, unitId: 'kN', precision: 1 },
        { key: 'util', label: 'Использование с моментами', value: computed.res.totalUtilization, precision: 3 },
        { key: 'qsw', label: 'Поперечная арматура q_sw', value: computed.res.requiredQswKNPerM, precision: 1 },
        { key: 'passes', label: 'Бетон воспринимает продавливание', value: computed.res.passes },
        { key: 'passesRebar', label: 'Продавливание возможно с поперечной арматурой', value: computed.res.passesWithRebar },
      ];
    } else if (computed.kind === 'anchors-base') {
      title = `Анкерный узел ${ancClass} (${ancRows}×${ancPerRow}, N=${ancN} кН, M=${ancM} кН·м)`;
      results = [
        { key: 'cone', label: 'Вырыв бетонного конуса группы', value: computed.res.concreteConeCapacityGroupKN, unitId: 'kN', precision: 1 },
        { key: 'comb', label: 'Комбинированный критерий N–V', value: computed.res.utilizationCombinedPct, precision: 1 },
        { key: 'passes', label: 'Узел проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'masonry-anchor') {
      title = `СП 15 Анкер в кладку ${maMat} d=${maD} мм, h_ef=${maHef} мм (${maCount} шт.)`;
      results = [
        { key: 'pullout', label: 'Несущая способность группы на вырыв', value: computed.res.pulloutCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'steel', label: 'Сталь анкеров на растяжение', value: computed.res.steelTensionCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'shear', label: 'Несущая способность на сдвиг (min сталь/кладка)', value: computed.res.shearCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'bearing', label: 'Смятие кладки под шайбой', value: computed.res.bearingCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'nmax', label: 'Растяжение на крайний анкер', value: computed.res.maxTensionPerAnchorKN, unitId: 'kN', precision: 2 },
        { key: 'vmax', label: 'Сдвиг на анкер', value: computed.res.maxShearPerAnchorKN, unitId: 'kN', precision: 2 },
        { key: 'hmin', label: 'Минимальная глубина анкеровки', value: computed.res.minEmbedmentMm, unitId: 'mm', precision: 0 },
        { key: 'cmin', label: 'Минимальное краевое расстояние', value: computed.res.minEdgeDistanceMm, unitId: 'mm', precision: 0 },
        { key: 'util', label: 'Использование по худшему условию', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Анкеровка обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'bolts' || computed.kind === 'weld' || computed.kind === 'base') {
      title = `СП 16 Узел КМ (${computed.kind})`;
      if (computed.kind === 'bolts') {
        results = [
          { key: 'shear', label: 'Срез/смятие одного болта', value: Math.min(computed.res.oneBoltShearKN, computed.res.oneBoltBearingKN), unitId: 'kN', precision: 1 },
          { key: 'tension', label: 'Растяжение одного болта N_bt', value: computed.res.oneBoltTensionKN, unitId: 'kN', precision: 1 },
          { key: 'shearUtil', label: 'Использование по срезу', value: computed.res.shearUtilization, precision: 3 },
          { key: 'tensionUtil', label: 'Использование по растяжению', value: computed.res.tensionUtilization, precision: 3 },
          { key: 'combined', label: 'Совместная проверка срез+растяжение', value: computed.res.combinedUtilization, precision: 3 },
          { key: 'passes', label: 'Условие прочности выполнено', value: computed.res.passes },
        ];
      } else if (computed.kind === 'weld') {
        results = [
          { key: 'capWeld', label: 'Несущая способность по металлу шва N_wf', value: computed.res.capWeldMetalKN, unitId: 'kN', precision: 1 },
          { key: 'capFusion', label: 'Несущая способность по границе сплавления N_wz', value: computed.res.capFusionKN, unitId: 'kN', precision: 1 },
          { key: 'util', label: 'Использование', value: computed.res.utilization, precision: 3 },
          { key: 'passes', label: 'Условие прочности выполнено', value: computed.res.passes },
        ];
      } else {
        results = [{ key: 'passes', label: 'Условие прочности выполнено', value: computed.res.passes }];
      }
    } else if (computed.kind === 'strip') {
      title = `СП 22/63 Ленточный фундамент b=${stripB} м`;
      results = [
        { key: 'pMax', label: 'Макс. давление p_max', value: computed.res.pMaxKPa, unitId: 'kPa', precision: 1 },
        { key: 'R', label: 'Расчётное сопротивление R', value: computed.res.soilResistanceKPa, unitId: 'kPa', precision: 1 },
        { key: 'Rsrc', label: 'Источник R', value: computed.res.resistanceSource === 'sp22' ? 'по формуле (5.7) СП 22' : 'вручную' },
        { key: 'As', label: 'Поперечная арматура ленты', value: computed.res.requiredAsMm2PerM, unitId: 'mm2', precision: 0 },
        { key: 'passes', label: 'Основание проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'timber-sp64') {
      title = `СП 64 Деревянный элемент ${timB}×${timH} мм`;
      results = [
        { key: 'sigma', label: 'Напряжение изгиба σ', value: computed.res.bendingStressMPa, unitId: 'MPa', precision: 2 },
        { key: 'f', label: 'Прогиб f', value: computed.res.deflectionMm, unitId: 'mm', precision: 2 },
        { key: 'shear', label: 'Скалывание τ', value: computed.res.shearStressMPa, unitId: 'MPa', precision: 3 },
        { key: 'shearRatio', label: 'Использование по скалыванию', value: computed.res.shearRatio, precision: 3 },
        { key: 'bearing', label: 'Смятие поперёк волокон σ_cm,90', value: computed.res.bearingStressMPa, unitId: 'MPa', precision: 3 },
        { key: 'lateral', label: 'Коэффициент устойчивости плоской формы φ_м', value: computed.res.lateralPhi, precision: 3 },
        { key: 'lateralRatio', label: 'Использование по плоской форме', value: computed.res.lateralRatio, precision: 3 },
        { key: 'passes', label: 'Условия СП 64 выполнены', value: computed.res.passes },
      ];
    } else if (computed.kind === 'piles-sp24') {
      title = `СП 24 Свайный фундамент ${pfCount} свай b=${pfSide} мм, l=${pfLen} м`;
      results = [
        { key: 'allow', label: 'Допустимая нагрузка на сваю N_доп', value: computed.res.allowPileKN, unitId: 'kN', precision: 1 },
        { key: 'nmax', label: 'Максимальная нагрузка на сваю N_max', value: computed.res.maxPileLoadKN, unitId: 'kN', precision: 1 },
        { key: 'sSingle', label: 'Осадка одиночной сваи', value: computed.res.singleSettlementMm, unitId: 'mm', precision: 2 },
        { key: 'sGroup', label: 'Осадка группы свай', value: computed.res.groupSettlementMm, unitId: 'mm', precision: 1 },
        { key: 'uHoriz', label: 'Горизонтальное перемещение головы', value: computed.res.horizontalDisplacementMm, unitId: 'mm', precision: 2 },
        { key: 'fNeg', label: 'Отрицательное трение F_neg', value: computed.res.negativeFrictionKN, unitId: 'kN', precision: 1 },
        { key: 'util', label: 'Использование по худшему условию', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Свайный фундамент проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'p-delta') {
      title = `Нелинейность 2-го порядка P-Δ (H=${pdH} м, N=${pdN} кН)`;
      results = [
        { key: 'ncr', label: 'Критическая сила Эйлера Ncr', value: computed.res.eulerCriticalLoadKN, unitId: 'kN', precision: 1 },
        { key: 'm2', label: 'Момент 2-го порядка M₂', value: computed.res.secondOrderMomentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'eta', label: 'Коэффициент усиления η = M₂/M₁', value: computed.res.amplificationFactorEta, precision: 3 },
      ];
    } else if (computed.kind === 'plastic') {
      title = `Физическая нелинейность / пластический шарнир (L=${plL} м)`;
      results = [
        { key: 'qy', label: 'Нагрузка начала текучести q_y', value: computed.res.firstYieldLoadKNM, precision: 2 },
        { key: 'qpl', label: 'Предельная нагрузка q_pl', value: computed.res.ultimatePlasticLoadKNM, precision: 2 },
        { key: 'res', label: 'Пластический резерв q_pl/q_y', value: computed.res.plasticReserveFactor, precision: 2 },
      ];
    } else if (computed.kind === 'wind-dyn') {
      title = `Динамика и пульсация ветра СП 20 (H=${wdH} м)`;
      results = [
        { key: 'f1', label: 'Собственная частота f₁', value: computed.res.firstFrequencyHz, precision: 3 },
        { key: 'xi', label: 'Коэффициент динамичности ξ', value: computed.res.dynamicFactorXi, precision: 3 },
        { key: 'wtot', label: 'Полное давление ветра w_m+w_p', value: computed.res.totalWindKPa, unitId: 'kPa', precision: 3 },
      ];
    } else if (computed.kind === 'settlement') {
      title = `СП 22 Осадка фундамента ${geoB}×${geoL} м`;
      results = [
        { key: 'S', label: 'Осадка послойным суммированием', value: computed.res.settlementMm, unitId: 'mm', precision: 1 },
        { key: 'Slim', label: 'Предельная осадка S_u', value: computed.res.allowableSettlementMm, unitId: 'mm', precision: 1 },
        { key: 'Hc', label: 'Глубина сжимаемой толщи', value: computed.res.compressibleDepthM, unitId: 'm', precision: 2 },
        { key: 'pnet', label: 'Природное давление σ_zg,0 и дополнительное p_0', value: `${fmt(computed.res.sigmaZg0KPa, 1)} / ${fmt(computed.res.pNetKPa, 1)}`, unitId: 'kPa' },
        ...(computed.res.designResistanceR !== null
          ? [
            { key: 'R', label: 'Расчётное сопротивление R (ф. 5.7)', value: computed.res.designResistanceR ?? 0, unitId: 'kPa', precision: 1 },
            { key: 'Rpass', label: 'Давление p ≤ R', value: computed.res.resistancePasses === true },
          ]
          : []),
        { key: 'SDeff', label: 'Осадка S ≤ S_u', value: computed.res.settlementPasses },
        { key: 'passes', label: 'Осадка и давление в норме', value: computed.res.passes },
      ];
    } else if (computed.kind === 'pile') {
      title = `СП 24 Свайный ростверк (${pileCnt} сваи)`;
      results = [
        { key: 'Fd', label: 'Несущая способность сваи Fd', value: computed.res.fdKN, unitId: 'kN', precision: 1 },
        { key: 'Nmax', label: 'Макс. нагрузка на сваю', value: computed.res.maxPileLoadKN, unitId: 'kN', precision: 1 },
        { key: 'passes', label: 'Несущая способность обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'footing-bearing') {
      title = `СП 22 Подошва фундамента ${nfbB}×${nfbL} м (N=${nfbN} кН)`;
      results = [
        { key: 'pAvg', label: 'Среднее давление p', value: computed.res.pAvgKPa, unitId: 'kPa', precision: 1 },
        { key: 'pMax', label: 'Краевое давление p_max', value: computed.res.pMaxKPa, unitId: 'kPa', precision: 1 },
        { key: 'pMin', label: 'Мин. давление p_min', value: computed.res.pMinKPa, unitId: 'kPa', precision: 1 },
        { key: 'R', label: 'Расчётное сопротивление R', value: computed.res.soilResistanceKPa, unitId: 'kPa', precision: 1 },
        { key: 'Rsrc', label: 'Источник R', value: computed.res.resistanceSource === 'sp22' ? 'по формуле (5.7) СП 22' : 'вручную' },
        { key: 'passes', label: 'Основание проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'rc-shear-crack') {
      title = `СП 63 Срез и трещины ${nscB}×${nscH} мм (Q=${nscQ} кН)`;
      results = [
        { key: 'qUlt', label: 'Поперечная способность Q_ult', value: computed.res.totalShearCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'qBent', label: 'Вклад отгибов Q_s,inc', value: computed.res.bentBarsCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'rsw', label: 'R_sw принятое', value: computed.res.rswMPaUsed, unitId: 'MPa', precision: 0 },
        { key: 'qsw', label: 'Интенсивность хомутов q_sw', value: computed.res.qswFactKNPerM, precision: 1 },
        { key: 'acrc', label: 'Ширина раскрытия трещин a_crc', value: computed.res.crackWidthMm, unitId: 'mm', precision: 3 },
        { key: 'passes', label: 'Срез и трещины проходят', value: computed.res.shearPasses && computed.res.crackPasses },
      ];
    } else if (computed.kind === 'rc-adopted-rebar') {
      title = `СП 63 Принятое армирование ${rabB}×${rabH} мм (${rabKind}, As=${rabAs} мм²)`;
      results = [
        { key: 'Mult', label: 'Предельный момент по принятому армированию M_ult', value: computed.res.ultimateMomentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'M', label: 'Расчётный момент', value: computed.res.designMomentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'x', label: 'Высота сжатой зоны x', value: computed.res.compressionZoneHeightMm, unitId: 'mm', precision: 1 },
        { key: 'xi', label: 'Относительная высота сжатой зоны ξ', value: computed.res.xi, precision: 3 },
        { key: 'mu', label: 'Процент армирования μ', value: computed.res.rebarPercent, precision: 3 },
        { key: 'util', label: 'Использование', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Прочность по принятому армированию обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'rc-slab-transverse') {
      title = `СП 63 Срез плиты h=${sltH} мм (Q=${sltQ} кН/м)`;
      results = [
        { key: 'Qb', label: 'Несущая способность бетона Q_b', value: computed.res.concreteCapacityKNPerM, unitId: 'kN/m', precision: 1 },
        { key: 'Qmax', label: 'Предел бетонной полосы Q_max', value: computed.res.maxConcreteStrutKNPerM, unitId: 'kN/m', precision: 1 },
        { key: 'Qult', label: 'Полная несущая способность Q_ult', value: computed.res.totalShearCapacityKNPerM, unitId: 'kN/m', precision: 1 },
        { key: 'qswReq', label: 'Требуемая поперечная арматура q_sw', value: computed.res.requiredQswKNPerM, unitId: 'kN/m', precision: 1 },
        { key: 'passes', label: 'Срез плиты обеспечен', value: computed.res.shearPasses },
      ];
    } else if (computed.kind === 'steel-web-panel') {
      title = `СП 16 Отсек стенки h=${swpH} мм, t_w=${swpTw} мм, a=${swpA} мм`;
      results = [
        { key: 'sigma', label: 'Нормальное напряжение σ', value: computed.res.sigmaMPa, unitId: 'MPa', precision: 1 },
        { key: 'sigmaCr', label: 'Критическое σ_cr', value: computed.res.sigmaCrMPa, unitId: 'MPa', precision: 1 },
        { key: 'tau', label: 'Касательное напряжение τ', value: computed.res.tauMPa, unitId: 'MPa', precision: 1 },
        { key: 'tauCr', label: 'Критическое τ_cr', value: computed.res.tauCrMPa, unitId: 'MPa', precision: 1 },
        { key: 'sigmaLoc', label: 'Местное σ_loc / σ_loc,cr', value: computed.res.sigmaLocMPa > 0 ? `${computed.res.sigmaLocMPa.toFixed(1)} / ${computed.res.sigmaLocCrMPa.toFixed(1)}` : '0', unitId: 'MPa' },
        { key: 'util', label: 'Использование отсека', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Устойчивость отсека обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'steel-friction') {
      title = `СП 16 Фрикционный стык ${frCount}×Ø${frDia} (${frClass}, N=${frN} кН)`;
      results = [
        { key: 'qbh', label: 'Q_bh на одну плоскость трения', value: computed.res.qbhPerPlaneKN, unitId: 'kN', precision: 2 },
        { key: 'gammaH', label: 'Коэффициент надежности γ_h', value: computed.res.gammaH, precision: 2 },
        { key: 'gammaB', label: 'Коэффициент условий работы γ_b', value: computed.res.gammaB, precision: 2 },
        { key: 'capacity', label: 'Несущая способность соединения', value: computed.res.totalCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'util', label: 'Использование', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Фрикционный стык проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'steel-buckling') {
      title = `СП 16 Устойчивость стойки (N=${nsbN} кН, l_ef=${nsbLef} м)`;
      results = [
        { key: 'lambda', label: 'Гибкость λ', value: computed.res.slenderness, precision: 1 },
        { key: 'phi', label: 'Коэффициент устойчивости φ', value: computed.res.phi, precision: 3 },
        { key: 'sigma', label: 'Напряжение σ', value: computed.res.actualStressMPa, unitId: 'MPa', precision: 1 },
        { key: 'passes', label: 'Устойчивость обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'steel-eccentric') {
      const seProf = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === seProfile) ?? ALL_STEEL_PROFILES_CATALOG[0];
      title = `СП 16 Внецентренное сжатие ${seProf.name} (N=${seN} кН, M=${seM} кН·м, l_ef=${seLef} м)`;
      results = [
        { key: 'e', label: 'Эксцентриситет e = M/N', value: computed.res.eccentricityMm, unitId: 'mm', precision: 1 },
        { key: 'm', label: 'Относительный эксцентриситет m', value: computed.res.relativeEccentricity, precision: 3 },
        { key: 'mef', label: 'Приведённый эксцентриситет m_ef', value: computed.res.reducedEccentricity, precision: 3 },
        { key: 'lambda', label: 'Гибкость λ в плоскости момента', value: computed.res.slenderness, precision: 1 },
        { key: 'phi', label: 'Коэффициент устойчивости φ', value: computed.res.phi, precision: 3 },
        { key: 'phiE', label: 'Коэффициент устойчивости при сжатии с изгибом φ_e', value: computed.res.phiE, precision: 3 },
        { key: 'Nult', label: 'Несущая способность N_ult = φ_e·A·Ry·γc', value: computed.res.capacityKN, unitId: 'kN', precision: 1 },
        { key: 'util', label: 'Использование', value: computed.res.utilization, precision: 3 },
        { key: 'slend', label: 'Предельная гибкость [λ] (табл. 32)', value: `${computed.res.slenderness.toFixed(1)} ≤ ${computed.res.limitSlenderness.toFixed(1)}` },
        { key: 'slendPass', label: 'Предельная гибкость обеспечена', value: computed.res.slendernessPasses },
        { key: 'passes', label: 'Устойчивость при сжатии с изгибом обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'steel-local') {
      title = `СП 16 Местная устойчивость двутавра h=${slH}×${slBf} мм (t_w=${slTw}, t_f=${slTf})`;
      results = [
        { key: 'lambdaW', label: 'Условная гибкость стенки λ̄_w', value: computed.res.webSlenderness, precision: 2 },
        { key: 'limitW', label: 'Предельная условная гибкость стенки λ̄_uw', value: computed.res.webLimit, precision: 2 },
        { key: 'stiff', label: 'Рёбра жёсткости требуются', value: computed.res.stiffenersRequired },
        { key: 'spacing', label: 'Максимальный шаг поперечных рёбер, мм', value: computed.res.stiffenerSpacingMaxMm, unitId: 'mm', precision: 0 },
        { key: 'rib', label: 'Минимальные размеры ребра b_r × t_r, мм', value: `${computed.res.stiffenerWidthMinMm} × ${computed.res.stiffenerThicknessMinMm}` },
        { key: 'flange', label: 'Свес пояса b_ef/t_f к пределу', value: `${computed.res.flangeSlenderness.toFixed(1)} ≤ ${computed.res.flangeLimit.toFixed(1)}` },
        { key: 'passes', label: 'Местная устойчивость обеспечена', value: computed.res.passes },
      ];
    } else if (computed.kind === 'steel-corbel') {
      title = `СП 16 Консоль ${computed.res.profile.name}, L=${cbL} м (M=${fmt(computed.res.momentKNM, 1)} кН·м)`;
      results = [
        { key: 'M', label: 'Момент в опорном сечении M', value: computed.res.momentKNM, unitId: 'kN_m', precision: 2 },
        { key: 'Q', label: 'Поперечная сила Q', value: computed.res.shearKN, unitId: 'kN', precision: 2 },
        { key: 'selfWeight', label: 'Собственный вес профиля q_св', value: computed.res.selfWeightKNM, unitId: 'kN/m', precision: 3 },
        { key: 'sigma', label: 'Нормальное напряжение σ', value: computed.res.bendingStressMPa, unitId: 'MPa', precision: 1 },
        { key: 'tau', label: 'Касательное напряжение τ (срез + кручение)', value: computed.res.shearTotalMPa, unitId: 'MPa', precision: 1 },
        { key: 'torsion', label: 'Напряжение от кручения τ_кр', value: computed.res.torsionStressMPa, unitId: 'MPa', precision: 1 },
        { key: 'f', label: 'Прогиб конца консоли f', value: computed.res.deflectionMm, unitId: 'mm', precision: 1 },
        { key: 'fLim', label: 'Предельный прогиб [f]', value: computed.res.deflectionLimitMm, unitId: 'mm', precision: 1 },
        { key: 'lateral', label: 'Общая устойчивость λ̄_b / λ̄_ub', value: `${computed.res.lateralSlenderness.toFixed(2)} / ${computed.res.lateralLimit.toFixed(2)}` },
        { key: 'phiB', label: 'Коэффициент устойчивости при изгибе φ_b (прил. Ж)', value: computed.res.lateralPhiB, precision: 3 },
        { key: 'lateralStress', label: 'Напряжение с учётом φ_b σ = M/(φ_b·W)', value: computed.res.lateralStressMPa, unitId: 'MPa', precision: 1 },
        { key: 'lateralPass', label: 'Общая устойчивость обеспечена', value: computed.res.lateralPasses },
        { key: 'web', label: 'Местная устойчивость стенки и полки', value: computed.res.webPasses && computed.res.flangePasses },
        { key: 'tw', label: 'Толщины сечения t_w / t_f, мм', value: `${computed.res.webThicknessMm} / ${computed.res.flangeThicknessMm}${computed.res.thicknessEstimated ? ' (оценка)' : ''}` },
        { key: 'weld', label: 'Напряжение в шве τ_w', value: computed.res.weldStressMPa, unitId: 'MPa', precision: 1 },
        { key: 'weldZ', label: 'Напряжение по границе сплавления τ_w,z', value: computed.res.weldStressZMPa, unitId: 'MPa', precision: 1 },
        { key: 'weldPass', label: 'Сварной шов (R_wf и R_wz) проходит', value: computed.res.weldPasses },
        { key: 'util', label: 'Использование по худшему условию', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Консоль проходит', value: computed.res.passes },
      ];
    } else if (computed.kind === 'masonry') {
      const mr = computed.res;
      if (mr.check === 'pier') {
        title = `СП 15 Кладка · простенок ${masB}×${masH} мм (N=${masN} кН)`;
        results = [
          { key: 'lambda', label: 'Гибкость λ_h', value: mr.slenderness, precision: 1 },
          { key: 'phi', label: 'Коэффициент продольного изгиба φ', value: mr.phi, precision: 3 },
          { key: 'Nult', label: 'Несущая способность N_ult', value: mr.capacityKN, unitId: 'kN', precision: 1 },
          { key: 'util', label: 'Использование', value: mr.utilization, precision: 3 },
          { key: 'passes', label: 'Кладка проходит', value: mr.passes },
        ];
      } else if (mr.check === 'bearing') {
        title = `СП 15 Кладка · смятие под опорой ${masBearW}×${masBearL} мм`;
        results = [
          { key: 'Ac', label: 'Площадь смятия A_c', value: mr.areaMm2, unitId: 'mm2', precision: 0 },
          { key: 'Nult', label: 'Несущая способность при смятии', value: mr.capacityKN, unitId: 'kN', precision: 1 },
          { key: 'util', label: 'Использование', value: mr.utilization, precision: 3 },
          { key: 'passes', label: 'Смятие проходит', value: mr.passes },
        ];
      } else if (mr.check === 'lintel') {
        title = `СП 15 Кладка · опирание перемычки L=${masLspan} м`;
        results = [
          { key: 'N', label: 'Опорная реакция N', value: mr.reactionKN, unitId: 'kN', precision: 1 },
          { key: 'Nult', label: 'Несущая способность под опорой', value: mr.capacityKN, unitId: 'kN', precision: 1 },
          { key: 'util', label: 'Использование', value: mr.utilization, precision: 3 },
          { key: 'passes', label: 'Опирание перемычки проходит', value: mr.passes },
        ];
      } else if (mr.check === 'shear') {
        title = `СП 15 Кладка · срез по ${mr.section === 'bonded' ? 'перевязанному сечению' : 'неперевязанным швам'} (Q=${masShearQ} кН)`;
        results = [
          { key: 'Rsq', label: 'Расчётное сопротивление срезу R_sq', value: mr.resistanceSqMPa, unitId: 'MPa', precision: 3 },
          { key: 'sigma0', label: 'Напряжение обжатия σ₀', value: mr.averageCompressionMPa, unitId: 'MPa', precision: 4 },
          { key: 'term', label: 'Второй член 0,8·n·μ·σ₀', value: mr.compressionTermMPa, unitId: 'MPa', precision: 4 },
          { key: 'area', label: 'Площадь среза A', value: mr.areaMm2, unitId: 'mm2', precision: 0 },
          { key: 'Qult', label: 'Несущая способность Q_ult', value: mr.capacityKN, unitId: 'kN', precision: 1 },
          { key: 'util', label: 'Использование', value: mr.utilization, precision: 3 },
          { key: 'passes', label: 'Кладка на срез проходит', value: mr.passes },
        ];
      } else if (mr.check === 'wall-stability') {
        title = `СП 15 Стена ${masWallT}×${masWallLen} мм, H=${masWallH} м · устойчивость в плоскости и из неё`;
        results = [
          { key: 'Nin', label: 'Несущая способность в плоскости стены', value: mr.inPlaneCapacityKN, unitId: 'kN', precision: 1 },
          { key: 'Nout', label: 'Несущая способность из плоскости стены', value: mr.outOfPlaneCapacityKN, unitId: 'kN', precision: 1 },
          { key: 'phiIn', label: 'Коэффициент φ в плоскости', value: mr.inPlanePhi, precision: 3 },
          { key: 'phiOut', label: 'Коэффициент φ из плоскости', value: mr.outOfPlanePhi, precision: 3 },
          { key: 'beta', label: 'Отношение β = H/h', value: mr.slendernessRatio, precision: 1 },
          { key: 'betaU', label: 'Предельное отношение β_u', value: mr.slendernessLimit, precision: 1 },
          { key: 'util', label: 'Использование', value: mr.utilization, precision: 3 },
          { key: 'passes', label: 'Стена проходит', value: mr.passes },
        ];
      } else {
        title = `СП 15 Армированная сетками кладка Ø${masMeshD} ${masMeshC}×${masMeshC}/${masMeshS} мм (N=${masN} кН)`;
        results = [
          { key: 'mu', label: 'Процент армирования μ', value: mr.percentMu, precision: 3 },
          { key: 'muLimit', label: 'Предел μ ≤ 50·R/R_s', value: mr.meshLimitPercent, precision: 3 },
          { key: 'Rsk', label: 'Расчётное сопротивление R_sk', value: mr.resistanceSkMPa, unitId: 'MPa', precision: 2 },
          { key: 'phi', label: 'Коэффициент φ при α_sk', value: mr.phi, precision: 3 },
          { key: 'Nult', label: 'Несущая способность N_ult', value: mr.capacityKN, unitId: 'kN', precision: 1 },
          { key: 'util', label: 'Использование', value: mr.utilization, precision: 3 },
          { key: 'passes', label: 'Армированная кладка проходит', value: mr.passes },
        ];
      }
    } else if (computed.kind === 'fire-resistance') {
      const fr = computed.res;
      title = `СП 2.13130 Огнестойкость · ${FIRE_MEMBER_KIND_LABELS[fr.memberKind]} (${fr.actualRatingLabel} ≥ ${fr.requiredRatingLabel})`;
      results = [
        { key: 'req', label: 'Требуемый предел огнестойкости', value: fr.requiredRatingLabel },
        { key: 'act', label: 'Фактический предел огнестойкости', value: `${fr.actualRatingLabel} (${fr.actualResistanceMin.toFixed(1)} мин)` },
        { key: 'load', label: 'Коэффициент нагрузки k_н', value: fr.loadAdjustmentFactor, precision: 3 },
        ...(fr.reducedThicknessMm !== null ? [{ key: 'tpr', label: 'Приведённая толщина металла t_пр', value: fr.reducedThicknessMm, unitId: 'mm', precision: 2 }] : []),
        ...(fr.firePaintThicknessMm !== null ? [{ key: 'paint', label: 'Толщина огнезащитного покрытия', value: fr.firePaintThicknessMm, unitId: 'mm', precision: 2 }] : []),
        ...(fr.firePaintRateKgPerM2 !== null ? [{ key: 'rate', label: 'Расход огнезащитного состава', value: fr.firePaintRateKgPerM2, precision: 2 }] : []),
        { key: 'passes', label: 'Огнестойкость обеспечена', value: fr.passes },
      ];
    } else if (computed.kind === 'elastic-foundation') {
      const ef = computed.res;
      if (ef.check === 'strip') {
        title = `СП 22 Лента на упругом основании L=${ef.lengthM} м · b=${ef.widthM} м (Винклер)`;
        results = [
          { key: 'pAvg', label: 'Среднее давление под подошвой p_ср', value: ef.averagePressureKPa, unitId: 'kPa', precision: 1 },
          { key: 'pMax', label: 'Максимальное давление p_max', value: ef.maxPressureKPa, unitId: 'kPa', precision: 1 },
          { key: 'pMin', label: 'Минимальное давление p_min', value: ef.minPressureKPa, unitId: 'kPa', precision: 1 },
          { key: 'sMax', label: 'Максимальная осадка s_max', value: ef.maxSettlementMm, unitId: 'mm', precision: 2 },
          { key: 'mMax', label: 'Максимальный момент M_max', value: ef.maxMomentKNM, unitId: 'kN*m', precision: 2 },
          { key: 'qMax', label: 'Максимальная поперечная сила Q_max', value: ef.maxShearKN, unitId: 'kN', precision: 2 },
          { key: 'sigma', label: 'Напряжение в ленте σ', value: ef.maxBendingStressMPa, unitId: 'MPa', precision: 2 },
          { key: 'L0', label: 'Характеристическая длина L₀', value: ef.characteristicLengthM, unitId: 'm', precision: 2 },
          { key: 'passes', label: 'Лента проходит', value: ef.passes },
        ];
      } else {
        title = `СП 22 Плита ${ef.widthM}×${ef.lengthM} м на упругом основании (e_x=${ef.eccentricityXM.toFixed(2)} м, e_y=${ef.eccentricityYM.toFixed(2)} м)`;
        results = [
          { key: 'pAvg', label: 'Среднее давление p_ср', value: ef.averagePressureKPa, unitId: 'kPa', precision: 1 },
          { key: 'pMax', label: 'Краевое давление p_max', value: ef.maxPressureKPa, unitId: 'kPa', precision: 1 },
          { key: 'pMin', label: 'Минимальное давление p_min', value: ef.minPressureKPa, unitId: 'kPa', precision: 1 },
          { key: 'contact', label: 'Контакт подошвы', value: ef.contactFraction, precision: 3 },
          { key: 'tilt', label: 'Крен плиты i', value: ef.maxTilt, precision: 4 },
          { key: 'sMax', label: 'Максимальная осадка s_max', value: ef.maxSettlementMm, unitId: 'mm', precision: 2 },
          { key: 'sMin', label: 'Минимальная осадка s_min', value: ef.minSettlementMm, unitId: 'mm', precision: 2 },
          { key: 'passes', label: 'Плита проходит', value: ef.passes },
        ];
      }
    } else if (computed.kind === 'seismic-sp14') {
      const sc = computed.res;
      title = `СП 14 Сейсмика · ${sc.seismicityPoints} баллов, грунт ${sc.soilCategory}, ${sc.floorCount} эт. (T₁=${sc.periodS.toFixed(2)} с)`;
      results = [
        { key: 'T1', label: 'Период основного тона T₁', value: sc.periodS, unitId: 's', precision: 3 },
        { key: 'K', label: 'Коэффициент сейсмичности K', value: sc.coefficientK, precision: 2 },
        { key: 'S', label: 'Коэффициент грунтовых условий S', value: sc.coefficientS, precision: 2 },
        { key: 'beta', label: 'Коэффициент динамичности β', value: sc.beta, precision: 3 },
        { key: 'kPsi', label: 'Коэффициент типа здания K_ψ', value: sc.kPsi, precision: 2 },
        { key: 'Veff', label: 'Эффективный вес здания (первый тон)', value: sc.effectiveWeightKN, unitId: 'kN', precision: 1 },
        { key: 'V0', label: 'Сейсмическая поперечная сила в основании V₀', value: sc.baseShearKN, unitId: 'kN', precision: 1 },
        { key: 'M0', label: 'Сейсмический момент в основании M₀', value: sc.baseMomentKNM, unitId: 'kN*m', precision: 1 },
        { key: 'Vvert', label: 'Вертикальная сейсмическая нагрузка 0,5·V₀', value: sc.verticalSeismicBaseKN, unitId: 'kN', precision: 1 },
        ...(sc.torsionConsidered ? [
          { key: 'et', label: 'Расчётный эксцентриситет e_t = |e_ж| + 0,05·B', value: sc.torsionalEccentricityM, unitId: 'm', precision: 3 },
          { key: 'Mt', label: 'Крутящий момент в основании M_t', value: sc.baseTorsionalMomentKNM, unitId: 'kN*m', precision: 1 },
          { key: 'kt', label: 'Множитель поперечной силы крайней рамы', value: sc.torsionalShearFactor, precision: 3 },
        ] : []),
        ...sc.floors.slice().reverse().flatMap(f => [
          { key: `S${f.floor}`, label: `Этаж ${f.floor}: сейсмическая нагрузка S`, value: f.seismicForceKN, unitId: 'kN', precision: 1 },
          { key: `Q${f.floor}`, label: `Этаж ${f.floor}: поперечная сила V`, value: f.storyShearKN, unitId: 'kN', precision: 1 },
          ...(sc.torsionConsidered ? [
            { key: `Qt${f.floor}`, label: `Этаж ${f.floor}: поперечная сила крайней рамы с кручением`, value: f.designStoryShearWithTorsionKN, unitId: 'kN', precision: 1 },
          ] : []),
          { key: `M${f.floor}`, label: `Этаж ${f.floor}: момент M`, value: f.storyMomentKNM, unitId: 'kN*m', precision: 1 },
          { key: `N${f.floor}`, label: `Этаж ${f.floor}: N_расч max / min`, value: `${f.designAxialMaxKN.toFixed(1)} / ${f.designAxialMinKN.toFixed(1)}`, unitId: 'kN' },
        ]),
      ];
    } else {
      title = `СП 22 Подпорная стена H=${rwH} м`;
      results = [
        { key: 'kSlide', label: 'Запас на сдвиг', value: computed.res.slidingSafety, precision: 2 },
        { key: 'kOvr', label: 'Запас на опрокидывание', value: computed.res.overturningSafety, precision: 2 },
        { key: 'passes', label: 'Устойчивость обеспечена', value: computed.res.passes },
      ];
    }
    const inputs = computed.kind === 'masonry'
      ? (computed.res.check === 'shear'
        ? [
            { key: 'kind', label: 'Расчёт', value: 'Срез и скалывание кладки' },
            { key: 'material', label: 'Материал кладки', value: MASONRY_MATERIALS[masMat].label },
            { key: 'section', label: 'Расчётное сечение', value: MASONRY_SHEAR_SECTION_LABELS[computed.res.section] },
            { key: 'Q', label: 'Поперечная сила Q, кН', value: parseNum(masShearQ), unitId: 'kN' },
            { key: 'N', label: 'Продольная сила N, кН', value: parseNum(masShearN || '0'), unitId: 'kN' },
            { key: 'M', label: 'Момент M, кН·м', value: parseNum(masShearM || '0'), unitId: 'kN*m' },
            { key: 'b', label: 'Длина сечения среза b, мм', value: parseNum(masWallLen), unitId: 'mm' },
            { key: 'h', label: 'Толщина сечения h, мм', value: parseNum(masWallT), unitId: 'mm' },
            { key: 'mortar', label: 'Марка раствора', value: `М${masMortar}` },
            { key: 'brick', label: 'Марка кирпича', value: masBrick },
            { key: 'hollow', label: 'Пустотелый кирпич (n = 0,5)', value: masHollow },
            { key: 'wet', label: 'Влажное состояние (μ = 0,6)', value: masWet },
          ]
        : computed.res.check === 'wall-stability'
          ? [
              { key: 'kind', label: 'Расчёт', value: 'Устойчивость стены в плоскости и из плоскости' },
              { key: 'material', label: 'Материал кладки', value: MASONRY_MATERIALS[masMat].label },
              { key: 'R', label: 'Расчётное сопротивление кладки R, МПа', value: parseNum(masR), unitId: 'MPa' },
              { key: 'h', label: 'Толщина стены h, мм', value: parseNum(masWallT), unitId: 'mm' },
              { key: 'b', label: 'Длина участка стены b, мм', value: parseNum(masWallLen), unitId: 'mm' },
              { key: 'H', label: 'Высота этажа H, м', value: parseNum(masWallH), unitId: 'm' },
              { key: 'l', label: 'Свободная длина стены l, м', value: parseNum(masFreeLen || '0'), unitId: 'm' },
              { key: 'support', label: 'Расчётная длина l₀/H', value: MASONRY_SUPPORT_LENGTH_FACTOR[masSupport] },
              { key: 'mortar', label: 'Марка раствора', value: `М${masMortar}` },
              { key: 'group', label: 'Группа кладки', value: MASONRY_GROUP_LABELS[masGroup] },
              { key: 'openings', label: 'Отношение A_п/A_b', value: parseNum(masOpenings || '0') },
              { key: 'longReinf', label: 'Продольное армирование в швах', value: masLongReinf },
              { key: 'topUnbraced', label: 'Верх не закреплён', value: masTopUnbraced },
              { key: 'N', label: 'Продольная сила N, кН', value: parseNum(masN), unitId: 'kN' },
              { key: 'Min', label: 'Момент в плоскости стены, кН·м', value: parseNum(masMIn || '0'), unitId: 'kN*m' },
              { key: 'Mout', label: 'Момент из плоскости стены, кН·м', value: parseNum(masMOut || '0'), unitId: 'kN*m' },
            ]
          : computed.res.check === 'reinforced'
            ? [
                { key: 'kind', label: 'Расчёт', value: 'Армированная сетками кладка' },
                { key: 'material', label: 'Материал кладки', value: MASONRY_MATERIALS[masMat].label },
                { key: 'R', label: 'Расчётное сопротивление кладки R, МПа', value: parseNum(masR), unitId: 'MPa' },
                { key: 'd', label: 'Диаметр стержня сетки, мм', value: parseNum(masMeshD), unitId: 'mm' },
                { key: 'C', label: 'Размер ячейки C, мм', value: parseNum(masMeshC), unitId: 'mm' },
                { key: 'S', label: 'Шаг сеток по высоте S, мм', value: parseNum(masMeshS), unitId: 'mm' },
                { key: 'Rs', label: 'R_s арматуры сетки, МПа', value: parseNum(masMeshRs || '0'), unitId: 'MPa' },
                { key: 'voids', label: 'Пустотность кирпича, %', value: parseNum(masVoids || '0') },
                { key: 'mortar', label: 'Марка раствора', value: `М${masMortar}` },
                { key: 'b', label: 'Ширина сечения b, мм', value: parseNum(masB), unitId: 'mm' },
                { key: 'h', label: 'Высота сечения h, мм', value: parseNum(masH), unitId: 'mm' },
                { key: 'H', label: 'Высота стены H, м', value: parseNum(masWallH), unitId: 'm' },
                { key: 'N', label: 'Продольная сила N, кН', value: parseNum(masN), unitId: 'kN' },
                { key: 'M', label: 'Момент M, кН·м', value: parseNum(masM || '0'), unitId: 'kN*m' },
              ]
            : [])
      : computed.kind === 'fire-resistance'
      ? [
          { key: 'memberKind', label: 'Вид конструкции', value: FIRE_MEMBER_KIND_LABELS[frKind] },
          { key: 'degree', label: 'Степень огнестойкости здания', value: frDegree },
          { key: 'load', label: 'Уровень нагрузки при пожаре η_fi', value: parseNum(frLoad) },
          ...(frKind === 'rc-slab' || frKind === 'rc-column'
            ? [
                { key: 'thickness', label: frKind === 'rc-slab' ? 'Толщина плиты h, мм' : 'Размер сечения колонны b, мм', value: parseNum(frThickness || '0') },
                { key: 'axis', label: 'Расстояние до оси арматуры a, мм', value: parseNum(frAxis || '0') },
              ]
            : [
                { key: 'area', label: 'Площадь сечения металла A, см²', value: parseNum(frArea || '0') },
                { key: 'perimeter', label: 'Периметр обогрева P_обогр, см', value: parseNum(frPerimeter || '0') },
              ]),
        ]
      : computed.kind === 'elastic-foundation'
        ? (computed.res.check === 'strip'
          ? [
              { key: 'stripKind', label: 'Расчёт', value: 'Лента на упругом основании (Винклер)' },
              { key: 'L', label: 'Длина ленты L, м', value: parseNum(efL), unitId: 'm' },
              { key: 'b', label: 'Ширина ленты b, м', value: parseNum(efB), unitId: 'm' },
              { key: 'h', label: 'Толщина ленты h, м', value: parseNum(efH), unitId: 'm' },
              { key: 'E', label: 'Модуль упругости бетона E', value: parseNum(efE), unitId: 'MPa' },
              { key: 'k', label: 'Коэффициент постели k', value: parseNum(efK), unitId: 'kN/m3' },
              { key: 'q', label: 'Равномерная нагрузка q', value: parseNum(efQ), unitId: 'kN/m' },
              { key: 'P', label: 'Сосредоточенная сила P', value: parseNum(efP || '0'), unitId: 'kN' },
              { key: 'a', label: 'Точка приложения P, м', value: computed.res.pointLoadPositionM, unitId: 'm' },
              { key: 'R', label: 'Расчётное сопротивление грунта R', value: parseNum(efR), unitId: 'kPa' },
              { key: 'slim', label: 'Предельная осадка s_u', value: parseNum(efSlim), unitId: 'mm' },
            ]
          : [
              { key: 'slabKind', label: 'Расчёт', value: 'Фундаментная плита при внецентренной нагрузке' },
              { key: 'B', label: 'Ширина плиты B, м', value: parseNum(efsB), unitId: 'm' },
              { key: 'L', label: 'Длина плиты L, м', value: parseNum(efsL), unitId: 'm' },
              { key: 'N', label: 'Вертикальная нагрузка N', value: parseNum(efsN), unitId: 'kN' },
              { key: 'Mx', label: 'Момент Mx', value: parseNum(efsMx || '0'), unitId: 'kN*m' },
              { key: 'My', label: 'Момент My', value: parseNum(efsMy || '0'), unitId: 'kN*m' },
              { key: 'k', label: 'Коэффициент постели k', value: parseNum(efsK), unitId: 'kN/m3' },
              { key: 'R', label: 'Расчётное сопротивление грунта R', value: parseNum(efsR), unitId: 'kPa' },
              { key: 'tilt', label: 'Предельный крен i_u', value: parseNum(efsTilt) },
              { key: 'slim', label: 'Предельная осадка s_u', value: parseNum(efsSlim), unitId: 'mm' },
            ])
        : computed.kind === 'seismic-sp14'
          ? [
              { key: 'seismicity', label: 'Сейсмичность площадки, баллы', value: computed.res.seismicityPoints },
              { key: 'soil', label: 'Категория грунта по сейсмическим свойствам', value: SEISMIC_SOILS[computed.res.soilCategory].label },
              { key: 'building', label: 'Тип здания', value: SEISMIC_BUILDINGS[computed.res.buildingType].label },
              { key: 'floors', label: 'Число этажей', value: computed.res.floorCount },
              { key: 'floorHeight', label: 'Высота этажа h, м', value: computed.res.floorHeightM, unitId: 'm' },
              { key: 'floorWeight', label: 'Вес этажа Q, кН', value: computed.res.floorWeightKN, unitId: 'kN' },
            ]
          : computed.kind === 'timber-sp64'
            ? [
                { key: 'grade', label: 'Материал / сорт', value: TIMBER_GRADE_PARAMS[timGrade].label },
                { key: 'b', label: 'Ширина сечения b, мм', value: parseNum(timB), unitId: 'mm' },
                { key: 'h', label: 'Высота сечения h, мм', value: parseNum(timH), unitId: 'mm' },
                { key: 'spanL', label: 'Пролёт балки L, м', value: parseNum(timL), unitId: 'm' },
                { key: 'q', label: 'Нагрузка q (изгиб), кН/м', value: parseNum(timQ), unitId: 'kN/m' },
                { key: 'N', label: 'Сжатие N (стойка), кН', value: parseNum(timN || '0'), unitId: 'kN' },
                { key: 'l0', label: 'Расчётная длина стойки l0, м', value: parseNum(timLef), unitId: 'm' },
                { key: 'lateralBracing', label: 'Раскрепление сжатого пояса l_p, м', value: parseNum(timBracing || timL), unitId: 'm' },
                { key: 'supportLength', label: 'Площадка опирания l_оп, мм', value: parseNum(timSupport), unitId: 'mm' },
              ]
            : computed.kind === 'piles-sp24'
              ? [
                  { key: 'pileSide', label: 'Сечение сваи b, мм', value: parseNum(pfSide), unitId: 'mm' },
                  { key: 'pileLength', label: 'Длина сваи l, м', value: parseNum(pfLen), unitId: 'm' },
                  { key: 'R', label: 'Сопротивление под остриём R, кПа', value: parseNum(pfR), unitId: 'kPa' },
                  { key: 'f', label: 'Трение по боковой поверхности f, кПа', value: parseNum(pfF), unitId: 'kPa' },
                  { key: 'gammaK', label: 'γ_k (надёжность по грунту)', value: parseNum(pfGammaK) },
                  { key: 'pileCount', label: 'Число свай n', value: parseNum(pfCount) },
                  { key: 'N', label: 'Вертикальная нагрузка N, кН', value: parseNum(pfN), unitId: 'kN' },
                  { key: 'M', label: 'Момент M, кН·м', value: parseNum(pfM), unitId: 'kN*m' },
                  { key: 'E', label: 'Модуль деформации грунта E, МПа', value: parseNum(pfE), unitId: 'MPa' },
                  { key: 'nu', label: 'Коэффициент Пуассона ν', value: parseNum(pfNu) },
                  { key: 'Eb', label: 'Модуль бетона сваи E_b, МПа', value: parseNum(pfEb), unitId: 'MPa' },
                  { key: 'slim', label: 'Предельная осадка s_u, мм', value: parseNum(pfSlim), unitId: 'mm' },
                  { key: 'H', label: 'Горизонтальная сила H, кН', value: parseNum(pfH), unitId: 'kN' },
                  { key: 'k', label: 'Коэффициент k, кН/м⁴', value: parseNum(pfK), unitId: 'kN/m4' },
                  { key: 'ulim', label: 'Предел горизонтали u_доп, мм', value: parseNum(pfUlim), unitId: 'mm' },
                  { key: 'negL', label: 'Отрицательное трение: l_neg, м', value: parseNum(pfNegL), unitId: 'm' },
                  { key: 'negF', label: 'Отрицательное трение: f_neg, кПа', value: parseNum(pfNegF), unitId: 'kPa' },
                ]
              : [];
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId ?? null,
      moduleId: `designer-${computed.kind}`,
      title,
      inputs,
      results,
      steps,
      warnings: 'warnings' in computed.res && Array.isArray(computed.res.warnings) ? computed.res.warnings : undefined,
      workspace: 'constructor',
    });
  };

  const exportModule = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildSnapshot(effectiveProjId || 'standalone', linkedElementId || null);
    if (!rec) return;
    const pName = projects.find(p => p.id === effectiveProjId)?.name ?? 'Конструктор';
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, pName, [rec.revision])
      : buildCalculationXlsx(rec.task, pName, [rec.revision]);
    const fileName = `${rec.task.moduleId}.${format}`;
    const res = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (res === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (res === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildSnapshot(effectiveProjId || 'standalone', linkedElementId || null);
    if (!rec) return;
    const project = projects.find(p => p.id === effectiveProjId);
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: {
        projectName: project?.name ?? 'Проверки конструктора',
        objectName: project ? `${project.code} · ${project.name}` : undefined,
      },
      onNotify,
    });
  };

  const saveCalc = async () => {
    if (!effectiveProjId) { onNotify('Сначала создайте проект.'); return; }
    setSaving(true);
    try {
      const rec = await buildSnapshot(effectiveProjId, linkedElementId || null);
      if (!rec) return;
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт конструктора с пошаговыми формулами сохранён в «Расчёты».');
    } finally { setSaving(false); }
  };

  const batchLoadLabel = (kind: BatchCheckKind = batchKind) => (
    kind === 'steel-corbel'
      ? (cbKind === 'uniform' ? 'q, кН/м' : 'P, кН')
      : BATCH_LOAD_LABELS[kind]
  );

  const batchDefaultLoadText = (kind: BatchCheckKind = batchKind) => {
    switch (kind) {
      case 'rc-shear-crack': return nscQ;
      case 'punching-shear': return pchF;
      case 'rc-adopted-rebar': return rabM;
      case 'rc-slab-transverse': return sltQ;
      case 'steel-buckling': return nsbN;
      case 'masonry': return masN;
      case 'steel-local': return slLambda;
      case 'steel-web-panel': return swpM;
      case 'steel-corbel': return cbKind === 'uniform' ? cbQ : cbP;
      case 'steel-bolts': return bN;
      case 'steel-friction': return frN;
      case 'steel-weld': return wForce;
      case 'masonry-anchor': return maN;
      case 'fire-resistance': return frLoad;
      case 'elastic-strip': return efQ;
      case 'elastic-slab': return efsN;
      case 'pile-sp24': return pfN;
      case 'timber-sp64': return timQ;
      case 'mounting-loops': return bLoopMass;
      case 'lifting-traverse': return bTraverseMass;
      case 'footing-bearing':
      default: return nfbN;
    }
  };

  const selectBatchKind = (next: BatchCheckKind) => {
    setBatchKind(next);
    setBatchIds([]);
    setBatchOutcomes(null);
    const target = BATCH_KIND_MODULE[next];
    if (target) setMod(target);
    if (next === 'steel-bolts') setJointKind('bolts');
    if (next === 'steel-weld') setJointKind('weld');
    if (next === 'masonry-anchor') setAncMode('masonry');
    if (next === 'elastic-strip' || next === 'elastic-slab') setEfKind(next === 'elastic-slab' ? 'slab' : 'strip');
  };

  const batchCandidates = useMemo(() => elements.filter(e =>
    e.projectId === effectiveProjId
    && (batchAllKinds || batchShowAll || BATCH_CHECK_ELEMENT_TYPES[batchKind].includes(e.elementType)),
  ), [elements, effectiveProjId, batchKind, batchShowAll, batchAllKinds]);

  const buildBatchInput = (kind: BatchCheckKind = batchKind): BatchCheckInput => {
    if (kind === 'rc-shear-crack') {
      return {
        kind: 'rc-shear-crack',
        args: {
          shearForceKN: parseNum(nscQ), serviceMomentKNM: parseNum(nscM), widthMm: parseNum(nscB), heightMm: parseNum(nscH),
          coverMm: parseNum(nscCov), concreteClass: nscClass, stirrupDiaMm: parseNum(nscStirDia),
          stirrupLegs: parseNum(nscStirLegs), stirrupSpacingMm: parseNum(nscStirStep),
          mainRebarAreaMm2: parseNum(nscMainAs), mainBarDiaMm: parseNum(nscMainDia), crackLimitMm: parseNum(nscCrackLim),
          rswMPa: nscRsw.trim() ? parseNum(nscRsw) : undefined,
          bentBarAreaMm2: parseNum(nscBentAs || '0'),
          bentBarAngleDeg: parseNum(nscBentAngle || '45'),
        },
      };
    }
    if (kind === 'punching-shear') {
      return {
        kind: 'punching-shear',
        args: {
          forceKN: parseNum(pchF), momentXKNM: parseNum(pchMx || '0'), momentYKNM: parseNum(pchMy || '0'),
          columnAMm: parseNum(pchA), columnBMm: parseNum(pchB), slabThicknessMm: parseNum(pchH),
          coverMm: parseNum(pchCov), concreteClass: pchConc,
          columnPosition: pchPos,
          openingDeductionMm: parseNum(pchHole || '0'),
          stirrupAreaPerPerimeterStepMm2: pchStirArea.trim() ? parseNum(pchStirArea) : undefined,
          rebarRswMPa: pchRsw.trim() ? parseNum(pchRsw) : undefined,
        },
      };
    }
    if (kind === 'rc-adopted-rebar') {
      return {
        kind: 'rc-adopted-rebar',
        args: {
          sectionKind: rabKind,
          widthMm: parseNum(rabB), heightMm: parseNum(rabH), coverMm: parseNum(rabCov),
          concreteClass: rabConc, rebarGrade: rabGrade, providedAreaMm2: parseNum(rabAs),
          providedCompressionAreaMm2: rabAsc.trim() && parseNum(rabAsc) > 0 ? parseNum(rabAsc) : undefined,
          designMomentKNM: parseNum(rabM || '0'),
          designAxialForceKN: rabKind === 'column' ? parseNum(rabN || '0') : 0,
          effectiveLengthM: rabKind === 'column' && rabL0.trim() ? parseNum(rabL0) : undefined,
        },
      };
    }
    if (kind === 'rc-slab-transverse') {
      return {
        kind: 'rc-slab-transverse',
        args: {
          shearForceKNPerM: parseNum(sltQ),
          slabThicknessMm: parseNum(sltH), coverMm: parseNum(sltCov), concreteClass: sltConc,
          stirrupDiaMm: sltDia.trim() ? parseNum(sltDia) : undefined,
          stirrupLegs: parseInt(sltLegs, 10) || 2,
          stirrupSpacingMm: sltSpacing.trim() ? parseNum(sltSpacing) : undefined,
          rswMPa: sltRsw.trim() ? parseNum(sltRsw) : undefined,
        },
      };
    }
    if (kind === 'steel-web-panel') {
      return {
        kind: 'steel-web-panel',
        args: {
          heightMm: parseNum(swpH), webThicknessMm: parseNum(swpTw),
          flangeWidthMm: parseNum(swpBf), flangeThicknessMm: parseNum(swpTf),
          ryMPa: parseNum(swpRy), momentKNM: parseNum(swpM || '0'), shearForceKN: parseNum(swpQ || '0'),
          panelLengthMm: parseNum(swpA), weldType: swpWeld, flangeSupport: swpSupport,
          localForceKN: parseNum(swpF || '0'),
          localLoadLengthMm: swpLef.trim() ? parseNum(swpLef) : undefined,
        },
      };
    }
    if (kind === 'steel-bolts') {
      return {
        kind: 'steel-bolts',
        args: {
          shearForceKN: parseNum(bN), boltCount: parseNum(bCnt), boltDiameterMm: parseNum(bDia),
          shearPlanes: parseNum(bPlanes), sumPlateThicknessMm: parseNum(bThick),
          rbsMPa: parseNum(bRbs), rbpMPa: parseNum(bRbp),
          tensionForceKN: parseNum(bTension || '0'),
          rbtMPa: bRbt.trim() ? parseNum(bRbt) : undefined,
        },
      };
    }
    if (kind === 'steel-friction') {
      return {
        kind: 'steel-friction',
        args: {
          boltClass: frClass, boltDiameterMm: parseNum(frDia), boltCount: parseNum(frCount),
          frictionPlanes: parseNum(frPlanes), shearForceKN: parseNum(frN),
          surface: frSurface, loading: frLoading,
          rbtMPa: frRbt.trim() ? parseNum(frRbt) : undefined,
          tensionPerBoltKN: parseNum(frTension || '0'),
        },
      };
    }
    if (kind === 'steel-weld') {
      return {
        kind: 'steel-weld',
        args: {
          forceKN: parseNum(wForce), legKfMm: parseNum(wKf), weldLengthMm: parseNum(wLen),
          rwfMPa: parseNum(wRwf), rwzMPa: parseNum(wRwz),
        },
      };
    }
    if (kind === 'steel-buckling') {
      return {
        kind: 'steel-buckling',
        args: {
          axialForceKN: parseNum(nsbN), effectiveLengthM: parseNum(nsbLef), areaCm2: parseNum(nsbA),
          inertiaMinCm4: parseNum(nsbImin), ryMPa: parseNum(nsbRy), curve: nsbCurve,
        },
      };
    }
    if (kind === 'masonry') {
      return {
        kind: 'masonry',
        args: {
          material: masMat, resistanceMPa: parseNum(masR), widthMm: parseNum(masB), heightMm: parseNum(masH),
          wallHeightM: parseNum(masWallH), support: masSupport, axialForceKN: parseNum(masN),
          momentKNM: parseNum(masM || '0'),
        },
      };
    }
    if (kind === 'steel-local') {
      return {
        kind: 'steel-local',
        args: {
          memberKind: slKind,
          heightMm: parseNum(slH), webThicknessMm: parseNum(slTw),
          flangeWidthMm: parseNum(slBf), flangeThicknessMm: parseNum(slTf),
          ryMPa: parseNum(slRy),
          memberSlenderness: parseNum(slLambda),
          weldType: slWeld,
          hasLocalStress: slLocalStress,
          stiffenerSpacingMm: slSpacing.trim() ? parseNum(slSpacing) : null,
        },
      };
    }
    if (kind === 'steel-corbel') {
      return {
        kind: 'steel-corbel',
        args: {
          profileId: cbProfile,
          lengthM: parseNum(cbL),
          loadKind: cbKind,
          pointLoadKN: parseNum(cbP || '0'),
          uniformLoadKNM: parseNum(cbQ || '0'),
          ryMPa: parseNum(cbRy),
          gammaC: parseNum(cbGammaC || '1'),
          deflectionLimitDenom: parseNum(cbDefl || '200'),
          includeSelfWeight: cbSelfWeight,
          webThicknessMm: cbTw.trim() ? parseNum(cbTw) : undefined,
          flangeThicknessMm: cbTf.trim() ? parseNum(cbTf) : undefined,
          bracingSpacingM: cbBracing.trim() ? parseNum(cbBracing) : null,
          loadToTopFlange: cbTopFlange,
          loadEccentricityMm: parseNum(cbEcc || '0'),
          weldLegMm: parseNum(cbKf),
          rwfMPa: parseNum(cbRwf),
          rwzMPa: cbRwz.trim() ? parseNum(cbRwz) : undefined,
        },
      };
    }
    if (kind === 'masonry-anchor') {
      return {
        kind: 'masonry-anchor',
        args: {
          material: maMat,
          resistanceMPa: parseNum(maR),
          anchorKind: maKind,
          steel: maSteel,
          diameterMm: parseNum(maD),
          embedmentMm: parseNum(maHef),
          wallThicknessMm: parseNum(maWall),
          anchorCount: Math.round(parseNum(maCount)),
          spacingMm: parseNum(maStep),
          edgeDistanceMm: parseNum(maEdge),
          tensionKN: parseNum(maN || '0'),
          shearKN: parseNum(maV || '0'),
          eccentricityMm: parseNum(maE || '0'),
          washerDiameterMm: parseNum(maWasher || '0') || undefined,
          ratedPulloutPerAnchorKN: maRatedN.trim() ? parseNum(maRatedN) : undefined,
          ratedShearPerAnchorKN: maRatedV.trim() ? parseNum(maRatedV) : undefined,
        },
      };
    }
    if (kind === 'mounting-loops') {
      return {
        kind: 'mounting-loops',
        args: {
          elementMassTons: parseNum(bLoopMass),
          loopCount: Math.round(parseNum(bLoopCount)),
          workingLoops: Math.round(parseNum(bLoopWorking)),
          slingAngleDeg: parseNum(bLoopAngle || '0'),
          dynamicFactor: parseNum(bLoopDyn || '1.4'),
          steelGrade: bLoopGrade,
          providedDiameterMm: parseNum(bLoopDia),
          anchorageLengthMm: parseNum(bLoopAnchor),
        },
      };
    }
    if (kind === 'lifting-traverse') {
      const tube = TRAVERSE_TUBES.find(t => t.id === bTraverseTubeId) ?? TRAVERSE_TUBES[4];
      return {
        kind: 'lifting-traverse',
        args: {
          loadMassTons: parseNum(bTraverseMass),
          dynamicFactor: parseNum(bTraverseDyn || '1.1'),
          spanM: parseNum(bTraverseSpan),
          branchAngleDeg: parseNum(bTraverseAngle),
          tube,
          steel: bTraverseSteel,
          eyeHeightMm: parseNum(bTraverseEye),
          weldLegMm: parseNum(bTraverseWeldKf),
          weldLengthMm: parseNum(bTraverseWeldLen),
        },
      };
    }
    if (kind === 'fire-resistance') {
      return {
        kind: 'fire-resistance',
        args: {
          memberKind: frKind,
          buildingDegree: frDegree,
          loadUtilization: parseNum(frLoad),
          thicknessMm: parseNum(frThickness || '0'),
          axisDistanceMm: parseNum(frAxis || '0'),
          areaCm2: parseNum(frArea || '0'),
          heatedPerimeterCm: parseNum(frPerimeter || '0'),
        },
      };
    }
    if (kind === 'elastic-strip') {
      return {
        kind: 'elastic-strip',
        args: {
          lengthM: parseNum(efL), widthM: parseNum(efB), thicknessM: parseNum(efH),
          elasticModulusMPa: parseNum(efE), subgradeModulusKNM3: parseNum(efK),
          uniformLoadKNPerM: parseNum(efQ), pointLoadKN: parseNum(efP || '0'),
          pointLoadPositionM: parseNum(efPa || '0'), soilResistanceKPa: parseNum(efR),
          allowableSettlementMm: parseNum(efSlim),
        },
      };
    }
    if (kind === 'pile-sp24') {
      return {
        kind: 'pile-sp24',
        args: {
          pileSideMm: parseNum(pfSide), pileLengthM: parseNum(pfLen),
          tipResistanceR_KPa: parseNum(pfR), avgShaftFrictionF_KPa: parseNum(pfF),
          gammaK: parseNum(pfGammaK || '1.4'), pileCount: parseNum(pfCount),
          pilesAlongX: Math.round(parseNum(pfNx)), pilesAlongY: Math.round(parseNum(pfNy)),
          pileSpacingXM: parseNum(pfSx), pileSpacingYM: parseNum(pfSy),
          verticalLoadKN: parseNum(pfN), momentXKNM: parseNum(pfM || '0'),
          maxRowOffsetM: parseNum(pfX), sumX2M2: parseNum(pfSumX2),
          soilModulusMPa: parseNum(pfE), poissonRatio: parseNum(pfNu || '0.3'),
          concreteModulusMPa: parseNum(pfEb || '30000'), allowableSettlementMm: parseNum(pfSlim || '100'),
          horizontalForceKN: parseNum(pfH || '0'), proportionalCoefficientKNM4: parseNum(pfK || '8000'),
          horizontalAllowanceMm: parseNum(pfUlim || '10'),
          negativeFrictionLengthM: parseNum(pfNegL || '0'), negativeFrictionKPa: parseNum(pfNegF || '0'),
        },
      };
    }
    if (kind === 'timber-sp64') {
      return {
        kind: 'timber-sp64',
        args: {
          grade: timGrade, widthMm: parseNum(timB), heightMm: parseNum(timH),
          spanM: parseNum(timL), uniformLoadKNM: parseNum(timQ), axialCompressionKN: parseNum(timN),
          effectiveLengthM: parseNum(timLef),
          lateralBracingM: timBracing.trim() ? parseNum(timBracing) : undefined,
          supportLengthMm: timSupport.trim() ? parseNum(timSupport) : undefined,
        },
      };
    }
    if (kind === 'elastic-slab') {
      return {
        kind: 'elastic-slab',
        args: {
          widthBM: parseNum(efsB), lengthLM: parseNum(efsL), verticalLoadKN: parseNum(efsN),
          momentXKNM: parseNum(efsMx || '0'), momentYKNM: parseNum(efsMy || '0'),
          subgradeModulusKNM3: parseNum(efsK), soilResistanceKPa: parseNum(efsR),
          allowableTilt: parseNum(efsTilt), allowableSettlementMm: parseNum(efsSlim),
        },
      };
    }
    return {
      kind: 'footing-bearing',
      args: {
        verticalLoadKN: parseNum(nfbN), momentXKNM: parseNum(nfbMx), momentYKNM: parseNum(nfbMy),
        widthBM: parseNum(nfbB), lengthLM: parseNum(nfbL), depthM: parseNum(nfbD),
        soilResistanceKPa: spRMode === 'sp22' ? undefined : parseNum(nfbR),
        autoResistance: spRMode === 'sp22'
          ? {
            layers: [{ name: 'Слой 1', thicknessM: parseNum(spRThickness), gammaKNM3: parseNum(spRGamma), phiDeg: parseNum(spRPhi), cohesionKPa: parseNum(spRC) }],
            aboveBaseGammaKNM3: parseNum(spRGammaAbove), soilKind: spRKind, liquidityIndex: parseNum(spRLiquidity),
            structureRigidity: spRRigidity, strengthByTables: spRKappa === 'tables',
          }
          : undefined,
      },
    };
  };

  const runBatchChecks = () => {
    const chosen = batchCandidates.filter(e => batchIds.includes(e.id));
    if (chosen.length === 0) { onNotify('Отметьте хотя бы один элемент для пакетного прогона.'); return; }
    const fallback = parseNum(batchDefaultLoadText(batchKind));
    const loads: Record<string, number> = {};
    for (const el of chosen) {
      const raw = batchLoads[el.id];
      const value = raw === undefined || raw.trim() === '' ? fallback : parseNum(raw);
      if (Number.isFinite(value)) loads[el.id] = value;
    }
    const chosenElements = chosen.map(el => ({ id: el.id, code: el.code, name: el.name, elementType: el.elementType }));
    const outcomes = batchAllKinds
      ? runBatchChecksForAllKinds(
        ALL_BATCH_CHECK_KINDS.map(kind => buildBatchInput(kind)),
        chosenElements,
        { loadByElement: loads, loadKind: batchKind },
      )
      : runBatchCheck(buildBatchInput(batchKind), chosenElements, loads);
    setBatchOutcomes(outcomes);
    if (outcomes.length === 0) {
      onNotify('Для выбранных элементов нет применимых проверок.');
      return;
    }
    const sum = summarizeBatchOutcomes(outcomes);
    onNotify(batchAllKinds
      ? `Все проверки: ${sum.total} проверок по ${chosen.length} элем. · прошло ${sum.passed} · не прошло ${sum.failed.length}.`
      : `Пакетный прогон: ${sum.total} элем. · прошло ${sum.passed} · не прошло ${sum.failed.length}.`);
  };

  const saveBatchChecks = async () => {
    if (!batchOutcomes || batchOutcomes.length === 0) return;
    if (!effectiveProjId) { onNotify('Сначала создайте проект.'); return; }
    setBatchSaving(true);
    try {
      const records: Array<Awaited<ReturnType<typeof createFieldCalculationRecord>>> = [];
      const errors: string[] = [];
      for (const o of batchOutcomes) {
        try {
          const rec = await createFieldCalculationRecord({
            projectId: effectiveProjId,
            elementId: o.elementId,
            moduleId: `designer-batch-${o.kind}`,
            title: `${BATCH_CHECK_LABELS[o.kind]} · ${o.code} ${o.name}`,
            inputs: [],
            results: [
              { key: 'passes', label: 'Проверка пройдена', value: o.passes },
              ...o.details.map((d, i) => ({ key: `d${i + 1}`, label: d.label, value: d.value })),
            ],
            steps: o.steps,
            warnings: o.error ? [o.error] : undefined,
            workspace: 'constructor',
          });
          records.push(rec);
        } catch (error) {
          const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
          errors.push(`${o.code} · ${BATCH_CHECK_LABELS[o.kind]}: ${detail}`);
        }
      }
      if (records.length > 0) await calculationRepository.saveMany(records);
      if (records.length > 0) onCalculationSaved?.();
      if (errors.length === 0) {
        onNotify(`Пакетный прогон сохранён в «Расчёты»: ${records.length} записей.`);
      } else {
        onNotify(`Сохранено ${records.length} из ${batchOutcomes.length}; ошибка: ${errors[0]}`);
      }
    } catch (e) {
      onNotify(e instanceof Error ? `${e.name}: ${e.message}` : 'Не удалось сохранить пакетные проверки.');
    } finally { setBatchSaving(false); }
  };

  const supportsLoadLinking = mod === 'rc-column' || mod === 'nm-column' || mod === 'slab-punching' || mod === 'anchors-base' || mod === 'steel-joints' || mod === 'geotech' || (mod === 'advanced-mech' && advKind === 'p-delta');

  /** Эпюры ленты на упругом основании и план плиты с краевыми давлениями. */
  const renderElasticFoundationDiagrams = () => {
    if (!computed.ok || computed.kind !== 'elastic-foundation') return null;
    const res = computed.res;
    const num = (value: number, digits = 1) => (
      Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
    );
    if (res.check === 'strip') {
      const stations = res.stations;
      const padX = 32;
      const plotW = 300;
      const toX = (x: number) => padX + (x / res.lengthM) * plotW;
      const chart = (
        yTop: number,
        height: number,
        values: number[],
        color: string,
        title: string,
        unit: string,
      ) => {
        const vMax = Math.max(...values);
        const vMin = Math.min(...values);
        const span = Math.max(vMax - vMin, 1e-9);
        const yOf = (value: number) => yTop + ((vMax - value) / span) * height;
        const points = values.map((value, i) => `${toX(stations[i].xM).toFixed(1)},${yOf(value).toFixed(1)}`).join(' ');
        const zeroY = vMin < 0 && vMax > 0 ? yOf(0) : null;
        return (
          <g>
            <text x={2} y={yTop - 6} fontSize="9.5" fontWeight={600} fill={color}>{title} · max {num(vMax)} {unit}</text>
            <rect x={padX} y={yTop} width={plotW} height={height} fill="none" stroke="#334155" strokeWidth={0.8} rx={3} />
            {zeroY !== null && <line x1={padX} y1={zeroY} x2={padX + plotW} y2={zeroY} stroke="#64748b" strokeDasharray="3 3" strokeWidth={0.8} />}
            {res.pointLoadKN > 0 && (
              <line x1={toX(res.pointLoadPositionM)} y1={yTop} x2={toX(res.pointLoadPositionM)} y2={yTop + height} stroke="#f59e0b" strokeDasharray="2 3" strokeWidth={1} />
            )}
            <polyline points={points} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
          </g>
        );
      };
      return (
        <div className="structural-diagram-card" style={{ marginTop: 10 }}>
          <div className="structural-diagram-bar">
            <span>Эпюры по длине ленты L={res.lengthM} м · шаг сетки {num(res.lengthM / (stations.length - 1), 2)} м</span>
            <span className={`status-pill ${res.passes ? 'verified' : 'warning'}`}>{res.passes ? 'Проходит' : 'Не проходит'}</span>
          </div>
          <svg viewBox="0 0 340 300" className="structural-svg" style={{ maxHeight: 300 }} role="img" aria-label="Эпюры давления, момента и осадки ленты на упругом основании">
            {chart(26, 50, stations.map(s => s.pressureKPa), '#38bdf8', 'Давление p(x)', 'кПа')}
            {chart(110, 50, stations.map(s => s.momentKNM), '#f97316', 'Момент M(x)', 'кН·м')}
            {chart(194, 50, stations.map(s => s.settlementMm), '#4ade80', 'Осадка w(x)', 'мм')}
            <text x={padX} y={262} fontSize="8.5" fill="#94a3b8">0</text>
            <text x={padX + plotW} y={262} fontSize="8.5" textAnchor="end" fill="#94a3b8">x = {res.lengthM} м</text>
            {res.pointLoadKN > 0 && (
              <text x={Math.min(padX + plotW - 2, Math.max(padX + 2, toX(res.pointLoadPositionM)))} y={276} fontSize="8.5" textAnchor="middle" fill="#f59e0b">
                P = {num(res.pointLoadKN, 0)} кН при x = {num(res.pointLoadPositionM, 2)} м
              </text>
            )}
            <text x={padX} y={292} fontSize="8.5" fill="#94a3b8">M = −EI·w″, r = k·b·w · разбиение 60 участков</text>
          </svg>
        </div>
      );
    }
    // Плита при внецентренной нагрузке: план с краевыми давлениями и эпюра по диагонали
    const widthB = res.widthM;
    const lengthL = res.lengthM;
    const scale = Math.min(150 / widthB, 96 / lengthL);
    const rectW = widthB * scale;
    const rectH = lengthL * scale;
    const centerX = 170;
    const centerY = 78;
    const left = centerX - rectW / 2;
    const top = centerY - rectH / 2;
    const corners = res.cornerPressuresKPa;
    const cornerText = (value: number) => (value < -0.5 ? 'отрыв' : `${num(Math.max(value, 0), 0)} кПа`);
    const pStart = corners[0];
    const pEnd = corners[2];
    const diagMax = Math.max(pStart, pEnd, 1e-9);
    const chartLeft = 32;
    const chartRight = 330;
    const chartTop = 178;
    const chartH = 44;
    const chartX = (t: number) => chartLeft + t * (chartRight - chartLeft);
    const chartY = (value: number) => chartTop + ((diagMax - value) / diagMax) * chartH;
    const startT = pStart < 0 ? pStart / (pStart - pEnd) : 0;
    const startValue = pStart < 0 ? 0 : pStart;
    const areaPoints = [
      `${chartX(startT).toFixed(1)},${chartY(0).toFixed(1)}`,
      `${chartX(startT).toFixed(1)},${chartY(startValue).toFixed(1)}`,
      `${chartX(1).toFixed(1)},${chartY(pEnd).toFixed(1)}`,
      `${chartX(1).toFixed(1)},${chartY(0).toFixed(1)}`,
    ].join(' ');
    const eccX = Math.max(left + 4, Math.min(left + rectW - 4, centerX + res.eccentricityXM * scale));
    const eccY = Math.max(top + 4, Math.min(top + rectH - 4, centerY - res.eccentricityYM * scale));
    return (
      <div className="structural-diagram-card" style={{ marginTop: 10 }}>
        <div className="structural-diagram-bar">
          <span>Плита {res.widthM}×{res.lengthM} м · контакт {num(res.contactFraction * 100, 0)} % · крен i = {num(res.maxTilt, 4)}</span>
          <span className={`status-pill ${res.passes ? 'verified' : 'warning'}`}>{res.passes ? 'Проходит' : 'Не проходит'}</span>
        </div>
        <svg viewBox="0 0 340 282" className="structural-svg" style={{ maxHeight: 282 }} role="img" aria-label="План плиты с краевыми давлениями и эпюра давления по диагонали">
          <rect x={left} y={top} width={rectW} height={rectH} fill="rgba(56,189,248,0.1)" stroke="#38bdf8" strokeWidth={1.6} rx={2} />
          <line x1={centerX} y1={top} x2={centerX} y2={top + rectH} stroke="#475569" strokeDasharray="3 3" strokeWidth={0.8} />
          <line x1={left} y1={centerY} x2={left + rectW} y2={centerY} stroke="#475569" strokeDasharray="3 3" strokeWidth={0.8} />
          <circle cx={eccX} cy={eccY} r={3.2} fill="#f59e0b" />
          <text x={left - 6} y={top + 11} fontSize="9" textAnchor="end" fill="currentColor">{cornerText(corners[3])}</text>
          <text x={left + rectW + 6} y={top + 11} fontSize="9" fill="currentColor">{cornerText(corners[2])}</text>
          <text x={left - 6} y={top + rectH - 2} fontSize="9" textAnchor="end" fill="currentColor">{cornerText(corners[0])}</text>
          <text x={left + rectW + 6} y={top + rectH - 2} fontSize="9" fill="currentColor">{cornerText(corners[1])}</text>
          <text x={centerX} y={top + rectH + 14} fontSize="8.5" textAnchor="middle" fill="#94a3b8">B = {res.widthM} м · L = {res.lengthM} м · p_max = {num(res.maxPressureKPa, 1)} кПа</text>
          <text x={centerX} y={top + rectH + 26} fontSize="8.5" textAnchor="middle" fill="#94a3b8">e_x = {num(res.eccentricityXM, 2)} м; e_y = {num(res.eccentricityYM, 2)} м; i_x = {num(res.tiltAlongX, 4)}; i_y = {num(res.tiltAlongY, 4)}</text>
          <text x={2} y={chartTop - 6} fontSize="9.5" fontWeight={600} fill="#38bdf8">Давление по диагонали (−x−y → +x+y), кПа · max {num(diagMax)}</text>
          <rect x={chartLeft} y={chartTop} width={chartRight - chartLeft} height={chartH} fill="none" stroke="#334155" strokeWidth={0.8} rx={3} />
          <line x1={chartLeft} y1={chartY(0)} x2={chartRight} y2={chartY(0)} stroke="#64748b" strokeDasharray="3 3" strokeWidth={0.8} />
          {pStart < 0 && (
            <>
              <line x1={chartX(0)} y1={chartY(pStart)} x2={chartX(startT)} y2={chartY(0)} stroke="#64748b" strokeDasharray="3 2" strokeWidth={1.2} />
              <line x1={chartX(startT)} y1={chartTop} x2={chartX(startT)} y2={chartY(0)} stroke="#64748b" strokeDasharray="2 2" strokeWidth={0.8} />
              <text x={chartX(startT / 2)} y={chartY(0) + 11} fontSize="8.5" textAnchor="middle" fill="#f59e0b">отрыв</text>
            </>
          )}
          <polygon points={areaPoints} fill="rgba(56,189,248,0.22)" stroke="#38bdf8" strokeWidth={1.8} />
          <text x={chartLeft} y={chartTop + chartH + 14} fontSize="8.5" fill="#94a3b8">0</text>
          <text x={chartRight} y={chartTop + chartH + 14} fontSize="8.5" textAnchor="end" fill="#94a3b8">диагональ √(B² + L²) = {num(Math.hypot(widthB, lengthL), 2)} м</text>
        </svg>
      </div>
    );
  };

  /** Схема здания с сейсмической нагрузкой по этажам и эпюры V, M по высоте. */
  const renderSeismicDiagrams = () => {
    if (!computed.ok || computed.kind !== 'seismic-sp14') return null;
    const res = computed.res;
    const num = (value: number, digits = 1) => (
      Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
    );
    const floors = res.floors;
    const totalH = Math.max(res.buildingHeightM, 1e-9);
    const chartTop = 26;
    const chartBottom = 236;
    const heightPx = chartBottom - chartTop;
    const yOf = (z: number) => chartBottom - (z / totalH) * heightPx;
    const maxS = Math.max(...floors.map(f => f.seismicForceKN), 1e-9);
    const maxV = Math.max(res.baseShearKN, ...floors.map(f => f.storyShearKN), 1e-9);
    const maxM = Math.max(res.baseMomentKNM, ...floors.map(f => f.storyMomentKNM), 1e-9);

    // Схема здания и стрелки S_k
    const frameLeft = 24;
    const frameRight = 96;
    const arrowMax = 58;
    const arrowTip = (f: typeof floors[number]) => frameRight + (f.seismicForceKN / maxS) * arrowMax;
    const envelope = floors.map(f => `${arrowTip(f).toFixed(1)},${yOf(f.elevationM).toFixed(1)}`).join(' ');
    const floorStep = Math.max(1, Math.ceil(res.floorCount / 24));
    const floorLines = floors.filter(f => f.floor % floorStep === 0 || f.floor === res.floorCount);
    const minForceKN = Math.min(...floors.map(f => f.seismicForceKN));
    const maxForceKN = Math.max(...floors.map(f => f.seismicForceKN));

    // Эпюры V (ступенчатая) и M (линейная) по высоте
    const shearLeft = 26;
    const shearRight = 160;
    const momentLeft = 180;
    const momentRight = 332;
    const xShear = (v: number) => shearLeft + (v / maxV) * (shearRight - shearLeft);
    const xMoment = (m: number) => momentLeft + (m / maxM) * (momentRight - momentLeft);
    const shearPoints: string[] = [`${xShear(floors[0].storyShearKN).toFixed(1)},${chartBottom}`];
    floors.forEach((f, idx) => {
      const y = yOf(f.elevationM).toFixed(1);
      shearPoints.push(`${xShear(f.storyShearKN).toFixed(1)},${y}`);
      const nextShear = idx + 1 < floors.length ? floors[idx + 1].storyShearKN : 0;
      shearPoints.push(`${xShear(nextShear).toFixed(1)},${y}`);
    });
    const momentPoints: string[] = [`${xMoment(res.baseMomentKNM).toFixed(1)},${chartBottom}`];
    floors.forEach(f => {
      momentPoints.push(`${xMoment(f.storyMomentKNM).toFixed(1)},${yOf(f.elevationM).toFixed(1)}`);
    });

    return (
      <>
        <div className="structural-diagram-card" style={{ marginTop: 10 }}>
          <div className="structural-diagram-bar">
            <span>Схема здания {res.floorCount} эт. · H = {num(res.buildingHeightM, 1)} м · нагрузка по этажам S_k, кН</span>
            <span className="status-pill">{res.seismicityPoints} баллов · грунт {res.soilCategory}</span>
          </div>
          <svg viewBox="0 0 340 300" className="structural-svg" style={{ maxHeight: 300 }} role="img" aria-label="Схема здания и распределение сейсмической нагрузки по высоте">
            <text x={2} y={14} fontSize="9.5" fontWeight={600} fill="#f97316">Сейсмическая нагрузка S_k, кН · max {num(maxS)} кН (этаж {res.floorCount})</text>
            <rect x={frameLeft} y={chartTop} width={frameRight - frameLeft} height={heightPx} fill="rgba(56,189,248,0.08)" stroke="#38bdf8" strokeWidth={1.4} rx={2} />
            {floorLines.map(f => (
              <line key={f.floor} x1={frameLeft} y1={yOf(f.elevationM)} x2={frameRight} y2={yOf(f.elevationM)} stroke="#475569" strokeWidth={0.8} />
            ))}
            {floors.map(f => {
              const y = yOf(f.elevationM);
              const tip = arrowTip(f);
              return (
                <g key={f.floor}>
                  <line x1={frameRight} y1={y} x2={tip} y2={y} stroke="#f97316" strokeWidth={1.4} />
                  <polygon points={`${tip.toFixed(1)},${y.toFixed(1)} ${(tip - 4).toFixed(1)},${(y - 2.4).toFixed(1)} ${(tip - 4).toFixed(1)},${(y + 2.4).toFixed(1)}`} fill="#f97316" />
                </g>
              );
            })}
            <polyline points={envelope} fill="none" stroke="#f97316" strokeDasharray="3 3" strokeWidth={0.9} />
            <text x={frameLeft} y={chartTop - 6} fontSize="8" fill="#94a3b8">H = {num(res.buildingHeightM, 1)} м</text>
            <text x={frameLeft} y={chartBottom + 12} fontSize="8" fill="#94a3b8">0</text>
            <text x={frameRight + arrowMax} y={chartBottom + 12} fontSize="8" textAnchor="end" fill="#94a3b8">S₁ = {num(minForceKN)} кН · S{res.floorCount} = {num(maxForceKN)} кН</text>
            <text x={2} y={270} fontSize="8.5" fill="#94a3b8">φ_k = k/n; η_k = 3k/(2n+1); S_k = K·S·β·K_ψ·η_k·Q · первый тон</text>
            <text x={2} y={284} fontSize="8.5" fill="#94a3b8">Q = {num(res.floorWeightKN, 0)} кН/эт · ΣS_k = V₀ = {num(res.baseShearKN, 1)} кН</text>
          </svg>
        </div>
        <div className="structural-diagram-card" style={{ marginTop: 10 }}>
          <div className="structural-diagram-bar">
            <span>Эпюры V(y) и M(y) по высоте · V₀ = {num(res.baseShearKN, 1)} кН · M₀ = {num(res.baseMomentKNM, 0)} кН·м</span>
          </div>
          <svg viewBox="0 0 340 300" className="structural-svg" style={{ maxHeight: 300 }} role="img" aria-label="Эпюры поперечной силы и момента по высоте здания">
            <text x={2} y={14} fontSize="9.5" fontWeight={600} fill="#38bdf8">Поперечная сила V, кН · max {num(maxV, 1)}</text>
            <text x={momentLeft - 6} y={14} fontSize="9.5" fontWeight={600} fill="#f97316">Момент M, кН·м · max {num(maxM, 0)}</text>
            <line x1={shearLeft} y1={chartTop} x2={shearLeft} y2={chartBottom} stroke="#475569" strokeWidth={0.9} />
            <line x1={momentLeft} y1={chartTop} x2={momentLeft} y2={chartBottom} stroke="#475569" strokeWidth={0.9} />
            {floorLines.map(f => (
              <line key={`grid-${f.floor}`} x1={shearLeft} y1={yOf(f.elevationM)} x2={momentRight} y2={yOf(f.elevationM)} stroke="#1e293b" strokeWidth={0.6} />
            ))}
            <polyline points={shearPoints.join(' ')} fill="none" stroke="#38bdf8" strokeWidth={1.8} />
            <polyline points={momentPoints.join(' ')} fill="none" stroke="#f97316" strokeWidth={1.8} />
            <text x={shearLeft} y={chartBottom + 12} fontSize="8" fill="#94a3b8">0</text>
            <text x={shearLeft} y={chartTop - 6} fontSize="8" fill="#94a3b8">H = {num(res.buildingHeightM, 1)} м</text>
            <text x={momentLeft} y={chartBottom + 12} fontSize="8" fill="#94a3b8">0</text>
            <text x={momentRight} y={chartBottom + 12} fontSize="8" textAnchor="end" fill="#94a3b8">N_расч = N_пост ± 0,5·V_k</text>
            <text x={2} y={270} fontSize="8.5" fill="#94a3b8">V_k = Σ S_j (j ≥ k); M_k = Σ S_j·(z_j − z_k) (j &gt; k); N_пост,k = Q·(n − k + 1)</text>
            <text x={2} y={284} fontSize="8.5" fill="#94a3b8">Проверка сечений — СП 63 (ЖБ), СП 15 (кладка), СП 16 (сталь) с усилиями из таблицы</text>
          </svg>
        </div>
      </>
    );
  };

  return (
    <section className="surface-card settings-section" style={{ marginTop: 18 }}>
      {!isBatchScreen && (<>
      <div className="card-title">
        <div>
          <span className="kicker">ПРОВЕРКИ КОНСТРУКТОРА · {activeGroup ? countLabel(groupModules.length, 'МОДУЛЬ', 'МОДУЛЯ', 'МОДУЛЕЙ') : 'СП 20 / 63 / 16 / 22 / 24 / 15 / 2.13130 / 14'}</span>
          <h3>{activeGroup ? activeGroup.title : 'Нагрузки, ЖБ плита/колонна/продавливание, анкеры КМ и геотехника'}</h3>
          <p className="muted-copy">{activeGroup ? activeGroup.detail : 'Поэлементные расчёты со связыванием опорных реакций «сверху вниз», SVG-схемами и пошаговым выводом формул.'}</p>
        </div>
        <ShieldCheck size={19} />
      </div>

      {groupModules.length > 0 && (
        <div className="field-tab-bar" style={{ marginTop: 10 }}>
          {groupModules.map(m => (
            <button key={m} type="button" className={`field-tab-btn ${mod === m ? 'active' : ''}`} onClick={() => setMod(m)}>{DESIGNER_MODULE_LABELS[m]}</button>
          ))}
        </div>
      )}

      <div className="form-grid" style={{ marginTop: 10 }}>
        <label className="form-wide">
          Привязать сохраняемую проверку к элементу проекта (для паспорта элемента)
          <select value={linkedElementId} onChange={e => setLinkedElementId(e.target.value)}>
            <option value="">Без привязки к элементу</option>
            {projectElements.map(el => (
              <option key={el.id} value={el.id}>{el.code} · {el.name}</option>
            ))}
          </select>
        </label>
      </div>

      {supportsLoadLinking && (
        <div className="thermal-search-box" style={{ marginTop: 8, marginBottom: 12 }}>
          <div className="field-inline-head">
            <div>
              <span className="kicker">СВЯЗЬ НАГРУЗОК «СВЕРХУ ВНИЗ» (LOAD LINKING)</span>
              <small className="muted-copy" style={{ display: 'block' }}>
                {transfers.length === 0
                  ? 'Выполните расчёт балки или 2D-рамы выше и нажмите «Передать реакцию», чтобы подхватить N, V, M без ручного переписывания.'
                  : 'Выберите сохранённую опорную реакцию для подстановки в текущий конструктивный узел:'}
              </small>
            </div>
            {transfers.length > 0 && (
              <div className="section-actions">
                <select aria-label="Выбор переданной нагрузки" value={activeTransfer?.id ?? ''} onChange={e => setSelectedTransferId(e.target.value)}>
                  {transfers.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.sourceTitle} ({t.supportLabel}): N={t.axialForceKN} кН, V={t.shearForceKN} кН, M={t.momentKNM} кН·м
                    </option>
                  ))}
                </select>
                <button type="button" className="primary-button compact-button" onClick={applyTransferToActiveModule}>
                  <ArrowDownCircle size={14} /> Подставить N / V / M
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {spExample && (
        <SpExampleCard
          example={spExample}
          onApply={() => applySpExample(spExample.id)}
          actualValues={spExampleActual}
          applied={appliedExampleId === spExample.id}
        />
      )}

      {mod === 'snow-wind-floor' && (
        <>
          <div className="form-grid">
            <CityClimatePicker
              label="Город (СП 20 · снег и ветер)"
              wide
              value={snowWindCityId || undefined}
              options={CITY_CLIMATE_WITH_SNOW_WIND}
              onSelect={city => {
                setSnowWindCityId(city.id);
                if (city.sgKPa !== undefined) setSg(String(city.sgKPa));
                if (city.w0KPa !== undefined) setW0(String(city.w0KPa));
              }}
              placeholder="Например: Москва, Новосибирск, Сочи…"
              hint="Sg и w0 подставлены по СП 20.13330; поля Sg, μ, w0, k(z), c можно править вручную."
            />
            <label>Снег Sg (норматив), кПа<input inputMode="decimal" value={sg} onChange={e => setSg(e.target.value)} /></label>
            <label>Коэффициент формы μ<input inputMode="decimal" value={muSnow} onChange={e => setMuSnow(e.target.value)} /></label>
            <label>Ветер w0 (норматив), кПа<input inputMode="decimal" value={w0} onChange={e => setW0(e.target.value)} /></label>
            <label>Коэф. высоты k(z)<input inputMode="decimal" value={kz} onChange={e => setKz(e.target.value)} /></label>
            <label>Аэродинамический коэф. c<input inputMode="decimal" value={cWind} onChange={e => setCWind(e.target.value)} /></label>
            <label>Толщина плиты, мм<input inputMode="numeric" value={slabT} onChange={e => setSlabT(e.target.value)} /></label>
            <label>Пирог пола (норма), кПа<input inputMode="decimal" value={finishQ} onChange={e => setFinishQ(e.target.value)} /></label>
            <label>Полезная (норма), кПа<input inputMode="decimal" value={liveQ} onChange={e => setLiveQ(e.target.value)} /></label>
            <label>Число этажей<input inputMode="numeric" value={floors} onChange={e => setFloors(e.target.value)} /></label>
            <label>Грузовая площадь, м²<input inputMode="decimal" value={tribArea} onChange={e => setTribArea(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'snow-wind-floor' && effectiveProjId && (
            <div className="section-actions" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="secondary-button compact-button"
                onClick={() => {
                  publishLoadTransfer({
                    projectId: effectiveProjId,
                    sourceModule: 'manual',
                    sourceTitle: `Сбор нагрузок ${floors} эт. (${tribArea} м²)`,
                    supportLabel: 'Грузовая колонна',
                    axialForceKN: Number(computed.res.totalColumnForceKN.toFixed(1)),
                    shearForceKN: 0,
                    momentKNM: 0,
                  });
                  onNotify(`Нагрузка ${computed.res.totalColumnForceKN.toFixed(1)} кН передана в Колонны / Продавливание / Сваи.`);
                }}
              >
                Передать нагрузку {computed.res.totalColumnForceKN.toFixed(0)} кН в Колонну / Фундамент →
              </button>
            </div>
          )}
        </>
      )}

      {mod === 'rc-slab' && (
        <>
        <div className="form-grid">
          <label>Пролёт lx, м<input inputMode="decimal" value={lx} onChange={e => setLx(e.target.value)} /></label>
          <label>Пролёт ly, м<input inputMode="decimal" value={ly} onChange={e => setLy(e.target.value)} /></label>
          <label>Толщина h, мм<input inputMode="numeric" value={sh} onChange={e => setSh(e.target.value)} /></label>
          <label>Привязка a, мм<input inputMode="numeric" value={scov} onChange={e => setScov(e.target.value)} /></label>
          <label>Расчётная нагрузка q, кПа<input inputMode="decimal" value={sq} onChange={e => setSq(e.target.value)} /></label>
          <label>Опирание<select value={sMode} onChange={e => setSMode(e.target.value as 'four-sides' | 'one-way')}><option value="four-sides">По 4 сторонам (контур)</option><option value="one-way">Балочная (2 стороны)</option></select></label>
          <label>Класс бетона<select value={sConc} onChange={e => setSConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>Арматура<select value={sGrade} onChange={e => setSGrade(e.target.value as 'A400' | 'A500C')}><option value="A500C">А500С</option><option value="A400">А400</option></select></label>
        </div>
        {computed.ok && computed.kind === 'rc-slab' && (
          <div className="metric-grid" style={{ marginTop: 12 }}>
            <div className="metric-card">
              <span>Момент трещинообразования</span>
              <b>{fmt(computed.res.crackingMomentKNM, 2)} кН·м/м</b>
              <small>{computed.res.cracked ? 'сечение с трещинами' : 'трещины не образуются'}</small>
            </div>
            <div className="metric-card">
              <span>Ширина раскрытия трещин</span>
              <b>{fmt(computed.res.crackWidthMm, 3)} мм</b>
              <small className={`status-pill ${computed.res.passesCrack ? 'verified' : 'warning'}`}>
                {computed.res.passesCrack ? '≤' : '>'} a_crc,ult = {fmt(computed.res.crackLimitMm, 2)} мм
              </small>
            </div>
            <div className="metric-card">
              <span>Прогиб по кривизне</span>
              <b>{fmt(computed.res.deflectionMm, 1)} мм</b>
              <small className={`status-pill ${computed.res.passesDeflection ? 'verified' : 'warning'}`}>
                {computed.res.passesDeflection ? '≤' : '>'} [f] = {fmt(computed.res.deflectionLimitMm, 1)} мм
              </small>
            </div>
            <div className="metric-card">
              <span>II группа предельных состояний</span>
              <b>{computed.res.passesServiceability ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
              <small>по СП 63.13330 п. 8.2.15–8.2.31</small>
            </div>
          </div>
        )}
        </>
      )}

      {mod === 'rc-column' && (
        <div className="form-grid">
          <label>Сила N, кН<input inputMode="decimal" value={colN} onChange={e => setColN(e.target.value)} /></label>
          <label>Момент M, кН·м<input inputMode="decimal" value={colM} onChange={e => setColM(e.target.value)} /></label>
          <label>Ширина b, мм<input inputMode="numeric" value={colB} onChange={e => setColB(e.target.value)} /></label>
          <label>Высота h, мм<input inputMode="numeric" value={colH} onChange={e => setColH(e.target.value)} /></label>
          <label>Расчётная длина l0, м<input inputMode="decimal" value={colL0} onChange={e => setColL0(e.target.value)} /></label>
          <label>Привязка a, мм<input inputMode="numeric" value={colCov} onChange={e => setColCov(e.target.value)} /></label>
          <label className="form-wide">Принятая сумма арматуры As,tot, мм² (опц.)<input inputMode="decimal" value={colAsProv} onChange={e => setColAsProv(e.target.value)} /></label>
        </div>
      )}

      {mod === 'nm-column' && (
        <>
          <div className="form-grid">
            <label>Ширина сечения b, мм<input inputMode="numeric" value={nmB} onChange={e => setNmB(e.target.value)} /></label>
            <label>Высота в плоскости изгиба h, мм<input inputMode="numeric" value={nmH} onChange={e => setNmH(e.target.value)} /></label>
            <label>Привязка до ц.т. стержней a, мм<input inputMode="numeric" value={nmCov} onChange={e => setNmCov(e.target.value)} /></label>
            <label>Класс бетона<select value={nmConc} onChange={e => setNmConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Арматура<select value={nmGrade} onChange={e => setNmGrade(e.target.value as RebarGradeId)}><option value="A500C">А500С</option><option value="A400">А400</option></select></label>
            <label>Площадь арматуры As, мм²<input inputMode="numeric" value={nmAs} onChange={e => setNmAs(e.target.value)} /></label>
            <label>Площадь арматуры As', мм²<input inputMode="numeric" value={nmAsc} onChange={e => setNmAsc(e.target.value)} /></label>
            <label>Расчётная длина l0, м<input inputMode="decimal" value={nmL0} onChange={e => setNmL0(e.target.value)} /></label>
            <label>Сила N (+сж / −раст), кН<input inputMode="decimal" value={nmN} onChange={e => setNmN(e.target.value)} /></label>
            <label>Момент M, кН·м<input inputMode="decimal" value={nmM} onChange={e => setNmM(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'nm-column' && (() => {
            const c = computed.res;
            const maxM = Math.max(20, ...c.curve.map(p => p.mKNM), c.designMEffectiveKNM) * 1.12;
            const minN = Math.min(-100, c.nMinTensionKN, c.designNEffectiveKN) * 1.12;
            const maxN = Math.max(200, c.nMaxKN, c.designNEffectiveKN) * 1.08;
            const mapX = (m: number) => 42 + (m / maxM) * 265;
            const mapY = (n: number) => 185 - ((n - minN) / (maxN - minN)) * 165;
            const poly = c.curve.map(p => `${mapX(p.mKNM).toFixed(1)},${mapY(p.nKN).toFixed(1)}`).join(' ');
            const yZero = mapY(0);
            return (
              <div className="structural-diagram-card" style={{ marginTop: 12 }}>
                <div className="structural-diagram-bar">
                  <span>N–M кривая несущей способности (η = {c.etaBucklingFactor.toFixed(2)})</span>
                  <span className={`status-pill ${c.passes ? 'verified' : 'warning'}`}>
                    {(c.utilizationRatio * 100).toFixed(0)}% ({c.passes ? 'Внутри кривой' : 'Перегруз'})
                  </span>
                </div>
                <svg viewBox="0 0 330 210" className="structural-svg" style={{ maxHeight: 215 }}>
                  <line x1={42} y1={15} x2={42} y2={190} stroke="#64748b" />
                  <line x1={38} y1={yZero} x2={315} y2={yZero} stroke="#64748b" strokeDasharray="3 3" />
                  <polygon points={`${mapX(0)},${mapY(c.nMinTensionKN)} ${poly} ${mapX(0)},${mapY(c.nMaxKN)}`} fill="rgba(56,189,248,0.14)" stroke="#38bdf8" strokeWidth={2.3} />
                  {transfers.map(tr => (
                    <circle key={tr.id} cx={mapX(Math.abs(tr.momentKNM))} cy={mapY(tr.axialForceKN)} r={3.5} fill="#facc15" />
                  ))}
                  <circle cx={mapX(c.designMEffectiveKNM)} cy={mapY(c.designNEffectiveKN)} r={5.5} fill={c.passes ? '#10b981' : '#ef4444'} stroke="#fff" strokeWidth={1.5} />
                  <text x={312} y={yZero - 4} textAnchor="end" fill="#94a3b8" fontSize="10">M, кН·м</text>
                  <text x={46} y={24} fill="#94a3b8" fontSize="10">N = {c.nMaxKN.toFixed(0)} кН</text>
                  <text x={180} y={204} textAnchor="middle" fill="currentColor" fontSize="10">
                    Точка (N={c.designNEffectiveKN.toFixed(0)} кН; M·η={c.designMEffectiveKNM.toFixed(1)} кН·м) · Допуст. M={c.capacityAtDesignN_KNM.toFixed(1)} кН·м
                  </text>
                </svg>
              </div>
            );
          })()}
        </>
      )}

      {mod === 'cfrp-strengthening' && (
        <>
          <div className="form-grid">
            <label>Схема усиления УВМ (CFRP)
              <select value={cfMode} onChange={e => setCfMode(e.target.value as CfrpStrengtheningMode)}>
                <option value="beam-flexure">Балка / плита — наклеивание снизу (изгиб)</option>
                <option value="beam-shear">Балка — поперечные U-хомуты (срез Q)</option>
                <option value="column-wrap">Колонна — замкнутая обойма (сжатие N)</option>
              </select>
            </label>
            <label>Класс бетона<select value={cfConc} onChange={e => setCfConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Ширина b (1000 для плиты), мм<input inputMode="numeric" value={cfB} onChange={e => setCfB(e.target.value)} /></label>
            <label>Высота сечения h, мм<input inputMode="numeric" value={cfH} onChange={e => setCfH(e.target.value)} /></label>
            <label>Существующая арматура As, мм²<input inputMode="numeric" value={cfAs} onChange={e => setCfAs(e.target.value)} /></label>
            <label>{cfMode === 'beam-flexure' ? 'Требуемый момент M_ed, кН·м' : cfMode === 'beam-shear' ? 'Требуемый срез Q_ed, кН' : 'Требуемая сила N_ed, кН'}<input inputMode="decimal" value={cfDemand} onChange={e => setCfDemand(e.target.value)} /></label>
            <label>Толщина 1 слоя холста, мм<input inputMode="decimal" value={cfThick} onChange={e => setCfThick(e.target.value)} /></label>
            <label>Ширина полосы усиления, мм<input inputMode="numeric" value={cfWidth} onChange={e => setCfWidth(e.target.value)} /></label>
            <label>Модуль углеволокна Ef, МПа<input inputMode="numeric" value={cfEf} onChange={e => setCfEf(e.target.value)} /></label>
            <label>Длина зоны усиления, м<input inputMode="decimal" value={cfLen} onChange={e => setCfLen(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'cfrp-strengthening' && effectiveProjId && (
            <div className="section-actions" style={{ marginTop: 10 }}>
              <button
                type="button"
                className="primary-button compact-button"
                disabled={sendingCfrp}
                onClick={async () => {
                  setSendingCfrp(true);
                  try {
                    const exist = await ptoRepository.listWorkItems(effectiveProjId);
                    const now = new Date().toISOString();
                    const idx = exist.length;
                    const rows: WorkVolumeItem[] = [
                      { id: crypto.randomUUID(), projectId: effectiveProjId, elementId: null, code: `УВМ-${idx + 1}`, name: `Углеродный холст CFRP (слоёв: ${computed.res.selectedLayersCount}, t=${cfThick} мм)`, unitLabel: 'м²', plannedQuantity: Number(computed.res.fabricAreaM2.toFixed(2)), completedQuantity: 0, normativeMaterialQty: Number(computed.res.fabricAreaM2.toFixed(2)), actualMaterialQty: 0, unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: `Усиление ${cfMode}, длина ${cfLen} м`, createdAt: now, updatedAt: now, revision: 1 },
                      { id: crypto.randomUUID(), projectId: effectiveProjId, elementId: null, code: `УВМ-${idx + 2}`, name: 'Двухкомпонентный эпоксидный праймер/клей для CFRP', unitLabel: 'кг', plannedQuantity: Number(computed.res.epoxyAdhesiveKg.toFixed(1)), completedQuantity: 0, normativeMaterialQty: Number(computed.res.epoxyAdhesiveKg.toFixed(1)), actualMaterialQty: 0, unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: 'Ориентир 1.45 кг/м²', createdAt: now, updatedAt: now, revision: 1 },
                    ];
                    await ptoRepository.bulkSaveWorkItems(rows);
                    onNotify(`Холст CFRP (${computed.res.fabricAreaM2.toFixed(2)} м²) и клей (${computed.res.epoxyAdhesiveKg.toFixed(1)} кг) переданы в ВОР.`);
                  } finally { setSendingCfrp(false); }
                }}
              >
                <Save size={14} /> {sendingCfrp ? 'Передача…' : `Передать холст (${computed.res.fabricAreaM2.toFixed(2)} м²) и клей в ВОР`}
              </button>
            </div>
          )}
        </>
      )}

      {mod === 'retaining-dxf' && (
        <>
          <div className="form-grid">
            <label>Общая высота стены H, м<input inputMode="decimal" value={rwdH} onChange={e => setRwdH(e.target.value)} /></label>
            <label>Ширина подошвы B, м<input inputMode="decimal" value={rwdB} onChange={e => setRwdB(e.target.value)} /></label>
            <label>Вылет переднего носка, м (0 = L-стена)<input inputMode="decimal" value={rwdToe} onChange={e => setRwdToe(e.target.value)} /></label>
            <label>Толщина стебля внизу, м<input inputMode="decimal" value={rwdStemT} onChange={e => setRwdStemT(e.target.value)} /></label>
            <label>Толщина подошвы, м<input inputMode="decimal" value={rwdFootT} onChange={e => setRwdFootT(e.target.value)} /></label>
            <label>Угол трения грунта φ, °<input inputMode="decimal" value={rwdPhi} onChange={e => setRwdPhi(e.target.value)} /></label>
            <label>Удельный вес грунта γ, кН/м³<input inputMode="decimal" value={rwdGamma} onChange={e => setRwdGamma(e.target.value)} /></label>
            <label>Расч. сопротивление R_гр, кПа<input inputMode="decimal" value={rwdRgr} onChange={e => setRwdRgr(e.target.value)} /></label>
            <label>Трение по подошве μ<input inputMode="decimal" value={rwdMu} onChange={e => setRwdMu(e.target.value)} /></label>
            <label>Нагрузка на бровке q, кПа<input inputMode="decimal" value={rwdQ} onChange={e => setRwdQ(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'retaining-dxf' && (
            <div className="structural-diagram-card" style={{ marginTop: 12 }}>
              <div className="structural-diagram-bar">
                <span>Армирование: {computed.res.recommendedRebarText}</span>
                <button
                  type="button"
                  className="primary-button compact-button"
                  onClick={() => {
                    const blob = new Blob([computed.res.dxfDrawingText], { type: 'application/dxf;charset=utf-8' });
                    void deliverExportFile(blob, `retaining-wall-H${rwdH}.dxf`, false, 'DXF подпорной стены').then(() => onNotify('DXF-чертёж сечения и арматуры подпорной стены скачан.'));
                  }}
                >
                  <FileText size={14} /> Скачать DXF-чертёж арматуры
                </button>
              </div>
              <svg viewBox="0 0 320 190" className="structural-svg" style={{ maxHeight: 190 }}>
                {(() => {
                  const H = Math.max(0.5, parseNum(rwdH)), B = Math.max(0.5, parseNum(rwdB));
                  const toe = Math.min(B - 0.1, Math.max(0, parseNum(rwdToe)));
                  const tS = Math.max(0.1, parseNum(rwdStemT)), tF = Math.max(0.1, parseNum(rwdFootT));
                  const sc = Math.min(180 / B, 130 / H);
                  const ox = 70, oy = 158;
                  const pts = [
                    [ox, oy],
                    [ox + B * sc, oy],
                    [ox + B * sc, oy - tF * sc],
                    [ox + (toe + tS) * sc, oy - tF * sc],
                    [ox + (toe + tS) * sc, oy - H * sc],
                    [ox + toe * sc, oy - H * sc],
                    [ox + toe * sc, oy - tF * sc],
                    [ox, oy - tF * sc],
                  ].map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
                  return (
                    <>
                      <polygon points={pts} fill="rgba(148,163,184,0.22)" stroke="#38bdf8" strokeWidth={2} />
                      <line x1={ox + (toe + tS - 0.04) * sc} y1={oy - 0.05 * sc} x2={ox + (toe + tS - 0.04) * sc} y2={oy - (H - 0.05) * sc} stroke="#f97316" strokeWidth={2.2} />
                      <line x1={ox + 0.05 * sc} y1={oy - (tF - 0.05) * sc} x2={ox + (B - 0.05) * sc} y2={oy - (tF - 0.05) * sc} stroke="#f97316" strokeWidth={2} />
                      <text x={160} y={180} textAnchor="middle" fill="currentColor" fontSize="10.5">
                        K_опр = {computed.res.overturningSafetyFactor.toFixed(2)} · K_сдв = {computed.res.slidingSafetyFactor.toFixed(2)} · p_max = {computed.res.maxSoilPressureKPa.toFixed(0)} кПа
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>
          )}
        </>
      )}

      {mod === 'slab-punching' && (
        <>
          <div className="form-grid">
            <label>Расположение колонны
              <select value={pchPos} onChange={e => setPchPos(e.target.value as PunchingColumnPosition)}>
                <option value="interior">Внутренняя (замкнутый контур)</option>
                <option value="edge">Краевая (П-образный контур у края)</option>
                <option value="corner">Угловая (Г-образный контур)</option>
              </select>
            </label>
            <label>Класс бетона плиты<select value={pchConc} onChange={e => setPchConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Размер колонны a, мм<input inputMode="numeric" value={pchA} onChange={e => setPchA(e.target.value)} /></label>
            <label>Размер колонны b, мм<input inputMode="numeric" value={pchB} onChange={e => setPchB(e.target.value)} /></label>
            <label>Толщина плиты / фунд. h, мм<input inputMode="numeric" value={pchH} onChange={e => setPchH(e.target.value)} /></label>
            <label>Привязка ц.т. арматуры a_защ, мм<input inputMode="numeric" value={pchCov} onChange={e => setPchCov(e.target.value)} /></label>
            <label>Продавливающая сила F, кН<input inputMode="decimal" value={pchF} onChange={e => setPchF(e.target.value)} /></label>
            <label>Неуравновешенный момент Mx, кН·м<input inputMode="decimal" value={pchMx} onChange={e => setPchMx(e.target.value)} /></label>
            <label>Момент My, кН·м<input inputMode="decimal" value={pchMy} onChange={e => setPchMy(e.target.value)} /></label>
            <label>Вычет проёма в контуре, мм<input inputMode="numeric" value={pchHole} onChange={e => setPchHole(e.target.value)} /></label>
            <label>Площадь попер. арматуры на шаг, мм²<input inputMode="decimal" value={pchStirArea} onChange={e => setPchStirArea(e.target.value)} /></label>
            <label>R_sw поперечной арматуры, МПа<input inputMode="decimal" value={pchRsw} onChange={e => setPchRsw(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'slab-punching' && (
            <div className="structural-diagram-card" style={{ marginTop: 12 }}>
              <div className="structural-diagram-bar">
                <span>Критический расчётный контур продавливания u = {computed.res.perimeterM.toFixed(3)} м (на расстоянии h₀/2 = {(computed.res.effectiveDepthMm / 2).toFixed(0)} мм)</span>
                <span className={`status-pill ${computed.res.exceedsUpperLimit ? 'warning' : 'verified'}`}>
                  {computed.res.exceedsUpperLimit ? 'Превышен 2·F_b,ult' : computed.res.needsShearRebar ? 'Нужно попер. армирование' : 'Достаточно бетона'}
                </span>
              </div>
              <svg viewBox="0 0 320 210" className="structural-svg" style={{ maxHeight: 200 }}>
                {/* Slab zone */}
                <rect x={pchPos === 'interior' ? 20 : 80} y={pchPos === 'corner' ? 50 : 18} width={220} height={160} fill="rgba(56,189,248,0.08)" stroke="#64748b" strokeDasharray="4 4" />
                {/* Critical contour */}
                {pchPos === 'interior' && (
                  <rect x={100} y={55} width={120} height={100} fill="none" stroke="#f97316" strokeWidth={2.5} strokeDasharray="6 4" />
                )}
                {pchPos === 'edge' && (
                  <polyline points="80,55 210,55 210,155 80,155" fill="none" stroke="#f97316" strokeWidth={2.5} strokeDasharray="6 4" />
                )}
                {pchPos === 'corner' && (
                  <polyline points="80,155 210,155 210,50" fill="none" stroke="#f97316" strokeWidth={2.5} strokeDasharray="6 4" />
                )}
                {/* Column */}
                <rect x={pchPos === 'interior' ? 125 : 80} y={pchPos === 'corner' ? 50 : 75} width={70} height={60} fill="#334155" stroke="#38bdf8" strokeWidth={2} />
                <text x={pchPos === 'interior' ? 160 : 115} y={pchPos === 'corner' ? 82 : 108} textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="700">{pchA}×{pchB}</text>
                {Number(pchHole) > 0 && (
                  <rect x={202} y={85} width={28} height={36} fill="rgba(239,68,68,0.28)" stroke="#ef4444" strokeWidth={1.5} />
                )}
                <text x={160} y={196} textAnchor="middle" fill="currentColor" fontSize="10.5">
                  F_b,ult = {computed.res.fbUltKN.toFixed(0)} кН · Загрузка бетона: {computed.res.utilizationConcretePct.toFixed(0)}%
                </text>
              </svg>
            </div>
          )}
        </>
      )}

      {mod === 'anchors-base' && (
        <>
          <div className="section-actions" style={{ marginBottom: 12 }}>
            <button className={`secondary-button compact-button ${ancMode === 'concrete' ? 'active' : ''}`} onClick={() => setAncMode('concrete')}>Бетон · СП 63</button>
            <button className={`secondary-button compact-button ${ancMode === 'masonry' ? 'active' : ''}`} onClick={() => setAncMode('masonry')}>Кладка · СП 15</button>
          </div>
          {ancMode === 'concrete' ? (() => {
            const anchorChecks = ANCHOR_BOLT_SPECS.map(spec => {
              try {
                const res = checkAnchorGroupAndBaseplate({
                  boltClass: spec.id,
                  concreteClass: ancConc,
                  rowsAlongM: Math.round(parseNum(ancRows)),
                  boltsPerRow: Math.round(parseNum(ancPerRow)),
                  spacingAlongMMm: parseNum(ancS1),
                  spacingAcrossMMm: parseNum(ancS2 || '200'),
                  edgeDistC1Mm: parseNum(ancC1),
                  edgeDistC2Mm: parseNum(ancC2),
                  embedmentDepthHefMm: parseNum(ancHef),
                  axialForceKN: parseNum(ancN),
                  momentKNM: parseNum(ancM || '0'),
                  shearForceKN: parseNum(ancV || '0'),
                  crackedConcrete: ancCracked,
                });
                return { spec, res };
              } catch {
                return null;
              }
            }).filter((item): item is { spec: typeof ANCHOR_BOLT_SPECS[number]; res: ReturnType<typeof checkAnchorGroupAndBaseplate> } => item !== null);
            const anchorById = new Map(anchorChecks.map(item => [item.spec.id, item.res] as const));
            const anchorPassing = anchorChecks
              .filter(item => item.res.passes)
              .sort((a, b) => a.spec.stressAreaMm2 - b.spec.stressAreaMm2);
            const anchorOptions = ANCHOR_BOLT_SPECS.map(spec => {
              const res = anchorById.get(spec.id);
              const util = res ? Math.max(res.utilizationSteelTensionPct, res.utilizationConcreteConePct, res.utilizationShearPct, res.utilizationCombinedPct) : Number.NaN;
              return {
                id: spec.id,
                label: `${spec.label} · A=${spec.stressAreaMm2} мм²`,
                details: `R_ba=${spec.rbaMPa} МПа · R_bs=${spec.rbsMPa} МПа`,
                statusLabel: res ? `${res.passes ? 'проходит' : 'не проходит'} · ${Number.isFinite(util) ? util.toFixed(0) : '—'}%` : undefined,
                statusTone: res ? (res.passes ? 'verified' as const : 'warning' as const) : undefined,
              };
            });
            return (
          <>
          <div className="form-grid">
            <AssortmentPicker
              label="Тип и класс анкера / болта (подбор по прочности)"
              wide
              value={ancClass}
              options={anchorOptions}
              onChange={id => setAncClass(id as AnchorBoltClass)}
              searchPlaceholder="Поиск анкера: М24, 09Г2С, хим."
              recommendedLabel={anchorPassing[0] ? `Подобрать минимальный по прочности: ${anchorPassing[0].spec.label}` : undefined}
              onPickRecommended={anchorPassing[0] ? () => setAncClass(anchorPassing[0].spec.id) : undefined}
            />
            <label>Класс бетона<select value={ancConc} onChange={e => setAncConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Рядов болтов (вдоль M)<input inputMode="numeric" value={ancRows} onChange={e => setAncRows(e.target.value)} /></label>
            <label>Болтов в ряду<input inputMode="numeric" value={ancPerRow} onChange={e => setAncPerRow(e.target.value)} /></label>
            <label>Шаг рядов s₁, мм<input inputMode="numeric" value={ancS1} onChange={e => setAncS1(e.target.value)} /></label>
            <label>Шаг поперёк s₂, мм<input inputMode="numeric" value={ancS2} onChange={e => setAncS2(e.target.value)} /></label>
            <label>Краевое c₁, мм<input inputMode="numeric" value={ancC1} onChange={e => setAncC1(e.target.value)} /></label>
            <label>Краевое c₂, мм<input inputMode="numeric" value={ancC2} onChange={e => setAncC2(e.target.value)} /></label>
            <label>Глубина анкеровки h_ef, мм<input inputMode="numeric" value={ancHef} onChange={e => setAncHef(e.target.value)} /></label>
            <label>Осевая N (+сж / −отрыв), кН<input inputMode="decimal" value={ancN} onChange={e => setAncN(e.target.value)} /></label>
            <label>Момент M, кН·м<input inputMode="decimal" value={ancM} onChange={e => setAncM(e.target.value)} /></label>
            <label>Поперечный сдвиг V, кН<input inputMode="decimal" value={ancV} onChange={e => setAncV(e.target.value)} /></label>
            <label className="checkbox-inline"><input type="checkbox" checked={ancCracked} onChange={e => setAncCracked(e.target.checked)} /> Бетон с трещинами в растянутой зоне</label>
          </div>
          </>
            );
          })() : (
          <>
            <div className="form-grid">
              <label>Материал кладки
                <select
                  value={maMat}
                  onChange={e => {
                    const next = e.target.value as MasonryMaterialId;
                    setMaMat(next);
                    setMaR(String(MASONRY_MATERIALS[next].defaultRMPa));
                  }}
                >
                  {(Object.keys(MASONRY_MATERIALS) as MasonryMaterialId[]).map(id => (
                    <option key={id} value={id}>{MASONRY_MATERIALS[id].label}</option>
                  ))}
                </select>
              </label>
              <label>Расчётное сопротивление кладки R, МПа<input inputMode="decimal" value={maR} onChange={e => setMaR(e.target.value)} /></label>
              <label>Тип анкера
                <select value={maKind} onChange={e => setMaKind(e.target.value as MasonryAnchorKind)}>
                  {(Object.keys(MASONRY_ANCHOR_KINDS) as MasonryAnchorKind[]).map(id => (
                    <option key={id} value={id}>{MASONRY_ANCHOR_KINDS[id].label}</option>
                  ))}
                </select>
              </label>
              <label>Класс стали анкера
                <select value={maSteel} onChange={e => setMaSteel(e.target.value as MasonryAnchorSteel)}>
                  {(Object.keys(MASONRY_ANCHOR_STEELS) as MasonryAnchorSteel[]).map(id => (
                    <option key={id} value={id}>{MASONRY_ANCHOR_STEELS[id].label}</option>
                  ))}
                </select>
              </label>
              <label>Диаметр анкера d, мм<input inputMode="decimal" value={maD} onChange={e => setMaD(e.target.value)} /></label>
              <label>Глубина анкеровки h_ef, мм<input inputMode="decimal" value={maHef} onChange={e => setMaHef(e.target.value)} /></label>
              <label>Толщина стены, мм<input inputMode="decimal" value={maWall} onChange={e => setMaWall(e.target.value)} /></label>
              <label>Число анкеров в группе<input inputMode="numeric" value={maCount} onChange={e => setMaCount(e.target.value)} /></label>
              <label>Шаг анкеров s, мм<input inputMode="decimal" value={maStep} onChange={e => setMaStep(e.target.value)} /></label>
              <label>Краевое расстояние c, мм<input inputMode="decimal" value={maEdge} onChange={e => setMaEdge(e.target.value)} /></label>
              <label>Растяжение на узел N, кН<input inputMode="decimal" value={maN} onChange={e => setMaN(e.target.value)} /></label>
              <label>Сдвиг на узел V, кН<input inputMode="decimal" value={maV} onChange={e => setMaV(e.target.value)} /></label>
              <label>Эксцентриситет e, мм<input inputMode="decimal" value={maE} onChange={e => setMaE(e.target.value)} /></label>
              <label>Диаметр шайбы, мм<input inputMode="decimal" value={maWasher} onChange={e => setMaWasher(e.target.value)} /></label>
              <label>Паспорт N_Rk, кН/анкер (если есть)<input inputMode="decimal" value={maRatedN} onChange={e => setMaRatedN(e.target.value)} placeholder="по ETA / сертификату" /></label>
              <label>Паспорт V_Rk, кН/анкер (если есть)<input inputMode="decimal" value={maRatedV} onChange={e => setMaRatedV(e.target.value)} placeholder="по ETA / сертификату" /></label>
            </div>
            <div className="thermal-zone-note" style={{ marginTop: 8 }}>
              {MASONRY_ANCHOR_KINDS[maKind].hint}. Минимальные требования: h_ef ≥ {MASONRY_ANCHOR_KINDS[maKind].minEmbedmentDiameters}·d, c ≥ 1,5·h_ef (и не менее 2·d), s ≥ 3·d.
            </div>
            {computed.ok && computed.kind === 'masonry-anchor' && (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card">
                    <span>Вырыв по конусу кладки</span>
                    <b>{fmt(computed.res.pulloutCapacityKN, 1)} кН</b>
                    <small>на анкер {fmt(computed.res.pulloutCapacityKN / Math.max(1, Math.round(parseNum(maCount))), 1)} кН · сталь {fmt(computed.res.steelTensionCapacityKN, 1)} кН · шайба {fmt(computed.res.bearingCapacityKN, 1)} кН</small>
                  </div>
                  <div className="metric-card">
                    <span>Сдвиг: сталь / кладка</span>
                    <b>{fmt(computed.res.shearCapacityKN, 1)} кН</b>
                    <small>сталь {fmt(computed.res.shearCapacitySteelKN, 1)} кН · кладка {fmt(computed.res.shearCapacityMasonryKN, 1)} кН</small>
                  </div>
                  <div className="metric-card">
                    <span>Усилия на крайний анкер</span>
                    <b>N = {fmt(computed.res.maxTensionPerAnchorKN, 2)} кН</b>
                    <small>V = {fmt(computed.res.maxShearPerAnchorKN, 2)} кН на анкер</small>
                  </div>
                  <div className="metric-card">
                    <span>Минимальные h_ef / c / s</span>
                    <b>{fmt(computed.res.minEmbedmentMm, 0)} / {fmt(computed.res.minEdgeDistanceMm, 0)} / {fmt(computed.res.minSpacingMm, 0)} мм</b>
                    <small className={`status-pill ${computed.res.embedmentPasses && computed.res.edgePasses && computed.res.spacingPasses ? 'verified' : 'warning'}`}>
                      {computed.res.embedmentPasses && computed.res.edgePasses && computed.res.spacingPasses ? 'геометрия соблюдена' : 'геометрия нарушена'}
                    </small>
                  </div>
                </div>
                <div className="info-banner" style={{ marginTop: 10 }}>
                  Использование по худшему условию: <b>{fmt(computed.res.utilization * 100, 0)} %</b> · результат:{' '}
                  <b>{computed.res.passes ? 'АНКЕРОВКА ОБЕСПЕЧЕНА' : 'НЕ ОБЕСПЕЧЕНА'}</b>
                  {computed.res.edgePasses ? '' : ' · краевое расстояние меньше минимального'}
                </div>
              </>
            )}
          </>
          )}
          {computed.ok && computed.kind === 'anchors-base' && (
            <div className="structural-diagram-card" style={{ marginTop: 12 }}>
              <div className="structural-diagram-bar">
                <span>Схема опорной плиты {computed.res.plateWidthMm}×{computed.res.plateHeightMm} мм ({computed.res.totalBolts} болт.)</span>
                <span className={`status-pill ${computed.res.passes ? 'verified' : 'warning'}`}>
                  N–V: {computed.res.utilizationCombinedPct.toFixed(1)}% ({computed.res.passes ? 'Проходит' : 'Перегруз'})
                </span>
              </div>
              <svg viewBox="0 0 300 200" className="structural-svg" style={{ maxHeight: 195 }}>
                {(() => {
                  const sc = Math.min(180 / computed.res.plateWidthMm, 145 / computed.res.plateHeightMm);
                  const pw = computed.res.plateWidthMm * sc;
                  const ph = computed.res.plateHeightMm * sc;
                  const px = (300 - pw) / 2;
                  const py = (180 - ph) / 2;
                  return (
                    <>
                      <rect x={px} y={py} width={pw} height={ph} fill="rgba(56,189,248,0.14)" stroke="#38bdf8" strokeWidth={2} rx={4} />
                      <rect x={px + pw * 0.25} y={py + ph * 0.25} width={pw * 0.5} height={ph * 0.5} fill="none" stroke="#94a3b8" strokeDasharray="3 3" />
                      {computed.res.bolts.map((b, idx) => (
                        <g key={idx}>
                          <circle
                            cx={150 + b.xMm * sc}
                            cy={90 + b.yMm * sc}
                            r={6}
                            fill={b.tensionKN > 1 ? '#ef4444' : '#10b981'}
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                        </g>
                      ))}
                      <text x={150} y={192} textAnchor="middle" fill="currentColor" fontSize="10.5">
                        Красные = растянутые болты ({computed.res.tensionPerOuterBoltKN.toFixed(1)} кН/болт) · Конус = {computed.res.concreteConeCapacityGroupKN.toFixed(0)} кН
                      </text>
                    </>
                  );
                })()}
              </svg>
            </div>
          )}
        </>
      )}

      {mod === 'steel-joints' && (
        <>
          <div className="section-actions" style={{ marginBottom: 12 }}>
            <button className={`secondary-button compact-button ${jointKind === 'bolts' ? 'active' : ''}`} onClick={() => setJointKind('bolts')}>Болты</button>
            <button className={`secondary-button compact-button ${jointKind === 'weld' ? 'active' : ''}`} onClick={() => setJointKind('weld')}>Сварка угловая</button>
            <button className={`secondary-button compact-button ${jointKind === 'base' ? 'active' : ''}`} onClick={() => setJointKind('base')}>База колонны</button>
          </div>
          {jointKind === 'bolts' ? (
            <div className="form-grid">
              <label>Сила N, кН<input inputMode="decimal" value={bN} onChange={e => setBN(e.target.value)} /></label>
              <label>Число болтов<input inputMode="numeric" value={bCnt} onChange={e => setBCnt(e.target.value)} /></label>
              <label>Диаметр болта, мм<input inputMode="numeric" value={bDia} onChange={e => setBDia(e.target.value)} /></label>
              <label>Плоскостей среза<input inputMode="numeric" value={bPlanes} onChange={e => setBPlanes(e.target.value)} /></label>
              <label>Толщина пакета Σt, мм<input inputMode="decimal" value={bThick} onChange={e => setBThick(e.target.value)} /></label>
              <label>Rbs, МПа<input inputMode="decimal" value={bRbs} onChange={e => setBRbs(e.target.value)} /></label>
              <label>Rbp, МПа<input inputMode="decimal" value={bRbp} onChange={e => setBRbp(e.target.value)} /></label>
              <label>Растягивающая сила N_t, кН<input inputMode="decimal" value={bTension} onChange={e => setBTension(e.target.value)} /></label>
              <label>Rbt растяжению болта, МПа<input inputMode="decimal" value={bRbt} onChange={e => setBRbt(e.target.value)} /></label>
            </div>
          ) : jointKind === 'weld' ? (
            <div className="form-grid">
              <label>Сила N, кН<input inputMode="decimal" value={wForce} onChange={e => setWForce(e.target.value)} /></label>
              <label>Катет kf, мм<input inputMode="decimal" value={wKf} onChange={e => setWKf(e.target.value)} /></label>
              <label>Сумм. длина lw, мм<input inputMode="decimal" value={wLen} onChange={e => setWLen(e.target.value)} /></label>
              <label>Rwf шва, МПа<input inputMode="decimal" value={wRwf} onChange={e => setWRwf(e.target.value)} /></label>
              <label>Rwz сплавления, МПа<input inputMode="decimal" value={wRwz} onChange={e => setWRwz(e.target.value)} /></label>
            </div>
          ) : (
            <div className="form-grid">
              <label>Сила N, кН<input inputMode="decimal" value={bpN} onChange={e => setBpN(e.target.value)} /></label>
              <label>Момент M, кН·м<input inputMode="decimal" value={bpM} onChange={e => setBpM(e.target.value)} /></label>
              <label>Ширина плиты B, мм<input inputMode="numeric" value={bpB} onChange={e => setBpB(e.target.value)} /></label>
              <label>Длина плиты L, мм<input inputMode="numeric" value={bpL} onChange={e => setBpL(e.target.value)} /></label>
              <label>Толщина t, мм<input inputMode="numeric" value={bpT} onChange={e => setBpT(e.target.value)} /></label>
              <label>Консоль c, мм<input inputMode="numeric" value={bpC} onChange={e => setBpC(e.target.value)} /></label>
              <label>Rb,loc бетона, МПа<input inputMode="decimal" value={bpRb} onChange={e => setBpRb(e.target.value)} /></label>
              <label>Ry стали плиты, МПа<input inputMode="decimal" value={bpRy} onChange={e => setBpRy(e.target.value)} /></label>
            </div>
          )}
        </>
      )}

      {mod === 'geotech' && (
        <>
          <div className="section-actions" style={{ marginBottom: 12 }}>
            <button className={`secondary-button compact-button ${geoKind === 'settlement' ? 'active' : ''}`} onClick={() => setGeoKind('settlement')}>Осадка грунта</button>
            <button className={`secondary-button compact-button ${geoKind === 'strip' ? 'active' : ''}`} onClick={() => setGeoKind('strip')}>Ленточный фунд.</button>
            <button className={`secondary-button compact-button ${geoKind === 'pile' ? 'active' : ''}`} onClick={() => setGeoKind('pile')}>Свайный ростверк</button>
            <button className={`secondary-button compact-button ${geoKind === 'retaining' ? 'active' : ''}`} onClick={() => setGeoKind('retaining')}>Подпорная стена</button>
          </div>
          {geoKind === 'settlement' ? (
            <div className="form-grid">
              <label>Давление p, кПа<input inputMode="decimal" value={geoP} onChange={e => setGeoP(e.target.value)} /></label>
              <label>Глубина d, м<input inputMode="decimal" value={geoD} onChange={e => setGeoD(e.target.value)} /></label>
              <label>Ширина B, м<input inputMode="decimal" value={geoB} onChange={e => setGeoB(e.target.value)} /></label>
              <label>Длина L, м<input inputMode="decimal" value={geoL} onChange={e => setGeoL(e.target.value)} /></label>
              <label>γ′ выше подошвы, кН/м³<input inputMode="decimal" value={geoAboveGamma} onChange={e => setGeoAboveGamma(e.target.value)} /></label>
              <label>Предельная осадка S_u, мм<input inputMode="decimal" value={geoAllowS} onChange={e => setGeoAllowS(e.target.value)} /></label>
              <label>Слой 1: E1, МПа<input inputMode="decimal" value={e1} onChange={e => setE1(e.target.value)} /></label>
              <label>Слой 1: толщина h1, м<input inputMode="decimal" value={h1} onChange={e => setH1(e.target.value)} /></label>
              <label>Слой 1: γ1, кН/м³<input inputMode="decimal" value={geoG1} onChange={e => setGeoG1(e.target.value)} /></label>
              <label>Слой 1: φ1, град<input inputMode="decimal" value={geoPhi1} onChange={e => setGeoPhi1(e.target.value)} /></label>
              <label>Слой 1: c1, кПа<input inputMode="decimal" value={geoC1} onChange={e => setGeoC1(e.target.value)} /></label>
              <label>Слой 2: E2, МПа<input inputMode="decimal" value={e2} onChange={e => setE2(e.target.value)} /></label>
              <label>Слой 2: толщина h2, м<input inputMode="decimal" value={h2} onChange={e => setH2(e.target.value)} /></label>
              <label>Слой 2: γ2, кН/м³<input inputMode="decimal" value={geoG2} onChange={e => setGeoG2(e.target.value)} /></label>
              <label>Слой 2: φ2, град<input inputMode="decimal" value={geoPhi2} onChange={e => setGeoPhi2(e.target.value)} /></label>
              <label>Слой 2: c2, кПа<input inputMode="decimal" value={geoC2} onChange={e => setGeoC2(e.target.value)} /></label>
              <label>Вид грунта под подошвой (табл. 5.4)
                <select value={geoSoilKind} onChange={e => setGeoSoilKind(e.target.value as SoilKindSp22)}>
                  {(Object.keys(SOIL_KIND_LABELS) as SoilKindSp22[]).map(k => <option key={k} value={k}>{SOIL_KIND_LABELS[k]}</option>)}
                </select>
              </label>
              <label>Показатель текучести I_L<input inputMode="decimal" value={geoLiquidity} onChange={e => setGeoLiquidity(e.target.value)} /></label>
              <label>Конструктивная схема
                <select value={geoRigidity} onChange={e => setGeoRigidity(e.target.value as StructureRigiditySp22)}>
                  {(Object.keys(STRUCTURE_RIGIDITY_LABELS) as StructureRigiditySp22[]).map(r => <option key={r} value={r}>{STRUCTURE_RIGIDITY_LABELS[r]}</option>)}
                </select>
              </label>
              <label>Коэффициент k (для R)
                <select value={geoKappa} onChange={e => setGeoKappa(e.target.value as 'tables' | 'tests')}>
                  <option value="tables">1,1 — характеристики по таблицам</option>
                  <option value="tests">1,0 — по испытаниям</option>
                </select>
              </label>
            </div>
          ) : geoKind === 'strip' ? (
            <div className="form-grid">
              <label>Нагрузка N на 1 п.м., кН/м<input inputMode="decimal" value={stripN} onChange={e => setStripN(e.target.value)} /></label>
              <label>Момент M, кН·м/м<input inputMode="decimal" value={stripM} onChange={e => setStripM(e.target.value)} /></label>
              <label>Толщина стены, м<input inputMode="decimal" value={stripWall} onChange={e => setStripWall(e.target.value)} /></label>
              <label>Ширина ленты b, м<input inputMode="decimal" value={stripB} onChange={e => setStripB(e.target.value)} /></label>
              <label>Высота подошвы h, мм<input inputMode="numeric" value={stripH} onChange={e => setStripH(e.target.value)} /></label>
              <label>Глубина заложения d, м<input inputMode="decimal" value={stripD} onChange={e => setStripD(e.target.value)} /></label>
              <label>Расчёт R<select value={spRMode} onChange={e => setSpRMode(e.target.value as 'manual' | 'sp22')}><option value="manual">Вручную</option><option value="sp22">По формуле (5.7) СП 22</option></select></label>
              {spRMode === 'manual' ? (
                <label>Расч. сопротивление грунта R, кПа<input inputMode="decimal" value={stripR} onChange={e => setStripR(e.target.value)} /></label>
              ) : (
                <>
                  <label>φ_II, град<input inputMode="decimal" value={spRPhi} onChange={e => setSpRPhi(e.target.value)} /></label>
                  <label>c_II, кПа<input inputMode="decimal" value={spRC} onChange={e => setSpRC(e.target.value)} /></label>
                  <label>γ ниже подошвы, кН/м³<input inputMode="decimal" value={spRGamma} onChange={e => setSpRGamma(e.target.value)} /></label>
                  <label>γ′ выше подошвы, кН/м³<input inputMode="decimal" value={spRGammaAbove} onChange={e => setSpRGammaAbove(e.target.value)} /></label>
                  <label>Толщина слоя в Z_R, м<input inputMode="decimal" value={spRThickness} onChange={e => setSpRThickness(e.target.value)} /></label>
                  <label>Вид грунта (табл. 5.4)<select value={spRKind} onChange={e => setSpRKind(e.target.value as SoilKindSp22)}>{(Object.keys(SOIL_KIND_LABELS) as SoilKindSp22[]).map(k => <option key={k} value={k}>{SOIL_KIND_LABELS[k]}</option>)}</select></label>
                  <label>Показатель текучести I_L<input inputMode="decimal" value={spRLiquidity} onChange={e => setSpRLiquidity(e.target.value)} /></label>
                  <label>Схема здания<select value={spRRigidity} onChange={e => setSpRRigidity(e.target.value as StructureRigiditySp22)}>{(Object.keys(STRUCTURE_RIGIDITY_LABELS) as StructureRigiditySp22[]).map(r => <option key={r} value={r}>{STRUCTURE_RIGIDITY_LABELS[r]}</option>)}</select></label>
                  <label>Коэффициент k<select value={spRKappa} onChange={e => setSpRKappa(e.target.value as 'tables' | 'tests')}><option value="tables">1,1 — по таблицам</option><option value="tests">1,0 — по испытаниям</option></select></label>
                </>
              )}
            </div>
          ) : geoKind === 'pile' ? (
            <div className="form-grid">
              <label>Сторона сваи, мм<input inputMode="numeric" value={pileSide} onChange={e => setPileSide(e.target.value)} /></label>
              <label>Длина L, м<input inputMode="decimal" value={pileLen} onChange={e => setPileLen(e.target.value)} /></label>
              <label>Под остриём R, кПа<input inputMode="decimal" value={pileR} onChange={e => setPileR(e.target.value)} /></label>
              <label>По боковой f, кПа<input inputMode="decimal" value={pileF} onChange={e => setPileF(e.target.value)} /></label>
              <label>Свай в кусте<input inputMode="numeric" value={pileCnt} onChange={e => setPileCnt(e.target.value)} /></label>
              <label>Сила N, кН<input inputMode="decimal" value={pileN} onChange={e => setPileN(e.target.value)} /></label>
              <label>Момент M, кН·м<input inputMode="decimal" value={pileM} onChange={e => setPileM(e.target.value)} /></label>
              <label>Отступ x_max, м<input inputMode="decimal" value={pileX} onChange={e => setPileX(e.target.value)} /></label>
              <label>Сумма Σx², м²<input inputMode="decimal" value={pileSumX2} onChange={e => setPileSumX2(e.target.value)} /></label>
            </div>
          ) : (
            <div className="form-grid">
              <label>Высота H, м<input inputMode="decimal" value={rwH} onChange={e => setRwH(e.target.value)} /></label>
              <label>Ширина подошвы B, м<input inputMode="decimal" value={rwB} onChange={e => setRwB(e.target.value)} /></label>
              <label>Вес стены G, кН/м<input inputMode="decimal" value={rwG} onChange={e => setRwG(e.target.value)} /></label>
              <label>Угол трения φ, °<input inputMode="decimal" value={rwPhi} onChange={e => setRwPhi(e.target.value)} /></label>
              <label>Плотность грунта, кН/м³<input inputMode="decimal" value={rwGamma} onChange={e => setRwGamma(e.target.value)} /></label>
              <label>Нагрузка на бровке q, кПа<input inputMode="decimal" value={rwQ} onChange={e => setRwQ(e.target.value)} /></label>
              <label>Трение по подошве μ<input inputMode="decimal" value={rwMu} onChange={e => setRwMu(e.target.value)} /></label>
            </div>
          )}
        </>
      )}

      {mod === 'geotech' && geoKind === 'settlement' && computed.ok && computed.kind === 'settlement' && (
        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Осадка S (послойное суммирование)</span>
            <b>{fmt(computed.res.settlementMm, 1)} мм</b>
            <small>{computed.res.settlementPasses ? '≤' : '>'} S_u = {fmt(computed.res.allowableSettlementMm, 1)} мм · H_c = {fmt(computed.res.compressibleDepthM, 2)} м</small>
          </div>
          {computed.res.designResistanceR !== null && (
            <div className="metric-card">
              <span>Расчётное сопротивление R (ф. 5.7 СП 22)</span>
              <b>{fmt(computed.res.designResistanceR, 1)} кПа</b>
              <small>p = {fmt(parseNum(geoP), 1)} кПа {computed.res.resistancePasses ? '≤' : '>'} R · σ_zg,0 = {fmt(computed.res.sigmaZg0KPa, 1)} кПа</small>
            </div>
          )}
          <div className="metric-card">
            <span>II группа предельных состояний</span>
            <b>{computed.res.passes ? 'В НОРМЕ' : 'НЕ ПРОХОДИТ'}</b>
            <small>S ≤ S_u{computed.res.designResistanceR !== null ? ' · p ≤ R' : ' · R не рассчитано'}</small>
          </div>
        </div>
      )}

      {mod === 'timber-sp64' && (
        <>
          <div className="form-grid">
            <label>Материал / сорт<select value={timGrade} onChange={e => setTimGrade(e.target.value as TimberGradeId)}>{Object.entries(TIMBER_GRADE_PARAMS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
            <label>Ширина b, мм<input inputMode="numeric" value={timB} onChange={e => setTimB(e.target.value)} /></label>
            <label>Высота h, мм<input inputMode="numeric" value={timH} onChange={e => setTimH(e.target.value)} /></label>
            <label>Пролёт балки L, м<input inputMode="decimal" value={timL} onChange={e => setTimL(e.target.value)} /></label>
            <label>Нагрузка q (изгиб), кН/м<input inputMode="decimal" value={timQ} onChange={e => setTimQ(e.target.value)} /></label>
            <label>Сжатие N (стойка), кН<input inputMode="decimal" value={timN} onChange={e => setTimN(e.target.value)} /></label>
            <label>Расч. длина стойки l0, м<input inputMode="decimal" value={timLef} onChange={e => setTimLef(e.target.value)} /></label>
            <label>Раскрепление сжатого пояса l_p, м<input inputMode="decimal" value={timBracing} onChange={e => setTimBracing(e.target.value)} placeholder="весь пролёт" /></label>
            <label>Площадка опирания l_оп, мм<input inputMode="decimal" value={timSupport} onChange={e => setTimSupport(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'timber-sp64' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              Изгиб {fmt(computed.res.bendingRatio * 100, 0)} % · скалывание {fmt(computed.res.shearRatio * 100, 0)} % · смятие поперёк волокон {fmt(computed.res.bearingRatio * 100, 0)} % · плоская форма φ_м = {fmt(computed.res.lateralPhi, 3)} ({fmt(computed.res.lateralRatio * 100, 0)} %) · {computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}
            </div>
          )}
        </>
      )}

      {mod === 'piles-sp24' && (
        <>
          <div className="form-grid">
            <label>Сечение сваи b, мм<input inputMode="numeric" value={pfSide} onChange={e => setPfSide(e.target.value)} /></label>
            <label>Длина сваи l, м<input inputMode="decimal" value={pfLen} onChange={e => setPfLen(e.target.value)} /></label>
            <label>Сопротивление под остриём R, кПа<input inputMode="decimal" value={pfR} onChange={e => setPfR(e.target.value)} /></label>
            <label>Трение по боковой поверхности f, кПа<input inputMode="decimal" value={pfF} onChange={e => setPfF(e.target.value)} /></label>
            <label>γ_k (надёжность по грунту)<input inputMode="decimal" value={pfGammaK} onChange={e => setPfGammaK(e.target.value)} /></label>
            <label>Число свай n<input inputMode="numeric" value={pfCount} onChange={e => setPfCount(e.target.value)} /></label>
            <label>Свай по X<input inputMode="numeric" value={pfNx} onChange={e => setPfNx(e.target.value)} /></label>
            <label>Свай по Y<input inputMode="numeric" value={pfNy} onChange={e => setPfNy(e.target.value)} /></label>
            <label>Шаг по X s_x, м<input inputMode="decimal" value={pfSx} onChange={e => setPfSx(e.target.value)} /></label>
            <label>Шаг по Y s_y, м<input inputMode="decimal" value={pfSy} onChange={e => setPfSy(e.target.value)} /></label>
            <label>Вертикальная нагрузка N, кН<input inputMode="decimal" value={pfN} onChange={e => setPfN(e.target.value)} /></label>
            <label>Момент M, кН·м<input inputMode="decimal" value={pfM} onChange={e => setPfM(e.target.value)} /></label>
            <label>Отступ x_max, м<input inputMode="decimal" value={pfX} onChange={e => setPfX(e.target.value)} /></label>
            <label>Σx², м²<input inputMode="decimal" value={pfSumX2} onChange={e => setPfSumX2(e.target.value)} /></label>
            <label>Модуль деформации грунта E, МПа<input inputMode="decimal" value={pfE} onChange={e => setPfE(e.target.value)} /></label>
            <label>Коэффициент Пуассона ν<input inputMode="decimal" value={pfNu} onChange={e => setPfNu(e.target.value)} /></label>
            <label>Модуль бетона сваи E_b, МПа<input inputMode="decimal" value={pfEb} onChange={e => setPfEb(e.target.value)} /></label>
            <label>Предельная осадка s_u, мм<input inputMode="decimal" value={pfSlim} onChange={e => setPfSlim(e.target.value)} /></label>
            <label>Горизонтальная сила H, кН<input inputMode="decimal" value={pfH} onChange={e => setPfH(e.target.value)} /></label>
            <label>Коэффициент k, кН/м⁴<input inputMode="decimal" value={pfK} onChange={e => setPfK(e.target.value)} /></label>
            <label>Предел горизонтали u_доп, мм<input inputMode="decimal" value={pfUlim} onChange={e => setPfUlim(e.target.value)} /></label>
            <label>Отрицательное трение: l_neg, м<input inputMode="decimal" value={pfNegL} onChange={e => setPfNegL(e.target.value)} /></label>
            <label>Отрицательное трение f_neg, кПа<input inputMode="decimal" value={pfNegF} onChange={e => setPfNegF(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'piles-sp24' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Несущая способность сваи</span><b>N_max = {fmt(computed.res.maxPileLoadKN, 1)} / {fmt(computed.res.allowPileKN, 1)} кН</b><small>Использование {fmt(computed.res.capacityUtilization * 100, 0)} %</small></div>
              <div className="metric-card"><span>Осадка одиночной / группы</span><b>{fmt(computed.res.singleSettlementMm, 1)} / {fmt(computed.res.groupSettlementMm, 1)} мм</b><small>предел {fmt(computed.res.allowableSettlementMm, 0)} мм · {computed.res.settlementPasses ? 'в норме' : 'превышена'}</small></div>
              <div className="metric-card"><span>Горизонтальное перемещение</span><b>{fmt(computed.res.horizontalDisplacementMm, 2)} мм</b><small>предел {fmt(computed.res.horizontalAllowanceMm, 1)} мм · α = {fmt(computed.res.horizontalAlphaPerM, 3)} 1/м</small></div>
              <div className="metric-card"><span>Отрицательное трение</span><b>F_neg = {fmt(computed.res.negativeFrictionKN, 1)} кН</b><small>N_расч = {fmt(computed.res.designPileLoadWithDowndragKN, 1)} кН · {computed.res.downdragPasses ? 'в норме' : 'превышение'}</small></div>
            </div>
          )}
        </>
      )}

      {mod === 'advanced-mech' && (
        <>
          <div className="thermal-zone-note" style={{ marginBottom: 10 }}>
            <b>Отдельные проверяемые модули нелинейности и динамики:</b> изолированы от линейно-упругого ядра МКЭ (для исключения смешения гипотез и упрощения ручной проверки).
          </div>
          <div className="section-actions" style={{ marginBottom: 10 }}>
            <button className={advKind === 'p-delta' ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => setAdvKind('p-delta')}>Геометрическая нелинейность (P-Δ)</button>
            <button className={advKind === 'plastic' ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => setAdvKind('plastic')}>Физическая нелинейность (M_pl)</button>
            <button className={advKind === 'wind-dyn' ? 'primary-button compact-button' : 'secondary-button compact-button'} onClick={() => setAdvKind('wind-dyn')}>Динамика и пульсация ветра (СП 20)</button>
          </div>
          {advKind === 'p-delta' ? (
            <div className="form-grid">
              <label>Схема стойки<select value={pdScheme} onChange={e => setPdScheme(e.target.value as 'cantilever' | 'pinned-pinned')}><option value="cantilever">Консоль (l_ef = 2L)</option><option value="pinned-pinned">Шарнирная стойка (l_ef = L)</option></select></label>
              <label>Высота стойки L, м<input inputMode="decimal" value={pdH} onChange={e => setPdH(e.target.value)} /></label>
              <label>Модуль E, МПа<input inputMode="decimal" value={pdE} onChange={e => setPdE(e.target.value)} /></label>
              <label>Момент инерции I, см⁴<input inputMode="decimal" value={pdI} onChange={e => setPdI(e.target.value)} /></label>
              <label>Сжимающая сила N, кН<input inputMode="decimal" value={pdN} onChange={e => setPdN(e.target.value)} /></label>
              <label>Поперечная q, кН/м<input inputMode="decimal" value={pdQ} onChange={e => setPdQ(e.target.value)} /></label>
              <label>Гориз. сила H (верх/середина), кН<input inputMode="decimal" value={pdTopH} onChange={e => setPdTopH(e.target.value)} /></label>
            </div>
          ) : advKind === 'plastic' ? (
            <div className="form-grid">
              <label>Опирание балки<select value={plSup} onChange={e => setPlSup(e.target.value as 'pinned-pinned' | 'fixed-fixed' | 'cantilever')}><option value="fixed-fixed">Двусторонняя заделка (перераспределение)</option><option value="pinned-pinned">Шарнирная на двух опорах</option><option value="cantilever">Консоль</option></select></label>
              <label>Пролёт L, м<input inputMode="decimal" value={plL} onChange={e => setPlL(e.target.value)} /></label>
              <label>Нагрузка q, кН/м<input inputMode="decimal" value={plQ} onChange={e => setPlQ(e.target.value)} /></label>
              <label>Модуль E, МПа<input inputMode="decimal" value={plE} onChange={e => setPlE(e.target.value)} /></label>
              <label>Момент инерции I, см⁴<input inputMode="decimal" value={plI} onChange={e => setPlI(e.target.value)} /></label>
              <label>Упругий момент W_el, см³<input inputMode="decimal" value={plWel} onChange={e => setPlWel(e.target.value)} /></label>
              <label>Пластический W_pl, см³<input inputMode="decimal" value={plWpl} onChange={e => setPlWpl(e.target.value)} /></label>
              <label>Предел текучести Ry, МПа<input inputMode="decimal" value={plRy} onChange={e => setPlRy(e.target.value)} /></label>
            </div>
          ) : (
            <div className="form-grid">
              <label>Высота здания H, м<input inputMode="decimal" value={wdH} onChange={e => setWdH(e.target.value)} /></label>
              <label>Ширина наветр. грани B, м<input inputMode="decimal" value={wdB} onChange={e => setWdB(e.target.value)} /></label>
              <label>Модуль упругости E, МПа<input inputMode="decimal" value={wdE} onChange={e => setWdE(e.target.value)} /></label>
              <label>Жёсткость (I здания), м⁴<input inputMode="decimal" value={wdI} onChange={e => setWdI(e.target.value)} /></label>
              <label>Погонная масса m, т/м<input inputMode="decimal" value={wdMass} onChange={e => setWdMass(e.target.value)} /></label>
              <label>Масса на верху, т<input inputMode="decimal" value={wdTopMass} onChange={e => setWdTopMass(e.target.value)} /></label>
              <label>Ветровой район w0, кПа<input inputMode="decimal" value={wdW0} onChange={e => setWdW0(e.target.value)} /></label>
              <label>Тип местности<select value={wdTerr} onChange={e => setWdTerr(e.target.value as 'A' | 'B' | 'C')}><option value="A">А — открытое побережье/степь</option><option value="B">В — городская застройка</option><option value="C">С — плотные высотные кварталы</option></select></label>
            </div>
          )}
        </>
      )}

      {mod === 'rc-shear-crack' && (
        <div className="form-grid">
          <label>Поперечная сила Q, кН<input inputMode="decimal" value={nscQ} onChange={e => setNscQ(e.target.value)} /></label>
          <label>Нормативный момент M_ser, кН·м<input inputMode="decimal" value={nscM} onChange={e => setNscM(e.target.value)} /></label>
          <label>Ширина сечения b, мм<input inputMode="decimal" value={nscB} onChange={e => setNscB(e.target.value)} /></label>
          <label>Высота сечения h, мм<input inputMode="decimal" value={nscH} onChange={e => setNscH(e.target.value)} /></label>
          <label>Привязка арматуры a, мм<input inputMode="decimal" value={nscCov} onChange={e => setNscCov(e.target.value)} /></label>
          <label>Класс бетона<select value={nscClass} onChange={e => setNscClass(e.target.value as ConcreteClassId)}><option value="B15">B15</option><option value="B20">B20</option><option value="B25">B25</option><option value="B30">B30</option><option value="B35">B35</option><option value="B40">B40</option></select></label>
          <label>Диаметр хомутов d_sw, мм<input inputMode="decimal" value={nscStirDia} onChange={e => setNscStirDia(e.target.value)} /></label>
          <label>Число ветвей хомутов n<input inputMode="decimal" value={nscStirLegs} onChange={e => setNscStirLegs(e.target.value)} /></label>
          <label>Шаг хомутов s, мм<input inputMode="decimal" value={nscStirStep} onChange={e => setNscStirStep(e.target.value)} /></label>
          <label>Площадь растянутой арматуры As, мм²<input inputMode="decimal" value={nscMainAs} onChange={e => setNscMainAs(e.target.value)} /></label>
          <label>Диаметр продольной арматуры, мм<input inputMode="decimal" value={nscMainDia} onChange={e => setNscMainDia(e.target.value)} /></label>
          <label>Предел раскрытия трещин a_crc,ult, мм<input inputMode="decimal" value={nscCrackLim} onChange={e => setNscCrackLim(e.target.value)} /></label>
          <label>R_sw поперечной арматуры, МПа<input inputMode="decimal" value={nscRsw} onChange={e => setNscRsw(e.target.value)} /></label>
          <label>Отгибы A_s,inc, мм²<input inputMode="decimal" value={nscBentAs} onChange={e => setNscBentAs(e.target.value)} /></label>
          <label>Угол отгибов α, °<input inputMode="decimal" value={nscBentAngle} onChange={e => setNscBentAngle(e.target.value)} /></label>
        </div>
      )}

      {mod === 'rc-adopted-rebar' && (
        <>
          <div className="form-grid">
            <label>Вид элемента
              <select value={rabKind} onChange={e => setRabKind(e.target.value as 'beam' | 'slab' | 'column')}>
                <option value="beam">Балка (изгиб)</option>
                <option value="slab">Плита (изгиб, 1 м)</option>
                <option value="column">Колонна (внецентренное сжатие)</option>
              </select>
            </label>
            <label>Класс бетона<select value={rabConc} onChange={e => setRabConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Класс арматуры<select value={rabGrade} onChange={e => setRabGrade(e.target.value as RebarGradeId)}><option value="A240">A240</option><option value="A400">A400</option><option value="A500C">A500C</option></select></label>
            <label>Ширина b, мм<input inputMode="numeric" value={rabB} onChange={e => setRabB(e.target.value)} /></label>
            <label>Высота h, мм<input inputMode="numeric" value={rabH} onChange={e => setRabH(e.target.value)} /></label>
            <label>Привязка a, мм<input inputMode="numeric" value={rabCov} onChange={e => setRabCov(e.target.value)} /></label>
            <label>Принятая As, мм²<input inputMode="decimal" value={rabAs} onChange={e => setRabAs(e.target.value)} /></label>
            <label>Принятая As′, мм² (сжатая)<input inputMode="decimal" value={rabAsc} onChange={e => setRabAsc(e.target.value)} placeholder="0 или = As для колонны" /></label>
            <label>Момент M, кН·м<input inputMode="decimal" value={rabM} onChange={e => setRabM(e.target.value)} /></label>
            {rabKind === 'column' && (
              <>
                <label>Продольная сила N, кН<input inputMode="decimal" value={rabN} onChange={e => setRabN(e.target.value)} /></label>
                <label>Расчётная длина l₀, м<input inputMode="decimal" value={rabL0} onChange={e => setRabL0(e.target.value)} /></label>
              </>
            )}
          </div>
          {computed.ok && computed.kind === 'rc-adopted-rebar' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              Принято As = {fmt(computed.res.providedAreaMm2, 0)} мм² (μ = {fmt(computed.res.rebarPercent, 3)} %): M_ult = <b>{fmt(computed.res.ultimateMomentKNM, 1)} кН·м</b> против M = {fmt(computed.res.designMomentKNM, 1)} кН·м · использование <b>{fmt(computed.res.utilization * 100, 0)} %</b> · {computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}
            </div>
          )}
        </>
      )}

      {mod === 'rc-slab-transverse' && (
        <>
          <div className="form-grid">
            <label>Поперечная сила Q, кН/м<input inputMode="decimal" value={sltQ} onChange={e => setSltQ(e.target.value)} /></label>
            <label>Толщина плиты h, мм<input inputMode="numeric" value={sltH} onChange={e => setSltH(e.target.value)} /></label>
            <label>Привязка арматуры a, мм<input inputMode="numeric" value={sltCov} onChange={e => setSltCov(e.target.value)} /></label>
            <label>Класс бетона<select value={sltConc} onChange={e => setSltConc(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
            <label>Диаметр хомутов (если есть), мм<input inputMode="decimal" value={sltDia} onChange={e => setSltDia(e.target.value)} placeholder="не заданы" /></label>
            <label>Ветвей поперечной арматуры<input inputMode="numeric" value={sltLegs} onChange={e => setSltLegs(e.target.value)} /></label>
            <label>Шаг хомутов, мм<input inputMode="decimal" value={sltSpacing} onChange={e => setSltSpacing(e.target.value)} placeholder="не задан" /></label>
            <label>R_sw, МПа<input inputMode="decimal" value={sltRsw} onChange={e => setSltRsw(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'rc-slab-transverse' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              Q_b бетона = <b>{fmt(computed.res.concreteCapacityKNPerM, 1)} кН/м</b> · Q_ult = {fmt(computed.res.totalShearCapacityKNPerM, 1)} кН/м ·{' '}
              {computed.res.transverseRequired
                ? (computed.res.shearPasses ? `требуется поперечная арматура q_sw = ${fmt(computed.res.requiredQswKNPerM, 1)} кН/м, шаг ≤ ${computed.res.recommendedStirrupSpacingMm} мм` : 'ПЕРЕГРУЗ — увеличьте толщину плиты или поперечную арматуру')
                : 'поперечная арматура не требуется'}
            </div>
          )}
        </>
      )}

      {mod === 'steel-web-panel' && (
        <>
          <div className="form-grid">
            <label>Высота сечения h, мм<input inputMode="decimal" value={swpH} onChange={e => setSwpH(e.target.value)} /></label>
            <label>Толщина стенки t_w, мм<input inputMode="decimal" value={swpTw} onChange={e => setSwpTw(e.target.value)} /></label>
            <label>Ширина полки b_f, мм<input inputMode="decimal" value={swpBf} onChange={e => setSwpBf(e.target.value)} /></label>
            <label>Толщина полки t_f, мм<input inputMode="decimal" value={swpTf} onChange={e => setSwpTf(e.target.value)} /></label>
            <label>Расчётное сопротивление Ry, МПа<input inputMode="decimal" value={swpRy} onChange={e => setSwpRy(e.target.value)} /></label>
            <label>Момент в отсеке M, кН·м<input inputMode="decimal" value={swpM} onChange={e => setSwpM(e.target.value)} /></label>
            <label>Поперечная сила в отсеке Q, кН<input inputMode="decimal" value={swpQ} onChange={e => setSwpQ(e.target.value)} /></label>
            <label>Шаг поперечных рёбер a, мм<input inputMode="numeric" value={swpA} onChange={e => setSwpA(e.target.value)} /></label>
            <label>Поясные швы
              <select value={swpWeld} onChange={e => setSwpWeld(e.target.value as SteelWeldSeamType)}>
                {(Object.keys(STEEL_WELD_SEAM_LABELS) as SteelWeldSeamType[]).map(id => (
                  <option key={id} value={id}>{STEEL_WELD_SEAM_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <label>Условия работы пояса (β)
              <select value={swpSupport} onChange={e => setSwpSupport(e.target.value as SteelWebPanelFlangeSupport)}>
                {(Object.keys(STEEL_WEB_PANEL_SUPPORT_LABELS) as SteelWebPanelFlangeSupport[]).map(id => (
                  <option key={id} value={id}>{STEEL_WEB_PANEL_SUPPORT_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <label>Сосредоточенная сила F, кН<input inputMode="decimal" value={swpF} onChange={e => setSwpF(e.target.value)} /></label>
            <label>Длина распределения l_ef, мм<input inputMode="decimal" value={swpLef} onChange={e => setSwpLef(e.target.value)} placeholder="если F > 0" /></label>
          </div>
          {computed.ok && computed.kind === 'steel-web-panel' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              λ̄_w = {fmt(computed.res.webSlenderness, 2)} · σ/σ_cr = {fmt(computed.res.sigmaMPa, 1)}/{fmt(computed.res.sigmaCrMPa, 1)} МПа · τ/τ_cr = {fmt(computed.res.tauMPa, 1)}/{fmt(computed.res.tauCrMPa, 1)} МПа · использование <b>{fmt(computed.res.utilization * 100, 0)} %</b> · {computed.res.checkRequired ? (computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ') : 'проверка по п. 8.5.1 не требуется'}
            </div>
          )}
        </>
      )}

      {mod === 'steel-friction' && (
        <>
          <div className="form-grid">
            <label>Класс болтов<select value={frClass} onChange={e => { const next = e.target.value as FrictionBoltClass; setFrClass(next); setFrRbt(String(FRICTION_BOLT_CLASSES[next].rbtDefaultMPa)); }}>{(Object.keys(FRICTION_BOLT_CLASSES) as FrictionBoltClass[]).map(c => <option key={c} value={c}>{FRICTION_BOLT_CLASSES[c].label}</option>)}</select></label>
            <label>Диаметр болта, мм<input inputMode="numeric" value={frDia} onChange={e => setFrDia(e.target.value)} /></label>
            <label>Число болтов<input inputMode="numeric" value={frCount} onChange={e => setFrCount(e.target.value)} /></label>
            <label>Плоскостей трения<input inputMode="numeric" value={frPlanes} onChange={e => setFrPlanes(e.target.value)} /></label>
            <label>Сдвигающая сила N, кН<input inputMode="decimal" value={frN} onChange={e => setFrN(e.target.value)} /></label>
            <label>Обработка поверхностей
              <select value={frSurface} onChange={e => setFrSurface(e.target.value as FrictionSurfaceKind)}>
                {(Object.keys(FRICTION_SURFACES) as FrictionSurfaceKind[]).map(s => (
                  <option key={s} value={s}>{FRICTION_SURFACES[s].label} (μ = {FRICTION_SURFACES[s].mu})</option>
                ))}
              </select>
            </label>
            <label>Нагрузка
              <select value={frLoading} onChange={e => setFrLoading(e.target.value as 'static' | 'dynamic')}>
                <option value="static">Статическая</option>
                <option value="dynamic">Динамическая / подвижная</option>
              </select>
            </label>
            <label>R_bt болта, МПа<input inputMode="decimal" value={frRbt} onChange={e => setFrRbt(e.target.value)} /></label>
            <label>Растяжение на болт N_t, кН<input inputMode="decimal" value={frTension} onChange={e => setFrTension(e.target.value)} /></label>
          </div>
          {computed.ok && computed.kind === 'steel-friction' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              Q_bh = {fmt(computed.res.qbhPerPlaneKN, 2)} кН на плоскость · γ_b = {fmt(computed.res.gammaB, 2)} · N_cap = <b>{fmt(computed.res.totalCapacityKN, 1)} кН</b> · использование {fmt(computed.res.utilization * 100, 0)} % · {computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}
            </div>
          )}
        </>
      )}

      {mod === 'steel-buckling' && (() => {
        const N = parseNum(nsbN), lef = parseNum(nsbLef), ry = parseNum(nsbRy);
        const checks = ALL_STEEL_PROFILES_CATALOG.map(profile => {
          try {
            const res = checkSteelColumnBuckling({
              axialForceKN: N, effectiveLengthM: lef, areaCm2: profile.areaCm2,
              inertiaMinCm4: profileMinInertiaCm4(profile), ryMPa: ry, curve: nsbCurve,
            });
            return { profile, res };
          } catch {
            return null;
          }
        }).filter((item): item is { profile: typeof ALL_STEEL_PROFILES_CATALOG[number]; res: ReturnType<typeof checkSteelColumnBuckling> } => item !== null);
        const checkById = new Map(checks.map(item => [item.profile.id, item.res] as const));
        const passing = checks.filter(item => item.res.passes).sort((a, b) => a.profile.massKgPerM - b.profile.massKgPerM);
        const options = ALL_STEEL_PROFILES_CATALOG.map(profile => {
          const res = checkById.get(profile.id);
          return {
            id: profile.id,
            label: `${profile.name} · A=${fmt(profile.areaCm2, 1)} см² · i_min=${fmt(Math.sqrt(profileMinInertiaCm4(profile) / profile.areaCm2), 2)} см`,
            details: `I_min=${fmt(profileMinInertiaCm4(profile), 1)} см⁴ · ${fmt(profile.massKgPerM, 2)} кг/м`,
            statusLabel: res ? `${res.passes ? 'проходит' : 'не проходит'} · ${(res.utilization * 100).toFixed(0)}%` : undefined,
            statusTone: res ? (res.passes ? 'verified' as const : 'warning' as const) : undefined,
          };
        });
        return (
        <div className="form-grid">
          <AssortmentPicker
            label="Профиль колонны из сортамента (подбор по устойчивости)"
            wide
            value={nsbProfileId}
            options={options}
            onChange={id => {
              const profile = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === id);
              if (!profile) return;
              setNsbProfileId(id);
              setNsbA(String(profile.areaCm2));
              setNsbImin(String(profileMinInertiaCm4(profile)));
            }}
            searchPlaceholder="Поиск марки: 30К1, 40Б2, труба 200…"
            recommendedLabel={passing[0] ? `Подобрать минимальный по устойчивости: ${passing[0].profile.name}` : undefined}
            onPickRecommended={passing[0] ? () => {
              setNsbProfileId(passing[0].profile.id);
              setNsbA(String(passing[0].profile.areaCm2));
              setNsbImin(String(profileMinInertiaCm4(passing[0].profile)));
            } : undefined}
          />
          <label>Продольная сила N, кН<input inputMode="decimal" value={nsbN} onChange={e => setNsbN(e.target.value)} /></label>
          <label>Расчётная длина l_ef, м<input inputMode="decimal" value={nsbLef} onChange={e => setNsbLef(e.target.value)} /></label>
          <label>Площадь сечения A, см²<input inputMode="decimal" value={nsbA} onChange={e => setNsbA(e.target.value)} /></label>
          <label>Мин. момент инерции I_min, см⁴<input inputMode="decimal" value={nsbImin} onChange={e => setNsbImin(e.target.value)} /></label>
          <label>Расчётное сопротивление Ry, МПа<input inputMode="decimal" value={nsbRy} onChange={e => setNsbRy(e.target.value)} /></label>
          <label>Кривая устойчивости<select value={nsbCurve} onChange={e => setNsbCurve(e.target.value as SteelBucklingCurve)}><option value="a">a</option><option value="b">b</option><option value="c">c</option></select></label>
        </div>
        );
      })()}

      {mod === 'steel-eccentric' && (() => {
        const sel = ALL_STEEL_PROFILES_CATALOG.find(p => p.id === seProfile) ?? ALL_STEEL_PROFILES_CATALOG[0];
        const eccentricChecks = ALL_STEEL_PROFILES_CATALOG.map(profile => {
          try {
            const res = checkSteelEccentricCompression({
              axialForceKN: parseNum(seN),
              momentKNM: parseNum(seM),
              effectiveLengthM: parseNum(seLef),
              areaCm2: profile.areaCm2,
              inertiaCm4: profile.ixCm4,
              sectionModulusCm3: profile.wxCm3,
              ryMPa: parseNum(seRy),
              gammaC: parseNum(seGammaC || '1'),
              shapeFactor: parseNum(seEta || '1'),
              curve: seCurve,
            });
            return { profile, res };
          } catch {
            return null;
          }
        }).filter((item): item is { profile: typeof ALL_STEEL_PROFILES_CATALOG[number]; res: ReturnType<typeof checkSteelEccentricCompression> } => item !== null);
        const eccentricById = new Map(eccentricChecks.map(item => [item.profile.id, item.res] as const));
        const eccentricPassing = eccentricChecks.filter(item => item.res.passes).sort((a, b) => a.profile.massKgPerM - b.profile.massKgPerM);
        const eccentricOptions = ALL_STEEL_PROFILES_CATALOG.map(profile => {
          const res = eccentricById.get(profile.id);
          return {
            id: profile.id,
            label: `${profile.name} · A=${fmt(profile.areaCm2, 2)} см² · Wx=${fmt(profile.wxCm3, 1)} см³`,
            details: `Ix=${fmt(profile.ixCm4, 1)} см⁴ · ${fmt(profile.massKgPerM, 2)} кг/м`,
            statusLabel: res ? `${res.passes ? 'проходит' : 'не проходит'} · ${(res.utilization * 100).toFixed(0)}%` : undefined,
            statusTone: res ? (res.passes ? 'verified' as const : 'warning' as const) : undefined,
          };
        });
        return (
          <>
            <div className="form-grid">
              <AssortmentPicker
                label="Профиль колонны из сортамента"
                wide
                value={seProfile}
                options={eccentricOptions}
                onChange={setSeProfile}
                searchPlaceholder="Поиск марки: 25К1, 40Ш2, труба 160…"
                recommendedLabel={eccentricPassing[0] ? `Подобрать минимальный по прочности: ${eccentricPassing[0].profile.name}` : undefined}
                onPickRecommended={eccentricPassing[0] ? () => setSeProfile(eccentricPassing[0].profile.id) : undefined}
              />
              <label>Продольная сила N, кН<input inputMode="decimal" value={seN} onChange={e => setSeN(e.target.value)} /></label>
              <label>Изгибающий момент M, кН·м<input inputMode="decimal" value={seM} onChange={e => setSeM(e.target.value)} /></label>
              <label>Расчётная длина l_ef, м<input inputMode="decimal" value={seLef} onChange={e => setSeLef(e.target.value)} /></label>
              <label>Расчётное сопротивление Ry, МПа<input inputMode="decimal" value={seRy} onChange={e => setSeRy(e.target.value)} /></label>
              <label>Коэффициент условий работы γc<input inputMode="decimal" value={seGammaC} onChange={e => setSeGammaC(e.target.value)} /></label>
              <label>Коэффициент влияния формы сечения η (табл. Д.2)<input inputMode="decimal" value={seEta} onChange={e => setSeEta(e.target.value)} /></label>
              <label>Кривая устойчивости<select value={seCurve} onChange={e => setSeCurve(e.target.value as SteelBucklingCurve)}><option value="a">a</option><option value="b">b</option><option value="c">c</option></select></label>
            </div>
            <p className="muted-copy" style={{ marginTop: 8 }}>
              Характеристики профиля {sel.name}: A = {sel.areaCm2} см², I_x = {sel.ixCm4} см⁴, W_x = {sel.wxCm3} см³. Проверка выполняется по п. 9.2.2 СП 16.13330 с φ_e по табл. Д.3; при m_ef &gt; 20 устойчивость проверяют как для изгибаемого элемента. Устойчивость из плоскости момента и местная устойчивость стенки — в соседних вкладках.
            </p>
            {computed.ok && computed.kind === 'steel-eccentric' && (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card">
                    <span>Эксцентриситет e = M/N</span>
                    <b>{fmt(computed.res.eccentricityMm, 1)} мм</b>
                    <small>m = {fmt(computed.res.relativeEccentricity, 3)} · m_ef = {fmt(computed.res.reducedEccentricity, 3)}</small>
                  </div>
                  <div className="metric-card">
                    <span>Устойчивость при сжатии с изгибом</span>
                    <b>{computed.res.passes ? 'ОБЕСПЕЧЕНА' : 'НЕ ОБЕСПЕЧЕНА'}</b>
                    <small>N/(φ_e·A·Ry·γc) = {fmt(computed.res.utilization, 3)}</small>
                  </div>
                  <div className="metric-card">
                    <span>Коэффициент φ_e (табл. Д.3)</span>
                    <b>{fmt(computed.res.phiE, 3)}</b>
                    <small>φ = {fmt(computed.res.phi, 3)} · λ̄ = {fmt(computed.res.reducedSlenderness, 2)}</small>
                  </div>
                  <div className="metric-card">
                    <span>Несущая способность N_ult</span>
                    <b>{fmt(computed.res.capacityKN, 1)} кН</b>
                    <small>Использование {fmt(computed.res.utilization * 100, 0)} %</small>
                  </div>
                </div>
                <div className="info-banner" style={{ marginTop: 10 }}>
                  Использование: <b>{fmt(computed.res.utilization * 100, 0)} %</b> · гибкость λ = {fmt(computed.res.slenderness, 1)} к предельной [λ] = {fmt(computed.res.limitSlenderness, 1)} ({computed.res.slendernessPasses ? 'в норме' : 'превышена'}){computed.res.modelAsBeam ? ' · m_ef > 20: проверять как изгибаемый элемент' : ''}
                </div>
              </>
            )}
          </>
        );
      })()}

      {mod === 'steel-local' && (
        <>
          <div className="form-grid">
            <label>Тип элемента
              <select value={slKind} onChange={e => setSlKind(e.target.value as SteelLocalMemberKind)}>
                {(Object.keys(STEEL_LOCAL_MEMBER_LABELS) as SteelLocalMemberKind[]).map(id => (
                  <option key={id} value={id}>{STEEL_LOCAL_MEMBER_LABELS[id]}</option>
                ))}
              </select>
            </label>
            <label>Высота сечения h, мм<input inputMode="decimal" value={slH} onChange={e => setSlH(e.target.value)} /></label>
            <label>Толщина стенки t_w, мм<input inputMode="decimal" value={slTw} onChange={e => setSlTw(e.target.value)} /></label>
            <label>Ширина полки b_f, мм<input inputMode="decimal" value={slBf} onChange={e => setSlBf(e.target.value)} /></label>
            <label>Толщина полки t_f, мм<input inputMode="decimal" value={slTf} onChange={e => setSlTf(e.target.value)} /></label>
            <label>Расчётное сопротивление Ry, МПа<input inputMode="decimal" value={slRy} onChange={e => setSlRy(e.target.value)} /></label>
            {slKind === 'column' && (
              <label>Гибкость стержня λ = l_ef/i<input inputMode="decimal" value={slLambda} onChange={e => setSlLambda(e.target.value)} /></label>
            )}
            {slKind === 'beam' && (
              <>
                <label>Поясные швы
                  <select value={slWeld} onChange={e => setSlWeld(e.target.value as SteelWeldSeamType)}>
                    {(Object.keys(STEEL_WELD_SEAM_LABELS) as SteelWeldSeamType[]).map(id => (
                      <option key={id} value={id}>{STEEL_WELD_SEAM_LABELS[id]}</option>
                    ))}
                  </select>
                </label>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={slLocalStress} onChange={e => setSlLocalStress(e.target.checked)} /> Есть местное напряжение σ_loc в стенке
                </label>
              </>
            )}
            <label>Шаг рёбер по факту, мм (если есть)<input inputMode="decimal" value={slSpacing} onChange={e => setSlSpacing(e.target.value)} placeholder="не задан" /></label>
          </div>
          {computed.ok && computed.kind === 'steel-local' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card">
                  <span>Условная гибкость стенки λ̄_w</span>
                  <b>{fmt(computed.res.webSlenderness, 2)}</b>
                  <small className={`status-pill ${computed.res.webPasses ? 'verified' : 'warning'}`}>{computed.res.webPasses ? '≤' : '>'} λ̄_uw = {fmt(computed.res.webLimit, 2)}</small>
                </div>
                <div className="metric-card">
                  <span>Расчётная высота стенки h_ef</span>
                  <b>{fmt(computed.res.webHeightMm, 0)} мм</b>
                  <small>h = {slH} мм · t_w = {slTw} мм · λ̄ = {fmt(computed.res.memberReducedSlenderness, 2)}</small>
                </div>
                <div className="metric-card">
                  <span>Свес сжатого пояса b_ef/t_f</span>
                  <b>{fmt(computed.res.flangeSlenderness, 1)}</b>
                  <small className={`status-pill ${computed.res.flangePasses ? 'verified' : 'warning'}`}>{computed.res.flangePasses ? '≤' : '>'} {fmt(computed.res.flangeLimit, 1)} · b_ef = {fmt(computed.res.flangeOverhangMm, 0)} мм</small>
                </div>
                <div className="metric-card">
                  <span>Поперечные рёбра жёсткости</span>
                  <b>{computed.res.stiffenersRequired ? 'Требуются' : 'Не требуются'}</b>
                  <small>шаг ≤ {fmt(computed.res.stiffenerSpacingMaxMm, 0)} мм · b_r ≥ {fmt(computed.res.stiffenerWidthMinMm, 0)} мм · t_r ≥ {fmt(computed.res.stiffenerThicknessMinMm, 1)} мм</small>
                </div>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                Использование по худшему из условий: <b>{fmt(computed.res.utilization * 100, 0)} %</b> · предел стенки: {computed.res.webLimitNote} · результат:{' '}
                <b>{computed.res.passes ? 'МЕСТНАЯ УСТОЙЧИВОСТЬ ОБЕСПЕЧЕНА' : 'НЕ ОБЕСПЕЧЕНА'}</b>
                {computed.res.stiffenerSpacingOk === false ? ' · фактический шаг рёбер превышает допустимый' : ''}
              </div>
            </>
          )}
        </>
      )}

      {mod === 'steel-corbel' && (() => {
        const corbelLength = parseNum(cbL);
        const corbelPoint = cbKind === 'uniform' ? 0 : parseNum(cbP || '0');
        const corbelUniform = cbKind === 'point' ? 0 : parseNum(cbQ || '0');
        const corbelMoment = Math.max(0, (Number.isFinite(corbelLength) ? corbelLength : 0) > 0
          ? corbelPoint * corbelLength + (corbelUniform * corbelLength ** 2) / 2
          : 0);
        const corbelRy = parseNum(cbRy);
        const corbelGamma = parseNum(cbGammaC || '1');
        const corbelChecks = ALL_STEEL_PROFILES_CATALOG.map(profile => ({
          profile,
          ratio: steelBendingUtilization(profile, corbelMoment, corbelRy, corbelGamma),
        }));
        const corbelPassing = corbelChecks
          .filter(item => Number.isFinite(item.ratio) && item.ratio <= 1)
          .sort((a, b) => a.profile.massKgPerM - b.profile.massKgPerM);
        const corbelOptions = corbelChecks.map(item => ({
          id: item.profile.id,
          label: `${item.profile.name} · Wx=${fmt(item.profile.wxCm3, 1)} см³ · ${fmt(item.profile.massKgPerM, 1)} кг/м`,
          details: `A=${fmt(item.profile.areaCm2, 2)} см² · Ix=${fmt(item.profile.ixCm4, 1)} см⁴`,
          statusLabel: Number.isFinite(item.ratio) ? `${item.ratio <= 1 ? 'проходит' : 'не проходит'} · ${(item.ratio * 100).toFixed(0)}%` : undefined,
          statusTone: Number.isFinite(item.ratio) ? (item.ratio <= 1 ? 'verified' as const : 'warning' as const) : undefined,
        }));
        return (
        <>
          <div className="form-grid">
            <label>Схема нагружения
              <select value={cbKind} onChange={e => setCbKind(e.target.value as CorbelLoadKind)}>
                {(Object.keys(CORBEL_LOAD_KIND_LABELS) as CorbelLoadKind[]).map(k => (
                  <option key={k} value={k}>{CORBEL_LOAD_KIND_LABELS[k]}</option>
                ))}
              </select>
            </label>
            <AssortmentPicker
              label="Профиль консоли из сортамента"
              wide
              value={cbProfile}
              options={corbelOptions}
              onChange={setCbProfile}
              searchPlaceholder="Поиск марки: 30Б1, швеллер 20П, труба 160…"
              recommendedLabel={corbelPassing[0] ? `Подобрать минимальный по прочности: ${corbelPassing[0].profile.name}` : undefined}
              onPickRecommended={corbelPassing[0] ? () => setCbProfile(corbelPassing[0].profile.id) : undefined}
            />
            <label>Вылет консоли L, м<input inputMode="decimal" value={cbL} onChange={e => setCbL(e.target.value)} /></label>
            <label>Сила на конце P, кН<input inputMode="decimal" value={cbP} onChange={e => setCbP(e.target.value)} /></label>
            <label>Равномерная нагрузка q, кН/м<input inputMode="decimal" value={cbQ} onChange={e => setCbQ(e.target.value)} /></label>
            <label>Расчётное сопротивление Ry, МПа<input inputMode="decimal" value={cbRy} onChange={e => setCbRy(e.target.value)} /></label>
            <label>Коэффициент условий работы γc<input inputMode="decimal" value={cbGammaC} onChange={e => setCbGammaC(e.target.value)} /></label>
            <label>Предельный прогиб L/n<input inputMode="numeric" value={cbDefl} onChange={e => setCbDefl(e.target.value)} /></label>
            <label>Катет сварного шва k_f, мм<input inputMode="decimal" value={cbKf} onChange={e => setCbKf(e.target.value)} /></label>
            <label>R_wf шва, МПа<input inputMode="decimal" value={cbRwf} onChange={e => setCbRwf(e.target.value)} /></label>
            <label>R_wz границы сплавления, МПа<input inputMode="decimal" value={cbRwz} onChange={e => setCbRwz(e.target.value)} /></label>
            <label>Толщина стенки t_w по сортаменту, мм<input inputMode="decimal" value={cbTw} onChange={e => setCbTw(e.target.value)} placeholder="оценка по A" /></label>
            <label>Толщина полки t_f по сортаменту, мм<input inputMode="decimal" value={cbTf} onChange={e => setCbTf(e.target.value)} placeholder="оценка 1,6·t_w" /></label>
            <label>Раскрепление сжатого пояса l_ef, м<input inputMode="decimal" value={cbBracing} onChange={e => setCbBracing(e.target.value)} placeholder="весь вылет" /></label>
            <label>Эксцентриситет нагрузки от центра изгиба e, мм<input inputMode="decimal" value={cbEcc} onChange={e => setCbEcc(e.target.value)} placeholder="0 для двутавра/трубы" /></label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={cbSelfWeight} onChange={e => setCbSelfWeight(e.target.checked)} /> Учитывать собственный вес профиля
            </label>
            <label className="checkbox-inline">
              <input type="checkbox" checked={cbTopFlange} onChange={e => setCbTopFlange(e.target.checked)} /> Нагрузка приложена к верхнему поясу
            </label>
          </div>
          {computed.ok && computed.kind === 'steel-corbel' && (
            <>
              <div className="structural-diagram-card" style={{ marginTop: 12 }}>
                <div className="structural-diagram-bar">
                  <span>Консоль {computed.res.profile.name} · L = {cbL} м · шов k_f = {cbKf} мм по контуру примыкания</span>
                  <span className={`status-pill ${computed.res.passes ? 'verified' : 'warning'}`}>
                    {computed.res.passes ? 'Проходит' : 'Не проходит'} · {fmt(computed.res.utilization * 100, 0)} %
                  </span>
                </div>
                <svg viewBox="0 0 320 180" className="structural-svg" style={{ maxHeight: 180 }} role="img" aria-label="Схема консоли с нагрузкой и эпюрой момента">
                  {(() => {
                    const x0 = 84, y0 = 100, len = 190;
                    const triH = 60;
                    const pointKN = cbKind === 'uniform' ? 0 : parseNum(cbP || '0');
                    const uniformKNM = cbKind === 'point' ? 0 : parseNum(cbQ || '0');
                    return (
                      <>
                        <rect x={40} y={54} width={44} height={92} fill="rgba(148,163,184,0.22)" stroke="#94a3b8" strokeWidth={1.5} />
                        <text x={62} y={44} textAnchor="middle" fontSize={9} fill="currentColor">стойка</text>
                        <rect x={x0} y={y0 - 14} width={len} height={28} fill="rgba(56,189,248,0.16)" stroke="#38bdf8" strokeWidth={2} />
                        <line x1={x0} y1={y0 - 14} x2={x0 + len} y2={y0 - 14} stroke="#38bdf8" strokeWidth={2} />
                        <line x1={x0} y1={y0 + 14} x2={x0 + len} y2={y0 + 14} stroke="#38bdf8" strokeWidth={2} />
                        <line x1={x0 + 2} y1={y0 - 18} x2={x0 + 2} y2={y0 + 18} stroke="#f97316" strokeWidth={3} opacity={0.9} />
                        <text x={x0 + 4} y={y0 - 24} fontSize={8.5} fill="#f97316">шов</text>
                        {pointKN > 0 && (
                          <>
                            <line x1={x0 + len} y1={y0 - 42} x2={x0 + len} y2={y0 - 18} stroke="#ef4444" strokeWidth={2.5} />
                            <polygon points={`${x0 + len - 5},${y0 - 24} ${x0 + len + 5},${y0 - 24} ${x0 + len},${y0 - 14}`} fill="#ef4444" />
                            <text x={x0 + len} y={y0 - 48} textAnchor="middle" fontSize={9.5} fill="#ef4444">P = {fmt(pointKN, 1)} кН</text>
                          </>
                        )}
                        {uniformKNM > 0 && (
                          <>
                            <line x1={x0 + 20} y1={y0 - 34} x2={x0 + len - 4} y2={y0 - 34} stroke="#facc15" strokeWidth={2} />
                            <text x={x0 + len / 2} y={y0 - 40} textAnchor="middle" fontSize={9} fill="#facc15">q = {fmt(uniformKNM, 1)} кН/м</text>
                          </>
                        )}
                        <polyline points={`${x0},${y0 + 34} ${x0 + len},${y0 + 34} ${x0},${y0 + 34 + triH} ${x0},${y0 + 34}`} fill="rgba(249,115,22,0.12)" stroke="#f97316" strokeWidth={1.6} strokeDasharray="4 3" />
                        <text x={x0 + 6} y={y0 + 34 + triH + 12} fontSize={9} fill="#f97316">M = {fmt(computed.res.momentKNM, 1)} кН·м</text>
                        <text x={x0 + len / 2} y={176} textAnchor="middle" fontSize={9} fill="currentColor">
                          σ = {fmt(computed.res.bendingStressMPa, 0)} МПа · f = {fmt(computed.res.deflectionMm, 1)} / {fmt(computed.res.deflectionLimitMm, 1)} мм
                        </text>
                      </>
                    );
                  })()}
                </svg>
              </div>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card">
                  <span>Момент и поперечная сила</span>
                  <b>M = {fmt(computed.res.momentKNM, 2)} кН·м</b>
                  <small>Q = {fmt(computed.res.shearKN, 2)} кН в опорном сечении</small>
                </div>
                <div className="metric-card">
                  <span>Нормальное напряжение в опорном сечении</span>
                  <b>{fmt(computed.res.bendingStressMPa, 1)} МПа</b>
                  <small>σ ≤ Ry·γc = {fmt(parseNum(cbRy) * (parseNum(cbGammaC) || 1), 0)} МПа · M = {fmt(computed.res.momentKNM, 2)} кН·м</small>
                </div>
                <div className="metric-card">
                  <span>Собственный вес и полная нагрузка</span>
                  <b>q = {fmt(computed.res.uniformTotalKNM, 2)} кН/м</b>
                  <small>q_св = {fmt(computed.res.selfWeightKNM, 3)} кН/м · {fmt(computed.res.profile.massKgPerM, 1)} кг/м</small>
                </div>
                <div className="metric-card">
                  <span>Срез и кручение</span>
                  <b>{fmt(computed.res.shearTotalMPa, 1)} МПа</b>
                  <small>срез {fmt(computed.res.shearStressMPa, 1)} + кручение {fmt(computed.res.torsionStressMPa, 1)} МПа · M_t = {fmt(computed.res.torsionMomentKNM, 3)} кН·м</small>
                </div>
                <div className="metric-card">
                  <span>Общая устойчивость (п. 8.4.4 / прил. Ж)</span>
                  <b>{computed.res.lateralCheckRequired ? `φ_b = ${fmt(computed.res.lateralPhiB, 3)}` : 'проверка не требуется'}</b>
                  <small className={`status-pill ${computed.res.lateralPasses ? 'verified' : 'warning'}`}>
                    λ̄_b = {fmt(computed.res.lateralSlenderness, 2)} {computed.res.lateralPasses ? '≤' : '>'} λ̄_ub = {fmt(computed.res.lateralLimit, 2)}
                  </small>
                  <small>σ = {fmt(computed.res.lateralStressMPa, 0)} МПа при Ry·γc = {fmt(parseNum(cbRy) * (parseNum(cbGammaC || '1')), 0)} МПа</small>
                </div>
                <div className="metric-card">
                  <span>Местная устойчивость стенки и полки</span>
                  <b>λ̄_w = {fmt(computed.res.webSlenderness, 2)} · b_ef/t_f = {fmt(computed.res.flangeSlenderness, 1)}</b>
                  <small className={`status-pill ${computed.res.webPasses && computed.res.flangePasses ? 'verified' : 'warning'}`}>
                    {computed.res.webPasses && computed.res.flangePasses
                      ? `обеспечена (пределы ${fmt(computed.res.webLimit, 1)} / ${fmt(computed.res.flangeLimit, 1)})`
                      : 'не обеспечена'}
                  </small>
                </div>
                <div className="metric-card">
                  <span>Прогиб конца консоли</span>
                  <b>{fmt(computed.res.deflectionMm, 1)} мм</b>
                  <small className={`status-pill ${computed.res.deflectionPasses ? 'verified' : 'warning'}`}>
                    {computed.res.deflectionPasses ? '≤' : '>'} [f] = {fmt(computed.res.deflectionLimitMm, 1)} мм (L/{cbDefl})
                  </small>
                </div>
                <div className="metric-card">
                  <span>Сварные швы крепления</span>
                  <b>{fmt(computed.res.weldStressMPa, 1)} МПа</b>
                  <small>N = {fmt(computed.res.weldForceFromMomentKN, 1)} кН от момента · V = {fmt(computed.res.weldShearKN, 1)} кН · l_w = {fmt(computed.res.weldLengthMm, 0)} мм</small>
                </div>
              </div>
              <div className="info-banner" style={{ marginTop: 10 }}>
                Использование по худшему условию: <b>{fmt(computed.res.utilization * 100, 0)} %</b> · результат:{' '}
                <b>{computed.res.passes ? 'КОНСОЛЬ ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
                {computed.res.profile.areaCm2 ? ` · профиль ${computed.res.profile.name} (A = ${fmt(computed.res.profile.areaCm2, 1)} см², масса ${fmt(computed.res.profile.massKgPerM, 1)} кг/м)` : ''}
              </div>
            </>
          )}
        </>
        );
      })()}

      {mod === 'footing-bearing' && (
        <div className="form-grid">
          <label>Вертикальная нагрузка N, кН<input inputMode="decimal" value={nfbN} onChange={e => setNfbN(e.target.value)} /></label>          <label>Момент Mx, кН·м<input inputMode="decimal" value={nfbMx} onChange={e => setNfbMx(e.target.value)} /></label>
          <label>Момент My, кН·м<input inputMode="decimal" value={nfbMy} onChange={e => setNfbMy(e.target.value)} /></label>
          <label>Ширина подошвы B, м<input inputMode="decimal" value={nfbB} onChange={e => setNfbB(e.target.value)} /></label>
          <label>Длина подошвы L, м<input inputMode="decimal" value={nfbL} onChange={e => setNfbL(e.target.value)} /></label>
          <label>Глубина заложения d, м<input inputMode="decimal" value={nfbD} onChange={e => setNfbD(e.target.value)} /></label>
          <label>Расчёт R<select value={spRMode} onChange={e => setSpRMode(e.target.value as 'manual' | 'sp22')}><option value="manual">Вручную</option><option value="sp22">По формуле (5.7) СП 22</option></select></label>
          {spRMode === 'manual' ? (
            <label>Расчётное сопротивление грунта R, кПа<input inputMode="decimal" value={nfbR} onChange={e => setNfbR(e.target.value)} /></label>
          ) : (
            <>
              <label>φ_II, град<input inputMode="decimal" value={spRPhi} onChange={e => setSpRPhi(e.target.value)} /></label>
              <label>c_II, кПа<input inputMode="decimal" value={spRC} onChange={e => setSpRC(e.target.value)} /></label>
              <label>γ ниже подошвы, кН/м³<input inputMode="decimal" value={spRGamma} onChange={e => setSpRGamma(e.target.value)} /></label>
              <label>γ′ выше подошвы, кН/м³<input inputMode="decimal" value={spRGammaAbove} onChange={e => setSpRGammaAbove(e.target.value)} /></label>
              <label>Толщина слоя в Z_R, м<input inputMode="decimal" value={spRThickness} onChange={e => setSpRThickness(e.target.value)} /></label>
              <label>Вид грунта (табл. 5.4)<select value={spRKind} onChange={e => setSpRKind(e.target.value as SoilKindSp22)}>{(Object.keys(SOIL_KIND_LABELS) as SoilKindSp22[]).map(k => <option key={k} value={k}>{SOIL_KIND_LABELS[k]}</option>)}</select></label>
              <label>Показатель текучести I_L<input inputMode="decimal" value={spRLiquidity} onChange={e => setSpRLiquidity(e.target.value)} /></label>
              <label>Схема здания<select value={spRRigidity} onChange={e => setSpRRigidity(e.target.value as StructureRigiditySp22)}>{(Object.keys(STRUCTURE_RIGIDITY_LABELS) as StructureRigiditySp22[]).map(r => <option key={r} value={r}>{STRUCTURE_RIGIDITY_LABELS[r]}</option>)}</select></label>
              <label>Коэффициент k<select value={spRKappa} onChange={e => setSpRKappa(e.target.value as 'tables' | 'tests')}><option value="tables">1,1 — по таблицам</option><option value="tests">1,0 — по испытаниям</option></select></label>
            </>
          )}
        </div>
      )}

      {mod === 'masonry' && (
        <>
          <div className="form-grid">
            <label>Проверка кладки
              <select value={masKind} onChange={e => setMasKind(e.target.value as typeof masKind)}>
                <option value="pier">Простенок / столб на сжатие</option>
                <option value="bearing">Смятие под опорой плиты или балки</option>
                <option value="lintel">Опирание сборной перемычки</option>
                <option value="shear">Срез и скалывание кладки (п. 7.20)</option>
                <option value="stability">Устойчивость стены в плоскости и из плоскости</option>
                <option value="reinforced">Армированная сетками кладка (п. 7.31)</option>
              </select>
            </label>
            <label>Материал кладки
              <select
                value={masMat}
                onChange={e => {
                  const next = e.target.value as MasonryMaterialId;
                  setMasMat(next);
                  setMasR(String(MASONRY_MATERIALS[next].defaultRMPa));
                }}
              >
                {(Object.keys(MASONRY_MATERIALS) as MasonryMaterialId[]).map(id => (
                  <option key={id} value={id}>{MASONRY_MATERIALS[id].label} · α={MASONRY_MATERIALS[id].alphaElastic}</option>
                ))}
              </select>
            </label>
            <label>Расчётное сопротивление кладки R, МПа<input inputMode="decimal" value={masR} onChange={e => setMasR(e.target.value)} /></label>
          </div>
          {masKind === 'pier' ? (
            <div className="form-grid">
              <label>Ширина простенка b, мм<input inputMode="decimal" value={masB} onChange={e => setMasB(e.target.value)} /></label>
              <label>Толщина сечения h, мм<input inputMode="decimal" value={masH} onChange={e => setMasH(e.target.value)} /></label>
              <label>Высота стены H, м<input inputMode="decimal" value={masWallH} onChange={e => setMasWallH(e.target.value)} /></label>
              <label>Закрепление концов
                <select value={masSupport} onChange={e => setMasSupport(e.target.value as MasonrySupportMode)}>
                  <option value="floor">Перекрытия сборные (l₀ = 0,9H)</option>
                  <option value="monolithic">Монолитные по контуру (l₀ = 0,8H)</option>
                  <option value="pinned">Шарниры (l₀ = H)</option>
                  <option value="cantilever">Свободно стоящая (l₀ = 2H)</option>
                </select>
              </label>
              <label>Продольная сила N, кН<input inputMode="decimal" value={masN} onChange={e => setMasN(e.target.value)} /></label>
              <label>Момент M, кН·м<input inputMode="decimal" value={masM} onChange={e => setMasM(e.target.value)} /></label>
            </div>
          ) : masKind === 'bearing' ? (
            <div className="form-grid">
              <label>Нагрузка на опору N, кН<input inputMode="decimal" value={masN} onChange={e => setMasN(e.target.value)} /></label>
              <label>Ширина опирания b, мм<input inputMode="decimal" value={masBearW} onChange={e => setMasBearW(e.target.value)} /></label>
              <label>Длина опирания a, мм<input inputMode="decimal" value={masBearL} onChange={e => setMasBearL(e.target.value)} /></label>
              <label>Характер нагрузки
                <select value={masPattern} onChange={e => setMasPattern(e.target.value as 'uniform' | 'concentrated')}>
                  <option value="uniform">Равномерная (плита, балка) — ψ = 1</option>
                  <option value="concentrated">Сосредоточенная у края — ψ = 0,5</option>
                </select>
              </label>
            </div>
          ) : masKind === 'lintel' ? (
            <div className="form-grid">
              <label>Нагрузка на перемычку q, кН/м<input inputMode="decimal" value={masLq} onChange={e => setMasLq(e.target.value)} /></label>
              <label>Пролёт перемычки L, м<input inputMode="decimal" value={masLspan} onChange={e => setMasLspan(e.target.value)} /></label>
              <label>Глубина опирания a, мм<input inputMode="decimal" value={masLsup} onChange={e => setMasLsup(e.target.value)} /></label>
              <label>Толщина стены b, мм<input inputMode="decimal" value={masBearW} onChange={e => setMasBearW(e.target.value)} /></label>
            </div>
          ) : masKind === 'shear' ? (
            <>
              <div className="form-grid">
                <label>Поперечная сила Q, кН<input inputMode="decimal" value={masShearQ} onChange={e => setMasShearQ(e.target.value)} /></label>
                <label>Продольная сила N (обжатие), кН<input inputMode="decimal" value={masShearN} onChange={e => setMasShearN(e.target.value)} /></label>
                <label>Момент M, кН·м<input inputMode="decimal" value={masShearM} onChange={e => setMasShearM(e.target.value)} /></label>
                <label>Длина сечения среза b, мм<input inputMode="decimal" value={masWallLen} onChange={e => setMasWallLen(e.target.value)} /></label>
                <label>Толщина сечения h, мм<input inputMode="decimal" value={masWallT} onChange={e => setMasWallT(e.target.value)} /></label>
                <label>Расчётное сечение
                  <select value={masShearSection} onChange={e => setMasShearSection(e.target.value as MasonryShearSection)}>
                    {(Object.keys(MASONRY_SHEAR_SECTION_LABELS) as MasonryShearSection[]).map(k => (
                      <option key={k} value={k}>{MASONRY_SHEAR_SECTION_LABELS[k]}</option>
                    ))}
                  </select>
                </label>
                <label>Марка раствора (табл. 6.11)
                  <select value={masMortar} onChange={e => setMasMortar(e.target.value)}>
                    {MASONRY_MORTAR_GRADES.map(g => <option key={g} value={String(g)}>М{String(g).replace('.', ',')}</option>)}
                  </select>
                </label>
                <label>Марка кирпича (табл. 6.12)
                  <select value={masBrick} onChange={e => setMasBrick(e.target.value)}>
                    {MASONRY_BRICK_GRADES.map(g => <option key={g} value={String(g)}>{g}</option>)}
                  </select>
                </label>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={masHollow} onChange={e => setMasHollow(e.target.checked)} /> Пустотелый кирпич (n = 0,5)
                </label>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={masWet} onChange={e => setMasWet(e.target.checked)} /> Влажное состояние (μ = 0,6)
                </label>
              </div>
              <div className="thermal-zone-note" style={{ marginTop: 8 }}>
                Q ≤ (R_sq + 0,8·n·μ·σ₀)·A по п. 7.20 СП 15.13330.2020. R_sq — по табл. 6.11 (неперевязанное сечение, марка раствора) или
                по табл. 6.12 (перевязанное сечение, марка кирпича); по перевязанному сечению обжатие не учитывается, а R_sq относится
                к площади нетто. σ₀ = 0,9·N/A; при e₀ &gt; 0,17h в расчёт вводится только сжатая часть сечения A_c.
              </div>
            </>
          ) : masKind === 'stability' ? (
            <>
              <div className="form-grid">
                <label>Толщина стены h, мм<input inputMode="decimal" value={masWallT} onChange={e => setMasWallT(e.target.value)} /></label>
                <label>Длина участка стены b, мм<input inputMode="decimal" value={masWallLen} onChange={e => setMasWallLen(e.target.value)} /></label>
                <label>Высота этажа H, м<input inputMode="decimal" value={masWallH} onChange={e => setMasWallH(e.target.value)} /></label>
                <label>Свободная длина стены l, м<input inputMode="decimal" value={masFreeLen} onChange={e => setMasFreeLen(e.target.value)} placeholder="между поперечными стенами" /></label>
                <label>Закрепление концов
                  <select value={masSupport} onChange={e => setMasSupport(e.target.value as MasonrySupportMode)}>
                    <option value="floor">Перекрытия сборные (l₀ = 0,9H)</option>
                    <option value="monolithic">Монолитные по контуру (l₀ = 0,8H)</option>
                    <option value="pinned">Шарниры (l₀ = H)</option>
                    <option value="cantilever">Свободно стоящая (l₀ = 2H)</option>
                  </select>
                </label>
                <label>Марка раствора (табл. 9.3)
                  <select value={masMortar} onChange={e => setMasMortar(e.target.value)}>
                    <option value="50">М50 и выше</option>
                    <option value="25">М25</option>
                    <option value="10">М10</option>
                    <option value="4">М4</option>
                  </select>
                </label>
                <label>Группа кладки (табл. 9.1)
                  <select value={masGroup} onChange={e => setMasGroup(e.target.value as MasonryGroup)}>
                    {(Object.keys(MASONRY_GROUP_LABELS) as MasonryGroup[]).map(g => (
                      <option key={g} value={g}>{MASONRY_GROUP_LABELS[g]}</option>
                    ))}
                  </select>
                </label>
                <label>Проёмы A_п/A_b (табл. 9.4)<input inputMode="decimal" value={masOpenings} onChange={e => setMasOpenings(e.target.value)} /></label>
                <label>Продольная сила N, кН<input inputMode="decimal" value={masN} onChange={e => setMasN(e.target.value)} /></label>
                <label>Момент в плоскости стены M, кН·м<input inputMode="decimal" value={masMIn} onChange={e => setMasMIn(e.target.value)} /></label>
                <label>Момент из плоскости стены M, кН·м<input inputMode="decimal" value={masMOut} onChange={e => setMasMOut(e.target.value)} /></label>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={masLongReinf} onChange={e => setMasLongReinf(e.target.checked)} /> Армирование в швах (β +20 %)
                </label>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={masTopUnbraced} onChange={e => setMasTopUnbraced(e.target.checked)} /> Верх не закреплён (β −30 %)
                </label>
                <label className="checkbox-inline">
                  <input type="checkbox" checked={masNonLoadBearing} onChange={e => setMasNonLoadBearing(e.target.checked)} /> Ненесущая стена (k = 1,2…1,8 по табл. 9.4)
                </label>
              </div>
              <div className="thermal-zone-note" style={{ marginTop: 8 }}>
                В плоскости стены — внецентренное сжатие по п. 7.7 (формула 7.4) с φ₁ = (φ + φ_c)/2 и ω по табл. 7.2;
                из плоскости — п. 7.1 и 7.11 (при толщине 250 мм и менее добавляется случайный эксцентриситет 20 мм по п. 7.9).
                Дополнительно проверяется предельное отношение β = H/h по п. 9.20–9.24 и свободная длина стены.
              </div>
            </>
          ) : (
            <>
              <div className="form-grid">
                <label>Ширина сечения b, мм<input inputMode="decimal" value={masB} onChange={e => setMasB(e.target.value)} /></label>
                <label>Высота сечения h, мм<input inputMode="decimal" value={masH} onChange={e => setMasH(e.target.value)} /></label>
                <label>Высота стены H, м<input inputMode="decimal" value={masWallH} onChange={e => setMasWallH(e.target.value)} /></label>
                <label>Закрепление концов
                  <select value={masSupport} onChange={e => setMasSupport(e.target.value as MasonrySupportMode)}>
                    <option value="floor">Перекрытия сборные (l₀ = 0,9H)</option>
                    <option value="monolithic">Монолитные по контуру (l₀ = 0,8H)</option>
                    <option value="pinned">Шарниры (l₀ = H)</option>
                    <option value="cantilever">Свободно стоящая (l₀ = 2H)</option>
                  </select>
                </label>
                <label>Продольная сила N, кН<input inputMode="decimal" value={masN} onChange={e => setMasN(e.target.value)} /></label>
                <label>Момент M, кН·м<input inputMode="decimal" value={masM} onChange={e => setMasM(e.target.value)} /></label>
                <label>Диаметр стержня сетки d, мм<input inputMode="decimal" value={masMeshD} onChange={e => setMasMeshD(e.target.value)} /></label>
                <label>Размер ячейки C, мм<input inputMode="decimal" value={masMeshC} onChange={e => setMasMeshC(e.target.value)} /></label>
                <label>Шаг сеток по высоте S, мм<input inputMode="decimal" value={masMeshS} onChange={e => setMasMeshS(e.target.value)} /></label>
                <label>R_s арматуры сетки, МПа<input inputMode="decimal" value={masMeshRs} onChange={e => setMasMeshRs(e.target.value)} /></label>
                <label>Пустотность кирпича, %<input inputMode="decimal" value={masVoids} onChange={e => setMasVoids(e.target.value)} /></label>
                <label>Марка раствора
                  <select value={masMortar} onChange={e => setMasMortar(e.target.value)}>
                    <option value="50">М50 и выше</option>
                    <option value="25">М25</option>
                    <option value="10">М10</option>
                  </select>
                </label>
              </div>
              <div className="thermal-zone-note" style={{ marginTop: 8 }}>
                Армированная сетками кладка считается как несущая: N ≤ mg·φ·R_sk·A (7.22), R_sk = R + p·R_s·μ/100 ≤ 2R (7.23),
                μ = 2·A_st·100/(C·S) и μ ≤ 50·R/R_s по п. 7.31; при внецентренном сжатии — R_skb по (7.27) при e₀ ≤ 0,17h и λ_h ≤ 15
                (п. 7.32). Упругая характеристика α_sk снижается по (6.4).
              </div>
            </>
          )}
          {computed.ok && computed.kind === 'masonry' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              {computed.res.check === 'pier' && (
                <>Простенок: φ = {fmt(computed.res.phi, 3)}, mg = {fmt(computed.res.mg, 3)} · N = {masN} кН · несущая способность{' '}
                  <b>{fmt(computed.res.capacityKN, 1)} кН</b> · использование {fmt(computed.res.utilization * 100, 0)} % ·{' '}
                  <b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
                  {computed.res.meshSuggestion && ` · сетка Ø${computed.res.meshSuggestion.diameterMm} ${computed.res.meshSuggestion.cellMm}×${computed.res.meshSuggestion.cellMm} мм через ${computed.res.meshSuggestion.layerStepMm} мм (μ = ${fmt(computed.res.meshSuggestion.percentMu, 3)} %)`}
                </>
              )}
              {computed.res.check === 'bearing' && (
                <>Смятие под опорой: ψ = {fmt(computed.res.psi)}, d = {fmt(computed.res.dCoefficient)} · N = {masN} кН ·{' '}
                  <b>{fmt(computed.res.capacityKN, 1)} кН</b> · <b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
                </>
              )}
              {computed.res.check === 'lintel' && (
                <>Опирание перемычки: N = {fmt(computed.res.reactionKN, 1)} кН · под опорой{' '}
                  <b>{fmt(computed.res.capacityKN, 1)} кН</b> · <b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
                </>
              )}
              {computed.res.check === 'shear' && (
                <>Срез кладки: R_sq = {fmt(computed.res.resistanceSqMPa, 3)} МПа, σ₀ = {fmt(computed.res.averageCompressionMPa, 5)} МПа · Q = {masShearQ} кН ·{' '}
                  <b>Q_ult = {fmt(computed.res.capacityKN, 1)} кН</b> · использование {fmt(computed.res.utilization * 100, 0)} % ·{' '}
                  <b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
                </>
              )}
              {computed.res.check === 'wall-stability' && (
                <>Стена {masWallT}×{masWallLen} мм: β = {fmt(computed.res.slendernessRatio, 1)} {computed.res.slendernessRatio <= computed.res.slendernessLimit ? '≤' : '>'} β_u = {fmt(computed.res.slendernessLimit, 1)} · N_ult в плоскости{' '}
                  {fmt(computed.res.inPlaneCapacityKN, 1)} кН, из плоскости {fmt(computed.res.outOfPlaneCapacityKN, 1)} кН · использование{' '}
                  {fmt(computed.res.utilization * 100, 0)} % · <b>{computed.res.passes ? 'СТЕНА ПРОХОДИТ' : 'СТЕНА НЕ ПРОХОДИТ'}</b>
                </>
              )}
              {computed.res.check === 'reinforced' && (
                <>Армированная кладка: μ = {fmt(computed.res.percentMu, 3)} % · предельное μ при центральном сжатии = {fmt(computed.res.meshLimitPercent, 2)} % · R_sk ={' '}
                  {fmt(computed.res.resistanceSkMPa, 2)} МПа (α_sk = {fmt(computed.res.alphaElasticSk, 0)}) · N_ult ={' '}
                  <b>{fmt(computed.res.capacityKN, 1)} кН</b> · использование {fmt(computed.res.utilization * 100, 0)} % ·{' '}
                  <b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
                  {!computed.res.meshApplicable && ' · Условия применения сетчатого армирования не выполнены.'}
                </>
              )}
            </div>
          )}
        </>
      )}

      {mod === 'fire-resistance' && (
        <>
          <div className="form-grid">
            <label>Вид конструкции
              <select value={frKind} onChange={e => setFrKind(e.target.value as FireMemberKind)}>
                {(Object.keys(FIRE_MEMBER_KIND_LABELS) as FireMemberKind[]).map(k => <option key={k} value={k}>{FIRE_MEMBER_KIND_LABELS[k]}</option>)}
              </select>
            </label>
            <label>Степень огнестойкости здания
              <select value={frDegree} onChange={e => setFrDegree(e.target.value as BuildingFireDegree)}>
                {(Object.keys(BUILDING_FIRE_DEGREE_REQUIREMENTS) as BuildingFireDegree[]).map(d => (
                  <option key={d} value={d}>{BUILDING_FIRE_DEGREE_REQUIREMENTS[d].label} · несущие R{BUILDING_FIRE_DEGREE_REQUIREMENTS[d].requiredMemberRMin} / перекрытия REI{BUILDING_FIRE_DEGREE_REQUIREMENTS[d].requiredFloorRMin}</option>
                ))}
              </select>
            </label>
            <label>Уровень нагрузки при пожаре η_fi (табл. 0,7)<input inputMode="decimal" value={frLoad} onChange={e => setFrLoad(e.target.value)} /></label>
            {frKind === 'rc-slab' || frKind === 'rc-column' ? (
              <>
                <label>{frKind === 'rc-slab' ? 'Толщина плиты h, мм' : 'Размер сечения колонны b, мм'}<input inputMode="decimal" value={frThickness} onChange={e => setFrThickness(e.target.value)} /></label>
                <label>Расстояние до оси арматуры a, мм<input inputMode="decimal" value={frAxis} onChange={e => setFrAxis(e.target.value)} /></label>
              </>
            ) : (
              <>
                <label>Площадь сечения металла A, см²<input inputMode="decimal" value={frArea} onChange={e => setFrArea(e.target.value)} /></label>
                <label>Периметр обогрева P_обогр, см<input inputMode="decimal" value={frPerimeter} onChange={e => setFrPerimeter(e.target.value)} /></label>
              </>
            )}
          </div>
          {computed.ok && computed.kind === 'fire-resistance' && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              Требуемый предел: <b>{computed.res.requiredRatingLabel}</b> ({computed.res.requiredRatingMin} мин) · расчётный предел: <b>{computed.res.actualRatingLabel}</b> ({computed.res.actualResistanceMin.toFixed(1)} мин) ·{' '}
              <b>{computed.res.passes ? 'ПРОХОДИТ' : 'НЕ ПРОХОДИТ'}</b>
              {computed.res.firePaintThicknessMm !== null
                ? ` · огнезащита δ = ${computed.res.firePaintThicknessMm.toFixed(2)} мм (${computed.res.firePaintRateKgPerM2?.toFixed(2)} кг/м²)`
                : ''}
            </div>
          )}
        </>
      )}

      {mod === 'elastic-foundation' && (
        <>
          <div className="form-grid">
            <label>Расчёт на упругом основании (Винклер)
              <select value={efKind} onChange={e => setEfKind(e.target.value as 'strip' | 'slab')}>
                <option value="strip">Лента / балка на упругом основании и эпюры</option>
                <option value="slab">Фундаментная плита при внецентренной нагрузке</option>
              </select>
            </label>
            {efKind === 'strip' ? (
              <>
                <label>Длина ленты L, м<input inputMode="decimal" value={efL} onChange={e => setEfL(e.target.value)} /></label>
                <label>Ширина ленты b, м<input inputMode="decimal" value={efB} onChange={e => setEfB(e.target.value)} /></label>
                <label>Толщина ленты h, м<input inputMode="decimal" value={efH} onChange={e => setEfH(e.target.value)} /></label>
                <label>Модуль бетона E, МПа<input inputMode="decimal" value={efE} onChange={e => setEfE(e.target.value)} /></label>
                <label>Коэффициент постели k, кН/м³<input inputMode="decimal" value={efK} onChange={e => setEfK(e.target.value)} /></label>
                <label>Равномерная нагрузка q, кН/м<input inputMode="decimal" value={efQ} onChange={e => setEfQ(e.target.value)} /></label>
                <label>Сосредоточенная сила P, кН<input inputMode="decimal" value={efP} onChange={e => setEfP(e.target.value)} /></label>
                <label>Точка приложения P, м от начала<input inputMode="decimal" value={efPa} onChange={e => setEfPa(e.target.value)} /></label>
                <label>Расчётное сопротивление грунта R, кПа<input inputMode="decimal" value={efR} onChange={e => setEfR(e.target.value)} /></label>
                <label>Предельная осадка s_u, мм<input inputMode="decimal" value={efSlim} onChange={e => setEfSlim(e.target.value)} /></label>
              </>
            ) : (
              <>
                <label>Ширина плиты B, м<input inputMode="decimal" value={efsB} onChange={e => setEfsB(e.target.value)} /></label>
                <label>Длина плиты L, м<input inputMode="decimal" value={efsL} onChange={e => setEfsL(e.target.value)} /></label>
                <label>Вертикальная нагрузка N (с весом плиты), кН<input inputMode="decimal" value={efsN} onChange={e => setEfsN(e.target.value)} /></label>
                <label>Момент Mx (вдоль стороны B), кН·м<input inputMode="decimal" value={efsMx} onChange={e => setEfsMx(e.target.value)} /></label>
                <label>Момент My (вдоль стороны L), кН·м<input inputMode="decimal" value={efsMy} onChange={e => setEfsMy(e.target.value)} /></label>
                <label>Коэффициент постели k, кН/м³<input inputMode="decimal" value={efsK} onChange={e => setEfsK(e.target.value)} /></label>
                <label>Расчётное сопротивление грунта R, кПа<input inputMode="decimal" value={efsR} onChange={e => setEfsR(e.target.value)} /></label>
                <label>Предельный крен i_u<input inputMode="decimal" value={efsTilt} onChange={e => setEfsTilt(e.target.value)} /></label>
                <label>Предельная осадка s_u, мм<input inputMode="decimal" value={efsSlim} onChange={e => setEfsSlim(e.target.value)} /></label>
              </>
            )}
          </div>
          {computed.ok && computed.kind === 'elastic-foundation' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              {computed.res.check === 'strip' ? (
                <>
                  <div className="metric-card"><span>Давление под подошвой p_max</span><b>{fmt(computed.res.maxPressureKPa, 1)} кПа</b><small>1,2·R = {fmt(computed.res.edgeLimitKPa, 1)} кПа · {computed.res.passesEdgePressure ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'} · p_min = {fmt(computed.res.minPressureKPa, 1)} кПа</small></div>
                  <div className="metric-card"><span>Среднее давление p_ср</span><b>{fmt(computed.res.averagePressureKPa, 1)} кПа</b><small>{computed.res.passesAveragePressure ? '≤ R' : '> R'} при R = {efR} кПа</small></div>
                  <div className="metric-card"><span>Осадка ленты s_max</span><b>{fmt(computed.res.maxSettlementMm, 2)} мм</b><small>{computed.res.passesSettlement ? '≤' : '>'} s_u = {efSlim} мм · s_min = {fmt(computed.res.minSettlementMm, 2)} мм</small></div>
                  <div className="metric-card"><span>Момент и поперечная сила в ленте</span><b>{fmt(computed.res.maxMomentKNM, 1)} кН·м</b><small>Q_max = {fmt(computed.res.maxShearKN, 1)} кН · σ = {fmt(computed.res.maxBendingStressMPa, 2)} МПа</small></div>
                  <div className="metric-card"><span>Жёсткость и характеристическая длина</span><b>EI = {fmt(computed.res.flexuralRigidityKNM2, 0)} кН·м²</b><small>βL = {fmt(computed.res.flexuralLengthRatio, 2)} · L₀ = {fmt(computed.res.characteristicLengthM, 2)} м</small></div>
                  <div className="metric-card"><span>Равновесие</span><b>Σr·Δx = {fmt(computed.res.totalReactionKN, 1)} кН</b><small>q·L + P = {fmt(computed.res.totalLoadKN, 1)} кН · невязка {fmt(computed.res.equilibriumErrorPct, 2)} %</small></div>
                </>
              ) : (
                <>
                  <div className="metric-card"><span>Краевое давление p_max</span><b>{fmt(computed.res.maxPressureKPa, 1)} кПа</b><small>1,2·R = {fmt(computed.res.edgeLimitKPa, 1)} кПа · {computed.res.passesEdgePressure ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'} · p_min = {fmt(computed.res.minPressureKPa, 1)} кПа</small></div>
                  <div className="metric-card"><span>Среднее давление p_ср</span><b>{fmt(computed.res.averagePressureKPa, 1)} кПа</b><small>{computed.res.passesAveragePressure ? '≤ R' : '> R'} при R = {efsR} кПа</small></div>
                  <div className="metric-card"><span>Эксцентриситеты и ядро сечения</span><b>{fmt(computed.res.eccentricityXM, 2)} / {fmt(computed.res.eccentricityYM, 2)} м</b><small>ядро B/6 = {fmt(computed.res.kernXM, 2)} м, L/6 = {fmt(computed.res.kernYM, 2)} м · {computed.res.withinKernX && computed.res.withinKernY ? 'в ядре' : 'вне ядра'}</small></div>
                  <div className="metric-card"><span>Контакт подошвы</span><b>{fmt(computed.res.contactFraction * 100, 0)} %</b><small>{computed.res.upliftDetected ? 'частичный отрыв — модель Винклера' : 'полный контакт'}</small></div>
                  <div className="metric-card"><span>Крен плиты i</span><b>{fmt(computed.res.maxTilt, 4)}</b><small>{computed.res.passesTilt ? '≤' : '>'} i_u = {efsTilt} · i_x = {fmt(computed.res.tiltAlongX, 4)}, i_y = {fmt(computed.res.tiltAlongY, 4)}</small></div>
                  <div className="metric-card"><span>Осадка плиты s_max</span><b>{fmt(computed.res.maxSettlementMm, 2)} мм</b><small>{computed.res.passesSettlement ? '≤' : '>'} s_u = {efsSlim} мм · s_min = {fmt(computed.res.minSettlementMm, 2)} мм</small></div>
                </>
              )}
            </div>
          )}
          {renderElasticFoundationDiagrams()}
        </>
      )}

      {mod === 'seismic-sp14' && (
        <>
          <div className="form-grid">
            <CityClimatePicker
              label="Город (СП 14 · сейсмичность)"
              wide
              value={seisCityId || undefined}
              options={CITY_CLIMATE}
              onSelect={city => {
                setSeisCityId(city.id);
                setSeisPoints(effectiveSeismicityPoints(city));
              }}
              placeholder="Например: Сочи, Иркутск, Петропавловск-Камчатский…"
              hint="Балльность подставлена по картам СП 14.13330 (справочно) и доступна для ручной правки."
            />
            <label>Сейсмичность площадки, баллы
              <select value={seisPoints} onChange={e => setSeisPoints(Number(e.target.value) as SeismicityPoints)}>
                <option value={7}>7 баллов (K = 0,10; a ≈ 1 м/с²)</option>
                <option value={8}>8 баллов (K = 0,20; a ≈ 2 м/с²)</option>
                <option value={9}>9 баллов (K = 0,40; a ≈ 4 м/с²)</option>
              </select>
            </label>
            <label>Грунт по сейсмическим свойствам
              <select value={seisSoil} onChange={e => setSeisSoil(e.target.value as SeismicSoilCategory)}>
                {(Object.keys(SEISMIC_SOILS) as SeismicSoilCategory[]).map(id => (
                  <option key={id} value={id}>{SEISMIC_SOILS[id].label} · S = {SEISMIC_SOILS[id].coefficientS.toFixed(1)}</option>
                ))}
              </select>
            </label>
            <label>Тип здания
              <select value={seisBuilding} onChange={e => setSeisBuilding(e.target.value as SeismicBuildingType)}>
                {(Object.keys(SEISMIC_BUILDINGS) as SeismicBuildingType[]).map(id => (
                  <option key={id} value={id}>{SEISMIC_BUILDINGS[id].label} · K_ψ = {SEISMIC_BUILDINGS[id].kPsi.toFixed(1)}</option>
                ))}
              </select>
            </label>
            <label>Число этажей n<input inputMode="numeric" value={seisFloors} onChange={e => setSeisFloors(e.target.value)} /></label>
            <label>Высота этажа h, м<input inputMode="decimal" value={seisFloorH} onChange={e => setSeisFloorH(e.target.value)} /></label>
            <label>Вес одного этажа Q, кН<input inputMode="decimal" value={seisFloorWeight} onChange={e => setSeisFloorWeight(e.target.value)} /></label>
            <label>Размер в плане B (для кручения), м<input inputMode="decimal" value={seisPlanB} onChange={e => setSeisPlanB(e.target.value)} placeholder="пусто — без кручения" /></label>
            <label>Смещение центра жёсткости e_ж, м<input inputMode="decimal" value={seisEcc} onChange={e => setSeisEcc(e.target.value)} /></label>
          </div>
          {selectedSeisCity && (
            <div className="thermal-zone-note" style={{ marginTop: 8 }}>
              {citySeismicityNote(selectedSeisCity)}
            </div>
          )}
          {computed.ok && computed.kind === 'seismic-sp14' && (
            <>
              <div className="metric-grid" style={{ marginTop: 12 }}>
                <div className="metric-card"><span>Период основного тона T₁</span><b>{fmt(computed.res.periodS, 2)} с</b><small>{SEISMIC_BUILDINGS[computed.res.buildingType].label} · c_T = {SEISMIC_BUILDINGS[computed.res.buildingType].periodPerFloorS} с/этаж</small></div>
                <div className="metric-card"><span>Коэффициенты K · S · β · K_ψ</span><b>{fmt(computed.res.coefficientK, 2)} · {fmt(computed.res.coefficientS, 1)} · {fmt(computed.res.beta, 3)} · {fmt(computed.res.kPsi, 1)}</b><small>{computed.res.seismicityPoints} баллов · грунт {computed.res.soilCategory} · β при T₁ = {fmt(computed.res.periodS, 2)} с</small></div>
                <div className="metric-card"><span>Сейсмическая нагрузка в основании V₀</span><b>{fmt(computed.res.baseShearKN, 1)} кН</b><small>M₀ = {fmt(computed.res.baseMomentKNM, 0)} кН·м · эффект. вес {fmt(computed.res.effectiveWeightKN, 0)} кН ({fmt((computed.res.effectiveWeightKN / computed.res.totalWeightKN) * 100, 0)} % от веса здания)</small></div>
                <div className="metric-card"><span>Нагрузка верхнего этажа S{computed.res.floorCount}</span><b>{fmt(computed.res.maxFloorForceKN, 1)} кН</b><small>S₁ = {fmt(computed.res.minFloorForceKN, 1)} кН · Σ S_k = {fmt(computed.res.baseShearKN, 1)} кН</small></div>
                <div className="metric-card"><span>Сочетание с постоянной нагрузкой</span><b>N_пост = {fmt(computed.res.totalWeightKN, 0)} кН</b><small>0,5·V₀ = {fmt(computed.res.verticalSeismicBaseKN, 1)} кН · N_расч в основании = {fmt(computed.res.floors[0].designAxialMaxKN, 1)} / {fmt(computed.res.floors[0].designAxialMinKN, 1)} кН</small></div>
                <div className="metric-card"><span>Габариты и вес здания</span><b>H = {fmt(computed.res.buildingHeightM, 1)} м · {computed.res.floorCount} эт.</b><small>Q = {fmt(computed.res.floorWeightKN, 0)} кН/этаж · полный вес {fmt(computed.res.totalWeightKN, 0)} кН</small></div>
                {computed.res.torsionConsidered && (
                  <div className="metric-card"><span>Кручение (СП 14 п. 5.4, 5.7)</span><b>e_t = {fmt(computed.res.torsionalEccentricityM, 2)} м · M_t = {fmt(computed.res.baseTorsionalMomentKNM, 0)} кН·м</b><small>крайняя рама: V₀,кр = {fmt(computed.res.baseShearKN * computed.res.torsionalShearFactor, 1)} кН (×{fmt(computed.res.torsionalShearFactor, 2)})</small></div>
                )}
              </div>
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Этаж</th><th>Отм., м</th><th>S_k, кН</th><th>V_k, кН</th><th>M_k, кН·м</th><th>N_пост, кН</th><th>N_расч max / min, кН</th></tr></thead>
                  <tbody>
                    {computed.res.floors.slice().reverse().map(f => (
                      <tr key={f.floor}>
                        <td>{f.floor}</td>
                        <td>{fmt(f.elevationM, 1)}</td>
                        <td>{fmt(f.seismicForceKN, 1)}</td>
                        <td>{fmt(f.storyShearKN, 1)}</td>
                        <td>{fmt(f.storyMomentKNM, 1)}</td>
                        <td>{fmt(f.permanentAxialKN, 0)}</td>
                        <td>{fmt(f.designAxialMaxKN, 1)} / {fmt(f.designAxialMinKN, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {renderSeismicDiagrams()}
            </>
          )}
        </>
      )}

      </>)}

      {isBatchScreen && (
      <div>
        <div className="card-title">
          <div>
            <span className="kicker">ПАКЕТНЫЙ РЕЖИМ · ВСЕ ПРОВЕРКИ СП 63 / 16 / 22 / 15 / 2.13130</span>
            <h3>Прогнать проверки сразу по всем элементам</h3>
            <p className="muted-copy">
              Параметры каждой проверки берутся из её модуля (значения по умолчанию или введённые ранее), а нагрузка задаётся для каждого элемента своя.
              Включите «все применимые проверки», чтобы по каждому элементу выполнить все подходящие проверки
              и получить сводную таблицу «проходит / не проходит» по всем видам сразу.
            </p>
          </div>
        </div>
        <div className="form-grid">
          <label>Проверка
            <select value={batchKind} onChange={e => selectBatchKind(e.target.value as BatchCheckKind)}>
              {ALL_BATCH_CHECK_KINDS.map(kind => <option key={kind} value={kind}>{BATCH_CHECK_LABELS[kind]}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={batchAllKinds} onChange={e => { setBatchAllKinds(e.target.checked); setBatchIds([]); setBatchOutcomes(null); }} />
            Все применимые проверки по каждому элементу (сводно по всем видам)
          </label>
          {!batchAllKinds && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={batchShowAll} onChange={e => { setBatchShowAll(e.target.checked); setBatchIds([]); setBatchOutcomes(null); }} />
              Показывать все элементы проекта (не только «{BATCH_CHECK_ELEMENT_HINTS[batchKind]}»)
            </label>
          )}
        </div>
        {batchAllKinds && (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Для каждого элемента выполняются все проверки, подходящие к его типу. Индивидуальная нагрузка из таблицы ниже
            применяется к выбранной в списке проверке, для остальных берутся расчётные значения из их форм.
          </p>
        )}
        {batchKind === 'mounting-loops' && (
          <div className="form-grid" style={{ marginTop: 10 }}>
            <label>Масса изделия G, т<input inputMode="decimal" value={bLoopMass} onChange={e => { setBLoopMass(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Петель по проекту<input inputMode="numeric" value={bLoopCount} onChange={e => { setBLoopCount(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Рабочих петель в расчёте<input inputMode="numeric" value={bLoopWorking} onChange={e => { setBLoopWorking(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Угол ветви от вертикали α, °<input inputMode="decimal" value={bLoopAngle} onChange={e => { setBLoopAngle(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Коэффициент динамичности k_д<input inputMode="decimal" value={bLoopDyn} onChange={e => { setBLoopDyn(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Класс стали петли
              <select value={bLoopGrade} onChange={e => { setBLoopGrade(e.target.value as LoopSteelGrade); setBatchOutcomes(null); }}>
                {(Object.keys(LOOP_STEEL_GRADES) as LoopSteelGrade[]).map(g => (
                  <option key={g} value={g}>{LOOP_STEEL_GRADES[g].label}</option>
                ))}
              </select>
            </label>
            <label>Диаметр петли по проекту, мм<input inputMode="decimal" value={bLoopDia} onChange={e => { setBLoopDia(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Длина анкеровки, мм<input inputMode="decimal" value={bLoopAnchor} onChange={e => { setBLoopAnchor(e.target.value); setBatchOutcomes(null); }} /></label>
          </div>
        )}
        {batchKind === 'lifting-traverse' && (
          <div className="form-grid" style={{ marginTop: 10 }}>
            <label>Масса груза G, т<input inputMode="decimal" value={bTraverseMass} onChange={e => { setBTraverseMass(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Коэффициент динамичности k_д<input inputMode="decimal" value={bTraverseDyn} onChange={e => { setBTraverseDyn(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Длина траверсы (между ветвями), м<input inputMode="decimal" value={bTraverseSpan} onChange={e => { setBTraverseSpan(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Угол ветви от вертикали β, °<input inputMode="decimal" value={bTraverseAngle} onChange={e => { setBTraverseAngle(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Труба траверсы
              <select value={bTraverseTubeId} onChange={e => { setBTraverseTubeId(e.target.value); setBatchOutcomes(null); }}>
                {TRAVERSE_TUBES.map(t => <option key={t.id} value={t.id}>Труба {t.outerMm}×{t.wallMm} мм</option>)}
              </select>
            </label>
            <label>Сталь траверсы
              <select value={bTraverseSteel} onChange={e => { setBTraverseSteel(e.target.value as TraverseSteel); setBatchOutcomes(null); }}>
                {(Object.keys(TRAVERSE_STEELS) as TraverseSteel[]).map(s => (
                  <option key={s} value={s}>{TRAVERSE_STEELS[s].label} · Ry = {TRAVERSE_STEELS[s].ryMPa} МПа</option>
                ))}
              </select>
            </label>
            <label>Высота проушины над осью трубы h, мм<input inputMode="decimal" value={bTraverseEye} onChange={e => { setBTraverseEye(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Катет шва проушины k_f, мм<input inputMode="decimal" value={bTraverseWeldKf} onChange={e => { setBTraverseWeldKf(e.target.value); setBatchOutcomes(null); }} /></label>
            <label>Суммарная длина швов проушины, мм<input inputMode="decimal" value={bTraverseWeldLen} onChange={e => { setBTraverseWeldLen(e.target.value); setBatchOutcomes(null); }} /></label>
          </div>
        )}
        {(batchKind === 'masonry-anchor' || batchKind === 'elastic-strip' || batchKind === 'elastic-slab') && (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Общие параметры этой проверки задаются в форме выбранного модуля выше (анкер в кладку — в «Анкеры и закладные → Анкер в кладку»,
            упругое основание — в «Упругое основание»). Для запуска оставьте отмеченные элементы и нажмите «Прогнать проверку».
          </p>
        )}
        {batchCandidates.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            {batchAllKinds
              ? 'В проекте нет элементов — создайте их в «Проектах и объектах».'
              : `В проекте нет элементов типа «${BATCH_CHECK_ELEMENT_HINTS[batchKind]}» — создайте их в «Проектах и объектах» или включите показ всех элементов.`}
          </p>
        ) : (
          <>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {batchCandidates.map(el => {
                const checked = batchIds.includes(el.id);
                return (
                  <label key={el.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 8px', border: '1px solid var(--border, #334155)', borderRadius: 8 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={e => {
                        setBatchIds(old => (e.target.checked ? [...old, el.id] : old.filter(x => x !== el.id)));
                        setBatchOutcomes(null);
                      }}
                    />
                    <span>{el.code} · {el.name}</span>
                  </label>
                );
              })}
            </div>
            {batchIds.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table className="data-table">
                  <thead><tr><th>Элемент</th><th>Тип</th><th>{batchLoadLabel(batchKind)}{batchAllKinds ? ' (выбранная проверка)' : ''}</th></tr></thead>
                  <tbody>
                    {batchCandidates.filter(el => batchIds.includes(el.id)).map(el => (
                      <tr key={el.id}>
                        <td>{el.code} · {el.name}</td>
                        <td>{el.elementType}</td>
                        <td>
                          <input
                            inputMode="decimal"
                            style={{ width: 96 }}
                            aria-label={`Нагрузка ${el.code}`}
                            value={batchLoads[el.id] ?? batchDefaultLoadText(batchKind)}
                            onChange={e => { const v = e.target.value; setBatchLoads(old => ({ ...old, [el.id]: v })); setBatchOutcomes(null); }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="section-actions" style={{ marginTop: 10 }}>
              <button className="secondary-button" onClick={() => { setBatchIds(batchCandidates.map(e => e.id)); setBatchOutcomes(null); }}>Отметить все ({batchCandidates.length})</button>
              <button className="secondary-button" onClick={() => { setBatchIds([]); setBatchLoads({}); setBatchOutcomes(null); }}>Снять отметки</button>
              <button className="primary-button" disabled={batchIds.length === 0} onClick={runBatchChecks}>
                {batchAllKinds ? `Прогнать все проверки (${batchIds.length} элем.)` : `Прогнать проверку (${batchIds.length} элем.)`}
              </button>
              {batchOutcomes && batchOutcomes.length > 0 && (
                <button className="secondary-button" disabled={batchSaving} onClick={() => void saveBatchChecks()}>
                  <Save size={15} /> {batchSaving ? 'Сохранение…' : 'Сохранить все в «Расчёты»'}
                </button>
              )}
            </div>
          </>
        )}
        {batchOutcomes && batchOutcomes.length > 0 && (
          <>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Проверок выполнено</span><b>{batchOutcomes.length}</b><small>По отмеченным элементам</small></div>
              <div className="metric-card"><span>Проходит</span><b>{batchOutcomes.filter(o => o.passes).length}</b><small>Без замечаний</small></div>
              <div className="metric-card"><span>Не проходит</span><b>{batchOutcomes.filter(o => !o.passes).length}</b><small>Требуется решение</small></div>
              <div className="metric-card"><span>Элементов</span><b>{batchElementRows.length}</b><small>Задействовано в прогоне</small></div>
            </div>
            {batchKindSummary.length > 1 && (
              <>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Сводка по видам проверок</th><th>Проверено</th><th>Проходит</th><th>Не проходит</th><th>Итог</th></tr></thead>
                    <tbody>
                      {batchKindSummary.map(row => (
                        <tr key={row.kind}>
                          <td>{BATCH_CHECK_LABELS[row.kind]}</td>
                          <td>{row.total}</td>
                          <td>{row.passed}</td>
                          <td>{row.failed}</td>
                          <td>
                            <span className={`status-pill ${row.failed === 0 ? 'verified' : 'warning'}`}>
                              {row.failed === 0 ? 'Все проходят' : 'Есть не прошедшие'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Элемент</th>
                        {batchKindSummary.map(row => (
                          <th key={row.kind} title={BATCH_CHECK_LABELS[row.kind]}>{BATCH_CHECK_SHORT_LABELS[row.kind]}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {batchElementRows.map(([elId, el]) => (
                        <tr key={elId}>
                          <td>{el.code} · {el.name}</td>
                          {batchKindSummary.map(row => {
                            const o = batchCellOutcomes.get(`${elId}||${row.kind}`);
                            return (
                              <td key={row.kind} title={o?.headline}>
                                {o ? (
                                  <span className={`status-pill ${o.passes ? 'verified' : 'warning'}`}>
                                    {o.passes ? '✓' : o.error ? '!' : '✗'}
                                  </span>
                                ) : <small className="muted-copy">—</small>}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead><tr><th>Элемент</th><th>Проверка</th><th>Статус</th><th>Результат</th></tr></thead>
                <tbody>
                  {batchOutcomes.map(o => (
                    <tr key={`${o.elementId}||${o.kind}`}>
                      <td>{o.code} · {o.name}</td>
                      <td>{BATCH_CHECK_LABELS[o.kind]}</td>
                      <td><span className={`status-pill ${o.passes ? 'verified' : 'warning'}`}>{o.passes ? 'Проходит' : o.error ? 'Ошибка данных' : 'Не проходит'}</span></td>
                      <td><small>{o.headline}</small></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {batchOutcomes.some(o => !o.passes) && (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Не прошедшие проверку ({batchOutcomes.filter(o => !o.passes).length}):</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {batchOutcomes.filter(o => !o.passes).map(o => (
                    <li key={`${o.elementId}||${o.kind}`}>{o.code} · {o.name} · {BATCH_CHECK_SHORT_LABELS[o.kind]}: {o.headline}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
      )}

      {!isBatchScreen && (<>
      {!computed.ok ? (
        <div className="project-form-errors" style={{ marginTop: 14 }}><p>{computed.error}</p></div>
      ) : (
        <>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data-table">
              <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
              <tbody>
                {computed.res.steps.map((s, idx) => (
                  <tr key={idx}>
                    <td>{s.stepTitle}</td>
                    <td><code>{s.formula}</code>{'substitution' in s && s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td>
                    <td><b>{s.result}</b></td>
                    <td>{s.clauseRef ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {'warnings' in computed.res && Array.isArray(computed.res.warnings) && computed.res.warnings.length > 0 && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              <b>Допущения и предупреждения:</b>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                {computed.res.warnings.map((w: string, i: number) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}
          <div className="section-actions" style={{ marginTop: 12 }}>
            <button className="secondary-button" onClick={() => void exportModule('docx', false)}><FileText size={15} /> Word (.docx)</button>
            <button className="secondary-button" onClick={() => void exportModule('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
            <button className="secondary-button" onClick={() => void exportReport('docx')}><FileText size={15} /> Отчёт</button>
            <button className="secondary-button" onClick={() => void exportReport('pdf')}><FileText size={15} /> Отчёт PDF</button>
            <button className="secondary-button" onClick={() => void exportModule('docx', true)}><Send size={15} /> На ноутбук</button>
            <button className="primary-button" disabled={saving || !effectiveProjId} onClick={() => void saveCalc()}>
              <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
            </button>
          </div>
        </>
      )}
      </>)}
    </section>
  );
}
