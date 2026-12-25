import { describe, expect, it } from 'vitest';
import { checkPileFullSp24 } from '../src/core/structural/pileChecksSp24';
import { checkTimberElementSp64 } from '../src/core/structural/loadsAndElements';
import { calculateNaturalDraft, balanceVentilationBranches } from '../src/core/field/ventilation';
import {
  balanceWaterRisers,
  calculateFireWaterSupply,
  suggestFireJets,
} from '../src/core/field/waterSupply';
import { calculateSeismicLoadSp14 } from '../src/core/structural/seismicSp14';
import { checkFireResistance } from '../src/core/structural/fireResistance';
import { runBatchCheck } from '../src/core/structural/batchChecks';

const pileBase = {
  pileSideMm: 300, pileLengthM: 9, tipResistanceR_KPa: 3200, avgShaftFrictionF_KPa: 38,
  gammaK: 1.4, pileCount: 4, pilesAlongX: 2, pilesAlongY: 2, pileSpacingXM: 0.9, pileSpacingYM: 0.9,
  verticalLoadKN: 1200, momentXKNM: 80, maxRowOffsetM: 0.45, sumX2M2: 0.81,
  soilModulusMPa: 20, poissonRatio: 0.3, concreteModulusMPa: 30000, allowableSettlementMm: 100,
  horizontalForceKN: 25, proportionalCoefficientKNM4: 8000, horizontalAllowanceMm: 10,
  negativeFrictionLengthM: 2, negativeFrictionKPa: 10,
};

const foundationEl = { id: 'f1', code: 'Ф-1', name: 'Свайный фундамент', elementType: 'foundation' };

describe('СП 24 · сваи: осадка, горизонтальная нагрузка, отрицательное трение', () => {
  it('считает несущую способность, осадку одиночной и группы свай', () => {
    const res = checkPileFullSp24(pileBase);
    expect(res.passes).toBe(true);
    expect(res.fdKN).toBeGreaterThan(600);
    expect(res.allowPileKN).toBeCloseTo(res.fdKN / 1.4, 6);
    expect(res.singleSettlementMm).toBeGreaterThan(0);
    expect(res.singleSettlementMm).toBeLessThan(res.groupSettlementMm);
    expect(res.conditionalWidthM).toBeCloseTo(1.2, 6);
    expect(res.groupSettlementMm).toBeLessThan(100);
    expect(res.steps.length).toBeGreaterThanOrEqual(5);
    expect(res.steps.every(s => typeof s.clauseRef === 'string' && s.clauseRef.includes('СП 24'))).toBe(true);
  });

  it('проверяет горизонтальное перемещение и отрицательное трение', () => {
    const horizontalFail = checkPileFullSp24({ ...pileBase, horizontalForceKN: 120 });
    expect(horizontalFail.horizontalPasses).toBe(false);
    expect(horizontalFail.passes).toBe(false);
    expect(horizontalFail.warnings.some(w => w.includes('Горизонтальное перемещение'))).toBe(true);

    const downdragFail = checkPileFullSp24({
      ...pileBase, negativeFrictionLengthM: 9, negativeFrictionKPa: 60,
    });
    expect(downdragFail.negativeFrictionKN).toBeGreaterThan(400);
    expect(downdragFail.downdragPasses).toBe(false);
    expect(downdragFail.passes).toBe(false);
    expect(downdragFail.warnings.some(w => w.includes('отрицательного трения'))).toBe(true);
  });

  it('участвует в пакетном режиме', () => {
    const outcomes = runBatchCheck({ kind: 'pile-sp24', args: pileBase }, [foundationEl]);
    expect(outcomes[0].passes).toBe(true);
    expect(outcomes[0].steps.length).toBeGreaterThanOrEqual(5);
    const overloaded = runBatchCheck({ kind: 'pile-sp24', args: pileBase }, [foundationEl], { f1: 3600 });
    expect(overloaded[0].passes).toBe(false);
  });
});

