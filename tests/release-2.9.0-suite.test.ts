import { describe, expect, it } from 'vitest';
import {
  checkCfrpStrengthening,
  checkRetainingWallAndBuildDxf,
  computeColumnInteractionDiagram,
} from '../src/core/structural/advancedDesign290';
import {
  buildAookFromAosrRecords,
  buildGost70108Inventory,
  buildGost70108InventoryDocx,
  buildGost70108InventoryXlsx,
  buildIdTrafficLightMatrix,
} from '../src/core/pto/gost70108Compliance';
import {
  buildMetalRollSpecification,
  calculateRectangularTubeMassPerM,
  calculateSolidRoundBarMassPerM,
  calculateWeldedMeshMassPerM2,
} from '../src/core/field/siteEngineeringPro';
import type { ConstructionElement } from '../src/core/projects/model';
import type { ExecutiveActRecord } from '../src/core/pto/acts';

describe('version 2.9.0 engineering & GOST R 70108-2025 suite', () => {
  it('computes column N-M interaction diagram with buckling factor and pass/fail boundary', () => {
    const okCase = computeColumnInteractionDiagram({
      widthMm: 400,
      heightMm: 500,
      coverMm: 45,
      concreteClass: 'B25',
      rebarGrade: 'A500C',
      asTensionMm2: 1256,
      asCompMm2: 1256,
      effectiveLengthM: 3.6,
      designAxialCompressionKN: 1200,
      designMomentKNM: 120,
    });
    expect(okCase.curve.length).toBeGreaterThan(30);
    expect(okCase.nMaxKN).toBeGreaterThan(2800);
    expect(okCase.etaBucklingFactor).toBeGreaterThan(1.0);
    expect(okCase.passes).toBe(true);

    const overload = computeColumnInteractionDiagram({
      widthMm: 400,
      heightMm: 500,
      coverMm: 45,
      concreteClass: 'B25',
      rebarGrade: 'A500C',
      asTensionMm2: 1256,
      asCompMm2: 1256,
      effectiveLengthM: 3.6,
      designAxialCompressionKN: 1200,
      designMomentKNM: 480,
    });
    expect(overload.passes).toBe(false);
  });

  it('computes CFRP flexural strengthening layers, capacity gain, and adhesive quantities', () => {
    const res = checkCfrpStrengthening({
      mode: 'beam-flexure',
      widthMm: 300,
      heightMm: 500,
      concreteClass: 'B25',
      existingRebarAreaMm2: 942,
      rebarGrade: 'A500C',
      targetDemandValue: 260,
      cfrpThicknessMm: 0.167,
      cfrpWidthMm: 250,
      cfrpModulusEfMPa: 230000,
      elementLengthM: 6,
    });
    expect(res.selectedLayersCount).toBeGreaterThanOrEqual(2);
    expect(res.newCapacityValue).toBeGreaterThan(res.existingCapacityValue);
    expect(res.fabricAreaM2).toBeGreaterThan(2);
    expect(res.epoxyAdhesiveKg).toBeGreaterThan(3);
  });

  it('checks cantilever L/T retaining wall stability, rebar sizing, and exports valid DXF', () => {
    const rw = checkRetainingWallAndBuildDxf({
      wallHeightM: 3.2,
      footingWidthM: 2.3,
      toeLengthM: 0.4,
      stemThicknessBaseM: 0.35,
      footingThicknessM: 0.35,
      soilPhiDeg: 28,
      soilUnitWeightKNM3: 18.5,
      soilAllowableBearingKPa: 220,
      baseFrictionMu: 0.45,
      surchargeQKPa: 10,
      concreteClass: 'B25',
      rebarGrade: 'A500C',
    });
    expect(rw.overturningSafetyFactor).toBeGreaterThan(1.5);
    expect(rw.slidingSafetyFactor).toBeGreaterThan(1.2);
    expect(rw.dxfDrawingText).toContain('SECTION');
    expect(rw.dxfDrawingText).toContain('CONCRETE');
    expect(rw.dxfDrawingText).toContain('REBAR');
  });

  it('builds ID traffic light matrix, assembles AOOK from AOSR acts, and exports GOST R 70108-2025 inventory', () => {
    const now = '2026-12-15T10:00:00Z';
    const elements: ConstructionElement[] = [
      { id: 'el-1', projectId: 'p-1', buildingId: null, levelId: null, code: 'К-1', name: 'Колонна К-1', elementType: 'column', source: 'manual', createdAt: now, updatedAt: now, revision: 1 },
    ];
    const aosr: ExecutiveActRecord = {
      id: 'act-1', projectId: 'p-1', elementId: 'el-1', templateId: 'aosr-344', actNumber: 'АОСР-12', actDate: '2026-12-14',
      objectName: 'ЖК Юг', workDescription: 'Армирование и бетонирование К-1', locationAxis: 'Ось А-1', projectDocsRef: 'КЖ-1',
      materialsAndCerts: 'Бетон В25, арм. А500С', testingAndSurveys: 'Кубы 28 сут', normComplianceRef: 'СП 63.13330',
      nextWorkAllowed: 'Опалубка перекрытия', startDate: '2026-12-10', endDate: '2026-12-14',
      copiesCount: 3, developerOrg: 'ООО Застройщик', contractorOrg: 'ООО Генподряд', subcontractorOrg: '', designerOrg: 'ООО Проект',
      repDeveloper: 'Иванов И.И.', repDeveloperBasis: 'Приказ №1', repContractor: 'Петров П.П.', repContractorBasis: 'Приказ №2',
      repContractorQuality: 'Сидоров С.С.', repContractorQualityBasis: 'Приказ №3', repDesigner: 'Орлов О.О.', repDesignerBasis: 'Приказ №4',
      repSubcontractor: '', repSubcontractorBasis: '', status: 'signed',
      attachmentsNote: 'Схемы', attachmentIds: [], createdAt: now, updatedAt: now, revision: 1,
    };

    const traffic = buildIdTrafficLightMatrix({
      elements,
      batches: [{ id: 'b1', projectId: 'p-1', elementId: 'el-1', materialName: 'Бетон', supplier: 'РБУ', batchNumber: '1', invoiceRef: 'ТТН', deliveryDate: '2026-12-10', quantity: 10, unitLabel: 'м³', strength7dMPa: null, strength28dMPa: null, targetClass: 'B25', status: 'accepted', note: '', createdAt: now, updatedAt: now, revision: 1 }],
      kokkList: [{ id: 'k1', projectId: 'p-1', elementId: 'el-1', templateId: 'ttk-05-rebar', ttkCode: 'ТТК-05', ttkTitle: 'Армирование', normRef: 'СП 63', locationAxis: 'А-1', inspectionDate: '2026-12-12', masterName: 'М', techSupervisionName: 'Т', overallStatus: 'passed', entries: [], linkedInspectionIds: [], linkedAosrId: null, notes: '', createdAt: now, updatedAt: now, revision: 1 }],
      pourLogs: [{ id: 'pl1', projectId: 'p-1', elementId: 'el-1', structureName: 'К-1', pourDate: '2026-12-14', concreteClass: 'B25', volumeM3: 10, targetStrengthPercent: 70, datumTempC: 20, readings: [], createdAt: now, updatedAt: now, revision: 1 }],
      weldingLogs: [],
      geodeticPoints: [{ id: 'g1', projectId: 'p-1', elementId: 'el-1', axisLabel: 'А-1', designXM: 0, designYM: 0, dxMm: 3, dyMm: -2, dhMm: 4, allowedPlanMm: 15, allowedElevMm: 15, measuredDate: '2026-12-14', note: '', createdAt: now, updatedAt: now, revision: 1 }],
      inspections: [],
      acts: [aosr],
    });
    expect(traffic.rows[0].readinessPct).toBe(100);
    expect(traffic.rows[0].trafficStatus).toBe('ready');

    const aook = buildAookFromAosrRecords({
      projectId: 'p-1',
      aookNumber: 'АООК-1',
      structureLabel: 'Колонны 1 этажа',
      selectedAosrActs: [aosr],
      geodeticCount: 1,
      labNote: 'Протокол № 5',
    });
    expect(aook.templateId).toBe('aook-344');
    expect(aook.testingAndSurveys).toContain('АОСР № АОСР-12');

    const inv = buildGost70108Inventory({
      acts: [aosr, aook],
      kokkList: [],
      batches: [],
      pourLogs: [],
      geodeticPoints: [],
      weldingLogs: [],
      workItems: [],
    });
    expect(inv).toHaveLength(2);
    expect(buildGost70108InventoryDocx('ЖК Юг', inv).size).toBeGreaterThan(1500);
    expect(buildGost70108InventoryXlsx('ЖК Юг', inv).size).toBeGreaterThan(1500);
  });

  it('computes rectangular tube, round bar, welded mesh, stock bar count, and cost in Metal Calculator PRO', () => {
    const rt = calculateRectangularTubeMassPerM(100, 100, 4);
    expect(rt.massKgPerM).toBeGreaterThan(11);
    expect(calculateSolidRoundBarMassPerM(20)).toBeCloseTo(2.466, 2);
    expect(calculateWeldedMeshMassPerM2(5, 100)).toBeGreaterThan(3);

    const spec = buildMetalRollSpecification([
      { id: 'r1', kind: 'rect-tube', name: 'Профтруба 100×100×4', unitWeightKgPerUnit: rt.massKgPerM, surfaceM2PerUnit: rt.perimeterM2PerM, quantityOrLength: 50, barLengthM: 6 },
    ], { pricePerTonRub: 90000, paintPricePerM2Rub: 400 });
    expect(spec.items[0].stockBarsCount).toBe(9); // 50 / 6 -> 9
    expect(spec.items[0].scrapLengthM).toBeCloseTo(4, 2);
    expect(spec.totalCostRub).toBeGreaterThan(50000);
  });
});
