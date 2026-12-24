import { describe, expect, it } from 'vitest';
import { checkSlabPunchingSp63 } from '../src/core/structural/anchorsAndPunching';
import {
  checkRcAdoptedReinforcement,
  checkRcShearAndCracking,
  checkRcSlabShear,
  checkSlabPunchingShear,
} from '../src/core/structural/normChecks';
import { checkSteelWebPanel } from '../src/core/structural/steelLocalStability';
import {
  checkBoltedConnection,
  checkFilletWeld,
  checkFrictionConnection,
} from '../src/core/structural/loadsAndElements';
import { checkSteelCorbel } from '../src/core/structural/steelCorbel';
import { checkLiftingTraverse, TRAVERSE_TUBES } from '../src/core/field/mountingLoopsAndTraverse';
import { runBatchCheck } from '../src/core/structural/batchChecks';

const slab = { id: 's1', code: 'Пм-1', name: 'Плита', elementType: 'slab' };
const beam = { id: 'b1', code: 'Б-1', name: 'Балка', elementType: 'beam' };

describe('ЖБ: единый модуль продавливания и новые проверки', () => {
  it('продавливание: обёртка и модуль СП 63 дают один результат', () => {
    const legacy = checkSlabPunchingShear({
      forceKN: 320, momentXKNM: 25, momentYKNM: 10,
      columnAMm: 400, columnBMm: 400, slabThicknessMm: 220, coverMm: 35, concreteClass: 'B25',
    });
    const unified = checkSlabPunchingSp63({
      columnPosition: 'interior', colWidthXMm: 400, colDepthYMm: 400,
      slabThicknessMm: 220, coverMm: 35, concreteClass: 'B25', punchingForceKN: 320,
      momentXKNM: 25, momentYKNM: 10,
    });
    expect(legacy.concreteCapacityKN).toBeCloseTo(unified.fbUltKN, 9);
    expect(legacy.perimeterMm).toBeCloseTo(unified.perimeterMm, 9);
    expect(legacy.totalUtilization).toBeCloseTo(unified.totalUtilization, 9);
    expect(legacy.passes).toBe(unified.passes);
    expect(legacy.steps.length).toBeGreaterThanOrEqual(4);
    expect(legacy.steps.every(s => typeof s.clauseRef === 'string' && s.clauseRef.length > 0)).toBe(true);

    // Краевая колонна и вычет проёма снижают несущую способность
    const edge = checkSlabPunchingShear({
      forceKN: 320, momentXKNM: 0, momentYKNM: 0,
      columnAMm: 400, columnBMm: 400, slabThicknessMm: 220, coverMm: 35, concreteClass: 'B25',
      columnPosition: 'edge', openingDeductionMm: 300,
    });
    expect(edge.concreteCapacityKN).toBeLessThan(unified.fbUltKN);

    // Высокая нагрузка требует поперечной арматуры, но не превышает 2·Fb,ult
    const rebar = checkSlabPunchingShear({
      forceKN: 750, momentXKNM: 0, momentYKNM: 0,
      columnAMm: 400, columnBMm: 400, slabThicknessMm: 250, coverMm: 35, concreteClass: 'B25',
      rebarRswMPa: 300, stirrupAreaPerPerimeterStepMm2: 78.5,
    });
    expect(rebar.needsShearRebar).toBe(true);
    expect(rebar.passes).toBe(false);
    expect(rebar.passesWithRebar).toBe(true);
    expect(rebar.requiredQswKNPerM).toBeGreaterThan(0);
  });

  it('проверка принятого армирования по прочности (балка и колонна)', () => {
    const ok = checkRcAdoptedReinforcement({
      sectionKind: 'beam', widthMm: 300, heightMm: 550, coverMm: 45,
      concreteClass: 'B25', rebarGrade: 'A500C', providedAreaMm2: 1256, designMomentKNM: 180,
    });
    expect(ok.sectionKind).toBe('bending');
    expect(ok.passes).toBe(true);
    expect(ok.ultimateMomentKNM).toBeGreaterThan(180);
    expect(ok.xi).toBeLessThan(ok.xiR);
    expect(ok.utilization).toBeLessThan(1);
    expect(ok.steps.some(s => s.clauseRef?.includes('8.1.8'))).toBe(true);

    const weak = checkRcAdoptedReinforcement({
      sectionKind: 'beam', widthMm: 300, heightMm: 550, coverMm: 45,
      concreteClass: 'B25', rebarGrade: 'A500C', providedAreaMm2: 628, designMomentKNM: 300,
    });
    expect(weak.passes).toBe(false);
    expect(weak.ultimateMomentKNM).toBeLessThan(300);
    expect(weak.warnings.some(w => w.includes('не обеспечена'))).toBe(true);

    const column = checkRcAdoptedReinforcement({
      sectionKind: 'column', widthMm: 400, heightMm: 400, coverMm: 40,
      concreteClass: 'B25', rebarGrade: 'A500C', providedAreaMm2: 1256,
      designMomentKNM: 80, designAxialForceKN: 800, effectiveLengthM: 4.2,
    });
    expect(column.sectionKind).toBe('column');
    expect(column.passes).toBe(true);
    expect(column.steps.some(s => s.clauseRef?.includes('8.1.15'))).toBe(true);
  });

  it('поперечная арматура плиты: бетон, требование арматуры и проверка с хомутами', () => {
    const noShear = checkRcSlabShear({ shearForceKNPerM: 95, slabThicknessMm: 200, coverMm: 30, concreteClass: 'B25' });
    expect(noShear.shearPasses).toBe(true);
    expect(noShear.transverseRequired).toBe(false);

    const need = checkRcSlabShear({ shearForceKNPerM: 200, slabThicknessMm: 200, coverMm: 30, concreteClass: 'B25' });
    expect(need.transverseRequired).toBe(true);
    expect(need.shearPasses).toBe(false);
    expect(need.requiredQswKNPerM).toBeGreaterThan(0);
    expect(need.recommendedStirrupSpacingMm).toBeGreaterThan(0);

    const withStirrups = checkRcSlabShear({
      shearForceKNPerM: 200, slabThicknessMm: 200, coverMm: 30, concreteClass: 'B25',
      stirrupDiaMm: 8, stirrupLegs: 2, stirrupSpacingMm: 100, rswMPa: 280,
    });
    expect(withStirrups.transverseRequired).toBe(true);
    expect(withStirrups.shearPasses).toBe(true);
    expect(withStirrups.totalShearCapacityKNPerM).toBeGreaterThan(need.concreteCapacityKNPerM);
  });

  it('наклонные сечения: R_sw параметром и учёт отгибов', () => {
    const baseArgs = {
      shearForceKN: 150, serviceMomentKNM: 85, widthMm: 250, heightMm: 500, coverMm: 40,
      concreteClass: 'B25' as const, stirrupDiaMm: 8, stirrupLegs: 2, stirrupSpacingMm: 150,
      mainRebarAreaMm2: 1256, mainBarDiaMm: 20,
    };
    const base = checkRcShearAndCracking(baseArgs);
    expect(base.rswMPaUsed).toBe(280);
    expect(base.bentBarsCapacityKN).toBe(0);

    const strong = checkRcShearAndCracking({ ...baseArgs, rswMPa: 300 });
    expect(strong.rswMPaUsed).toBe(300);
    expect(strong.stirrupCapacityKN).toBeGreaterThan(base.stirrupCapacityKN);

    const withBends = checkRcShearAndCracking({ ...baseArgs, bentBarAreaMm2: 628, bentBarAngleDeg: 45 });
    expect(withBends.bentBarsCapacityKN).toBeCloseTo((280 * 628 * Math.sin(Math.PI / 4)) / 1000, 6);
    expect(withBends.totalShearCapacityKN).toBeGreaterThan(base.totalShearCapacityKN);
    expect(withBends.steps.some(s => s.formula.includes('Q_s,inc'))).toBe(true);
  });
});

