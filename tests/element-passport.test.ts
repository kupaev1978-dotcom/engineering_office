import { describe, expect, it } from 'vitest';
import type { CalculationResult, CalculationTask } from '../src/core/calculations/model';
import type { ConstructionElement } from '../src/core/projects/model';
import type { ExecutiveActRecord } from '../src/core/pto/acts';
import {
  buildElementPassport,
  buildElementPassportPrintHtml,
  classifyPassportCheck,
  expectedPassportCategories,
} from '../src/core/pto/elementPassport';
import type { FieldInspectionRecord, WorkVolumeItem } from '../src/core/pto/model';
import type { KokkInspectionRecord } from '../src/core/pto/ttkKokk';
import type { MaterialBatchRecord } from '../src/core/pto/workLogs';

const ts = '2026-12-10T00:00:00.000Z';
const generatedAt = '2026-12-20T09:00:00.000Z';
const today = '2026-12-20';
const projectId = 'p1';

const column: ConstructionElement = {
  id: 'el-1', projectId, buildingId: 'b1', levelId: null,
  code: 'К-1', name: 'Колонна К-1', elementType: 'column', source: 'manual', revision: 1,
  createdAt: ts, updatedAt: ts,
};

function task(args: {
  id: string;
  moduleId: string;
  title: string;
  elementId?: string | null;
  results?: CalculationResult[];
  updatedAt?: string;
  revision?: number;
  geometryElementId?: string;
}): CalculationTask {
  const results = args.results ?? [];
  return {
    id: args.id,
    projectId,
    objectId: null,
    buildingId: null,
    elementId: args.elementId ?? null,
    workspace: 'constructor',
    moduleId: args.moduleId,
    title: args.title,
    status: 'calculated',
    engineId: 'engineering-office.field-calculators',
    engineVersion: '1.1.0',
    inputs: [],
    geometryReferences: args.geometryElementId
      ? [{
        sourceKind: 'geometry' as const, sourceId: 'g1', sourceName: 'Колонна 3D', revision: 1,
        projectId, elementId: args.geometryElementId, metrics: {},
      }]
      : undefined,
    currentSnapshot: {
      schemaVersion: 1,
      capturedAt: args.updatedAt ?? ts,
      engineId: 'engineering-office.field-calculators',
      engineVersion: '1.1.0',
      inputHash: 'a'.repeat(64),
      inputs: [],
      results,
      messages: [],
      normativeProfile: null,
      normativeDocuments: [],
      geometryReferences: args.geometryElementId
        ? [{
          sourceKind: 'geometry' as const, sourceId: 'g1', sourceName: 'Колонна 3D', revision: 1,
          projectId, elementId: args.geometryElementId, metrics: {},
        }]
        : undefined,
    },
    createdAt: ts,
    updatedAt: args.updatedAt ?? ts,
    revision: args.revision ?? 1,
  };
}

const workItem: WorkVolumeItem = {
  id: 'wi-1', projectId, elementId: 'el-1', code: 'В-1', name: 'Бетон B25 колонна', unitLabel: 'м³',
  plannedQuantity: 10, completedQuantity: 4, normativeMaterialQty: 100, actualMaterialQty: 20,
  unitRateCost: null, sourceSolidId: null, sourceSolidRevision: null, note: '',
  createdAt: ts, updatedAt: ts, revision: 1,
};

const batch: MaterialBatchRecord = {
  id: 'b-1', projectId, elementId: 'el-1', materialName: 'Бетон B25', supplier: 'РБУ', batchNumber: 'П-1',
  invoiceRef: '№ 1', deliveryDate: '2026-12-05', quantity: 30, unitLabel: 'м³',
  strength7dMPa: null, strength28dMPa: 27, targetClass: 'B25', status: 'accepted', note: '',
  createdAt: ts, updatedAt: ts, revision: 1,
};

