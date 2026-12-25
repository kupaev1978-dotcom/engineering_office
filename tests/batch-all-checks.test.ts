import { describe, expect, it } from 'vitest';
import {
  ALL_BATCH_CHECK_KINDS,
  BATCH_CHECK_ELEMENT_TYPES,
  BATCH_CHECK_LABELS,
  applyBatchLoad,
  runBatchCheck,
  runBatchChecksForAllKinds,
  summarizeBatchByKind,
  summarizeBatchOutcomes,
  type BatchCheckInput,
} from '../src/core/structural/batchChecks';
import { TRAVERSE_TUBES } from '../src/core/field/mountingLoopsAndTraverse';

const traverseTube = TRAVERSE_TUBES.find(t => t.id === '108x5') ?? TRAVERSE_TUBES[4];

const slabElement = { id: 'e-slab', code: 'Пм-1', name: 'Плита перекрытия', elementType: 'slab' };
const columnElement = { id: 'e-column', code: 'К-1', name: 'Колонна', elementType: 'column' };
const wallElement = { id: 'e-wall', code: 'Ст-1', name: 'Стена', elementType: 'wall' };
const foundationElement = { id: 'e-foundation', code: 'Ф-1', name: 'Фундамент', elementType: 'foundation' };

const allInputs: BatchCheckInput[] = [
  {
    kind: 'rc-shear-crack',
    args: {
      shearForceKN: 80, serviceMomentKNM: 40, widthMm: 300, heightMm: 500, coverMm: 40,
      concreteClass: 'B25', stirrupDiaMm: 8, stirrupLegs: 2, stirrupSpacingMm: 150,
      mainRebarAreaMm2: 1000, mainBarDiaMm: 16, crackLimitMm: 0.4,
    },
  },
  {
    kind: 'punching-shear',
    args: {
      forceKN: 200, momentXKNM: 0, momentYKNM: 0, columnAMm: 400, columnBMm: 400,
      slabThicknessMm: 220, coverMm: 35, concreteClass: 'B25',
    },
  },
  {
    kind: 'rc-adopted-rebar',
    args: {
      sectionKind: 'beam', widthMm: 300, heightMm: 550, coverMm: 45,
      concreteClass: 'B25', rebarGrade: 'A500C', providedAreaMm2: 1256, designMomentKNM: 180,
    },
  },
  {
    kind: 'rc-slab-transverse',
    args: {
      shearForceKNPerM: 95, slabThicknessMm: 200, coverMm: 30, concreteClass: 'B25',
    },
  },
  {
    kind: 'steel-buckling',
    args: {
      axialForceKN: 500, effectiveLengthM: 4.2, areaCm2: 79.6,
      inertiaMinCm4: 2920, ryMPa: 240, curve: 'b',
    },
  },
  {
    kind: 'steel-local',
    args: {
      memberKind: 'beam', heightMm: 500, webThicknessMm: 8,
      flangeWidthMm: 200, flangeThicknessMm: 12, ryMPa: 240,
    },
  },
  {
    kind: 'steel-web-panel',
    args: {
      heightMm: 900, webThicknessMm: 6, flangeWidthMm: 250, flangeThicknessMm: 14,
      ryMPa: 240, momentKNM: 320, shearForceKN: 120, panelLengthMm: 1400,
    },
  },
  {
    kind: 'steel-corbel',
    args: {
      profileId: '30B1', lengthM: 1.2, loadKind: 'point', pointLoadKN: 40,
      ryMPa: 240, weldLegMm: 10, rwfMPa: 180,
    },
  },
  {
    kind: 'steel-bolts',
    args: {
      shearForceKN: 180, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
      sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400,
      tensionForceKN: 40, rbtMPa: 220, gammaB: 0.9,
    },
  },
  {
    kind: 'steel-friction',
    args: {
      boltClass: '10.9', boltDiameterMm: 20, boltCount: 8, frictionPlanes: 1,
      shearForceKN: 320, surface: 'flame', loading: 'static', rbtMPa: 770,
    },
  },
  {
    kind: 'steel-weld',
    args: {
      forceKN: 200, legKfMm: 8, weldLengthMm: 300, rwfMPa: 180, rwzMPa: 170,
    },
  },
  {
    kind: 'masonry',
    args: {
      material: 'brick-ceramic', resistanceMPa: 1.5, widthMm: 1200, heightMm: 380,
      wallHeightM: 3.3, support: 'floor', axialForceKN: 420, momentKNM: 0,
    },
  },
  {
    kind: 'masonry-anchor',
    args: {
      material: 'brick-ceramic', resistanceMPa: 1.5, anchorKind: 'chemical', steel: '5.8',
      diameterMm: 12, embedmentMm: 100, wallThicknessMm: 380, anchorCount: 2,
      spacingMm: 200, edgeDistanceMm: 250, tensionKN: 8, shearKN: 4,
      eccentricityMm: 30, washerDiameterMm: 40, ratedPulloutPerAnchorKN: 6, ratedShearPerAnchorKN: 5,
    },
  },
  {
    kind: 'footing-bearing',
    args: {
      verticalLoadKN: 1000, momentXKNM: 50, momentYKNM: 30,
      widthBM: 2.4, lengthLM: 3.0, depthM: 1.5, soilResistanceKPa: 250,
    },
  },
  {
    kind: 'elastic-strip',
    args: {
      lengthM: 12, widthM: 1.0, thicknessM: 0.4, elasticModulusMPa: 30000,
      subgradeModulusKNM3: 20000, uniformLoadKNPerM: 20, pointLoadKN: 0,
      soilResistanceKPa: 250, allowableSettlementMm: 100,
    },
  },
  {
    kind: 'elastic-slab',
    args: {
      widthBM: 6, lengthLM: 8, verticalLoadKN: 4000, momentXKNM: 1200, momentYKNM: 800,
      subgradeModulusKNM3: 20000, soilResistanceKPa: 250, allowableTilt: 0.004, allowableSettlementMm: 100,
    },
  },
  {
    kind: 'pile-sp24',
    args: {
      pileSideMm: 300, pileLengthM: 9, tipResistanceR_KPa: 3200, avgShaftFrictionF_KPa: 38,
      gammaK: 1.4, pileCount: 4, pilesAlongX: 2, pilesAlongY: 2, pileSpacingXM: 0.9, pileSpacingYM: 0.9,
      verticalLoadKN: 1200, momentXKNM: 80, maxRowOffsetM: 0.45, sumX2M2: 0.81,
      soilModulusMPa: 20, poissonRatio: 0.3, concreteModulusMPa: 30000, allowableSettlementMm: 100,
      horizontalForceKN: 25, proportionalCoefficientKNM4: 8000, horizontalAllowanceMm: 10,
      negativeFrictionLengthM: 2, negativeFrictionKPa: 10,
    },
  },
  {
    kind: 'timber-sp64',
    args: {
      grade: 'grade-2', widthMm: 100, heightMm: 200, spanM: 4,
      uniformLoadKNM: 2.5, axialCompressionKN: 30, effectiveLengthM: 2.8,
    },
  },
  {
    kind: 'fire-resistance',
    args: {
      memberKind: 'rc-slab', buildingDegree: 'II', loadUtilization: 0.7,
      thicknessMm: 120, axisDistanceMm: 30, areaCm2: 32.7, heatedPerimeterCm: 95,
    },
  },
  {
    kind: 'mounting-loops',
    args: {
      elementMassTons: 4.2, loopCount: 4, workingLoops: 3, slingAngleDeg: 0,
      dynamicFactor: 1.4, steelGrade: 'A240', providedDiameterMm: 14, anchorageLengthMm: 450,
    },
  },
  {
    kind: 'lifting-traverse',
    args: {
      loadMassTons: 6.0, dynamicFactor: 1.1, spanM: 2.4, branchAngleDeg: 20,
      tube: traverseTube, steel: 'C245', eyeHeightMm: 160, weldLegMm: 6, weldLengthMm: 240,
    },
  },
];

