import { projectRepository } from './projectRepository';
import { ptoRepository } from './ptoRepository';
import { calculationRepository } from './calculationRepository';
import {
  buildProjectSearchIndex,
  buildProjectSearchRecords,
  type ProjectSearchIndex,
} from '../../core/search/projectSearch';

/**
 * Читает данные всех проектов из локальной базы и собирает поисковый индекс.
 * Файлы вложений при этом не покидают устройство: берутся только имена и связи.
 */
async function readProjectSearchIndex(): Promise<ProjectSearchIndex> {
  const [
    registry,
    workItems,
    inspections,
    kokkInspections,
    acts,
    testReports,
    notices,
    weldingLogs,
    installLogs,
    geodetic,
    batches,
    pourLogs,
    schedule,
    calculations,
    attachments,
  ] = await Promise.all([
    projectRepository.load(),
    ptoRepository.listWorkItems(),
    ptoRepository.listInspections(),
    ptoRepository.listKokkInspections(),
    ptoRepository.listActs(),
    ptoRepository.listTestReports(),
    ptoRepository.listNotices(),
    ptoRepository.listWeldingLogs(),
    ptoRepository.listInstallLogs(),
    ptoRepository.listGeodetic(),
    ptoRepository.listBatches(),
    ptoRepository.listPourLogs(),
    ptoRepository.listSchedule(),
    calculationRepository.list(),
    ptoRepository.listAttachments(),
  ]);

  const records = buildProjectSearchRecords({
    projects: registry.projects,
    elements: registry.elements,
    workItems,
    inspections,
    kokkInspections,
    acts,
    testReports,
    notices,
    weldingLogs,
    installLogs,
    geodetic,
    batches,
    pourLogs,
    schedule,
    calculations,
    attachments: attachments.map(({ id, projectId, ownerKind, ownerId, fileName, sizeBytes, createdAt }) => ({
      id,
      projectId,
      ownerKind,
      ownerId,
      fileName,
      sizeBytes,
      createdAt,
    })),
  });
  return buildProjectSearchIndex(records);
}

export async function loadProjectSearchIndex(): Promise<ProjectSearchIndex> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await readProjectSearchIndex();
    } catch (error) {
      // На холодном старте IndexedDB иногда отвечает с задержкой — одна повторная попытка.
      lastError = error;
      if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Не удалось прочитать локальную базу данных.');
}
