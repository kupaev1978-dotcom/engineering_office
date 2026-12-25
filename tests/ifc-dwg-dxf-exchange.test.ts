import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseDxfDocument, drawingToDxf, parseDxfToEntities } from '../src/core/geometry/editor/dxf';
import {
  convertDwgToDxf,
  detectDwgVersion,
  dwgConverterInstructions,
  extractDxfFromConverterResponse,
  isDwgFile,
} from '../src/core/geometry/editor/dwg';
import type { Drawing2D } from '../src/core/geometry/editor/model';
import { analyzeSchemeFile } from '../src/core/pto/idExchange';
import {
  buildInspectionFromIfcElement,
  buildWorkItemFromIfcElement,
  createIfcModelRecord,
  filterIfcModelElements,
  parseIfcBytes,
  parseIfcText,
  summarizeIfcModel,
  toggleIfcElementInspection,
  updateIfcElement,
} from '../src/core/ifc/ifcImport';
import { ifcRepository } from '../src/infrastructure/database/ifcRepository';
import { database } from '../src/infrastructure/database/database';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { buildIfcModelBcfZip } from '../src/core/ifc/bcfExport';
import { readZip, utf8 } from '../src/infrastructure/backup/zip';

const ts = '2026-06-22T00:00:00.000Z';

afterEach(async () => {
  vi.unstubAllGlobals();
  await database.delete({ disableAutoOpen: false });
});

const SAMPLE_DXF_MM = [
  '0', 'SECTION', '2', 'HEADER',
  '9', '$INSUNITS', '70', '4',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES',
  '0', 'TABLE', '2', 'LAYER', '70', '2',
  '0', 'LAYER', '2', 'РАЗМЕРЫ', '70', '0', '62', '1', '6', 'CONTINUOUS',
  '0', 'LAYER', '2', 'ОСИ', '70', '0', '62', '3', '6', 'CONTINUOUS',
  '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '8', '0', '2', 'BOLT', '70', '0', '10', '0', '20', '0',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '100', '21', '0',
  '0', 'ENDBLK',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'INSERT', '8', 'РАЗМЕРЫ', '2', 'BOLT', '10', '1000', '20', '2000', '41', '2', '42', '2', '50', '90',
  '0', 'LWPOLYLINE', '8', 'ОСИ', '90', '3', '70', '1', '10', '0', '20', '0', '10', '1000', '20', '0', '10', '1000', '20', '1000',
  '0', 'CIRCLE', '8', 'ОСИ', '10', '0', '20', '0', '40', '50',
  '0', 'DIMENSION', '8', 'РАЗМЕРЫ', '2', '*D1', '70', '0',
  '13', '0', '23', '0', '14', '2000', '24', '0', '10', '1000', '20', '500',
  '0', 'TEXT', '8', 'ОСИ', '10', '500', '20', '500', '40', '100', '1', 'Ось А',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

function buildSampleIfc(): string {
  return [
    'ISO-10303-21;',
    'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [CoordinationView]'),'2;1');",
    "FILE_SCHEMA(('IFC4'));",
    'ENDSEC;',
    'DATA;',
    "#1=IFCPROJECT('GUID-PROJ',$,'ЖК Север, корпус 1',$,$,$,$,$,$);",
    "#3=IFCBUILDING('GUID-BLD',$,'Корпус 1',$,$,$,$,$,.ELEMENT.,$,$,$);",
    '#5=IFCLOCALPLACEMENT($,#6);',
    '#6=IFCAXIS2PLACEMENT3D(#7,$,$);',
    '#7=IFCCARTESIANPOINT((0.,0.,0.));',
    "#4=IFCBUILDINGSTOREY('GUID-ST1',$,'Этаж 1',$,$,#5,$,$,.ELEMENT.,0.);",
    '#9=IFCLOCALPLACEMENT(#5,#10);',
    '#10=IFCAXIS2PLACEMENT3D(#11,$,$);',
    '#11=IFCCARTESIANPOINT((0.,0.,3.0));',
    "#8=IFCBUILDINGSTOREY('GUID-ST2',$,'Этаж 2',$,$,#9,$,$,.ELEMENT.,3.0);",
    '#20=IFCCARTESIANPOINT((5.,2.,0.));',
    '#21=IFCAXIS2PLACEMENT3D(#20,$,$);',
    '#22=IFCLOCALPLACEMENT(#9,#21);',
    "#30=IFCCOLUMN('GUID-COL1',$,'Колонна К-1',$,'Колонна',#22,$,'КЖ-1');",
    "#31=IFCBEAM('GUID-BEAM1',$,'Балка Б-1',$,'Балка',#22,$,'КЖ-2');",
    "#32=IFCSLAB('GUID-SLAB1',$,'Плита Пм-1',$,'Плита',#22,$,'КЖ-3');",
    "#40=IFCRELCONTAINEDINSPATIALSTRUCTURE('GUID-REL1',$,$,$,(#30,#31),#8);",
    "#41=IFCRELCONTAINEDINSPATIALSTRUCTURE('GUID-REL2',$,$,$,(#32),#4);",
    "#50=IFCPROPERTYSINGLEVALUE('Марка бетона',$,IFCLABEL('B25'),$);",
    "#51=IFCPROPERTYSET('GUID-PS1',$,'Pset_ConcreteElementGeneral',$,(#50));",
    "#52=IFCRELDEFINESBYPROPERTIES('GUID-REL3',$,$,$,(#30),#51);",
    "#60=IFCQUANTITYVOLUME('NetVolume',$,1.44,$);",
    "#61=IFCQUANTITYAREA('NetSideArea',$,12.5,$);",
    "#62=IFCELEMENTQUANTITY('GUID-Q1',$,'Qto_ColumnBaseQuantities',$,$,(#60,#61));",
    "#70=IFCRELDEFINESBYPROPERTIES('GUID-REL4',$,$,$,(#30,#31),#62);",
    'ENDSEC;',
    'END-ISO-10303-21;',
  ].join('\n');
}

