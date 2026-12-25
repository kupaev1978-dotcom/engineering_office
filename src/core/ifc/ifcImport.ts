import type { ElementType } from '../projects/model';
import type { FieldInspectionRecord, WorkVolumeItem } from '../pto/model';
import type { IfcModelElement, IfcModelRecord } from './model';

export interface IfcImportedElement {
  globalId: string;
  ifcClass: string;
  name: string;
  description: string;
  objectType: string;
  tag: string;
  elementType: ElementType;
  storeyName: string;
  storeyElevationM: number | null;
  properties: Record<string, string>;
  volumeM3: number | null;
  areaM2: number | null;
  lengthM: number | null;
  weightKg: number | null;
  count: number | null;
  placement: { x: number; y: number; z: number } | null;
}

export interface IfcImportResult {
  schema: string;
  projectName: string;
  elements: IfcImportedElement[];
  warnings: string[];
  stats: {
    entityCount: number;
    elementCount: number;
    withQuantities: number;
    withProperties: number;
    storeys: number;
  };
}

const IFC_ELEMENT_CLASSES: Record<string, ElementType> = {
  IFCCOLUMN: 'column',
  IFCBEAM: 'beam',
  IFCMEMBER: 'beam',
  IFCSLAB: 'slab',
  IFCPLATE: 'slab',
  IFCROOF: 'slab',
  IFCWALL: 'wall',
  IFCWALLSTANDARDCASE: 'wall',
  IFCCURTAINWALL: 'wall',
  IFCFOOTING: 'foundation',
  IFCPILE: 'foundation',
  IFCSTAIR: 'stair',
  IFCSTAIRFLIGHT: 'stair',
  IFCRAMP: 'stair',
  IFCRAMPFLIGHT: 'stair',
  IFCBUILDINGELEMENTPROXY: 'other',
  IFCDOOR: 'other',
  IFCWINDOW: 'other',
  IFCFURNISHINGELEMENT: 'other',
};

interface StepEntity {
  type: string;
  rawArgs: string;
  args?: string[];
}

function stripStepCommentsAndStrings(text: string): string {
  let out = '';
  let inQuote = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuote) {
      out += ch;
      if (ch === "'") {
        if (text[i + 1] === "'") {
          out += "'";
          i += 1;
        } else {
          inQuote = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inQuote = true;
      out += ch;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) break;
      i = end + 1;
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

function splitStepStatements(text: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inQuote = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuote) {
      current += ch;
      if (ch === "'") {
        if (text[i + 1] === "'") {
          current += "'";
          i += 1;
        } else {
          inQuote = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inQuote = true;
      current += ch;
      continue;
    }
    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}

function splitStepArgs(raw: string): string[] {
  const args: string[] = [];
  let current = '';
  let depth = 0;
  let inQuote = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inQuote) {
      current += ch;
      if (ch === "'") {
        if (raw[i + 1] === "'") {
          current += "'";
          i += 1;
        } else {
          inQuote = false;
        }
      }
      continue;
    }
    if (ch === "'") {
      inQuote = true;
      current += ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      args.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim() || args.length > 0) args.push(current.trim());
  return args;
}

function decodeIfcEscapes(value: string): string {
  return value
    .replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_, hex: string) => {
      let out = '';
      for (let i = 0; i + 3 < hex.length; i += 4) {
        out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      }
      return out;
    })
    .replace(/\\X\\([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\S\\(.)/g, (_, ch: string) => String.fromCharCode(ch.charCodeAt(0) + 128));
}

function ifcString(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '$' || trimmed === '*') return '';
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return decodeIfcEscapes(trimmed.slice(1, -1).replace(/''/g, "'"));
  }
  const typed = /^[A-Za-z0-9_]+\s*\(([\s\S]*)\)$/.exec(trimmed);
  if (typed) return ifcString(typed[1]);
  if (trimmed === '.T.') return 'Да';
  if (trimmed === '.F.') return 'Нет';
  if (trimmed.startsWith('.') && trimmed.endsWith('.')) return trimmed.slice(1, -1);
  return trimmed;
}

function ifcNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^[-+]?\d+(?:\.\d+)?(?:[Ee][-+]?\d+)?$/.test(trimmed)) {
    const value = Number(trimmed);
    return Number.isFinite(value) ? value : null;
  }
  const typed = /^[A-Za-z0-9_]+\s*\(([\s\S]*)\)$/.exec(trimmed);
  if (typed) return ifcNumber(typed[1]);
  return null;
}