describe('СП 64 · дерево: скалывание, смятие поперёк волокон, плоская форма, клееные элементы', () => {
  it('базовая балка проходит все проверки, включая новые', () => {
    const res = checkTimberElementSp64({
      grade: 'grade-2', widthMm: 100, heightMm: 200, spanM: 4,
      uniformLoadKNM: 2.5, axialCompressionKN: 30, effectiveLengthM: 2.8,
    });
    expect(res.passes).toBe(true);
    expect(res.shearStressMPa).toBeGreaterThan(0);
    expect(res.bearingStressMPa).toBeGreaterThan(0);
    expect(res.lateralPhi).toBeCloseTo(1, 6);
    expect(res.materialKind).toBe('solid');
    expect(res.steps.length).toBeGreaterThanOrEqual(5);
    expect(res.steps.some(s => s.clauseRef === 'СП 64.13330 п. 7.6')).toBe(true);
    expect(res.steps.some(s => s.clauseRef === 'СП 64.13330 п. 7.9')).toBe(true);
  });

  it('ловит недобор по скалыванию, смятию и устойчивости плоской формы', () => {
    const shearFail = checkTimberElementSp64({
      grade: 'grade-2', widthMm: 100, heightMm: 100, spanM: 0.8,
      uniformLoadKNM: 30, axialCompressionKN: 0, effectiveLengthM: 0.8,
    });
    expect(shearFail.shearRatio).toBeGreaterThan(1);
    expect(shearFail.passes).toBe(false);

    const bearingFail = checkTimberElementSp64({
      grade: 'grade-2', widthMm: 100, heightMm: 200, spanM: 4,
      uniformLoadKNM: 2.5, axialCompressionKN: 0, effectiveLengthM: 2.8,
      supportLengthMm: 10,
    });
    expect(bearingFail.bearingRatio).toBeGreaterThan(1);
    expect(bearingFail.warnings.some(w => w.includes('Смятие поперёк волокон'))).toBe(true);

    const lateralFail = checkTimberElementSp64({
      grade: 'grade-2', widthMm: 60, heightMm: 250, spanM: 5,
      uniformLoadKNM: 1.5, axialCompressionKN: 0, effectiveLengthM: 5,
    });
    expect(lateralFail.lateralPhi).toBeLessThan(1);
    expect(lateralFail.lateralRatio).toBeGreaterThan(1);
    expect(lateralFail.passes).toBe(false);
  });

  it('клееный брус использует свои сопротивления', () => {
    const solid = checkTimberElementSp64({
      grade: 'grade-2', widthMm: 100, heightMm: 200, spanM: 4,
      uniformLoadKNM: 2.5, axialCompressionKN: 0, effectiveLengthM: 2.8,
    });
    const glulam = checkTimberElementSp64({
      grade: 'glulam-1', widthMm: 100, heightMm: 200, spanM: 4,
      uniformLoadKNM: 2.5, axialCompressionKN: 0, effectiveLengthM: 2.8,
    });
    expect(glulam.materialKind).toBe('glulam');
    expect(glulam.bendingRatio).toBeLessThan(solid.bendingRatio);
    expect(glulam.warnings.some(w => w.includes('Клееный элемент'))).toBe(true);
    expect(glulam.passes).toBe(true);
  });
});

describe('ОВ/ВК · естественная тяга, увязка ветвей и стояков, пожарный водопровод', () => {
  it('естественная тяга: давление, расход и проверка требуемого расхода', () => {
    const ok = calculateNaturalDraft({
      heightM: 6, indoorTempC: 18, outdoorTempC: -15,
      openingAreaM2: 0.5, dischargeCoeff: 0.65,
      requiredFlowM3PerHour: 1200, pressureLossPa: 2,
    });
    expect(ok.availablePressurePa).toBeGreaterThan(8);
    expect(ok.flowM3PerHour).toBeGreaterThan(1200);
    expect(ok.passes).toBe(true);
    expect(ok.steps.every(s => typeof s.clauseRef === 'string' && s.clauseRef.includes('СП 60.13330'))).toBe(true);

    const weak = calculateNaturalDraft({
      heightM: 1.5, indoorTempC: 16, outdoorTempC: 14,
      openingAreaM2: 0.2, requiredFlowM3PerHour: 2000, pressureLossPa: 2,
    });
    expect(weak.passes).toBe(false);
    expect(weak.warnings.some(w => w.includes('Гравитационное давление') || w.includes('Расход через проём'))).toBe(true);
  });

  it('аэродинамическая увязка ветвей: диктующая ветвь и диафрагмы', () => {
    const res = balanceVentilationBranches({
      maxVelocityMS: 8,
      branches: [
        { id: 'b1', name: 'Ветвь 1', flowM3PerHour: 600, diameterMm: 200, lengthM: 8, localLossCoeff: 2 },
        { id: 'b2', name: 'Ветвь 2', flowM3PerHour: 450, diameterMm: 160, lengthM: 16, localLossCoeff: 3 },
      ],
    });
    expect(res.passes).toBe(true);
    expect(res.disposingBranchName).toBe('Ветвь 2');
    expect(res.branches[0].requiredRegulationPa).toBeGreaterThan(0);
    expect(res.branches[0].requiredOrificeAreaMm2).toBeGreaterThan(0);
    expect(res.branches[1].requiredRegulationPa).toBeCloseTo(0, 6);
    expect(res.regulatedBranchesCount).toBe(1);
    expect(res.steps.some(s => s.clauseRef?.includes('СП 60.13330'))).toBe(true);
    expect(() => balanceVentilationBranches({ branches: [] })).toThrow('хотя бы одну');
  });

  it('гидравлическая увязка стояков: потери, шайбы и скорость', () => {
    const res = balanceWaterRisers({
      risers: [
        { id: 'r1', name: 'Стояк 1', flowLPerSec: 1.6, diameterMm: 32, lengthM: 18, localLossCoeff: 3 },
        { id: 'r2', name: 'Стояк 2', flowLPerSec: 1.2, diameterMm: 32, lengthM: 10, localLossCoeff: 3 },
      ],
    });
    expect(res.passes).toBe(true);
    expect(res.disposingRiserName).toBe('Стояк 1');
    expect(res.risers[1].requiredThrottleM).toBeGreaterThan(0);
    expect(res.risers[1].requiredWasherDiameterMm).toBeGreaterThan(0);
    expect(res.regulatedRisersCount).toBe(1);
    expect(res.steps.some(s => s.clauseRef?.includes('СП 30.13330'))).toBe(true);

    const fast = balanceWaterRisers({
      risers: [{ id: 'r1', name: 'Стояк 1', flowLPerSec: 3.0, diameterMm: 25, lengthM: 10 }],
    });
    expect(fast.passes).toBe(false);
    expect(fast.warnings.some(w => w.includes('Скорость воды'))).toBe(true);
  });

  it('пожарный водопровод: число струй, диаметр стояка, напор', () => {
    expect(suggestFireJets('public', 12000)).toEqual({ jets: 2, flowPerJetLPerSec: 2.5 });
    expect(suggestFireJets('residential', 4000)).toEqual({ jets: 1, flowPerJetLPerSec: 2.5 });

    const ok = calculateFireWaterSupply({
      buildingKind: 'public', buildingVolumeM3: 12000,
      riserHeightM: 18, horizontalLengthM: 12, guaranteedHeadM: 60,
    });
    expect(ok.jetsCount).toBe(2);
    expect(ok.jetFlowLPerSec).toBe(2.5);
    expect(ok.totalFlowLPerSec).toBeCloseTo(5, 6);
    expect(ok.adoptedDiameterMm).toBeGreaterThanOrEqual(50);
    expect(ok.velocityPasses).toBe(true);
    expect(ok.headPasses).toBe(true);
    expect(ok.requiredHeadM).toBeGreaterThan(30);
    expect(ok.passes).toBe(true);
    expect(ok.steps.some(s => s.clauseRef?.includes('СП 10.13130'))).toBe(true);

    const noHead = calculateFireWaterSupply({
      buildingKind: 'public', buildingVolumeM3: 12000,
      riserHeightM: 18, horizontalLengthM: 12, guaranteedHeadM: 25,
    });
    expect(noHead.headPasses).toBe(false);
    expect(noHead.pumpDeficitM).toBeGreaterThan(0);
    expect(noHead.passes).toBe(false);
    expect(noHead.warnings.some(w => w.includes('Требуемый напор'))).toBe(true);
  });
});

