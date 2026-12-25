import { describe, expect, it } from 'vitest';
import { runVerificationBenchmarkSuite } from '../src/core/calculations/verificationBenchmarks';
import {
  applyCalculationSnapshot,
  captureCalculationSnapshot,
  createCalculationTask,
  getCalculationVerificationSummary,
  markCalculationVerification,
} from '../src/core/calculations/operations';
import {
  analyzeFrame2DCase,
  analyzeFrame2DEnvelope,
} from '../src/core/structural/frameSolver2d';
import {
  analyzeBilinearPlasticBeam,
  analyzeDynamicWindAndFrequency,
  analyzeSecondOrderColumnPDelta,
} from '../src/core/structural/advancedMechanics';
import { calculateThermalBridgesAndVor } from '../src/core/field/buildingModules';
import {
  calculateConcreteAndRebarConsumables,
  calculateLevelingElevation,
  calculateMasonryNorms,
  calculateWinterWireHeatingPnsv,
  FIELD_MATERIAL_NORMS_CATALOG,
} from '../src/core/field/materialNorms';
import type { StructuralModel } from '../src/core/structural/model';
import type { LoadAction, LoadCase } from '../src/core/loads/model';
import type { LoadCombination } from '../src/core/loads/combinationModel';
import type { StructuralLoadAssignment } from '../src/core/structural/loadAssignments';

const TS = '2026-12-15T00:00:00.000Z';

