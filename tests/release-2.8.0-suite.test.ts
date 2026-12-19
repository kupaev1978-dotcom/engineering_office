import { describe, expect, it } from 'vitest';
import {
  buildMetalRollSpecification,
  calculateMetalSheetMassPerM2,
  calculatePipeInsulationAndFittings,
  calculateRoundPipeMassPerM,
  calculateSheetPileAndDewatering,
  calculateStaircaseAndRamp,
  lookupRebarMassSpec,
  lookupSteelProfileSpec,
} from '../src/core/field/siteEngineeringPro';
import {
  buildSupplyRequestAndM29Xlsx,
  buildSupplyRequestPlainText,
  buildWarehouseM29Balance,
} from '../src/core/pto/warehouseM29';
import { buildUserGuideDocx, buildUserGuideHtml } from '../src/core/helpGuideExport';
import type { WorkVolumeItem } from '../src/core/pto/model';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../src/core/pto/workLogs';

describe('version 2.8.0 site engineering PRO and warehouse M-29 suite', () => {
  it('computes sheet pile embedment and dewatering pumps (braced reduces moment vs cantilever)', () => {
    const cant = calculateSheetPileAndDewatering({
      scheme: 'cantilever',
      excavationDepthM: 4.0,
      soilFrictionPhiDeg: 28,
      soilUnitWeightKNM3: 18.5,
      surchargeQKPa: 10,
      pileSpacingM: 1.0,
      profileWxCm3: 600,
      steelRyMPa: 240,
      pitAreaM2: 200,
      pitPerimeterM: 60,
      groundwaterHeadAboveBottomM: 1.5,
      soilPermeabilityMPerDay: 3.0,
      rainIntensityMmPerHour: 15,
      singlePumpCapacityM3PerHour: 18,
    });
    const braced = calculateSheetPileAndDewatering({
      scheme: 'single-strut',
      excavationDepthM: 4.0,
      strutDepthM: 1.0,
      soilFrictionPhiDeg: 28,
      soilUnitWeightKNM3: 18.5,
      surchargeQKPa: 10,
      pileSpacingM: 1.0,
      profileWxCm3: 600,
      steelRyMPa: 240,
      pitAreaM2: 200,
      pitPerimeterM: 60,
      groundwaterHeadAboveBottomM: 1.5,
      soilPermeabilityMPerDay: 3.0,
      rainIntensityMmPerHour: 15,
      singlePumpCapacityM3PerHour: 18,
    });

    expect(braced.minEmbedmentDepthM).toBeLessThan(cant.minEmbedmentDepthM);
    expect(braced.strutReactionKNPerM).toBeGreaterThan(5);
    expect(braced.pumpsNeededCount).toBeGreaterThanOrEqual(2);
    expect(braced.recommendedSumpVolumeM3).toBeGreaterThan(1);
  });

  it('computes staircase Blondel step check, concrete volume, and ADA/MGN ramp slope', () => {
    const stair = calculateStaircaseAndRamp({
      floorHeightMm: 3000,
      targetRiserHeightMm: 150,
      treadWidthMm: 300,
      stairWidthM: 1.2,
      waistSlabThicknessMm: 160,
      rebarKgPerM3: 100,
      rampHeightMm: 500,
      rampSlopePercent: 5,
      rampWidthM: 1.2,
    });

    expect(stair.riserCount).toBe(20);
    expect(stair.actualRiserHeightMm).toBe(150);
    expect(stair.blondelSumMm).toBe(600);
    expect(stair.blondelComfortable).toBe(true);
    expect(stair.concreteVolumeM3).toBeGreaterThan(1.5);
    expect(stair.rampLengthM).toBeCloseTo(10, 4);
    expect(stair.rampPassesSlope).toBe(true);
  });

  it('calculates dew point and selects condensation-safe pipe insulation thickness', () => {
    const ins = calculatePipeInsulationAndFittings({
      pipeOuterDiameterMm: 89,
      mediumTempC: 5,
      ambientTempC: 25,
      ambientRelHumidityPct: 65,
      insulationLambdaWMK: 0.036,
      pipeLengthM: 60,
      elbows90Count: 6,
      teesCount: 2,
      hangerSpacingM: 2.0,
    });

    expect(ins.dewPointC).toBeCloseTo(17.9, 0);
    expect(ins.surfaceTempAtRecommendedC).toBeGreaterThan(ins.dewPointC);
    expect(ins.insulationOrderM).toBeGreaterThan(60);
    expect(ins.hangersCount).toBe(31);
  });

  it('aggregates steel profiles, rebar, sheet, and round pipe masses for truck/crane dispatch', () => {
    const prof = lookupSteelProfileSpec('25B1')!;
    const reb = lookupRebarMassSpec(16);
    const sheetKgM2 = calculateMetalSheetMassPerM2(10);
    const pipeKgM = calculateRoundPipeMassPerM(159, 6);

    expect(sheetKgM2).toBeCloseTo(78.5, 2);
    expect(pipeKgM).toBeCloseTo(22.64, 1);

    const spec = buildMetalRollSpecification([
      { id: '1', kind: 'profile', name: prof.name, unitWeightKgPerUnit: prof.massKgPerM, surfaceM2PerUnit: prof.approxPaintM2PerM, quantityOrLength: 100 },
      { id: '2', kind: 'rebar', name: reb.name, unitWeightKgPerUnit: reb.massKgPerM, surfaceM2PerUnit: reb.approxPaintM2PerM, quantityOrLength: 1000 },
      { id: '3', kind: 'sheet', name: 'Лист 10 мм', unitWeightKgPerUnit: sheetKgM2, surfaceM2PerUnit: 2, quantityOrLength: 20 },
    ]);

    expect(spec.totalMassTons).toBeGreaterThan(5);
    expect(spec.totalPaintAreaM2).toBeGreaterThan(100);
    expect(spec.truck20tUtilizationPct).toBeGreaterThan(25);
  });

  it('reconciles JVK deliveries against VOR norms and KS-6a acceptances and builds M-29 Excel supply order', () => {
    const now = '2026-12-15T10:00:00Z';
    const workItems: WorkVolumeItem[] = [
      {
        id: 'w-1',
        projectId: 'p-1',
        elementId: 'el-1',
        code: 'ВОР-1',
        name: 'Укладка товарного бетона B25 плиты',
        unitLabel: 'м³',
        plannedQuantity: 100,
        completedQuantity: 60,
        normativeMaterialQty: 102,
        actualMaterialQty: 64,
        unitRateCost: 7500,
        sourceSolidId: null,
        sourceSolidRevision: null,
        note: '',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      },
    ];
    const acceptances: WorkAcceptanceEntry[] = [
      {
        id: 'a-1',
        projectId: 'p-1',
        workItemId: 'w-1',
        acceptedDate: '2026-12-14',
        quantity: 60,
        actRef: 'КС-6а №1',
        performer: 'СУ-1',
        note: '',
        createdAt: now,
      },
    ];
    const batches: MaterialBatchRecord[] = [
      {
        id: 'b-1',
        projectId: 'p-1',
        elementId: 'el-1',
        materialName: 'Товарный бетон B25 W6',
        supplier: 'РБУ-2',
        batchNumber: '101',
        invoiceRef: 'ТТН 45',
        deliveryDate: '2026-12-12',
        quantity: 70,
        unitLabel: 'м³',
        strength7dMPa: null,
        strength28dMPa: null,
        targetClass: 'B25',
        status: 'accepted',
        note: '',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      },
    ];

    const m29 = buildWarehouseM29Balance({ workItems, acceptances, batches });
    expect(m29.rows).toHaveLength(1);
    const row = m29.rows[0];
    expect(row.deliveredByJvkQty).toBe(70);
    expect(row.stockOnSiteQty).toBeCloseTo(6, 4); // 70 - 64
    expect(row.normativeAllowedForCompletedQty).toBeCloseTo(61.2, 4); // 102 * 0.6
    expect(row.overrunQty).toBeCloseTo(2.8, 4); // 64 - 61.2
    expect(row.needToOrderQty).toBeCloseTo(32, 4); // 102 - 70
    expect(row.supplyPackHint).toContain('миксер');

    const xlsxBlob = buildSupplyRequestAndM29Xlsx({ projectName: 'ЖК Север', summary: m29 });
    expect(xlsxBlob.size).toBeGreaterThan(2000);
    const text = buildSupplyRequestPlainText('ЖК Север', m29);
    expect(text).toContain('32.00 м³');
  });

  it('builds printable HTML and Word (.docx) user guide covering all 2.8.0 modules', () => {
    const html = buildUserGuideHtml();
    expect(html).toContain('Инженерный офис PRO');
    expect(html).toContain('М-29');
    expect(html).toContain('КОКК');
    const docx = buildUserGuideDocx();
    expect(docx.size).toBeGreaterThan(2500);
  });
});