function ifcRef(raw: string): number | null {
  const match = /^#(\d+)$/.exec(raw.trim());
  return match ? Number(match[1]) : null;
}

function ifcRefList(raw: string): number[] {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return [];
  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];
  return splitStepArgs(inner).map(ifcRef).filter((id): id is number => id !== null);
}

function ifcArgValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '$' || trimmed === '*') return '';
  const numeric = ifcNumber(trimmed);
  if (numeric !== null) return String(Number(numeric.toFixed(6)));
  return ifcString(trimmed);
}

class StepFile {
  readonly entities = new Map<number, StepEntity>();
  readonly malformed: number;

  constructor(text: string) {
    const cleaned = stripStepCommentsAndStrings(text);
    let malformed = 0;
    for (const statement of splitStepStatements(cleaned)) {
      const match = /^#(\d+)\s*=\s*([A-Za-z0-9_]+)\s*\(([\s\S]*)\)$/.exec(statement);
      if (!match) {
        if (/^#[0-9]+\s*=/.test(statement)) malformed += 1;
        continue;
      }
      this.entities.set(Number(match[1]), { type: match[2].toUpperCase(), rawArgs: match[3] });
    }
    this.malformed = malformed;
  }

  args(id: number | null): string[] | null {
    if (id === null) return null;
    const entity = this.entities.get(id);
    if (!entity) return null;
    if (!entity.args) entity.args = splitStepArgs(entity.rawArgs);
    return entity.args;
  }

  byType(): Map<string, number[]> {
    const grouped = new Map<string, number[]>();
    for (const [id, entity] of this.entities) {
      const list = grouped.get(entity.type) ?? [];
      list.push(id);
      grouped.set(entity.type, list);
    }
    return grouped;
  }
}

function resolveIfcPlacement(step: StepFile, placementRef: number | null, visited: Set<number>, depth = 0): { x: number; y: number; z: number } | null {
  if (placementRef === null || depth > 16 || visited.has(placementRef)) return null;
  const placementEntity = step.entities.get(placementRef);
  if (!placementEntity || placementEntity.type !== 'IFCLOCALPLACEMENT') return null;
  const args = step.args(placementRef);
  if (!args) return null;
  const nextVisited = new Set(visited);
  nextVisited.add(placementRef);
  const parent = resolveIfcPlacement(step, ifcRef(args[0] ?? ''), nextVisited, depth + 1);
  const axisRef = ifcRef(args[1] ?? '');
  const axis = axisRef !== null ? step.entities.get(axisRef) : undefined;
  const axisArgs = axis?.type === 'IFCAXIS2PLACEMENT3D' ? step.args(axisRef) : null;
  const pointRef = axisArgs ? ifcRef(axisArgs[0] ?? '') : null;
  const point = pointRef !== null ? step.entities.get(pointRef) : undefined;
  const pointArgs = point?.type === 'IFCCARTESIANPOINT' ? step.args(pointRef) : null;
  let local = { x: 0, y: 0, z: 0 };
  if (pointArgs) {
    const coordsRaw = pointArgs[0]?.trim() ?? '';
    if (coordsRaw.startsWith('(') && coordsRaw.endsWith(')')) {
      const coords = splitStepArgs(coordsRaw.slice(1, -1)).map(ifcNumber).filter((value): value is number => value !== null);
      local = { x: coords[0] ?? 0, y: coords[1] ?? 0, z: coords[2] ?? 0 };
    }
  }
  if (!parent) return local;
  return { x: parent.x + local.x, y: parent.y + local.y, z: parent.z + local.z };
}

interface QuantityAccumulator {
  volume: number | null;
  volumeNet: boolean;
  area: number | null;
  areaNet: boolean;
  length: number | null;
  weight: number | null;
  count: number | null;
}

function isNetQuantity(name: string): boolean {
  return /net|чист/i.test(name);
}

function applyQuantity(acc: QuantityAccumulator, kind: string, name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) return;
  if (kind === 'VOLUME') {
    if (acc.volume === null || (isNetQuantity(name) && !acc.volumeNet)) {
      acc.volume = value;
      acc.volumeNet = isNetQuantity(name);
    }
  } else if (kind === 'AREA') {
    if (acc.area === null || (isNetQuantity(name) && !acc.areaNet)) {
      acc.area = value;
      acc.areaNet = isNetQuantity(name);
    }
  } else if (kind === 'LENGTH') {
    if (acc.length === null) acc.length = value;
  } else if (kind === 'WEIGHT') {
    if (acc.weight === null) acc.weight = value;
  } else if (kind === 'COUNT') {
    if (acc.count === null) acc.count = value;
  }
}

