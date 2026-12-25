import type { ProjectRegistry } from '../../core/projects/model';
import { saveBuilding, saveElement, saveLevel, saveObject, saveProject } from '../../core/projects/operations';
import {
  buildStarterKitParticipants,
  buildStarterKitRecords,
  describeStarterKitResult,
  getStarterKit,
} from '../../core/projects/starterKits';
import { ptoRepository } from '../database/ptoRepository';

export interface StarterKitProjectResult {
  nextRegistry: ProjectRegistry;
  projectId: string;
  kitId: string;
  kitName: string;
  summary: string;
}

/** Подбирает свободный шифр и название проекта для повторного создания того же набора. */
function uniqueProjectIdentity(current: ProjectRegistry, baseCode: string, baseName: string): { code: string; name: string } {
  let suffix = 1;
  let code = baseCode;
  let name = baseName;
  const taken = (value: string) => current.projects.some(project => project.code.trim().toLowerCase() === value.trim().toLowerCase());
  while (taken(code)) {
    suffix += 1;
    code = `${baseCode}-${suffix}`;
    name = `${baseName} (${suffix})`;
  }
  return { code, name };
}

/**
 * Создаёт проект из стартового набора: структуру объекта, ВОР, календарный график,
 * карты КОКК с результатами, ППР с заполненными разделами, исполнительные акты,
 * протоколы испытаний, ЖВК, извещения и замечания.
 */
export async function createStarterKitProject(
  current: ProjectRegistry,
  kitId: string,
): Promise<StarterKitProjectResult> {
  const kit = getStarterKit(kitId);
  if (!kit) throw new Error('Стартовый набор не найден.');

  const identity = uniqueProjectIdentity(current, kit.code, kit.name);
  let registry = saveProject(current, {
    code: identity.code,
    name: identity.name,
    description: kit.description,
    status: 'active',
  });
  const project = registry.projects[registry.projects.length - 1];

  registry = saveObject(registry, {
    projectId: project.id,
    name: kit.objectName,
    address: kit.address,
    description: kit.description,
    status: 'active',
  });
  const object = registry.objects[registry.objects.length - 1];

  registry = saveBuilding(registry, {
    projectId: project.id,
    objectId: object.id,
    name: kit.building.name,
    purpose: kit.building.purpose,
  });
  const building = registry.buildings[registry.buildings.length - 1];

  const levelIds = new Map<string, string>();
  for (const [index, level] of kit.levels.entries()) {
    registry = saveLevel(registry, {
      projectId: project.id,
      buildingId: building.id,
      name: level.name,
      elevationMm: level.elevationMm,
      order: index,
    });
    const created = registry.levels[registry.levels.length - 1];
    levelIds.set(level.name, created.id);
  }

  for (const element of kit.elements) {
    registry = saveElement(registry, {
      projectId: project.id,
      buildingId: building.id,
      levelId: element.level ? levelIds.get(element.level) ?? null : null,
      code: element.code,
      name: element.name,
      elementType: element.type,
    });
  }

  const elements = registry.elements
    .filter(element => element.projectId === project.id)
    .map(element => ({ id: element.id, code: element.code, name: element.name }));
  const participants = buildStarterKitParticipants(project.id, kit.objectName);
  const records = buildStarterKitRecords(kit, {
    projectId: project.id,
    projectCode: identity.code,
    projectName: identity.name,
    objectName: kit.objectName,
    objectAddress: kit.address,
    elements,
    participants,
  });

  await ptoRepository.saveParticipantsTemplate(participants);
  if (records.workItems.length) await ptoRepository.bulkSaveWorkItems(records.workItems);
  for (const task of records.scheduleTasks) await ptoRepository.saveSchedule(task);
  for (const kokk of records.kokkInspections) await ptoRepository.saveKokkInspection(kokk);
  for (const ppr of records.pprDocuments) await ptoRepository.savePprDoc(ppr);
  for (const act of records.acts) await ptoRepository.saveAct(act);
  for (const report of records.testReports) await ptoRepository.saveTestReport(report);
  for (const batch of records.batches) await ptoRepository.saveBatch(batch);
  for (const notice of records.notices) await ptoRepository.saveNotice(notice);
  for (const inspection of records.inspections) await ptoRepository.saveInspection(inspection);

  return {
    nextRegistry: registry,
    projectId: project.id,
    kitId: kit.id,
    kitName: kit.name,
    summary: describeStarterKitResult(kit),
  };
}
