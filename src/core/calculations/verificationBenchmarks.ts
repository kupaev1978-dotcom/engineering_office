import {
  calculateSp50MoistureSection8,
  calculateSp50_2024RequiredR,
  calculateThermalBridgesAndVor,
  calculateWallThermalSp50,
  deriveSp50MoistureClimateFromCity,
  SP131_2025_CITIES,
} from '../field/buildingModules';
import { solveBeamBending } from '../structural/beamBending';
import { analyzeFrame2DCase } from '../structural/frameSolver2d';
import { assembleAxialStiffnessMatrix } from '../structural/axialSolver';
import { analyzeAxialModel } from '../structural/axialAnalysis';
import { checkFootingBearing, checkSteelColumnBuckling } from '../structural/normChecks';
import { checkRcColumnEccentric, checkRcSlabTwoWay } from '../structural/loadsAndElements';
import { checkMasonryPier } from '../structural/masonryChecks';
import { checkFireResistance } from '../structural/fireResistance';
import { calculateVentilationAirExchange } from '../field/ventilation';
import { calculateRoomHeatLossAndRadiators } from '../field/heatLossRadiators';
import type { StructuralModel } from '../structural/model';
import type { LoadAction, LoadCase } from '../loads/model';
import type { StructuralLoadAssignment } from '../structural/loadAssignments';

export interface VerificationBenchmarkCase {
  id: string;
  domain:
    | 'thermal-sp50'
    | 'beam-euler'
    | 'frame-2d'
    | 'axial-truss'
    | 'stability-sp16'
    | 'rc-slab'
    | 'rc-column'
    | 'masonry-sp15'
    | 'foundation-sp22'
    | 'fire-sp2'
    | 'ventilation-sp60';
  title: string;
  referenceSource: string;
  expectedValue: number;
  actualValue: number;
  unit: string;
  tolerance: number;
  absError: number;
  relErrorPct: number | null;
  passed: boolean;
  notes?: string;
}

export interface VerificationBenchmarkSuiteReport {
  suiteVersion: string;
  total: number;
  passedCount: number;
  failedCount: number;
  allPassed: boolean;
  cases: VerificationBenchmarkCase[];
}

const TS = '2026-12-15T00:00:00.000Z';

function makeCase(args: {
  id: string;
  domain: VerificationBenchmarkCase['domain'];
  title: string;
  referenceSource: string;
  expectedValue: number;
  actualValue: number;
  unit: string;
  tolerance: number;
  notes?: string;
}): VerificationBenchmarkCase {
  const absError = Math.abs(args.actualValue - args.expectedValue);
  const relErrorPct = Math.abs(args.expectedValue) > 1e-12
    ? (absError / Math.abs(args.expectedValue)) * 100
    : null;
  return {
    ...args,
    absError,
    relErrorPct,
    passed: Number.isFinite(args.actualValue) && absError <= args.tolerance,
  };
}

/**
 * Набор эталонных верификационных примеров (итерация 2.5.5) для проверки расчётных ядер:
 * теплотехника СП 50.13330.2024 + СП 131.13330.2025, балки Бернулли, 2D рамы (шарниры/температура),
 * 2D осевые фермы и устойчивость сжатой стойки СП 16.
 */