/** Разбирает текст IFC (ISO 10303-21 / STEP): пространственная структура, элементы, объёмы и свойства. */
export function parseIfcText(text: string): IfcImportResult {
  const warnings: string[] = [];
  if (!text.includes('ISO-10303-21')) {
    warnings.push('В файле нет заголовка ISO-10303-21 — файл может быть не в формате IFC STEP.');
  }
  const schemaMatch = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(text);
  const schema = schemaMatch ? schemaMatch[1].trim().toUpperCase() : 'IFC';
  if (schemaMatch && !['IFC2X3', 'IFC4', 'IFC4X3', 'IFC4X3_ADD2'].includes(schema)) {
    warnings.push(`Схема ${schema} не проверена: поддержаны IFC2x3, IFC4 и IFC4X3.`);
  }
  const step = new StepFile(text);
  if (step.malformed > 0) warnings.push(`Пропущено некорректных строк IFC: ${step.malformed}.`);
  const grouped = step.byType();

  let projectName = '';
  for (const id of grouped.get('IFCPROJECT') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    projectName = ifcString(args[2] ?? '') || ifcString(args[5] ?? '');
    if (projectName) break;
  }

  interface StoreyInfo {
    id: number;
    name: string;
    elevationM: number | null;
  }
  const storeys = new Map<number, StoreyInfo>();
  for (const id of grouped.get('IFCBUILDINGSTOREY') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    const name = ifcString(args[2] ?? '') || ifcString(args[7] ?? '') || `Уровень #${id}`;
    const elevation = ifcNumber(args[9] ?? '');
    const placement = resolveIfcPlacement(step, ifcRef(args[5] ?? ''), new Set());
    const elevationM = elevation !== null ? elevation : (placement ? placement.z : null);
    storeys.set(id, { id, name, elevationM });
  }

  const elementStorey = new Map<number, number>();
  for (const id of grouped.get('IFCRELCONTAINEDINSPATIALSTRUCTURE') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    const related = ifcRefList(args[4] ?? '');
    const structure = ifcRef(args[5] ?? '');
    if (structure === null) continue;
    for (const elementRef of related) elementStorey.set(elementRef, structure);
  }

  const singleProperties = new Map<number, { name: string; value: string }>();
  for (const id of grouped.get('IFCPROPERTYSINGLEVALUE') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    const name = ifcString(args[0] ?? '');
    const value = ifcArgValue(args[2] ?? '');
    if (name) singleProperties.set(id, { name, value });
  }
  const propertySets = new Map<number, { name: string; props: number[] }>();
  for (const id of grouped.get('IFCPROPERTYSET') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    propertySets.set(id, { name: ifcString(args[2] ?? '') || 'Свойства', props: ifcRefList(args[4] ?? '') });
  }
  const qtyEntries = new Map<number, { kind: string; name: string; value: number }>();
  for (const [className, kind] of [
    ['IFCQUANTITYVOLUME', 'VOLUME'],
    ['IFCQUANTITYAREA', 'AREA'],
    ['IFCQUANTITYLENGTH', 'LENGTH'],
    ['IFCQUANTITYWEIGHT', 'WEIGHT'],
    ['IFCQUANTITYCOUNT', 'COUNT'],
  ] as const) {
    for (const id of grouped.get(className) ?? []) {
      const args = step.args(id);
      if (!args) continue;
      const value = ifcNumber(args[2] ?? '');
      if (value === null) continue;
      qtyEntries.set(id, { kind, name: ifcString(args[0] ?? '') || className, value });
    }
  }
  const quantitySets = new Map<number, { name: string; quantities: number[] }>();
  for (const id of grouped.get('IFCELEMENTQUANTITY') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    quantitySets.set(id, { name: ifcString(args[2] ?? '') || 'Объёмы', quantities: ifcRefList(args[5] ?? '') });
  }

  const elementProps = new Map<number, Record<string, string>>();
  const elementQuantities = new Map<number, QuantityAccumulator>();
  for (const id of grouped.get('IFCRELDEFINESBYPROPERTIES') ?? []) {
    const args = step.args(id);
    if (!args) continue;
    const related = ifcRefList(args[4] ?? '');
    const definition = ifcRef(args[5] ?? '');
    if (definition === null) continue;
    const pset = propertySets.get(definition);
    if (pset) {
      for (const elementRef of related) {
        const bucket = elementProps.get(elementRef) ?? {};
        for (const propId of pset.props) {
          const prop = singleProperties.get(propId);
          if (prop) bucket[`${pset.name} · ${prop.name}`] = prop.value;
        }
        elementProps.set(elementRef, bucket);
      }
      continue;
    }
    const qto = quantitySets.get(definition);
    if (qto) {
      for (const elementRef of related) {
        const acc = elementQuantities.get(elementRef) ?? { volume: null, volumeNet: false, area: null, areaNet: false, length: null, weight: null, count: null };
        for (const qtyId of qto.quantities) {
          const entry = qtyEntries.get(qtyId);
          if (entry) applyQuantity(acc, entry.kind, entry.name, entry.value);
        }
        elementQuantities.set(elementRef, acc);
      }
    }
  }

  const elements: IfcImportedElement[] = [];
  let withoutQuantities = 0;
  for (const [id, entity] of step.entities) {
    const elementType = IFC_ELEMENT_CLASSES[entity.type];
    if (!elementType) continue;
    const args = step.args(id);
    if (!args) continue;
    const globalId = ifcString(args[0] ?? '');
    const ifcClass = entity.type;
    const name = ifcString(args[2] ?? '') || `${ifcClass} #${id}`;
    const description = ifcString(args[3] ?? '');
    const objectType = ifcString(args[4] ?? '');
    const tag = ifcString(args[7] ?? '');
    const storeyRef = elementStorey.get(id);
    const storey = storeyRef !== undefined ? storeys.get(storeyRef) : undefined;
    const placement = resolveIfcPlacement(step, ifcRef(args[5] ?? ''), new Set());
    const properties = elementProps.get(id) ?? {};
    const quantities = elementQuantities.get(id);
    const volumeM3 = quantities?.volume ?? null;
    const areaM2 = quantities?.area ?? null;
    const lengthM = quantities?.length ?? null;
    const weightKg = quantities?.weight ?? null;
    const count = quantities?.count ?? null;
    if (volumeM3 === null && areaM2 === null && lengthM === null && weightKg === null && count === null) {
      withoutQuantities += 1;
    }
    elements.push({
      globalId,
      ifcClass,
      name,
      description,
      objectType,
      tag,
      elementType,
      storeyName: storey?.name ?? '',
      storeyElevationM: storey?.elevationM ?? null,
      properties,
      volumeM3,
      areaM2,
      lengthM,
      weightKg,
      count,
      placement,
    });
  }

  if (elements.length === 0) {
    warnings.push('В IFC-файле не найдено элементов конструкций (колонны, балки, плиты, стены, фундаменты, лестницы).');
  }
  if (withoutQuantities > 0) {
    warnings.push(`Элементов без объёмов/количеств: ${withoutQuantities}. Добавьте IfcElementQuantity (NetVolume/NetArea) в IFC для расчёта ВОР.`);
  }
  if (storeys.size === 0 && elements.length > 0) {
    warnings.push('В IFC не найдено этажей (IfcBuildingStorey) — привязка элементов к этажам не выполнена.');
  }
  if (step.malformed > 0) {
    warnings.push(`Разбор IFC выполнен с пропусками: ${step.malformed} строк не распознаны.`);
  }

  return {
    schema,
    projectName,
    elements,
    warnings,
    stats: {
      entityCount: step.entities.size,
      elementCount: elements.length,
      withQuantities: elements.filter(item => item.volumeM3 !== null || item.areaM2 !== null || item.lengthM !== null || item.weightKg !== null || item.count !== null).length,
      withProperties: elements.filter(item => Object.keys(item.properties).length > 0).length,
      storeys: storeys.size,
    },
  };
}