describe('СП 14 · сейсмика с кручением и СП 2.13130/468/433 · огнестойкость', () => {
  const seismicBase = {
    seismicityPoints: 7 as const, soilCategory: 'II' as const, buildingType: 'frame-rc' as const,
    floorCount: 9, floorHeightM: 3, floorWeightKN: 800,
  };

  it('без размера в плане кручение не учитывается, с размером — считается M_t и усиление крайней рамы', () => {
    const base = calculateSeismicLoadSp14(seismicBase);
    expect(base.torsionConsidered).toBe(false);
    expect(base.steps).toHaveLength(4);
    expect(base.warnings).toHaveLength(1);

    const torsion = calculateSeismicLoadSp14({ ...seismicBase, planWidthM: 24, stiffnessEccentricityM: 2 });
    expect(torsion.torsionConsidered).toBe(true);
    expect(torsion.torsionalEccentricityM).toBeCloseTo(2 + 0.05 * 24, 6);
    expect(torsion.baseTorsionalMomentKNM).toBeCloseTo(torsion.baseShearKN * torsion.torsionalEccentricityM, 6);
    expect(torsion.torsionalShearFactor).toBeCloseTo(1 + torsion.torsionalEccentricityM / 24, 6);
    expect(torsion.floors[0].designStoryShearWithTorsionKN).toBeGreaterThan(torsion.floors[0].storyShearKN);
    expect(torsion.steps).toHaveLength(5);
    expect(torsion.steps[4].clauseRef).toContain('СП 14.13330');
    expect(torsion.warnings.some(w => w.includes('кручение'))).toBe(true);
    expect(torsion.baseShearKN).toBeCloseTo(base.baseShearKN, 6);
  });

  it('огнестойкость ссылается на методики СП: СП 468 для ЖБ и СП 433 для стали', () => {
    const rc = checkFireResistance({
      memberKind: 'rc-slab', buildingDegree: 'II', loadUtilization: 0.7,
      thicknessMm: 120, axisDistanceMm: 30,
    });
    expect(rc.steps.some(s => s.clauseRef?.includes('СП 468.1325800.2019'))).toBe(true);
    expect(rc.warnings[0]).toContain('СП 468.1325800.2019');
    expect(rc.passes).toBe(true);

    const steel = checkFireResistance({
      memberKind: 'steel', buildingDegree: 'II', loadUtilization: 0.7,
      areaCm2: 32.7, heatedPerimeterCm: 95,
    });
    expect(steel.steps.some(s => s.clauseRef?.includes('СП 433.1325800.2016'))).toBe(true);
    expect(steel.passes).toBe(true);
  });
});
