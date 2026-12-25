import { describe, expect, it } from 'vitest';
import {
  ESTIMATE_BASE_REGION_ID,
  ESTIMATE_COEFFICIENTS,
  ESTIMATE_RATES,
  ESTIMATE_SOURCE_NOTE,
  REGIONAL_INDEXES,
  estimateRateStructure,
  estimateUnitRate,
  findEstimateRate,
  findRegionalIndex,
  matchEstimateRate,
  searchEstimateRates,
} from '../src/core/norms/estimateRates';
import {
  buildEstimateObjectSummary,
  buildEstimateXlsx,
  calculateEstimate,
  recalculateWorkItemsForEstimate,
} from '../src/core/pto/estimate';
import type { WorkVolumeItem } from '../src/core/pto/model';
import type { ProjectRegistry } from '../src/core/projects/model';
import {
  STARTER_KITS,
  buildStarterKitParticipants,
  buildStarterKitRecords,
  getStarterKit,
  starterKitStats,
  starterKitWorkRate,
  starterKitWorkUnitCost,
} from '../src/core/projects/starterKits';

const now = '2026-06-20T00:00:00.000Z';

const workItem = (overrides: Partial<WorkVolumeItem>): WorkVolumeItem => ({
  id: 'item-1',
  projectId: 'project-1',
  elementId: null,
  code: 'ВОР-01',
  name: 'Работа',
  unitLabel: 'м³',
  plannedQuantity: 10,
  completedQuantity: 5,
  normativeMaterialQty: 10,
  actualMaterialQty: 5,
  unitRateCost: null,
  rateCode: null,
  sourceSolidId: null,
  sourceSolidRevision: null,
  note: '',
  createdAt: now,
  updatedAt: now,
  revision: 1,
  ...overrides,
});

const registryWithObject = (): ProjectRegistry => ({
  projects: [],
  objects: [{
    id: 'obj-1', projectId: 'project-1', name: 'Корпус 1', address: 'ул. Строителей, 1',
    description: '', status: 'active', createdAt: now, updatedAt: now,
  }],
  buildings: [{
    id: 'bld-1', projectId: 'project-1', objectId: 'obj-1', name: 'Секция А', purpose: 'Производство',
    createdAt: now, updatedAt: now,
  }],
  levels: [{
    id: 'lvl-1', projectId: 'project-1', buildingId: 'bld-1', name: 'Отм. 0.000', elevationMm: 0, order: 1,
    createdAt: now, updatedAt: now,
  }],
  elements: [{
    id: 'el-1', projectId: 'project-1', buildingId: 'bld-1', levelId: 'lvl-1', code: 'Ф-1',
    name: 'Фундамент', elementType: 'foundation', source: 'manual', revision: 1, createdAt: now, updatedAt: now,
  }],
});