export function parseIfcBytes(fileName: string, bytes: Uint8Array): IfcImportResult {
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4B) {
    throw new Error('Файл IFCZIP (ZIP-архив) не поддерживается — распакуйте архив и загрузите файл .ifc.');
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  const result = parseIfcText(text);
  if (!result.projectName) result.projectName = fileName.replace(/\.[^.]+$/, '');
  return result;
}

export function createIfcModelRecord(args: {
  projectId: string;
  fileName: string;
  name?: string;
  result: IfcImportResult;
  now?: string;
}): IfcModelRecord {
  const now = args.now ?? new Date().toISOString();
  const fallbackName = args.fileName.replace(/\.[^.]+$/, '').trim() || 'Модель IFC';
  const name = args.name?.trim() || fallbackName;
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    name,
    fileName: args.fileName,
    schema: args.result.schema,
    importedAt: now,
    updatedAt: now,
    revision: 1,
    warnings: [...args.result.warnings],
    elements: args.result.elements.map(element => ({
      ...element,
      id: globalThis.crypto.randomUUID(),
      properties: { ...element.properties },
      linkedProjectElementId: null,
      workItemId: null,
      inspectionIds: [],
    })),
  };
}

export interface IfcModelSummary {
  elementsTotal: number;
  elementsWithQuantities: number;
  elementsWithProperties: number;
  elementsWithPlacement: number;
  linkedProjectElements: number;
  linkedWorkItems: number;
  linkedInspections: number;
  totalVolumeM3: number;
  totalAreaM2: number;
  storeys: string[];
  byType: Record<ElementType, number>;
}