const kokk: KokkInspectionRecord = {
  id: 'k-1', projectId, elementId: 'el-1', templateId: 'ttk-05-rebar', ttkCode: 'ТТК-05', ttkTitle: 'Армирование',
  normRef: 'СП 63', locationAxis: 'Оси А/1', inspectionDate: '2026-12-08', masterName: 'Иванов',
  techSupervisionName: '', overallStatus: 'passed',
  entries: [
    { id: 'e1', stage: 'operational', parameter: 'Шаг', tolerance: '±10', methodAndTool: 'Рулетка', frequency: 'Каждый', responsibleRole: 'Прораб', unitHint: 'мм', photoRequired: false, actualValue: '100', status: 'passed', comment: '', photoAttachmentIds: [], checkedAt: ts },
    { id: 'e2', stage: 'acceptance', parameter: 'Защитный слой', tolerance: '±5', methodAndTool: 'Линейка', frequency: 'Каждый', responsibleRole: 'Прораб', unitHint: 'мм', photoRequired: false, actualValue: '30', status: 'passed', comment: '', photoAttachmentIds: [], checkedAt: ts },
  ],
  linkedInspectionIds: [], linkedAosrId: null, notes: '', createdAt: ts, updatedAt: ts, revision: 1,
};

const kokkRejected: KokkInspectionRecord = {
  ...kokk, id: 'k-2', overallStatus: 'rejected', ttkCode: 'ТТК-06', ttkTitle: 'Бетонирование',
};

const actBase = {
  projectId, templateId: 'aosr-344' as const, objectName: 'УЧ-01', locationAxis: 'Оси А/1',
  projectDocsRef: 'РД', materialsAndCerts: '', testingAndSurveys: '', startDate: '2026-12-01', endDate: '2026-12-02',
  normComplianceRef: 'СП 63', nextWorkAllowed: '', attachmentsNote: '', copiesCount: 1,
  developerOrg: '', contractorOrg: '', subcontractorOrg: '', designerOrg: '',
  repDeveloper: '', repDeveloperBasis: '', repContractor: '', repContractorBasis: '',
  repContractorQuality: '', repContractorQualityBasis: '', repDesigner: '', repDesignerBasis: '',
  repSubcontractor: '', repSubcontractorBasis: '', attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
};

const acts: ExecutiveActRecord[] = [
  { ...actBase, id: 'a-1', elementId: 'el-1', actNumber: '1', actDate: '2026-12-05', workDescription: 'Армирование колонны', status: 'signed' },
  { ...actBase, id: 'a-2', elementId: 'el-1', actNumber: '2', actDate: '2026-12-09', workDescription: 'Бетонирование колонны', status: 'draft' },
];

const defects: FieldInspectionRecord[] = [
  {
    id: 'd-1', projectId, elementId: 'el-1', kind: 'defect', title: 'Скол грани колонны', locationAxis: 'Оси А/1',
    description: 'Скол 40×30 мм', normativeRef: 'СП 63', responsible: 'Прораб', dueDate: '2026-12-01', status: 'open',
    attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
  },
  {
    id: 'd-2', projectId, elementId: 'el-1', kind: 'defect', title: 'Замечание закрыто', locationAxis: 'Оси А/1',
    description: '', normativeRef: 'СП 63', responsible: 'Прораб', dueDate: '2026-12-10', status: 'verified',
    attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
  },
  {
    id: 'd-3', projectId, elementId: null, kind: 'defect', title: 'Чужое замечание', locationAxis: 'Оси Б/2',
    description: '', normativeRef: 'СП 63', responsible: 'Прораб', dueDate: '2026-12-01', status: 'open',
    attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
  },
];

function buildColumnPassport() {
  return buildElementPassport({
    element: column,
    checks: [
      task({
        id: 'c-1', moduleId: 'designer-steel-eccentric', title: 'СП 16 Внецентренное сжатие', elementId: 'el-1',
        results: [
          { key: 'phiE', label: 'Коэффициент φ_e', value: 0.82, precision: 3 },
          { key: 'util', label: 'Использование', value: 0.72, precision: 3 },
          { key: 'passes', label: 'Устойчивость обеспечена', value: true },
        ],
        updatedAt: '2026-12-10T10:00:00.000Z', revision: 2,
      }),
      task({
        id: 'c-2', moduleId: 'designer-fire-resistance', title: 'СП 2.13130 Огнестойкость колонны', elementId: 'el-1',
        results: [{ key: 'passes', label: 'Огнестойкость обеспечена', value: false }],
        updatedAt: '2026-12-11T10:00:00.000Z',
      }),
      task({
        id: 'c-3-old', moduleId: 'designer-rc-column', title: 'СП 63 ЖБ колонна 400×400', elementId: 'el-1',
        results: [{ key: 'passes', label: 'Сечение проходит', value: false }],
        updatedAt: '2026-12-01T10:00:00.000Z',
      }),
      task({
        id: 'c-3', moduleId: 'designer-rc-column', title: 'СП 63 ЖБ колонна 400×400', elementId: 'el-1',
        results: [{ key: 'passes', label: 'Сечение проходит', value: true }],
        updatedAt: '2026-12-09T10:00:00.000Z',
      }),
      task({
        id: 'c-geo', moduleId: 'designer-anchors-base', title: 'Анкерный узел базы колонны', geometryElementId: 'el-1',
        results: [{ key: 'passes', label: 'Узел проходит', value: true }],
        updatedAt: '2026-12-08T10:00:00.000Z',
      }),
      task({
        id: 'c-other', moduleId: 'designer-rc-slab', title: 'СП 63 Плита', elementId: 'el-2',
        results: [{ key: 'passes', label: 'Проходит', value: true }],
        updatedAt: '2026-12-08T10:00:00.000Z',
      }),
    ],
    workItems: [workItem],
    acceptances: [],
    batches: [batch],
    kokkList: [kokk, kokkRejected],
    acts,
    inspections: defects,
    today,
    generatedAt,
  });
}

