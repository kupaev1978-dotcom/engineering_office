import {
  INSPECTION_STATUS_LABELS,
  type DrawingAnnotationPin,
  type DrawingOverlayMarkup,
  type FieldAttachment,
  type FieldInspectionRecord,
  type PhotoCaptureMeta,
  type PlanCalibration,
  type PlanSheetMeta,
} from './model';

/** Допустимое смещение пина между версиями, доля ширины листа. */
export const PLAN_PIN_MOVE_TOLERANCE = 0.005;

export type PlanPageFormatId =
  | 'a4-portrait' | 'a4-landscape'
  | 'a3-portrait' | 'a3-landscape'
  | 'a2-portrait' | 'a2-landscape'
  | 'a1-portrait' | 'a1-landscape';

export interface PlanPageFormat {
  id: PlanPageFormatId;
  label: string;
  /** Соотношение сторон страницы (ширина / высота). */
  aspect: number;
}

export const PLAN_PAGE_FORMATS: readonly PlanPageFormat[] = [
  { id: 'a4-portrait', label: 'A4 книжный (210×297)', aspect: 210 / 297 },
  { id: 'a4-landscape', label: 'A4 альбомный (297×210)', aspect: 297 / 210 },
  { id: 'a3-portrait', label: 'A3 книжный (297×420)', aspect: 297 / 420 },
  { id: 'a3-landscape', label: 'A3 альбомный (420×297)', aspect: 420 / 297 },
  { id: 'a2-portrait', label: 'A2 книжный (420×594)', aspect: 420 / 594 },
  { id: 'a2-landscape', label: 'A2 альбомный (594×420)', aspect: 594 / 420 },
  { id: 'a1-portrait', label: 'A1 книжный (594×841)', aspect: 594 / 841 },
  { id: 'a1-landscape', label: 'A1 альбомный (841×594)', aspect: 841 / 594 },
];

export function planPageFormat(id: PlanPageFormatId): PlanPageFormat {
  return PLAN_PAGE_FORMATS.find(format => format.id === id) ?? PLAN_PAGE_FORMATS[1];
}

export function planPageAspect(id: PlanPageFormatId): number {
  return planPageFormat(id).aspect;
}

export function planFileKind(mimeType: string, fileName: string): 'pdf' | 'image' | 'other' {
  const mime = (mimeType || '').toLowerCase();
  const name = (fileName || '').toLowerCase();
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|bmp|gif|heic)$/.test(name)) return 'image';
  return 'other';
}

/** Имя плана по имени файла без расширения. */
export function planNameFromFileName(fileName: string): string {
  const clean = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return clean || 'План';
}

export function createPlanSheetMeta(args: {
  groupId: string;
  name: string;
  versionLabel?: string;
  pageCount?: number;
  pageAspect: number;
  note?: string;
  importedAt?: string;
  importedBy?: string;
}): PlanSheetMeta {
  const groupId = args.groupId.trim();
  if (!groupId) throw new Error('Не указан идентификатор плана.');
  const name = args.name.trim();
  if (!name) throw new Error('Укажите название плана.');
  const versionLabel = args.versionLabel?.trim() || 'Р-1';
  const aspect = Number.isFinite(args.pageAspect) && args.pageAspect > 0.2 && args.pageAspect < 5 ? args.pageAspect : 1;
  const pageCount = Math.max(1, Math.min(99, Math.round(Number.isFinite(args.pageCount) ? args.pageCount! : 1)));
  return {
    groupId,
    name,
    versionLabel,
    pageCount,
    pageAspect: aspect,
    importedAt: args.importedAt ?? new Date().toISOString(),
    importedBy: args.importedBy ?? '',
    note: args.note ?? '',
  };
}