describe('честный обмен DXF и конвертер DWG', () => {
  it('разбирает слои, блоки, размеры, единицы и примитивы DXF', () => {
    const doc = parseDxfDocument(SAMPLE_DXF_MM);
    expect(doc.units).toBe('миллиметры');
    expect(doc.unitScale).toBeCloseTo(0.001, 6);
    expect(doc.blocks).toBe(1);
    expect(doc.inserts).toBe(1);
    expect(doc.dimensions).toBe(1);
    expect(doc.layers.map(layer => layer.name)).toEqual(expect.arrayContaining(['РАЗМЕРЫ', 'ОСИ']));
    const dimLayer = doc.layers.find(layer => layer.name === 'РАЗМЕРЫ');
    const axisLayer = doc.layers.find(layer => layer.name === 'ОСИ');
    expect(dimLayer?.color).toBe('#ef4444');
    expect(axisLayer?.color).toBe('#22c55e');

    const expanded = doc.entities.find(entity => entity.kind === 'segment');
    expect(expanded?.kind).toBe('segment');
    if (expanded?.kind === 'segment') {
      expect(expanded.start.x).toBeCloseTo(1, 4);
      expect(expanded.start.y).toBeCloseTo(2, 4);
      expect(expanded.end.x).toBeCloseTo(1, 4);
      expect(expanded.end.y).toBeCloseTo(2.2, 4);
      expect(expanded.layerId).toBe(dimLayer?.id);
    }
    const dimension = doc.entities.find(entity => entity.kind === 'dimension');
    expect(dimension?.kind).toBe('dimension');
    if (dimension?.kind === 'dimension') {
      expect(dimension.start.x).toBeCloseTo(0, 5);
      expect(dimension.end.x).toBeCloseTo(2, 5);
      expect(dimension.offset).toBeCloseTo(0.5, 5);
      expect(dimension.layerId).toBe(dimLayer?.id);
    }
    const circle = doc.entities.find(entity => entity.kind === 'polyline' && entity.name.includes('Окружность'));
    expect(circle?.kind).toBe('polyline');
    if (circle?.kind === 'polyline') {
      expect(circle.closed).toBe(true);
      expect(circle.points.length).toBeGreaterThanOrEqual(16);
    }
    const text = doc.entities.find(entity => entity.kind === 'point' && entity.name.includes('Ось А'));
    expect(text?.kind).toBe('point');
    if (text?.kind === 'point') {
      expect(text.position.x).toBeCloseTo(0.5, 5);
      expect(text.position.y).toBeCloseTo(0.5, 5);
    }
    expect(doc.warnings.some(warning => warning.includes('пересчитаны в метры'))).toBe(true);

    const compatible = parseDxfToEntities(SAMPLE_DXF_MM, 'layer-main');
    expect(compatible.entities.length).toBe(doc.entities.length);
    expect(compatible.entities.every(entity => entity.layerId === 'layer-main')).toBe(true);
  });

  it('экспортирует и повторно читает слои и линейные размеры DXF', () => {
    const drawing: Drawing2D = {
      id: 'd1',
      projectId: 'p1',
      name: 'Оси и размеры',
      unit: 'm',
      revision: 1,
      createdAt: ts,
      updatedAt: ts,
      layers: [
        { id: 'l-main', name: 'Основной', color: '#22c55e', visible: true, locked: false, order: 0 },
        { id: 'l-dim', name: 'Размеры', color: '#f97316', visible: true, locked: false, order: 1 },
      ],
      entities: [
        { id: 's1', kind: 'segment', name: 'Ось 1', start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, layerId: 'l-main' },
        { id: 'dim1', kind: 'dimension', name: 'Размер 6 м', start: { x: 0, y: 0 }, end: { x: 6, y: 0 }, offset: 1.2, layerId: 'l-dim' },
      ],
    };
    const dxf = drawingToDxf(drawing);
    expect(dxf).toContain('DIMENSION');
    expect(dxf).toContain('BLOCK');
    expect(dxf).toContain('Размеры');
    const parsed = parseDxfDocument(dxf);
    expect(parsed.dimensions).toBe(1);
    expect(parsed.entities.some(entity => entity.kind === 'dimension')).toBe(true);
    const dimension = parsed.entities.find(entity => entity.kind === 'dimension');
    if (dimension?.kind === 'dimension') {
      expect(dimension.start.x).toBeCloseTo(0, 5);
      expect(dimension.end.x).toBeCloseTo(6, 5);
      expect(dimension.offset).toBeCloseTo(1.2, 5);
      const dimLayer = parsed.layers.find(layer => layer.id === dimension.layerId);
      expect(dimLayer?.name).toBe('Размеры');
    }
    const segment = parsed.entities.find(entity => entity.kind === 'segment');
    if (segment?.kind === 'segment') {
      expect(parsed.layers.find(layer => layer.id === segment.layerId)?.name).toBe('Основной');
    }
  });

  it('распознаёт версии DWG и конвертирует DWG в DXF через HTTP-конвертер', async () => {
    const header = (code: string): Uint8Array => new TextEncoder().encode(code).slice(0, 6);
    expect(detectDwgVersion(header('AC1015'))?.label).toBe('AutoCAD 2000');
    expect(detectDwgVersion(header('AC1027'))?.label).toBe('AutoCAD 2013');
    expect(detectDwgVersion(header('XXXXXX'))).toBeNull();
    expect(isDwgFile('plan.dwg', new Uint8Array([1, 2, 3]))).toBe(true);
    expect(isDwgFile('plan.dxf', header('AC1015'))).toBe(true);
    expect(dwgConverterInstructions().length).toBeGreaterThanOrEqual(3);

    const dxfPayload = SAMPLE_DXF_MM;
    expect(extractDxfFromConverterResponse(JSON.stringify({ dxf: dxfPayload }))).toBe(dxfPayload);
    expect(extractDxfFromConverterResponse(dxfPayload)).toBe(dxfPayload);
    expect(() => extractDxfFromConverterResponse('not a drawing')).toThrow();

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => dxfPayload,
    } as Response));
    vi.stubGlobal('fetch', fetchMock);
    const converted = await convertDwgToDxf({
      fileName: 'frame.dwg',
      bytes: header('AC1015'),
      endpointUrl: 'https://converter.example.ru/dwg2dxf',
      token: 'secret',
    });
    expect(converted.dxfText).toBe(dxfPayload);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe('https://converter.example.ru/dwg2dxf');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/acad');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret');

    const analysis = analyzeSchemeFile('converted.dxf', new TextEncoder().encode(converted.dxfText));
    expect(analysis.format).toBe('dxf');
    expect(analysis.layerCount).toBeGreaterThanOrEqual(2);
    expect(analysis.blockCount).toBe(1);
    expect(analysis.dimensionCount).toBe(1);
    const dwgAnalysis = analyzeSchemeFile('frame.dwg', header('AC1018'));
    expect(dwgAnalysis.format).toBe('dwg');
    expect(dwgAnalysis.warnings[0]).toContain('AutoCAD 2004');
  });
});

