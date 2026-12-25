import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PLAN_PAGE_FORMATS,
  addPlanPin,
  buildPlanCalibration,
  buildPlanPhotoMeta,
  comparePlanVersions,
  createPlanMarkup,
  createPlanSheetMeta,
  findPinInspection,
  groupPlanVersions,
  listPlanVersions,
  mergeTransferredPins,
  metersPerNormWidth,
  planFileKind,
  planMeasureMeters,
  planNameFromFileName,
  planNormDistance,
  planPageAspect,
  planPinLabel,
  planPinStatusLabel,
  planScaleBar,
  planSheetWidthMeters,
  removePlanPin,
  resolvePlanMarkup,
  suggestNextVersionLabel,
  transferPinsToNewVersion,
  updatePlanPin,
  orderedPlanPins,
} from '../src/core/pto/planMarkup';
import type { DrawingOverlayMarkup, FieldAttachment, FieldInspectionRecord, PlanSheetMeta } from '../src/core/pto/model';
import { database } from '../src/infrastructure/database/database';
import { ptoRepository } from '../src/infrastructure/database/ptoRepository';
import { createBackup, readBackup } from '../src/infrastructure/backup/backupService';
import { bytesToBase64, sha256Hex } from '../src/infrastructure/media/imageCompression';

const ts = '2026-06-20T00:00:00.000Z';

afterEach(async () => { await database.delete({ disableAutoOpen: false }); });

function planMeta(extra: Partial<PlanSheetMeta> = {}): PlanSheetMeta {
  return createPlanSheetMeta({
    groupId: extra.groupId ?? 'plan-group-1',
    name: extra.name ?? 'План 3 этажа',
    versionLabel: extra.versionLabel ?? 'Р-1',
    pageCount: extra.pageCount ?? 2,
    pageAspect: extra.pageAspect ?? 1.414,
    note: extra.note,
    importedAt: extra.importedAt ?? ts,
  });
}

function markupWithPins(plan: PlanSheetMeta, attachmentId: string): DrawingOverlayMarkup {
  const base = createPlanMarkup({ projectId: 'pr1', attachmentId, plan, now: ts });
  const first = addPlanPin(base, {
    xNorm: 0.2,
    yNorm: 0.2,
    text: 'Защитный слой арматуры',
    severity: 'defect',
    page: 1,
    inspectionId: 'insp-1',
    photoIds: ['photo-1'],
    now: ts,
  });
  const second = addPlanPin(first.markup, {
    xNorm: 0.5,
    yNorm: 0.5,
    text: 'Трещина в стене',
    severity: 'defect',
    page: 1,
    now: ts,
  });
  return second.markup;
}