/** Следующая метка версии по списку существующих: «Р-1» → «Р-2», «Изм. 2» → «Изм. 3». */
export function suggestNextVersionLabel(labels: readonly string[]): string {
  let maxNumber = 0;
  let prefix = 'Р-';
  for (const label of labels) {
    const match = /^(.*?)(\d+)\s*$/.exec(label.trim());
    if (!match) continue;
    const value = Number(match[2]);
    if (Number.isFinite(value) && value > maxNumber) {
      maxNumber = value;
      prefix = match[1] || 'Р-';
    }
  }
  if (maxNumber > 0) return `${prefix}${maxNumber + 1}`;
  return labels.length > 0 ? `Р-${labels.length + 1}` : 'Р-1';
}

export function planMetaOfAttachment(attachment: FieldAttachment | null | undefined): PlanSheetMeta | null {
  if (!attachment || attachment.ownerKind !== 'plan' || !attachment.plan) return null;
  return attachment.plan;
}

export interface PlanVersionEntry {
  attachment: FieldAttachment;
  plan: PlanSheetMeta;
  markup: DrawingOverlayMarkup | null;
  pinCount: number;
}

export interface PlanGroup {
  groupId: string;
  name: string;
  versions: PlanVersionEntry[];
}

/** Все версии планов проекта (без файлов-подложек, не являющихся планами). */
export function listPlanVersions(
  attachments: readonly FieldAttachment[],
  markups: readonly DrawingOverlayMarkup[],
): PlanVersionEntry[] {
  return attachments
    .filter(attachment => attachment.ownerKind === 'plan' && attachment.plan)
    .map(attachment => {
      const plan = attachment.plan!;
      const markup = markups.find(item => item.attachmentId === attachment.id) ?? null;
      return { attachment, plan, markup, pinCount: markup?.annotations.length ?? 0 };
    })
    .sort((left, right) =>
      (left.plan.importedAt ?? left.attachment.createdAt).localeCompare(right.plan.importedAt ?? right.attachment.createdAt)
      || left.attachment.id.localeCompare(right.attachment.id));
}

export function groupPlanVersions(
  attachments: readonly FieldAttachment[],
  markups: readonly DrawingOverlayMarkup[],
): PlanGroup[] {
  const versions = listPlanVersions(attachments, markups);
  const groups = new Map<string, PlanGroup>();
  for (const version of versions) {
    const group = groups.get(version.plan.groupId) ?? {
      groupId: version.plan.groupId,
      name: version.plan.name,
      versions: [],
    };
    group.versions.push(version);
    groups.set(version.plan.groupId, group);
  }
  return [...groups.values()].map(group => ({
    ...group,
    versions: group.versions.slice().sort((left, right) =>
      (left.plan.importedAt ?? left.attachment.createdAt).localeCompare(right.plan.importedAt ?? right.attachment.createdAt)),
  }));
}

export function createPlanMarkup(args: {
  id?: string;
  projectId: string;
  attachmentId: string;
  plan: PlanSheetMeta;
  previousAttachmentId?: string | null;
  title?: string;
  now?: string;
}): DrawingOverlayMarkup {
  const now = args.now ?? new Date().toISOString();
  return {
    id: args.id ?? globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    attachmentId: args.attachmentId,
    title: args.title ?? `${args.plan.name} · ${args.plan.versionLabel}`,
    pixelsPerMeter: null,
    measurements: [],
    annotations: [],
    createdAt: now,
    updatedAt: now,
    revision: 1,
    planGroupId: args.plan.groupId,
    planName: args.plan.name,
    versionLabel: args.plan.versionLabel,
    pageAspect: args.plan.pageAspect,
    pageCount: args.plan.pageCount,
    previousAttachmentId: args.previousAttachmentId ?? null,
    calibration: null,
    note: args.plan.note ?? '',
  };
}

