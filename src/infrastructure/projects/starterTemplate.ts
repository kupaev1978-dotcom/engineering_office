import type { ProjectRegistry } from '../../core/projects/model';
import { saveBuilding, saveElement, saveLevel, saveObject, saveProject } from '../../core/projects/operations';
import type { StructuralModel } from '../../core/structural/model';
import type { LoadAction, LoadCase } from '../../core/loads/model';
import type { StructuralLoadAssignment } from '../../core/structural/loadAssignments';
import type { WorkVolumeItem } from '../../core/pto/model';
import { structuralRepository } from '../database/structuralRepository';
import { loadRepository } from '../database/loadRepository';
import { structuralLoadAssignmentRepository } from '../database/structuralLoadAssignmentRepository';
import { ptoRepository } from '../database/ptoRepository';

/** Создаёт опциональный учебный шаблон объекта только по явному запросу пользователя. */
export async function createStarterProjectTemplate(current: ProjectRegistry): Promise<{
  nextRegistry: ProjectRegistry;
  projectId: string;
}> {
  const suffix = current.projects.length + 1;
  let reg = saveProject(current, {
    code: `УЧ-${String(suffix).padStart(2, '0')}`,
    name: `Учебный объект № ${suffix}`,
    description: 'Типовая однопролётная рама, элементы КЖ/КМ и ведомость ВОР для быстрого ознакомления.',
    status: 'active',
  });
  const project = reg.projects[reg.projects.length - 1];

  reg = saveObject(reg, {
    projectId: project.id,
    name: 'Производственный блок',
    address: 'Учебная стройплощадка',
    description: 'Одноэтажный каркас 6×4 м',
    status: 'active',
  });
  const obj = reg.objects[reg.objects.length - 1];

  reg = saveBuilding(reg, {
    projectId: project.id,
    objectId: obj.id,
    name: 'Корпус 1',
    purpose: 'Производственное здание',
  });
  const bld = reg.buildings[reg.buildings.length - 1];

  reg = saveLevel(reg, {
    projectId: project.id,
    buildingId: bld.id,
    name: 'Отм. 0.000',
    elevationMm: 0,
    order: 0,
  });
  const lvl = reg.levels[reg.levels.length - 1];

  reg = saveElement(reg, {
    projectId: project.id,
    buildingId: bld.id,
    levelId: lvl.id,
    code: 'ФМ-1',
    name: 'Фундамент монолитный',
    elementType: 'foundation',
  });
  const elFoot = reg.elements[reg.elements.length - 1];

  reg = saveElement(reg, {
    projectId: project.id,
    buildingId: bld.id,
    levelId: lvl.id,
    code: 'К-1',
    name: 'Стойка стальная 25К1',
    elementType: 'column',
  });

  reg = saveElement(reg, {
    projectId: project.id,
    buildingId: bld.id,
    levelId: lvl.id,
    code: 'Б-1',
    name: 'Ригель 25Б1',
    elementType: 'beam',
  });

  const ts = new Date().toISOString();
  const uid = () => crypto.randomUUID();
  const modelId = uid();
  const nA = uid(), nB = uid(), nC = uid(), nD = uid();
  const mAB = uid(), mBC = uid(), mCD = uid();

  const model: StructuralModel = {
    id: modelId,
    projectId: project.id,
    name: 'Рама 6×4 м (шаблон)',
    description: 'П-образная стальная рама с защемлёнными опорами',
    nodes: [
      { id: nA, modelId, name: 'A (низ)', x: 0, y: 0, z: 0, createdAt: ts, updatedAt: ts },
      { id: nB, modelId, name: 'B (верх)', x: 0, y: 4, z: 0, createdAt: ts, updatedAt: ts },
      { id: nC, modelId, name: 'C (верх)', x: 6, y: 4, z: 0, createdAt: ts, updatedAt: ts },
      { id: nD, modelId, name: 'D (низ)', x: 6, y: 0, z: 0, createdAt: ts, updatedAt: ts },
    ],
    members: [
      { id: mAB, modelId, name: 'Стойка A-B', startNodeId: nA, endNodeId: nB, kind: 'beam', materialName: 'Сталь конструкционная', elasticModulusMPa: 206000, areaMm2: 7960, inertiaMm4: 87480000, createdAt: ts, updatedAt: ts },
      { id: mBC, modelId, name: 'Ригель B-C', startNodeId: nB, endNodeId: nC, kind: 'beam', materialName: 'Сталь конструкционная', elasticModulusMPa: 206000, areaMm2: 3270, inertiaMm4: 35410000, createdAt: ts, updatedAt: ts },
      { id: mCD, modelId, name: 'Стойка C-D', startNodeId: nC, endNodeId: nD, kind: 'beam', materialName: 'Сталь конструкционная', elasticModulusMPa: 206000, areaMm2: 7960, inertiaMm4: 87480000, createdAt: ts, updatedAt: ts },
    ],
    supports: [
      { id: uid(), modelId, nodeId: nA, kind: 'fixed', ux: true, uy: true, uz: true, rx: true, ry: true, rz: true, createdAt: ts, updatedAt: ts },
      { id: uid(), modelId, nodeId: nD, kind: 'fixed', ux: true, uy: true, uz: true, rx: true, ry: true, rz: true, createdAt: ts, updatedAt: ts },
    ],
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
  };

  const lcId = uid();
  const loadCase: LoadCase = {
    id: lcId,
    projectId: project.id,
    name: 'Снеговая + собств. вес',
    kind: 'variable',
    description: 'Учебная нагрузка на ригель',
    normDocumentId: null,
    normReference: 'Шаблон',
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
  };
  const actId = uid();
  const action: LoadAction = {
    id: actId,
    loadCaseId: lcId,
    projectId: project.id,
    elementId: null,
    name: 'Нагрузка на ригель q',
    distribution: 'line',
    value: 15,
    unit: 'kN/m',
    axis: 'y',
    sign: -1,
    sourceReference: 'Шаблон',
    note: '',
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
  };
  const asgId = uid();
  const assignment: StructuralLoadAssignment = {
    id: asgId,
    projectId: project.id,
    structuralModelId: modelId,
    loadCaseId: lcId,
    loadActionId: actId,
    targetKind: 'member',
    targetId: mBC,
    assignmentKind: 'member-line-load',
    sourceValue: 15,
    sourceUnit: 'kN/m',
    value: 15,
    unit: 'kN/m',
    axis: 'y',
    sign: -1,
    sourceName: action.name,
    sourceRevision: 1,
    note: '',
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
  };

  const vorItem: WorkVolumeItem = {
    id: uid(),
    projectId: project.id,
    elementId: elFoot.id,
    code: 'ВОР-1',
    name: 'Бетонирование фундаментов ФМ-1 (B25)',
    unitLabel: 'м³',
    plannedQuantity: 12,
    completedQuantity: 6,
    normativeMaterialQty: 12.2,
    actualMaterialQty: 6.1,
    unitRateCost: 7500,
    sourceSolidId: null,
    sourceSolidRevision: null,
    note: 'Учебная позиция',
    createdAt: ts,
    updatedAt: ts,
    revision: 1,
  };

  await structuralRepository.save(model, { id: uid(), modelId, revision: 1, snapshot: model, createdAt: ts });
  await loadRepository.saveCase(loadCase, { id: uid(), loadCaseId: lcId, revision: 1, snapshot: loadCase, createdAt: ts });
  await loadRepository.saveAction(action, { id: uid(), loadActionId: actId, revision: 1, snapshot: action, createdAt: ts });
  await structuralLoadAssignmentRepository.save(assignment, { id: uid(), assignmentId: asgId, revision: 1, snapshot: assignment, createdAt: ts });
  await ptoRepository.saveWorkItem(vorItem);

  return { nextRegistry: reg, projectId: project.id };
}
