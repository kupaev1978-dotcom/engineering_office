import { database } from './database';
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

export const ptoRepository = {
  listWorkItems: (projectId?: string) =>
    projectId
      ? database.ptoWorkItems.where('projectId').equals(projectId).toArray()
      : database.ptoWorkItems.toArray(),

  saveWorkItem: (item: WorkVolumeItem) => database.ptoWorkItems.put(item),

  bulkSaveWorkItems: (items: WorkVolumeItem[]) => database.ptoWorkItems.bulkPut(items),

  deleteWorkItem: async (id: string) => {
    await database.transaction('rw', database.ptoWorkItems, database.workAcceptances, async () => {
      await database.workAcceptances.where('workItemId').equals(id).delete();
      await database.ptoWorkItems.delete(id);
    });
  },

  listAcceptances: (projectId?: string) =>
    projectId
      ? database.workAcceptances.where('projectId').equals(projectId).toArray()
      : database.workAcceptances.toArray(),

  addAcceptance: async (entry: WorkAcceptanceEntry) => {
    await database.transaction('rw', database.workAcceptances, database.ptoWorkItems, async () => {
      await database.workAcceptances.put(entry);
      const item = await database.ptoWorkItems.get(entry.workItemId);
      if (item) {
        const all = await database.workAcceptances.where('workItemId').equals(entry.workItemId).toArray();
        const totalAccepted = all.reduce((s, a) => s + a.quantity, 0);
        await database.ptoWorkItems.put({
          ...item,
          completedQuantity: Number(totalAccepted.toFixed(4)),
          updatedAt: new Date().toISOString(),
          revision: item.revision + 1,
        });
      }
    });
  },

  deleteAcceptance: async (id: string) => {
    await database.transaction('rw', database.workAcceptances, database.ptoWorkItems, async () => {
      const existing = await database.workAcceptances.get(id);
      await database.workAcceptances.delete(id);
      if (existing) {
        const item = await database.ptoWorkItems.get(existing.workItemId);
        if (item) {
          const all = await database.workAcceptances.where('workItemId').equals(existing.workItemId).toArray();
          const totalAccepted = all.reduce((s, a) => s + a.quantity, 0);
          await database.ptoWorkItems.put({
            ...item,
            completedQuantity: Number(totalAccepted.toFixed(4)),
            updatedAt: new Date().toISOString(),
            revision: item.revision + 1,
          });
        }
      }
    });
  },

  listBatches: (projectId?: string) =>
    projectId
      ? database.materialBatches.where('projectId').equals(projectId).toArray()
      : database.materialBatches.toArray(),

  saveBatch: (batch: MaterialBatchRecord) => database.materialBatches.put(batch),

  deleteBatch: (id: string) => database.materialBatches.delete(id),

  listGeodetic: (projectId?: string) =>
    projectId
      ? database.geodeticMeasurements.where('projectId').equals(projectId).toArray()
      : database.geodeticMeasurements.toArray(),

  saveGeodetic: (point: GeodeticMeasurement) => database.geodeticMeasurements.put(point),

  deleteGeodetic: (id: string) => database.geodeticMeasurements.delete(id),

  listInspections: (projectId?: string) =>
    projectId
      ? database.fieldInspections.where('projectId').equals(projectId).toArray()
      : database.fieldInspections.toArray(),

  saveInspection: (record: FieldInspectionRecord) => database.fieldInspections.put(record),

  deleteInspection: async (id: string) => {
    await database.transaction('rw', database.fieldInspections, database.fieldAttachments, async () => {
      const existing = await database.fieldInspections.get(id);
      if (existing?.attachmentIds.length) {
        await database.fieldAttachments.where('id').anyOf(existing.attachmentIds).delete();
      }
      await database.fieldAttachments.where('ownerId').equals(id).delete();
      await database.fieldInspections.delete(id);
    });
  },

  listAttachments: (projectId?: string) =>
    projectId
      ? database.fieldAttachments.where('projectId').equals(projectId).toArray()
      : database.fieldAttachments.toArray(),

  /** Возвращает те из ownerId, для которых в базе есть вложение (без чтения самих файлов). */
  listAttachmentOwnerIds: async (ownerIds: readonly string[]): Promise<string[]> => {
    if (ownerIds.length === 0) return [];
    const found = await Promise.all(ownerIds.map(async ownerId => {
      const keys = await database.fieldAttachments.where('ownerId').equals(ownerId).primaryKeys();
      return keys.length > 0 ? ownerId : null;
    }));
    return found.filter((id): id is string => id !== null);
  },

  saveAttachment: (attachment: FieldAttachment) => database.fieldAttachments.put(attachment),

  deleteAttachment: (id: string) => database.fieldAttachments.delete(id),

  listPourLogs: (projectId?: string) =>
    projectId
      ? database.concretePourLogs.where('projectId').equals(projectId).toArray()
      : database.concretePourLogs.toArray(),

  savePourLog: (log: ConcretePourLog) => database.concretePourLogs.put(log),

  deletePourLog: (id: string) => database.concretePourLogs.delete(id),

  listActs: (projectId?: string) =>
    projectId
      ? database.executiveActs.where('projectId').equals(projectId).toArray()
      : database.executiveActs.toArray(),

  saveAct: (act: ExecutiveActRecord) => database.executiveActs.put(act),

  deleteAct: async (id: string) => {
    await database.transaction('rw', database.executiveActs, database.fieldAttachments, async () => {
      const existing = await database.executiveActs.get(id);
      if (existing?.attachmentIds.length) {
        await database.fieldAttachments.where('id').anyOf(existing.attachmentIds).delete();
      }
      await database.fieldAttachments.where('ownerId').equals(id).delete();
      await database.executiveActs.delete(id);
    });
  },

  getParticipantsTemplate: (projectId: string) => database.projectParticipants.get(projectId),

  saveParticipantsTemplate: (template: ProjectParticipantsTemplate) => database.projectParticipants.put(template),

  getIdTransfer: (projectId: string) => database.idTransferActs.get(projectId),

  listIdTransfers: () => database.idTransferActs.toArray(),

  saveIdTransfer: (record: IdTransferRecord) => database.idTransferActs.put(record),

  deleteIdTransfer: (projectId: string) => database.idTransferActs.delete(projectId),

  listNotices: (projectId?: string) =>
    projectId
      ? database.constructionNotices.where('projectId').equals(projectId).toArray()
      : database.constructionNotices.toArray(),

  saveNotice: (record: ConstructionNoticeRecord) => database.constructionNotices.put(record),

  deleteNotice: (id: string) => database.constructionNotices.delete(id),

  listTestReports: (projectId?: string) =>
    projectId
      ? database.testReports.where('projectId').equals(projectId).toArray()
      : database.testReports.toArray(),

  saveTestReport: (record: TestReportRecord) => database.testReports.put(record),

  deleteTestReport: (id: string) => database.testReports.delete(id),

  listInstallLogs: (projectId?: string) =>
    projectId
      ? database.installLogs.where('projectId').equals(projectId).toArray()
      : database.installLogs.toArray(),

  saveInstallLog: (record: InstallLogEntry) => database.installLogs.put(record),

  deleteInstallLog: (id: string) => database.installLogs.delete(id),

  listSupervisionEntries: (projectId?: string) =>
    projectId
      ? database.supervisionEntries.where('projectId').equals(projectId).toArray()
      : database.supervisionEntries.toArray(),

  saveSupervisionEntry: (record: SupervisionEntry) => database.supervisionEntries.put(record),

  deleteSupervisionEntry: (id: string) => database.supervisionEntries.delete(id),

  listPrescriptions: (projectId?: string) =>
    projectId
      ? database.prescriptions.where('projectId').equals(projectId).toArray()
      : database.prescriptions.toArray(),

  savePrescription: (record: PrescriptionRecord) => database.prescriptions.put(record),

  deletePrescription: (id: string) => database.prescriptions.delete(id),

  listSchedule: (projectId?: string) =>
    projectId
      ? database.ptoScheduleItems.where('projectId').equals(projectId).toArray()
      : database.ptoScheduleItems.toArray(),

  saveSchedule: (task: WorkScheduleTask) => database.ptoScheduleItems.put(task),

  deleteSchedule: (id: string) => database.ptoScheduleItems.delete(id),

  listWeldingLogs: (projectId?: string) =>
    projectId
      ? database.weldingLogs.where('projectId').equals(projectId).toArray()
      : database.weldingLogs.toArray(),

  saveWeldingLog: (entry: WeldingLogEntry) => database.weldingLogs.put(entry),

  deleteWeldingLog: (id: string) => database.weldingLogs.delete(id),

  listDrawingMarkups: (projectId?: string) =>
    projectId
      ? database.drawingMarkups.where('projectId').equals(projectId).toArray()
      : database.drawingMarkups.toArray(),

  saveDrawingMarkup: (markup: DrawingOverlayMarkup) => database.drawingMarkups.put(markup),

  deleteDrawingMarkup: (id: string) => database.drawingMarkups.delete(id),

  listTtkTemplates: (projectId?: string) =>
    projectId
      ? database.ttkTemplates.where('projectId').equals(projectId).toArray()
      : database.ttkTemplates.toArray(),

  saveTtkTemplate: (tpl: CustomTtkTemplate) => database.ttkTemplates.put(tpl),

  deleteTtkTemplate: (id: string) => database.ttkTemplates.delete(id),

  listKokkInspections: (projectId?: string) =>
    projectId
      ? database.kokkInspections.where('projectId').equals(projectId).toArray()
      : database.kokkInspections.toArray(),

  saveKokkInspection: (rec: KokkInspectionRecord) => database.kokkInspections.put(rec),

  deleteKokkInspection: (id: string) => database.kokkInspections.delete(id),

  listPprDocs: (projectId?: string) =>
    projectId
      ? database.pprDocuments.where('projectId').equals(projectId).toArray()
      : database.pprDocuments.toArray(),

  savePprDoc: (doc: PprDocumentRecord) => database.pprDocuments.put(doc),

  deletePprDoc: (id: string) => database.pprDocuments.delete(id),
};