/** Гарантирует наличие разметки для листа плана (создаёт пустую при отсутствии). */
export function resolvePlanMarkup(
  projectId: string,
  attachment: FieldAttachment,
  markups: readonly DrawingOverlayMarkup[],
): DrawingOverlayMarkup {
  const existing = markups.find(item => item.attachmentId === attachment.id);
  if (existing) return existing;
  const plan = attachment.plan ?? createPlanSheetMeta({
    groupId: attachment.id,
    name: planNameFromFileName(attachment.fileName),
    versionLabel: 'Р-1',
    pageCount: 1,
    pageAspect: 1,
  });
  return createPlanMarkup({
    projectId,
    attachmentId: attachment.id,
    plan,
    now: attachment.createdAt,
  });
}

function normalizePlanPoint(xNorm: number, yNorm: number): { xNorm: number; yNorm: number } {
  return {
    xNorm: Math.max(0, Math.min(1, Number.isFinite(xNorm) ? xNorm : 0)),
    yNorm: Math.max(0, Math.min(1, Number.isFinite(yNorm) ? yNorm : 0)),
  };
}

function clampPlanPage(page: number | undefined, pageCount: number): number {
  const value = Number.isFinite(page) ? Math.round(page as number) : 1;
  return Math.min(Math.max(1, pageCount), Math.max(1, value));
}

function renumberPins(pins: DrawingAnnotationPin[]): DrawingAnnotationPin[] {
  return pins.map((pin, index) => ({ ...pin, number: index + 1 }));
}

/** Пины плана с проставленными порядковыми номерами. */
export function orderedPlanPins(markup: DrawingOverlayMarkup | null | undefined): DrawingAnnotationPin[] {
  if (!markup) return [];
  return markup.annotations.map((pin, index) => ({ ...pin, number: pin.number ?? index + 1 }));
}

export function addPlanPin(
  markup: DrawingOverlayMarkup,
  input: {
    xNorm: number;
    yNorm: number;
    text: string;
    severity?: 'info' | 'defect';
    page?: number;
    inspectionId?: string | null;
    photoIds?: string[];
    author?: string;
    now?: string;
  },
): { markup: DrawingOverlayMarkup; pin: DrawingAnnotationPin } {
  const point = normalizePlanPoint(input.xNorm, input.yNorm);
  const pageCount = Math.max(1, markup.pageCount ?? 1);
  const now = input.now ?? new Date().toISOString();
  const pin: DrawingAnnotationPin = {
    id: globalThis.crypto.randomUUID(),
    xNorm: point.xNorm,
    yNorm: point.yNorm,
    text: input.text.trim() || 'Замечание на плане',
    severity: input.severity ?? 'defect',
    page: clampPlanPage(input.page, pageCount),
    inspectionId: input.inspectionId ?? null,
    photoIds: [...(input.photoIds ?? [])],
    number: markup.annotations.length + 1,
    author: input.author ?? '',
    createdAt: now,
  };
  return {
    pin,
    markup: { ...markup, annotations: renumberPins([...markup.annotations, pin]) },
  };
}

export function updatePlanPin(
  markup: DrawingOverlayMarkup,
  pinId: string,
  patch: Partial<Pick<DrawingAnnotationPin, 'xNorm' | 'yNorm' | 'text' | 'severity' | 'page' | 'inspectionId' | 'photoIds'>>,
): DrawingOverlayMarkup {
  const pageCount = Math.max(1, markup.pageCount ?? 1);
  let changed = false;
  const annotations = markup.annotations.map(pin => {
    if (pin.id !== pinId) return pin;
    changed = true;
    const point = patch.xNorm !== undefined || patch.yNorm !== undefined
      ? normalizePlanPoint(patch.xNorm ?? pin.xNorm, patch.yNorm ?? pin.yNorm)
      : { xNorm: pin.xNorm, yNorm: pin.yNorm };
    return {
      ...pin,
      xNorm: point.xNorm,
      yNorm: point.yNorm,
      text: patch.text !== undefined ? (patch.text.trim() || 'Замечание на плане') : pin.text,
      severity: patch.severity ?? pin.severity,
      page: patch.page !== undefined ? clampPlanPage(patch.page, pageCount) : (pin.page ?? 1),
      inspectionId: patch.inspectionId !== undefined ? patch.inspectionId : pin.inspectionId,
      photoIds: patch.photoIds !== undefined ? [...patch.photoIds] : pin.photoIds,
    };
  });
  return changed ? { ...markup, annotations } : markup;
}