describe('справочник укрупнённых расценок и региональных индексов', () => {
  it('содержит расценки по видам работ, индексы субъектов и коэффициенты условий', () => {
    expect(ESTIMATE_RATES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ESTIMATE_RATES.map(rate => rate.id)).size).toBe(ESTIMATE_RATES.length);
    expect(new Set(ESTIMATE_RATES.map(rate => rate.code)).size).toBe(ESTIMATE_RATES.length);
    for (const rate of ESTIMATE_RATES) {
      expect(rate.baseRateRub).toBeGreaterThan(0);
      const sharesSum = rate.shares.materialsPct + rate.shares.laborPct + rate.shares.machineryPct
        + rate.shares.overheadPct + rate.shares.profitPct;
      expect(sharesSum).toBe(100);
    }
    expect(REGIONAL_INDEXES.length).toBeGreaterThanOrEqual(50);
    expect(new Set(REGIONAL_INDEXES.map(entry => entry.id)).size).toBe(REGIONAL_INDEXES.length);
    expect(findRegionalIndex(ESTIMATE_BASE_REGION_ID).index).toBe(1);
    expect(findRegionalIndex('moscow').index).toBeGreaterThan(1);
    expect(findRegionalIndex('spb').index).toBeGreaterThan(1);
    expect(findRegionalIndex('неизвестный субъект').id).toBe(ESTIMATE_BASE_REGION_ID);
    expect(ESTIMATE_COEFFICIENTS.some(item => item.id === 'base' && item.coefficient === 1)).toBe(true);
    expect(ESTIMATE_COEFFICIENTS.some(item => item.id === 'cramped' && item.coefficient > 1)).toBe(true);
    expect(ESTIMATE_COEFFICIENTS.every(item => item.coefficient > 0)).toBe(true);
    expect(ESTIMATE_SOURCE_NOTE).toContain('без НДС');
  });

  it('подбирает укрупнённую расценку по наименованию и единице измерения', () => {
    expect(matchEstimateRate('Бетонирование фундаментной плиты', 'м³').code).toBe('БЕТ-01');
    expect(matchEstimateRate('Кладка стен из газобетона с армированием', 'м³').code).toBe('КЛД-01');
    expect(matchEstimateRate('Устройство скатной кровли из металлочерепицы', 'м²').code).toBe('КРВ-01');
    expect(matchEstimateRate('Монтаж окон и входных дверей', 'шт').code).toBe('ОКН-01');
    expect(matchEstimateRate('Внутренние отделочные работы', 'м²').code).toBe('ОТД-01');
    expect(matchEstimateRate('Монтаж инженерных систем: ОВ, ВК, ЭО', 'м').code).toBe('ИНЖ-01');
    expect(matchEstimateRate('Прокладка кабеля АПвВнг 3×240', 'м').code).toBe('ИНЖ-12');
    expect(matchEstimateRate('Укладка асфальтобетона проездов и тротуаров', 'м²').code).toBe('ДРГ-01');
    expect(matchEstimateRate('Неизвестная операция', 'кг').code).toBe('ПРЧ-07');
    expect(searchEstimateRates('бетонирование').length).toBeGreaterThan(0);
    expect(findEstimateRate('БЕТ-01')?.unit).toBe('м³');
  });

  it('считает расценку с индексом и коэффициентом и показывает структуру цены', () => {
    const rate = findEstimateRate('БЕТ-01')!;
    const applied = estimateUnitRate(rate, 1.25, 1.15);
    expect(applied).toBeCloseTo(rate.baseRateRub * 1.25 * 1.15, 2);
    const structure = estimateRateStructure(rate, 1.25, 1.15);
    expect(structure.materialsRub).toBeGreaterThan(0);
    expect(structure.laborRub).toBeGreaterThan(0);
    expect(structure.machineryRub).toBeGreaterThan(0);
    expect(structure.overheadRub).toBeGreaterThan(0);
    expect(structure.profitRub).toBeGreaterThan(0);
    expect(
      structure.materialsRub + structure.laborRub + structure.machineryRub
      + structure.overheadRub + structure.profitRub,
    ).toBeCloseTo(applied, 2);
  });

  it('собирает смету ВОР по позициям справочника, ручным расценкам и без расценки', () => {
    const baseRate = findEstimateRate('БЕТ-01')!;
    const items = [
      workItem({
        id: 'i1',
        elementId: 'el-1',
        code: 'ВОР-01',
        name: 'Бетонирование фундамента',
        plannedQuantity: 10,
        completedQuantity: 4,
        rateCode: baseRate.id,
        unitRateCost: estimateUnitRate(baseRate, 1.25, 1.1),
      }),
      workItem({
        id: 'i2',
        code: 'ВОР-02',
        name: 'Ручная позиция',
        unitLabel: 'м²',
        plannedQuantity: 20,
        completedQuantity: 10,
        unitRateCost: 500,
      }),
      workItem({
        id: 'i3',
        code: 'ВОР-03',
        name: 'Без расценки',
        plannedQuantity: 5,
        completedQuantity: 0,
        unitRateCost: null,
      }),
    ];
    const settings = { regionId: 'moscow', coefficient: 1.1 };
    const summary = calculateEstimate(items, settings);

    expect(summary.region.id).toBe('moscow');
    expect(summary.coefficient).toBe(1.1);
    expect(summary.lines).toHaveLength(3);
    const baseLine = summary.lines[0];
    expect(baseLine.appliedRateRub).toBeCloseTo(estimateUnitRate(baseRate, 1.25, 1.1), 2);
    expect(baseLine.plannedCostRub).toBeCloseTo(baseLine.appliedRateRub * 10, 2);
    expect(baseLine.completedCostRub).toBeCloseTo(baseLine.appliedRateRub * 4, 2);
    expect(summary.baseLinkedItems).toBe(1);
    expect(summary.manualItems).toBe(1);
    expect(summary.unpricedItems).toBe(1);
    expect(summary.structure.manualRub).toBeCloseTo(10000, 2);
    expect(summary.structure.materialsRub).toBeGreaterThan(0);
    expect(summary.plannedCostRub).toBeCloseTo(baseLine.plannedCostRub + 10000, 2);
    expect(summary.completedCostRub).toBeCloseTo(baseLine.completedCostRub + 5000, 2);
  });

  it('пересчитывает только позиции, привязанные к справочнику', () => {
    const rate = findEstimateRate('БЕТ-01')!;
    const items = [
      workItem({
        id: 'i1',
        rateCode: rate.id,
        unitRateCost: estimateUnitRate(rate, 1.25, 1),
      }),
      workItem({
        id: 'i2',
        unitRateCost: 777,
      }),
    ];
    const updated = recalculateWorkItemsForEstimate(items, { regionId: 'spb', coefficient: 1.02 }, '2026-06-21T00:00:00.000Z');
    expect(updated).toHaveLength(1);
    expect(updated[0].id).toBe('i1');
    expect(updated[0].unitRateCost).toBeCloseTo(estimateUnitRate(rate, 1.18, 1.02), 2);
    expect(updated[0].revision).toBe(2);
    expect(updated[0].updatedAt).toBe('2026-06-21T00:00:00.000Z');
  });

  it('формирует отдельную сводку по объекту и выгрузку сметы в Excel', async () => {
    const rate = findEstimateRate('БЕТ-01')!;
    const items = [
      workItem({
        id: 'i1',
        elementId: 'el-1',
        plannedQuantity: 10,
        completedQuantity: 5,
        rateCode: rate.id,
        unitRateCost: estimateUnitRate(rate, 1.25, 1),
      }),
    ];
    const registry = registryWithObject();
    const settings = { regionId: 'moscow', coefficient: 1 };
    const rows = buildEstimateObjectSummary(items, registry, settings);
    expect(rows).toHaveLength(1);
    expect(rows[0].objectName).toBe('Корпус 1');
    expect(rows[0].itemsCount).toBe(1);
    expect(rows[0].plannedCostRub).toBeCloseTo(estimateUnitRate(rate, 1.25, 1) * 10, 2);
    expect(rows[0].costSharePct).toBeCloseTo(100, 2);

    const blob = buildEstimateXlsx({
      projectName: 'ЖК Север',
      objectName: 'Корпус 1',
      workItems: items,
      settings,
      registry,
      date: '2026-06-20',
    });
    expect(blob.size).toBeGreaterThan(1000);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
  });
});

