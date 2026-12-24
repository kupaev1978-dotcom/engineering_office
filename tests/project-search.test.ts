import { describe, expect, it } from 'vitest';
import {
  SEARCH_KIND_LABELS,
  buildProjectSearchIndex,
  buildProjectSearchRecords,
  normalizeSearchText,
  searchProjectIndex,
  type ProjectSearchIndex,
  type ProjectSearchInput,
  type ProjectSearchKind,
  type ProjectSearchRecord,
} from '../src/core/search/projectSearch';
import { resolveSearchNavigation } from '../src/app/search/searchNavigation';

function rec(partial: Partial<ProjectSearchRecord> & Pick<ProjectSearchRecord, 'kind' | 'id' | 'title'>): ProjectSearchRecord {
  return {
    projectId: 'p1',
    projectLabel: '01-2026 · ЖК Север',
    subtitle: '',
    date: '',
    searchText: '',
    ...partial,
  };
}

function indexOf(records: ProjectSearchRecord[]): ProjectSearchIndex {
  return buildProjectSearchIndex(records);
}

function foundIds(index: ProjectSearchIndex, query: string): string[] {
  return searchProjectIndex(index, query, { perKindLimit: 50, totalLimit: 200 })
    .flatMap(group => group.items)
    .map(item => item.id);
}

describe('Быстрый поиск по данным проекта: нормализация и выдача', () => {
  it('нормализует регистр, «ё» и повторные пробелы', () => {
    expect(normalizeSearchText('  Плита   ПЕРЕКРЫТИЯ  Ёмкость ')).toBe('плита перекрытия емкость');
    const index = indexOf([rec({ kind: 'element', id: 'e1', title: 'Ёмкость резервуара' })]);
    expect(foundIds(index, 'емкость')).toEqual(['e1']);
    expect(foundIds(index, 'ЁМКОСТЬ')).toEqual(['e1']);
  });

  it('возвращает пустую выдачу на пустой и пробельный запрос', () => {
    const index = indexOf([rec({ kind: 'element', id: 'e1', title: 'Колонна К-1' })]);
    expect(searchProjectIndex(index, '')).toEqual([]);
    expect(searchProjectIndex(index, '   ')).toEqual([]);
  });

  it('требует совпадения всех слов запроса и ищет по подписи, проекту и телу записи', () => {
    const index = indexOf([
      rec({ kind: 'workItem', id: 'w1', title: 'ВОР-1 · Бетонирование колонны', searchText: 'К-1 бетон B25' }),
      rec({ kind: 'inspection', id: 'i1', title: 'Трещина', subtitle: 'Замечание · Оси А-Б', searchText: 'Ширина раскрытия 0,3 мм' }),
    ]);
    expect(foundIds(index, 'вор-1 колонны')).toEqual(['w1']);
    expect(foundIds(index, 'бетонирование')).toEqual(['w1']);
    expect(foundIds(index, 'раскрытия')).toEqual(['i1']);
    expect(foundIds(index, '01-2026')).toEqual(expect.arrayContaining(['w1', 'i1']));
    expect(foundIds(index, 'колонны трещина')).toEqual([]);
  });

  it('группирует результаты по видам с подписями и сортирует по релевантности и дате', () => {
    const index = indexOf([
      rec({ kind: 'workItem', id: 'w-old', title: 'Арматура плиты', date: '2026-01-01' }),
      rec({ kind: 'workItem', id: 'w-new', title: 'Арматура плиты', date: '2026-02-01' }),
      rec({ kind: 'element', id: 'e1', title: 'Арматура', date: '2026-01-15' }),
      rec({ kind: 'inspection', id: 'i1', title: 'Замечание', subtitle: 'Арматура', date: '2026-02-02' }),
    ]);
    const groups = searchProjectIndex(index, 'арматура');
    const workGroup = groups.find(group => group.kind === 'workItem');
    expect(workGroup?.label).toBe(SEARCH_KIND_LABELS.workItem);
    expect(workGroup?.items.map(item => item.id)).toEqual(['w-new', 'w-old']);
    expect(groups.map(group => group.kind)).toContain('element');
    const elementGroup = groups.find(group => group.kind === 'element');
    expect(elementGroup?.items[0].id).toBe('e1');
    const inspectionGroup = groups.find(group => group.kind === 'inspection');
    expect(inspectionGroup?.items[0].id).toBe('i1');
    const flattened = groups.flatMap(group => group.items.map(item => item.id));
    expect(flattened).toHaveLength(4);
    // Заголовок весит больше подписи: группа «Элементы» выше «Журнала».
    expect(groups.findIndex(group => group.kind === 'element')).toBeLessThan(groups.findIndex(group => group.kind === 'inspection'));
  });

  it('ограничивает выдачу на вид и общим лимитом, сохраняя полное число совпадений', () => {
    const records: ProjectSearchRecord[] = [];
    for (let i = 0; i < 8; i += 1) {
      records.push(rec({ kind: 'workItem', id: `w${i}`, title: `Арматурная позиция ${i}`, date: `2026-01-0${i + 1}` }));
    }
    for (let i = 0; i < 4; i += 1) {
      records.push(rec({ kind: 'element', id: `e${i}`, title: `Арматурный элемент ${i}`, date: `2026-01-0${i + 1}` }));
    }
    const index = indexOf(records);
    const groups = searchProjectIndex(index, 'арматур', { perKindLimit: 3, totalLimit: 5 });
    const items = groups.flatMap(group => group.items);
    expect(items.length).toBeLessThanOrEqual(5);
    for (const group of groups) expect(group.items.length).toBeLessThanOrEqual(3);
    const workGroup = groups.find(group => group.kind === 'workItem');
    expect(workGroup?.items).toHaveLength(3);
    expect(workGroup?.total).toBe(8);
  });

  it('поднимает результаты активного проекта при равной релевантности', () => {
    const index = indexOf([
      rec({ kind: 'batch', id: 'b1', projectId: 'p1', projectLabel: 'Проект 1', title: 'Партия П-114', date: '2026-02-01' }),
      rec({ kind: 'batch', id: 'b2', projectId: 'p2', projectLabel: 'Проект 2', title: 'Партия П-114', date: '2026-02-01' }),
    ]);
    const withoutPreference = searchProjectIndex(index, 'п-114').flatMap(group => group.items.map(item => item.id));
    expect(withoutPreference[0]).toBe('b1');
    const preferred = searchProjectIndex(index, 'п-114', { preferredProjectId: 'p2' }).flatMap(group => group.items.map(item => item.id));
    expect(preferred[0]).toBe('b2');
  });
});