export function removePlanPin(markup: DrawingOverlayMarkup, pinId: string): DrawingOverlayMarkup {
  const annotations = markup.annotations.filter(pin => pin.id !== pinId);
  if (annotations.length === markup.annotations.length) return markup;
  return { ...markup, annotations: renumberPins(annotations) };
}

/** Переносит все пины и калибровку в новую версию плана (с новыми идентификаторами пинов). */
export function transferPinsToNewVersion(args: {
  previous: DrawingOverlayMarkup;
  nextAttachmentId: string;
  nextPlan: PlanSheetMeta;
  nextMarkupId?: string;
  title?: string;
  now?: string;
}): DrawingOverlayMarkup {
  const next = createPlanMarkup({
    id: args.nextMarkupId,
    projectId: args.previous.projectId,
    attachmentId: args.nextAttachmentId,
    plan: args.nextPlan,
    previousAttachmentId: args.previous.attachmentId,
    title: args.title,
    now: args.now,
  });
  const pageCount = Math.max(1, args.nextPlan.pageCount);
  const annotations = renumberPins(args.previous.annotations.map(pin => ({
    ...pin,
    id: globalThis.crypto.randomUUID(),
    page: clampPlanPage(pin.page, pageCount),
    photoIds: [...(pin.photoIds ?? [])],
    createdAt: pin.createdAt ?? args.now ?? new Date().toISOString(),
  })));
  return {
    ...next,
    annotations,
    calibration: args.previous.calibration ? { ...args.previous.calibration } : null,
    pixelsPerMeter: args.previous.pixelsPerMeter,
  };
}

/** Добавляет в целевую версию отсутствующие пины из другой версии (без дублей по замечанию/тексту). */
export function mergeTransferredPins(args: {
  source: DrawingOverlayMarkup;
  target: DrawingOverlayMarkup;
  targetPlan?: PlanSheetMeta | null;
  now?: string;
}): { markup: DrawingOverlayMarkup; transferred: number; skipped: number } {
  const pageCount = Math.max(1, args.targetPlan?.pageCount ?? args.target.pageCount ?? 1);
  const existing = args.target.annotations;
  const additions: DrawingAnnotationPin[] = [];
  let skipped = 0;
  const isDuplicate = (pin: DrawingAnnotationPin): boolean => {
    const page = clampPlanPage(pin.page, pageCount);
    const candidates = [...existing, ...additions];
    return candidates.some(item => {
      if (pin.inspectionId && item.inspectionId === pin.inspectionId) return true;
      const samePage = (item.page ?? 1) === page;
      const sameText = item.text.trim().toLowerCase() === pin.text.trim().toLowerCase();
      return sameText && samePage && Math.hypot(item.xNorm - pin.xNorm, item.yNorm - pin.yNorm) < 0.002;
    });
  };
  for (const pin of args.source.annotations) {
    if (isDuplicate(pin)) {
      skipped += 1;
      continue;
    }
    additions.push({
      ...pin,
      id: globalThis.crypto.randomUUID(),
      xNorm: Math.max(0, Math.min(1, pin.xNorm)),
      yNorm: Math.max(0, Math.min(1, pin.yNorm)),
      page: clampPlanPage(pin.page, pageCount),
      photoIds: [...(pin.photoIds ?? [])],
      createdAt: pin.createdAt ?? args.now ?? new Date().toISOString(),
    });
  }
  if (additions.length === 0) return { markup: args.target, transferred: 0, skipped };
  return {
    markup: { ...args.target, annotations: renumberPins([...existing, ...additions]) },
    transferred: additions.length,
    skipped,
  };
}

