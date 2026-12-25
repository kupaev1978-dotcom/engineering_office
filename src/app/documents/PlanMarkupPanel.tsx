import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { Camera, FileText, Layers, MapPin, Minus, Plus, Ruler, Trash2, Upload } from 'lucide-react';
import {
  INSPECTION_STATUS_LABELS,
  type DrawingAnnotationPin,
  type DrawingMeasurement,
  type DrawingOverlayMarkup,
  type FieldAttachment,
  type FieldInspectionRecord,
  type InspectionStatus,
} from '../../core/pto/model';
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
  planFileKind,
  planMeasureMeters,
  planNameFromFileName,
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
  type PlanPageFormatId,
  type PlanVersionEntry,
} from '../../core/pto/planMarkup';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { base64ToBytes, bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';

const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();

type ToolMode = 'pin' | 'calibrate' | 'measure';

async function readImageAspect(file: File): Promise<number | null> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<number | null>(resolve => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : null);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function pinColor(pin: DrawingAnnotationPin, inspections: readonly FieldInspectionRecord[]): string {
  if (pin.severity === 'info') return '#16a34a';
  const linked = findPinInspection(pin, inspections);
  if (!linked) return '#dc2626';
  if (linked.status === 'resolved' || linked.status === 'verified') return '#16a34a';
  if (linked.status === 'in_progress') return '#d97706';
  return '#dc2626';
}

/** Экран «Планы и замечания»: подложка PDF/растра, пины замечаний и фото, масштаб, зум, версии и сравнение редакций. */
export function PlanMarkupPanel({
  projectId,
  projectName,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [attachments, setAttachments] = useState<FieldAttachment[]>([]);
  const [markups, setMarkups] = useState<DrawingOverlayMarkup[]>([]);
  const [inspections, setInspections] = useState<FieldInspectionRecord[]>([]);
  const [activeAttachmentId, setActiveAttachmentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const [uploadGroup, setUploadGroup] = useState('__new__');
  const [uploadName, setUploadName] = useState('');
  const [uploadVersion, setUploadVersion] = useState('Р-1');
  const [uploadFormat, setUploadFormat] = useState<PlanPageFormatId>('a1-landscape');
  const [uploadPageCount, setUploadPageCount] = useState('1');
  const [uploadTransfer, setUploadTransfer] = useState(true);
  const [uploadNote, setUploadNote] = useState('');
  const planFileRef = useRef<HTMLInputElement>(null);
  const photoFileRef = useRef<HTMLInputElement>(null);

  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const [tool, setTool] = useState<ToolMode>('pin');
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [pinTextDraft, setPinTextDraft] = useState('');
  const [calibPoints, setCalibPoints] = useState<Array<{ xNorm: number; yNorm: number }>>([]);
  const [calibMeters, setCalibMeters] = useState('5');
  const [measureStart, setMeasureStart] = useState<{ xNorm: number; yNorm: number } | null>(null);
  const [pdfUrl, setPdfUrl] = useState('');
  const [compareAttachmentId, setCompareAttachmentId] = useState('');
  const [compareOpacity, setCompareOpacity] = useState(45);
  const [showComparePins, setShowComparePins] = useState(true);
  const [transferSourceId, setTransferSourceId] = useState('');

  const load = async (): Promise<void> => {
    if (!projectId) {
      setAttachments([]);
      setMarkups([]);
      setInspections([]);
      setActiveAttachmentId('');
      return;
    }
    const [atts, mks, insps] = await Promise.all([
      ptoRepository.listAttachments(projectId),
      ptoRepository.listDrawingMarkups(projectId),
      ptoRepository.listInspections(projectId),
    ]);
    setAttachments(atts);
    setMarkups(mks);
    setInspections(insps);
    const versions = listPlanVersions(atts, mks);
    setActiveAttachmentId(current => (versions.some(version => version.attachment.id === current)
      ? current
      : versions[versions.length - 1]?.attachment.id ?? ''));
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!active) return;
      setLoading(true);
      try {
        await load();
      } catch {
        if (active) onNotify('Не удалось загрузить планы и замечания проекта.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [projectId]);

  const groups = useMemo(() => groupPlanVersions(attachments, markups), [attachments, markups]);
  const planVersions = useMemo(() => listPlanVersions(attachments, markups), [attachments, markups]);
  const activeVersion = planVersions.find(version => version.attachment.id === activeAttachmentId) ?? null;
  const activeGroup = activeVersion ? groups.find(group => group.groupId === activeVersion.plan.groupId) ?? null : null;
  const activePlan = activeVersion?.plan ?? null;
  const activeAspect = activePlan && activePlan.pageAspect > 0 ? activePlan.pageAspect : 1;
  const activePageCount = Math.max(1, activePlan?.pageCount ?? 1);
  const currentPage = Math.min(activePageCount, Math.max(1, page));
  const activeMarkup = activeVersion
    ? (markups.find(markup => markup.attachmentId === activeVersion.attachment.id) ?? resolvePlanMarkup(projectId, activeVersion.attachment, markups))
    : null;
  const pins = orderedPlanPins(activeMarkup);
  const pagePins = pins.filter(pin => (pin.page ?? 1) === currentPage);
  const selectedPin = pins.find(pin => pin.id === selectedPinId) ?? null;
  const selectedLinkedInspection = selectedPin ? findPinInspection(selectedPin, inspections) : null;
  const isActivePdf = activeVersion ? planFileKind(activeVersion.attachment.mimeType, activeVersion.attachment.fileName) === 'pdf' : false;
  const activeDataUrl = activeVersion && !isActivePdf
    ? `data:${activeVersion.attachment.mimeType};base64,${activeVersion.attachment.dataBase64}`
    : '';

  const compareVersion = activeGroup?.versions.find(version => version.attachment.id === compareAttachmentId) ?? null;
  const compareMarkup = compareVersion
    ? (markups.find(markup => markup.attachmentId === compareVersion.attachment.id)
      ?? resolvePlanMarkup(projectId, compareVersion.attachment, markups))
    : null;
  const compareKind = compareVersion ? planFileKind(compareVersion.attachment.mimeType, compareVersion.attachment.fileName) : 'other';
  const compareDataUrl = compareVersion && compareKind === 'image'
    ? `data:${compareVersion.attachment.mimeType};base64,${compareVersion.attachment.dataBase64}`
    : '';
  const compareDiff = activeMarkup && compareMarkup
    ? comparePlanVersions(compareMarkup, activeMarkup, compareVersion?.plan.pageAspect ?? 1, activeAspect)
    : null;

  useEffect(() => {
    if (!activeVersion || !isActivePdf) {
      setPdfUrl('');
      return;
    }
    const url = URL.createObjectURL(new Blob([base64ToBytes(activeVersion.attachment.dataBase64)], { type: 'application/pdf' }));
    setPdfUrl(url);
    return () => { URL.revokeObjectURL(url); };
  }, [activeAttachmentId, isActivePdf]);

  useEffect(() => {
    setZoom(1);
    setPage(1);
    setSelectedPinId(null);
    setPinTextDraft('');
    setCalibPoints([]);
    setMeasureStart(null);
    setTool('pin');
    setCompareAttachmentId('');
    const previous = activeGroup?.versions.filter(version => version.attachment.id !== activeAttachmentId) ?? [];
    const withPins = previous.filter(version => (version.markup?.annotations.length ?? 0) > 0);
    setTransferSourceId(withPins[withPins.length - 1]?.attachment.id ?? '');
  }, [activeAttachmentId, activeGroup?.groupId]);

  useEffect(() => {
    if (!selectedPinId) {
      setPinTextDraft('');
      return;
    }
    const pin = pins.find(item => item.id === selectedPinId);
    setPinTextDraft(pin?.text ?? '');
  }, [selectedPinId, activeAttachmentId]);

  const saveMarkup = async (next: DrawingOverlayMarkup): Promise<void> => {
    const existing = markups.find(markup => markup.id === next.id);
    const toSave: DrawingOverlayMarkup = {
      ...next,
      updatedAt: stamp(),
      revision: existing ? existing.revision + 1 : (next.revision || 1),
    };
    setMarkups(previous => [...previous.filter(markup => markup.id !== toSave.id), toSave]);
    await ptoRepository.saveDrawingMarkup(toSave);
    await onChanged?.();
  };

  const onUploadGroupChange = (value: string) => {
    setUploadGroup(value);
    if (value === '__new__') {
      setUploadName('');
      setUploadVersion('Р-1');
      setUploadPageCount('1');
      setUploadTransfer(true);
      return;
    }
    const group = groups.find(item => item.groupId === value);
    if (!group) return;
    setUploadName(group.name);
    setUploadVersion(suggestNextVersionLabel(group.versions.map(version => version.plan.versionLabel)));
    const lastVersion = group.versions[group.versions.length - 1];
    setUploadPageCount(String(lastVersion?.plan.pageCount ?? 1));
    setUploadTransfer(true);
  };

  const uploadPlan = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (!projectId) {
      onNotify('Сначала выберите проект.');
      return;
    }
    setBusy(true);
    try {
      const kind = planFileKind(file.type, file.name);
      if (kind === 'other') throw new Error('Поддерживаются PDF-планы, PNG и JPG-изображения.');
      const existingGroup = uploadGroup !== '__new__' ? groups.find(group => group.groupId === uploadGroup) ?? null : null;
      const groupId = existingGroup?.groupId ?? uid();
      const name = existingGroup ? existingGroup.name : (uploadName.trim() || planNameFromFileName(file.name));
      if (!name) throw new Error('Укажите название плана.');
      const versions = existingGroup?.versions ?? [];
      const versionLabel = uploadVersion.trim() || suggestNextVersionLabel(versions.map(version => version.plan.versionLabel));
      if (versions.some(version => version.plan.versionLabel.trim().toLowerCase() === versionLabel.toLowerCase())) {
        throw new Error(`Версия «${versionLabel}» уже есть у плана «${name}». Укажите другую метку редакции.`);
      }
      let aspect: number;
      let bytes: Uint8Array;
      let fileName = file.name;
      let mimeType = file.type || (kind === 'pdf' ? 'application/pdf' : 'image/png');
      if (kind === 'image') {
        const detected = await readImageAspect(file);
        aspect = detected && Number.isFinite(detected) && detected > 0 ? detected : planPageAspect(uploadFormat);
        const compressed = await compressSiteImage(file, 2400);
        bytes = compressed.bytes;
        fileName = compressed.fileName;
        mimeType = compressed.mimeType;
      } else {
        aspect = planPageAspect(uploadFormat);
        bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.length > 20 * 1024 * 1024) throw new Error('PDF-план превышает 20 МБ.');
        mimeType = 'application/pdf';
      }
      const pageCount = kind === 'pdf'
        ? Math.max(1, Math.min(99, Math.round(Number(uploadPageCount.replace(',', '.')) || 1)))
        : 1;
      const plan = createPlanSheetMeta({
        groupId,
        name,
        versionLabel,
        pageCount,
        pageAspect: aspect,
        note: uploadNote.trim(),
        importedAt: stamp(),
      });
      const attachmentId = uid();
      const attachment: FieldAttachment = {
        id: attachmentId,
        projectId,
        ownerKind: 'plan',
        ownerId: groupId,
        fileName,
        mimeType,
        sizeBytes: bytes.length,
        sha256: await sha256Hex(bytes),
        dataBase64: bytesToBase64(bytes),
        createdAt: stamp(),
        plan,
      };
      const previousVersion = versions[versions.length - 1] ?? null;
      const previousMarkup = previousVersion
        ? markups.find(markup => markup.attachmentId === previousVersion.attachment.id) ?? null
        : null;
      const markup = existingGroup && uploadTransfer && previousMarkup
        ? transferPinsToNewVersion({ previous: previousMarkup, nextAttachmentId: attachmentId, nextPlan: plan })
        : createPlanMarkup({ projectId, attachmentId, plan, previousAttachmentId: previousVersion?.attachment.id ?? null });
      await ptoRepository.saveAttachment(attachment);
      await ptoRepository.saveDrawingMarkup(markup);
      await load();
      setActiveAttachmentId(attachmentId);
      setUploadGroup(groupId);
      setUploadName(name);
      setUploadVersion(suggestNextVersionLabel([...versions.map(version => version.plan.versionLabel), versionLabel]));
      setUploadPageCount('1');
      setUploadNote('');
      await onChanged?.();
      onNotify(`План «${name} · ${versionLabel}» загружен${markup.annotations.length > 0 ? `, перенесено пинов: ${markup.annotations.length}` : ''}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось загрузить план.');
    } finally {
      setBusy(false);
      if (planFileRef.current) planFileRef.current.value = '';
    }
  };

  const deleteVersion = async (version: PlanVersionEntry): Promise<void> => {
    if (!window.confirm(`Удалить версию «${version.plan.name} · ${version.plan.versionLabel}» вместе с пинами?`)) return;
    setBusy(true);
    try {
      for (const markup of markups.filter(item => item.attachmentId === version.attachment.id)) {
        await ptoRepository.deleteDrawingMarkup(markup.id);
      }
      await ptoRepository.deleteAttachment(version.attachment.id);
      await load();
      await onChanged?.();
      onNotify('Версия плана удалена.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить версию плана.');
    } finally {
      setBusy(false);
    }
  };

  const transferSourceVersion = activeGroup?.versions.find(version => version.attachment.id === transferSourceId) ?? null;

  const runTransferPins = async (): Promise<void> => {
    if (!activeMarkup || !activePlan || !transferSourceVersion) return;
    const sourceMarkup = markups.find(markup => markup.attachmentId === transferSourceVersion.attachment.id) ?? null;
    if (!sourceMarkup) {
      onNotify('У выбранной версии нет сохранённых пинов.');
      return;
    }
    const result = mergeTransferredPins({ source: sourceMarkup, target: activeMarkup, targetPlan: activePlan });
    if (result.transferred === 0) {
      onNotify(result.skipped > 0 ? `Все пины уже есть на плане (пропущено дублей: ${result.skipped}).` : 'В выбранной версии нет пинов.');
      return;
    }
    await saveMarkup(result.markup);
    onNotify(`Перенесено пинов: ${result.transferred}${result.skipped > 0 ? `, пропущено дублей: ${result.skipped}` : ''}.`);
  };

  const applyCalibration = async (): Promise<void> => {
    if (!activeMarkup || calibPoints.length < 2) return;
    const meters = Number(calibMeters.replace(',', '.'));
    if (!Number.isFinite(meters) || meters <= 0) {
      onNotify('Введите положительное эталонное расстояние в метрах.');
      return;
    }
    const calibration = buildPlanCalibration({
      x1Norm: calibPoints[0].xNorm,
      y1Norm: calibPoints[0].yNorm,
      x2Norm: calibPoints[1].xNorm,
      y2Norm: calibPoints[1].yNorm,
      meters,
    });
    if (!calibration) {
      onNotify('Точки калибровки совпадают или расстояние задано неверно.');
      return;
    }
    setCalibPoints([]);
    setTool('pin');
    await saveMarkup({ ...activeMarkup, calibration });
    const width = planSheetWidthMeters(calibration, activeAspect);
    onNotify(`Масштаб сохранён: ширина листа ≈ ${width ? width.toFixed(1) : '—'} м.`);
  };

  const onPageClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (!activeMarkup) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const yNorm = Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)));
    if (tool === 'pin') {
      const { markup, pin } = addPlanPin(activeMarkup, {
        xNorm,
        yNorm,
        text: 'Замечание на плане',
        severity: 'defect',
        page: currentPage,
      });
      setSelectedPinId(pin.id);
      setPinTextDraft(pin.text);
      void saveMarkup(markup).catch(() => onNotify('Не удалось сохранить пин.'));
      return;
    }
    if (tool === 'calibrate') {
      setCalibPoints(previous => (previous.length >= 2 ? [{ xNorm, yNorm }] : [...previous, { xNorm, yNorm }]));
      return;
    }
    if (!measureStart) {
      setMeasureStart({ xNorm, yNorm });
      return;
    }
    const meters = planMeasureMeters(activeMarkup.calibration, activeAspect, measureStart, { xNorm, yNorm });
    setMeasureStart(null);
    if (meters === null) {
      onNotify('Сначала откалибруйте масштаб плана по эталонному отрезку.');
      return;
    }
    const measurement: DrawingMeasurement = {
      id: uid(),
      label: `${meters.toFixed(2)} м`,
      x1Norm: measureStart.xNorm,
      y1Norm: measureStart.yNorm,
      x2Norm: xNorm,
      y2Norm: yNorm,
      lengthM: Number(meters.toFixed(3)),
      page: currentPage,
    };
    void saveMarkup({ ...activeMarkup, measurements: [...activeMarkup.measurements, measurement] });
  };

  const patchSelectedPin = async (
    patch: Partial<Pick<DrawingAnnotationPin, 'text' | 'severity' | 'inspectionId' | 'photoIds'>>,
  ): Promise<void> => {
    if (!activeMarkup || !selectedPin) return;
    await saveMarkup(updatePlanPin(activeMarkup, selectedPin.id, patch));
  };

  const createInspectionForPin = async (): Promise<void> => {
    if (!activeMarkup || !activePlan || !selectedPin) return;
    const title = (pinTextDraft.trim() || selectedPin.text || 'Замечание на плане').slice(0, 200);
    const now = stamp();
    const record: FieldInspectionRecord = {
      id: uid(),
      projectId,
      elementId: null,
      kind: 'defect',
      title,
      locationAxis: `${activePlan.name} · ${activePlan.versionLabel} · стр. ${selectedPin.page ?? 1}`,
      description: `Замечание с плана «${activePlan.name}» (${activePlan.versionLabel}), положение на листе: ${(selectedPin.xNorm * 100).toFixed(1)}% × ${(selectedPin.yNorm * 100).toFixed(1)}%.`,
      normativeRef: '',
      responsible: '',
      dueDate: null,
      status: 'open',
      attachmentIds: [],
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    await ptoRepository.saveInspection(record);
    setInspections(previous => [...previous, record]);
    await saveMarkup(updatePlanPin(activeMarkup, selectedPin.id, { text: title, inspectionId: record.id }));
    await onChanged?.();
    onNotify(`Замечание «${title}» создано в журнале и привязано к пину.`);
  };

  const changeLinkedInspectionStatus = async (status: InspectionStatus): Promise<void> => {
    if (!selectedLinkedInspection) return;
    const next: FieldInspectionRecord = {
      ...selectedLinkedInspection,
      status,
      updatedAt: stamp(),
      revision: selectedLinkedInspection.revision + 1,
    };
    await ptoRepository.saveInspection(next);
    setInspections(previous => previous.map(item => (item.id === next.id ? next : item)));
    await onChanged?.();
  };

  const uploadPinPhotos = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0 || !activeMarkup || !selectedPin || !activePlan) return;
    setBusy(true);
    try {
      const newIds: string[] = [];
      for (const file of Array.from(files).slice(0, 6)) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressSiteImage(file);
        const photo: FieldAttachment = {
          id: uid(),
          projectId,
          ownerKind: 'photo',
          ownerId: selectedPin.inspectionId || selectedPin.id,
          fileName: compressed.fileName,
          mimeType: compressed.mimeType,
          sizeBytes: compressed.bytes.length,
          sha256: await sha256Hex(compressed.bytes),
          dataBase64: bytesToBase64(compressed.bytes),
          createdAt: stamp(),
          photo: buildPlanPhotoMeta(activePlan, selectedPin, pinTextDraft.trim() || selectedPin.text),
        };
        await ptoRepository.saveAttachment(photo);
        newIds.push(photo.id);
      }
      if (newIds.length > 0) {
        await saveMarkup(updatePlanPin(activeMarkup, selectedPin.id, {
          photoIds: [...(selectedPin.photoIds ?? []), ...newIds],
        }));
        setAttachments(await ptoRepository.listAttachments(projectId));
        await onChanged?.();
        onNotify(`К пину прикреплено фото: ${newIds.length}.`);
      } else {
        onNotify('Выбранные файлы не являются изображениями.');
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось прикрепить фото.');
    } finally {
      setBusy(false);
      if (photoFileRef.current) photoFileRef.current.value = '';
    }
  };

  const photoAttachments = useMemo(
    () => attachments.filter(item => (item.ownerKind === 'photo' || item.ownerKind === 'inspection') && item.mimeType.startsWith('image/')),
    [attachments],
  );
  const pinPhotos = selectedPin
    ? (selectedPin.photoIds ?? [])
      .map(id => attachments.find(item => item.id === id))
      .filter((item): item is FieldAttachment => Boolean(item))
    : [];
  const linkablePhotos = photoAttachments.filter(item => !(selectedPin?.photoIds ?? []).includes(item.id));

  const pageMeasurements = activeMarkup
    ? activeMarkup.measurements.filter(measurement => (measurement.page ?? 1) === currentPage)
    : [];
  const sheetWidthMeters = planSheetWidthMeters(activeMarkup?.calibration, activeAspect);
  const scaleBar = planScaleBar(activeMarkup?.calibration, activeAspect);

  const otherVersions = activeGroup?.versions.filter(version => version.attachment.id !== activeAttachmentId) ?? [];

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПЛАНЫ И ЗАМЕЧАНИЯ · PDF-ПОДЛОЖКА</span>
            <h3>Пины замечаний и фото на плане</h3>
          </div>
          <MapPin size={19} />
        </div>
        <p className="muted-copy" style={{ marginTop: 10 }}>
          Выберите проект — планы, пины замечаний, фото и версии хранятся по проекту.
        </p>
      </section>
    );
  }

  const activeGroupVersions = activeGroup?.versions ?? [];
  const activePlanFileLabel = activeVersion
    ? `${activeVersion.attachment.fileName} · ${(activeVersion.attachment.sizeBytes / 1024 / 1024).toFixed(2)} МБ · ${activePlan?.pageCount ?? 1} стр.`
    : '';

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПЛАНЫ И ЗАМЕЧАНИЯ · PDF/РАСТР-ПОДЛОЖКА</span>
            <h3>Импорт плана, пины замечаний и фото в координатах листа</h3>
            <p className="muted-copy">
              Проект «{projectName}». Загрузите PDF или растровый план (PNG/JPG) как подложку, ставьте пины замечаний
              и прикрепляйте фото, калибруйте масштаб, сравнивайте редакции и переносите пины между версиями.
            </p>
          </div>
          <Layers size={19} />
        </div>

        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label>
            План (группа версий)
            <select value={uploadGroup} onChange={event => onUploadGroupChange(event.target.value)}>
              <option value="__new__">Новый план</option>
              {groups.map(group => (
                <option key={group.groupId} value={group.groupId}>
                  {group.name} · версий: {group.versions.length}
                </option>
              ))}
            </select>
          </label>
          {uploadGroup === '__new__' ? (
            <label>
              Название плана
              <input value={uploadName} onChange={event => setUploadName(event.target.value)} placeholder="Например, План 3 этажа, марка КЖ-4" />
            </label>
          ) : (
            <label>
              План
              <input value={uploadName} readOnly />
            </label>
          )}
          <label>
            Редакция / версия
            <input value={uploadVersion} onChange={event => setUploadVersion(event.target.value)} placeholder="Р-1 или Изм. 2" />
          </label>
          <label>
            Формат листа PDF
            <select value={uploadFormat} onChange={event => setUploadFormat(event.target.value as PlanPageFormatId)}>
              {PLAN_PAGE_FORMATS.map(format => (
                <option key={format.id} value={format.id}>{format.label}</option>
              ))}
            </select>
          </label>
          <label>
            Страниц в PDF (для растра — 1)
            <input inputMode="numeric" value={uploadPageCount} onChange={event => setUploadPageCount(event.target.value)} />
          </label>
          <label className="form-wide">
            Примечание к версии
            <input value={uploadNote} onChange={event => setUploadNote(event.target.value)} placeholder="Что изменилось в редакции" />
          </label>
          {uploadGroup !== '__new__' && (
            <label className="form-wide" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={uploadTransfer}
                onChange={event => setUploadTransfer(event.target.checked)}
                style={{ width: 'auto' }}
              />
              Перенести пины с предыдущей версии плана
            </label>
          )}
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" disabled={busy} onClick={() => planFileRef.current?.click()}>
            <Upload size={15} /> {busy ? 'Обработка…' : 'Загрузить план (PDF / PNG / JPG)'}
          </button>
          <input
            ref={planFileRef}
            type="file"
            accept=".pdf,application/pdf,image/*"
            hidden
            onChange={event => void uploadPlan(event.target.files?.[0])}
          />
          <span className="muted-copy">
            Для растра пропорции листа определяются автоматически; для PDF выберите формат листа, совпадающий с оригиналом.
          </span>
        </div>
      </section>

      {planVersions.length > 0 && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">ВЕРСИИ ПЛАНОВ И РЕДАКЦИИ</span>
              <h3>Выбор версии, сравнение редакций и перенос пинов</h3>
            </div>
            <FileText size={18} />
          </div>
          <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
            <label>
              Активный план / версия
              <select value={activeAttachmentId} onChange={event => setActiveAttachmentId(event.target.value)}>
                {groups.map(group => (
                  <optgroup key={group.groupId} label={group.name}>
                    {group.versions.map(version => (
                      <option key={version.attachment.id} value={version.attachment.id}>
                        {group.name} · {version.plan.versionLabel} · пинов: {version.pinCount}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            {activeVersion && (
              <label>
                Файл подложки
                <input value={activePlanFileLabel} readOnly />
              </label>
            )}
          </div>
          {activeVersion && activeGroupVersions.length > 1 && (
            <>
              <div className="form-grid mobile-single-col" style={{ marginTop: 10 }}>
                <label>
                  Сравнить активную редакцию с версией
                  <select value={compareAttachmentId} onChange={event => setCompareAttachmentId(event.target.value)}>
                    <option value="">Без сравнения</option>
                    {otherVersions.map(version => (
                      <option key={version.attachment.id} value={version.attachment.id}>
                        {version.plan.versionLabel} · пинов: {version.pinCount}
                      </option>
                    ))}
                  </select>
                </label>
                {compareVersion && compareKind === 'image' && (
                  <label>
                    Прозрачность наложения старой редакции: {compareOpacity}%
                    <input
                      type="range"
                      min={10}
                      max={90}
                      value={compareOpacity}
                      onChange={event => setCompareOpacity(Number(event.target.value))}
                    />
                  </label>
                )}
                {compareVersion && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="checkbox"
                      checked={showComparePins}
                      onChange={event => setShowComparePins(event.target.checked)}
                      style={{ width: 'auto' }}
                    />
                    Показать пины сравниваемой версии поверх текущей
                  </label>
                )}
                {otherVersions.some(version => version.pinCount > 0) && (
                  <label>
                    Перенести пины из версии
                    <select value={transferSourceId} onChange={event => setTransferSourceId(event.target.value)}>
                      <option value="">— выберите версию с пинами —</option>
                      {otherVersions.filter(version => version.pinCount > 0).map(version => (
                        <option key={version.attachment.id} value={version.attachment.id}>
                          {version.plan.versionLabel} · пинов: {version.pinCount}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="section-actions" style={{ marginTop: 10 }}>
                {transferSourceVersion && (
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void runTransferPins()}>
                    <Plus size={14} /> Перенести пины из «{transferSourceVersion.plan.versionLabel}»
                  </button>
                )}
                <button type="button" className="secondary-button" disabled={busy} onClick={() => void deleteVersion(activeVersion)}>
                  <Trash2 size={14} /> Удалить версию
                </button>
              </div>
              {compareVersion && compareDiff && (
                <div className="info-banner" style={{ marginTop: 10 }}>
                  <b>
                    Сравнение редакций: «{compareVersion.plan.versionLabel}» → «{activePlan?.versionLabel}».
                  </b>{' '}
                  Пинов: {compareDiff.olderCount} → {compareDiff.newerCount}; без изменений: {compareDiff.unchanged};
                  добавлено в активной: {compareDiff.added.length}; удалено: {compareDiff.removed.length};
                  смещено: {compareDiff.moved.length}.
                  {compareDiff.added.length > 0 && (
                    <ul style={{ margin: '6px 0 0 18px' }}>
                      {compareDiff.added.map(pin => (
                        <li key={pin.id}>Добавлен: {planPinLabel(pin, inspections)} (стр. {pin.page ?? 1})</li>
                      ))}
                    </ul>
                  )}
                  {compareDiff.removed.length > 0 && (
                    <ul style={{ margin: '6px 0 0 18px' }}>
                      {compareDiff.removed.map(pin => (
                        <li key={pin.id}>Только в сравниваемой: {planPinLabel(pin, inspections)} (стр. {pin.page ?? 1})</li>
                      ))}
                    </ul>
                  )}
                  {compareDiff.moved.length > 0 && (
                    <ul style={{ margin: '6px 0 0 18px' }}>
                      {compareDiff.moved.map(item => (
                        <li key={item.newer.id}>
                          Смещён: {planPinLabel(item.newer, inspections)}
                          {item.pageChanged
                            ? ` · стр. ${item.older.page ?? 1} → ${item.newer.page ?? 1}`
                            : ` · на ${(item.distanceNorm * 100).toFixed(1)}% ширины листа`}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}

      {activeVersion && activePlan && activeMarkup && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">ПОДЛОЖКА ПЛАНА · ПИНЫ, МАСШТАБ И ЗУМ</span>
              <h3>{activePlan.name} · {activePlan.versionLabel}</h3>
              <p className="muted-copy">
                {activePlanFileLabel} · формат {activePlan.pageAspect > 1 ? 'альбомный' : 'книжный'} ({activePlan.pageAspect.toFixed(2)})
              </p>
            </div>
            <MapPin size={19} />
          </div>

          <div className="section-actions" style={{ marginTop: 10 }}>
            <button
              type="button"
              className={`secondary-button compact-button ${tool === 'pin' ? 'active' : ''}`}
              onClick={() => { setTool('pin'); setCalibPoints([]); setMeasureStart(null); }}
            >
              <MapPin size={14} /> Пин замечания
            </button>
            <button
              type="button"
              className={`secondary-button compact-button ${tool === 'calibrate' ? 'active' : ''}`}
              onClick={() => { setTool('calibrate'); setCalibPoints([]); setMeasureStart(null); }}
            >
              <Ruler size={14} /> Масштаб
            </button>
            <button
              type="button"
              className={`secondary-button compact-button ${tool === 'measure' ? 'active' : ''}`}
              onClick={() => { setTool('measure'); setCalibPoints([]); setMeasureStart(null); }}
            >
              <Plus size={14} /> Замер
            </button>
            <button type="button" className="secondary-button compact-button" onClick={() => setZoom(value => Math.max(1, Number((value - 0.25).toFixed(2))))}>
              <Minus size={14} />
            </button>
            <span className="status-note" style={{ minWidth: 52, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
            <button type="button" className="secondary-button compact-button" onClick={() => setZoom(value => Math.min(4, Number((value + 0.25).toFixed(2))))}>
              <Plus size={14} />
            </button>
            <button type="button" className="secondary-button compact-button" onClick={() => setZoom(1)}>100%</button>
            {activePageCount > 1 && (
              <select
                aria-label="Страница плана"
                value={currentPage}
                onChange={event => { setPage(Number(event.target.value)); setSelectedPinId(null); setMeasureStart(null); }}
                style={{ minHeight: 36, padding: '4px 8px', borderRadius: 8 }}
              >
                {Array.from({ length: activePageCount }, (_, index) => index + 1).map(number => (
                  <option key={number} value={number}>Стр. {number} из {activePageCount}</option>
                ))}
              </select>
            )}
          </div>

          <div className="status-note" style={{ marginTop: 8 }}>
            {tool === 'pin' && 'Кликните по плану, чтобы поставить пин замечания.'}
            {tool === 'calibrate' && (calibPoints.length === 0
              ? 'Кликните первую точку эталонного отрезка на плане.'
              : calibPoints.length === 1
                ? 'Кликните вторую точку эталонного отрезка.'
                : 'Введите реальное расстояние между точками и нажмите «Применить масштаб».')}
            {tool === 'measure' && (activeMarkup.calibration === null || activeMarkup.calibration === undefined
              ? 'Сначала задайте масштаб плана по эталонному отрезку.'
              : measureStart
                ? 'Кликните вторую точку замера.'
                : 'Кликните первую точку замера.')}
          </div>
          <div className="status-note" style={{ marginTop: 4 }}>
            {sheetWidthMeters
              ? `Масштаб задан: ширина листа ≈ ${sheetWidthMeters.toFixed(1)} м.`
              : 'Масштаб не задан — откалибруйте его по эталонному отрезку известной длины.'}
            {' '}Пинов на листе: {pins.length}; на странице {currentPage}: {pagePins.length}.
            {activeMarkup.calibration && (
              <button
                type="button"
                className="secondary-button compact-button"
                style={{ marginLeft: 8 }}
                onClick={() => void saveMarkup({ ...activeMarkup, calibration: null })}
              >
                Сбросить масштаб
              </button>
            )}
          </div>

          {calibPoints.length >= 2 && (
            <div className="form-grid mobile-single-col" style={{ marginTop: 10 }}>
              <label>
                Реальное расстояние между точками, м
                <input inputMode="decimal" value={calibMeters} onChange={event => setCalibMeters(event.target.value)} />
              </label>
              <div className="section-actions">
                <button type="button" className="primary-button compact-button" onClick={() => void applyCalibration()}>
                  Применить масштаб
                </button>
                <button type="button" className="secondary-button compact-button" onClick={() => setCalibPoints([])}>
                  Отмена
                </button>
              </div>
            </div>
          )}

          <div
            style={{
              marginTop: 12,
              border: '1px solid var(--border-subtle)',
              borderRadius: 10,
              overflow: 'auto',
              maxHeight: '70vh',
              background: '#0f172a',
            }}
          >
            <div
              onClick={onPageClick}
              style={{
                position: 'relative',
                width: `${zoom * 100}%`,
                minWidth: '100%',
                aspectRatio: String(activeAspect),
                background: '#ffffff',
                cursor: 'crosshair',
                userSelect: 'none',
              }}
            >
              {isActivePdf ? (
                pdfUrl ? (
                  <object
                    data={`${pdfUrl}#page=${currentPage}&toolbar=0&navpanes=0&view=Fit`}
                    type="application/pdf"
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none' }}
                  >
                    <p className="muted-copy" style={{ padding: 12 }}>
                      PDF-план загружен. Если браузер не показывает подложку, используйте растровый план PNG/JPG.
                    </p>
                  </object>
                ) : null
              ) : (
                <img
                  src={activeDataUrl}
                  alt={activePlan.name}
                  draggable={false}
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', pointerEvents: 'none' }}
                />
              )}

              {compareVersion && compareDataUrl && (
                <img
                  src={compareDataUrl}
                  alt={`${compareVersion.plan.name} · ${compareVersion.plan.versionLabel}`}
                  draggable={false}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'fill',
                    opacity: compareOpacity / 100,
                    pointerEvents: 'none',
                    mixBlendMode: 'screen',
                    filter: 'hue-rotate(170deg)',
                  }}
                />
              )}

              <svg
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
              >
                {pageMeasurements.map(measurement => (
                  <g key={measurement.id}>
                    <line
                      x1={measurement.x1Norm * 1000}
                      y1={measurement.y1Norm * 1000}
                      x2={measurement.x2Norm * 1000}
                      y2={measurement.y2Norm * 1000}
                      stroke="#0ea5e9"
                      strokeWidth={4}
                    />
                    <circle cx={measurement.x1Norm * 1000} cy={measurement.y1Norm * 1000} r={6} fill="#0ea5e9" />
                    <circle cx={measurement.x2Norm * 1000} cy={measurement.y2Norm * 1000} r={6} fill="#0ea5e9" />
                  </g>
                ))}
                {calibPoints.length === 2 && (
                  <line
                    x1={calibPoints[0].xNorm * 1000}
                    y1={calibPoints[0].yNorm * 1000}
                    x2={calibPoints[1].xNorm * 1000}
                    y2={calibPoints[1].yNorm * 1000}
                    stroke="#eab308"
                    strokeWidth={4}
                    strokeDasharray="10 8"
                  />
                )}
              </svg>

              {pageMeasurements.map(measurement => (
                <div
                  key={`label-${measurement.id}`}
                  style={{
                    position: 'absolute',
                    left: `${((measurement.x1Norm + measurement.x2Norm) / 2) * 100}%`,
                    top: `${((measurement.y1Norm + measurement.y2Norm) / 2) * 100}%`,
                    transform: 'translate(-50%, -50%)',
                    background: 'rgba(15,23,42,0.85)',
                    color: '#f8fafc',
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: 5,
                    pointerEvents: 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {measurement.label}
                </div>
              ))}

              {compareMarkup && compareVersion && showComparePins && compareMarkup.annotations
                .filter(pin => (pin.page ?? 1) === currentPage)
                .map((pin, index) => (
                  <div
                    key={`compare-${pin.id}`}
                    title={`${compareVersion.plan.versionLabel}: ${planPinLabel(pin, inspections)}`}
                    style={{
                      position: 'absolute',
                      left: `${pin.xNorm * 100}%`,
                      top: `${pin.yNorm * 100}%`,
                      transform: 'translate(-50%, -50%)',
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: '2px dashed #38bdf8',
                      color: '#0369a1',
                      background: 'rgba(224,242,254,0.55)',
                      fontSize: 10,
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      pointerEvents: 'none',
                    }}
                  >
                    {pin.number ?? index + 1}
                  </div>
                ))}

              {calibPoints.map((point, index) => (
                <div
                  key={`calib-${index}`}
                  style={{
                    position: 'absolute',
                    left: `${point.xNorm * 100}%`,
                    top: `${point.yNorm * 100}%`,
                    transform: 'translate(-50%, -50%)',
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: '#eab308',
                    border: '2px solid #fff',
                    pointerEvents: 'none',
                  }}
                />
              ))}
              {measureStart && (
                <div
                  style={{
                    position: 'absolute',
                    left: `${measureStart.xNorm * 100}%`,
                    top: `${measureStart.yNorm * 100}%`,
                    transform: 'translate(-50%, -50%)',
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    background: '#eab308',
                    border: '2px solid #fff',
                    pointerEvents: 'none',
                  }}
                />
              )}

              {pagePins.map(pin => {
                const selected = pin.id === selectedPinId;
                return (
                  <button
                    key={pin.id}
                    type="button"
                    title={planPinLabel(pin, inspections)}
                    onClick={event => {
                      event.stopPropagation();
                      setSelectedPinId(pin.id);
                      setPinTextDraft(pin.text);
                    }}
                    style={{
                      position: 'absolute',
                      left: `${pin.xNorm * 100}%`,
                      top: `${pin.yNorm * 100}%`,
                      transform: 'translate(-50%, -50%)',
                      width: 28,
                      height: 28,
                      borderRadius: '50%',
                      border: selected ? '2px solid #facc15' : '2px solid #ffffff',
                      background: pinColor(pin, inspections),
                      color: '#ffffff',
                      fontSize: 12,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0,
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.45)',
                      zIndex: selected ? 8 : 5,
                    }}
                  >
                    {pin.number ?? pins.indexOf(pin) + 1}
                  </button>
                );
              })}

              {scaleBar && (
                <div
                  style={{
                    position: 'absolute',
                    left: 10,
                    bottom: 10,
                    width: `${scaleBar.fraction * 100}%`,
                    pointerEvents: 'none',
                    zIndex: 4,
                  }}
                >
                  <div style={{ height: 3, background: '#0f172a', boxShadow: '0 0 0 1px rgba(255,255,255,0.8)' }} />
                  <div style={{ fontSize: 10, fontWeight: 700, color: '#0f172a', background: 'rgba(255,255,255,0.82)', padding: '1px 4px', borderRadius: 3, marginTop: 2, display: 'inline-block', whiteSpace: 'nowrap' }}>
                    {scaleBar.meters} м
                  </div>
                </div>
              )}
            </div>
          </div>

          {pagePins.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
              {pagePins.map(pin => (
                <button
                  key={pin.id}
                  type="button"
                  className="secondary-button compact-button"
                  onClick={() => { setSelectedPinId(pin.id); setPinTextDraft(pin.text); }}
                >
                  #{pin.number ?? pins.indexOf(pin) + 1} {planPinLabel(pin, inspections).slice(0, 26)} · {planPinStatusLabel(pin, inspections)}
                </button>
              ))}
            </div>
          )}

          {pageMeasurements.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {pageMeasurements.map(measurement => (
                <button
                  key={measurement.id}
                  type="button"
                  className="secondary-button compact-button"
                  onClick={() => void saveMarkup({
                    ...activeMarkup,
                    measurements: activeMarkup.measurements.filter(item => item.id !== measurement.id),
                  })}
                >
                  Замер {measurement.label} ×
                </button>
              ))}
            </div>
          )}

          {selectedPin && (
            <section className="surface-card settings-section" style={{ marginTop: 14 }}>
              <div className="card-title">
                <div>
                  <span className="kicker">ПИН № {selectedPin.number ?? pins.indexOf(selectedPin) + 1} · СТРАНИЦА {selectedPin.page ?? 1}</span>
                  <h3>{planPinStatusLabel(selectedPin, inspections)}</h3>
                </div>
                <MapPin size={18} />
              </div>
              <div className="form-grid mobile-single-col" style={{ marginTop: 10 }}>
                <label className="form-wide">
                  Текст замечания / подпись пина
                  <input
                    value={pinTextDraft}
                    onChange={event => setPinTextDraft(event.target.value)}
                    onBlur={() => {
                      const nextText = pinTextDraft.trim();
                      if (nextText && nextText !== selectedPin.text) void patchSelectedPin({ text: nextText });
                    }}
                  />
                </label>
                <label>
                  Тип пина
                  <select
                    value={selectedPin.severity}
                    onChange={event => void patchSelectedPin({ severity: event.target.value as 'info' | 'defect' })}
                  >
                    <option value="defect">Замечание</option>
                    <option value="info">Примечание</option>
                  </select>
                </label>
                <label>
                  Связанное замечание журнала
                  <select
                    value={selectedPin.inspectionId ?? ''}
                    onChange={event => void patchSelectedPin({ inspectionId: event.target.value || null })}
                  >
                    <option value="">Не связано</option>
                    {inspections.map(record => (
                      <option key={record.id} value={record.id}>
                        {record.title} · {INSPECTION_STATUS_LABELS[record.status]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="section-actions" style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    const nextText = pinTextDraft.trim();
                    if (nextText && nextText !== selectedPin.text) void patchSelectedPin({ text: nextText });
                  }}
                >
                  Сохранить подпись
                </button>
                <button type="button" className="primary-button" onClick={() => void createInspectionForPin()}>
                  <Plus size={14} /> Создать замечание в журнале
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => photoFileRef.current?.click()}
                >
                  <Camera size={14} /> Добавить фото к пину
                </button>
                <input
                  ref={photoFileRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  hidden
                  onChange={event => void uploadPinPhotos(event.target.files)}
                />
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    if (!window.confirm(`Удалить пин № ${selectedPin.number ?? pins.indexOf(selectedPin) + 1}?`)) return;
                    void saveMarkup(removePlanPin(activeMarkup, selectedPin.id)).then(() => setSelectedPinId(null));
                  }}
                >
                  <Trash2 size={14} /> Удалить пин
                </button>
              </div>

              {selectedLinkedInspection && (
                <div className="info-banner" style={{ marginTop: 10 }}>
                  <b>Замечание в журнале: {selectedLinkedInspection.title}</b>
                  <p className="muted-copy" style={{ marginTop: 4 }}>
                    {selectedLinkedInspection.locationAxis || 'Место не указано'}
                    {selectedLinkedInspection.responsible ? ` · ${selectedLinkedInspection.responsible}` : ''}
                    {selectedLinkedInspection.dueDate ? ` · срок ${selectedLinkedInspection.dueDate}` : ''}
                  </p>
                  <div className="section-actions" style={{ marginTop: 8 }}>
                    <label>
                      Статус замечания
                      <select
                        value={selectedLinkedInspection.status}
                        onChange={event => void changeLinkedInspectionStatus(event.target.value as InspectionStatus)}
                      >
                        {Object.entries(INSPECTION_STATUS_LABELS).map(([code, label]) => (
                          <option key={code} value={code}>{label}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}

              <div style={{ marginTop: 12 }}>
                <span className="kicker">ФОТО К ПИНУ ({pinPhotos.length})</span>
                {pinPhotos.length === 0 ? (
                  <p className="muted-copy">Фото ещё не прикреплены. Снимите фото на месте или привяжите существующее из фотофиксации проекта.</p>
                ) : (
                  <div className="photo-strip" style={{ marginTop: 8 }}>
                    {pinPhotos.map(photo => (
                      <div className="photo-thumb" key={photo.id}>
                        <img src={`data:${photo.mimeType};base64,${photo.dataBase64}`} alt={photo.fileName} />
                        <small>{photo.fileName}</small>
                        <button
                          type="button"
                          className="mini-icon-button danger"
                          title="Отвязать фото от пина"
                          onClick={() => void patchSelectedPin({
                            photoIds: (selectedPin.photoIds ?? []).filter(id => id !== photo.id),
                          })}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {linkablePhotos.length > 0 && (
                  <label style={{ display: 'block', marginTop: 10 }}>
                    Привязать существующее фото проекта
                    <select
                      value=""
                      onChange={event => {
                        const photoId = event.target.value;
                        if (!photoId) return;
                        void patchSelectedPin({ photoIds: [...(selectedPin.photoIds ?? []), photoId] });
                      }}
                    >
                      <option value="">— выберите фото —</option>
                      {linkablePhotos.slice(0, 100).map(photo => (
                        <option key={photo.id} value={photo.id}>
                          {photo.fileName}{photo.photo?.axis ? ` · ${photo.photo.axis}` : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </section>
          )}
        </section>
      )}

      {!loading && planVersions.length === 0 && (
        <section className="surface-card settings-section">
          <div className="card-title">
            <div>
              <span className="kicker">ПЛАНОВ ПОКА НЕТ</span>
              <h3>Загрузите первый PDF или растровый план</h3>
            </div>
            <Upload size={18} />
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            После загрузки план откроется как подложка: ставьте пины замечаний, прикрепляйте фото, калибруйте масштаб
            и замеряйте расстояния, загружайте новые редакции с переносом пинов и сравнивайте версии.
          </p>
        </section>
      )}
    </div>
  );
}
