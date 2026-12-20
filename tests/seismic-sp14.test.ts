import { describe, expect, it } from 'vitest';
import {
  SEISMIC_BETA_MIN,
  SEISMIC_BUILDINGS,
  SEISMIC_POINT_COEFFICIENTS,
  SEISMIC_SOILS,
  SEISMIC_VERTICAL_FACTOR,
  calculateSeismicLoadSp14,
  seismicDynamicCoefficient,
  type SeismicBuildingType,
  type SeismicSoilCategory,
  type SeismicityPoints,
} from '../src/core/structural/seismicSp14';

const baseArgs = {
  seismicityPoints: 7 as SeismicityPoints,
  soilCategory: 'II' as SeismicSoilCategory,
  buildingType: 'frame-rc' as SeismicBuildingType,
  floorCount: 9,
  floorHeightM: 3,
  floorWeightKN: 800,
};

describe('Сейсмическая нагрузка по СП 14: коэффициенты и период', () => {
  it('коэффициент динамичности β(T): рост, плато и спад по грунтам', () => {
    expect(seismicDynamicCoefficient(0, 'II')).toBe(1);
    expect(seismicDynamicCoefficient(0.05, 'I')).toBeCloseTo(1.75, 6);
    expect(seismicDynamicCoefficient(0.1, 'I')).toBeCloseTo(2.5, 6);
    expect(seismicDynamicCoefficient(0.3, 'II')).toBeCloseTo(2.5, 6);
    expect(seismicDynamicCoefficient(0.4, 'I')).toBeCloseTo(2.5, 6);
    expect(seismicDynamicCoefficient(0.8, 'I')).toBeCloseTo(1.25, 6);
    expect(seismicDynamicCoefficient(1.2, 'II')).toBeCloseTo(2.5 * 0.4 / 1.2, 6);
    expect(seismicDynamicCoefficient(2.0, 'I')).toBeCloseTo(SEISMIC_BETA_MIN, 6);
    expect(seismicDynamicCoefficient(0.4, 'III')).toBeCloseTo(2.0, 6);
    expect(seismicDynamicCoefficient(0.8, 'III')).toBeCloseTo(2.0, 6);
    expect(seismicDynamicCoefficient(1.6, 'III')).toBeCloseTo(1.0, 6);
    expect(seismicDynamicCoefficient(4.0, 'III')).toBeCloseTo(SEISMIC_BETA_MIN, 6);
  });

  it('коэффициенты K, S и K_ψ заданы для 7/8/9 баллов, грунтов I–III и типов зданий', () => {
    expect(SEISMIC_POINT_COEFFICIENTS).toEqual({ 7: 0.1, 8: 0.2, 9: 0.4 });
    expect(SEISMIC_SOILS.I.coefficientS).toBe(1);
    expect(SEISMIC_SOILS.II.coefficientS).toBeCloseTo(1.1, 6);
    expect(SEISMIC_SOILS.III.coefficientS).toBeCloseTo(1.2, 6);
    expect(SEISMIC_BUILDINGS['frame-rc'].kPsi).toBe(1);
    expect(SEISMIC_BUILDINGS['wall-masonry'].kPsi).toBeCloseTo(0.9, 6);
    expect(SEISMIC_VERTICAL_FACTOR).toBeCloseTo(0.5, 6);
  });

  it('по умолчанию: 7 баллов, грунт II, ЖБ каркас, 9 этажей по 800 кН — T₁ 0,90 с, β 1,111, V₀ 694,7 кН, M₀ 13 200 кН·м', () => {
    const res = calculateSeismicLoadSp14(baseArgs);

    expect(res.floors).toHaveLength(9);
    expect(res.buildingHeightM).toBeCloseTo(27, 6);
    expect(res.totalWeightKN).toBeCloseTo(7200, 6);
    expect(res.periodS).toBeCloseTo(0.9, 6);
    expect(res.coefficientK).toBeCloseTo(0.1, 6);
    expect(res.coefficientS).toBeCloseTo(1.1, 6);
    expect(res.beta).toBeCloseTo(1.111111, 6);
    expect(res.kPsi).toBeCloseTo(1, 6);
    expect(res.betaCapped).toBe(false);

    expect(res.effectiveWeightKN).toBeCloseTo(5684.21, 1);
    expect(res.baseShearKN).toBeCloseTo(694.74, 1);
    expect(res.baseMomentKNM).toBeCloseTo(13200, 0);
    expect(res.verticalSeismicBaseKN).toBeCloseTo(347.37, 1);
    expect(res.maxFloorForceKN).toBeCloseTo(138.95, 1);
    expect(res.minFloorForceKN).toBeCloseTo(15.44, 2);

    // Равномерный вес этажей: η_k = 3k/(2n+1) = 3k/19; S_k пропорциональна k.
    const first = res.floors[0];
    const top = res.floors[8];
    expect(first.floor).toBe(1);
    expect(first.elevationM).toBeCloseTo(3, 6);
    expect(first.modeShape).toBeCloseTo(1 / 9, 6);
    expect(first.distributionFactor).toBeCloseTo(3 / 19, 6);
    expect(first.seismicForceKN).toBeCloseTo(15.4386, 2);
    expect(first.storyShearKN).toBeCloseTo(694.74, 1);
    expect(first.storyMomentKNM).toBeCloseTo(11115.79, 0);
    expect(first.permanentAxialKN).toBeCloseTo(7200, 6);
    expect(first.verticalSeismicKN).toBeCloseTo(347.37, 1);
    expect(first.designAxialMaxKN).toBeCloseTo(7547.37, 1);
    expect(first.designAxialMinKN).toBeCloseTo(6852.63, 1);

    expect(top.floor).toBe(9);
    expect(top.elevationM).toBeCloseTo(27, 6);
    expect(top.modeShape).toBeCloseTo(1, 6);
    expect(top.distributionFactor).toBeCloseTo(27 / 19, 6);
    expect(top.seismicForceKN).toBeCloseTo(138.95, 1);
    expect(top.storyShearKN).toBeCloseTo(138.95, 1);
    expect(top.storyMomentKNM).toBe(0);
    expect(top.permanentAxialKN).toBeCloseTo(800, 6);
    expect(top.designAxialMaxKN).toBeCloseTo(869.47, 1);
    expect(top.designAxialMinKN).toBeCloseTo(730.53, 1);

    expect(res.floors[4].seismicForceKN).toBeCloseTo(5 * first.seismicForceKN, 6);
    const sumForces = res.floors.reduce((sum, f) => sum + f.seismicForceKN, 0);
    expect(sumForces).toBeCloseTo(res.baseShearKN, 3);
    expect(res.baseShearKN).toBeCloseTo(
      res.coefficientK * res.coefficientS * res.beta * res.kPsi * res.effectiveWeightKN,
      3,
    );
    expect(res.maxDesignAxialKN).toBeCloseTo(7547.37, 1);
    expect(res.minDesignAxialKN).toBeCloseTo(730.53, 1);

    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain('Расчёт оценочный и упрощённый');
    expect(res.steps).toHaveLength(4);
    expect(res.steps.map(s => s.stepTitle)).toEqual([
      'Период основного тона и коэффициент динамичности',
      'Коэффициенты сейсмичности, грунта и типа здания',
      'Распределение сейсмической нагрузки по высоте (первый тон)',
      'Сочетание с постоянной нагрузкой и усилия для проверки несущих элементов',
    ]);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].result).toBe('T₁ = 0.90 с; β = 1.111');
    expect(res.steps[2].result).toContain('V₀ = 694.7 кН');
  });

  it('сейсмичность: 8 и 9 баллов дают K = 0,20 и 0,40, нагрузки вдвое и вчетверо больше', () => {
    const seven = calculateSeismicLoadSp14(baseArgs);
    const eight = calculateSeismicLoadSp14({ ...baseArgs, seismicityPoints: 8 });
    const nine = calculateSeismicLoadSp14({ ...baseArgs, seismicityPoints: 9 });

    expect(eight.coefficientK).toBeCloseTo(0.2, 6);
    expect(nine.coefficientK).toBeCloseTo(0.4, 6);
    expect(eight.baseShearKN).toBeCloseTo(2 * seven.baseShearKN, 3);
    expect(nine.baseShearKN).toBeCloseTo(4 * seven.baseShearKN, 3);
    expect(eight.baseMomentKNM).toBeCloseTo(2 * seven.baseMomentKNM, 0);
    expect(nine.baseMomentKNM).toBeCloseTo(4 * seven.baseMomentKNM, 0);
    expect(nine.warnings.some(w => w.includes('Сейсмичность 9 баллов'))).toBe(true);
  });

  it('грунты I, II, III: S и β по категории, для III — предупреждение', () => {
    const one = calculateSeismicLoadSp14({ ...baseArgs, soilCategory: 'I' });
    const two = calculateSeismicLoadSp14({ ...baseArgs, soilCategory: 'II' });
    const three = calculateSeismicLoadSp14({ ...baseArgs, soilCategory: 'III' });

    expect(one.coefficientS).toBeCloseTo(1, 6);
    expect(one.beta).toBeCloseTo(two.beta, 6);
    expect(one.baseShearKN).toBeCloseTo(two.baseShearKN * 1 / 1.1, 1);

    // Грунт III: β = 2,0·0,8/0,9 = 1,7778, S = 1,2 → V₀ = 1212,6 кН
    expect(three.beta).toBeCloseTo(1.777778, 5);
    expect(three.baseShearKN).toBeCloseTo(1212.63, 1);
    expect(three.warnings.some(w => w.includes('Грунты III категории'))).toBe(true);
  });

  it('тип здания: кирпичные стены — T₁ = 0,06·n, K_ψ = 0,9 → V₀ 1042,1 кН', () => {
    const res = calculateSeismicLoadSp14({ ...baseArgs, buildingType: 'wall-masonry' });
    expect(res.periodS).toBeCloseTo(0.54, 6);
    expect(res.kPsi).toBeCloseTo(0.9, 6);
    expect(res.beta).toBeCloseTo(2.5 * 0.4 / 0.54, 5);
    expect(res.baseShearKN).toBeCloseTo(1042.105, 1);
    expect(res.warnings.some(w => w.includes('Расчёт оценочный и упрощённый'))).toBe(true);
  });

  it('высокое здание: β ограничен снизу 0,8, предупреждения о периоде и высоте', () => {
    const res = calculateSeismicLoadSp14({ ...baseArgs, floorCount: 25 });
    expect(res.periodS).toBeCloseTo(2.5, 6);
    expect(res.beta).toBeCloseTo(SEISMIC_BETA_MIN, 6);
    expect(res.betaCapped).toBe(true);
    expect(res.baseShearKN).toBeCloseTo(1345.88, 1);
    expect(res.warnings.some(w => w.includes('Период T₁'))).toBe(true);
    expect(res.warnings.some(w => w.includes('ограничен снизу 0,8'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Здание выше 12 этажей'))).toBe(true);
  });

  it('один этаж: η₁ = 1, S₁ = K·S·β·K_ψ·Q, момент в уровне перекрытия равен нулю', () => {
    const res = calculateSeismicLoadSp14({ ...baseArgs, floorCount: 1 });
    expect(res.periodS).toBeCloseTo(0.1, 6);
    expect(res.beta).toBeCloseTo(2.5, 6);
    expect(res.floors[0].distributionFactor).toBeCloseTo(1, 6);
    expect(res.floors[0].seismicForceKN).toBeCloseTo(0.1 * 1.1 * 2.5 * 1 * 800, 6);
    expect(res.baseShearKN).toBeCloseTo(220, 6);
    expect(res.baseMomentKNM).toBeCloseTo(220 * 3, 6);
    expect(res.floors[0].storyMomentKNM).toBe(0);
    expect(res.floors[0].permanentAxialKN).toBeCloseTo(800, 6);
    expect(res.floors[0].verticalSeismicKN).toBeCloseTo(110, 6);
    expect(res.floors[0].designAxialMaxKN).toBeCloseTo(910, 6);
    expect(res.floors[0].designAxialMinKN).toBeCloseTo(690, 6);
  });

  it('валидация входных данных', () => {
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, floorCount: 0 }))
      .toThrow('Число этажей должно быть целым от 1 до 60.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, floorCount: 2.5 }))
      .toThrow('Число этажей должно быть целым от 1 до 60.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, floorCount: 61 }))
      .toThrow('Число этажей должно быть целым от 1 до 60.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, floorHeightM: 0 }))
      .toThrow('Высота этажа h, м: значение должно быть конечным и больше нуля.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, floorWeightKN: 0 }))
      .toThrow('Вес этажа Q, кН: значение должно быть конечным и больше нуля.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, seismicityPoints: 10 as unknown as SeismicityPoints }))
      .toThrow('Сейсмичность площадки должна быть 7, 8 или 9 баллов.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, soilCategory: 'IV' as unknown as SeismicSoilCategory }))
      .toThrow('Категория грунта по сейсмическим свойствам должна быть I, II или III.');
    expect(() => calculateSeismicLoadSp14({ ...baseArgs, buildingType: 'unknown' as unknown as SeismicBuildingType }))
      .toThrow('Выберите тип здания из списка.');
    expect(() => seismicDynamicCoefficient(0.5, 'IV' as unknown as SeismicSoilCategory))
      .toThrow('Категория грунта по сейсмическим свойствам должна быть I, II или III.');
  });
});