describe('паспорт конструктивного элемента', () => {
  it('относит проверки к видам: прочность, устойчивость, огнестойкость, анкеры, консоль', () => {
    expect(classifyPassportCheck({ moduleId: 'designer-steel-buckling', title: 'СП 16 Устойчивость стойки' })).toBe('stability');
    expect(classifyPassportCheck({ moduleId: 'designer-steel-eccentric', title: 'СП 16 Внецентренное сжатие' })).toBe('stability');
    expect(classifyPassportCheck({ moduleId: 'designer-steel-corbel', title: 'СП 16 Консоль' })).toBe('corbel');
    expect(classifyPassportCheck({ moduleId: 'designer-fire-resistance', title: 'СП 2.13130 Огнестойкость' })).toBe('fire');
    expect(classifyPassportCheck({ moduleId: 'designer-anchors-base', title: 'Анкерный узел' })).toBe('anchors');
    expect(classifyPassportCheck({ moduleId: 'designer-masonry-anchor', title: 'СП 15 Анкер в кладку' })).toBe('anchors');
    expect(classifyPassportCheck({ moduleId: 'designer-rc-column', title: 'СП 63 ЖБ колонна' })).toBe('strength');
    expect(classifyPassportCheck({ moduleId: 'designer-batch-masonry', title: 'СП 15 Сжатие кладки' })).toBe('masonry');
    expect(classifyPassportCheck({ moduleId: 'designer-footing-bearing', title: 'СП 22 Подошва фундамента' })).toBe('foundation');
    expect(classifyPassportCheck({ moduleId: 'designer-seismic-sp14', title: 'СП 14 Сейсмика' })).toBe('seismic');
    expect(classifyPassportCheck({ moduleId: 'designer-snow-wind-floor', title: 'СП 20 Снег/ветер' })).toBe('other');
  });

  it('определяет обязательные виды проверок по типу элемента', () => {
    expect(expectedPassportCategories('column')).toEqual(['strength', 'stability', 'fire', 'anchors']);
    expect(expectedPassportCategories('beam')).toEqual(['strength', 'stability', 'fire']);
    expect(expectedPassportCategories('slab')).toEqual(['strength', 'fire']);
    expect(expectedPassportCategories('foundation')).toEqual(['foundation']);
  });

  it('собирает проверки элемента, убирает устаревшие дубли и считает вердикты', () => {
    const p = buildColumnPassport();
    expect(p.element.code).toBe('К-1');
    expect(p.element.elementTypeLabel).toBe('Колонна');

    // 4 связанные проверки: старая ревизия СП 63 заменена новой, проверка чужого элемента не попала
    expect(p.checks.map(c => c.id).sort()).toEqual(['c-1', 'c-2', 'c-3', 'c-geo']);
    const strength = p.checks.find(c => c.id === 'c-3')!;
    expect(strength.verdict).toBe('pass');
    expect(strength.category).toBe('strength');
    const eccentric = p.checks.find(c => c.id === 'c-1')!;
    expect(eccentric.category).toBe('stability');
    expect(eccentric.verdict).toBe('pass');
    expect(eccentric.utilizationPct).toBeCloseTo(72, 6);
    expect(eccentric.headline).toContain('φ_e');
    const fire = p.checks.find(c => c.id === 'c-2')!;
    expect(fire.category).toBe('fire');
    expect(fire.verdict).toBe('fail');
    expect(p.checks.find(c => c.id === 'c-geo')!.category).toBe('anchors');

    expect(p.summary.checksTotal).toBe(4);
    expect(p.summary.checksPassed).toBe(3);
    expect(p.summary.checksFailed).toBe(1);
    expect(p.summary.categoriesChecked).toEqual(['strength', 'stability', 'fire', 'anchors']);
    expect(p.summary.categoriesMissing).toEqual([]);
    expect(p.summary.failingChecks.map(c => c.id)).toEqual(['c-2']);
  });

  it('собирает ВОР, дефицит материалов, КОКК, АОСР и открытые замечания', () => {
    const p = buildColumnPassport();
    expect(p.workItems).toHaveLength(1);
    expect(p.workItems[0].progressPct).toBeCloseTo(40, 6);
    expect(p.workItems[0].deliveredQty).toBe(30);
    expect(p.workItems[0].needToOrderQty).toBe(70);
    expect(p.materialDeficit).toHaveLength(1);
    expect(p.materialDeficit[0]).toMatchObject({ code: 'В-1', needToOrderQty: 70, unitLabel: 'м³' });

    expect(p.batches).toHaveLength(1);
    expect(p.batches[0].statusLabel).toBe('Принято (входной контроль)');

    expect(p.kokk).toHaveLength(2);
    expect(p.summary.kokkTotal).toBe(2);
    expect(p.summary.kokkPassed).toBe(1);
    expect(p.summary.kokkRejected).toBe(1);
    expect(p.kokk[0].passedChecks).toBe(2);
    expect(p.kokk[0].totalChecks).toBe(2);

    expect(p.acts).toHaveLength(2);
    expect(p.summary.actsSigned).toBe(1);
    expect(p.summary.actsDraft).toBe(1);

    expect(p.remarks).toHaveLength(1);
    expect(p.remarks[0].title).toBe('Скол грани колонны');
    expect(p.remarks[0].overdue).toBe(true);
    expect(p.summary.openRemarksCount).toBe(1);
    expect(p.summary.overdueRemarksCount).toBe(1);
    expect(p.summary.closedRemarksCount).toBe(1);
  });

  it('формирует сводку «что проверено / не проверено / не проходит» и блокеры', () => {
    const p = buildColumnPassport();
    expect(p.summary.status).toBe('not-ready');
    expect(p.summary.statusLabel).toBe('Есть блокеры');
    const texts = p.summary.blockers.map(b => b.text).join('\n');
    expect(texts).toContain('Проверка не пройдена: СП 2.13130 Огнестойкость колонны');
    expect(texts).toContain('Замечание (просрочено): Скол грани колонны');
    expect(texts).toContain('КОКК отклонён: ТТК-06');
    expect(texts).toContain('АОСР № 2 от 2026-12-09 не подписан');
    expect(texts).toContain('Дефицит материала: Бетон B25 колонна (В-1)');

    const beam: ConstructionElement = { ...column, id: 'el-beam', code: 'Б-1', name: 'Балка Б-1', elementType: 'beam' };
    const empty = buildElementPassport({ element: beam, checks: [], today, generatedAt });
    expect(empty.summary.categoriesMissing).toEqual(['strength', 'stability', 'fire']);
    expect(empty.summary.status).toBe('attention');
    expect(empty.summary.blockers.filter(b => b.kind === 'missing-check')).toHaveLength(3);
    expect(empty.summary.workItemsCount).toBe(0);
  });

  it('печатает паспорт элемента с проверками, ВОР, КОКК, АОСР и замечаниями', () => {
    const p = buildColumnPassport();
    const html = buildElementPassportPrintHtml({ projectName: 'ЖК Южный', passport: p, dateLabel: '20.12.2026' });
    expect(html).toContain('ПАСПОРТ КОНСТРУКТИВНОГО ЭЛЕМЕНТА');
    expect(html).toContain('К-1 · Колонна К-1 · Колонна');
    expect(html).toContain('ЖК Южный');
    expect(html).toContain('СП 2.13130 Огнестойкость колонны');
    expect(html).toContain('Что не проверено');
    expect(html).toContain('Что не проходит');
    expect(html).toContain('Что не проверено');
    expect(html).toContain('Скол грани колонны');
    expect(html).toContain('КОКК (2)');
    expect(html).toContain('АОСР (2)');
    expect(html).toContain('Дефицит материалов (1)');
    expect(html).toContain('ТТК-06');
    expect(html).toContain('Есть блокеры');
  });
});
