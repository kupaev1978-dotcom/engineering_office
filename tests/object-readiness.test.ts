import { describe, expect, it } from 'vitest';
import type { ConstructionElement, Level } from '../src/core/projects/model';
import type { ExecutiveActRecord } from '../src/core/pto/acts';
import type { GeodeticMeasurement } from '../src/core/pto/geodeticSurvey';
import type { FieldInspectionRecord, WorkVolumeItem } from '../src/core/pto/model';
import type { KokkInspectionRecord } from '../src/core/pto/ttkKokk';
import {
  buildObjectReadinessBoard,
  buildReadinessPrintHtml,
  classifyReadinessKind,
} from '../src/core/pto/objectReadiness';

const ts = '2026-12-10T00:00:00.000Z';
const projectId = 'p1';
const today = '2026-12-20';

const levels: Level[] = [
  { id: 'lvl-1', projectId, buildingId: 'b1', name: 'Этаж 1', elevationMm: 0, order: 1, createdAt: ts, updatedAt: ts },
];

const elements: ConstructionElement[] = [
  { id: 'el-1', projectId, buildingId: 'b1', levelId: 'lvl-1', code: 'К-1', name: 'Колонна К-1', elementType: 'column', source: 'manual', revision: 1, createdAt: ts, updatedAt: ts },
];

function kokk(args: Partial<KokkInspectionRecord> & { id: string; templateId: string; locationAxis: string }): KokkInspectionRecord {
  return {
    id: args.id, projectId, elementId: args.elementId ?? null, templateId: args.templateId,
    ttkCode: args.ttkCode ?? 'ТТК', ttkTitle: args.ttkTitle ?? 'Технологическая карта', normRef: 'СП',
    locationAxis: args.locationAxis, inspectionDate: '2026-12-09', masterName: 'Иванов', techSupervisionName: '',
    overallStatus: args.overallStatus ?? 'in_progress', entries: [], linkedInspectionIds: [], linkedAosrId: null,
    notes: '', createdAt: ts, updatedAt: ts, revision: 1,
  };
}

const actSigned: ExecutiveActRecord = {
  id: 'a1', projectId, elementId: 'el-1', templateId: 'aosr-344', actNumber: '1', actDate: '2026-12-10',
  objectName: 'УЧ-01', locationAxis: 'Захватка 1', workDescription: 'Армирование колонны К-1',
  projectDocsRef: 'РД-1', materialsAndCerts: '', testingAndSurveys: '', startDate: '2026-12-08', endDate: '2026-12-09',
  normComplianceRef: 'СП 63.13330', nextWorkAllowed: '', attachmentsNote: '', copiesCount: 1,
  developerOrg: '', contractorOrg: '', subcontractorOrg: '', designerOrg: '',
  repDeveloper: '', repDeveloperBasis: '', repContractor: '', repContractorBasis: '',
  repContractorQuality: '', repContractorQualityBasis: '', repDesigner: '', repDesignerBasis: '',
  repSubcontractor: '', repSubcontractorBasis: '', attachmentIds: [], status: 'signed',
  createdAt: ts, updatedAt: ts, revision: 1,
};

const defectOpen: FieldInspectionRecord = {
  id: 'd1', projectId, elementId: null, kind: 'defect', title: 'Трещина в кладке', locationAxis: 'Захватка 2',
  description: 'Вертикальная трещина на всю высоту простенка', normativeRef: 'СП 15.13330', responsible: 'Прораб',
  dueDate: '2026-12-01', status: 'open', attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
};

const geodeticFail: GeodeticMeasurement = {
  id: 'g1', projectId, elementId: null, axisLabel: 'Захватка 3', designXM: 0, designYM: 0,
  dxMm: 30, dyMm: 0, dhMm: 0, allowedPlanMm: 20, allowedElevMm: 10,
  measuredDate: '2026-12-09', note: '', createdAt: ts, updatedAt: ts, revision: 1,
};

const workItem: WorkVolumeItem = {
  id: 'wi-1', projectId, elementId: null, code: 'В-1', name: 'Бетон B25', unitLabel: 'м³',
  plannedQuantity: 100, completedQuantity: 0, normativeMaterialQty: 100, actualMaterialQty: 0,
  unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '',
  createdAt: ts, updatedAt: ts, revision: 1,
};

function buildBoard() {
  return buildObjectReadinessBoard({
    elements,
    levels,
    kokkList: [
      kokk({ id: 'k1', templateId: 'ttk-05-rebar', ttkCode: 'ТТК-05', locationAxis: 'Захватка 1', elementId: 'el-1', overallStatus: 'passed' }),
      kokk({ id: 'k2', templateId: 'ttk-10-masonry', ttkCode: 'ТТК-10', locationAxis: 'Захватка 2', overallStatus: 'in_progress' }),
      kokk({ id: 'k3', templateId: 'ttk-04-formwork', ttkCode: 'ТТК-04', locationAxis: 'Захватка 4', overallStatus: 'in_progress' }),
    ],
    acts: [actSigned],
    inspections: [defectOpen],
    geodeticPoints: [geodeticFail],
    pourLogs: [],
    weldingLogs: [],
    batches: [],
    workItems: [workItem],
    acceptances: [],
    today,
  });
}