/** Расстояние между точками в долях ширины листа с учётом соотношения сторон страницы. */
export function planNormDistance(
  x1Norm: number,
  y1Norm: number,
  x2Norm: number,
  y2Norm: number,
  aspect = 1,
): number {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  return Math.hypot(x2Norm - x1Norm, (y2Norm - y1Norm) / ratio);
}

export function buildPlanCalibration(input: {
  x1Norm: number;
  y1Norm: number;
  x2Norm: number;
  y2Norm: number;
  meters: number;
}): PlanCalibration | null {
  const values = [input.x1Norm, input.y1Norm, input.x2Norm, input.y2Norm, input.meters];
  if (!values.every(value => Number.isFinite(value))) return null;
  if (input.meters <= 0) return null;
  const first = normalizePlanPoint(input.x1Norm, input.y1Norm);
  const second = normalizePlanPoint(input.x2Norm, input.y2Norm);
  if (Math.hypot(second.xNorm - first.xNorm, second.yNorm - first.yNorm) < 1e-5) return null;
  return {
    x1Norm: first.xNorm,
    y1Norm: first.yNorm,
    x2Norm: second.xNorm,
    y2Norm: second.yNorm,
    meters: input.meters,
  };
}

function calibrationPoints(calibration: PlanCalibration): { x1Norm: number; y1Norm: number; x2Norm: number; y2Norm: number; meters: number } {
  return {
    x1Norm: calibration.x1Norm,
    y1Norm: calibration.y1Norm,
    x2Norm: calibration.x2Norm,
    y2Norm: calibration.y2Norm,
    meters: calibration.meters,
  };
}

/** Метров в единице нормированной ширины листа (1 = вся ширина листа). */
export function metersPerNormWidth(calibration: PlanCalibration | null | undefined, aspect: number): number | null {
  if (!calibration || !Number.isFinite(calibration.meters) || calibration.meters <= 0) return null;
  const points = calibrationPoints(calibration);
  const distance = planNormDistance(points.x1Norm, points.y1Norm, points.x2Norm, points.y2Norm, aspect);
  if (!Number.isFinite(distance) || distance <= 1e-6) return null;
  return calibration.meters / distance;
}

export function planSheetWidthMeters(calibration: PlanCalibration | null | undefined, aspect: number): number | null {
  return metersPerNormWidth(calibration, aspect);
}

export function planMeasureMeters(
  calibration: PlanCalibration | null | undefined,
  aspect: number,
  from: { xNorm: number; yNorm: number },
  to: { xNorm: number; yNorm: number },
): number | null {
  const perWidth = metersPerNormWidth(calibration, aspect);
  if (!perWidth) return null;
  return planNormDistance(from.xNorm, from.yNorm, to.xNorm, to.yNorm, aspect) * perWidth;
}

/** Масштабная линейка: ближайшее круглое расстояние не более 25% ширины листа. */
export function planScaleBar(
  calibration: PlanCalibration | null | undefined,
  aspect: number,
): { meters: number; fraction: number } | null {
  const perWidth = metersPerNormWidth(calibration, aspect);
  if (!perWidth) return null;
  let best: { meters: number; fraction: number } | null = null;
  for (const meters of [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500]) {
    const fraction = meters / perWidth;
    if (fraction > 0 && fraction <= 0.25) best = { meters, fraction };
  }
  return best;
}

export interface PlanMovedPinDiff {
  older: DrawingAnnotationPin;
  newer: DrawingAnnotationPin;
  distanceNorm: number;
  pageChanged: boolean;
}

export interface PlanVersionDiff {
  olderCount: number;
  newerCount: number;
  unchanged: number;
  added: DrawingAnnotationPin[];
  removed: DrawingAnnotationPin[];
  moved: PlanMovedPinDiff[];
}

