import { PLATFORM_ID, PLATFORM_VERSION } from '../../core/identity';
import { EMPTY_PROJECT_REGISTRY, type ProjectRegistry } from '../../core/projects/model';
import { validateBuilding, validateElement, validateLevel, validateObject, validateProject } from '../../core/projects/validation';
import { createZip, readZip, utf8 } from './zip';
import { DATABASE_SCHEMA_VERSION, database } from '../database/database';
import type { CalculationRevision, CalculationTask } from '../../core/calculations/model';
import type { NormDocument, NormativeProfile } from '../../core/norms/model';
import type { GeometryModel, GeometryRevision } from '../../core/geometry/model';
import { calculateGeometry, validateGeometryKind } from '../../core/geometry/operations';
import type { Drawing2D, DrawingRevision } from '../../core/geometry/editor/model';
import { validateDrawingEntities } from '../../core/geometry/editor/operations';
import type { SectionModel, SectionRevision } from '../../core/geometry/sections/model';
import { calculateSectionMetrics, sectionMetricsMatch } from '../../core/geometry/sections/operations';
import type { MaterialDefinition, SolidModel, SolidRevision } from '../../core/geometry/solids/model';
import { validateSolidModel } from '../../core/geometry/solids/operations';
import type { LoadAction, LoadActionRevision, LoadCase, LoadCaseRevision } from '../../core/loads/model';
import { validateLoadAction, validateLoadCase } from '../../core/loads/operations';
import type { LoadCombination, LoadCombinationRevision } from '../../core/loads/combinationModel';
import { validateLoadCombination } from '../../core/loads/combinationOperations';
import type { StructuralModel, StructuralModelRevision } from '../../core/structural/model';
import { validateStructuralModel } from '../../core/structural/operations';
import type { StructuralLoadAssignment, StructuralLoadAssignmentRevision } from '../../core/structural/loadAssignments';
import { validateStructuralLoadAssignment } from '../../core/structural/loadAssignments';
import type { DrawingOverlayMarkup, FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkScheduleTask, WorkVolumeItem } from '../../core/pto/model';
import { validateFieldInspection, validateWorkVolumeItem, validateWorkScheduleTask, validateWeldingLogEntry, validateDrawingOverlayMarkup } from '../../core/pto/operations';
import { validateConcretePourLog, type ConcretePourLog } from '../../core/pto/concreteMaturity';
import { validateGeodeticMeasurement, type GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import { validateMaterialBatch, validateWorkAcceptance, type MaterialBatchRecord, type WorkAcceptanceEntry } from '../../core/pto/workLogs';
import { validateExecutiveAct, type ExecutiveActRecord, type ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { CustomTtkTemplate, KokkInspectionRecord } from '../../core/pto/ttkKokk';
import { validateKokkInspection } from '../../core/pto/ttkKokk';
import { validatePprDocument, type PprDocumentRecord } from '../../core/pto/ppr';
import { validateIdTransferRecord, type IdTransferRecord } from '../../core/pto/idTransfer';
import { validateConstructionNotice, type ConstructionNoticeRecord } from '../../core/pto/notices';
import { validateTestReport, type TestReportRecord } from '../../core/pto/testReports';
import { validateInstallLogEntry, type InstallLogEntry } from '../../core/pto/installLog';
import { validatePrescription, validateSupervisionEntry, type PrescriptionRecord, type SupervisionEntry } from '../../core/pto/authorSupervision';
import type { IfcModelRecord } from '../../core/ifc/model';
import { base64ToBytes, bytesToBase64 } from '../media/imageCompression';

const BACKUP_FORMAT = 'engineering-office-pro-backup';
const BACKUP_VERSION = 1;
interface BackupFileRecord { path: string; size: number; sha256: string; }
interface BackupManifest {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  platform: string;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  files: BackupFileRecord[];
}

async function sha256(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Для проверки резервной копии требуется безопасный контекст HTTPS.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes.slice().buffer);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

export async function createBackup(registry: ProjectRegistry): Promise<Blob> {
  validateRegistry(registry);
  const [calculations, calculationRevisions, normDocuments, normProfiles, geometryModels, geometryRevisions, drawings2D, drawingRevisions, sectionModels, sectionRevisions, materials, solidModels, solidRevisions, loadCases, loadActions, loadCaseRevisions, loadActionRevisions, loadCombinations, loadCombinationRevisions, structuralModels, structuralModelRevisions, structuralLoadAssignments, structuralLoadAssignmentRevisions, ptoWorkItems, fieldInspections, fieldAttachments, concretePourLogs, workAcceptances, materialBatches, geodeticMeasurements, executiveActs, projectParticipants, ptoScheduleItems, weldingLogs, drawingMarkups, ttkTemplates, kokkInspections, pprDocuments] = await Promise.all([database.calculations.toArray(), database.calculationRevisions.toArray(), database.normDocuments.toArray(), database.normProfiles.toArray(), database.geometryModels.toArray(), database.geometryRevisions.toArray(), database.drawings2D.toArray(), database.drawingRevisions.toArray(), database.sectionModels.toArray(), database.sectionRevisions.toArray(), database.materials.toArray(), database.solidModels.toArray(), database.solidRevisions.toArray(), database.loadCases.toArray(), database.loadActions.toArray(), database.loadCaseRevisions.toArray(), database.loadActionRevisions.toArray(), database.loadCombinations.toArray(), database.loadCombinationRevisions.toArray(), database.structuralModels.toArray(), database.structuralModelRevisions.toArray(), database.structuralLoadAssignments.toArray(), database.structuralLoadAssignmentRevisions.toArray(), database.ptoWorkItems.toArray(), database.fieldInspections.toArray(), database.fieldAttachments.toArray(), database.concretePourLogs.toArray(), database.workAcceptances.toArray(), database.materialBatches.toArray(), database.geodeticMeasurements.toArray(), database.executiveActs.toArray(), database.projectParticipants.toArray(), database.ptoScheduleItems.toArray(), database.weldingLogs.toArray(), database.drawingMarkups.toArray(), database.ttkTemplates.toArray(), database.kokkInspections.toArray(), database.pprDocuments.toArray()]);
  const idTransferActs = await database.idTransferActs.toArray();
  const constructionNotices = await database.constructionNotices.toArray();
  const testReports = await database.testReports.toArray();
  const installLogs = await database.installLogs.toArray();
  const supervisionEntries = await database.supervisionEntries.toArray();
  const prescriptions = await database.prescriptions.toArray();
  const ifcModels = await database.ifcModels.toArray();
  const attachmentMeta = fieldAttachments.map(({ dataBase64: _ignored, ...rest }) => rest);
  const attachmentZipEntries: Array<{ path: string; data: Uint8Array }> = [];
  const manifestFiles: BackupFileRecord[] = [];
  let totalBytes = 0;

  for (const att of fieldAttachments) {
    const bytes = base64ToBytes(att.dataBase64);
    const path = `attachments/${att.id}`;
    totalBytes += bytes.length;
    attachmentZipEntries.push({ path, data: bytes });
    manifestFiles.push({ path, size: bytes.length, sha256: await sha256(bytes) });
  }

  const data = utf8.encode(JSON.stringify({ registry, calculations, calculationRevisions, normDocuments, normProfiles, geometryModels, geometryRevisions, drawings2D, drawingRevisions, sectionModels, sectionRevisions, materials, solidModels, solidRevisions, loadCases, loadActions, loadCaseRevisions, loadActionRevisions, loadCombinations, loadCombinationRevisions, structuralModels, structuralModelRevisions, structuralLoadAssignments, structuralLoadAssignmentRevisions, ptoWorkItems, fieldInspections, fieldAttachments: attachmentMeta, concretePourLogs, workAcceptances, materialBatches, geodeticMeasurements, executiveActs, projectParticipants, ptoScheduleItems, weldingLogs, drawingMarkups, ttkTemplates, kokkInspections, pprDocuments, idTransferActs, constructionNotices, testReports, installLogs, supervisionEntries, prescriptions, ifcModels }, null, 2));
  totalBytes += data.length;
  if (totalBytes > 100 * 1024 * 1024) throw new Error('Реестр и вложения превышают допустимый размер резервной копии 100 МБ.');
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT, formatVersion: BACKUP_VERSION, platform: PLATFORM_ID,
    appVersion: PLATFORM_VERSION, schemaVersion: DATABASE_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    files: [{ path: 'data/registry.json', size: data.length, sha256: await sha256(data) }, ...manifestFiles],
  };
  const archive = createZip([
    { path: 'manifest.json', data: utf8.encode(JSON.stringify(manifest, null, 2)) },
    { path: 'data/registry.json', data },
    ...attachmentZipEntries,
  ]);
  return new Blob([archive], { type: 'application/zip' });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(record: Record<string, unknown>, key: string, context: string, allowEmpty = true): string {
  const value = record[key];
  if (typeof value !== 'string' || (!allowEmpty && !value.trim())) throw new Error(`Поле «${key}» в записи ${context} имеет неверный формат.`);
  return value;
}
function requireAudit(record: Record<string, unknown>, context: string) {
  requireString(record, 'id', context, false);
  for (const key of ['createdAt', 'updatedAt']) {
    const value = requireString(record, key, context, false);
    if (!Number.isFinite(Date.parse(value))) throw new Error(`Некорректная дата «${key}» в записи ${context}.`);
  }
}
function validateRegistry(value: unknown): ProjectRegistry {
  if (!isRecord(value)) throw new Error('В резервной копии отсутствует реестр проектов.');
  const keys = ['projects', 'objects', 'buildings', 'levels', 'elements'] as const;
  for (const key of keys) if (!Array.isArray(value[key])) throw new Error(`В резервной копии отсутствует корректный список «${key}».`);
  const registry = value as unknown as ProjectRegistry;
  const errors: string[] = [];
  const seen = new Set<string>();
  const registerId = (id: string, table: string) => {
    const compound = `${table}:${id}`;
    if (seen.has(compound)) throw new Error(`Повторяется идентификатор ${id} в таблице ${table}.`);
    seen.add(compound);
  };
  for (const item of registry.projects) {
    if (!isRecord(item)) throw new Error('Обнаружена некорректная запись проекта.');
    requireAudit(item, 'проекта'); registerId(requireString(item, 'id', 'проекта', false), 'projects');
    requireString(item, 'code', 'проекта'); requireString(item, 'name', 'проекта', false); requireString(item, 'description', 'проекта');
    if (!['active', 'archived'].includes(String(item.status)) || item.defaultUnitSystem !== 'metric') throw new Error('У проекта обнаружены неподдерживаемые параметры статуса или единиц.');
    errors.push(...validateProject({ code: item.code as string, name: item.name as string, description: item.description as string, status: item.status as 'active' | 'archived' }, registry, item.id as string).errors);
  }
  for (const item of registry.objects) {
    if (!isRecord(item)) throw new Error('Обнаружена некорректная запись объекта.');
    requireAudit(item, 'объекта'); registerId(requireString(item, 'id', 'объекта', false), 'objects');
    requireString(item, 'projectId', 'объекта', false); requireString(item, 'name', 'объекта', false); requireString(item, 'address', 'объекта'); requireString(item, 'description', 'объекта');
    if (!['active', 'archived'].includes(String(item.status))) throw new Error('У объекта обнаружен неподдерживаемый статус.');
    errors.push(...validateObject({ projectId: item.projectId as string, name: item.name as string, address: item.address as string, description: item.description as string, status: item.status as 'active' | 'archived' }, registry, item.id as string).errors);
  }
  for (const item of registry.buildings) {
    if (!isRecord(item)) throw new Error('Обнаружена некорректная запись здания.');
    requireAudit(item, 'здания'); registerId(requireString(item, 'id', 'здания', false), 'buildings');
    requireString(item, 'projectId', 'здания', false); requireString(item, 'objectId', 'здания', false); requireString(item, 'name', 'здания', false); requireString(item, 'purpose', 'здания');
    errors.push(...validateBuilding({ projectId: item.projectId as string, objectId: item.objectId as string, name: item.name as string, purpose: item.purpose as string }, registry, item.id as string).errors);
  }
  for (const item of registry.levels) {
    if (!isRecord(item)) throw new Error('Обнаружена некорректная запись уровня.');
    requireAudit(item, 'уровня'); registerId(requireString(item, 'id', 'уровня', false), 'levels');
    requireString(item, 'projectId', 'уровня', false); requireString(item, 'buildingId', 'уровня', false); requireString(item, 'name', 'уровня', false);
    if (!(item.elevationMm === null || (typeof item.elevationMm === 'number' && Number.isFinite(item.elevationMm))) || typeof item.order !== 'number') throw new Error('Отметка или порядок уровня имеют неверный формат.');
    errors.push(...validateLevel({ projectId: item.projectId as string, buildingId: item.buildingId as string, name: item.name as string, elevationMm: item.elevationMm as number | null, order: item.order }, registry, item.id as string).errors);
  }
  const elementTypes = ['column', 'beam', 'slab', 'wall', 'foundation', 'stair', 'other'];
  for (const item of registry.elements) {
    if (!isRecord(item)) throw new Error('Обнаружена некорректная запись конструктивного элемента.');
    requireAudit(item, 'конструктивного элемента'); registerId(requireString(item, 'id', 'элемента', false), 'elements');
    requireString(item, 'projectId', 'элемента', false); requireString(item, 'code', 'элемента', false); requireString(item, 'name', 'элемента', false);
    if (!(item.buildingId === null || typeof item.buildingId === 'string') || !(item.levelId === null || typeof item.levelId === 'string') || !elementTypes.includes(String(item.elementType)) || item.source !== 'manual' || !Number.isInteger(item.revision) || (item.revision as number) < 1) throw new Error('У конструктивного элемента обнаружены неподдерживаемые параметры.');
    errors.push(...validateElement({ projectId: item.projectId as string, buildingId: item.buildingId as string | null, levelId: item.levelId as string | null, code: item.code as string, name: item.name as string, elementType: item.elementType as ProjectRegistry['elements'][number]['elementType'] }, registry, item.id as string).errors);
  }
  if (errors.length) throw new Error(`Резервная копия содержит несогласованные данные: ${errors.slice(0, 5).join(' ')}`);
  return registry;
}

export async function readBackup(file: Blob): Promise<{ registry: ProjectRegistry; calculations: CalculationTask[]; calculationRevisions: CalculationRevision[]; normDocuments: NormDocument[]; normProfiles: NormativeProfile[]; geometryModels: GeometryModel[]; geometryRevisions: GeometryRevision[]; drawings2D: Drawing2D[]; drawingRevisions: DrawingRevision[]; sectionModels: SectionModel[]; sectionRevisions: SectionRevision[]; materials: MaterialDefinition[]; solidModels: SolidModel[]; solidRevisions: SolidRevision[]; loadCases: LoadCase[]; loadActions: LoadAction[]; loadCaseRevisions: LoadCaseRevision[]; loadActionRevisions: LoadActionRevision[]; loadCombinations: LoadCombination[]; loadCombinationRevisions: LoadCombinationRevision[]; structuralModels: StructuralModel[]; structuralModelRevisions: StructuralModelRevision[]; structuralLoadAssignments: StructuralLoadAssignment[]; structuralLoadAssignmentRevisions: StructuralLoadAssignmentRevision[]; ptoWorkItems: WorkVolumeItem[]; fieldInspections: FieldInspectionRecord[]; fieldAttachments: FieldAttachment[]; concretePourLogs: ConcretePourLog[]; workAcceptances: WorkAcceptanceEntry[]; materialBatches: MaterialBatchRecord[]; geodeticMeasurements: GeodeticMeasurement[]; executiveActs: ExecutiveActRecord[]; projectParticipants: ProjectParticipantsTemplate[]; ptoScheduleItems: WorkScheduleTask[]; weldingLogs: WeldingLogEntry[]; drawingMarkups: DrawingOverlayMarkup[]; ttkTemplates: CustomTtkTemplate[]; kokkInspections: KokkInspectionRecord[]; pprDocuments: PprDocumentRecord[]; idTransferActs: IdTransferRecord[]; constructionNotices: ConstructionNoticeRecord[]; testReports: TestReportRecord[]; installLogs: InstallLogEntry[]; supervisionEntries: SupervisionEntry[]; prescriptions: PrescriptionRecord[]; ifcModels: IfcModelRecord[]; createdAt: string }> {
  if (file.size > 100 * 1024 * 1024) throw new Error('Размер резервной копии превышает допустимые 100 МБ.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = readZip(bytes);
  const manifestBytes = entries.get('manifest.json');
  if (!manifestBytes) throw new Error('В архиве отсутствует манифест резервной копии.');
  let manifest: BackupManifest;
  try { manifest = JSON.parse(utf8.decode(manifestBytes)) as BackupManifest; }
  catch { throw new Error('Манифест резервной копии повреждён.'); }
  if (manifest.format !== BACKUP_FORMAT || manifest.formatVersion !== BACKUP_VERSION || manifest.platform !== PLATFORM_ID) throw new Error('Формат резервной копии не поддерживается этим приложением.');
  if (!Number.isInteger(manifest.schemaVersion) || manifest.schemaVersion < 1 || manifest.schemaVersion > DATABASE_SCHEMA_VERSION || !Number.isFinite(Date.parse(manifest.createdAt))) throw new Error('Версия схемы или дата создания резервной копии не поддерживается.');
  if (!Array.isArray(manifest.files) || manifest.files.length === 0 || manifest.files[0].path !== 'data/registry.json' || entries.size !== manifest.files.length + 1) throw new Error('Состав резервной копии не соответствует ожидаемому формату.');
  const manifestPaths = new Set<string>();
  for (const record of manifest.files) {
    if (!record || typeof record.path !== 'string' || manifestPaths.has(record.path)) throw new Error('В манифесте обнаружены повторяющиеся или некорректные пути.');
    manifestPaths.add(record.path);
    const entryBytes = entries.get(record.path);
    if (!entryBytes || entryBytes.length !== record.size || await sha256(entryBytes) !== record.sha256) throw new Error('Проверка целостности данных не пройдена.');
  }
  const data = entries.get('data/registry.json')!;
  let payload: unknown;
  try { payload = JSON.parse(utf8.decode(data)); }
  catch { throw new Error('Файл данных резервной копии содержит некорректный JSON.'); }
  if (!isRecord(payload) || !('registry' in payload)) throw new Error('Структура файла данных не распознана.');
  const arrayOrEmpty = <T,>(key: string): T[] => { const candidate = payload[key]; if (candidate === undefined) return []; if (!Array.isArray(candidate)) throw new Error(`Некорректный список «${key}» в резервной копии.`); return candidate as T[]; };
  const calculations = arrayOrEmpty<CalculationTask>('calculations');
  const calculationRevisions = arrayOrEmpty<CalculationRevision>('calculationRevisions');
  const normDocuments = arrayOrEmpty<NormDocument>('normDocuments');
  const normProfiles = arrayOrEmpty<NormativeProfile>('normProfiles');
  const geometryModels = arrayOrEmpty<GeometryModel>('geometryModels');
  const geometryRevisions = arrayOrEmpty<GeometryRevision>('geometryRevisions');
  const drawings2D = arrayOrEmpty<Drawing2D>('drawings2D');
  const drawingRevisions = arrayOrEmpty<DrawingRevision>('drawingRevisions');
  const sectionModels = arrayOrEmpty<SectionModel>('sectionModels');
  const sectionRevisions = arrayOrEmpty<SectionRevision>('sectionRevisions');
  const materials = arrayOrEmpty<MaterialDefinition>('materials');
  const solidModels = arrayOrEmpty<SolidModel>('solidModels');
  const solidRevisions = arrayOrEmpty<SolidRevision>('solidRevisions');
  const loadCases = arrayOrEmpty<LoadCase>('loadCases');
  const loadActions = arrayOrEmpty<LoadAction>('loadActions');
  const loadCaseRevisions = arrayOrEmpty<LoadCaseRevision>('loadCaseRevisions');
  const loadActionRevisions = arrayOrEmpty<LoadActionRevision>('loadActionRevisions');
  const loadCombinations = arrayOrEmpty<LoadCombination>('loadCombinations');
  const loadCombinationRevisions = arrayOrEmpty<LoadCombinationRevision>('loadCombinationRevisions');
  const structuralModels = arrayOrEmpty<StructuralModel>('structuralModels');
  const structuralModelRevisions = arrayOrEmpty<StructuralModelRevision>('structuralModelRevisions');
  const structuralLoadAssignments = arrayOrEmpty<StructuralLoadAssignment>('structuralLoadAssignments');
  const structuralLoadAssignmentRevisions = arrayOrEmpty<StructuralLoadAssignmentRevision>('structuralLoadAssignmentRevisions');
  const ptoWorkItems = arrayOrEmpty<WorkVolumeItem>('ptoWorkItems');
  const fieldInspections = arrayOrEmpty<FieldInspectionRecord>('fieldInspections');
  const rawAttachments = arrayOrEmpty<Omit<FieldAttachment, 'dataBase64'> & { dataBase64?: string }>('fieldAttachments');
  const concretePourLogs = arrayOrEmpty<ConcretePourLog>('concretePourLogs');
  const workAcceptances = arrayOrEmpty<WorkAcceptanceEntry>('workAcceptances');
  const materialBatches = arrayOrEmpty<MaterialBatchRecord>('materialBatches');
  const geodeticMeasurements = arrayOrEmpty<GeodeticMeasurement>('geodeticMeasurements');
  const executiveActs = arrayOrEmpty<ExecutiveActRecord>('executiveActs');
  const projectParticipants = arrayOrEmpty<ProjectParticipantsTemplate>('projectParticipants');
  const ptoScheduleItems = arrayOrEmpty<WorkScheduleTask>('ptoScheduleItems');
  const weldingLogs = arrayOrEmpty<WeldingLogEntry>('weldingLogs');
  const drawingMarkups = arrayOrEmpty<DrawingOverlayMarkup>('drawingMarkups');
  const ttkTemplates = arrayOrEmpty<CustomTtkTemplate>('ttkTemplates');
  const kokkInspections = arrayOrEmpty<KokkInspectionRecord>('kokkInspections');
  const pprDocuments = arrayOrEmpty<PprDocumentRecord>('pprDocuments');
  const idTransferActs = arrayOrEmpty<IdTransferRecord>('idTransferActs');
  const constructionNotices = arrayOrEmpty<ConstructionNoticeRecord>('constructionNotices');
  const testReports = arrayOrEmpty<TestReportRecord>('testReports');
  const installLogs = arrayOrEmpty<InstallLogEntry>('installLogs');
  const supervisionEntries = arrayOrEmpty<SupervisionEntry>('supervisionEntries');
  const prescriptions = arrayOrEmpty<PrescriptionRecord>('prescriptions');
  const ifcModels = arrayOrEmpty<IfcModelRecord>('ifcModels');
  const validatedRegistry = validateRegistry(payload.registry);
  const projectIds = new Set(validatedRegistry.projects.map(project => project.id));
  const taskIds = new Set(calculations.map(task => task.id));
  if (calculations.some(task => !projectIds.has(task.projectId) || !task.id || !task.engineId || !task.engineVersion)) throw new Error('В резервной копии обнаружена расчётная задача с неверной ссылкой на проект или неполными данными.');
  if (calculationRevisions.some(revision => !taskIds.has(revision.taskId) || !Number.isInteger(revision.revision) || revision.revision < 1)) throw new Error('В резервной копии обнаружена некорректная ревизия расчётной задачи.');
  const normDocumentIds = new Set(normDocuments.map(document => document.id));
  if (normProfiles.some(profile => profile.documentIds.some(id => !normDocumentIds.has(id)))) throw new Error('Нормативный профиль ссылается на отсутствующий документ.');
  const geometryIds = new Set(geometryModels.map(model => model.id));
  const elementProjectById = new Map(validatedRegistry.elements.map(element => [element.id, element.projectId]));
  for (const model of geometryModels) {
    if (!model.id || !projectIds.has(model.projectId) || !Number.isInteger(model.revision) || model.revision < 1 || !validateGeometryKind(model.kind) || model.unitId !== 'm' || (model.elementId !== null && elementProjectById.get(model.elementId) !== model.projectId)) throw new Error('В резервной копии обнаружена некорректная геометрическая модель.');
    let computed;
    try { computed = calculateGeometry(model.parameters); } catch { throw new Error(`Геометрическая модель «${model.name}» содержит некорректные параметры.`); }
    if (model.parameters.kind !== model.kind || JSON.stringify(computed) !== JSON.stringify(model.metrics)) throw new Error(`Результаты геометрической модели «${model.name}» не соответствуют её параметрам.`);
  }
  if (geometryRevisions.some(revision => !geometryIds.has(revision.modelId) || !Number.isInteger(revision.revision) || revision.revision < 1 || revision.snapshot.id !== revision.modelId || revision.snapshot.revision !== revision.revision)) throw new Error('В резервной копии обнаружена некорректная ревизия геометрической модели.');
  const drawingIds = new Set(drawings2D.map(drawing => drawing.id));
  for (const drawing of drawings2D) {
    if (!drawing.id || !projectIds.has(drawing.projectId) || (drawing.elementId != null && elementProjectById.get(drawing.elementId) !== drawing.projectId) || drawing.unit !== 'm' || !Number.isInteger(drawing.revision) || drawing.revision < 1) throw new Error('В резервной копии обнаружен некорректный 2D-чертёж.');
    try { validateDrawingEntities(drawing.entities); } catch { throw new Error(`Чертёж «${drawing.name}» содержит некорректную геометрию.`); }
  }
  if (drawingRevisions.some(revision => !drawingIds.has(revision.drawingId) || revision.snapshot.id !== revision.drawingId || revision.snapshot.revision !== revision.revision || (revision.snapshot.elementId != null && elementProjectById.has(revision.snapshot.elementId) && elementProjectById.get(revision.snapshot.elementId) !== revision.snapshot.projectId))) throw new Error('В резервной копии обнаружена некорректная ревизия 2D-чертежа.');
  const sectionIds = new Set(sectionModels.map(section => section.id));
  for (const section of sectionModels) {
    if (!section.id || !projectIds.has(section.projectId) || (section.elementId != null && elementProjectById.get(section.elementId) !== section.projectId) || !section.name?.trim() || !Number.isInteger(section.revision) || section.revision < 1) throw new Error('В резервной копии обнаружена некорректная модель сечения.');
    try { calculateSectionMetrics(section.geometry); } catch { throw new Error(`Сечение «${section.name}» содержит некорректные контуры.`); }
    if (!sectionMetricsMatch(section.geometry, section.metrics)) throw new Error(`Характеристики сечения «${section.name}» не соответствуют геометрии.`);
  }
  for (const revision of sectionRevisions) {
    if (!sectionIds.has(revision.sectionId) || revision.snapshot.id !== revision.sectionId || revision.snapshot.revision !== revision.revision || (revision.snapshot.elementId != null && elementProjectById.has(revision.snapshot.elementId) && elementProjectById.get(revision.snapshot.elementId) !== revision.snapshot.projectId) || !Number.isInteger(revision.revision) || revision.revision < 1) throw new Error('В резервной копии обнаружена некорректная ревизия сечения.');
    try { calculateSectionMetrics(revision.snapshot.geometry); if (!sectionMetricsMatch(revision.snapshot.geometry, revision.snapshot.metrics)) throw new Error('metrics'); }
    catch { throw new Error('Снимок ревизии сечения содержит некорректную геометрию или результаты.'); }
  }
  const materialIds = new Set(materials.map(material => material.id));
  for (const material of materials) {
    if (!material.id || !material.name?.trim() || !Number.isFinite(material.densityKgM3) || material.densityKgM3 <= 0 || (material.unitPricePerM3 !== null && (!Number.isFinite(material.unitPricePerM3) || material.unitPricePerM3 < 0))) throw new Error('В резервной копии обнаружен некорректный материал.');
  }
  const solidIds = new Set(solidModels.map(model => model.id));
  for (const solid of solidModels) {
    if (!solid.id || !projectIds.has(solid.projectId) || (solid.elementId !== null && elementProjectById.get(solid.elementId) !== solid.projectId) || !Number.isInteger(solid.revision) || solid.revision < 1 || !validateSolidModel(solid)) throw new Error(`Объёмная модель «${solid.name}» содержит некорректную геометрию или результаты.`);
    if (materialIds.size && !materialIds.has(solid.materialId)) throw new Error(`Объёмная модель «${solid.name}» ссылается на отсутствующий материал.`);
  }
  for (const revision of solidRevisions) {
    if (!solidIds.has(revision.solidId) || revision.snapshot.id !== revision.solidId || revision.snapshot.revision !== revision.revision || !validateSolidModel(revision.snapshot)) throw new Error('В резервной копии обнаружена некорректная ревизия объёмной модели.');
  }
  const loadCaseIds = new Set(loadCases.map(item => item.id));
  const loadActionIds = new Set(loadActions.map(item => item.id));
  const normIds = new Set(normDocuments.map(item => item.id));
  for (const item of loadCases) {
    if (!item.id || !projectIds.has(item.projectId) || !item.name?.trim() || !Number.isFinite(Date.parse(item.createdAt)) || !Number.isFinite(Date.parse(item.updatedAt)) || !Number.isInteger(item.revision) || item.revision < 1 || (item.normDocumentId !== null && !normIds.has(item.normDocumentId)) || !validateLoadCase(item).valid) throw new Error('В резервной копии обнаружено некорректное загружение.');
  }
  for (const item of loadActions) {
    if (!item.id || !loadCaseIds.has(item.loadCaseId) || !projectIds.has(item.projectId) || !item.name?.trim() || !Number.isFinite(Date.parse(item.createdAt)) || !Number.isFinite(Date.parse(item.updatedAt)) || !loadCases.some(c => c.id === item.loadCaseId && c.projectId === item.projectId) || (item.elementId !== null && elementProjectById.get(item.elementId) !== item.projectId) || !validateLoadAction(item).valid) throw new Error('В резервной копии обнаружено некорректное нагрузочное воздействие или ссылка на элемент.');
  }
  if (loadCaseRevisions.some(revision => !revision.id || !loadCaseIds.has(revision.loadCaseId) || revision.snapshot.id !== revision.loadCaseId || revision.snapshot.revision !== revision.revision || !loadCases.some(item => item.id === revision.loadCaseId && item.projectId === revision.snapshot.projectId) || !Number.isInteger(revision.revision) || revision.revision < 1 || !Number.isFinite(Date.parse(revision.createdAt)) || !validateLoadCase(revision.snapshot).valid)) throw new Error('В резервной копии обнаружена некорректная ревизия загружения.');
  if (loadActionRevisions.some(revision => !revision.id || !loadActionIds.has(revision.loadActionId) || revision.snapshot.id !== revision.loadActionId || revision.snapshot.revision !== revision.revision || !loadCases.some(item => item.id === revision.snapshot.loadCaseId && item.projectId === revision.snapshot.projectId) || (revision.snapshot.elementId !== null && elementProjectById.has(revision.snapshot.elementId) && elementProjectById.get(revision.snapshot.elementId) !== revision.snapshot.projectId) || !Number.isInteger(revision.revision) || revision.revision < 1 || !Number.isFinite(Date.parse(revision.createdAt)) || !validateLoadAction(revision.snapshot).valid)) throw new Error('В резервной копии обнаружена некорректная ревизия нагрузочного воздействия.');
  const combinationIds = new Set(loadCombinations.map(item => item.id));
  for (const item of loadCombinations) {
    if (!item.id || !projectIds.has(item.projectId) || !Number.isFinite(Date.parse(item.createdAt)) || !Number.isFinite(Date.parse(item.updatedAt)) || (item.normDocumentId !== null && !normIds.has(item.normDocumentId)) || !validateLoadCombination(item, loadCases).valid) throw new Error('В резервной копии обнаружено некорректное сочетание нагрузок.');
  }
  if (loadCombinationRevisions.some(revision => !revision.id || !combinationIds.has(revision.combinationId) || revision.snapshot.id !== revision.combinationId || revision.snapshot.revision !== revision.revision || !Number.isInteger(revision.revision) || revision.revision < 1 || !Number.isFinite(Date.parse(revision.createdAt)) || !validateLoadCombination(revision.snapshot, loadCases).valid)) throw new Error('В резервной копии обнаружена некорректная ревизия сочетания нагрузок.');
  const structuralIds = new Set(structuralModels.map(item => item.id));
  for (const item of structuralModels) {
    if (!item.id || !projectIds.has(item.projectId) || !Number.isInteger(item.revision) || item.revision < 1 || !Number.isFinite(Date.parse(item.createdAt)) || !Number.isFinite(Date.parse(item.updatedAt)) || !validateStructuralModel(item).valid) throw new Error('В резервной копии обнаружена некорректная расчётная схема.');
  }
  if (structuralModelRevisions.some(revision => !revision.id || !structuralIds.has(revision.modelId) || revision.snapshot.id !== revision.modelId || revision.snapshot.revision !== revision.revision || !Number.isInteger(revision.revision) || revision.revision < 1 || !Number.isFinite(Date.parse(revision.createdAt)) || !validateStructuralModel(revision.snapshot).valid)) throw new Error('В резервной копии обнаружена некорректная ревизия расчётной схемы.');

  const assignmentIds = new Set(structuralLoadAssignments.map(item => item.id));
  for (const item of structuralLoadAssignments) {
    const model = structuralModels.find(candidate => candidate.id === item.structuralModelId);
    const loadCase = loadCases.find(candidate => candidate.id === item.loadCaseId);
    const action = loadActions.find(candidate => candidate.id === item.loadActionId);
    if (!model || !loadCase || !action || !Number.isFinite(Date.parse(item.createdAt)) || !Number.isFinite(Date.parse(item.updatedAt)) ||
        !Number.isInteger(item.revision) || item.revision < 1 ||
        !validateStructuralLoadAssignment(item, model, loadCase, action, structuralLoadAssignments.filter(other => other.id !== item.id)).valid)
      throw new Error('В резервной копии обнаружено некорректное назначение нагрузки расчётной схеме.');
  }
  if (structuralLoadAssignmentRevisions.some(revision => !revision.id || !assignmentIds.has(revision.assignmentId) ||
      revision.snapshot.id !== revision.assignmentId || revision.snapshot.revision !== revision.revision ||
      !Number.isInteger(revision.revision) || revision.revision < 1 || !Number.isFinite(Date.parse(revision.createdAt))))
    throw new Error('В резервной копии обнаружена некорректная ревизия назначения нагрузки.');

  for (const item of ptoWorkItems) {
    if (!projectIds.has(item.projectId) || (item.elementId !== null && elementProjectById.get(item.elementId) !== item.projectId) || !validateWorkVolumeItem(item).valid) {
      throw new Error('В резервной копии обнаружена некорректная позиция ведомости ВОР.');
    }
  }
  const fieldAttachments: FieldAttachment[] = [];
  const attachmentIds = new Set<string>();
  for (const meta of rawAttachments) {
    if (!meta || !meta.id || !projectIds.has(meta.projectId) || !meta.fileName) {
      throw new Error('В резервной копии обнаружены некорректные метаданные вложения.');
    }
    const zipBytes = entries.get(`attachments/${meta.id}`);
    if (!zipBytes || zipBytes.length !== meta.sizeBytes || await sha256(zipBytes) !== meta.sha256) {
      throw new Error(`Файл вложения «${meta.fileName}» отсутствует или повреждён в архиве.`);
    }
    attachmentIds.add(meta.id);
    fieldAttachments.push({ ...meta, dataBase64: bytesToBase64(zipBytes) });
  }
  for (const inspection of fieldInspections) {
    if (!projectIds.has(inspection.projectId) || (inspection.elementId !== null && elementProjectById.get(inspection.elementId) !== inspection.projectId) || !validateFieldInspection(inspection).valid || inspection.attachmentIds.some(aid => !attachmentIds.has(aid))) {
      throw new Error('В резервной копии обнаружена некорректная запись полевого журнала.');
    }
  }
  for (const pourLog of concretePourLogs) {
    if (!projectIds.has(pourLog.projectId) || (pourLog.elementId !== null && elementProjectById.get(pourLog.elementId) !== pourLog.projectId) || !validateConcretePourLog(pourLog).valid) {
      throw new Error('В резервной копии обнаружена некорректная запись журнала бетонирования.');
    }
  }
  const workItemIds = new Set(ptoWorkItems.map(w => w.id));
  for (const acc of workAcceptances) {
    if (!projectIds.has(acc.projectId) || !workItemIds.has(acc.workItemId) || !validateWorkAcceptance(acc).valid) {
      throw new Error('В резервной копии обнаружен некорректный акт приёмки ВОР.');
    }
  }
  for (const batch of materialBatches) {
    if (!projectIds.has(batch.projectId) || (batch.elementId !== null && elementProjectById.get(batch.elementId) !== batch.projectId) || !validateMaterialBatch(batch).valid) {
      throw new Error('В резервной копии обнаружена некорректная партия материалов.');
    }
  }
  for (const geo of geodeticMeasurements) {
    if (!projectIds.has(geo.projectId) || (geo.elementId !== null && elementProjectById.get(geo.elementId) !== geo.projectId) || !validateGeodeticMeasurement(geo).valid) {
      throw new Error('В резервной копии обнаружен некорректный геодезический замер.');
    }
  }
  for (const act of executiveActs) {
    if (!projectIds.has(act.projectId) || (act.elementId !== null && elementProjectById.get(act.elementId) !== act.projectId) || !validateExecutiveAct(act).valid || act.attachmentIds.some(aid => !attachmentIds.has(aid))) {
      throw new Error('В резервной копии обнаружен некорректный исполнительный акт (АОСР).');
    }
  }
  for (const tpl of projectParticipants) {
    if (!tpl.projectId || !projectIds.has(tpl.projectId)) {
      throw new Error('В резервной копии обнаружены некорректные реквизиты участников проекта.');
    }
  }
  for (const task of ptoScheduleItems) {
    if (!projectIds.has(task.projectId) || !validateWorkScheduleTask(task).valid) {
      throw new Error('В резервной копии обнаружена некорректная задача календарного графика.');
    }
  }
  for (const log of weldingLogs) {
    if (!projectIds.has(log.projectId) || (log.elementId !== null && elementProjectById.get(log.elementId) !== log.projectId) || !validateWeldingLogEntry(log).valid) {
      throw new Error('В резервной копии обнаружена некорректная запись журнала сварки.');
    }
  }
  for (const markup of drawingMarkups) {
    if (!projectIds.has(markup.projectId) || !validateDrawingOverlayMarkup(markup).valid) {
      throw new Error('В резервной копии обнаружена некорректная разметка чертежа.');
    }
  }
  for (const tpl of ttkTemplates) {
    if (!projectIds.has(tpl.projectId) || !tpl.title?.trim() || !tpl.code?.trim() || !tpl.id) {
      throw new Error('В резервной копии обнаружен некорректный пользовательский ТТК.');
    }
  }
  for (const kokk of kokkInspections) {
    if (!projectIds.has(kokk.projectId) || (kokk.elementId !== null && elementProjectById.get(kokk.elementId) !== kokk.projectId) || !validateKokkInspection(kokk).valid) {
      throw new Error('В резервной копии обнаружена некорректная карта операционного контроля качества (КОКК).');
    }
  }
  for (const ppr of pprDocuments) {
    if (!projectIds.has(ppr.projectId) || !validatePprDocument(ppr).valid) {
      throw new Error('В резервной копии обнаружен некорректный проект производства работ (ППР).');
    }
  }
  for (const transfer of idTransferActs) {
    if (!projectIds.has(transfer.projectId) || !validateIdTransferRecord(transfer).valid) {
      throw new Error('В резервной копии обнаружен некорректный акт приёма-передачи исполнительной документации.');
    }
  }
  for (const notice of constructionNotices) {
    if (!projectIds.has(notice.projectId) || !validateConstructionNotice(notice).valid) {
      throw new Error('В резервной копии обнаружено некорректное извещение о начале / окончании работ.');
    }
  }
  for (const report of testReports) {
    if (!projectIds.has(report.projectId) || !validateTestReport(report).valid) {
      throw new Error('В резервной копии обнаружен некорректный протокол испытаний.');
    }
  }
  for (const entry of installLogs) {
    if (!projectIds.has(entry.projectId) || (entry.elementId !== null && elementProjectById.get(entry.elementId) !== entry.projectId) || !validateInstallLogEntry(entry).valid) {
      throw new Error('В резервной копии обнаружена некорректная запись журнала монтажных работ.');
    }
  }
  for (const entry of supervisionEntries) {
    if (!projectIds.has(entry.projectId) || !validateSupervisionEntry(entry).valid) {
      throw new Error('В резервной копии обнаружена некорректная запись журнала авторского надзора.');
    }
  }
  for (const prescription of prescriptions) {
    if (!projectIds.has(prescription.projectId) || !validatePrescription(prescription).valid) {
      throw new Error('В резервной копии обнаружено некорректное предписание.');
    }
  }
  for (const model of ifcModels) {
    if (!model || !model.id || !projectIds.has(model.projectId) || !model.name?.trim() || !Array.isArray(model.elements)) {
      throw new Error('В резервной копии обнаружена некорректная модель IFC.');
    }
  }
  return { registry: validatedRegistry, calculations, calculationRevisions, normDocuments, normProfiles, geometryModels, geometryRevisions, drawings2D, drawingRevisions, sectionModels, sectionRevisions, materials, solidModels, solidRevisions, loadCases, loadActions, loadCaseRevisions, loadActionRevisions, loadCombinations, loadCombinationRevisions, structuralModels, structuralModelRevisions, structuralLoadAssignments, structuralLoadAssignmentRevisions, ptoWorkItems, fieldInspections, fieldAttachments, concretePourLogs, workAcceptances, materialBatches, geodeticMeasurements, executiveActs, projectParticipants, ptoScheduleItems, weldingLogs, drawingMarkups, ttkTemplates, kokkInspections, pprDocuments, idTransferActs, constructionNotices, testReports, installLogs, supervisionEntries, prescriptions, ifcModels, createdAt: manifest.createdAt };
}

export function emptyRegistry(): ProjectRegistry { return { ...EMPTY_PROJECT_REGISTRY }; }
