import { describe, expect, it } from 'vitest';
import {
  LOOP_STEEL_GRADES,
  TRAVERSE_TUBES,
  checkLiftingTraverse,
  checkMountingLoop,
  traverseTubeProperties,
} from '../src/core/field/mountingLoopsAndTraverse';

const G = 9.80665;

const loopBase = {
  elementMassTons: 4.2,
  loopCount: 4,
  workingLoops: 3,
  slingAngleDeg: 0,
  dynamicFactor: 1.4,
  steelGrade: 'A240' as const,
  providedDiameterMm: 14,
  anchorageLengthMm: 450,
};

const traverseBase = {
  loadMassTons: 6,
  dynamicFactor: 1.1,
  spanM: 2.4,
  branchAngleDeg: 20,
  tube: TRAVERSE_TUBES.find(t => t.id === '108x5')!,
  steel: 'C245' as const,
  eyeHeightMm: 160,
  weldLegMm: 6,
  weldLengthMm: 240,
};

describe('Монтажные петли ЖБ изделий', () => {
  it('изделие 4,2 т на 3 петли Ø14 А240: сечение и анкеровка', () => {
    const res = checkMountingLoop(loopBase);
    // N_п = 1,4·4,2·9,807/3 = 19,22 кН
    expect(res.tensionPerLoopKN).toBeCloseTo((1.4 * 4.2 * G) / 3, 6);
    // A_s,тр = 19,22·10³/215 = 89,4 мм² → d = 10,67 мм → по сортаменту Ø12
    expect(res.requiredAreaMm2).toBeCloseTo((res.tensionPerLoopKN * 1000) / 215, 6);
    expect(res.selectedDiameterMm).toBe(12);
    expect(res.providedAreaMm2).toBeCloseTo((Math.PI * 14 * 14) / 4, 6);
    // l_an ≥ max(30·14; 250) = 420 мм
    expect(res.minAnchorageMm).toBe(420);
    expect(res.areaPasses).toBe(true);
    expect(res.anchoragePasses).toBe(true);
    expect(res.diameterPasses).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.effectiveLoops).toBe(3);
    expect(res.steps).toHaveLength(5);
  });

  it('угол стропа и число рабочих петель увеличивают растяжение', () => {
    const vertical = checkMountingLoop(loopBase);
    const angled = checkMountingLoop({ ...loopBase, slingAngleDeg: 30 });
    expect(angled.tensionPerLoopKN).toBeCloseTo(vertical.tensionPerLoopKN / Math.cos(Math.PI / 6), 6);
    // 4 петли, все рабочие — усилие на петлю меньше
    const fourWorking = checkMountingLoop({ ...loopBase, workingLoops: 4 });
    expect(fourWorking.tensionPerLoopKN).toBeCloseTo((vertical.tensionPerLoopKN * 3) / 4, 6);
    expect(angled.warnings.some(w => w.includes('Угол ветви более 45'))).toBe(false);
    expect(checkMountingLoop({ ...loopBase, slingAngleDeg: 50 }).warnings.some(w => w.includes('Угол ветви более 45'))).toBe(true);
  });

  it('малый диаметр и короткая анкеровка не проходят', () => {
    const res = checkMountingLoop({ ...loopBase, providedDiameterMm: 8, anchorageLengthMm: 200 });
    expect(res.areaPasses).toBe(false); // 50,3 мм² < 89,4 мм²
    expect(res.anchoragePasses).toBe(false); // 200 < 250
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Сечение петли недостаточно'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Длина анкеровки'))).toBe(true);
  });

  it('4 петли без балансирной траверсы считаются по 3 рабочим', () => {
    const res = checkMountingLoop({ ...loopBase, workingLoops: undefined });
    expect(res.effectiveLoops).toBe(3);
    expect(res.warnings.some(w => w.includes('принято 3 рабочих'))).toBe(true);
    const two = checkMountingLoop({ ...loopBase, loopCount: 2, workingLoops: undefined });
    expect(two.effectiveLoops).toBe(2);
  });

  it('проверяет исходные данные и классы стали', () => {
    expect(() => checkMountingLoop({ ...loopBase, elementMassTons: 0 })).toThrow('Масса изделия G, т: значение должно быть больше нуля.');
    expect(() => checkMountingLoop({ ...loopBase, loopCount: 1 })).toThrow('Число монтажных петель должно быть целым и не менее 2.');
    expect(() => checkMountingLoop({ ...loopBase, workingLoops: 5 })).toThrow('Число рабочих петель должно быть целым от 1 до общего числа петель.');
    expect(() => checkMountingLoop({ ...loopBase, slingAngleDeg: 90 })).toThrow('Угол ветви стропа от вертикали должен быть в диапазоне');
    expect(() => checkMountingLoop({ ...loopBase, dynamicFactor: 0.8 })).toThrow('Коэффициент динамичности должен быть не менее 1,0.');
    expect(LOOP_STEEL_GRADES.A240.rsMPa).toBe(215);
  });
});

