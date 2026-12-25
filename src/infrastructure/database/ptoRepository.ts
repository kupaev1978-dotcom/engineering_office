import { database } from './database';
import { assertProjectAreaWritable } from '../access/writeGuard';
import { attachmentStoredBytes } from '../../core/storage/storageAudit';
import type { DocumentArea } from '../../core/pto/teamAccess';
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

/** Запрет записи для роли с доступом «просмотр» к разделу документов. */
const guardWrite = (projectId: string | null | undefined, area: DocumentArea): void => {
  assertProjectAreaWritable(projectId, area);
};

const attachmentArea = (attachment: Pick<FieldAttachment, 'ownerKind'>): DocumentArea => (
  attachment.ownerKind === 'act' ? 'acts' : 'journals'
);

export const ptoRepository = {
  listWorkItems: (projectId?: string) =>
    projectId
      ? database.ptoWorkItems.where('projectId').equals(projectId).toArray()
      : database.ptoWorkItems.toArray(),

  saveWorkItem: async (item: WorkVolumeItem) => {
    guardWrite(item.projectId, 'vor');
    return database.ptoWorkItems.put(item);
  },

  bulkSaveWorkItems: async (items: WorkVolumeItem[]) => {
    for (const projectId of new Set(items.map(item => item.projectId))) guardWrite(projectId, 'vor');
    return database.ptoWorkItems.bulkPut(items);
  },

  deleteWorkItem: async (id: string) => {
    const existing = await database.ptoWorkItems.get(id);
    if (existing) guardWrite(existing.projectId, 'vor');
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
    guardWrite(entry.projectId, 'vor');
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
    const existingAcceptance = await database.workAcceptances.get(id);
    if (existingAcceptance) guardWrite(existingAcceptance.projectId, 'vor');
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

  saveBatch: async (batch: MaterialBatchRecord) => {
    guardWrite(batch.projectId, 'journals');
    return database.materialBatches.put(batch);
  },

  deleteBatch: async (id: string) => {
    const existing = await database.materialBatches.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.materialBatches.delete(id);
  },

  listGeodetic: (projectId?: string) =>
    projectId
      ? database.geodeticMeasurements.where('projectId').equals(projectId).toArray()
      : database.geodeticMeasurements.toArray(),

  saveGeodetic: async (point: GeodeticMeasurement) => {
    guardWrite(point.projectId, 'journals');
    return database.geodeticMeasurements.put(point);
  },

  deleteGeodetic: async (id: string) => {
    const existing = await database.geodeticMeasurements.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.geodeticMeasurements.delete(id);
  },

  listInspections: (projectId?: string) =>
    projectId
      ? database.fieldInspections.where('projectId').equals(projectId).toArray()
      : database.fieldInspections.toArray(),

  saveInspection: async (record: FieldInspectionRecord) => {
    guardWrite(record.projectId, 'journals');
    return database.fieldInspections.put(record);
  },

  deleteInspection: async (id: string) => {
    await database.transaction('rw', database.fieldInspections, database.fieldAttachments, async () => {
      const existing = await database.fieldInspections.get(id);
      if (existing) guardWrite(existing.projectId, 'journals');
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

  saveAttachment: async (attachment: FieldAttachment) => {
    guardWrite(attachment.projectId, attachmentArea(attachment));
    return database.fieldAttachments.put(attachment);
  },

  deleteAttachment: async (id: string) => {
    const existing = await database.fieldAttachments.get(id);
    if (existing) guardWrite(existing.projectId, attachmentArea(existing));
    return database.fieldAttachments.delete(id);
  },

  /** Удаляет все вложения объекта вместе с пинами планов; записи проекта остаются. */
  deleteProjectAttachments: async (projectId: string): Promise<{ deletedCount: number; freedBytes: number }> => {
    const attachments = await database.fieldAttachments.where('projectId').equals(projectId).toArray();
    if (attachments.length === 0) return { deletedCount: 0, freedBytes: 0 };
    const attachmentIds = new Set(attachments.map(attachment => attachment.id));
    const markups = await database.drawingMarkups.where('projectId').equals(projectId).toArray();
    const orphanMarkupIds = markups.filter(markup => attachmentIds.has(markup.attachmentId)).map(markup => markup.id);
    const areas = new Set<DocumentArea>(attachments.map(attachmentArea));
    if (orphanMarkupIds.length > 0) areas.add('journals');
    for (const area of areas) guardWrite(projectId, area);
    const freedBytes = attachments.reduce((sum, attachment) => sum + Math.round(attachmentStoredBytes(attachment)), 0);
    await database.transaction('rw', database.fieldAttachments, database.drawingMarkups, async () => {
      if (orphanMarkupIds.length > 0) await database.drawingMarkups.bulkDelete(orphanMarkupIds);
      await database.fieldAttachments.where('projectId').equals(projectId).delete();
    });
    return { deletedCount: attachments.length, freedBytes };
  },

  listPourLogs: (projectId?: string) =>
    projectId
      ? database.concretePourLogs.where('projectId').equals(projectId).toArray()
      : database.concretePourLogs.toArray(),

  savePourLog: async (log: ConcretePourLog) => {
    guardWrite(log.projectId, 'journals');
    return database.concretePourLogs.put(log);
  },

  deletePourLog: async (id: string) => {
    const existing = await database.concretePourLogs.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.concretePourLogs.delete(id);
  },

  listActs: (projectId?: string) =>
    projectId
      ? database.executiveActs.where('projectId').equals(projectId).toArray()
      : database.executiveActs.toArray(),

  /** Сохранение акта. SigningPanel передаёт allowReadOnly: подписание и маршрут идут по правилам ролей подписания. */
  saveAct: async (act: ExecutiveActRecord, options?: { allowReadOnly?: boolean }) => {
    if (!options?.allowReadOnly) guardWrite(act.projectId, 'acts');
    return database.executiveActs.put(act);
  },

  deleteAct: async (id: string) => {
    await database.transaction('rw', database.executiveActs, database.fieldAttachments, async () => {
      const existing = await database.executiveActs.get(id);
      if (existing) guardWrite(existing.projectId, 'acts');
      if (existing?.attachmentIds.length) {
        await database.fieldAttachments.where('id').anyOf(existing.attachmentIds).delete();
      }
      await database.fieldAttachments.where('ownerId').equals(id).delete();
      await database.executiveActs.delete(id);
    });
  },

  getParticipantsTemplate: (projectId: string) => database.projectParticipants.get(projectId),

  listParticipantsTemplates: () => database.projectParticipants.toArray(),

  saveParticipantsTemplate: async (template: ProjectParticipantsTemplate) => {
    guardWrite(template.projectId, 'acts');
    return database.projectParticipants.put(template);
  },

  getIdTransfer: (projectId: string) => database.idTransferActs.get(projectId),

  listIdTransfers: () => database.idTransferActs.toArray(),

  saveIdTransfer: async (record: IdTransferRecord) => {
    guardWrite(record.projectId, 'idKit');
    return database.idTransferActs.put(record);
  },

  deleteIdTransfer: async (projectId: string) => {
    guardWrite(projectId, 'idKit');
    return database.idTransferActs.delete(projectId);
  },

  listNotices: (projectId?: string) =>
    projectId
      ? database.constructionNotices.where('projectId').equals(projectId).toArray()
      : database.constructionNotices.toArray(),

  saveNotice: async (record: ConstructionNoticeRecord) => {
    guardWrite(record.projectId, 'journals');
    return database.constructionNotices.put(record);
  },

  deleteNotice: async (id: string) => {
    const existing = await database.constructionNotices.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.constructionNotices.delete(id);
  },

  listTestReports: (projectId?: string) =>
    projectId
      ? database.testReports.where('projectId').equals(projectId).toArray()
      : database.testReports.toArray(),

  saveTestReport: async (record: TestReportRecord) => {
    guardWrite(record.projectId, 'tests');
    return database.testReports.put(record);
  },

  deleteTestReport: async (id: string) => {
    const existing = await database.testReports.get(id);
    if (existing) guardWrite(existing.projectId, 'tests');
    return database.testReports.delete(id);
  },

  listInstallLogs: (projectId?: string) =>
    projectId
      ? database.installLogs.where('projectId').equals(projectId).toArray()
      : database.installLogs.toArray(),

  saveInstallLog: async (record: InstallLogEntry) => {
    guardWrite(record.projectId, 'journals');
    return database.installLogs.put(record);
  },

  deleteInstallLog: async (id: string) => {
    const existing = await database.installLogs.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.installLogs.delete(id);
  },

  listSupervisionEntries: (projectId?: string) =>
    projectId
      ? database.supervisionEntries.where('projectId').equals(projectId).toArray()
      : database.supervisionEntries.toArray(),

  saveSupervisionEntry: async (record: SupervisionEntry) => {
    guardWrite(record.projectId, 'journals');
    return database.supervisionEntries.put(record);
  },

  deleteSupervisionEntry: async (id: string) => {
    const existing = await database.supervisionEntries.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.supervisionEntries.delete(id);
  },

  listPrescriptions: (projectId?: string) =>
    projectId
      ? database.prescriptions.where('projectId').equals(projectId).toArray()
      : database.prescriptions.toArray(),

  savePrescription: async (record: PrescriptionRecord) => {
    guardWrite(record.projectId, 'journals');
    return database.prescriptions.put(record);
  },

  deletePrescription: async (id: string) => {
    const existing = await database.prescriptions.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.prescriptions.delete(id);
  },

  listSchedule: (projectId?: string) =>
    projectId
      ? database.ptoScheduleItems.where('projectId').equals(projectId).toArray()
      : database.ptoScheduleItems.toArray(),

  saveSchedule: async (task: WorkScheduleTask) => {
    guardWrite(task.projectId, 'vor');
    return database.ptoScheduleItems.put(task);
  },

  deleteSchedule: async (id: string) => {
    const existing = await database.ptoScheduleItems.get(id);
    if (existing) guardWrite(existing.projectId, 'vor');
    return database.ptoScheduleItems.delete(id);
  },

  listWeldingLogs: (projectId?: string) =>
    projectId
      ? database.weldingLogs.where('projectId').equals(projectId).toArray()
      : database.weldingLogs.toArray(),

  saveWeldingLog: async (entry: WeldingLogEntry) => {
    guardWrite(entry.projectId, 'journals');
    return database.weldingLogs.put(entry);
  },

  deleteWeldingLog: async (id: string) => {
    const existing = await database.weldingLogs.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.weldingLogs.delete(id);
  },

  listDrawingMarkups: (projectId?: string) =>
    projectId
      ? database.drawingMarkups.where('projectId').equals(projectId).toArray()
      : database.drawingMarkups.toArray(),

  saveDrawingMarkup: async (markup: DrawingOverlayMarkup) => {
    guardWrite(markup.projectId, 'journals');
    return database.drawingMarkups.put(markup);
  },

  deleteDrawingMarkup: async (id: string) => {
    const existing = await database.drawingMarkups.get(id);
    if (existing) guardWrite(existing.projectId, 'journals');
    return database.drawingMarkups.delete(id);
  },

  listTtkTemplates: (projectId?: string) =>
    projectId
      ? database.ttkTemplates.where('projectId').equals(projectId).toArray()
      : database.ttkTemplates.toArray(),

  saveTtkTemplate: async (tpl: CustomTtkTemplate) => {
    guardWrite(tpl.projectId, 'kokk');
    return database.ttkTemplates.put(tpl);
  },

  deleteTtkTemplate: async (id: string) => {
    const existing = await database.ttkTemplates.get(id);
    if (existing) guardWrite(existing.projectId, 'kokk');
    return database.ttkTemplates.delete(id);
  },

  listKokkInspections: (projectId?: string) =>
    projectId
      ? database.kokkInspections.where('projectId').equals(projectId).toArray()
      : database.kokkInspections.toArray(),

  saveKokkInspection: async (rec: KokkInspectionRecord) => {
    guardWrite(rec.projectId, 'kokk');
    return database.kokkInspections.put(rec);
  },

  deleteKokkInspection: async (id: string) => {
    const existing = await database.kokkInspections.get(id);
    if (existing) guardWrite(existing.projectId, 'kokk');
    return database.kokkInspections.delete(id);
  },

  listPprDocs: (projectId?: string) =>
    projectId
      ? database.pprDocuments.where('projectId').equals(projectId).toArray()
      : database.pprDocuments.toArray(),

  savePprDoc: async (doc: PprDocumentRecord) => {
    guardWrite(doc.projectId, 'ppr');
    return database.pprDocuments.put(doc);
  },

  deletePprDoc: async (id: string) => {
    const existing = await database.pprDocuments.get(id);
    if (existing) guardWrite(existing.projectId, 'ppr');
    return database.pprDocuments.delete(id);
  },
};