export function runVerificationBenchmarkSuite(): VerificationBenchmarkSuiteReport {
  const cases: VerificationBenchmarkCase[] = [];

  // --- 1. ТЕПЛОТЕХНИКА (СП 50.13330.2024 + СП 131.13330.2025) ---
  const msk = SP131_2025_CITIES.find(c => c.id === 'msk')!;
  const mskReqWall = calculateSp50_2024RequiredR({
    tempInsideC: 20,
    tOtC: msk.tOt8C,
    zOtDays: msk.zOt8Days,
    enclosureType: 'wall',
    buildingCategory: 'cat1-residential',
    mpFactor: 1.0,
  });
  // ГСОП = (20 - (-1.7)) * 202 = 4383.4; R_base = 0.00035 * 4383.4 + 1.4 = 2.93419
  cases.push(makeCase({
    id: 'TH-01',
    domain: 'thermal-sp50',
    title: 'Москва, наружная стена: нормируемое Rтр (табл. 3 СП 50.13330.2024)',
    referenceSource: 'СП 50.13330.2024 ф. (5.1) + табл. 3 (ГСОП=4383.4 °C·сут)',
    expectedValue: 0.00035 * ((20 - msk.tOt8C) * msk.zOt8Days) + 1.4,
    actualValue: mskReqWall.rNormRequired,
    unit: 'м²·°C/Вт',
    tolerance: 0.01,
  }));

  const roofCat2 = calculateSp50_2024RequiredR({
    tempInsideC: 20,
    tOtC: 0,
    zOtDays: 240, // ГСОП = 4800 -> между 4000 (2.8) и 6000 (3.4) => 3.04
    enclosureType: 'roof',
    buildingCategory: 'cat2-public',
    mpFactor: 1.0,
  });
  cases.push(makeCase({
    id: 'TH-02',
    domain: 'thermal-sp50',
    title: 'Покрытие обществ. здания: интерполяция табл. 3 при ГСОП=4800',
    referenceSource: 'СП 50.13330.2024 табл. 3 (узлы 4000→2.8 и 6000→3.4)',
    expectedValue: 3.04,
    actualValue: roofCat2.rBaseRequired,
    unit: 'м²·°C/Вт',
    tolerance: 1e-3,
  }));

  const wallMsk = calculateWallThermalSp50({
    layers: [
      { name: 'Штукатурка 20 мм', thicknessMm: 20, lambdaWMK: 0.81, muMgMhPa: 0.12, densityKgM3: 1600, deltaWMaxPct: 2, hatch: 'plaster' },
      { name: 'ГБ D500 300 мм', thicknessMm: 300, lambdaWMK: 0.162, muMgMhPa: 0.11, densityKgM3: 500, deltaWMaxPct: 6, hatch: 'aerated' },
      { name: 'Минвата 100 мм', thicknessMm: 100, lambdaWMK: 0.044, muMgMhPa: 0.32, densityKgM3: 100, deltaWMaxPct: 3, hatch: 'insulation' },
    ],
    tempInsideC: 20,
    tempOutsideC: -23,
    relHumidityInsidePct: 55,
    relHumidityOutsidePct: 82,
    requiredRM2KW: mskReqWall.rNormRequired,
    alphaInside: 8.7,
    alphaOutside: 23,
    homogeneityFactorR: 1.0,
    enclosureType: 'wall',
    moistureClimate: deriveSp50MoistureClimateFromCity(msk),
  });
  // R_усл = 1/8.7 + 0.02/0.81 + 0.3/0.162 + 0.1/0.044 + 1/23 = 4.3077
  const expectedR0 = 1 / 8.7 + 0.02 / 0.81 + 0.3 / 0.162 + 0.1 / 0.044 + 1 / 23;
  cases.push(makeCase({
    id: 'TH-03',
    domain: 'thermal-sp50',
    title: 'Многослойная стена: термическое сопротивление R0 (Москва)',
    referenceSource: 'СП 50.13330.2024 ф. (5.4): 1/αв + Σδ/λ + 1/αн',
    expectedValue: expectedR0,
    actualValue: wallMsk.rTotal,
    unit: 'м²·°C/Вт',
    tolerance: 1e-4,
  }));

  const soc = SP131_2025_CITIES.find(c => c.id === 'aer')!;
  const sec8Soc = calculateSp50MoistureSection8({
    enclosureType: 'wall',
    tempInsideC: 20,
    relHumidityInsidePct: 55,
    layers: [
      { name: 'Штукатурка', thicknessMm: 20, lambdaWMK: 0.81, muMgMhPa: 0.12, densityKgM3: 1600, deltaWMaxPct: 2, hatch: 'plaster' },
      { name: 'ГБ D500', thicknessMm: 300, lambdaWMK: 0.162, muMgMhPa: 0.11, densityKgM3: 500, deltaWMaxPct: 6, hatch: 'aerated' },
    ],
    climate: deriveSp50MoistureClimateFromCity(soc),
  });
  cases.push(makeCase({
    id: 'TH-04',
    domain: 'thermal-sp50',
    title: 'Сочи (влажная, без отр. t): период влагонакопления z0 = 0',
    referenceSource: 'СП 50.13330.2024 разд. 8 / СП 131.13330.2025 табл. 7.1',
    expectedValue: 0,
    actualValue: sec8Soc.applicable ? 1 : 0,
    unit: 'флаг',
    tolerance: 0,
  }));

  // --- 2. АНАЛИТИЧЕСКИЕ БАЛКИ ЭЙЛЕРА–БЕРНУЛЛИ ---
  // BM-01: Простая шарнирная балка q = 12 кН/м, L = 6 м, EI = 200000*1000 * 8e-5 = 16000 кН*м^2
  const bm1 = solveBeamBending({
    spanM: 6,
    supportKind: 'pinned-pinned',
    uniformLoadKNM: 12,
    elasticModulusMPa: 200000,
    inertiaM4: 8e-5,
    sampleCount: 120,
  });
  const EI1 = 200000 * 1000 * 8e-5;
  cases.push(makeCase({
    id: 'BM-01',
    domain: 'beam-euler',
    title: 'Шарнирная балка с q=12 кН/м, L=6 м: момент M_max = qL²/8',
    referenceSource: 'Сопротивление материалов: балка на двух опорах',
    expectedValue: (12 * 36) / 8, // 54 кН*м
    actualValue: bm1.maxAbsMomentKNM,
    unit: 'кН·м',
    tolerance: 1e-3,
  }));
  cases.push(makeCase({
    id: 'BM-02',
    domain: 'beam-euler',
    title: 'Шарнирная балка с q=12 кН/м, L=6 м: прогиб w_max = 5qL⁴/(384EI)',
    referenceSource: 'Сопротивление материалов: прогиб в середине пролёта',
    expectedValue: ((5 * 12 * 6 ** 4) / (384 * EI1)) * 1000,
    actualValue: bm1.maxAbsDeflectionMm,
    unit: 'мм',
    tolerance: 1e-3,
  }));

  // BM-03: Консоль L=3 м, P=20 кН на конце
  const bm2 = solveBeamBending({
    spanM: 3,
    supportKind: 'cantilever',
    uniformLoadKNM: 0,
    pointLoads: [{ id: 'p', positionM: 3, forceKN: 20 }],
    elasticModulusMPa: 200000,
    inertiaM4: 5e-5,
    sampleCount: 80,
  });
  const EI2 = 200000 * 1000 * 5e-5;
  cases.push(makeCase({
    id: 'BM-03',
    domain: 'beam-euler',
    title: 'Консольная балка L=3 м с силой P=20 кН на конце: прогиб PL³/(3EI)',
    referenceSource: 'Сопротивление материалов: консоль под сосредоточенной силой',
    expectedValue: ((20 * 27) / (3 * EI2)) * 1000,
    actualValue: bm2.maxAbsDeflectionMm,
    unit: 'мм',
    tolerance: 1e-3,
  }));

  // BM-04: Жёстко защемлённая балка с двух сторон q=24 кН/м, L=4 м => M_A = -qL²/12 = -32 кН*м
  const bm3 = solveBeamBending({
    spanM: 4,
    supportKind: 'fixed-fixed',
    uniformLoadKNM: 24,
    elasticModulusMPa: 200000,
    inertiaM4: 6e-5,
    sampleCount: 100,
  });
  cases.push(makeCase({
    id: 'BM-04',
    domain: 'beam-euler',
    title: 'Защемлённая балка L=4 м, q=24 кН/м: опорный момент -qL²/12',
    referenceSource: 'Строительная механика: таблица балки с двумя заделками',
    expectedValue: -(24 * 16) / 12,
    actualValue: bm3.momentLeftKNM,
    unit: 'кН·м',
    tolerance: 1e-3,
  }));

  // --- 3. 2D РАМЫ МКЭ (неразрезная с шарниром, температурный защемлённый стержень) ---
  // FR-01: Двухпролётная балка A(0)-B(4)-C(8) с шарниром на B (узел B закреплён по Y, пролёт AB с endHinge => M_B=0, два пролёта работают независимо => R_A = qL/2 = 20 кН)
  const beamHingeModel: StructuralModel = {
    id: 'bm-hinge', projectId: 'bench', name: 'Шарнирная балка 2x4м', description: '', revision: 1, createdAt: TS, updatedAt: TS,
    nodes: [
      { id: 'A', modelId: 'bm-hinge', name: 'A', x: 0, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      { id: 'B', modelId: 'bm-hinge', name: 'B', x: 4, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      { id: 'C', modelId: 'bm-hinge', name: 'C', x: 8, y: 0, z: 0, createdAt: TS, updatedAt: TS },
    ],
    members: [
      { id: 'AB', modelId: 'bm-hinge', name: 'AB', startNodeId: 'A', endNodeId: 'B', kind: 'beam', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 4000, inertiaMm4: 8e7, startHinge: false, endHinge: true, createdAt: TS, updatedAt: TS },
      { id: 'BC', modelId: 'bm-hinge', name: 'BC', startNodeId: 'B', endNodeId: 'C', kind: 'beam', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 4000, inertiaMm4: 8e7, startHinge: true, endHinge: false, createdAt: TS, updatedAt: TS },
    ],
    supports: [
      { id: 'sA', modelId: 'bm-hinge', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
      { id: 'sB', modelId: 'bm-hinge', nodeId: 'B', kind: 'roller-y', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
      { id: 'sC', modelId: 'bm-hinge', nodeId: 'C', kind: 'roller-y', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
    ],
  };
  const lcFr: LoadCase = { id: 'lc-fr', projectId: 'bench', name: 'q=10', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: TS, updatedAt: TS, revision: 1 };
  const actFr: LoadAction[] = [
    { id: 'a-fr', loadCaseId: 'lc-fr', projectId: 'bench', elementId: null, name: 'q', distribution: 'line', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: TS, updatedAt: TS, revision: 1 },
  ];
  const asgFr: StructuralLoadAssignment[] = [
    { id: 'as-ab', projectId: 'bench', structuralModelId: 'bm-hinge', loadCaseId: 'lc-fr', loadActionId: 'a-fr', targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q', sourceRevision: 1, note: '', createdAt: TS, updatedAt: TS, revision: 1 },
    { id: 'as-bc', projectId: 'bench', structuralModelId: 'bm-hinge', loadCaseId: 'lc-fr', loadActionId: 'a-fr', targetKind: 'member', targetId: 'BC', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'q', sourceRevision: 1, note: '', createdAt: TS, updatedAt: TS, revision: 1 },
  ];
  const fr1 = analyzeFrame2DCase(beamHingeModel, lcFr, actFr, asgFr);
  cases.push(makeCase({
    id: 'FR-01',
    domain: 'frame-2d',
    title: 'Двухпролётная балка с врезным шарниром на опоре B: реакция R_A = qL/2',
    referenceSource: 'Статика / статическая конденсация шарнира (M_B = 0)',
    expectedValue: 20,
    actualValue: fr1.ok ? fr1.result.reactions[0].ryKN : NaN,
    unit: 'кН',
    tolerance: 1e-4,
  }));

  // FR-02: Защемлённый с двух сторон стержень под нагревом ΔT = +40°C => N = -EA * α * ΔT
  const thermBarModel: StructuralModel = {
    id: 'th-bar', projectId: 'bench', name: 'Защемлённый стержень', description: '', revision: 1, createdAt: TS, updatedAt: TS,
    nodes: [
      { id: 'N1', modelId: 'th-bar', name: 'N1', x: 0, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      { id: 'N2', modelId: 'th-bar', name: 'N2', x: 5, y: 0, z: 0, createdAt: TS, updatedAt: TS },
    ],
    members: [
      { id: 'M1', modelId: 'th-bar', name: 'M1', startNodeId: 'N1', endNodeId: 'N2', kind: 'beam', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 2000, inertiaMm4: 1e7, createdAt: TS, updatedAt: TS },
    ],
    supports: [
      { id: 'S1', modelId: 'th-bar', nodeId: 'N1', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: TS, updatedAt: TS },
      { id: 'S2', modelId: 'th-bar', nodeId: 'N2', kind: 'fixed', ux: true, uy: true, uz: false, rx: false, ry: false, rz: true, createdAt: TS, updatedAt: TS },
    ],
  };
  const lcEmpty: LoadCase = { id: 'lc-empty', projectId: 'bench', name: 'Темп', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: TS, updatedAt: TS, revision: 1 };
  const frTherm = analyzeFrame2DCase(thermBarModel, lcEmpty, [], [], [{ deltaTAxialC: 40, alphaPerC: 1.2e-5 }]);
  // EA = 200000e3 * 2000e-6 = 400000 кН; N = -400000 * 1.2e-5 * 40 = -192 кН
  cases.push(makeCase({
    id: 'FR-02',
    domain: 'frame-2d',
    title: 'Температурное сжатие защемлённого стержня ΔT=+40°C: N = −EAαΔT',
    referenceSource: 'Термоупругость: осевое защемление (200 ГПа, 20 см², α=1.2e-5)',
    expectedValue: -192,
    actualValue: frTherm.ok ? frTherm.result.memberDiagrams[0].axialStartKN : NaN,
    unit: 'кН',
    tolerance: 1e-4,
  }));

  // --- 4. ОСЕВАЯ ФЕРМА МКЭ ---
  // AX-01: Симметричная треугольная ферма пролётом 6 м (0..6), вершина (3, 4), сила P=-80 кН в вершине.
  // sin(alpha) = 4 / 5 = 0.8 -> сжатие в каждом раскосе N = -80 / (2 * 0.8) = -50 кН = -50000 Н.
  const trussModel: StructuralModel = {
    id: 'truss-3', projectId: 'bench', name: 'Треугольная ферма', description: '', revision: 1, createdAt: TS, updatedAt: TS,
    nodes: [
      { id: 'L', modelId: 'truss-3', name: 'L', x: 0, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      { id: 'R', modelId: 'truss-3', name: 'R', x: 6, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      { id: 'T', modelId: 'truss-3', name: 'T', x: 3, y: 4, z: 0, createdAt: TS, updatedAt: TS },
    ],
    members: [
      { id: 'LR', modelId: 'truss-3', name: 'Затяжка', startNodeId: 'L', endNodeId: 'R', kind: 'bar', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 1500, inertiaMm4: null, createdAt: TS, updatedAt: TS },
      { id: 'LT', modelId: 'truss-3', name: 'Раскос 1', startNodeId: 'L', endNodeId: 'T', kind: 'bar', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 1500, inertiaMm4: null, createdAt: TS, updatedAt: TS },
      { id: 'RT', modelId: 'truss-3', name: 'Раскос 2', startNodeId: 'R', endNodeId: 'T', kind: 'bar', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 1500, inertiaMm4: null, createdAt: TS, updatedAt: TS },
    ],
    supports: [
      { id: 'sL', modelId: 'truss-3', nodeId: 'L', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
      { id: 'sR', modelId: 'truss-3', nodeId: 'R', kind: 'roller-y', ux: false, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
    ],
  };
  const actTruss: LoadAction[] = [
    { id: 'a-p', loadCaseId: 'lc-fr', projectId: 'bench', elementId: null, name: 'P', distribution: 'point', value: 80, unit: 'kN', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: TS, updatedAt: TS, revision: 1 },
  ];
  const asgTruss: StructuralLoadAssignment[] = [
    { id: 'as-t', projectId: 'bench', structuralModelId: 'truss-3', loadCaseId: 'lc-fr', loadActionId: 'a-p', targetKind: 'node', targetId: 'T', assignmentKind: 'nodal-force', sourceValue: 80, sourceUnit: 'kN', value: 80, unit: 'kN', axis: 'y', sign: -1, sourceName: 'P', sourceRevision: 1, note: '', createdAt: TS, updatedAt: TS, revision: 1 },
  ];
  const asmTruss = assembleAxialStiffnessMatrix(trussModel, '2d');
  const axRes = asmTruss.ok ? analyzeAxialModel(asmTruss.assembly, trussModel, lcFr, actTruss, asgTruss) : null;
  cases.push(makeCase({
    id: 'AX-01',
    domain: 'axial-truss',
    title: 'Треугольная ферма 6×4 м, P=80 кН: усилие сжатия раскоса',
    referenceSource: 'Метод вырезания узлов: N = −P / (2·sin α) = −50 кН',
    expectedValue: -50000,
    actualValue: axRes && axRes.ok ? axRes.result.memberForces[1].axialForceStartN : NaN,
    unit: 'Н',
    tolerance: 1e-2,
  }));
  cases.push(makeCase({
    id: 'AX-02',
    domain: 'axial-truss',
    title: 'Треугольная ферма 6×4 м, P=80 кН: усилие растяжения затяжки',
    referenceSource: 'Метод вырезания узлов: N = +50·cos α = +30 кН',
    expectedValue: 30000,
    actualValue: axRes && axRes.ok ? axRes.result.memberForces[0].axialForceStartN : NaN,
    unit: 'Н',
    tolerance: 1e-2,
  }));

  // --- 5. УСТОЙЧИВОСТЬ СЖАТОЙ СТОЙКИ (СП 16 / ЭЙЛЕР) ---
  // При большой гибкости (λ_bar >> 1, например λ = 150) φ*Ry*A -> асимптотике Эйлера N_cr = π²EI / l_ef²
  const eMPa = 206000;
  const areaCm2 = 42.0; // двутавр 30Б1
  const iminCm4 = 578;
  const lefM = 5.56; // i_min = sqrt(578/42) = 3.709 см => λ = 556 / 3.709 = 150
  const buck = checkSteelColumnBuckling({
    axialForceKN: 100,
    effectiveLengthM: lefM,
    areaCm2,
    inertiaMinCm4: iminCm4,
    ryMPa: 240,
    curve: 'b',
    elasticModulusMPa: eMPa,
  });
  const expectedSlenderness = (lefM * 100) / Math.sqrt(iminCm4 / areaCm2);
  cases.push(makeCase({
    id: 'ST-01',
    domain: 'stability-sp16',
    title: 'Сжатая стойка СП 16: геометрическая гибкость λ = l_ef / i_min',
    referenceSource: 'СП 16.13330 п. 7.1.3',
    expectedValue: expectedSlenderness,
    actualValue: buck.slenderness,
    unit: '—',
    tolerance: 1e-4,
  }));

  const eulerNcrKN = (Math.PI ** 2 * (eMPa * 1000) * (iminCm4 * 1e-8)) / (lefM ** 2);
  const actualCritLoadKN = (buck.criticalStressMPa * areaCm2) / 10;
  cases.push(makeCase({
    id: 'ST-02',
    domain: 'stability-sp16',
    title: 'Сжатая стойка (гибкость λ≈150): крит. сила СП 16 в доле 0.72..0.90 от Эйлера',
    referenceSource: `СП 16 табл. 7 (кривая b) vs N_Эйлера=${eulerNcrKN.toFixed(1)} кН`,
    expectedValue: 1,
    actualValue: actualCritLoadKN > 0.72 * eulerNcrKN && actualCritLoadKN < 0.90 * eulerNcrKN ? 1 : 0,
    unit: 'проверка',
    tolerance: 0,
    notes: `φ=${buck.phi.toFixed(3)}, N_cr,СП16=${actualCritLoadKN.toFixed(1)} кН vs N_Эйлер=${eulerNcrKN.toFixed(1)} кН`,
  }));

  // --- 6. ТЕПЛОПРОВОДНЫЕ ВКЛЮЧЕНИЯ И УПРУГИЕ ОПОРЫ (2.5.5) ---
  const bridge = calculateThermalBridgesAndVor({
    rConditionalM2KW: 4.0,
    requiredRM2KW: 3.0,
    tempInsideC: 20,
    tempOutsideC: -23,
    dewPointC: 10.7,
    facadeAreaM2: 100,
    slabJointLengthM: 20,
    slabJointOption: 'custom',
    customSlabPsiWPerMK: 0.25,
    windowRevealLengthM: 0,
    pointFastenersCount: 0,
    layers: [],
  });
  // U_пр = 1/4.0 + (0.25 * 20)/100 = 0.25 + 0.05 = 0.30 => R0^пр = 1/0.30 = 3.3333
  cases.push(makeCase({
    id: 'TH-05',
    domain: 'thermal-sp50',
    title: 'Приведённое R0^пр с линейным мостиком холода ψ·l/A',
    referenceSource: 'СП 50.13330.2024 ф. (5.2): 1 / (1/4.0 + 0.25·20/100)',
    expectedValue: 1 / 0.3,
    actualValue: bridge.rReducedM2KW,
    unit: 'м²·°C/Вт',
    tolerance: 1e-4,
  }));

  // Упругая опора: вертикальный стержень / консоль L=4м с пролётной силой P=-20 кН на x=2м и упругой опорой ky=10000 кН/м на конце B
  const springModel: StructuralModel = {
    id: 'spr-m', projectId: 'bench', name: 'Балка на упругой опоре', description: '', revision: 1, createdAt: TS, updatedAt: TS,
    nodes: [
      { id: 'N1', modelId: 'spr-m', name: 'N1', x: 0, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      { id: 'N2', modelId: 'spr-m', name: 'N2', x: 4, y: 0, z: 0, createdAt: TS, updatedAt: TS },
    ],
    members: [
      { id: 'B1', modelId: 'spr-m', name: 'B1', startNodeId: 'N1', endNodeId: 'N2', kind: 'beam', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 5e7, createdAt: TS, updatedAt: TS },
    ],
    supports: [
      { id: 'S1', modelId: 'spr-m', nodeId: 'N1', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
      { id: 'S2', modelId: 'spr-m', nodeId: 'N2', kind: 'custom', ux: false, uy: false, uz: false, rx: false, ry: false, rz: false, springKyKNPerM: 10000, createdAt: TS, updatedAt: TS },
    ],
  };
  const sprOut = analyzeFrame2DCase(springModel, lcEmpty, [], [], [], [{ memberId: 'B1', xM: 2, axis: 'global-y', forceKN: -20 }]);
  cases.push(makeCase({
    id: 'FR-03',
    domain: 'frame-2d',
    title: 'Балка с пролётной силой P=−20 кН и упругой опорой ky=10000 кН/м: реакция Ry2 = 10 кН',
    referenceSource: 'Равновесие симметричной балки на податливой опоре (uy2 = −R/ky = −1 мм)',
    expectedValue: 10,
    actualValue: sprOut.ok ? sprOut.result.reactions[1].ryKN : NaN,
    unit: 'кН',
    tolerance: 1e-4,
  }));

  // --- 7. ЖБ ПЛИТА И КОЛОННА, КЛАДКА, ОСНОВАНИЕ, ОГНЕСТОЙКОСТЬ, ВЕНТИЛЯЦИЯ И ТЕПЛОПОТЕРИ ---
  const slabBench = checkRcSlabTwoWay({
    spanXM: 4.5, spanYM: 6.0, thicknessMm: 200, coverMm: 30,
    designLoadKPa: 11, supportMode: 'four-sides', concreteClass: 'B25', rebarGrade: 'A500C',
  });
  const slabRatio4 = (6.0 / 4.5) ** 4;
  const slabKx = slabRatio4 / (1 + slabRatio4);
  cases.push(makeCase({
    id: 'SL-01',
    domain: 'rc-slab',
    title: 'Плита 4,5×6 м по контуру, q=11 кПа: момент Mx = kx·q·lx²/8',
    referenceSource: 'СП 63.13330 п. 8.1 (коэффициенты Маркуса для плиты по контуру)',
    expectedValue: (slabKx * 11 * 4.5 ** 2) / 8,
    actualValue: slabBench.mxKNMPerM,
    unit: 'кН·м/м',
    tolerance: 1e-3,
  }));
  cases.push(makeCase({
    id: 'SL-02',
    domain: 'rc-slab',
    title: 'Плита B25 h=200 мм: момент трещинообразования M_crc = Rbt,ser·1,3·b·h²/6',
    referenceSource: 'СП 63.13330 п. 8.2.5–8.2.6 (Rbt,ser=1,55 МПа, W_пл=1,3·b·h²/6)',
    expectedValue: (1.55 * 1.3 * 1000 * 200 ** 2) / 6 / 1e6,
    actualValue: slabBench.crackingMomentKNM,
    unit: 'кН·м/м',
    tolerance: 0.1,
  }));

  const rcColumnBench = checkRcColumnEccentric({
    axialForceKN: 1200, momentKNM: 80, widthMm: 400, heightMm: 400,
    effectiveLengthM: 4.0, coverMm: 40, concreteClass: 'B25', rebarGrade: 'A500C',
    providedTotalAsMm2: 3000,
  });
  cases.push(makeCase({
    id: 'RC-01',
    domain: 'rc-column',
    title: 'Колонна 400×400, N=1200 кН, M=80 кН·м: расчётный эксцентриситет e0 = max(M/N; ea)',
    referenceSource: 'СП 63.13330 п. 8.1.15',
    expectedValue: Math.max((80 * 1000) / 1200, Math.max(400 / 30, (4.0 * 1000) / 600, 10)),
    actualValue: rcColumnBench.e0Mm,
    unit: 'мм',
    tolerance: 1e-3,
  }));
  cases.push(makeCase({
    id: 'RC-02',
    domain: 'rc-column',
    title: 'Колонна 400×400: минимальное общее армирование 0,002·b·h',
    referenceSource: 'СП 63.13330 п. 10.3',
    expectedValue: 0.002 * 400 * 400,
    actualValue: rcColumnBench.minTotalAsMm2,
    unit: 'мм²',
    tolerance: 0.5,
  }));

  const masonryBench = checkMasonryPier({
    material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
    wallHeightM: 3.3, support: 'floor', axialForceKN: 420, momentKNM: 0,
  });
  cases.push(makeCase({
    id: 'MS-01',
    domain: 'masonry-sp15',
    title: 'Простенок 1200×380, H=3,3 м с перекрытиями: расчётная длина l0 = 0,9H',
    referenceSource: 'СП 15.13330.2020 п. 7.7',
    expectedValue: 0.9 * 3.3,
    actualValue: masonryBench.effectiveLengthM,
    unit: 'м',
    tolerance: 1e-3,
  }));
  cases.push(makeCase({
    id: 'MS-02',
    domain: 'masonry-sp15',
    title: 'Простенок 1200×380 из кирпича R=1,5 МПа: N_ult = mg·φ·R·A',
    referenceSource: 'СП 15.13330.2020 п. 7.7, табл. 7.1 (φ≈0,924)',
    expectedValue: (0.9237 * 1.5 * 1200 * 380) / 1000,
    actualValue: masonryBench.capacityKN,
    unit: 'кН',
    tolerance: 2,
  }));

  const footingBench = checkFootingBearing({
    verticalLoadKN: 600, momentXKNM: 50, momentYKNM: 0,
    widthBM: 2.0, lengthLM: 2.0, depthM: 1.5, soilResistanceKPa: 220,
  });
  cases.push(makeCase({
    id: 'FD-01',
    domain: 'foundation-sp22',
    title: 'Фундамент 2×2 м, d=1,5 м, N=600 кН: среднее давление p_avg = (N+γ·A·d)/A',
    referenceSource: 'СП 22.13330 п. 5.6.26 (γ=20 кН/м³)',
    expectedValue: (600 + 20 * 2 * 2 * 1.5) / 4,
    actualValue: footingBench.pAvgKPa,
    unit: 'кПа',
    tolerance: 1e-4,
  }));
  cases.push(makeCase({
    id: 'FD-02',
    domain: 'foundation-sp22',
    title: 'Фундамент 2×2 м, Mx=50 кН·м: краевое давление p_max = p_avg + Mx/Wx',
    referenceSource: 'СП 22.13330 п. 5.6.26 (Wx=L·B²/6=1,333 м³)',
    expectedValue: 180 + 50 / ((2 * 2 ** 2) / 6),
    actualValue: footingBench.pMaxKPa,
    unit: 'кПа',
    tolerance: 1e-4,
  }));

  const fireBench = checkFireResistance({
    memberKind: 'rc-slab', buildingDegree: 'II', loadUtilization: 0.7,
    thicknessMm: 120, axisDistanceMm: 30,
  });
  cases.push(makeCase({
    id: 'FI-01',
    domain: 'fire-sp2',
    title: 'Перекрытие здания II степени огнестойкости: требуемый предел REI45',
    referenceSource: 'СП 2.13130 табл. 21',
    expectedValue: 45,
    actualValue: fireBench.requiredRatingMin,
    unit: 'мин',
    tolerance: 1e-6,
  }));
  cases.push(makeCase({
    id: 'FI-02',
    domain: 'fire-sp2',
    title: 'Плита h=120 мм, a=30 мм, η_fi=0,7: табличный предел R_факт = 120 мин',
    referenceSource: 'СП 468.1325800.2019 (табличная интерполяция)',
    expectedValue: 120,
    actualValue: fireBench.actualResistanceMin,
    unit: 'мин',
    tolerance: 1e-6,
  }));

  const ventilationBench = calculateVentilationAirExchange({
    supplyTempC: 18, extractTempC: 26, maxVelocityMS: 4, localLossCoeff: 2,
    rooms: [{
      id: 'r1', name: '101 · Кабинет', volumeM3: 48, supplyAch: 3, exhaustAch: 3,
      heatGainW: 300, ductLengthM: 12,
    }],
  });
  cases.push(makeCase({
    id: 'VN-01',
    domain: 'ventilation-sp60',
    title: 'Помещение V=48 м³, кратность 3: расход по кратностям L_кр = n·V',
    referenceSource: 'СП 60.13330 (воздухообмен по кратностям)',
    expectedValue: 3 * 48,
    actualValue: ventilationBench.rooms[0].supplyFlowM3PerHour,
    unit: 'м³/ч',
    tolerance: 1e-6,
  }));
  cases.push(makeCase({
    id: 'VN-02',
    domain: 'ventilation-sp60',
    title: 'Теплоизбытки 300 Вт, Δt=8 °C: расход L_теп = 3,6·Q/(ρ·c·Δt)',
    referenceSource: 'СП 60.13330 (ρ=1,2 кг/м³, c=1,005 кДж/(кг·°C))',
    expectedValue: (3.6 * 300) / (1.2 * 1.005 * 8),
    actualValue: ventilationBench.rooms[0].heatGainFlowM3PerHour,
    unit: 'м³/ч',
    tolerance: 1e-4,
  }));
  cases.push(makeCase({
    id: 'VN-03',
    domain: 'ventilation-sp60',
    title: 'Расход 144 м³/ч, v_max=4 м/с: подбор стандартного воздуховода Ø125 мм',
    referenceSource: 'СП 60.13330 (стандартный ряд диаметров, v ≤ 4 м/с)',
    expectedValue: 125,
    actualValue: ventilationBench.rooms[0].designDiameterMm,
    unit: 'мм',
    tolerance: 0,
  }));

  const heatLossBench = calculateRoomHeatLossAndRadiators({
    outdoorTempC: -25,
    wallResistanceM2KPerW: 3.2,
    windowResistanceM2KPerW: 0.56,
    roofResistanceM2KPerW: 4.6,
    supplyTempC: 95,
    returnTempC: 85,
    heaterKind: 'bi-metal',
    reservePercent: 15,
    rooms: [{
      id: 'r1', name: '101 · Кабинет', indoorTempC: 20, volumeM3: 48,
      wallAreaM2: 14, windowAreaM2: 3.2, roofAreaM2: 24,
      infiltrationAch: 0.3, ventilationAch: 1,
    }],
  });
  const heatRho = 353 / 248;
  const expectedHeatLossW = 14 * 45 / 3.2 + 3.2 * 45 / 0.56 + 24 * 45 / 4.6
    + 0.28 * 0.3 * 48 * heatRho * 45 + 0.28 * 1 * 48 * heatRho * 45;
  cases.push(makeCase({
    id: 'HL-01',
    domain: 'thermal-sp50',
    title: 'Теплопотери кабинета 48 м³: Q = Q_огр + Q_инф + Q_вент (tв=20, tн=−25 °C)',
    referenceSource: 'СП 50.13330; СП 60.13330 (Q_огр=ΣA·Δt/R; 0,28·n·V·ρ·Δt)',
    expectedValue: expectedHeatLossW,
    actualValue: heatLossBench.rooms[0].totalLossW,
    unit: 'Вт',
    tolerance: 0.05,
  }));
  cases.push(makeCase({
    id: 'HL-02',
    domain: 'thermal-sp50',
    title: 'Подбор биметаллических радиаторов 190 Вт с запасом 15 %: число секций',
    referenceSource: 'СП 60.13330 (Q_тр = Q·1,15; N = ceil(Q_тр/190))',
    expectedValue: 11,
    actualValue: heatLossBench.rooms[0].deviceCount,
    unit: 'шт.',
    tolerance: 0,
  }));

  const passedCount = cases.filter(c => c.passed).length;
  return {
    suiteVersion: '2.9.0',
    total: cases.length,
    passedCount,
    failedCount: cases.length - passedCount,
    allPassed: passedCount === cases.length,
    cases,
  };
}