describe('Траверса для подъёма', () => {
  it('труба 108×5, ветви 20°: распор, момент и напряжения', () => {
    const res = checkLiftingTraverse(traverseBase);
    const V = (1.1 * 6 * G) / 2;
    expect(res.branchVerticalKN).toBeCloseTo(V, 6);
    expect(res.branchTensionKN).toBeCloseTo(V / Math.cos((20 * Math.PI) / 180), 6);
    expect(res.horizontalThrustKN).toBeCloseTo(V * Math.tan((20 * Math.PI) / 180), 6);
    expect(res.momentKNM).toBeCloseTo((res.horizontalThrustKN * 160) / 1000, 6);

    const props = traverseTubeProperties(traverseBase.tube);
    expect(res.areaMm2).toBeCloseTo(props.areaMm2, 6);
    expect(res.bendingStressMPa).toBeCloseTo((res.momentKNM * 1e6) / props.sectionModulusMm3, 6);
    expect(res.axialStressMPa).toBeCloseTo((res.axialForceKN * 1000) / props.areaMm2, 6);
    expect(res.totalStressMPa).toBeCloseTo(res.bendingStressMPa + res.axialStressMPa, 6);
    expect(res.strengthPasses).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.steps).toHaveLength(7);
  });

  it('большой угол ветвей и тонкая труба не проходят по прочности', () => {
    const res = checkLiftingTraverse({ ...traverseBase, branchAngleDeg: 45, tube: TRAVERSE_TUBES[0], loadMassTons: 10 });
    expect(res.horizontalThrustKN).toBeGreaterThan(40);
    expect(res.strengthPasses).toBe(false);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Прочность траверсы не обеспечена'))).toBe(true);
  });

  it('короткий шов проушины не проходит', () => {
    const res = checkLiftingTraverse({ ...traverseBase, weldLengthMm: 60, weldLegMm: 3 });
    expect(res.weldPasses).toBe(false);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Сварной шов проушины'))).toBe(true);
  });

  it('геометрия трубы считается по сортаменту', () => {
    const p = traverseTubeProperties({ id: 't', outerMm: 108, wallMm: 5 });
    expect(p.areaMm2).toBeCloseTo((Math.PI * (108 ** 2 - 98 ** 2)) / 4, 6);
    expect(p.sectionModulusMm3).toBeCloseTo(p.inertiaMm4 / 54, 6);
  });

  it('проверяет исходные данные', () => {
    expect(() => checkLiftingTraverse({ ...traverseBase, loadMassTons: 0 })).toThrow('Масса груза G, т: значение должно быть больше нуля.');
    expect(() => checkLiftingTraverse({ ...traverseBase, branchAngleDeg: 85 })).toThrow('Угол ветви от вертикали должен быть в диапазоне');
    expect(() => checkLiftingTraverse({ ...traverseBase, weldLegMm: 0 })).toThrow('Катет сварного шва k_f, мм: значение должно быть больше нуля.');
  });
});
