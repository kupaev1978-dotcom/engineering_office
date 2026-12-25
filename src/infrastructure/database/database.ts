import Dexie, { type Table } from 'dexie';
import type { Building, ConstructionElement, ConstructionObject, Level, Project } from '../../core/projects/model';
import type { CalculationRevision, CalculationTask } from '../../core/calculations/model';
import type { NormDocument, NormativeProfile } from '../../core/norms/model';
import type { GeometryModel, GeometryRevision } from '../../core/geometry/model';
import type { Drawing2D, DrawingRevision } from '../../core/geometry/editor/model';
import type { SectionModel, SectionRevision } from '../../core/geometry/sections/model';
import type { MaterialDefinition, SolidModel, SolidRevision } from '../../core/geometry/solids/model';
import type { LoadAction, LoadActionRevision, LoadCase, LoadCaseRevision } from '../../core/loads/model';
import type { LoadCombination, LoadCombinationRevision } from '../../core/loads/combinationModel';
import type { StructuralModel, StructuralModelRevision } from '../../core/structural/model';
import type { StructuralLoadAssignment, StructuralLoadAssignmentRevision } from '../../core/structural/loadAssignments';
import type { DrawingOverlayMarkup, FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkScheduleTask, WorkVolumeItem } from '../../core/pto/model';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { CustomTtkTemplate, KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { PprDocumentRecord } from '../../core/pto/ppr';
import type { IdTransferRecord } from '../../core/pto/idTransfer';
import type { ConstructionNoticeRecord } from '../../core/pto/notices';
import type { TestReportRecord } from '../../core/pto/testReports';
import type { InstallLogEntry } from '../../core/pto/installLog';
import type { PrescriptionRecord, SupervisionEntry } from '../../core/pto/authorSupervision';
import type { IfcModelRecord } from '../../core/ifc/model';

export interface AppMetadata {
  key: string;
  value: unknown;
  updatedAt: string;
}

export class EngineeringOfficeDatabase extends Dexie {
  projects!: Table<Project, string>;
  objects!: Table<ConstructionObject, string>;
  buildings!: Table<Building, string>;
  levels!: Table<Level, string>;
  elements!: Table<ConstructionElement, string>;
  metadata!: Table<AppMetadata, string>;
  calculations!: Table<CalculationTask, string>;
  calculationRevisions!: Table<CalculationRevision, string>;
  normDocuments!: Table<NormDocument, string>;
  normProfiles!: Table<NormativeProfile, string>;
  geometryModels!: Table<GeometryModel, string>;
  geometryRevisions!: Table<GeometryRevision, string>;
  drawings2D!: Table<Drawing2D, string>;
  drawingRevisions!: Table<DrawingRevision, string>;
  sectionModels!: Table<SectionModel, string>;
  sectionRevisions!: Table<SectionRevision, string>;
  materials!: Table<MaterialDefinition, string>;
  solidModels!: Table<SolidModel, string>;
  solidRevisions!: Table<SolidRevision, string>;
  loadCases!: Table<LoadCase, string>;
  loadActions!: Table<LoadAction, string>;
  loadCaseRevisions!: Table<LoadCaseRevision, string>;
  loadActionRevisions!: Table<LoadActionRevision, string>;
  loadCombinations!: Table<LoadCombination, string>;
  loadCombinationRevisions!: Table<LoadCombinationRevision, string>;
  structuralModels!: Table<StructuralModel, string>;
  structuralModelRevisions!: Table<StructuralModelRevision, string>;
  structuralLoadAssignments!: Table<StructuralLoadAssignment, string>;
  structuralLoadAssignmentRevisions!: Table<StructuralLoadAssignmentRevision, string>;
  ptoWorkItems!: Table<WorkVolumeItem, string>;
  fieldInspections!: Table<FieldInspectionRecord, string>;
  fieldAttachments!: Table<FieldAttachment, string>;
  concretePourLogs!: Table<ConcretePourLog, string>;
  workAcceptances!: Table<WorkAcceptanceEntry, string>;
  materialBatches!: Table<MaterialBatchRecord, string>;
  geodeticMeasurements!: Table<GeodeticMeasurement, string>;
  executiveActs!: Table<ExecutiveActRecord, string>;
  projectParticipants!: Table<ProjectParticipantsTemplate, string>;
  ptoScheduleItems!: Table<WorkScheduleTask, string>;
  weldingLogs!: Table<WeldingLogEntry, string>;
  drawingMarkups!: Table<DrawingOverlayMarkup, string>;
  ttkTemplates!: Table<CustomTtkTemplate, string>;
  kokkInspections!: Table<KokkInspectionRecord, string>;
  pprDocuments!: Table<PprDocumentRecord, string>;
  idTransferActs!: Table<IdTransferRecord, string>;
  constructionNotices!: Table<ConstructionNoticeRecord, string>;
  testReports!: Table<TestReportRecord, string>;
  installLogs!: Table<InstallLogEntry, string>;
  supervisionEntries!: Table<SupervisionEntry, string>;
  prescriptions!: Table<PrescriptionRecord, string>;
  ifcModels!: Table<IfcModelRecord, string>;

  constructor() {
    super('engineering-office-pro');
    this.version(1).stores({
      projects: 'id, code, name, status, updatedAt',
      objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt',
      levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt',
    });
    this.version(2).stores({
      projects: 'id, code, name, status, updatedAt',
      objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt',
      levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt',
      metadata: 'key, updatedAt',
    }).upgrade(async transaction => {
      await transaction.table('metadata').put({ key: 'schemaVersion', value: 2, updatedAt: new Date().toISOString() });
    });
    this.version(3).stores({
      projects: 'id, code, name, status, updatedAt',
      objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt',
      levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt',
      metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]',
      normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt',
    }).upgrade(async transaction => {
      await transaction.table('metadata').put({ key: 'schemaVersion', value: 3, updatedAt: new Date().toISOString() });
    });
    this.version(4).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 4, updatedAt: new Date().toISOString() }); });
    this.version(5).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      drawings2D: 'id, projectId, name, updatedAt', drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 5, updatedAt: new Date().toISOString() }); });
    this.version(6).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 6, updatedAt: new Date().toISOString() }); });
    this.version(7).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 7, updatedAt: new Date().toISOString() }); });
    this.version(8).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 8, updatedAt: new Date().toISOString() }); });


    this.version(9).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 9, updatedAt: new Date().toISOString() }); });
    this.version(10).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt',
      loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 10, updatedAt: new Date().toISOString() }); });

    this.version(11).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 11, updatedAt: new Date().toISOString() }); });


    this.version(12).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]'
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 12, updatedAt: new Date().toISOString() }); });

    this.version(13).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 13, updatedAt: new Date().toISOString() }); });

    this.version(14).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 14, updatedAt: new Date().toISOString() }); });

    this.version(15).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 15, updatedAt: new Date().toISOString() }); });

    this.version(16).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 16, updatedAt: new Date().toISOString() }); });

    this.version(17).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 17, updatedAt: new Date().toISOString() }); });

    this.version(18).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 18, updatedAt: new Date().toISOString() }); });

    this.version(19).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 19, updatedAt: new Date().toISOString() }); });

    this.version(20).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
      idTransferActs: 'projectId, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 20, updatedAt: new Date().toISOString() }); });

    this.version(21).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
      idTransferActs: 'projectId, updatedAt',
      constructionNotices: 'id, projectId, kind, noticeDate, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 21, updatedAt: new Date().toISOString() }); });

    this.version(22).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
      idTransferActs: 'projectId, updatedAt',
      constructionNotices: 'id, projectId, kind, noticeDate, updatedAt',
      testReports: 'id, projectId, kind, protocolDate, elementId, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 22, updatedAt: new Date().toISOString() }); });

    this.version(23).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
      idTransferActs: 'projectId, updatedAt',
      constructionNotices: 'id, projectId, kind, noticeDate, updatedAt',
      testReports: 'id, projectId, kind, protocolDate, elementId, updatedAt',
      installLogs: 'id, projectId, kind, installDate, elementId, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 23, updatedAt: new Date().toISOString() }); });

    this.version(24).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
      idTransferActs: 'projectId, updatedAt',
      constructionNotices: 'id, projectId, kind, noticeDate, updatedAt',
      testReports: 'id, projectId, kind, protocolDate, elementId, updatedAt',
      installLogs: 'id, projectId, kind, installDate, elementId, updatedAt',
      supervisionEntries: 'id, projectId, entryDate, status, updatedAt',
      prescriptions: 'id, projectId, issueDate, status, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 24, updatedAt: new Date().toISOString() }); });

    this.version(25).stores({
      projects: 'id, code, name, status, updatedAt', objects: 'id, projectId, name, status, updatedAt',
      buildings: 'id, projectId, objectId, name, updatedAt', levels: 'id, projectId, buildingId, order, updatedAt',
      elements: 'id, projectId, buildingId, levelId, code, elementType, updatedAt', metadata: 'key, updatedAt',
      calculations: 'id, projectId, objectId, buildingId, elementId, workspace, moduleId, status, updatedAt',
      calculationRevisions: 'id, taskId, revision, createdAt, [taskId+revision]', normDocuments: 'id, type, designation, verification, effectiveFrom, updatedAt',
      normProfiles: 'id, name, jurisdiction, updatedAt', geometryModels: 'id, projectId, elementId, kind, updatedAt',
      geometryRevisions: 'id, modelId, revision, createdAt, [modelId+revision]', drawings2D: 'id, projectId, name, updatedAt',
      drawingRevisions: 'id, drawingId, revision, createdAt, [drawingId+revision]',
      sectionModels: 'id, projectId, name, revision, updatedAt', sectionRevisions: 'id, sectionId, revision, createdAt, [sectionId+revision]',
      materials: 'id, category, name, isBuiltIn, updatedAt', solidModels: 'id, projectId, elementId, materialId, revision, updatedAt',
      solidRevisions: 'id, solidId, revision, createdAt, [solidId+revision]',
      loadCases: 'id, projectId, kind, name, updatedAt', loadActions: 'id, loadCaseId, projectId, elementId, distribution, createdAt',
      loadCaseRevisions: 'id, loadCaseId, revision, createdAt, [loadCaseId+revision]', loadActionRevisions: 'id, loadActionId, revision, createdAt, [loadActionId+revision]',
      loadCombinations: 'id, projectId, kind, verificationStatus, updatedAt', loadCombinationRevisions: 'id, combinationId, revision, createdAt, [combinationId+revision]',
      structuralModels: 'id, projectId, name, updatedAt', structuralModelRevisions: 'id, modelId, revision, createdAt, [modelId+revision]',
      structuralLoadAssignments: 'id, projectId, structuralModelId, loadCaseId, loadActionId, targetKind, targetId, updatedAt',
      structuralLoadAssignmentRevisions: 'id, assignmentId, revision, createdAt, [assignmentId+revision]',
      ptoWorkItems: 'id, projectId, elementId, code, updatedAt',
      fieldInspections: 'id, projectId, elementId, kind, status, updatedAt',
      fieldAttachments: 'id, projectId, ownerId, createdAt',
      concretePourLogs: 'id, projectId, elementId, pourDate, updatedAt',
      workAcceptances: 'id, projectId, workItemId, acceptedDate, createdAt',
      materialBatches: 'id, projectId, elementId, status, deliveryDate, updatedAt',
      geodeticMeasurements: 'id, projectId, elementId, measuredDate, updatedAt',
      executiveActs: 'id, projectId, elementId, templateId, actDate, updatedAt',
      projectParticipants: 'projectId, updatedAt',
      ptoScheduleItems: 'id, projectId, workItemId, startDate, endDate, updatedAt',
      weldingLogs: 'id, projectId, elementId, weldDate, updatedAt',
      drawingMarkups: 'id, projectId, attachmentId, updatedAt',
      ttkTemplates: 'id, projectId, category, code, updatedAt',
      kokkInspections: 'id, projectId, elementId, templateId, inspectionDate, overallStatus, updatedAt',
      pprDocuments: 'id, projectId, kind, updatedAt',
      idTransferActs: 'projectId, updatedAt',
      constructionNotices: 'id, projectId, kind, noticeDate, updatedAt',
      testReports: 'id, projectId, kind, protocolDate, elementId, updatedAt',
      installLogs: 'id, projectId, kind, installDate, elementId, updatedAt',
      supervisionEntries: 'id, projectId, entryDate, status, updatedAt',
      prescriptions: 'id, projectId, issueDate, status, updatedAt',
      ifcModels: 'id, projectId, updatedAt',
    }).upgrade(async transaction => { await transaction.table('metadata').put({ key: 'schemaVersion', value: 25, updatedAt: new Date().toISOString() }); });

    this.on('populate', async transaction => {
      await transaction.table('metadata').put({ key: 'schemaVersion', value: 25, updatedAt: new Date().toISOString() });
    });
  }
}

export const database = new EngineeringOfficeDatabase();
export const DATABASE_SCHEMA_VERSION = 25;