describe('Сталь: отсек стенки, болты, фрикционный стык, сварка R_wz', () => {
  it('отсек стенки по п. 8.5.2: проверка не требуется при λ̄_w ≤ 3,5 и расчёт σ_cr, τ_cr', () => {
    const compact = checkSteelWebPanel({
      heightMm: 500, webThicknessMm: 8, flangeWidthMm: 200, flangeThicknessMm: 12,
      ryMPa: 240, momentKNM: 120, shearForceKN: 60, panelLengthMm: 1000,
    });
    expect(compact.checkRequired).toBe(false);
    expect(compact.passes).toBe(true);
    expect(compact.sigmaCrMPa).toBeGreaterThan(0);
    expect(compact.tauCrMPa).toBeGreaterThan(0);
    expect(compact.steps.length).toBeGreaterThanOrEqual(5);
    expect(compact.steps.every(s => typeof s.clauseRef === 'string' && s.clauseRef.includes('СП 16.13330'))).toBe(true);

    const slender = checkSteelWebPanel({
      heightMm: 900, webThicknessMm: 6, flangeWidthMm: 250, flangeThicknessMm: 14,
      ryMPa: 240, momentKNM: 320, shearForceKN: 120, panelLengthMm: 1400,
    });
    expect(slender.checkRequired).toBe(true);
    expect(slender.passes).toBe(true);
    expect(slender.utilization).toBeLessThan(1);
    expect(slender.steps.some(s => s.formula.includes('σ_cr'))).toBe(true);

    const overloaded = checkSteelWebPanel({
      heightMm: 900, webThicknessMm: 6, flangeWidthMm: 250, flangeThicknessMm: 14,
      ryMPa: 240, momentKNM: 320, shearForceKN: 600, panelLengthMm: 1400,
    });
    expect(overloaded.checkRequired).toBe(true);
    expect(overloaded.passes).toBe(false);
    expect(overloaded.warnings.some(w => w.includes('не обеспечена'))).toBe(true);

    const withLocal = checkSteelWebPanel({
      heightMm: 900, webThicknessMm: 6, flangeWidthMm: 250, flangeThicknessMm: 14,
      ryMPa: 240, momentKNM: 320, shearForceKN: 120, panelLengthMm: 1400,
      localForceKN: 80, localLoadLengthMm: 220,
    });
    expect(withLocal.sigmaLocMPa).toBeGreaterThan(0);
    expect(withLocal.sigmaLocCrMPa).toBeGreaterThan(0);
    expect(() => checkSteelWebPanel({
      heightMm: 900, webThicknessMm: 6, flangeWidthMm: 250, flangeThicknessMm: 14,
      ryMPa: 240, momentKNM: 320, shearForceKN: 120, panelLengthMm: 1400, localForceKN: 80,
    })).toThrow('l_ef');
  });

  it('болты: растяжение и совместное действие среза и растяжения (ф. 190)', () => {
    const shearOnly = checkBoltedConnection({
      shearForceKN: 160, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
      sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400,
    });
    expect(shearOnly.passes).toBe(true);
    expect(shearOnly.tensionUtilization).toBe(0);

    const tensionPass = checkBoltedConnection({
      shearForceKN: 100, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
      sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400, tensionForceKN: 40, rbtMPa: 220,
    });
    expect(tensionPass.passes).toBe(true);
    expect(tensionPass.oneBoltTensionKN).toBeGreaterThan(0);
    expect(tensionPass.steps.some(s => s.clauseRef?.includes('14.2.13'))).toBe(true);

    const tensionFail = checkBoltedConnection({
      shearForceKN: 30, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
      sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400, tensionForceKN: 400, rbtMPa: 220,
    });
    expect(tensionFail.tensionPasses).toBe(false);
    expect(tensionFail.passes).toBe(false);

    const combinedFail = checkBoltedConnection({
      shearForceKN: 280, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
      sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400, tensionForceKN: 140, rbtMPa: 220,
    });
    expect(combinedFail.shearPasses).toBe(true);
    expect(combinedFail.combinedPasses).toBe(false);
    expect(combinedFail.passes).toBe(false);
  });

  it('фрикционный стык: несущая способность, число болтов и растяжение', () => {
    const ok = checkFrictionConnection({
      boltClass: '10.9', boltDiameterMm: 20, boltCount: 8, frictionPlanes: 1,
      shearForceKN: 320, surface: 'flame', loading: 'static', rbtMPa: 770,
    });
    expect(ok.passes).toBe(true);
    expect(ok.gammaB).toBe(0.9);
    expect(ok.qbhPerPlaneKN).toBeGreaterThan(50);
    expect(ok.steps.some(s => s.clauseRef?.includes('14.3.3'))).toBe(true);

    const small = checkFrictionConnection({
      boltClass: '10.9', boltDiameterMm: 20, boltCount: 4, frictionPlanes: 1,
      shearForceKN: 100, surface: 'wire-brush', loading: 'static', rbtMPa: 770,
    });
    expect(small.gammaB).toBe(0.8);
    expect(small.warnings.some(w => w.includes('0,8'))).toBe(true);

    const tensioned = checkFrictionConnection({
      boltClass: '10.9', boltDiameterMm: 20, boltCount: 8, frictionPlanes: 1,
      shearForceKN: 320, surface: 'flame', loading: 'static', rbtMPa: 770, tensionPerBoltKN: 60,
    });
    expect(tensioned.tensionFactor).toBeLessThan(1);
    expect(tensioned.totalCapacityKN).toBeLessThan(ok.totalCapacityKN);

    const overloaded = checkFrictionConnection({
      boltClass: '10.9', boltDiameterMm: 20, boltCount: 8, frictionPlanes: 1,
      shearForceKN: 900, surface: 'flame', loading: 'static', rbtMPa: 770,
    });
    expect(overloaded.passes).toBe(false);
  });

  it('сварка: R_wz проверяется в узле, консоли и траверсе', () => {
    const weld = checkFilletWeld({ forceKN: 200, legKfMm: 8, weldLengthMm: 300, rwfMPa: 180, rwzMPa: 170 });
    expect(weld.capFusionKN).toBeCloseTo((8 * 300 * 170) / 1000, 6);
    expect(weld.capWeldMetalKN).toBeCloseTo((0.7 * 8 * 300 * 180) / 1000, 6);
    expect(weld.steps.some(s => s.clauseRef?.includes('(177)'))).toBe(true);

    const corbel = checkSteelCorbel({
      profileId: '30B1', lengthM: 1.2, loadKind: 'point', pointLoadKN: 40,
      ryMPa: 240, weldLegMm: 10, rwfMPa: 180, rwzMPa: 170,
    });
    expect(corbel.rwzMPa).toBe(170);
    expect(corbel.weldStressZMPa).toBeCloseTo(corbel.weldStressMPa * 0.7, 6);
    expect(corbel.steps.some(s => s.formula.includes('R_wz'))).toBe(true);
    expect(typeof corbel.weldPassesFusion).toBe('boolean');

    const traverse = checkLiftingTraverse({
      loadMassTons: 6.0, dynamicFactor: 1.1, spanM: 2.4, branchAngleDeg: 20,
      tube: TRAVERSE_TUBES.find(t => t.id === '108x5')!, steel: 'C245',
      eyeHeightMm: 160, weldLegMm: 6, weldLengthMm: 240, rwzMPa: 170,
    });
    expect(traverse.rwzMPa).toBe(170);
    expect(traverse.weldStressZMPa).toBeCloseTo(traverse.weldStressMPa * 0.7, 6);
    expect(traverse.steps.some(s => s.formula.includes('Rwz'))).toBe(true);
  });

  it('новые проверки участвуют в пакетном режиме и отчёте (шаги с СП)', () => {
    const kinds = [
      runBatchCheck({
        kind: 'rc-adopted-rebar',
        args: {
          sectionKind: 'beam', widthMm: 300, heightMm: 550, coverMm: 45,
          concreteClass: 'B25', rebarGrade: 'A500C', providedAreaMm2: 1256, designMomentKNM: 180,
        },
      }, [beam]),
      runBatchCheck({
        kind: 'rc-slab-transverse',
        args: { shearForceKNPerM: 95, slabThicknessMm: 200, coverMm: 30, concreteClass: 'B25' },
      }, [slab]),
      runBatchCheck({
        kind: 'steel-web-panel',
        args: {
          heightMm: 900, webThicknessMm: 6, flangeWidthMm: 250, flangeThicknessMm: 14,
          ryMPa: 240, momentKNM: 320, shearForceKN: 120, panelLengthMm: 1400,
        },
      }, [beam]),
      runBatchCheck({
        kind: 'steel-bolts',
        args: {
          shearForceKN: 180, boltCount: 4, boltDiameterMm: 20, shearPlanes: 1,
          sumPlateThicknessMm: 12, rbsMPa: 320, rbpMPa: 400, tensionForceKN: 40, rbtMPa: 220,
        },
      }, [beam]),
      runBatchCheck({
        kind: 'steel-friction',
        args: {
          boltClass: '10.9', boltDiameterMm: 20, boltCount: 8, frictionPlanes: 1,
          shearForceKN: 320, surface: 'flame', loading: 'static', rbtMPa: 770,
        },
      }, [beam]),
      runBatchCheck({
        kind: 'steel-weld',
        args: { forceKN: 200, legKfMm: 8, weldLengthMm: 300, rwfMPa: 180, rwzMPa: 170 },
      }, [beam]),
    ];
    for (const outcome of kinds) {
      expect(outcome[0].error).toBeUndefined();
      expect(outcome[0].passes).toBe(true);
      expect(outcome[0].steps.length).toBeGreaterThanOrEqual(3);
      expect(outcome[0].steps.every(s => typeof s.clauseRef === 'string' && s.clauseRef.length > 0)).toBe(true);
      expect(outcome[0].details.length).toBeGreaterThanOrEqual(3);
    }
  });
});
