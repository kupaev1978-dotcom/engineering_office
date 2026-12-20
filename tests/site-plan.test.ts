import { describe, expect, it } from 'vitest';
import {
  GENERATOR_RATINGS_KVA,
  TRANSFORMER_RATINGS_KVA,
  buildSitePlanPprDocx,
  calculateSitePowerLoads,
  calculateSiteWarehouseAreas,
  calculateSiteWaterDemand,
  calculateSiteWelfareAreas,
  summarizeSiteMachinery,
} from '../src/core/field/sitePlan';
import type { WorkScheduleTask } from '../src/core/pto/model';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

describe('site plan: temporary power supply', () => {
  const consumers = [
    { id: 'c1', name: 'Башенный кран', kind: 'power' as const, ratedPowerKW: 45, demandFactor: 0.3, cosPhi: 0.65 },
    { id: 'c2', name: 'Сварочный трансформатор', kind: 'technological' as const, ratedPowerKW: 25, demandFactor: 0.4, cosPhi: 0.7 },
    { id: 'c3', name: 'Прожекторы', kind: 'lighting' as const, ratedPowerKW: 8, demandFactor: 0.85, cosPhi: 0.9 },
  ];

  it('computes active, reactive and full power and picks a transformer', () => {
    const res = calculateSitePowerLoads({ consumers, sourceKind: 'transformer', reserveFactor: 1.1 });
    // P = 45·0.3 + 25·0.4 + 8·0.85 = 13.5 + 10 + 6.8 = 30.3 кВт
    expect(res.totalActiveKW).toBeCloseTo(30.3, 2);
    expect(res.totalRatedKW).toBeCloseTo(78, 3);
    // Q: 15.783 + 10.202 + 3.293 ≈ 29.278 квар
    expect(res.totalReactiveKvar).toBeCloseTo(29.278, 2);
    expect(res.totalFullKVA).toBeCloseTo(42.13, 1);
    expect(res.averageCosPhi).toBeCloseTo(0.719, 2);
    expect(res.requiredKVA).toBeCloseTo(res.totalFullKVA * 1.1, 3);
    expect(TRANSFORMER_RATINGS_KVA).toContain(res.selectedKVA);
    expect(res.selectedKVA).toBe(63);
    expect(res.selectedKVA).toBeGreaterThanOrEqual(res.requiredKVA);
    expect(res.steps.length).toBeGreaterThanOrEqual(5);
    expect(res.steps.some(s => s.clauseRef?.includes('ПУЭ') || s.clauseRef?.includes('76.13330'))).toBe(true);
    expect(res.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('uses the generator series when a generator is selected', () => {
    const res = calculateSitePowerLoads({ consumers, sourceKind: 'generator' });
    expect(GENERATOR_RATINGS_KVA).toContain(res.selectedKVA);
    expect(res.selectedKVA).toBe(60);
    expect(res.steps.some(s => s.stepTitle.includes('дизель-генератор'))).toBe(true);
  });

  it('rejects empty and invalid consumer rows', () => {
    expect(() => calculateSitePowerLoads({ consumers: [], sourceKind: 'transformer' })).toThrow(/хотя бы одного потребителя/);
    expect(() => calculateSitePowerLoads({
      consumers: [{ id: 'x', name: 'Кран', kind: 'power', ratedPowerKW: 10, demandFactor: 0.3, cosPhi: 1.2 }],
      sourceKind: 'transformer',
    })).toThrow(/cosφ/);
    expect(() => calculateSitePowerLoads({
      consumers: [{ id: 'x', name: 'Кран', kind: 'power', ratedPowerKW: 10, demandFactor: 0.3, cosPhi: 0.7 }],
      sourceKind: 'transformer',
      reserveFactor: 0.9,
    })).toThrow(/запаса/);
  });
});

describe('site plan: temporary water supply', () => {
  it('computes production, household and fire flows, pipe diameter and velocity', () => {
    const res = calculateSiteWaterDemand({
      production: [
        { id: 'w1', name: 'Полив бетона', shiftLiters: 2500 },
        { id: 'w2', name: 'Промывка техники', shiftLiters: 800 },
      ],
      workers: 30,
      householdNormLPerPerson: 25,
      demandFactor: 1.5,
      fireFlowLPerSec: 10,
      shiftHours: 8,
      velocityMS: 1.5,
    });
    // Q_пр = 3300·1.5/(8·3600) = 0.171875 л/с
    expect(res.productionFlowLPerSec).toBeCloseTo(0.171875, 6);
    // Q_хоз = 30·25·1.5/(8·3600) = 0.0390625 л/с
    expect(res.householdFlowLPerSec).toBeCloseTo(0.0390625, 6);
    expect(res.fireFlowLPerSec).toBe(10);
    expect(res.totalFlowLPerSec).toBeCloseTo(10.2109375, 5);
    // d = √(4·Q/(π·v)) ≈ 93.1 мм → принят Ø100 мм
    expect(res.designDiameterMm).toBeCloseTo(93.1, 1);
    expect(res.adoptedDiameterMm).toBe(100);
    expect(res.adoptedVelocityMS).toBeLessThan(2);
    expect(res.adoptedVelocityMS).toBeCloseTo(1.3, 1);
    expect(res.velocityPasses).toBe(true);
    expect(res.steps.length).toBeGreaterThanOrEqual(6);
    expect(res.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('flags velocity above 2 m/s for the adopted standard diameter', () => {
    const res = calculateSiteWaterDemand({
      production: [],
      workers: 0,
      householdNormLPerPerson: 0,
      demandFactor: 1,
      fireFlowLPerSec: 19.6,
      shiftHours: 8,
      velocityMS: 2.5,
    });
    expect(res.totalFlowLPerSec).toBeCloseTo(19.6, 5);
    expect(res.adoptedDiameterMm).toBe(100);
    expect(res.adoptedVelocityMS).toBeGreaterThan(2);
    expect(res.velocityPasses).toBe(false);
    expect(res.warnings.some(w => w.includes('выше 2,0'))).toBe(true);
  });

  it('rejects negative values', () => {
    expect(() => calculateSiteWaterDemand({ production: [], workers: -1 })).toThrow(/Численность/);
    expect(() => calculateSiteWaterDemand({ production: [{ id: 'w', name: 'Полив', shiftLiters: -5 }], workers: 10 })).toThrow(/расход в смену/);
    expect(() => calculateSiteWaterDemand({ production: [], workers: 10, shiftHours: 0 })).toThrow(/смены/);
  });
});


describe('site plan: warehouses, welfare and machinery', () => {
  it('computes warehouse stock, useful and total areas with usage factor', () => {
    const res = calculateSiteWarehouseAreas({
      rows: [
        { id: 'w1', name: 'Песок строительный', totalQuantity: 120, totalDays: 30, storageDays: 5, normPerM2: 2, usageFactor: 0.6 },
        { id: 'w2', name: 'Сборные ЖБ изделия', totalQuantity: 60, totalDays: 45, storageDays: 7, normPerM2: 1.2, usageFactor: 0.55 },
      ],
    });
    // Песок: запас 120·5/30 = 20; полезная 20/2 = 10; общая 10/0.6 = 16,67 м²
    expect(res.rows[0].stockQty).toBeCloseTo(20, 3);
    expect(res.rows[0].usefulM2).toBeCloseTo(10, 3);
    expect(res.rows[0].totalM2).toBeCloseTo(16.667, 2);
    // ЖБ: запас 60·7/45 = 9,333; полезная 9,333/1,2 = 7,778; общая 7,778/0,55 = 14,14 м²
    expect(res.rows[1].stockQty).toBeCloseTo(9.333, 2);
    expect(res.rows[1].totalM2).toBeCloseTo(14.141, 2);
    expect(res.totalStock).toBeCloseTo(29.333, 2);
    expect(res.totalUsefulM2).toBeCloseTo(17.778, 2);
    expect(res.totalAreaM2).toBeCloseTo(30.808, 2);
    expect(res.steps.length).toBeGreaterThanOrEqual(3);
    expect(res.warnings.length).toBeGreaterThanOrEqual(1);
  });

  it('validates warehouse rows and caps the stock by total demand', () => {
    expect(() => calculateSiteWarehouseAreas({ rows: [] })).toThrow(/позицию склада/);
    expect(() => calculateSiteWarehouseAreas({ rows: [
      { id: 'x', name: 'Песок', totalQuantity: 10, totalDays: 10, storageDays: 5, normPerM2: 1, usageFactor: 0 },
    ] })).toThrow(/коэффициент использования/);
    const capped = calculateSiteWarehouseAreas({ rows: [
      { id: 'x', name: 'Песок', totalQuantity: 10, totalDays: 10, storageDays: 15, normPerM2: 1, usageFactor: 0.5 },
    ] });
    expect(capped.rows[0].stockQty).toBeCloseTo(10, 5);
    expect(capped.warnings.some(w => w.includes('больше периода работ'))).toBe(true);
  });

  it('computes welfare areas by peak workers across stages', () => {
    const res = calculateSiteWelfareAreas({
      stages: [
        { id: 's1', name: 'Подготовительный период', workers: 12 },
        { id: 's2', name: 'Монтаж каркаса', workers: 45 },
        { id: 's3', name: 'Отделка', workers: 25 },
      ],
    });
    expect(res.peakWorkers).toBe(45);
    // нормы по умолчанию: гардеробные 0,7; бытовки 0,5; столовая 0,5; санузлы 0,1 м²/чел
    expect(res.wardrobeM2).toBeCloseTo(31.5, 2);
    expect(res.restM2).toBeCloseTo(22.5, 2);
    expect(res.canteenM2).toBeCloseTo(22.5, 2);
    expect(res.sanitaryM2).toBeCloseTo(4.5, 2);
    expect(res.totalM2).toBeCloseTo(81, 2);
    expect(res.stages[0].totalM2).toBeCloseTo(21.6, 2);
    expect(res.stages[1].totalM2).toBeCloseTo(81, 2);
    expect(res.steps.length).toBeGreaterThanOrEqual(6);
    expect(res.steps.some(s => s.clauseRef?.includes('44.13330'))).toBe(true);
  });

  it('validates welfare norms and stages', () => {
    expect(() => calculateSiteWelfareAreas({ stages: [] })).toThrow(/этап/);
    expect(() => calculateSiteWelfareAreas({ stages: [{ id: 's', name: 'Этап', workers: -2 }] })).toThrow(/численность/);
    expect(() => calculateSiteWelfareAreas({
      stages: [{ id: 's', name: 'Этап', workers: 10 }],
      norms: { wardrobeM2PerPerson: -1 },
    })).toThrow(/Норма площади/);
    const custom = calculateSiteWelfareAreas({
      stages: [{ id: 's', name: 'Этап', workers: 10 }],
      norms: { wardrobeM2PerPerson: 1, restM2PerPerson: 0, canteenM2PerPerson: 0, sanitaryM2PerPerson: 0 },
    });
    expect(custom.totalM2).toBeCloseTo(10, 4);
  });

  it('summarises machinery from the project schedule', () => {
    const task = (id: string, title: string, startDate: string, endDate: string, machineHours: number, laborManHours: number): WorkScheduleTask => ({
      id, projectId: 'p1', workItemId: null, elementId: null, title, startDate, endDate,
      progressPercent: 0, laborManHours, machineHours, assignedCrew: 'Бригада 1',
      createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', revision: 1,
    });
    const res = summarizeSiteMachinery([
      task('t1', 'Бетонирование плиты', '2026-12-01', '2026-12-10', 24, 320),
      task('t2', 'Монтаж каркаса', '2026-12-05', '2026-12-20', 40, 480),
    ]);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].durationDays).toBe(10);
    expect(res.rows[0].crewsNeeded).toBe(4);
    expect(res.totalMachineHours).toBeCloseTo(64, 3);
    expect(res.totalManHours).toBeCloseTo(800, 3);
    expect(res.totalDurationDays).toBe(20);
    expect(res.machineShifts).toBeCloseTo(8, 3);
    expect(res.avgMachinesPerShift).toBeCloseTo(0.4, 3);
    expect(res.steps.length).toBeGreaterThanOrEqual(3);
  });

  it('returns an empty machinery summary without schedule tasks', () => {
    const res = summarizeSiteMachinery([]);
    expect(res.rows).toHaveLength(0);
    expect(res.totalMachineHours).toBe(0);
    expect(res.steps).toHaveLength(0);
    expect(res.warnings.some(w => w.includes('Календарный график пуст'))).toBe(true);
  });

  it('builds the PPR Word table with warehouses, welfare and machinery', async () => {
    const warehouse = calculateSiteWarehouseAreas({
      rows: [{ id: 'w1', name: 'Песок строительный', totalQuantity: 120, totalDays: 30, storageDays: 5, normPerM2: 2, usageFactor: 0.6 }],
    });
    const welfare = calculateSiteWelfareAreas({ stages: [{ id: 's1', name: 'Основной период', workers: 45 }] });
    const machinery = summarizeSiteMachinery([]);
    const blob = buildSitePlanPprDocx({ projectName: 'ЖК Южный', warehouse, welfare, machinery, dateLabel: '20.12.2026' });
    const zip = readZip(new Uint8Array(await blob.arrayBuffer()));
    const xml = utf8.decode(zip.get('word/document.xml')!);
    expect(xml).toContain('Склады');
    expect(xml).toContain('Песок строительный');
    expect(xml).toContain('Бытовые помещения');
    expect(xml).toContain('Гардеробные');
    expect(xml).toContain('Машины и механизмы');
  });
});