/** Сравнение редакций плана: добавленные, удалённые и смещённые пины. */
export function comparePlanVersions(
  older: DrawingOverlayMarkup,
  newer: DrawingOverlayMarkup,
  olderAspect = 1,
  newerAspect = 1,
): PlanVersionDiff {
  const olderPins = older.annotations;
  const newerPins = newer.annotations;
  const matchedOlder = new Set<number>();
  const pairs: Array<{ olderPin: DrawingAnnotationPin; newerPin: DrawingAnnotationPin }> = [];
  const unmatchedNewer: DrawingAnnotationPin[] = [];

  for (const newPin of newerPins) {
    let olderIndex = -1;
    if (newPin.inspectionId) {
      olderIndex = olderPins.findIndex((pin, index) =>
        !matchedOlder.has(index) && pin.inspectionId === newPin.inspectionId);
    }
    if (olderIndex >= 0) {
      matchedOlder.add(olderIndex);
      pairs.push({ olderPin: olderPins[olderIndex], newerPin: newPin });
    } else {
      unmatchedNewer.push(newPin);
    }
  }

  const stillUnmatched: DrawingAnnotationPin[] = [];
  for (const newPin of unmatchedNewer) {
    const textKey = newPin.text.trim().toLowerCase();
    const olderIndex = olderPins.findIndex((pin, index) =>
      !matchedOlder.has(index) && pin.text.trim().toLowerCase() === textKey);
    if (olderIndex >= 0) {
      matchedOlder.add(olderIndex);
      pairs.push({ olderPin: olderPins[olderIndex], newerPin: newPin });
    } else {
      stillUnmatched.push(newPin);
    }
  }

  let unchanged = 0;
  const moved: PlanMovedPinDiff[] = [];
  const aspect = Number.isFinite(newerAspect) && newerAspect > 0 ? newerAspect : (olderAspect > 0 ? olderAspect : 1);
  for (const pair of pairs) {
    const olderPage = pair.olderPin.page ?? 1;
    const newerPage = pair.newerPin.page ?? 1;
    const pageChanged = olderPage !== newerPage;
    const distanceNorm = pageChanged
      ? 1
      : planNormDistance(pair.olderPin.xNorm, pair.olderPin.yNorm, pair.newerPin.xNorm, pair.newerPin.yNorm, aspect);
    if (pageChanged || distanceNorm > PLAN_PIN_MOVE_TOLERANCE) {
      moved.push({
        older: pair.olderPin,
        newer: pair.newerPin,
        distanceNorm: Number(distanceNorm.toFixed(4)),
        pageChanged,
      });
    } else {
      unchanged += 1;
    }
  }

  const removed = olderPins.filter((_, index) => !matchedOlder.has(index));
  return {
    olderCount: olderPins.length,
    newerCount: newerPins.length,
    unchanged,
    added: stillUnmatched,
    removed,
    moved,
  };
}

export function findPinInspection(
  pin: DrawingAnnotationPin,
  inspections: readonly FieldInspectionRecord[],
): FieldInspectionRecord | null {
  if (!pin.inspectionId) return null;
  return inspections.find(item => item.id === pin.inspectionId) ?? null;
}

export function planPinLabel(
  pin: DrawingAnnotationPin,
  inspections: readonly FieldInspectionRecord[],
): string {
  const linked = findPinInspection(pin, inspections);
  return linked ? linked.title : pin.text;
}

export function planPinStatusLabel(
  pin: DrawingAnnotationPin,
  inspections: readonly FieldInspectionRecord[],
): string {
  const linked = findPinInspection(pin, inspections);
  return linked ? INSPECTION_STATUS_LABELS[linked.status] : 'Без замечания';
}

/** Метаданные фото, привязанного к пину на плане. */
export function buildPlanPhotoMeta(
  plan: Pick<PlanSheetMeta, 'name' | 'versionLabel'>,
  pin: DrawingAnnotationPin,
  comment?: string,
  now = new Date().toISOString(),
): PhotoCaptureMeta {
  return {
    capturedAt: now,
    album: `План: ${plan.name}`,
    axis: `${plan.name} · ${plan.versionLabel} · стр. ${pin.page ?? 1}`,
    level: plan.versionLabel,
    comment: (comment ?? pin.text).trim(),
    source: 'file',
  };
}