describe('стартовые наборы считают смету по базе расценок', () => {
  it('для каждой работы стартового набора подбирается расценка и стоимость', () => {
    for (const kit of STARTER_KITS) {
      for (const work of kit.works) {
        const rate = starterKitWorkRate(work);
        expect(rate, `${kit.id}: ${work.name}`).toBeTruthy();
        expect(starterKitWorkUnitCost(work), `${kit.id}: ${work.name}`).toBeGreaterThan(0);
      }
      const expected = kit.works.reduce((sum, work) => sum + work.quantity * starterKitWorkUnitCost(work), 0);
      expect(starterKitStats(kit).estimatedCost, kit.id).toBeCloseTo(expected, 2);
    }
  });

  it('позиции ВОР стартового набора получают код расценки и стоимость по справочнику', () => {
    const kit = getStarterKit('prom-corpus-steel')!;
    const participants = buildStarterKitParticipants('project-1', kit.objectName);
    const records = buildStarterKitRecords(kit, {
      projectId: 'project-1',
      projectCode: kit.code,
      projectName: kit.name,
      objectName: kit.objectName,
      objectAddress: kit.address,
      today: '2026-06-20',
      elements: kit.elements.map((element, index) => ({ id: `el-${index}`, code: element.code, name: element.name })),
      participants,
    });
    expect(records.workItems).toHaveLength(kit.works.length);
    expect(records.workItems.every(item => Boolean(item.rateCode) && (item.unitRateCost ?? 0) > 0)).toBe(true);
    expect(records.workItems[0].unitRateCost).toBeCloseTo(starterKitWorkUnitCost(kit.works[0]), 2);
  });
});