describe('object readiness board (readiness matrix & meeting summary)', () => {
  it('builds axis × floor rows and work-type columns with derived cell statuses', () => {
    const board = buildBoard();
    expect(board.rows).toHaveLength(4);
    expect(board.columns).toHaveLength(9);
    expect(board.floors).toContain('Этаж 1');

    const row1 = board.rows.find(r => r.axisLabel === 'Захватка 1')!;
    expect(row1.floorLabel).toBe('Этаж 1'); // этаж взят из элемента справочника
    expect(row1.cells.monolith.status).toBe('done');
    expect(row1.cells.monolith.kokkPassed).toBe(1);
    expect(row1.cells.monolith.actsSigned).toBe(1);
    expect(row1.cells.monolith.cards.map(c => c.kind)).toEqual(['kokk', 'act']);
    expect(row1.cells.earthwork.status).toBe('empty');

    const row2 = board.rows.find(r => r.axisLabel === 'Захватка 2')!;
    expect(row2.cells.masonry.status).toBe('blocked');
    expect(row2.cells.masonry.openDefects).toBe(1);
    expect(row2.cells.masonry.overdueDefects).toBe(1);
    expect(row2.cells.masonry.cards.some(c => c.kind === 'defect' && c.statusLabel === 'Просрочено')).toBe(true);

    const row3 = board.rows.find(r => r.axisLabel === 'Захватка 3')!;
    expect(row3.cells.other.status).toBe('blocked');
    expect(row3.cells.other.geoFailing).toBe(1);
    expect(row3.cells.other.cards.some(c => c.kind === 'geodetic' && c.tone === 'bad')).toBe(true);

    const row4 = board.rows.find(r => r.axisLabel === 'Захватка 4')!;
    expect(row4.cells.monolith.status).toBe('partial');
    expect(row4.cells.monolith.kokkInProgress).toBe(1);
  });

  it('summarises readiness, overdue defects, material deficit and blockers', () => {
    const board = buildBoard();
    const s = board.summary;
    expect(s.cellsDone).toBe(1);
    expect(s.cellsPartial).toBe(1);
    expect(s.cellsBlocked).toBe(2);
    expect(s.cellsFilled).toBe(4);
    expect(s.matrixReadyPct).toBe(25);
    // светофор ИД по элементу К-1: КОКК + АОСР + нет замечаний = 3 из 6
    expect(s.idReadinessPct).toBe(50);

    expect(s.openDefectsCount).toBe(1);
    expect(s.overdueDefectsCount).toBe(1);
    expect(s.overdueDefects[0].title).toBe('Трещина в кладке');

    expect(s.materialDeficit).toHaveLength(1);
    expect(s.materialDeficit[0].code).toBe('В-1');
    expect(s.materialDeficit[0].needToOrderQty).toBe(100);

    const text = s.blockers.map(b => b.text).join('\n');
    expect(text).toContain('Замечание (просрочено): Трещина в кладке');
    expect(text).toContain('Геодезия: Захватка 3');
    expect(text).toContain('КОКК не завершены: 2');
    expect(text).toContain('Дефицит материала: Бетон B25 (В-1)');
    expect(s.blockers.some(b => b.kind === 'material')).toBe(true);
  });

  it('classifies work kinds by keywords and prints the meeting sheet', () => {
    expect(classifyReadinessKind('Армирование плиты перекрытия')).toBe('monolith');
    expect(classifyReadinessKind('Устройство плоской кровли')).toBe('envelope');
    expect(classifyReadinessKind('Кладка простенка из газобетона')).toBe('masonry');
    expect(classifyReadinessKind('Нечто непонятное')).toBe('other');

    const board = buildBoard();
    const html = buildReadinessPrintHtml({ projectName: 'ЖК Южный', board, dateLabel: '20.12.2026' });
    expect(html).toContain('ГОТОВНОСТЬ ОБЪЕКТА · ПЛАНЁРКА');
    expect(html).toContain('ЖК Южный');
    expect(html).toContain('Захватка 2');
    expect(html).toContain('Что блокирует сдачу');
    expect(html).toContain('Трещина в кладке');
    expect(html).toContain('Дефицит материалов (1)');
  });

  it('returns an empty board without data', () => {
    const board = buildObjectReadinessBoard({
      elements: [], kokkList: [], acts: [], inspections: [], geodeticPoints: [], today,
    });
    expect(board.rows).toHaveLength(0);
    expect(board.summary.cellsFilled).toBe(0);
    expect(board.summary.idReadinessPct).toBe(0);
    expect(board.summary.blockers).toHaveLength(0);
  });

  it('extracts floor from the axis text and strips separators from the axis label', () => {
    const board = buildObjectReadinessBoard({
      elements: [],
      kokkList: [kokk({ id: 'k9', templateId: 'ttk-06-concrete', ttkCode: 'ТТК-06', locationAxis: 'Этаж 1 · Оси А–Г / 1–4', overallStatus: 'in_progress' })],
      acts: [], inspections: [], geodeticPoints: [], today,
    });
    expect(board.rows).toHaveLength(1);
    expect(board.rows[0].axisLabel).toBe('Оси А–Г / 1–4');
    expect(board.rows[0].floorLabel).toBe('Этаж 1');
    expect(board.floors).toEqual(['Этаж 1']);
  });
});