describe('планы-подложки: версии, пины, масштаб и сравнение редакций', () => {
  it('определяет формат листа, имя плана и метаданные версии', () => {
    expect(PLAN_PAGE_FORMATS.length).toBeGreaterThanOrEqual(8);
    expect(planPageAspect('a1-landscape')).toBeCloseTo(841 / 594, 5);
    expect(planPageAspect('a4-portrait')).toBeCloseTo(210 / 297, 5);
    expect(planFileKind('application/pdf', 'plan.pdf')).toBe('pdf');
    expect(planFileKind('image/png', 'scan.png')).toBe('image');
    expect(planFileKind('', 'план_этажа.PDF')).toBe('pdf');
    expect(planFileKind('text/plain', 'notes.txt')).toBe('other');
    expect(planNameFromFileName('План_3_этажа.pdf')).toBe('План 3 этажа');

    const meta = planMeta();
    expect(meta.name).toBe('План 3 этажа');
    expect(meta.versionLabel).toBe('Р-1');
    expect(meta.pageCount).toBe(2);
    expect(meta.pageAspect).toBeCloseTo(1.414, 3);
    expect(() => createPlanSheetMeta({ groupId: 'g', name: '  ', pageAspect: 1 })).toThrow();
    expect(createPlanSheetMeta({ groupId: 'g', name: 'План', pageAspect: 99, pageCount: 0 }).pageCount).toBe(1);
    expect(createPlanSheetMeta({ groupId: 'g', name: 'План', pageAspect: 99 }).pageAspect).toBe(1);
  });

  it('подбирает следующую метку версии', () => {
    expect(suggestNextVersionLabel([])).toBe('Р-1');
    expect(suggestNextVersionLabel(['Р-1'])).toBe('Р-2');
    expect(suggestNextVersionLabel(['Р-1', 'Р-3'])).toBe('Р-4');
    expect(suggestNextVersionLabel(['Изм. 2'])).toBe('Изм. 3');
    expect(suggestNextVersionLabel(['черновик'])).toBe('Р-2');
  });

  it('ставит, двигает и удаляет пины с координатами страницы', () => {
    const plan = planMeta();
    const markup = createPlanMarkup({ projectId: 'pr1', attachmentId: 'plan-1', plan, now: ts });
    expect(markup.planGroupId).toBe('plan-group-1');
    expect(markup.pageCount).toBe(2);
    expect(markup.revision).toBe(1);

    const added = addPlanPin(markup, {
      xNorm: 1.4,
      yNorm: -0.2,
      text: 'Замечание',
      severity: 'defect',
      page: 5,
      author: 'Иванов И.И.',
      now: ts,
    });
    expect(added.pin.xNorm).toBe(1);
    expect(added.pin.yNorm).toBe(0);
    expect(added.pin.page).toBe(2);
    expect(added.pin.number).toBe(1);
    expect(added.markup.annotations).toHaveLength(1);

    const second = addPlanPin(added.markup, { xNorm: 0.4, yNorm: 0.6, text: 'Примечание', severity: 'info', page: 1, now: ts });
    expect(second.pin.number).toBe(2);
    expect(orderedPlanPins(second.markup).map(pin => pin.number)).toEqual([1, 2]);

    const moved = updatePlanPin(second.markup, second.pin.id, {
      xNorm: 0.9,
      yNorm: 0.1,
      text: 'Уточнённый текст',
      inspectionId: 'insp-7',
      photoIds: ['photo-1', 'photo-2'],
    });
    const movedPin = moved.annotations.find(pin => pin.id === second.pin.id)!;
    expect(movedPin.xNorm).toBe(0.9);
    expect(movedPin.text).toBe('Уточнённый текст');
    expect(movedPin.inspectionId).toBe('insp-7');
    expect(movedPin.photoIds).toEqual(['photo-1', 'photo-2']);

    const removed = removePlanPin(moved, moved.annotations[0].id);
    expect(removed.annotations).toHaveLength(1);
    expect(removed.annotations[0].number).toBe(1);
    expect(removePlanPin(removed, 'missing')).toBe(removed);
  });

  it('группирует версии плана и находит разметку листа', () => {
    const meta = planMeta();
    const attachments: FieldAttachment[] = [
      {
        id: 'plan-1', projectId: 'pr1', ownerKind: 'plan', ownerId: meta.groupId,
        fileName: 'plan.pdf', mimeType: 'application/pdf', sizeBytes: 10, sha256: 'a', dataBase64: '', createdAt: ts, plan: meta,
      },
      {
        id: 'plan-2', projectId: 'pr1', ownerKind: 'plan', ownerId: meta.groupId,
        fileName: 'plan-r2.pdf', mimeType: 'application/pdf', sizeBytes: 12, sha256: 'b', dataBase64: '', createdAt: ts,
        plan: planMeta({ versionLabel: 'Р-2', importedAt: '2026-06-21T00:00:00.000Z' }),
      },
      {
        id: 'draw-1', projectId: 'pr1', ownerKind: 'drawing', ownerId: 'pr1',
        fileName: 'sheet.pdf', mimeType: 'application/pdf', sizeBytes: 8, sha256: 'c', dataBase64: '', createdAt: ts,
      },
    ];
    const markup = markupWithPins(meta, 'plan-1');
    const markups = [markup];
    const versions = listPlanVersions(attachments, markups);
    expect(versions).toHaveLength(2);
    expect(versions[0].attachment.id).toBe('plan-1');
    expect(versions[0].pinCount).toBe(2);
    expect(versions[1].plan.versionLabel).toBe('Р-2');
    const groups = groupPlanVersions(attachments, markups);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('План 3 этажа');
    expect(groups[0].versions.map(version => version.plan.versionLabel)).toEqual(['Р-1', 'Р-2']);
    expect(resolvePlanMarkup('pr1', attachments[0], markups).id).toBe(markup.id);
    const created = resolvePlanMarkup('pr1', attachments[1], markups);
    expect(created.attachmentId).toBe('plan-2');
    expect(created.planGroupId).toBe('plan-group-1');
  });

  it('переносит пины в новую версию и объединяет их без дублей', () => {
    const previousPlan = planMeta({ pageCount: 2 });
    const previous = markupWithPins(previousPlan, 'plan-old');
    previous.calibration = { x1Norm: 0, y1Norm: 0, x2Norm: 0.5, y2Norm: 0, meters: 10 };
    previous.annotations[1] = { ...previous.annotations[1], page: 2 };
    const nextPlan = planMeta({ versionLabel: 'Р-2', pageCount: 1 });
    const transferred = transferPinsToNewVersion({
      previous,
      nextAttachmentId: 'plan-new',
      nextPlan,
      now: ts,
    });
    expect(transferred.attachmentId).toBe('plan-new');
    expect(transferred.planGroupId).toBe('plan-group-1');
    expect(transferred.versionLabel).toBe('Р-2');
    expect(transferred.previousAttachmentId).toBe('plan-old');
    expect(transferred.revision).toBe(1);
    expect(transferred.annotations).toHaveLength(2);
    expect(transferred.annotations.every(pin => pin.page === 1)).toBe(true);
    expect(transferred.annotations[0].inspectionId).toBe('insp-1');
    expect(transferred.annotations[0].photoIds).toEqual(['photo-1']);
    expect(transferred.annotations[0].id).not.toBe(previous.annotations[0].id);
    expect(transferred.calibration).toEqual(previous.calibration);

    const merged = mergeTransferredPins({ source: previous, target: transferred, targetPlan: nextPlan, now: ts });
    expect(merged.transferred).toBe(0);
    expect(merged.skipped).toBe(2);
    expect(merged.markup.annotations).toHaveLength(2);
    expect(merged.markup).toBe(transferred);

    const emptyTarget = createPlanMarkup({ projectId: 'pr1', attachmentId: 'plan-new', plan: nextPlan, now: ts });
    const filled = mergeTransferredPins({ source: previous, target: emptyTarget, targetPlan: nextPlan, now: ts });
    expect(filled.transferred).toBe(2);
    expect(filled.skipped).toBe(0);
    expect(filled.markup.annotations).toHaveLength(2);
  });

  it('сравнивает редакции: добавленные, удалённые и смещённые пины', () => {
    const plan = planMeta({ pageCount: 2 });
    const older = createPlanMarkup({ projectId: 'pr1', attachmentId: 'old', plan, now: ts });
    let olderMarkup = older;
    olderMarkup = addPlanPin(olderMarkup, { xNorm: 0.2, yNorm: 0.2, text: 'Связанное', inspectionId: 'i-1', page: 1, now: ts }).markup;
    olderMarkup = addPlanPin(olderMarkup, { xNorm: 0.5, yNorm: 0.5, text: 'Трещина', page: 1, now: ts }).markup;
    olderMarkup = addPlanPin(olderMarkup, { xNorm: 0.1, yNorm: 0.1, text: 'Пятно', page: 1, now: ts }).markup;
    olderMarkup = addPlanPin(olderMarkup, { xNorm: 0.8, yNorm: 0.8, text: 'Переезд страницы', page: 1, now: ts }).markup;

    const newer = createPlanMarkup({ projectId: 'pr1', attachmentId: 'new', plan: { ...plan, versionLabel: 'Р-2' }, now: ts });
    let newerMarkup = newer;
    newerMarkup = addPlanPin(newerMarkup, { xNorm: 0.2, yNorm: 0.2, text: 'Связанное', inspectionId: 'i-1', page: 1, now: ts }).markup;
    newerMarkup = addPlanPin(newerMarkup, { xNorm: 0.6, yNorm: 0.5, text: 'Трещина', page: 1, now: ts }).markup;
    newerMarkup = addPlanPin(newerMarkup, { xNorm: 0.8, yNorm: 0.8, text: 'Переезд страницы', page: 2, now: ts }).markup;
    newerMarkup = addPlanPin(newerMarkup, { xNorm: 0.3, yNorm: 0.7, text: 'Скол', page: 1, now: ts }).markup;

    const diff = comparePlanVersions(olderMarkup, newerMarkup, 1.4, 1.4);
    expect(diff.olderCount).toBe(4);
    expect(diff.newerCount).toBe(4);
    expect(diff.unchanged).toBe(1);
    expect(diff.added.map(pin => pin.text)).toEqual(['Скол']);
    expect(diff.removed.map(pin => pin.text)).toEqual(['Пятно']);
    expect(diff.moved).toHaveLength(2);
    expect(diff.moved.find(item => item.newer.text === 'Трещина')!.pageChanged).toBe(false);
    expect(diff.moved.find(item => item.newer.text === 'Трещина')!.distanceNorm).toBeGreaterThan(0.05);
    expect(diff.moved.find(item => item.newer.text === 'Переезд страницы')!.pageChanged).toBe(true);

    const sameCoords = comparePlanVersions(
      { ...olderMarkup, annotations: olderMarkup.annotations.slice(0, 1) },
      { ...newerMarkup, annotations: newerMarkup.annotations.slice(0, 1) },
      1.4,
      1.4,
    );
    expect(sameCoords.unchanged).toBe(1);
  });

  it('калибрует масштаб, считает расстояния и масштабную линейку с учётом пропорций листа', () => {
    expect(planNormDistance(0, 0, 0.5, 0.5, 1)).toBeCloseTo(Math.hypot(0.5, 0.5), 6);
    const aspect = 2;
    expect(planNormDistance(0, 0, 0, 0.5, aspect)).toBeCloseTo(0.25, 6);

    expect(buildPlanCalibration({ x1Norm: 0, y1Norm: 0, x2Norm: 0, y2Norm: 0, meters: 5 })).toBeNull();
    expect(buildPlanCalibration({ x1Norm: 0, y1Norm: 0, x2Norm: 0.5, y2Norm: 0, meters: 0 })).toBeNull();
    const calibration = buildPlanCalibration({ x1Norm: 0, y1Norm: 0, x2Norm: 0, y2Norm: 0.5, meters: 5 });
    expect(calibration).not.toBeNull();
    expect(metersPerNormWidth(calibration, aspect)).toBeCloseTo(20, 6);
    expect(planSheetWidthMeters(calibration, aspect)).toBeCloseTo(20, 6);
    expect(planMeasureMeters(calibration, aspect, { xNorm: 0, yNorm: 0 }, { xNorm: 0, yNorm: 1 })).toBeCloseTo(10, 6);
    expect(planMeasureMeters(calibration, aspect, { xNorm: 0, yNorm: 0 }, { xNorm: 1, yNorm: 0 })).toBeCloseTo(20, 6);
    expect(planMeasureMeters(null, aspect, { xNorm: 0, yNorm: 0 }, { xNorm: 1, yNorm: 0 })).toBeNull();
    const bar = planScaleBar(calibration, aspect);
    expect(bar).not.toBeNull();
    expect(bar!.meters).toBe(5);
    expect(bar!.fraction).toBeCloseTo(0.25, 6);
  });

  it('связывает пин с замечанием журнала и формирует метаданные фото', () => {
    const plan = planMeta();
    const base = createPlanMarkup({ projectId: 'pr1', attachmentId: 'plan-1', plan, now: ts });
    const { markup, pin } = addPlanPin(base, { xNorm: 0.3, yNorm: 0.4, text: 'Оси 2–4', inspectionId: 'insp-1', page: 1, now: ts });
    const inspection: FieldInspectionRecord = {
      id: 'insp-1', projectId: 'pr1', elementId: null, kind: 'defect', title: 'Защитный слой арматуры',
      locationAxis: 'Оси 2–4', description: '', normativeRef: '', responsible: '', dueDate: null,
      status: 'in_progress', attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
    };
    expect(findPinInspection(pin, [inspection])?.title).toBe('Защитный слой арматуры');
    expect(planPinLabel(pin, [inspection])).toBe('Защитный слой арматуры');
    expect(planPinStatusLabel(pin, [inspection])).toBe('В работе');
    expect(planPinLabel(markup.annotations[0], [])).toBe('Оси 2–4');

    const photoMeta = buildPlanPhotoMeta(plan, pin, 'Трещина у оси 2', ts);
    expect(photoMeta.album).toBe('План: План 3 этажа');
    expect(photoMeta.axis).toContain('Р-1');
    expect(photoMeta.axis).toContain('стр. 1');
    expect(photoMeta.comment).toBe('Трещина у оси 2');
    expect(photoMeta.capturedAt).toBe(ts);
  });

  it('сохраняет план, пины и фото в IndexedDB и переносит их в резервную копию', async () => {
    const registry = {
      projects: [{
        id: 'pr1', code: 'УЧ-01', name: 'ЖК Север', description: '', status: 'active' as const,
        defaultUnitSystem: 'metric' as const, createdAt: ts, updatedAt: ts,
      }],
      objects: [], buildings: [], levels: [], elements: [],
    };
    const plan = planMeta();
    const planBytes = new TextEncoder().encode('%PDF-1.4 test');
    const planAttachment: FieldAttachment = {
      id: 'plan-att-1',
      projectId: 'pr1',
      ownerKind: 'plan',
      ownerId: plan.groupId,
      fileName: 'plan-stage3.pdf',
      mimeType: 'application/pdf',
      sizeBytes: planBytes.length,
      sha256: await sha256Hex(planBytes),
      dataBase64: bytesToBase64(planBytes),
      createdAt: ts,
      plan,
    };
    const markup = markupWithPins(plan, planAttachment.id);
    markup.id = 'markup-1';
    markup.revision = 1;
    const inspection: FieldInspectionRecord = {
      id: 'insp-1', projectId: 'pr1', elementId: null, kind: 'defect', title: 'Защитный слой арматуры',
      locationAxis: 'План 3 этажа · Р-1 · стр. 1', description: '', normativeRef: '', responsible: '',
      dueDate: null, status: 'open', attachmentIds: [], createdAt: ts, updatedAt: ts, revision: 1,
    };
    const photoBytes = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0, 0x00]);
    const photo: FieldAttachment = {
      id: 'photo-1',
      projectId: 'pr1',
      ownerKind: 'photo',
      ownerId: inspection.id,
      fileName: 'photo.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: photoBytes.length,
      sha256: await sha256Hex(photoBytes),
      dataBase64: bytesToBase64(photoBytes),
      createdAt: ts,
    };
    await ptoRepository.saveAttachment(planAttachment);
    await ptoRepository.saveAttachment(photo);
    await ptoRepository.saveDrawingMarkup(markup);
    await ptoRepository.saveInspection(inspection);

    const versions = listPlanVersions(await ptoRepository.listAttachments('pr1'), await ptoRepository.listDrawingMarkups('pr1'));
    expect(versions).toHaveLength(1);
    expect(versions[0].pinCount).toBe(2);
    expect(versions[0].plan.versionLabel).toBe('Р-1');

    const restored = await readBackup(await createBackup(registry));
    const restoredPlan = restored.fieldAttachments.find(item => item.id === 'plan-att-1');
    expect(restoredPlan?.plan?.name).toBe('План 3 этажа');
    expect(restoredPlan?.plan?.pageCount).toBe(2);
    expect(restored.fieldAttachments.find(item => item.id === 'photo-1')?.mimeType).toBe('image/jpeg');
    const restoredMarkup = restored.drawingMarkups.find(item => item.id === 'markup-1');
    expect(restoredMarkup?.annotations).toHaveLength(2);
    expect(restoredMarkup?.annotations[0].inspectionId).toBe('insp-1');
    expect(restoredMarkup?.annotations[0].photoIds).toEqual(['photo-1']);
    expect(restoredMarkup?.annotations[0].page).toBe(1);
    expect(restoredMarkup?.planGroupId).toBe(plan.groupId);
    expect(restored.fieldInspections[0].title).toBe('Защитный слой арматуры');

    await ptoRepository.deleteDrawingMarkup('markup-1');
    await ptoRepository.deleteAttachment('plan-att-1');
    const remaining = listPlanVersions(await ptoRepository.listAttachments('pr1'), await ptoRepository.listDrawingMarkups('pr1'));
    expect(remaining.some(version => version.attachment.id === 'plan-att-1')).toBe(false);
  });
});
