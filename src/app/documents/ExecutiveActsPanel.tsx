import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, Camera, CheckSquare, ChevronDown, ChevronUp, Edit3, FileCheck2, FilePlus2, FileSpreadsheet,
  FileText, FolderArchive, Plus, Send, Share2, Trash2, Upload, Users,
} from 'lucide-react';
import type { ConstructionElement, Project, ProjectRegistry } from '../../core/projects/model';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../../core/pto/model';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { MaterialBatchRecord } from '../../core/pto/workLogs';
import {
  ACT_SIGNATORY_ROLE_LABELS,
  ACT_SIGNATORY_ROLES,
  ACT_TEMPLATE_CATALOG,
  emptyParticipantsTemplate,
  ensureActSignatures,
  getActSignatureSummary,
  getActTemplateMeta,
  resolveActSignatures,
  summarizeActSignatures,
  validateExecutiveAct,
  type ActFormTemplateId,
  type ActPartySignature,
  type ActPartySignatures,
  type ActSignatoryRole,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../../core/pto/acts';
import { buildActDocx, buildActHtmlForPrint, buildActXlsx } from '../../core/pto/actExport';
import { useAppNav } from '../navigation/AppNav';
import { buildExecutiveActMinstroyXml } from '../../core/pto/minstroyXmlExport';
import {
  buildExecutiveActsBatchZip,
  buildFullIdPackageZip,
  buildIdCompletenessReport,
  exportIdRegistryDocx,
  exportIdRegistryXlsx,
  type SmartAosrDraft,
} from '../../core/pto/idPackage';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { IdTransferPanel } from './IdTransferPanel';
import { flashRecordElement, requestRecordFocus, useRecordFocus } from '../navigation/recordFocus';
import { signActByAllParties } from '../../core/pto/signing';
import { resolveCustomerDocTemplate } from '../../core/pto/docTemplates';

const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();

export function ExecutiveActsPanel({
  project,
  elements,
  registry,
  workItems,
  batches,
  geodeticPoints,
  inspections,
  pourLogs,
  weldingLogs,
  attachments,
  prefillDraft,
  onClearPrefill,
  onNotify,
  onChanged,
}: {
  project: Project;
  elements: ConstructionElement[];
  registry?: ProjectRegistry;
  workItems: WorkVolumeItem[];
  batches: MaterialBatchRecord[];
  geodeticPoints: GeodeticMeasurement[];
  inspections: FieldInspectionRecord[];
  pourLogs: ConcretePourLog[];
  weldingLogs: WeldingLogEntry[];
  attachments: FieldAttachment[];
  prefillDraft?: SmartAosrDraft | null;
  onClearPrefill?: () => void;
  onNotify: (msg: string) => void;
  onChanged: () => Promise<void>;
}) {
  const nav = useAppNav();
  const [acts, setActs] = useState<ExecutiveActRecord[]>([]);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [tpl, setTpl] = useState<ProjectParticipantsTemplate>(() =>
    emptyParticipantsTemplate(project.id, `${project.code} · ${project.name}`),
  );
  const [signatures, setSignatures] = useState<ActPartySignatures>(() => ensureActSignatures(
    emptyParticipantsTemplate(project.id, `${project.code} · ${project.name}`),
  ));
  const [signatureFilter, setSignatureFilter] = useState<'all' | 'waiting'>('all');
  const [busy, setBusy] = useState(false);
  const [selectedActIds, setSelectedActIds] = useState<string[]>([]);
  const docTemplate = useMemo(() => resolveCustomerDocTemplate(tpl), [tpl]);

  // Interactive navigator: Object -> Level -> Axis -> Element (Roadmap Stage 5)
  const [navObjectId, setNavObjectId] = useState('');
  const [navLevelId, setNavLevelId] = useState('');
  const [navElementId, setNavElementId] = useState('');
  const [navAxisQuery, setNavAxisQuery] = useState('');

  // Act editor state (iPhone-friendly)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState<ActFormTemplateId>('aosr-344');
  const [actNumber, setActNumber] = useState('1');
  const [actDate, setActDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [elementId, setElementId] = useState('');
  const [objectName, setObjectName] = useState(`${project.code} · ${project.name}`);
  const [locationAxis, setLocationAxis] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [projectDocsRef, setProjectDocsRef] = useState('');
  const [materialsAndCerts, setMaterialsAndCerts] = useState('');
  const [testingAndSurveys, setTestingAndSurveys] = useState('');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [normComplianceRef, setNormComplianceRef] = useState(getActTemplateMeta('aosr-344').defaultNormRef);
  const [nextWorkAllowed, setNextWorkAllowed] = useState('Разрешается производство последующих работ согласно проекту и СП');
  const [attachmentsNote, setAttachmentsNote] = useState('Исполнительная геодезическая схема, паспорта и сертификаты качества');
  const [copiesCount, setCopiesCount] = useState('3');
  const [status, setStatus] = useState<'draft' | 'signed'>('draft');
  const [carriedAttachmentIds, setCarriedAttachmentIds] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<Array<{ fileName: string; mimeType: string; bytes: Uint8Array; sha256: string; dataBase64: string; ownerKind: 'inspection' | 'act' }>>([]);
  const photoRef = useRef<HTMLInputElement>(null);
  const scanRef = useRef<HTMLInputElement>(null);

  useRecordFocus(
    ['act'],
    target => flashRecordElement(target.id),
    { accept: target => target.projectId === project.id, readyKey: project.id },
  );

  const loadActs = async () => {
    const [list, savedTpl] = await Promise.all([
      ptoRepository.listActs(project.id),
      ptoRepository.getParticipantsTemplate(project.id),
    ]);
    const sorted = list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    setActs(sorted);
    setSelectedActIds(curr => curr.filter(id => sorted.some(a => a.id === id)));
    if (savedTpl) {
      setTpl(savedTpl);
      if (!editingId) {
        setObjectName(savedTpl.objectFullName || `${project.code} · ${project.name}`);
        setSignatures(ensureActSignatures(savedTpl));
        const savedDocTpl = resolveCustomerDocTemplate(savedTpl);
        if (savedDocTpl.defaultNormRef) setNormComplianceRef(savedDocTpl.defaultNormRef);
      }
    } else {
      const freshTpl = emptyParticipantsTemplate(project.id, `${project.code} · ${project.name}`);
      setTpl(freshTpl);
      if (!editingId) {
        setObjectName(`${project.code} · ${project.name}`);
        setSignatures(ensureActSignatures(freshTpl));
      }
    }
    if (!editingId) {
      const prefix = resolveCustomerDocTemplate(savedTpl ?? null).actNumberPrefix;
      setActNumber(`${prefix}${sorted.length + 1}`);
    }
  };

  useEffect(() => {
    setEditingId(null);
    void loadActs().catch(() => onNotify('Не удалось загрузить исполнительные акты.'));
  }, [project.id]);

  // Apply smart prefill draft when user triggers "Create AOSR" from curing/VOR/defect
  useEffect(() => {
    if (!prefillDraft) return;
    setEditingId(null);
    setTemplateId('aosr-344');
    setLocationAxis(prefillDraft.locationAxis);
    setElementId(prefillDraft.elementId);
    setWorkDescription(prefillDraft.workDescription);
    setMaterialsAndCerts(prefillDraft.materialsAndCerts);
    setTestingAndSurveys(prefillDraft.testingAndSurveys);
    setStartDate(prefillDraft.startDate);
    setEndDate(prefillDraft.endDate);
    setNormComplianceRef(prefillDraft.normComplianceRef);
    setCarriedAttachmentIds(prefillDraft.carriedAttachmentIds);
    onNotify(`Черновик АОСР предзаполнен ${prefillDraft.sourceLabel}.`);
  }, [prefillDraft]);

  const idReport = useMemo(
    () => buildIdCompletenessReport({ acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs }),
    [acts, workItems, batches, attachments, inspections, geodeticPoints, pourLogs, weldingLogs],
  );
  const signatureSummary = useMemo(() => summarizeActSignatures(signatures), [signatures]);
  const signatureSummaryByAct = useMemo(
    () => new Map(acts.map(act => [act.id, getActSignatureSummary(act)] as const)),
    [acts],
  );
  const waitingActsCount = acts.filter(act => !signatureSummaryByAct.get(act.id)?.allSigned).length;
  const visibleActs = signatureFilter === 'waiting'
    ? acts.filter(act => !signatureSummaryByAct.get(act.id)?.allSigned)
    : acts;
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const updateSignature = (role: ActSignatoryRole, patch: Partial<ActPartySignature>) => {
    setSignatures(prev => ({ ...prev, [role]: { ...prev[role], ...patch } }));
  };

  const meta = getActTemplateMeta(templateId);

  const handleTemplateSwitch = (nextId: ActFormTemplateId) => {
    setTemplateId(nextId);
    setNormComplianceRef(docTemplate.defaultNormRef || getActTemplateMeta(nextId).defaultNormRef);
  };

  const saveParticipants = async () => {
    const updated: ProjectParticipantsTemplate = {
      ...tpl,
      projectId: project.id,
      updatedAt: stamp(),
      revision: (tpl.revision || 0) + 1,
    };
    await ptoRepository.saveParticipantsTemplate(updated);
    setTpl(updated);
    if (!editingId) setSignatures(ensureActSignatures(updated));
    if (updated.objectFullName.trim()) setObjectName(updated.objectFullName);
    setParticipantsOpen(false);
    onNotify('Реквизиты участников объекта сохранены — будут подставляться автоматически.');
  };

  const insertBatchesToAct = () => {
    const accepted = batches.filter(b => b.status !== 'rejected');
    if (accepted.length === 0) { onNotify('В разделе «Входной контроль» пока нет партий материалов.'); return; }
    const text = accepted
      .map(b => `${b.materialName} (${b.targetClass || 'по проекту'}, партия № ${b.batchNumber || '—'}, паспорт/ТТН ${b.invoiceRef || '—'}, ${b.quantity} ${b.unitLabel})`)
      .join('; ');
    setMaterialsAndCerts(old => (old.trim() ? `${old}; ${text}` : text));
    onNotify(`Подставлено партий материалов: ${accepted.length}.`);
  };

  const insertGeodeticToAct = () => {
    if (geodeticPoints.length === 0) { onNotify('В разделе «Геодезия СП 70» пока нет замеров.'); return; }
    const text = geodeticPoints
      .map(g => `Ось ${g.axisLabel}: ΔX=${g.dxMm} мм, ΔY=${g.dyMm} мм, ΔH=${g.dhMm} мм`)
      .join('; ');
    setTestingAndSurveys(old => (old.trim() ? `${old}; ${text}` : `Исполнительная геодезическая съёмка: ${text}`));
    onNotify(`Подставлено замеров геодезии: ${geodeticPoints.length}.`);
  };

  const onPhotosPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const next: typeof pendingFiles = [];
      for (const f of Array.from(files)) {
        const comp = await compressSiteImage(f);
        const hash = await sha256Hex(comp.bytes);
        next.push({ fileName: comp.fileName, mimeType: comp.mimeType, bytes: comp.bytes, sha256: hash, dataBase64: bytesToBase64(comp.bytes), ownerKind: 'inspection' });
      }
      setPendingFiles(old => [...old, ...next]);
      onNotify(`Добавлено фото к акту: ${next.length}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось обработать фото.');
    } finally {
      setBusy(false);
      if (photoRef.current) photoRef.current.value = '';
    }
  };

  const onScansPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const next: typeof pendingFiles = [];
      for (const f of Array.from(files)) {
        if (f.type.startsWith('image/')) {
          const comp = await compressSiteImage(f);
          next.push({ fileName: comp.fileName, mimeType: comp.mimeType, bytes: comp.bytes, sha256: await sha256Hex(comp.bytes), dataBase64: bytesToBase64(comp.bytes), ownerKind: 'act' });
        } else {
          const buf = new Uint8Array(await f.arrayBuffer());
          if (buf.length > 15 * 1024 * 1024) throw new Error(`Файл ${f.name} превышает 15 МБ.`);
          next.push({ fileName: f.name, mimeType: f.type || 'application/pdf', bytes: buf, sha256: await sha256Hex(buf), dataBase64: bytesToBase64(buf), ownerKind: 'act' });
        }
      }
      setPendingFiles(old => [...old, ...next]);
      onNotify(`Приложено скан-копий (PDF/фото): ${next.length}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось прикрепить скан документа.');
    } finally {
      setBusy(false);
      if (scanRef.current) scanRef.current.value = '';
    }
  };

  const resetActForm = () => {
    setEditingId(null);
    setActNumber(`${docTemplate.actNumberPrefix}${acts.length + 1}`);
    setWorkDescription('');
    setLocationAxis('');
    setTestingAndSurveys('');
    setPendingFiles([]);
    setCarriedAttachmentIds([]);
    setStatus('draft');
    setSignatures(ensureActSignatures(tpl));
    onClearPrefill?.();
  };

  const saveAct = async () => {
    const now = stamp();
    const existing = editingId ? acts.find(a => a.id === editingId) ?? null : null;
    const actId = existing?.id ?? uid();
    const createdAtts: FieldAttachment[] = pendingFiles.map(p => ({
      id: uid(),
      projectId: project.id,
      ownerKind: p.ownerKind,
      ownerId: actId,
      fileName: p.fileName,
      mimeType: p.mimeType,
      sizeBytes: p.bytes.length,
      sha256: p.sha256,
      dataBase64: p.dataBase64,
      createdAt: now,
    }));

    const mergedAttIds = Array.from(new Set([
      ...(existing?.attachmentIds ?? []),
      ...carriedAttachmentIds,
      ...createdAtts.map(a => a.id),
    ]));

    const baseRecord: ExecutiveActRecord = {
      id: actId,
      projectId: project.id,
      elementId: elementId || null,
      templateId,
      actNumber: actNumber.trim(),
      actDate,
      objectName: objectName.trim() || `${project.code} · ${project.name}`,
      locationAxis: locationAxis.trim(),
      workDescription: workDescription.trim(),
      projectDocsRef: projectDocsRef.trim(),
      materialsAndCerts: materialsAndCerts.trim(),
      testingAndSurveys: testingAndSurveys.trim(),
      startDate,
      endDate,
      normComplianceRef: normComplianceRef.trim(),
      nextWorkAllowed: nextWorkAllowed.trim(),
      attachmentsNote: attachmentsNote.trim(),
      copiesCount: Math.max(1, Math.min(20, Math.round(Number(copiesCount) || 3))),
      developerOrg: existing?.developerOrg || tpl.developerOrg,
      contractorOrg: existing?.contractorOrg || tpl.contractorOrg,
      subcontractorOrg: existing?.subcontractorOrg || tpl.subcontractorOrg,
      designerOrg: existing?.designerOrg || tpl.designerOrg,
      repDeveloper: existing?.repDeveloper || tpl.repDeveloper,
      repDeveloperBasis: existing?.repDeveloperBasis || tpl.repDeveloperBasis,
      repContractor: existing?.repContractor || tpl.repContractor,
      repContractorBasis: existing?.repContractorBasis || tpl.repContractorBasis,
      repContractorQuality: existing?.repContractorQuality || tpl.repContractorQuality,
      repContractorQualityBasis: existing?.repContractorQualityBasis || tpl.repContractorQualityBasis,
      repDesigner: existing?.repDesigner || tpl.repDesigner,
      repDesignerBasis: existing?.repDesignerBasis || tpl.repDesignerBasis,
      repSubcontractor: existing?.repSubcontractor || tpl.repSubcontractor,
      repSubcontractorBasis: existing?.repSubcontractorBasis || tpl.repSubcontractorBasis,
      attachmentIds: mergedAttIds,
      status,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      revision: (existing?.revision ?? 0) + 1,
    };
    const mergedSignatures = ensureActSignatures(baseRecord, signatures);
    const mergedSummary = summarizeActSignatures(mergedSignatures);
    const record: ExecutiveActRecord = {
      ...baseRecord,
      signatures: mergedSignatures,
      signing: existing?.signing,
      status: mergedSummary.allSigned ? 'signed' : status,
    };

    const v = validateExecutiveAct(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }

    setBusy(true);
    try {
      for (const att of createdAtts) await ptoRepository.saveAttachment(att);
      await ptoRepository.saveAct(record);
      resetActForm();
      await loadActs();
      await onChanged();
      onNotify(existing ? `Акт № ${record.actNumber} обновлён.` : `Акт № ${record.actNumber} сохранён.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить акт.');
    } finally {
      setBusy(false);
    }
  };

  const editAct = (act: ExecutiveActRecord) => {
    setEditingId(act.id);
    setTemplateId(act.templateId);
    setActNumber(act.actNumber);
    setActDate(act.actDate);
    setElementId(act.elementId ?? '');
    setObjectName(act.objectName);
    setLocationAxis(act.locationAxis);
    setWorkDescription(act.workDescription);
    setProjectDocsRef(act.projectDocsRef);
    setMaterialsAndCerts(act.materialsAndCerts);
    setTestingAndSurveys(act.testingAndSurveys);
    setStartDate(act.startDate);
    setEndDate(act.endDate);
    setNormComplianceRef(act.normComplianceRef);
    setNextWorkAllowed(act.nextWorkAllowed);
    setAttachmentsNote(act.attachmentsNote);
    setCopiesCount(String(act.copiesCount));
    setStatus(act.status);
    setSignatures(resolveActSignatures(act));
    setCarriedAttachmentIds([]);
    setPendingFiles([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const exportActXml = async (act: ExecutiveActRecord) => {
    const xml = buildExecutiveActMinstroyXml(act, project);
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const fileName = `${act.templateId}-${act.actNumber.replace(/[^\p{L}\p{N}-]+/gu, '_')}.xml`;
    const outcome = await deliverExportFile(blob, fileName, false, `${act.templateId} XML`);
    if (outcome === 'downloaded' || outcome === 'shared') onNotify(`XML-файл ${fileName} (структура Минстроя № 344/пр) сохранён.`);
  };

  const exportAct = async (act: ExecutiveActRecord, format: 'docx' | 'xlsx', share: boolean) => {
    const actPhotos = attachments.filter(a => act.attachmentIds.includes(a.id));
    const safeNum = act.actNumber.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'act';
    const blob = format === 'docx'
      ? buildActDocx(act, actPhotos, docTemplate)
      : buildActXlsx(act, {
          materialsList: batches.filter(b => !act.elementId || b.elementId === act.elementId),
          geodeticList: geodeticPoints.filter(g => !act.elementId || g.elementId === act.elementId),
          docTemplate,
        });
    const fileName = `${act.templateId}-${safeNum}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, `${getActTemplateMeta(act.templateId).shortName} № ${act.actNumber}`);
    if (outcome === 'shared') onNotify(`Отправлен файл ${fileName}.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан на устройство.`);
  };

  const printAct = (act: ExecutiveActRecord) => {
    const actPhotos = attachments.filter(a => act.attachmentIds.includes(a.id));
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати акта.'); return; }
    w.document.write(buildActHtmlForPrint(act, actPhotos, docTemplate));
    w.document.close();
  };

  const toggleSelectAct = (id: string) =>
    setSelectedActIds(old => (old.includes(id) ? old.filter(x => x !== id) : [...old, id]));

  const toggleSelectAllVisible = () => {
    const visibleIds = new Set(visibleActs.map(act => act.id));
    setSelectedActIds(old => {
      const allSelected = visibleActs.length > 0 && visibleActs.every(act => old.includes(act.id));
      if (allSelected) return old.filter(id => !visibleIds.has(id));
      return Array.from(new Set([...old, ...visibleIds]));
    });
  };

  const batchSignSelected = async () => {
    if (selectedActIds.length === 0) return;
    setBusy(true);
    try {
      const now = stamp();
      const today = todayIso();
      let changed = 0;
      for (const act of acts) {
        if (!selectedActIds.includes(act.id)) continue;
        const currentSummary = getActSignatureSummary(act);
        if (act.status === 'signed' && currentSummary.allSigned) continue;
        const next = signActByAllParties(act, { actor: 'Пакетное подписание', signedDate: today, now });
        if (next === act) continue;
        await ptoRepository.saveAct(next);
        changed += 1;
      }
      await loadActs();
      await onChanged();
      onNotify(`Пакетно подписано актов всеми сторонами: ${changed}.`);
    } finally { setBusy(false); }
  };

  const exportSelectedBatchZip = async (share: boolean) => {
    const picked = acts.filter(a => selectedActIds.includes(a.id));
    if (picked.length === 0) return;
    setBusy(true);
    try {
      const blob = await buildExecutiveActsBatchZip({
        projectName: project.name,
        acts: picked,
        attachments,
        batches,
        geodeticPoints,
        docTemplate,
      });
      const fileName = `acts-batch-${picked.length}pcs-${new Date().toISOString().slice(0, 10)}.zip`;
      const outcome = await deliverExportFile(blob, fileName, share, `Пакет актов (${picked.length} шт.)`);
      if (outcome === 'shared') onNotify(`Архив ${fileName} отправлен.`);
      else if (outcome === 'downloaded') onNotify(`Архив ${fileName} скачан.`);
    } finally { setBusy(false); }
  };

  const exportIdRegistry = async (format: 'docx' | 'xlsx', share: boolean) => {
    const blob = format === 'docx'
      ? exportIdRegistryDocx(project.name, idReport, tpl)
      : exportIdRegistryXlsx(project.name, idReport);
    const fileName = `opis-id-${project.code}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, `Опись ИД · ${project.name}`);
    if (outcome === 'shared') onNotify(`Опись ${fileName} отправлена.`);
    else if (outcome === 'downloaded') onNotify(`Опись ${fileName} скачана.`);
  };

  const exportFullIdTomZip = async (share: boolean) => {
    setBusy(true);
    try {
      const blob = await buildFullIdPackageZip({
        projectName: project.name,
        participants: tpl,
        acts,
        workItems,
        batches,
        attachments,
        inspections,
        geodeticPoints,
        pourLogs,
        weldingLogs,
        docTemplate,
      });
      const fileName = `tom-id-${project.code}-${new Date().toISOString().slice(0, 10)}.zip`;
      const outcome = await deliverExportFile(blob, fileName, share, `Том ИД ${project.name}`);
      if (outcome === 'shared') onNotify(`Полный том ИД ${fileName} отправлен.`);
      else if (outcome === 'downloaded') onNotify(`Полный том ИД ${fileName} скачан.`);
    } finally { setBusy(false); }
  };

  return (
    <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">УЧАСТНИКИ СТРОИТЕЛЬСТВА (ШАБЛОН ПРОЕКТА)</span>
            <h3>Реквизиты сторон для всех актов объекта</h3>
            <p className="muted-copy">Заполните один раз — на iPhone эти данные автоматически подставятся в каждый новый бланк.</p>
          </div>
          <button className="secondary-button" onClick={() => setParticipantsOpen(v => !v)}>
            <Users size={15} /> {participantsOpen ? 'Свернуть' : 'Настроить'} {participantsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
        {participantsOpen && (
          <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
            <label className="form-wide">Полное наименование и адрес объекта<input value={tpl.objectFullName} onChange={e => setTpl({ ...tpl, objectFullName: e.target.value })} /></label>
            <label className="form-wide">Застройщик / техн. заказчик (организация, ОГРН, ИНН)<input value={tpl.developerOrg} onChange={e => setTpl({ ...tpl, developerOrg: e.target.value })} placeholder="ООО «Застройщик», ИНН…, ОГРН…" /></label>
            <label>Представитель застройщика (должность, Ф.И.О.)<input value={tpl.repDeveloper} onChange={e => setTpl({ ...tpl, repDeveloper: e.target.value })} /></label>
            <label>Приказ / доверенность / НРС застройщика<input value={tpl.repDeveloperBasis} onChange={e => setTpl({ ...tpl, repDeveloperBasis: e.target.value })} /></label>

            <label className="form-wide">Генподрядчик (организация, ОГРН, ИНН, СРО)<input value={tpl.contractorOrg} onChange={e => setTpl({ ...tpl, contractorOrg: e.target.value })} /></label>
            <label>Представитель генподрядчика (должность, Ф.И.О.)<input value={tpl.repContractor} onChange={e => setTpl({ ...tpl, repContractor: e.target.value })} /></label>
            <label>Приказ / НРС генподрядчика<input value={tpl.repContractorBasis} onChange={e => setTpl({ ...tpl, repContractorBasis: e.target.value })} /></label>
            <label>Представитель стройконтроля подрядчика (обяз. по № 344/пр)<input value={tpl.repContractorQuality} onChange={e => setTpl({ ...tpl, repContractorQuality: e.target.value })} /></label>
            <label>Приказ / НРС стройконтроля подрядчика<input value={tpl.repContractorQualityBasis} onChange={e => setTpl({ ...tpl, repContractorQualityBasis: e.target.value })} /></label>

            <label className="form-wide">Проектная организация (наименование, ОГРН, ИНН)<input value={tpl.designerOrg} onChange={e => setTpl({ ...tpl, designerOrg: e.target.value })} /></label>
            <label>Представитель проектировщика (авторский надзор)<input value={tpl.repDesigner} onChange={e => setTpl({ ...tpl, repDesigner: e.target.value })} /></label>
            <label>Приказ проектировщика<input value={tpl.repDesignerBasis} onChange={e => setTpl({ ...tpl, repDesignerBasis: e.target.value })} /></label>

            <label className="form-wide">Лицо, выполнившее работы (субподрядчик, если отличается)<input value={tpl.subcontractorOrg} onChange={e => setTpl({ ...tpl, subcontractorOrg: e.target.value })} /></label>
            <label>Представитель исполнителя работ<input value={tpl.repSubcontractor} onChange={e => setTpl({ ...tpl, repSubcontractor: e.target.value })} /></label>
            <label>Приказ исполнителя<input value={tpl.repSubcontractorBasis} onChange={e => setTpl({ ...tpl, repSubcontractorBasis: e.target.value })} /></label>
            <div className="section-actions form-wide">
              <button className="primary-button" onClick={() => void saveParticipants()}>Сохранить реквизиты проекта</button>
            </div>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОПИСЬ (РЕЕСТР) ИД И СБОРКА ПОЛНОГО ТОМА ZIP</span>
            <h3>Готовность комплекта к сдаче: {idReport.completenessPercent}%</h3>
            <p className="muted-copy">Документов в описи: {idReport.entries.length} · Подписано актов: {idReport.signedActsCount} · Паспортов/сканов: {idReport.batchCertsCount}</p>
          </div>
          <FolderArchive size={19} />
        </div>
        {idReport.missingChecklist.length > 0 ? (
          <div className="info-banner" style={{ marginBottom: 12 }}>
            <b>Чего не хватает к закрытию этапа:</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {idReport.missingChecklist.map((msg, idx) => <li key={idx}>{msg}</li>)}
            </ul>
          </div>
        ) : (
          <div className="info-banner" style={{ marginBottom: 12 }}>
            <b>Комплект ИД готов:</b> незакрытых замечаний, неподписанных актов и недостающих паспортов партий не обнаружено.
          </div>
        )}
        <div className="section-actions">
          <button className="secondary-button" onClick={() => void exportIdRegistry('docx', false)}><FileText size={15} /> Опись ИД (.docx)</button>
          <button className="secondary-button" onClick={() => void exportIdRegistry('xlsx', false)}><FileSpreadsheet size={15} /> Опись ИД (.xlsx)</button>
          <button className="primary-button" disabled={busy} onClick={() => void exportFullIdTomZip(false)}><Archive size={15} /> Весь том ИД (.zip с паспортами)</button>
          <button className="primary-button" disabled={busy} onClick={() => void exportFullIdTomZip(true)}><Send size={15} /> Том ИД на ноутбук</button>
        </div>

        {(() => {
          const projObjects = registry?.objects.filter(o => o.projectId === project.id) ?? [];
          const projBuildings = registry?.buildings.filter(b => !navObjectId || b.objectId === navObjectId) ?? [];
          const bldIds = new Set(projBuildings.map(b => b.id));
          const projLevels = registry?.levels.filter(l => (projObjects.length === 0 || bldIds.has(l.buildingId))) ?? [];
          const filteredElements = elements.filter(el => !navLevelId || el.levelId === navLevelId);
          const elemIds = new Set(navElementId ? [navElementId] : filteredElements.map(e => e.id));
          const axisNeedle = navAxisQuery.trim().toLowerCase();

          const matchElemOrAxis = (elId: string | null | undefined, axisText?: string) => {
            if (navElementId && elId !== navElementId) return false;
            if (!navElementId && (navLevelId || navObjectId) && (!elId || !elemIds.has(elId))) return false;
            if (axisNeedle && !(axisText ?? '').toLowerCase().includes(axisNeedle)) return false;
            return true;
          };

          const navActs = acts.filter(a => matchElemOrAxis(a.elementId, a.locationAxis));
          const navBatches = batches.filter(b => matchElemOrAxis(b.elementId, b.batchNumber));
          const navGeo = geodeticPoints.filter(g => matchElemOrAxis(g.elementId, g.axisLabel));
          const navPours = pourLogs.filter(p => matchElemOrAxis(p.elementId, p.structureName));
          const navWelds = weldingLogs.filter(w => matchElemOrAxis(w.elementId, w.jointLocation));
          const navPhotos = attachments.filter(a =>
            (navElementId ? a.ownerId === navElementId || navActs.some(act => act.attachmentIds.includes(a.id)) : true),
          );

          const hasSelection = Boolean(navObjectId || navLevelId || navElementId || axisNeedle);
          if (!hasSelection && elements.length === 0) return null;

          const reqChecks = [
            { label: 'Акт АОСР / АООК', ok: navActs.some(a => a.status === 'signed'), count: navActs.length },
            { label: 'Входной контроль / паспорт материала', ok: navBatches.length > 0, count: navBatches.length },
            { label: 'Геодезическая схема СП 70 / СП 126', ok: navGeo.length > 0, count: navGeo.length },
            { label: 'Журнал бетонирования / прогрева (если ЖБ)', ok: navPours.length > 0, count: navPours.length },
            { label: 'Журнал сварочных работ (если КМ)', ok: navWelds.length > 0, count: navWelds.length },
            { label: 'Фотофиксация и сканы', ok: navPhotos.length > 0, count: navPhotos.length },
          ];

          return (
            <div className="info-banner" style={{ marginTop: 14 }}>
              <b>Навигатор ИД по конструкции: Объект → Этаж → Ось → Элемент</b>
              <div className="form-grid" style={{ marginTop: 8 }}>
                {projObjects.length > 0 && (
                  <label>Объект<select value={navObjectId} onChange={e => { setNavObjectId(e.target.value); setNavLevelId(''); setNavElementId(''); }}><option value="">Все объекты</option>{projObjects.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
                )}
                {projLevels.length > 0 && (
                  <label>Этаж / отметка<select value={navLevelId} onChange={e => { setNavLevelId(e.target.value); setNavElementId(''); }}><option value="">Все этажи</option>{projLevels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
                )}
                <label>Конструкция / элемент<select value={navElementId} onChange={e => setNavElementId(e.target.value)}><option value="">Все конструкции</option>{filteredElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                <label>Фильтр по оси / захватке<input value={navAxisQuery} onChange={e => setNavAxisQuery(e.target.value)} placeholder="Напр.: А-Б / 1-4" /></label>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                {reqChecks.map(c => (
                  <span key={c.label} className={`status-pill ${c.ok ? 'verified' : 'warning'}`}>
                    {c.label}: {c.count}
                  </span>
                ))}
              </div>
              {navElementId && (
                <button
                  type="button"
                  className="secondary-button compact-button"
                  style={{ marginTop: 8 }}
                  onClick={() => { setElementId(navElementId); onNotify('Выбранная конструкция привязана к новому акту ниже.'); }}
                >
                  Оформить акт для этой конструкции
                </button>
              )}
            </div>
          );
        })()}
      </section>

      <IdTransferPanel
        projectId={project.id}
        projectName={project.name}
        report={idReport}
        participants={tpl}
        onNotify={onNotify}
        onChanged={onChanged}
      />

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОФИЦИАЛЬНЫЕ БЛАНКИ СП / РД · ЗАПОЛНЕНИЕ НА IPHONE И ПК</span>
            <h3>{editingId ? `Редактирование акта № ${actNumber}` : 'Оформить акт освидетельствования'}</h3>
            <p className="muted-copy">{meta.normativeTitle} · {meta.appendixLabel}</p>
          </div>
        </div>

        <div className="form-grid mobile-single-col">
          <label className="form-wide">
            Бланк документа (СП / РД)
            <select value={templateId} onChange={e => handleTemplateSwitch(e.target.value as ActFormTemplateId)}>
              {ACT_TEMPLATE_CATALOG.map(t => (
                <option key={t.id} value={t.id}>{t.shortName} — {t.appendixLabel}</option>
              ))}
            </select>
          </label>
          <label>Номер акта<input value={actNumber} onChange={e => setActNumber(e.target.value)} placeholder="1" /></label>
          <label>Дата акта<input type="date" value={actDate} onChange={e => setActDate(e.target.value)} /></label>
          <label>Элемент проекта
            <select value={elementId} onChange={e => setElementId(e.target.value)}>
              <option value="">Без привязки к элементу</option>
              {elements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}
            </select>
          </label>
          <label>Статус
            <select value={status} onChange={e => setStatus(e.target.value as 'draft' | 'signed')}>
              <option value="draft">Черновик (на оформлении)</option>
              <option value="signed">Подписан / готов</option>
            </select>
          </label>
          <label className="form-wide">Объект строительства<input value={objectName} onChange={e => setObjectName(e.target.value)} /></label>
          <label className="form-wide">Оси, отметки, захватка, этаж<input value={locationAxis} onChange={e => setLocationAxis(e.target.value)} placeholder="Оси А–Б / 1–4, отм. +3.300" /></label>
        </div>

        <div className="quick-chip-row" aria-label="Быстрые шаблоны формулировки работ">
          {meta.quickWorkPresets.map((preset, idx) => (
            <button key={idx} type="button" className="quick-chip" onClick={() => setWorkDescription(preset)}>
              + {preset}
            </button>
          ))}
        </div>

        <div className="form-grid mobile-single-col">
          <label className="form-wide">1. Наименование работ / конструкций к освидетельствованию
            <textarea rows={2} value={workDescription} onChange={e => setWorkDescription(e.target.value)} placeholder="Укажите работы или выберите быстрый шаблон выше…" />
          </label>
          <label className="form-wide">2. Проектная документация (шифр, листы, автор)
            <input value={projectDocsRef} onChange={e => setProjectDocsRef(e.target.value)} placeholder="Например: 124-КЖ, листы 5–8" />
          </label>
          <label className="form-wide">
            <span className="field-inline-head">
              3. Применённые материалы и документы о качестве
              <button type="button" className="text-button" onClick={insertBatchesToAct}>+ Из входного контроля</button>
            </span>
            <textarea rows={2} value={materialsAndCerts} onChange={e => setMaterialsAndCerts(e.target.value)} placeholder="Бетон B25 W6 (паспорт №…), арматура А500С Ø12 (серт. №…)" />
          </label>
          <label className="form-wide">
            <span className="field-inline-head">
              4. Исполнительные схемы, замеры, испытания
              <button type="button" className="text-button" onClick={insertGeodeticToAct}>+ Из геодезии СП 70</button>
            </span>
            <textarea rows={2} value={testingAndSurveys} onChange={e => setTestingAndSurveys(e.target.value)} placeholder="Исполнительная схема №…, протокол уплотнения/кубиков…" />
          </label>
          <label>5. Дата начала работ<input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
          <label>5. Дата окончания работ<input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></label>
          <label className="form-wide">5а. Соответствие нормам (СП, ТР, ГОСТ)<input value={normComplianceRef} onChange={e => setNormComplianceRef(e.target.value)} /></label>
          <label className="form-wide">6. Разрешаемые последующие работы<input value={nextWorkAllowed} onChange={e => setNextWorkAllowed(e.target.value)} /></label>
          <label>7. Приложения к акту<input value={attachmentsNote} onChange={e => setAttachmentsNote(e.target.value)} /></label>
          <label>Число экземпляров<input inputMode="numeric" value={copiesCount} onChange={e => setCopiesCount(e.target.value)} /></label>
        </div>

        <div className="load-case-detail" style={{ marginTop: 14 }}>
          <div className="field-inline-head">
            <div>
              <span className="kicker">ПОДПИСАНИЕ СТОРОНАМИ</span>
              <h4>Подписи представителей сторон</h4>
              <p className="muted-copy">
                Отметьте «Подписано» и дату; «Оригинал получен» — когда оригинал акта на руках.
                Должность и Ф.И.О. подставляются из шаблона участников проекта.
              </p>
            </div>
            <span className={`status-pill ${signatureSummary.allSigned ? 'verified' : 'warning'}`}>
              {signatureSummary.statusLabel}
            </span>
          </div>
          <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
            {ACT_SIGNATORY_ROLES.map(role => {
              const sig = signatures[role];
              return (
                <div key={role} className="load-case-detail" style={{ padding: 10, borderRadius: 10 }}>
                  <b>{ACT_SIGNATORY_ROLE_LABELS[role]}</b>
                  <div className="form-grid" style={{ marginTop: 8 }}>
                    <label>Должность, Ф.И.О.
                      <input value={sig.signer} onChange={e => updateSignature(role, { signer: e.target.value })} placeholder="Должность, Ф.И.О." />
                    </label>
                    <label>Приказ / доверенность / НРС
                      <input value={sig.basis} onChange={e => updateSignature(role, { basis: e.target.value })} />
                    </label>
                    <label>Дата подписания
                      <input type="date" value={sig.signedDate ?? ''} onChange={e => updateSignature(role, { signedDate: e.target.value || null })} />
                    </label>
                    <label>Срок подписания
                      <input type="date" value={sig.dueDate ?? ''} onChange={e => updateSignature(role, { dueDate: e.target.value || null })} />
                    </label>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={sig.signed}
                        onChange={e => updateSignature(role, e.target.checked ? { signed: true, signedDate: sig.signedDate || todayIso() } : { signed: false, originalReceived: false })}
                      /> Подписано
                    </label>
                    <label className="checkbox-inline">
                      <input
                        type="checkbox"
                        checked={sig.originalReceived}
                        disabled={!sig.signed}
                        onChange={e => updateSignature(role, { originalReceived: e.target.checked })}
                      /> Оригинал получен
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
          {!signatureSummary.allSigned && (
            <p className="muted-copy" style={{ marginTop: 8 }}>{signatureSummary.missingLabel}</p>
          )}
        </div>

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="secondary-button" disabled={busy} onClick={() => photoRef.current?.click()}>
            <Camera size={16} /> Фото ({pendingFiles.filter(f => f.ownerKind === 'inspection').length + carriedAttachmentIds.length})
          </button>
          <input ref={photoRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={e => void onPhotosPicked(e.target.files)} />
          <button className="secondary-button" disabled={busy} onClick={() => scanRef.current?.click()}>
            <Upload size={16} /> Прикрепить скан/PDF ({pendingFiles.filter(f => f.ownerKind === 'act').length})
          </button>
          <input ref={scanRef} type="file" accept=".pdf,application/pdf,image/*" multiple hidden onChange={e => void onScansPicked(e.target.files)} />
          <button className="primary-button" disabled={busy} onClick={() => void saveAct()}>
            <Plus size={16} /> {editingId ? 'Сохранить изменения акта' : 'Сохранить акт'}
          </button>
          {(editingId || prefillDraft) && <button className="secondary-button" onClick={resetActForm}>Очистить / отмена</button>}
        </div>

        {pendingFiles.length > 0 && (
          <div className="photo-strip">
            {pendingFiles.map((p, idx) => (
              <div className="photo-thumb" key={idx}>
                {p.mimeType.startsWith('image/') ? <img src={`data:${p.mimeType};base64,${p.dataBase64}`} alt={p.fileName} /> : <FileText size={28} />}
                <small>{p.fileName}</small>
                <button className="mini-icon-button danger" title="Убрать файл" aria-label="Убрать файл" onClick={() => setPendingFiles(old => old.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РЕЕСТР ИСПОЛНИТЕЛЬНЫХ АКТОВ · ПАКЕТНАЯ РАБОТА</span>
            <h3>Сохранённые бланки СП / РД · {acts.length}{waitingActsCount > 0 ? ` · ждут подписи: ${waitingActsCount}` : ''}</h3>
          </div>
          {acts.length > 0 && (
            <div className="section-actions">
              <select
                aria-label="Фильтр по подписанию актов"
                value={signatureFilter}
                onChange={e => setSignatureFilter(e.target.value as 'all' | 'waiting')}
                style={{ minHeight: 38, padding: '4px 10px', borderRadius: 8 }}
              >
                <option value="all">Все акты</option>
                <option value="waiting">Ждут подписи</option>
              </select>
              <button className="secondary-button compact-button" onClick={toggleSelectAllVisible}>
                <CheckSquare size={14} /> {visibleActs.length > 0 && visibleActs.every(act => selectedActIds.includes(act.id)) ? 'Снять все' : 'Выбрать все'}
              </button>
              {selectedActIds.length > 0 && (
                <>
                  <button className="primary-button compact-button" disabled={busy} onClick={() => void batchSignSelected()}><FileCheck2 size={14} /> Подписать ({selectedActIds.length})</button>
                  <button className="secondary-button compact-button" disabled={busy} onClick={() => void exportSelectedBatchZip(false)}><Archive size={14} /> ZIP выбранных</button>
                  <button className="secondary-button compact-button" disabled={busy} onClick={() => void exportSelectedBatchZip(true)}><Send size={14} /> На ноутбук (ZIP)</button>
                </>
              )}
            </div>
          )}
        </div>
        {acts.length === 0 ? (
          <div>
            <p className="muted-copy">Актов по проекту пока нет. Начните с готового пустого бланка по виду работ — его можно заполнить в приложении или отправить на ноутбук.</p>
            <div className="act-export-bar" style={{ marginTop: 10 }}>
              <button className="primary-button compact-button" onClick={() => nav.go('documents', 'blanks')}>
                <FilePlus2 size={15} /> Открыть библиотеку бланков
              </button>
            </div>
          </div>
        ) : visibleActs.length === 0 ? (
          <p className="muted-copy">Актов, ожидающих подписи сторон, нет — все акты подписаны всеми сторонами.</p>
        ) : (
          <div className="geometry-list">
            {visibleActs.map(act => {
              const tMeta = getActTemplateMeta(act.templateId);
              const actPhotos = attachments.filter(a => act.attachmentIds.includes(a.id));
              const checked = selectedActIds.includes(act.id);
              const actSignature = signatureSummaryByAct.get(act.id) ?? getActSignatureSummary(act);
              return (
                <article className="geometry-item" key={act.id} data-record-id={act.id}>
                  <div className="geometry-item-head">
                    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleSelectAct(act.id)} style={{ width: 20, height: 20, marginTop: 2 }} aria-label={`Выбрать акт ${act.actNumber}`} />
                      <div>
                        <b>{tMeta.shortName} № {act.actNumber} · {act.workDescription}</b>
                        <small>
                          {act.actDate} · {act.locationAxis || 'Оси не указаны'} · Файлов: {actPhotos.length} ·{' '}
                          <span className={`status-pill ${actSignature.allSigned ? 'verified' : 'warning'}`}>{actSignature.statusLabel}</span>
                          {' '}· Оригиналы: {actSignature.originalsReceivedCount}/{actSignature.totalCount}
                        </small>
                        {act.signing?.status === 'returned' && !actSignature.allSigned && (
                          <small style={{ display: 'block' }}>
                            <span className="status-pill danger">Возвращён на доработку</span>
                            {act.signing.returnComment ? ` ${act.signing.returnComment}` : ''}
                          </small>
                        )}
                        {!actSignature.allSigned && (
                          <small className="muted-copy" style={{ display: 'block' }}>{actSignature.missingLabel}</small>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="act-export-bar">
                    <button className="secondary-button compact-button" onClick={() => void exportAct(act, 'docx', false)}>
                      <FileText size={15} /> Word (.docx)
                    </button>
                    <button className="secondary-button compact-button" onClick={() => void exportAct(act, 'xlsx', false)}>
                      <FileSpreadsheet size={15} /> Excel (.xlsx)
                    </button>
                    <button className="secondary-button compact-button" onClick={() => void exportActXml(act)} title="Экспорт XML по структуре Приказа Минстроя № 344/пр">
                      <FileText size={15} /> XML (№ 344/пр)
                    </button>
                    <button className="primary-button compact-button" onClick={() => void exportAct(act, 'docx', true)}>
                      <Send size={15} /> На ноутбук (Word)
                    </button>
                    <button className="primary-button compact-button" onClick={() => void exportAct(act, 'xlsx', true)}>
                      <Share2 size={15} /> На ноутбук (Excel)
                    </button>
                    <button className="secondary-button compact-button" onClick={() => printAct(act)}>
                      <FileText size={15} /> Печать А4
                    </button>
                    <button
                      className="secondary-button compact-button"
                      title="Открыть маршрут подписания и согласования"
                      onClick={() => {
                        requestRecordFocus({ kind: 'act', id: act.id, projectId: project.id });
                        nav.go('documents', 'signing');
                      }}
                    >
                      <Edit3 size={15} /> Подписание
                    </button>
                    <button className="secondary-button compact-button" onClick={() => editAct(act)}>
                      Изменить
                    </button>
                    <button className="mini-icon-button danger" title="Удалить" onClick={() => { if (window.confirm(`Удалить акт № ${act.actNumber}?`)) void ptoRepository.deleteAct(act.id).then(loadActs).then(onChanged); }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
