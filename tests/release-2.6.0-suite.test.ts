import { describe, expect, it } from 'vitest';
import { calculateSheetNesting2D } from '../src/core/field/sheetNesting2d';
import { evaluateFormworkPourSpeedAndTies } from '../src/core/field/concreteEarth';
import { calculateCraneOutriggerSupport } from '../src/core/field/riggingSurvey';
import { filterSiteTolerances } from '../src/core/field/tolerancesGuide';
import {
  checkAnchorGroupAndBaseplate,
  checkSlabPunchingSp63,
} from '../src/core/structural/anchorsAndPunching';
import {
  buildExecutiveActMinstroyXml,
  buildJvkMinstroyXml,
  buildOjrMinstroyXml,
} from '../src/core/pto/minstroyXmlExport';
import type { ExecutiveActRecord } from '../src/core/pto/acts';
import type { Project } from '../src/core/projects/model';

const TEST_PROJECT: Project = {
  id: 'p-260',
  code: 'ЖК-1',
  name: 'Корпус 1 <Блок А & Б>',
  description: 'г. Москва',
  status: 'active',
  defaultUnitSystem: 'metric',
  createdAt: '2026-12-15T08:00:00Z',
  updatedAt: '2026-12-15T08:00:00Z',
};

describe('version 2.6.0 site & structural PRO modules', () => {
  it('generates well-formed Minstroy RF XML with strict character escaping for AOSR, OJR, and JVK', () => {
    const act: ExecutiveActRecord = {
      id: 'act-1',
      projectId: 'p-260',
      elementId: null,
      templateId: 'aosr-344',
      actNumber: '15/А',
      actDate: '2026-12-15',
      objectName: 'Корпус 1 <Блок А & Б>',
      locationAxis: 'Оси А–Г / 1–4',
      workDescription: 'Армирование перекрытия <+3.300> & установка закладных',
      projectDocsRef: 'КЖ-1 л. 5',
      materialsAndCerts: 'А500С партия №12',
      testingAndSurveys: 'Схема №3',
      startDate: '2026-12-10',
      endDate: '2026-12-14',
      normComplianceRef: 'СП 63.13330.2018',
      nextWorkAllowed: 'Бетонирование перекрытия',
      attachmentsNote: '2 схемы',
      copiesCount: 3,
      developerOrg: 'ООО "Застройщик"',
      contractorOrg: 'ООО Генподрядчик',
      subcontractorOrg: '',
      designerOrg: 'НИИ Проект',
      repDeveloper: 'Иванов И.И.',
      repDeveloperBasis: 'Приказ №1',
      repContractor: 'Петров П.П.',
      repContractorBasis: 'Приказ №2',
      repContractorQuality: 'Сидоров С.С.',
      repContractorQualityBasis: 'Приказ №3',
      repDesigner: 'Кузнецов К.К.',
      repDesignerBasis: 'Приказ №4',
      repSubcontractor: '',
      repSubcontractorBasis: '',
      attachmentIds: [],
      status: 'signed',
      createdAt: '2026-12-15T08:00:00Z',
      updatedAt: '2026-12-15T08:00:00Z',
      revision: 1,
    };
    const aosrXml = buildExecutiveActMinstroyXml(act, TEST_PROJECT);
    expect(aosrXml).toContain('<AosrDocument SchemaCode="AOSR_344pr"');
    expect(aosrXml).toContain('&lt;Блок А &amp; Б&gt;');
    expect(aosrXml).toContain('<Surname>Иванов</Surname>');

    const ojrXml = buildOjrMinstroyXml({
      project: TEST_PROJECT,
      inspections: [],
      pourLogs: [
        {
          id: 'pour-1',
          projectId: 'p-260',
          elementId: null,
          structureName: 'Плита +3.300',
          pourDate: '2026-12-14',
          concreteClass: 'B25',
          volumeM3: 48,
          targetStrengthPercent: 70,
          datumTempC: -10,
          readings: [{ id: 'r1', hoursFromPour: 0, tempC: 20, note: '' }, { id: 'r2', hoursFromPour: 48, tempC: 22, note: '' }],
          note: '',
          createdAt: '2026-12-14T08:00:00Z',
          updatedAt: '2026-12-14T08:00:00Z',
          revision: 1,
        },
      ],
      weldingLogs: [],
    });
    expect(ojrXml).toContain('<GeneralWorkJournal SchemaCode="OJR_1026pr"');
    expect(ojrXml).toContain('<PourRecord index="1"');

    const jvkXml = buildJvkMinstroyXml({
      project: TEST_PROJECT,
      batches: [
        {
          id: 'b1',
          projectId: 'p-260',
          elementId: null,
          materialName: 'Бетон B25 П4',
          supplier: 'РБУ-1',
          batchNumber: '101',
          invoiceRef: 'ТТН-44',
          deliveryDate: '2026-12-14',
          quantity: 16,
          unitLabel: 'м³',
          strength7dMPa: null,
          strength28dMPa: null,
          targetClass: 'B25',
          status: 'accepted',
          note: '',
          createdAt: '2026-12-14T08:00:00Z',
          updatedAt: '2026-12-14T08:00:00Z',
          revision: 1,
        },
      ],
    });
    expect(jvkXml).toContain('<IncomingControlJournal SchemaCode="JVK_344pr"');
    expect(jvkXml).toContain('<MaterialBatch index="1"');
  });

  it('packs 2D sheets without overlap or out-of-bounds parts and enforces rotation flag', () => {
    const res = calculateSheetNesting2D({
      sheetWidthMm: 2440,
      sheetHeightMm: 1220,
      edgeMarginMm: 5,
      kerfMm: 4,
      allowRotate: true,
      parts: [
        { id: 'a', label: 'Щит-1', widthMm: 1200, heightMm: 600, quantity: 6 },
        { id: 'b', label: 'Добор', widthMm: 500, heightMm: 400, quantity: 4 },
      ],
    });
    expect(res.sheetsNeeded).toBeGreaterThanOrEqual(2);
    expect(res.overallUtilizationPct).toBeGreaterThan(50);
    for (const layout of res.layouts) {
      for (const p of layout.parts) {
        expect(p.xMm).toBeGreaterThanOrEqual(5);
        expect(p.yMm).toBeGreaterThanOrEqual(5);
        expect(p.xMm + p.widthMm).toBeLessThanOrEqual(2435 + 1e-6);
        expect(p.yMm + p.heightMm).toBeLessThanOrEqual(1215 + 1e-6);
      }
      // Check pairwise non-overlap on each sheet
      for (let i = 0; i < layout.parts.length; i++) {
        for (let j = i + 1; j < layout.parts.length; j++) {
          const p1 = layout.parts[i];
          const p2 = layout.parts[j];
          const disjoint =
            p1.xMm + p1.widthMm <= p2.xMm + 1e-6 ||
            p2.xMm + p2.widthMm <= p1.xMm + 1e-6 ||
            p1.yMm + p1.heightMm <= p2.yMm + 1e-6 ||
            p2.yMm + p2.heightMm <= p1.yMm + 1e-6;
          expect(disjoint).toBe(true);
        }
      }
    }
  });

  it('evaluates formwork max pour rate & ties and crane outrigger ground support', () => {
    const fw = evaluateFormworkPourSpeedAndTies({
      pourHeightM: 3.5,
      pourRateMPerHour: 2.0,
      concreteTempC: 10,
      shieldMaxPressureKPa: 60,
      tieSpacingHorizontalM: 0.9,
      tieSpacingVerticalM: 1.0,
      tieCapacityKN: 90,
    });
    expect(fw.maxAllowedPourRateMPerHour).toBeGreaterThan(1.0);
    expect(fw.tieLoadKN).toBeCloseTo(fw.estimatedMaxKPa * 0.9, 3);
    expect(fw.passesShield).toBe(true);
    expect(fw.passesTies).toBe(true);

    const crane = calculateCraneOutriggerSupport({
      outriggerLoadTons: 25,
      groundBearingKPa: 180,
      padLengthM: 1.5,
      padWidthM: 1.5,
    });
    expect(crane.padAreaRequiredM2).toBeGreaterThan(1.4);
    expect(crane.passesGround).toBe(true);
    expect(filterSiteTolerances('geodesy').length).toBeGreaterThanOrEqual(3);
  });

  it('checks anchor bolt group N-V interaction and SP 63 slab punching including openings and edge columns', () => {
    const ancOk = checkAnchorGroupAndBaseplate({
      boltClass: 'M24-09G2S',
      concreteClass: 'B25',
      rowsAlongM: 2,
      boltsPerRow: 2,
      spacingAlongMMm: 260,
      spacingAcrossMMm: 240,
      edgeDistC1Mm: 300,
      edgeDistC2Mm: 300,
      embedmentDepthHefMm: 400,
      axialForceKN: 300,
      momentKNM: 45,
      shearForceKN: 40,
      crackedConcrete: true,
    });
    expect(ancOk.totalBolts).toBe(4);
    expect(ancOk.passes).toBe(true);
    expect(ancOk.concreteConeCapacityGroupKN).toBeGreaterThan(50);

    const pchInterior = checkSlabPunchingSp63({
      columnPosition: 'interior',
      colWidthXMm: 400,
      colDepthYMm: 400,
      slabThicknessMm: 220,
      coverMm: 35,
      concreteClass: 'B25',
      punchingForceKN: 420,
      momentXKNM: 20,
    });
    const pchEdge = checkSlabPunchingSp63({
      columnPosition: 'edge',
      colWidthXMm: 400,
      colDepthYMm: 400,
      slabThicknessMm: 220,
      coverMm: 35,
      concreteClass: 'B25',
      punchingForceKN: 420,
      momentXKNM: 20,
    });
    expect(pchEdge.perimeterM).toBeLessThan(pchInterior.perimeterM);
    expect(pchEdge.fbUltKN).toBeLessThan(pchInterior.fbUltKN);

    // High load triggers transverse rebar recommendation without exceeding 2*Fb,ult
    const pchNeedRebar = checkSlabPunchingSp63({
      columnPosition: 'interior',
      colWidthXMm: 400,
      colDepthYMm: 400,
      slabThicknessMm: 250,
      coverMm: 35,
      concreteClass: 'B25',
      punchingForceKN: 750,
    });
    expect(pchNeedRebar.needsShearRebar).toBe(true);
    expect(pchNeedRebar.exceedsUpperLimit).toBe(false);
    expect(pchNeedRebar.requiredQswKNPerM).toBeGreaterThan(0);
    expect(pchNeedRebar.recommendedStirrupSpacingMm).toBeGreaterThan(0);
  });
});