describe('Сборка поисковых записей из всех данных проекта', () => {
  const input = {
    projects: [
      { id: 'p1', code: '01-2026', name: 'ЖК Север' },
      { id: 'p2', code: '', name: 'Без кода' },
    ],
    elements: [
      { id: 'e1', projectId: 'p1', code: 'К-1', name: 'Колонна крайняя', elementType: 'column', updatedAt: '2026-02-01T10:00:00.000Z' },
    ],
    workItems: [
      { id: 'w1', projectId: 'p1', elementId: 'e1', code: 'ВОР-1', name: 'Бетонирование колонны', unitLabel: 'м³', plannedQuantity: 12, completedQuantity: 4, note: 'По захватке 1', updatedAt: '2026-02-02T10:00:00.000Z' },
    ],
    inspections: [
      { id: 'i1', projectId: 'p1', elementId: 'e1', kind: 'defect', title: 'Трещина в плите', locationAxis: 'Оси А-Б', description: 'Ширина раскрытия 0,3 мм', normativeRef: 'СП 70.13330', responsible: 'Прораб Иванов', status: 'open', updatedAt: '2026-02-03T10:00:00.000Z' },
    ],
    kokkInspections: [
      { id: 'k1', projectId: 'p1', elementId: 'e1', ttkCode: 'ТТК-05', ttkTitle: 'Армирование', locationAxis: 'Захватка 1', inspectionDate: '2026-02-04', normRef: 'СП 63.13330', masterName: 'Мастер Петров', techSupervisionName: 'Технадзор', notes: 'Осмотр выполнен', entries: [{ parameter: 'Защитный слой бетона', actualValue: '25 мм', comment: 'Норма' }], updatedAt: '2026-02-04T10:00:00.000Z' },
    ],
    acts: [
      { id: 'a1', projectId: 'p1', elementId: 'e1', actNumber: '7', actDate: '2026-02-05', workDescription: 'Армирование плиты перекрытия', objectName: 'ЖК Север', locationAxis: 'Ось 2', projectDocsRef: 'КЖ-5', materialsAndCerts: 'Сертификаты', testingAndSurveys: '', normComplianceRef: 'СП 70', contractorOrg: 'ООО Подрядчик', repContractor: 'Сидоров' },
    ],
    testReports: [
      { id: 'tr1', projectId: 'p1', kind: 'concrete', protocolNumber: '45', protocolDate: '2026-02-06', objectName: 'ЖК Север', elementId: 'e1', locationAxis: 'Плита Пм-1', normRef: 'ГОСТ 18105', labName: 'Лаборатория', performer: 'Лаб', conclusion: 'Проходит', batchNumber: 'П-114', note: '' },
    ],
    notices: [
      { id: 'n1', projectId: 'p1', kind: 'start', number: '3', noticeDate: '2026-02-07', objectName: 'ЖК Север', objectAddress: 'г. Москва, ул. Полевая', basis: 'Разрешение № 12', workScope: 'Начало строительства', note: '', addresseeOrg: 'Госстройнадзор', addresseeName: 'Инспектор', senderOrg: 'Застройщик', attachments: 'Копия разрешения' },
    ],
    weldingLogs: [
      { id: 'wl1', projectId: 'p1', elementId: 'e1', weldDate: '2026-02-11', jointLocation: 'Узел У-1', steelGrade: 'С245', electrodeOrWire: 'УОНИ-13/55', welderStamp: 'Клеймо 12', inspectionMethod: 'ВИК + УЗК', result: 'accepted', note: 'Сварка по чертежу' },
    ],
    installLogs: [
      { id: 'il1', projectId: 'p1', elementId: 'e1', kind: 'slab', installDate: '2026-02-12', elementMark: 'П-14', locationAxis: 'Ось Б', objectName: 'ЖК Север', logNumber: '12', installer: 'Монтажники', note: 'Строповка по схеме', slingScheme: '4СТ', tempFixMethod: 'Подкосы', geodeticRef: 'ГЕО-3' },
    ],
    geodetic: [
      { id: 'g1', projectId: 'p1', elementId: 'e1', axisLabel: 'А/1', measuredDate: '2026-02-09', dxMm: 4, dyMm: -2, dhMm: 6, note: 'Поверочный замер' },
    ],
    batches: [
      { id: 'b1', projectId: 'p1', elementId: 'e1', materialName: 'Бетонная смесь B25', batchNumber: 'П-114', deliveryDate: '2026-02-08', supplier: 'ООО Бетон', invoiceRef: 'ТТН-452', targetClass: 'B25', note: '', quantity: 18, unitLabel: 'м³' },
    ],
    pourLogs: [
      { id: 'pl1', projectId: 'p1', elementId: 'e1', structureName: 'Плита Пм-1', pourDate: '2026-02-10', concreteClass: 'B25', volumeM3: 18.5, note: 'Прогрев ПНСВ' },
    ],
    schedule: [
      { id: 'sch1', projectId: 'p1', elementId: 'e1', title: 'Монтаж перекрытия', startDate: '2026-03-01', endDate: '2026-03-10', assignedCrew: 'Бригада 2' },
    ],
    calculations: [
      { id: 'calc1', projectId: 'p1', elementId: 'e1', title: 'Проверка колонны К-1', moduleId: 'rc-column', status: 'calculated', inputs: [{ key: 'b', label: 'Ширина сечения', value: 400 }], updatedAt: '2026-02-13T10:00:00.000Z' },
    ],
    attachments: [
      { id: 'att1', projectId: 'p1', ownerKind: 'inspection', ownerId: 'a1', fileName: 'Скан АОСР.pdf', sizeBytes: 2048, createdAt: '2026-02-14T10:00:00.000Z' },
      { id: 'att2', projectId: 'p1', ownerKind: 'batch', ownerId: 'b1', fileName: 'Паспорт бетона.pdf', sizeBytes: 512, createdAt: '2026-02-14T11:00:00.000Z' },
    ],
  } as unknown as ProjectSearchInput;

  const records = buildProjectSearchRecords(input);
  const index = buildProjectSearchIndex(records);
  const allKinds: ProjectSearchKind[] = [
    'element', 'workItem', 'inspection', 'kokk', 'act', 'testReport', 'notice',
    'welding', 'install', 'geodetic', 'batch', 'pourLog', 'schedule', 'calculation', 'attachment',
  ];

  it('строит записи всех видов и подставляет название проекта', () => {
    expect(new Set(records.map(record => record.kind))).toEqual(new Set(allKinds));
    const element = records.find(record => record.kind === 'element');
    expect(element?.title).toBe('К-1 · Колонна крайняя');
    expect(element?.projectLabel).toBe('01-2026 · ЖК Север');
    expect(records.find(record => record.kind === 'workItem')?.searchText).toContain('К-1 Колонна крайняя');
    for (const kind of allKinds) {
      expect(SEARCH_KIND_LABELS[kind].length).toBeGreaterThan(3);
      expect(records.some(record => record.kind === kind)).toBe(true);
    }
  });

  it('находит записи каждого вида по характерному слову', () => {
    const probes: Array<[string, string]> = [
      ['колонна крайняя', 'e1'],
      ['бетонирование колонны', 'w1'],
      ['раскрытия', 'i1'],
      ['защитный слой', 'k1'],
      ['армирование плиты перекрытия', 'a1'],
      ['протокол № 45', 'tr1'],
      ['разрешение № 12', 'n1'],
      ['узел у-1', 'wl1'],
      ['монтаж п-14', 'il1'],
      ['поверочный замер', 'g1'],
      ['ттн-452', 'b1'],
      ['пнсв', 'pl1'],
      ['монтаж перекрытия', 'sch1'],
      ['ширина сечения', 'calc1'],
      ['скан аоср.pdf', 'att1'],
    ];
    for (const [query, expectedId] of probes) {
      expect(foundIds(index, query), query).toContain(expectedId);
    }
  });

  it('перепривязывает вложения-«inspection» к акту и хранит владельца для перехода', () => {
    const actAttachment = records.find(record => record.id === 'att1');
    expect(actAttachment?.attachmentOwner).toEqual({ kind: 'act', id: 'a1' });
    expect(actAttachment?.title).toBe('Скан АОСР.pdf');
    expect(actAttachment?.subtitle).toContain('Вложение');
    const batchAttachment = records.find(record => record.id === 'att2');
    expect(batchAttachment?.attachmentOwner).toEqual({ kind: 'batch', id: 'b1' });
    expect(batchAttachment?.subtitle).toContain('к партии');
  });

  it('не включает записи без текста и пустые вложения не ломают сборку', () => {
    const emptyInput = {
      projects: [],
      elements: [],
      workItems: [],
      inspections: [],
      kokkInspections: [],
      acts: [],
      testReports: [],
      notices: [],
      weldingLogs: [],
      installLogs: [],
      geodetic: [],
      batches: [],
      pourLogs: [],
      schedule: [],
      calculations: [],
      attachments: [],
    } as unknown as ProjectSearchInput;
    expect(buildProjectSearchRecords(emptyInput)).toEqual([]);
  });
});