describe('импорт IFC: элементы, объёмы, свойства и привязки', () => {
  function importedModel() {
    const result = parseIfcText(buildSampleIfc());
    return { result, record: createIfcModelRecord({ projectId: 'pr1', fileName: 'ЖК-Север.ifc', result, now: ts }) };
  }

  it('разбирает пространственную структуру, объёмы, свойства и размещение элементов', () => {
    const result = parseIfcText(buildSampleIfc());
    expect(result.schema).toBe('IFC4');
    expect(result.projectName).toBe('ЖК Север, корпус 1');
    expect(result.elements).toHaveLength(3);
    expect(result.stats.withQuantities).toBe(2);
    expect(result.stats.withProperties).toBe(1);
    expect(result.stats.storeys).toBe(2);

    const column = result.elements.find(element => element.globalId === 'GUID-COL1')!;
    expect(column.ifcClass).toBe('IFCCOLUMN');
    expect(column.elementType).toBe('column');
    expect(column.name).toBe('Колонна К-1');
    expect(column.tag).toBe('КЖ-1');
    expect(column.objectType).toBe('Колонна');
    expect(column.storeyName).toBe('Этаж 2');
    expect(column.storeyElevationM).toBe(3);
    expect(column.placement?.x).toBeCloseTo(5, 6);
    expect(column.placement?.y).toBeCloseTo(2, 6);
    expect(column.placement?.z).toBeCloseTo(3, 6);
    expect(column.volumeM3).toBeCloseTo(1.44, 6);
    expect(column.areaM2).toBeCloseTo(12.5, 6);
    expect(column.properties['Pset_ConcreteElementGeneral · Марка бетона']).toBe('B25');

    const beam = result.elements.find(element => element.globalId === 'GUID-BEAM1')!;
    expect(beam.elementType).toBe('beam');
    expect(beam.volumeM3).toBeCloseTo(1.44, 6);
    const slab = result.elements.find(element => element.globalId === 'GUID-SLAB1')!;
    expect(slab.elementType).toBe('slab');
    expect(slab.storeyName).toBe('Этаж 1');
    expect(slab.volumeM3).toBeNull();

    const summary = summarizeIfcModel(createIfcModelRecord({
      projectId: 'pr1', fileName: 'model.ifc', result, now: ts,
    }));
    expect(summary.elementsTotal).toBe(3);
    expect(summary.byType.column).toBe(1);
    expect(summary.byType.beam).toBe(1);
    expect(summary.byType.slab).toBe(1);
    expect(summary.totalVolumeM3).toBeCloseTo(2.88, 4);
    expect(summary.storeys).toEqual(['Этаж 2', 'Этаж 1']);
    expect(summary.elementsWithProperties).toBe(1);
    expect(summary.elementsWithPlacement).toBe(3);
  });

  it('создаёт позиции ВОР и замечания по элементам IFC и связывает их с моделью', () => {
    const { record } = importedModel();
    const column = record.elements.find(element => element.ifcClass === 'IFCCOLUMN')!;
    const slab = record.elements.find(element => element.ifcClass === 'IFCSLAB')!;

    const workItem = buildWorkItemFromIfcElement({ element: column, projectId: 'pr1', now: ts });
    expect(workItem.unitLabel).toBe('м³');
    expect(workItem.plannedQuantity).toBeCloseTo(1.44, 4);
    expect(workItem.code).toBe('IFC-КЖ-1');
    expect(workItem.name).toBe('Колонна К-1');
    expect(workItem.note).toContain('IFCCOLUMN');
    expect(workItem.note).toContain('Этаж 2');

    const slabWork = buildWorkItemFromIfcElement({ element: slab, projectId: 'pr1', now: ts });
    expect(slabWork.unitLabel).toBe('шт');
    expect(slabWork.plannedQuantity).toBe(1);

    const linked = updateIfcElement(record, column.id, { linkedProjectElementId: 'pe-1', workItemId: workItem.id });
    const linkedColumn = linked.elements.find(element => element.id === column.id)!;
    expect(linkedColumn.linkedProjectElementId).toBe('pe-1');
    expect(linkedColumn.workItemId).toBe(workItem.id);

    const inspection = buildInspectionFromIfcElement({
      element: linkedColumn,
      projectId: 'pr1',
      title: 'Защитный слой колонны',
      responsible: 'Прораб',
      dueDate: '2026-06-30',
      now: ts,
    });
    expect(inspection.kind).toBe('defect');
    expect(inspection.elementId).toBe('pe-1');
    expect(inspection.status).toBe('open');
    expect(inspection.title).toBe('Защитный слой колонны');
    expect(inspection.locationAxis).toContain('Этаж 2');
    expect(inspection.locationAxis).toContain('Колонна К-1');
    expect(inspection.description).toContain('GUID-COL1');

    const withInspection = toggleIfcElementInspection(linked, column.id, inspection.id);
    expect(withInspection.elements.find(element => element.id === column.id)?.inspectionIds).toEqual([inspection.id]);
    const unlinked = toggleIfcElementInspection(withInspection, column.id, inspection.id);
    expect(unlinked.elements.find(element => element.id === column.id)?.inspectionIds).toEqual([]);

    const filteredByTag = filterIfcModelElements(record, { query: 'КЖ-1' });
    expect(filteredByTag).toHaveLength(1);
    expect(filteredByTag[0].ifcClass).toBe('IFCCOLUMN');
    expect(filterIfcModelElements(record, { elementType: 'slab' })).toHaveLength(1);
    expect(filterIfcModelElements(record, { storeyName: 'Этаж 2' })).toHaveLength(2);
    expect(filterIfcModelElements(record, { onlyQuantities: true })).toHaveLength(2);
    expect(filterIfcModelElements(record, { query: 'B25' })).toHaveLength(1);
  });

  it('выгружает привязанные к IFC замечания в BCF 2.1 (.bcfzip)', async () => {
    const { record } = importedModel();
    const column = record.elements.find(element => element.ifcClass === 'IFCCOLUMN')!;
    const inspection = buildInspectionFromIfcElement({
      element: column,
      projectId: 'pr1',
      title: 'Отклонение колонны по оси',
      now: ts,
    });
    const linked = updateIfcElement(record, column.id, { inspectionIds: [inspection.id] });
    const result = buildIfcModelBcfZip({ model: linked, inspections: [inspection], now: ts });
    expect(result.topicsCount).toBe(1);
    expect(result.fileName).toMatch(/\.bcfzip$/);
    const entries = readZip(new Uint8Array(await result.blob.arrayBuffer()));
    expect(entries.has('bcf.version')).toBe(true);
    expect(entries.has('markup.bcf')).toBe(true);
    const markup = utf8.decode(entries.get('markup.bcf')!);
    expect(markup).toContain('<Markup');
    expect(markup).toContain('Отклонение колонны по оси');
    expect(markup).toContain('GUID-COL1');
    expect(markup).toContain('TopicStatus="Open"');
    const viewpointEntry = [...entries.keys()].find(key => key.endsWith('/viewpoint.bcfv'));
    expect(viewpointEntry).toBeTruthy();
    const viewpoint = utf8.decode(entries.get(viewpointEntry!)!);
    expect(viewpoint).toContain('<Component IfcGuid="GUID-COL1"/>');
    expect(viewpoint).toContain('<PerspectiveCamera>');
    expect(() => buildIfcModelBcfZip({ model: record, inspections: [inspection], now: ts })).toThrow();
  });

  it('предупреждает о проблемах IFC и отклоняет IFCZIP', () => {    const empty = parseIfcText('ISO-10303-21;\nHEADER;\nFILE_SCHEMA((\'IFC4\'));\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;');
    expect(empty.elements).toHaveLength(0);
    expect(empty.warnings.some(warning => warning.includes('не найдено элементов'))).toBe(true);

    const broken = parseIfcText('not an ifc file; #1=IFCCOLUMN(x);');
    expect(broken.warnings.some(warning => warning.includes('ISO-10303-21'))).toBe(true);

    expect(() => parseIfcBytes('model.ifczip', new Uint8Array([0x50, 0x4B, 0x03, 0x04]))).toThrow(/IFCZIP/i);
    const fromBytes = parseIfcBytes('model.ifc', new TextEncoder().encode(buildSampleIfc()));
    expect(fromBytes.elements).toHaveLength(3);
  });

  it('сохраняет модели IFC в IndexedDB и включает их в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const { result } = importedModel();
    const record = createIfcModelRecord({ projectId: 'pr1', fileName: 'ЖК-Север.ifc', result, now: ts });
    const column = record.elements.find(element => element.ifcClass === 'IFCCOLUMN')!;
    const workItem = buildWorkItemFromIfcElement({ element: column, projectId: 'pr1', now: ts });
    const inspection = buildInspectionFromIfcElement({ element: column, projectId: 'pr1', now: ts });
    const updated = updateIfcElement(record, column.id, {
      linkedProjectElementId: 'pe-1',
      workItemId: workItem.id,
      inspectionIds: [inspection.id],
    });
    await ifcRepository.save(updated);
    const listed = await ifcRepository.list('pr1');
    expect(listed).toHaveLength(1);
    expect(listed[0].schema).toBe('IFC4');
    expect(listed[0].elements).toHaveLength(3);
    expect(listed[0].elements.find(element => element.id === column.id)?.workItemId).toBe(workItem.id);

    const restored = await readBackup(await createBackup(registry));
    expect(restored.ifcModels).toHaveLength(1);
    const restoredModel = restored.ifcModels[0];
    expect(restoredModel.name).toBe('ЖК-Север');
    expect(restoredModel.elements.find(element => element.ifcClass === 'IFCCOLUMN')?.inspectionIds).toEqual([inspection.id]);
    expect(restoredModel.elements.find(element => element.ifcClass === 'IFCCOLUMN')?.volumeM3).toBeCloseTo(1.44, 4);
    expect(restoredModel.warnings).toEqual(record.warnings);

    await ifcRepository.delete(record.id);
    expect(await ifcRepository.list('pr1')).toHaveLength(0);
  });
});