export function summarizeIfcModel(model: IfcModelRecord | null | undefined): IfcModelSummary {
  const byType: Record<ElementType, number> = { column: 0, beam: 0, slab: 0, wall: 0, foundation: 0, stair: 0, other: 0 };
  const storeys = new Set<string>();
  const summary: IfcModelSummary = {
    elementsTotal: 0,
    elementsWithQuantities: 0,
    elementsWithProperties: 0,
    elementsWithPlacement: 0,
    linkedProjectElements: 0,
    linkedWorkItems: 0,
    linkedInspections: 0,
    totalVolumeM3: 0,
    totalAreaM2: 0,
    storeys: [],
    byType,
  };
  if (!model) return summary;
  for (const element of model.elements) {
    summary.elementsTotal += 1;
    byType[element.elementType] += 1;
    if (element.volumeM3 !== null || element.areaM2 !== null || element.lengthM !== null || element.weightKg !== null || element.count !== null) {
      summary.elementsWithQuantities += 1;
    }
    if (Object.keys(element.properties).length > 0) summary.elementsWithProperties += 1;
    if (element.placement) summary.elementsWithPlacement += 1;
    if (element.linkedProjectElementId) summary.linkedProjectElements += 1;
    if (element.workItemId) summary.linkedWorkItems += 1;
    summary.linkedInspections += element.inspectionIds.length;
    if (element.volumeM3 !== null) summary.totalVolumeM3 += element.volumeM3;
    if (element.areaM2 !== null) summary.totalAreaM2 += element.areaM2;
    if (element.storeyName) storeys.add(element.storeyName);
  }
  summary.totalVolumeM3 = Number(summary.totalVolumeM3.toFixed(4));
  summary.totalAreaM2 = Number(summary.totalAreaM2.toFixed(4));
  summary.storeys = [...storeys];
  return summary;
}

export function filterIfcModelElements(
  model: IfcModelRecord,
  filters: { query?: string; elementType?: ElementType | 'all'; storeyName?: string | 'all'; onlyQuantities?: boolean },
): IfcModelElement[] {
  const query = (filters.query ?? '').trim().toLowerCase();
  return model.elements.filter(element => {
    if (filters.elementType && filters.elementType !== 'all' && element.elementType !== filters.elementType) return false;
    if (filters.storeyName && filters.storeyName !== 'all' && element.storeyName !== filters.storeyName) return false;
    if (filters.onlyQuantities && element.volumeM3 === null && element.areaM2 === null && element.lengthM === null && element.count === null) return false;
    if (!query) return true;
    const haystack = [
      element.name,
      element.globalId,
      element.ifcClass,
      element.tag,
      element.objectType,
      element.storeyName,
      element.description,
      ...Object.entries(element.properties).map(([key, value]) => `${key} ${value}`),
    ].join(' ').toLowerCase();
    return haystack.includes(query);
  });
}

