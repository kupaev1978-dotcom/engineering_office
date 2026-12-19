import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  calculateFinishingAndScreedNorms,
  calculateSteelProtectionAndFireNorms,
  calculateWaterproofingNorms,
  estimateSteelProfileHeatedPerimeterCm,
  FIELD_MATERIAL_NORMS_CATALOG,
} from '../src/core/field/materialNorms';
import { STEEL_IBEAM_CATALOG } from '../src/core/structural/beamBending';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';

afterEach(async () => {
  await database.delete({ disableAutoOpen: false });
});

describe('finishing, waterproofing, and steel fire-protection norms with VOR export', () => {
  it('computes finishing & screed norms and emits typed VOR draft items', () => {
    const plaster = calculateFinishingAndScreedNorms({
      system: 'plaster-gypsum',
      grossAreaM2: 120,
      openingsAreaM2: 20,
      thicknessMm: 20,
      wastePercent: 5,
    });
    // Net = 100 m2; 9 kg/m2 per 10mm * 2 * 1.05 = 1890 kg => 76 bags
    expect(plaster.netAreaM2).toBeCloseTo(100, 3);
    expect(plaster.dryMixOrAdhesiveKg).toBeCloseTo(1890, 2);
    expect(plaster.bags25KgCount).toBe(76);
    expect(plaster.vorItems.some(v => v.code === 'ОТД-СМ' && v.unitLabel === 'кг')).toBe(true);
    expect(plaster.vorItems.some(v => v.code === 'ОТД-МК' && v.unitLabel === 'шт')).toBe(true);

    const screed = calculateFinishingAndScreedNorms({
      system: 'screed-cps',
      grossAreaM2: 80,
      thicknessMm: 50,
      perimeterOrEdgeM: 38,
      wastePercent: 0,
    });
    expect(screed.vorItems.some(v => v.code === 'ОТД-ДЛ' && v.plannedQuantity > 38)).toBe(true);
    expect(screed.vorItems.some(v => v.code === 'ОТД-ПЛ' && v.unitLabel === 'м²')).toBe(true);
  });

  it('computes coating and roll waterproofing norms including primer and corner tape', () => {
    const coat = calculateWaterproofingNorms({
      kind: 'cement-2k',
      areaM2: 50,
      jointPerimeterM: 30,
      wastePercent: 5,
    });
    expect(coat.mainMaterialUnit).toBe('кг');
    expect(coat.mainMaterialQty).toBeCloseTo(50 * 3.2 * 1.05, 2);
    expect(coat.jointTapeM).toBeCloseTo(33, 2);

    const roll2 = calculateWaterproofingNorms({
      kind: 'roll-2layers',
      areaM2: 100,
      jointPerimeterM: 40,
      wastePercent: 0,
    });
    expect(roll2.mainMaterialUnit).toBe('м²');
    expect(roll2.mainMaterialQty).toBeCloseTo(230, 1);
    expect(roll2.rolls10M2Count).toBe(23);
  });

  it('computes steel PTM, surface area per ton, primer and fire-protection paint and persists VOR rows to IndexedDB', async () => {
    const p25b1 = STEEL_IBEAM_CATALOG.find(p => p.id === '25B1')!;
    const perim = estimateSteelProfileHeatedPerimeterCm(p25b1);
    expect(perim).toBeGreaterThan(80);

    const res = calculateSteelProtectionAndFireNorms({
      areaCm2: p25b1.areaCm2,
      heatedPerimeterCm: perim,
      steelMassTons: 10,
      fireRating: 'R45',
      primerDftMicrons: 100,
      primerVolumeSolidsPct: 50,
      primerDensityKgL: 1.35,
      sprayLossPercent: 20,
    });

    // t_pr = 10 * 32.7 / perim (~3.47 mm); theoretical primer = (100/(10*50))*1.35 = 0.27 kg/m2
    expect(res.reducedThicknessMm).toBeCloseTo((10 * p25b1.areaCm2) / perim, 4);
    expect(res.primerTheoreticalKgPerM2).toBeCloseTo(0.27, 4);
    expect(res.paintAreaM2).toBeCloseTo(10 * res.specificSurfaceM2PerTon, 3);
    expect(res.vorItems).toHaveLength(3);

    // Save generated VOR items via ptoRepository
    const now = '2026-12-15T10:30:00.000Z';
    await ptoRepository.bulkSaveWorkItems(
      res.vorItems.map((draft, i) => ({
        id: `vor-${i}`,
        projectId: 'p-test',
        elementId: null,
        code: draft.code,
        name: draft.name,
        unitLabel: draft.unitLabel,
        plannedQuantity: draft.plannedQuantity,
        completedQuantity: 0,
        normativeMaterialQty: draft.normativeMaterialQty,
        actualMaterialQty: 0,
        unitRateCost: null,
        sourceSolidId: null,
        sourceSolidRevision: null,
        note: draft.note,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })),
    );
    const saved = await ptoRepository.listWorkItems('p-test');
    expect(saved).toHaveLength(3);
    expect(saved.map(s => s.code)).toEqual(['МК-ОКР', 'МК-ГР', 'МК-ОГН']);
    expect(FIELD_MATERIAL_NORMS_CATALOG.filter(c => c.category === 'waterproofing').length).toBeGreaterThanOrEqual(3);
  });
});