describe('Batch СП checks: all check kinds', () => {
  it('covers every declared batch kind with a label and element types', () => {
    expect(ALL_BATCH_CHECK_KINDS).toHaveLength(21);
    for (const kind of ALL_BATCH_CHECK_KINDS) {
      expect(BATCH_CHECK_LABELS[kind].length).toBeGreaterThan(3);
      expect(BATCH_CHECK_ELEMENT_TYPES[kind].length).toBeGreaterThan(0);
    }
    expect(ALL_BATCH_CHECK_KINDS.map(kind => allInputs.find(i => i.kind === kind)?.kind)).toEqual(ALL_BATCH_CHECK_KINDS);
  });

  it('runs local stability, corbel, fire resistance and elastic foundation checks', () => {
    const local = runBatchCheck(allInputs.find(i => i.kind === 'steel-local')!, [columnElement]);
    expect(local[0].passes).toBe(true);
    expect(local[0].steps.length).toBeGreaterThanOrEqual(3);
    expect(local[0].headline).toContain('λ̄_w');

    const localFail = runBatchCheck({
      kind: 'steel-local',
      args: { memberKind: 'beam', heightMm: 900, webThicknessMm: 5, flangeWidthMm: 200, flangeThicknessMm: 10, ryMPa: 240 },
    }, [columnElement]);
    expect(localFail[0].passes).toBe(false);

    const corbel = runBatchCheck(allInputs.find(i => i.kind === 'steel-corbel')!, [columnElement]);
    expect(corbel[0].passes).toBe(true);
    expect(corbel[0].headline).toContain('использование');

    const corbelFail = runBatchCheck({
      kind: 'steel-corbel',
      args: { profileId: '30B1', lengthM: 2, loadKind: 'point', pointLoadKN: 800, ryMPa: 240, weldLegMm: 10, rwfMPa: 180 },
    }, [columnElement]);
    expect(corbelFail[0].passes).toBe(false);

    const fire = runBatchCheck(allInputs.find(i => i.kind === 'fire-resistance')!, [slabElement]);
    expect(fire[0].passes).toBe(true);
    expect(fire[0].headline).toContain('требуемого');

    const fireFail = runBatchCheck({
      kind: 'fire-resistance',
      args: { memberKind: 'rc-slab', buildingDegree: 'I', loadUtilization: 0.7, thicknessMm: 60, axisDistanceMm: 10 },
    }, [slabElement]);
    expect(fireFail[0].passes).toBe(false);

    const strip = runBatchCheck(allInputs.find(i => i.kind === 'elastic-strip')!, [foundationElement]);
    expect(strip[0].passes).toBe(true);
    const stripFail = runBatchCheck({
      kind: 'elastic-strip',
      args: {
        lengthM: 12, widthM: 1, thicknessM: 0.4, elasticModulusMPa: 30000,
        subgradeModulusKNM3: 20000, uniformLoadKNPerM: 400, soilResistanceKPa: 250,
      },
    }, [foundationElement]);
    expect(stripFail[0].passes).toBe(false);

    const slab = runBatchCheck(allInputs.find(i => i.kind === 'elastic-slab')!, [foundationElement]);
    expect(slab[0].passes).toBe(true);
    const slabFail = runBatchCheck({
      kind: 'elastic-slab',
      args: {
        widthBM: 6, lengthLM: 8, verticalLoadKN: 4000, momentXKNM: 0, momentYKNM: 0,
        subgradeModulusKNM3: 20000, soilResistanceKPa: 50,
      },
    }, [foundationElement]);
    expect(slabFail[0].passes).toBe(false);
  });

  it('runs masonry anchor, mounting loops and lifting traverse checks', () => {
    const anchor = runBatchCheck(allInputs.find(i => i.kind === 'masonry-anchor')!, [wallElement]);
    expect(anchor[0].passes).toBe(true);
    expect(anchor[0].headline).toContain('использование');

    const anchorFail = runBatchCheck({
      kind: 'masonry-anchor',
      args: {
        material: 'brick-ceramic', resistanceMPa: 1.5, anchorKind: 'chemical', steel: '5.8',
        diameterMm: 12, embedmentMm: 100, wallThicknessMm: 380, anchorCount: 2,
        spacingMm: 200, edgeDistanceMm: 250, tensionKN: 60, shearKN: 4,
        ratedPulloutPerAnchorKN: 6, ratedShearPerAnchorKN: 5,
      },
    }, [wallElement]);
    expect(anchorFail[0].passes).toBe(false);

    const loops = runBatchCheck(allInputs.find(i => i.kind === 'mounting-loops')!, [slabElement]);
    expect(loops[0].passes).toBe(true);
    expect(loops[0].steps.length).toBeGreaterThanOrEqual(3);

    const traverse = runBatchCheck(allInputs.find(i => i.kind === 'lifting-traverse')!, [slabElement]);
    expect(traverse[0].passes).toBe(true);
    expect(traverse[0].headline).toContain('N_в');
  });

  it('applies per-element load for new kinds and reports invalid parameters', () => {
    const base = allInputs.find(i => i.kind === 'mounting-loops')!;
    const overloaded = applyBatchLoad(base, 40);
    expect(overloaded.kind === 'mounting-loops' && overloaded.args.elementMassTons).toBe(40);
    expect(runBatchCheck(base, [slabElement])[0].passes).toBe(true);
    expect(runBatchCheck(base, [slabElement], { 'e-slab': 40 })[0].passes).toBe(false);

    const corbelUniform = allInputs.find(i => i.kind === 'steel-corbel')!;
    const corbelUniformLoad = applyBatchLoad(
      { kind: 'steel-corbel', args: { ...corbelUniform.args, loadKind: 'uniform' } },
      12,
    );
    expect(corbelUniformLoad.kind === 'steel-corbel' && corbelUniformLoad.args.uniformLoadKNM).toBe(12);

    const bad = runBatchCheck({
      kind: 'steel-local',
      args: { memberKind: 'beam', heightMm: 20, webThicknessMm: 8, flangeWidthMm: 200, flangeThicknessMm: 12, ryMPa: 240 },
    }, [columnElement]);
    expect(bad[0].passes).toBe(false);
    expect(bad[0].error).toBeTruthy();
    expect(summarizeBatchOutcomes(bad).passed).toBe(0);
  });

  it('runs all applicable checks across elements, summarizes by kind and applies load only to the chosen kind', () => {
    const elements = [slabElement, columnElement, wallElement, foundationElement];
    const outcomes = runBatchChecksForAllKinds(allInputs, elements);
    const kindsFor = (id: string) => outcomes.filter(o => o.elementId === id).map(o => o.kind);

    expect(kindsFor('e-slab')).toEqual([
      'rc-shear-crack', 'punching-shear', 'rc-adopted-rebar', 'rc-slab-transverse',
      'fire-resistance', 'mounting-loops', 'lifting-traverse',
    ]);
    expect(kindsFor('e-column')).toEqual([
      'rc-adopted-rebar', 'steel-buckling', 'steel-local', 'steel-corbel',
      'steel-bolts', 'steel-friction', 'steel-weld', 'masonry', 'masonry-anchor',
      'timber-sp64', 'fire-resistance', 'mounting-loops', 'lifting-traverse',
    ]);
    expect(kindsFor('e-wall')).toEqual(['rc-shear-crack', 'masonry', 'masonry-anchor', 'mounting-loops', 'lifting-traverse']);
    expect(kindsFor('e-foundation')).toEqual(['footing-bearing', 'elastic-strip', 'elastic-slab', 'pile-sp24', 'mounting-loops', 'lifting-traverse']);

    const byKind = summarizeBatchByKind(outcomes);
    expect(byKind.reduce((sum, row) => sum + row.total, 0)).toBe(outcomes.length);
    expect(byKind.find(row => row.kind === 'elastic-strip')?.total).toBe(1);
    expect(byKind.find(row => row.kind === 'lifting-traverse')?.total).toBe(4);
    expect(outcomes.every(o => o.error === undefined)).toBe(true);

    const slabOnlyBaseline = runBatchChecksForAllKinds(allInputs, [slabElement]);
    const slabOnlyOverridden = runBatchChecksForAllKinds(allInputs, [slabElement], {
      loadByElement: { 'e-slab': 40 },
      loadKind: 'mounting-loops',
    });
    expect(slabOnlyOverridden.find(o => o.kind === 'mounting-loops')?.passes).toBe(false);
    expect(slabOnlyOverridden.find(o => o.kind === 'punching-shear')?.headline)
      .toBe(slabOnlyBaseline.find(o => o.kind === 'punching-shear')?.headline);
  });
});