export function updateIfcElement(
  model: IfcModelRecord,
  elementId: string,
  patch: Partial<Pick<IfcModelElement, 'linkedProjectElementId' | 'workItemId' | 'inspectionIds'>>,
): IfcModelRecord {
  let changed = false;
  const elements = model.elements.map(element => {
    if (element.id !== elementId) return element;
    changed = true;
    return {
      ...element,
      linkedProjectElementId: patch.linkedProjectElementId !== undefined ? patch.linkedProjectElementId : element.linkedProjectElementId,
      workItemId: patch.workItemId !== undefined ? patch.workItemId : element.workItemId,
      inspectionIds: patch.inspectionIds !== undefined ? [...new Set(patch.inspectionIds)] : element.inspectionIds,
    };
  });
  return changed ? { ...model, elements } : model;
}

export function toggleIfcElementInspection(model: IfcModelRecord, elementId: string, inspectionId: string): IfcModelRecord {
  const element = model.elements.find(item => item.id === elementId);
  if (!element) return model;
  const ids = element.inspectionIds.includes(inspectionId)
    ? element.inspectionIds.filter(id => id !== inspectionId)
    : [...element.inspectionIds, inspectionId];
  return updateIfcElement(model, elementId, { inspectionIds: ids });
}

/** Подбирает единицу и объём для позиции ВОР по данным элемента IFC. */
export function ifcElementWorkQuantity(element: Pick<IfcModelElement, 'volumeM3' | 'areaM2' | 'lengthM' | 'count'>): {
  unitLabel: WorkVolumeItem['unitLabel'];
  quantity: number;
} {
  if (element.volumeM3 !== null && element.volumeM3 > 0) return { unitLabel: 'м³', quantity: element.volumeM3 };
  if (element.areaM2 !== null && element.areaM2 > 0) return { unitLabel: 'м²', quantity: element.areaM2 };
  if (element.lengthM !== null && element.lengthM > 0) return { unitLabel: 'м', quantity: element.lengthM };
  return { unitLabel: 'шт', quantity: element.count !== null && element.count > 0 ? element.count : 1 };
}

/** Создаёт черновик позиции ВОР по элементу IFC (объём — из IfcElementQuantity). */
export function buildWorkItemFromIfcElement(args: {
  element: IfcModelElement;
  projectId: string;
  now?: string;
}): WorkVolumeItem {
  const now = args.now ?? new Date().toISOString();
  const { element } = args;
  const quantity = ifcElementWorkQuantity(element);
  const safeCode = (element.tag || element.globalId || element.id).replace(/[^\p{L}\p{N}-]+/gu, '_').slice(0, 40);
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    elementId: element.linkedProjectElementId ?? null,
    code: `IFC-${safeCode}`,
    name: element.name.trim() || `${element.ifcClass} ${element.tag}`.trim(),
    unitLabel: quantity.unitLabel,
    plannedQuantity: Number(quantity.quantity.toFixed(4)),
    completedQuantity: 0,
    normativeMaterialQty: 0,
    actualMaterialQty: 0,
    unitRateCost: null,
    sourceSolidId: null,
    sourceSolidRevision: null,
    note: `Импорт IFC: ${element.ifcClass} ${element.globalId}${element.storeyName ? `, ${element.storeyName}` : ''}`,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

/** Создаёт черновик замечания журнала по элементу IFC. */
export function buildInspectionFromIfcElement(args: {
  element: IfcModelElement;
  projectId: string;
  title?: string;
  description?: string;
  responsible?: string;
  dueDate?: string | null;
  now?: string;
}): FieldInspectionRecord {
  const now = args.now ?? new Date().toISOString();
  const { element } = args;
  const title = args.title?.trim() || `${element.name}: замечание по модели IFC`;
  const location = [element.storeyName, element.name].filter(Boolean).join(' · ') || element.ifcClass;
  const description = args.description?.trim()
    || `Замечание по элементу IFC ${element.ifcClass} ${element.globalId}${element.tag ? ` (марка ${element.tag})` : ''}.`;
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    elementId: element.linkedProjectElementId ?? null,
    kind: 'defect',
    title,
    locationAxis: location,
    description,
    normativeRef: '',
    responsible: args.responsible?.trim() ?? '',
    dueDate: args.dueDate?.trim() || null,
    status: 'open',
    attachmentIds: [],
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}