describe('Переход из быстрого поиска', () => {
  it('открывает нужный экран и передаёт запись для подсветки', () => {
    const elementPlan = resolveSearchNavigation(rec({ kind: 'element', id: 'e1', title: 'Колонна' }));
    expect(elementPlan).toMatchObject({ page: 'documents', screen: 'passport', focus: { kind: 'element', id: 'e1', elementId: 'e1' } });

    const workPlan = resolveSearchNavigation(rec({ kind: 'workItem', id: 'w1', title: 'ВОР', projectId: 'p2' }));
    expect(workPlan).toMatchObject({ page: 'documents', screen: 'vor', focus: { kind: 'workItem', id: 'w1', projectId: 'p2' } });

    const calcPlan = resolveSearchNavigation(rec({ kind: 'calculation', id: 'calc1', title: 'Расчёт' }));
    expect(calcPlan).toMatchObject({ page: 'calculations', focus: { kind: 'calculation', id: 'calc1' } });

    const noticePlan = resolveSearchNavigation(rec({ kind: 'notice', id: 'n1', title: 'Извещение' }));
    expect(noticePlan.screen).toBe('notices');

    const schedulePlan = resolveSearchNavigation(rec({ kind: 'schedule', id: 'sch1', title: 'График' }));
    expect(schedulePlan.screen).toBe('ks-gantt');
  });

  it('для вложения открывает экран владельца, а чертёж — в «Геометрию»', () => {
    const actAttachment = resolveSearchNavigation(rec({
      kind: 'attachment',
      id: 'att1',
      title: 'Скан АОСР.pdf',
      attachmentOwner: { kind: 'act', id: 'a1' },
    }));
    expect(actAttachment).toMatchObject({ page: 'documents', screen: 'acts', focus: { kind: 'act', id: 'a1' } });

    const elementAttachment = resolveSearchNavigation(rec({
      kind: 'attachment',
      id: 'att2',
      title: 'Фото.pdf',
      attachmentOwner: { kind: 'element', id: 'e1' },
    }));
    expect(elementAttachment).toMatchObject({ page: 'documents', screen: 'passport', focus: { kind: 'element', id: 'e1', elementId: 'e1' } });

    const drawingAttachment = resolveSearchNavigation(rec({
      kind: 'attachment',
      id: 'att3',
      title: 'Чертёж.pdf',
      attachmentOwner: { kind: 'drawing', id: 'd1' },
    }));
    expect(drawingAttachment).toEqual({ page: 'geometry', screen: undefined, focus: null });
  });
});
