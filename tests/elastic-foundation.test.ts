import { describe, expect, it } from 'vitest';
import {
  analyzeStripOnElasticFoundation,
  checkFoundationSlabEccentric,
} from '../src/core/structural/elasticFoundation';

const stripDefaults = {
  lengthM: 12,
  widthM: 1,
  thicknessM: 0.4,
  elasticModulusMPa: 30000,
  subgradeModulusKNM3: 20000,
  uniformLoadKNPerM: 150,
  pointLoadKN: 300,
  pointLoadPositionM: 6,
  soilResistanceKPa: 250,
  allowableSettlementMm: 100,
};

const slabDefaults = {
  widthBM: 6,
  lengthLM: 8,
  verticalLoadKN: 4000,
  momentXKNM: 1200,
  momentYKNM: 800,
  subgradeModulusKNM3: 20000,
  soilResistanceKPa: 250,
  allowableTilt: 0.004,
  allowableSettlementMm: 100,
};

describe('Лента на упругом основании (модель Винклера)', () => {
  it('по умолчанию: равновесие, p_max 215,9 кПа, s_max 10,79 мм, M_max 179,5 кН·м', () => {
    const res = analyzeStripOnElasticFoundation(stripDefaults);

    expect(res.check).toBe('strip');
    expect(res.stations).toHaveLength(61);
    expect(res.stations[0].xM).toBeCloseTo(0, 6);
    expect(res.stations[60].xM).toBeCloseTo(12, 6);

    expect(res.flexuralRigidityKNM2).toBeCloseTo(160000, 3);
    expect(res.bedStiffnessKNPerM2).toBeCloseTo(20000, 6);
    expect(res.characteristicLengthM).toBeCloseTo(2.3784, 3);
    expect(res.flexuralLengthRatio).toBeCloseTo(5.0454, 3);

    expect(res.totalLoadKN).toBeCloseTo(2100, 6);
    expect(res.totalReactionKN).toBeCloseTo(2100, 2);
    expect(res.equilibriumErrorPct).toBeLessThan(0.01);

    expect(res.averagePressureKPa).toBeCloseTo(175, 6);
    expect(res.maxPressureKPa).toBeCloseTo(215.86, 1);
    expect(res.minPressureKPa).toBeCloseTo(133.27, 1);
    expect(res.maxSettlementMm).toBeCloseTo(10.793, 2);
    expect(res.minSettlementMm).toBeCloseTo(6.664, 2);
    expect(res.maxMomentKNM).toBeCloseTo(179.51, 1);
    expect(res.maxShearKN).toBeCloseTo(136.87, 1);
    expect(res.maxBendingStressMPa).toBeCloseTo(6.73, 2);

    expect(res.edgeLimitKPa).toBeCloseTo(300, 6);
    expect(res.passesAveragePressure).toBe(true);
    expect(res.passesEdgePressure).toBe(true);
    expect(res.passesSettlement).toBe(true);
    expect(res.passes).toBe(true);

    // Свободные концы: M = 0, Q = 0; решение симметрично относительно середины.
    expect(res.stations[0].momentKNM).toBe(0);
    expect(res.stations[60].momentKNM).toBe(0);
    expect(res.stations[0].shearKN).toBe(0);
    expect(res.stations[60].shearKN).toBe(0);
    for (const i of [3, 10, 20, 30]) {
      expect(res.stations[i].pressureKPa).toBeCloseTo(res.stations[60 - i].pressureKPa, 3);
      expect(res.stations[i].momentKNM).toBeCloseTo(res.stations[60 - i].momentKNM, 3);
      expect(res.stations[i].settlementMm).toBeCloseTo(res.stations[60 - i].settlementMm, 3);
    }

    expect(res.warnings.some(w => w.startsWith('Расчёт оценочный'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Отрицательные реакции'))).toBe(false);
    expect(res.warnings.some(w => w.includes('превышает R'))).toBe(false);

    expect(res.steps).toHaveLength(4);
    expect(res.steps.map(s => s.stepTitle)).toEqual([
      'Жёсткость и характеристическая длина ленты',
      'Отпор грунта и осадка по длине ленты',
      'Момент, поперечная сила и напряжение ленты',
      'Проверка давления и осадки ленты',
    ]);
    for (const step of res.steps) {
      expect(step.formula.length).toBeGreaterThan(0);
      expect(step.substitution && step.substitution.length).toBeGreaterThan(0);
      expect(step.result.length).toBeGreaterThan(0);
      expect(step.clauseRef).toBeTruthy();
    }
    expect(res.steps[0].result).toContain('EI = 160000 кН·м²');
    expect(res.steps[1].substitution).toContain('Σr·Δx');
    expect(res.steps[3].result).toBe('выполняется');
  });

  it('только равномерная нагрузка: w = q/(k·b) = 12,5 мм, p = 250 кПа, момент практически нулевой', () => {
    const res = analyzeStripOnElasticFoundation({
      ...stripDefaults, uniformLoadKNPerM: 250, pointLoadKN: 0, soilResistanceKPa: 250,
    });
    expect(res.maxSettlementMm).toBeCloseTo(12.5, 2);
    expect(res.minSettlementMm).toBeCloseTo(12.5, 2);
    expect(res.maxPressureKPa).toBeCloseTo(250, 1);
    expect(res.minPressureKPa).toBeCloseTo(250, 1);
    expect(res.maxReactionKNPerM).toBeCloseTo(250, 1);
    expect(res.maxMomentKNM).toBeLessThan(1e-3);
    expect(res.maxShearKN).toBeLessThan(1e-3);
    expect(res.passes).toBe(true);
  });

  it('сосредоточенная сила у края: отрицательные реакции и отрыв, равновесие сохраняется', () => {
    const res = analyzeStripOnElasticFoundation({
      ...stripDefaults, uniformLoadKNPerM: 0, pointLoadKN: 300, pointLoadPositionM: 3,
    });
    expect(res.totalLoadKN).toBeCloseTo(300, 6);
    expect(res.totalReactionKN).toBeCloseTo(300, 2);
    expect(res.equilibriumErrorPct).toBeLessThan(0.01);
    expect(res.maxPressureKPa).toBeCloseTo(66.29, 1);
    expect(res.minPressureKPa).toBeCloseTo(-4.685, 1);
    expect(res.maxSettlementMm).toBeCloseTo(3.314, 2);
    expect(res.minSettlementMm).toBeCloseTo(-0.234, 2);
    expect(res.maxMomentKNM).toBeCloseTo(181.33, 1);
    expect(res.warnings.some(w => w.includes('Отрицательные реакции'))).toBe(true);
    expect(res.passes).toBe(true);
  });

  it('короткая полоса: предупреждение βL < 1,5', () => {
    const res = analyzeStripOnElasticFoundation({
      ...stripDefaults, lengthM: 2, uniformLoadKNPerM: 0, pointLoadKN: 300, pointLoadPositionM: 1,
    });
    expect(res.flexuralLengthRatio).toBeLessThan(1.5);
    expect(res.warnings.some(w => w.includes('Полоса короткая'))).toBe(true);
    expect(res.stations).toHaveLength(61);
  });

  it('не проходит по давлению: p_ср и p_max больше R и 1,2·R', () => {
    const res = analyzeStripOnElasticFoundation({
      ...stripDefaults, uniformLoadKNPerM: 600, pointLoadKN: 0, soilResistanceKPa: 250,
    });
    expect(res.averagePressureKPa).toBeCloseTo(600, 6);
    expect(res.maxPressureKPa).toBeCloseTo(600, 1);
    expect(res.passesAveragePressure).toBe(false);
    expect(res.passesEdgePressure).toBe(false);
    expect(res.passesSettlement).toBe(true);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Давление под подошвой превышает R или 1,2·R'))).toBe(true);
    expect(res.steps[3].result).toBe('не выполняется');
  });

  it('не проходит по осадке: s_max больше предельной', () => {
    const res = analyzeStripOnElasticFoundation({
      ...stripDefaults, uniformLoadKNPerM: 1000, pointLoadKN: 0, soilResistanceKPa: 2000, allowableSettlementMm: 40,
    });
    expect(res.maxSettlementMm).toBeCloseTo(50, 2);
    expect(res.passesAveragePressure).toBe(true);
    expect(res.passesEdgePressure).toBe(true);
    expect(res.passesSettlement).toBe(false);
    expect(res.passes).toBe(false);
    expect(res.warnings.some(w => w.includes('Осадка ленты'))).toBe(true);
  });

  it('валидация входных данных ленты', () => {
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, lengthM: 0 }))
      .toThrow('Длина ленты L, м: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, widthM: 0 }))
      .toThrow('Ширина ленты b, м: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, thicknessM: 0 }))
      .toThrow('Толщина ленты h, м: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, elasticModulusMPa: 0 }))
      .toThrow('Модуль упругости бетона E, МПа: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, subgradeModulusKNM3: 0 }))
      .toThrow('Коэффициент постели k, кН/м³: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, uniformLoadKNPerM: -1 }))
      .toThrow('Равномерная нагрузка на 1 м длины ленты q, кН/м: значение должно быть конечным и неотрицательным.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, pointLoadKN: -1 }))
      .toThrow('Сосредоточенная сила P, кН: значение должно быть конечным и неотрицательным.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, uniformLoadKNPerM: 0, pointLoadKN: 0 }))
      .toThrow('Задайте равномерную нагрузку q или сосредоточенную силу P (хотя бы одну больше нуля).');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, soilResistanceKPa: 0 }))
      .toThrow('Расчётное сопротивление грунта R, кПа: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, allowableSettlementMm: 0 }))
      .toThrow('Предельная осадка s_u, мм: значение должно быть конечным и больше нуля.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, pointLoadPositionM: 13 }))
      .toThrow('Точка приложения сосредоточенной силы должна лежать в пределах длины ленты.');
    expect(() => analyzeStripOnElasticFoundation({ ...stripDefaults, pointLoadPositionM: -1 }))
      .toThrow('Точка приложения сосредоточенной силы должна лежать в пределах длины ленты.');
  });
});

describe('Фундаментная плита при внецентренной нагрузке', () => {
  it('полный контакт: краевые давления по формуле N/A ± M/W, крен и осадка по Винклеру', () => {
    const res = checkFoundationSlabEccentric(slabDefaults);

    expect(res.check).toBe('slab');
    expect(res.areaM2).toBeCloseTo(48, 6);
    expect(res.averagePressureKPa).toBeCloseTo(83.333, 2);
    expect(res.maxPressureKPa).toBeCloseTo(120.833, 2);
    expect(res.minPressureKPa).toBeCloseTo(45.833, 2);
    expect(res.edgeLimitKPa).toBeCloseTo(300, 6);
    expect(res.cornerPressuresKPa[0]).toBeCloseTo(45.833, 2);
    expect(res.cornerPressuresKPa[1]).toBeCloseTo(95.833, 2);
    expect(res.cornerPressuresKPa[2]).toBeCloseTo(120.833, 2);
    expect(res.cornerPressuresKPa[3]).toBeCloseTo(70.833, 2);

    expect(res.eccentricityXM).toBeCloseTo(0.3, 6);
    expect(res.eccentricityYM).toBeCloseTo(0.2, 6);
    expect(res.kernXM).toBeCloseTo(1, 6);
    expect(res.kernYM).toBeCloseTo(8 / 6, 6);
    expect(res.withinKernX).toBe(true);
    expect(res.withinKernY).toBe(true);

    expect(res.contactFraction).toBeCloseTo(1, 6);
    expect(res.upliftDetected).toBe(false);
    expect(res.tiltAlongX).toBeCloseTo((2 * (1200 / 48) / 6) / 20000, 9);
    expect(res.tiltAlongY).toBeCloseTo((2 * (800 / 64) / 8) / 20000, 9);
    expect(res.maxTilt).toBeCloseTo(4.45e-4, 7);
    expect(res.maxSettlementMm).toBeCloseTo(6.042, 2);
    expect(res.minSettlementMm).toBeCloseTo(2.292, 2);

    expect(res.passesAveragePressure).toBe(true);
    expect(res.passesEdgePressure).toBe(true);
    expect(res.passesTilt).toBe(true);
    expect(res.passesSettlement).toBe(true);
    expect(res.passes).toBe(true);

    expect(res.warnings.some(w => w.includes('Отрыв подошвы'))).toBe(false);
    expect(res.warnings.some(w => w.includes('Эксцентриситет вне ядра'))).toBe(false);
    expect(res.steps).toHaveLength(4);
    expect(res.steps[2].substitution).toContain('контакт 100 %');
    expect(res.steps[3].clauseRef).toBe('СП 22.13330 п. 5.6.31');
  });

  it('односторонний отрыв: контакт 5/6, p_max = 2N/(L·c) = 150 кПа, крен 0,0015', () => {
    const res = checkFoundationSlabEccentric({
      ...slabDefaults, verticalLoadKN: 3000, momentXKNM: 4000, momentYKNM: 0,
    });
    expect(res.eccentricityXM).toBeCloseTo(4000 / 3000, 6);
    expect(res.withinKernX).toBe(false);
    expect(res.withinKernY).toBe(true);
    expect(res.contactFraction).toBeCloseTo(5 / 6, 3);
    expect(res.upliftDetected).toBe(true);
    expect(res.maxPressureKPa).toBeCloseTo(150, 2);
    expect(res.minPressureKPa).toBeCloseTo(0, 5);
    expect(res.cornerPressuresKPa[0]).toBeCloseTo(-30, 1);
    expect(res.cornerPressuresKPa[1]).toBeCloseTo(150, 1);
    expect(res.cornerPressuresKPa[2]).toBeCloseTo(150, 1);
    expect(res.cornerPressuresKPa[3]).toBeCloseTo(-30, 1);
    expect(res.tiltAlongX).toBeCloseTo(0.0015, 6);
    expect(res.tiltAlongY).toBeCloseTo(0, 9);
    expect(res.maxTilt).toBeCloseTo(0.0015, 6);
    expect(res.maxSettlementMm).toBeCloseTo(7.5, 2);
    expect(res.minSettlementMm).toBeCloseTo(0, 5);
    expect(res.passesEdgePressure).toBe(true);
    expect(res.passesTilt).toBe(true);
    expect(res.passes).toBe(true);
    expect(res.warnings.some(w => w.includes('Отрыв подошвы'))).toBe(true);
    expect(res.warnings.some(w => w.includes('Эксцентриситет вне ядра'))).toBe(true);
    expect(res.steps[2].substitution).toContain('контакт 83 %');
  });

  it('двусторонний отрыв: контакт 81,7 %, p_max 198,3 кПа, крен 0,00157', () => {
    const res = checkFoundationSlabEccentric({
      ...slabDefaults, verticalLoadKN: 3000, momentXKNM: 3500, momentYKNM: 3000,
    });
    expect(res.contactFraction).toBeCloseTo(0.8173, 2);
    expect(res.upliftDetected).toBe(true);
    expect(res.maxPressureKPa).toBeCloseTo(198.3, 1);
    expect(res.minPressureKPa).toBeCloseTo(0, 5);
    expect(res.cornerPressuresKPa[0]).toBeCloseTo(-83.46, 1);
    expect(res.cornerPressuresKPa[1]).toBeCloseTo(85.32, 1);
    expect(res.cornerPressuresKPa[2]).toBeCloseTo(198.3, 1);
    expect(res.cornerPressuresKPa[3]).toBeCloseTo(29.51, 1);
    expect(res.tiltAlongX).toBeCloseTo(0.001407, 5);
    expect(res.tiltAlongY).toBeCloseTo(0.000706, 5);
    expect(res.maxTilt).toBeCloseTo(0.001574, 5);
    expect(res.maxSettlementMm).toBeCloseTo(9.915, 2);
    expect(res.passes).toBe(true);
  });

  it('не проходит по давлению, крену и осадке', () => {
    const pressure = checkFoundationSlabEccentric({ ...slabDefaults, soilResistanceKPa: 80 });
    expect(pressure.averagePressureKPa).toBeGreaterThan(80);
    expect(pressure.passesAveragePressure).toBe(false);
    expect(pressure.passes).toBe(false);
    expect(pressure.warnings.some(w => w.includes('Давление под подошвой превышает R или 1,2·R'))).toBe(true);

    const tilt = checkFoundationSlabEccentric({ ...slabDefaults, allowableTilt: 0.0002 });
    expect(tilt.maxTilt).toBeCloseTo(4.45e-4, 7);
    expect(tilt.passesTilt).toBe(false);
    expect(tilt.passes).toBe(false);
    expect(tilt.warnings.some(w => w.includes('Крен плиты'))).toBe(true);

    const settlement = checkFoundationSlabEccentric({ ...slabDefaults, allowableSettlementMm: 5 });
    expect(settlement.maxSettlementMm).toBeGreaterThan(5);
    expect(settlement.passesSettlement).toBe(false);
    expect(settlement.passes).toBe(false);
    expect(settlement.warnings.some(w => w.includes('Осадка плиты'))).toBe(true);

    const edge = checkFoundationSlabEccentric({
      ...slabDefaults, widthBM: 4, lengthLM: 4, verticalLoadKN: 1000, momentXKNM: 500, momentYKNM: 0, soilResistanceKPa: 90,
    });
    expect(edge.averagePressureKPa).toBeCloseTo(62.5, 6);
    expect(edge.maxPressureKPa).toBeCloseTo(109.375, 2);
    expect(edge.maxPressureKPa).toBeGreaterThan(1.2 * 90);
    expect(edge.withinKernX).toBe(true);
    expect(edge.contactFraction).toBeCloseTo(1, 4);
    expect(edge.passesAveragePressure).toBe(true);
    expect(edge.passesEdgePressure).toBe(false);
    expect(edge.passes).toBe(false);
    expect(edge.warnings.some(w => w.includes('Давление под подошвой превышает R или 1,2·R'))).toBe(true);
  });

  it('валидация входных данных плиты', () => {
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, widthBM: 0 }))
      .toThrow('Ширина плиты B, м: значение должно быть конечным и больше нуля.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, lengthLM: 0 }))
      .toThrow('Длина плиты L, м: значение должно быть конечным и больше нуля.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, verticalLoadKN: 0 }))
      .toThrow('Вертикальная нагрузка N, кН: значение должно быть конечным и больше нуля.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, momentXKNM: Number.NaN }))
      .toThrow('Момент Mx, кН·м: значение должно быть конечным.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, momentYKNM: Number.NaN }))
      .toThrow('Момент My, кН·м: значение должно быть конечным.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, subgradeModulusKNM3: 0 }))
      .toThrow('Коэффициент постели k, кН/м³: значение должно быть конечным и больше нуля.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, soilResistanceKPa: 0 }))
      .toThrow('Расчётное сопротивление грунта R, кПа: значение должно быть конечным и больше нуля.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, allowableTilt: 0 }))
      .toThrow('Предельный крен i_u: значение должно быть конечным и больше нуля.');
    expect(() => checkFoundationSlabEccentric({ ...slabDefaults, allowableSettlementMm: 0 }))
      .toThrow('Предельная осадка s_u, мм: значение должно быть конечным и больше нуля.');
  });
});