describe('iteration 2.5.5 verification benchmarks, status workflow, and mechanics', () => {
  it('passes all built-in engineering verification benchmarks', () => {
    const report = runVerificationBenchmarkSuite();
    expect(report.total).toBe(31);
    expect(report.failedCount).toBe(0);
    expect(report.allPassed).toBe(true);
    const domains = new Set<string>(report.cases.map(c => c.domain));
    for (const domain of ['beam-euler', 'thermal-sp50', 'stability-sp16', 'rc-slab', 'rc-column', 'masonry-sp15', 'foundation-sp22', 'fire-sp2', 'ventilation-sp60']) {
      expect(domains.has(domain)).toBe(true);
    }
    expect(report.cases.map(c => c.id)).toEqual(expect.arrayContaining([
      'SL-01', 'SL-02', 'RC-01', 'RC-02', 'MS-01', 'MS-02',
      'FD-01', 'FD-02', 'FI-01', 'FI-02', 'VN-01', 'VN-02', 'VN-03', 'HL-01', 'HL-02',
    ]));
  });

  it('distinguishes preliminary vs verified-RD status and resets verification on new snapshot', async () => {
    const draft = createCalculationTask({
      projectId: 'p-1',
      workspace: 'constructor',
      moduleId: 'frame-2d',
      title: 'Проверка ригеля',
      engineId: 'engineering-office.frame2d',
      engineVersion: '2.7.5',
    });
    expect(getCalculationVerificationSummary(draft).state).toBe('draft');
    expect(() => markCalculationVerification(draft, { state: 'verified-rd', rdCode: 'КЖ-1', verifiedBy: 'Иванов' })).toThrow();

    const snap1 = await captureCalculationSnapshot({
      task: draft,
      inputs: [{ key: 'L', label: 'Пролёт', value: 6, unitId: 'm' }],
      results: [{ key: 'M', label: 'Момент', value: 54, unitId: 'kN_m' }],
    });
    const { task: calc1 } = applyCalculationSnapshot(draft, snap1);
    expect(getCalculationVerificationSummary(calc1).state).toBe('preliminary');
    expect(getCalculationVerificationSummary(calc1).label).toBe('Предварительный расчёт');

    const verified = markCalculationVerification(calc1, {
      state: 'verified-rd',
      rdCode: 'КЖ-03-л.12',
      verifiedBy: 'Петров С.А.',
      note: 'Сверено по узлу У-2',
    });
    expect(verified.status).toBe('approved');
    const summary = getCalculationVerificationSummary(verified);
    expect(summary.state).toBe('verified-rd');
    expect(summary.label).toBe('Сверен с РД');
    expect(summary.detail).toContain('КЖ-03-л.12');

    // Re-calculating must reset status back to preliminary so stale RD approval cannot remain
    const snap2 = await captureCalculationSnapshot({
      task: verified,
      inputs: [{ key: 'L', label: 'Пролёт', value: 7.5, unitId: 'm' }],
      results: [{ key: 'M', label: 'Момент', value: 84.4, unitId: 'kN_m' }],
    });
    const { task: calc2 } = applyCalculationSnapshot(verified, snap2);
    expect(getCalculationVerificationSummary(calc2).state).toBe('preliminary');
    expect(calc2.verificationMeta).toBeNull();
  });

  it('solves 2D frame with elastic spring support, intermediate point load, and RSU envelope', () => {
    const model: StructuralModel = {
      id: 'm-rsu', projectId: 'p1', name: 'Балка РСУ', description: '', revision: 1, createdAt: TS, updatedAt: TS,
      nodes: [
        { id: 'A', modelId: 'm-rsu', name: 'A', x: 0, y: 0, z: 0, createdAt: TS, updatedAt: TS },
        { id: 'B', modelId: 'm-rsu', name: 'B', x: 6, y: 0, z: 0, createdAt: TS, updatedAt: TS },
      ],
      members: [
        { id: 'AB', modelId: 'm-rsu', name: 'AB', startNodeId: 'A', endNodeId: 'B', kind: 'beam', materialName: 'St', elasticModulusMPa: 200000, areaMm2: 5000, inertiaMm4: 8e7, createdAt: TS, updatedAt: TS },
      ],
      supports: [
        { id: 'sA', modelId: 'm-rsu', nodeId: 'A', kind: 'pinned', ux: true, uy: true, uz: false, rx: false, ry: false, rz: false, createdAt: TS, updatedAt: TS },
        { id: 'sB', modelId: 'm-rsu', nodeId: 'B', kind: 'custom', ux: false, uy: false, uz: false, rx: false, ry: false, rz: false, springKyKNPerM: 20000, createdAt: TS, updatedAt: TS },
      ],
    };
    const lcG: LoadCase = { id: 'g', projectId: 'p1', name: 'Пост', kind: 'permanent', description: '', normDocumentId: null, normReference: '', createdAt: TS, updatedAt: TS, revision: 1 };
    const lcQ: LoadCase = { id: 'q', projectId: 'p1', name: 'Снег', kind: 'variable', description: '', normDocumentId: null, normReference: '', createdAt: TS, updatedAt: TS, revision: 1 };
    const actions: LoadAction[] = [
      { id: 'ag', loadCaseId: 'g', projectId: 'p1', elementId: null, name: 'g', distribution: 'line', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: TS, updatedAt: TS, revision: 1 },
      { id: 'aq', loadCaseId: 'q', projectId: 'p1', elementId: null, name: 's', distribution: 'line', value: 15, unit: 'kN/m', axis: 'y', sign: -1, sourceReference: '', note: '', createdAt: TS, updatedAt: TS, revision: 1 },
    ];
    const assignments: StructuralLoadAssignment[] = [
      { id: 'asg', projectId: 'p1', structuralModelId: 'm-rsu', loadCaseId: 'g', loadActionId: 'ag', targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load', sourceValue: 10, sourceUnit: 'kN/m', value: 10, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 'g', sourceRevision: 1, note: '', createdAt: TS, updatedAt: TS, revision: 1 },
      { id: 'asq', projectId: 'p1', structuralModelId: 'm-rsu', loadCaseId: 'q', loadActionId: 'aq', targetKind: 'member', targetId: 'AB', assignmentKind: 'member-line-load', sourceValue: 15, sourceUnit: 'kN/m', value: 15, unit: 'kN/m', axis: 'y', sign: -1, sourceName: 's', sourceRevision: 1, note: '', createdAt: TS, updatedAt: TS, revision: 1 },
    ];
    const comb1: LoadCombination = {
      id: 'c1', projectId: 'p1', name: 'РС-1 (только пост.)', kind: 'ultimate', limitState: 'first',
      items: [{ loadCaseId: 'g', role: 'permanent', gammaF: 1.1, psi: 1, sourceReference: '', note: '' }],
      normDocumentId: null, normDesignation: '', normEdition: '', normClause: '', verificationStatus: 'unverified', createdAt: TS, updatedAt: TS, revision: 1,
    };
    const comb2: LoadCombination = {
      id: 'c2', projectId: 'p1', name: 'РС-2 (полное)', kind: 'ultimate', limitState: 'first',
      items: [
        { loadCaseId: 'g', role: 'permanent', gammaF: 1.1, psi: 1, sourceReference: '', note: '' },
        { loadCaseId: 'q', role: 'leading', gammaF: 1.4, psi: 1, sourceReference: '', note: '' },
      ],
      normDocumentId: null, normDesignation: '', normEdition: '', normClause: '', verificationStatus: 'unverified', createdAt: TS, updatedAt: TS, revision: 1,
    };

    const single = analyzeFrame2DCase(model, lcG, actions, assignments, [], [{ memberId: 'AB', xM: 3, axis: 'global-y', forceKN: -20 }]);
    expect(single.ok).toBe(true);
    if (!single.ok) return;
    // Total downward = 10*6 + 20 = 80 кН -> symmetric => R_A = R_B = 40 кН, uyB = -40/20000 = -0.002 m = -2 mm
    expect(single.result.reactions[1].ryKN).toBeCloseTo(40, 4);
    expect(single.result.displacements[1].uyMm).toBeCloseTo(-2.0, 4);
    expect(single.result.equilibrium.imbalanceNorm).toBeCloseTo(0, 5);

    const env = analyzeFrame2DEnvelope(model, [comb1, comb2], [lcG, lcQ], actions, assignments);
    expect(env.ok).toBe(true);
    if (!env.ok) return;
    // comb2 q_tot = 10*1.1 + 15*1.4 = 32 кН/м => M_max = 32 * 36 / 8 = 144 кН*м
    expect(env.result.members[0].maxMomentPosKNM).toBeCloseTo(144, 3);
    expect(env.result.members[0].maxMomentPosComb).toBe('РС-2 (полное)');
    expect(env.result.reactions[1].ryMaxKN).toBeCloseTo(96, 3);
    expect(env.result.reactions[1].ryMinKN).toBeCloseTo(33, 3);
  });

  it('evaluates isolated geometric P-Delta, plastic hinge redistribution, and SP 20 dynamic wind modules', () => {
    const pd = analyzeSecondOrderColumnPDelta({
      scheme: 'cantilever',
      heightM: 5.0,
      elasticModulusMPa: 206000,
      inertiaCm4: 5000,
      axialCompressionKN: 400,
      transverseUniformKNM: 0,
      topHorizontalForceKN: 15,
    });
    expect(pd.unstable).toBe(false);
    expect(pd.secondOrderMomentKNM).toBeGreaterThan(pd.firstOrderMomentKNM);
    expect(pd.amplificationFactorEta).toBeGreaterThan(1.1);

    const pl = analyzeBilinearPlasticBeam({
      supportKind: 'fixed-fixed',
      spanM: 6.0,
      appliedUniformLoadKNM: 50,
      elasticModulusMPa: 206000,
      inertiaCm4: 6320,
      elasticSectionModulusCm3: 427,
      plasticSectionModulusCm3: 488,
      yieldStrengthRyMPa: 240,
    });
    expect(pl.ultimatePlasticLoadKNM).toBeGreaterThan(pl.firstYieldLoadKNM);
    expect(pl.plasticReserveFactor).toBeCloseTo((16 / 12) * (488 / 427), 3);

    const dyn = analyzeDynamicWindAndFrequency({
      heightM: 50,
      widthAcrossWindM: 20,
      elasticModulusMPa: 30000,
      inertiaM4: 18,
      linearMassTonsPerM: 80,
      topLumpedMassTons: 30,
      windW0KPa: 0.30,
      terrainType: 'B',
    });
    expect(dyn.firstFrequencyHz).toBeGreaterThan(0.2);
    expect(dyn.firstFrequencyHz).toBeLessThan(3.0);
    expect(dyn.totalWindKPa).toBeGreaterThan(dyn.meanWindKPa);
  });

  it('computes thermal bridges R0^pr, thermo-break VOR items, and site norms (masonry, PNSV, leveling)', () => {
    const vor = calculateThermalBridgesAndVor({
      rConditionalM2KW: 4.3,
      requiredRM2KW: 2.93,
      tempInsideC: 20,
      tempOutsideC: -23,
      dewPointC: 10.7,
      facadeAreaM2: 200,
      slabJointLengthM: 40,
      slabJointOption: 'perforated-thermo',
      concreteBridgeShare: 0.25,
      thermoBreakDepthMm: 120,
      slabThicknessMm: 200,
      layers: [
        { name: 'Газобетон D500', thicknessMm: 300, lambdaWMK: 0.162, hatch: 'aerated' },
        { name: 'Пароизоляция', thicknessMm: 0.2, lambdaWMK: 0.17, hatch: 'membrane' },
      ],
    });
    expect(vor.rReducedM2KW).toBeLessThan(4.3);
    expect(vor.homogeneityFactorR).toBeLessThan(1);
    expect(vor.thermoBreakLengthM).toBeCloseTo(30, 2);
    expect(vor.vorItems.some(i => i.unitLabel === 'м³')).toBe(true);
    expect(vor.vorItems.some(i => i.unitLabel === 'м²')).toBe(true);
    expect(vor.vorItems.some(i => i.code === 'ТР-ТВ')).toBe(true);

    const mas = calculateMasonryNorms({ unitType: 'aac-625x250', grossAreaM2: 100, openingsAreaM2: 10, wallThicknessMm: 300 });
    expect(mas.wallVolumeM3).toBeCloseTo(27, 2);
    expect(mas.bags25KgCount).toBeGreaterThan(15);

    const mix = calculateConcreteAndRebarConsumables({ concreteClass: 'B25', volumeM3: 10, rebarTons: 2, reinforcedAreaM2: 50, antiFreezePctOfCement: 2 });
    expect(mix.cementKg).toBeGreaterThan(3000);
    expect(mix.bindingWireKg).toBeCloseTo(25, 1);

    const pnsv = calculateWinterWireHeatingPnsv({ concreteVolumeM3: 20, specificPowerWPerM3: 600, stepVoltageV: 65 });
    expect(pnsv.totalPowerKW).toBeCloseTo(12, 2);
    expect(pnsv.totalPnsvWireM).toBeGreaterThan(300);

    const lvl = calculateLevelingElevation({ benchmarkElevationM: 100.0, backsightMm: 1400, foresightMm: 1385, designElevationM: 100.01, allowedDeviationMm: 10 });
    expect(lvl.instrumentHorizonM).toBeCloseTo(101.4, 4);
    expect(lvl.actualElevationM).toBeCloseTo(100.015, 4);
    expect(lvl.deviationMm).toBeCloseTo(5, 3);
    expect(lvl.passesTolerance).toBe(true);
    expect(FIELD_MATERIAL_NORMS_CATALOG.length).toBeGreaterThanOrEqual(10);
  });
});
