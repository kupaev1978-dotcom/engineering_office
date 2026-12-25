import { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Calendar, Camera, CheckCircle2, ClipboardList, Cloud, Compass, Download, Edit3, FileCheck2, FilePlus2, FileSpreadsheet, FileText, Flame, FolderArchive, HardHat, Import, LayoutGrid, Lock, MapPin, PackageCheck, Plus, Send, Thermometer, Trash2, Upload } from 'lucide-react';
import type { CalculationTask } from '../../core/calculations/model';
import type { ConstructionElement, Project, ProjectRegistry } from '../../core/projects/model';
import type { ConcreteClassId } from '../../core/field/rebar';
import {
  INSPECTION_KIND_LABELS,
  INSPECTION_STATUS_LABELS,
  WORK_UNIT_LABELS,
  type FieldAttachment,
  type FieldInspectionRecord,
  type InspectionKind,
  type InspectionStatus,
  type WeldingLogEntry,
  type WorkUnitLabel,
  type WorkVolumeItem,
} from '../../core/pto/model';
import {
  buildDraftActFromInspection,
  buildDraftActFromPourLog,
  buildDraftActFromWorkItem,
  type SmartAosrDraft,
} from '../../core/pto/idPackage';
import {
  buildWorkItemsFromSolids,
  findStaleWorkItems,
  summarizeWorkSchedule,
  syncWorkItemsWithSolids,
  validateFieldInspection,
  validateWorkVolumeItem,
  workScheduleToCsv,
} from '../../core/pto/operations';
import type { SolidModel } from '../../core/geometry/solids/model';
import {
  evaluateConcreteMaturity,
  validateConcretePourLog,
  type ConcretePourLog,
} from '../../core/pto/concreteMaturity';
import {
  evaluateGeodeticPoint,
  summarizeGeodeticSurvey,
  validateGeodeticMeasurement,
  type GeodeticMeasurement,
} from '../../core/pto/geodeticSurvey';
import {
  acceptancesToCsv,
  BATCH_STATUS_LABELS,
  sumAcceptancesForItem,
  validateMaterialBatch,
  validateWorkAcceptance,
  type MaterialBatchRecord,
  type MaterialBatchStatus,
  type WorkAcceptanceEntry,
} from '../../core/pto/workLogs';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { solidRepository } from '../../infrastructure/database/solidRepository';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { base64ToBytes, bytesToBase64, compressSiteImage, sha256Hex } from '../../infrastructure/media/imageCompression';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { ExecutiveActsPanel } from './ExecutiveActsPanel';
import { PtoScheduleAndKsPanel } from './PtoScheduleAndKsPanel';
import { TtkKokkPanel } from './TtkKokkPanel';
import { WarehouseM29Panel } from './WarehouseM29Panel';
import { Pto2026CompliancePanel } from './Pto2026CompliancePanel';
import { ToleranceQuickCard } from '../field/ToleranceQuickCard';
import { buildJvkMinstroyXml, buildOjrMinstroyXml } from '../../core/pto/minstroyXmlExport';
import type { CustomTtkTemplate, KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from '../../core/pto/acts';
import { useAppNav } from '../navigation/AppNav';
import { ScreenHeader } from '../navigation/ScreenHeader';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';
import { BlankFormsPanel } from './BlankFormsPanel';
import { ElementPassportPanel } from './ElementPassportPanel';
import { NoticesPanel } from './NoticesPanel';
import { AuthorSupervisionPanel } from './AuthorSupervisionPanel';
import { ExcelBridgePanel } from './ExcelBridgePanel';
import { PlanMarkupPanel } from './PlanMarkupPanel';
import { IfcModelPanel } from './IfcModelPanel';
import { PassportOcrPanel } from './PassportOcrPanel';
import { TypicalRemarksPanel } from './TypicalRemarksPanel';
import { ObjectReadinessPanel } from './ObjectReadinessPanel';
import { PprPanel } from './PprPanel';
import { TestReportsPanel } from './TestReportsPanel';
import { InstallLogPanel } from './InstallLogPanel';
import { ShiftReportPanel } from './ShiftReportPanel';
import { IdKitPanel } from './IdKitPanel';
import { SigningPanel } from './SigningPanel';
import { DocTemplatesPanel } from './DocTemplatesPanel';
import { IdExchangePanel } from './IdExchangePanel';
import { TeamSyncPanel } from './TeamSyncPanel';
import { PhotoFixationPanel } from './PhotoFixationPanel';
import {
  DOCUMENT_AREA_LABELS,
  TEAM_ROLE_LABELS,
  getDocumentAccess,
  resolveCurrentMember,
  type DocumentArea,
  type TeamMember,
} from '../../core/pto/teamAccess';
import { TEAM_CHANGED_EVENT, loadProjectTeam } from '../../infrastructure/sync/teamStorage';

type DocTab = 'id-kit' | 'signing' | 'doc-templates' | 'id-exchange' | 'team-sync' | 'photo' | 'acts' | 'ttk-kokk' | 'vor' | 'm29-warehouse' | 'gost-2026' | 'ks-gantt' | 'journal' | 'curing' | 'batches' | 'welding' | 'geodetic' | 'blanks' | 'readiness' | 'ppr' | 'passport' | 'notices' | 'tests' | 'install' | 'shift-report' | 'supervision' | 'excel-bridge' | 'plans' | 'ifc' | 'passport-ocr' | 'typical-remarks';

/** Экраны раздела: каждый открывается на весь экран со своей кнопкой возврата. */
const DOC_SCREEN_META: Record<DocTab, { title: string; hint: string; Icon: typeof FileText }> = {
  'id-kit': { title: 'Комплект ИД', hint: 'Единый том исполнительной документации: готовность, что мешает сдаче, матрица по элементам, реестр и ZIP', Icon: FolderArchive },
  signing: { title: 'Подписание и согласование', hint: 'Маршрут подписания актов: ответственные и сроки, напоминания о просрочке, журнал действий, электронная подпись и QR-подтверждение', Icon: Edit3 },
  'doc-templates': { title: 'Шаблоны документов', hint: 'Шаблоны актов, протоколов и отчётов под требования заказчика: реквизиты, формулировки, состав полей', Icon: FileText },
  'id-exchange': { title: 'Обмен и интеграция ИД', hint: 'Выгрузка и загрузка комплекта ИД в XML, PDF/A и ЭЦП/ЭДО, импорт схем DWG/DXF и API для внешних систем', Icon: Send },
  'team-sync': { title: 'Синхронизация и роли команды', hint: 'Облачная синхронизация данных между устройствами и роли участников: инженер ПТО, прораб, стройконтроль, заказчик', Icon: Cloud },
  photo: { title: 'Фотофиксация', hint: 'Геометка и время съёмки, привязка к оси, этажу и элементу, альбомы по захваткам, пары «до/после» и быстрый просмотр по QR-коду', Icon: Camera },
  'shift-report': { title: 'Отчёт за смену', hint: 'Сводка за день: выполненные работы, приёмки КС-6а, заливки и прогрев, замечания, протоколы, геодезия, извещения, журналы сварки и монтажа · Word/PDF', Icon: FileCheck2 },
  install: { title: 'Журнал монтажных работ', hint: 'Монтаж сборных ЖБ и стальных конструкций: строповка, временное закрепление, отметки и допуски СП 70, геодезический контроль', Icon: HardHat },
  tests: { title: 'Протоколы испытаний', hint: 'Бетон ГОСТ 18105, гидравлические и пневматические испытания, изоляция, уплотнение грунта', Icon: ClipboardList },
  notices: { title: 'Извещения о работах', hint: 'Извещения о начале, окончании, приостановке и возобновлении строительства по СП 48.13330 п. 6.2.3', Icon: Send },
  supervision: { title: 'Авторский надзор', hint: 'Журнал записей авторского надзора и реестр предписаний: сроки, статусы «выдано / устранено / проверено», Word/PDF', Icon: FileText },
  'excel-bridge': { title: 'Excel-мост и обмен с 1С', hint: 'Шаблоны массового импорта, выгрузка всех реестров и формы КС-2/КС-3/М-29 для 1С', Icon: FileSpreadsheet },
  plans: { title: 'Планы и замечания', hint: 'PDF/растр-план как подложка: пины замечаний и фото, масштаб и зум, версии с переносом пинов и сравнение редакций', Icon: MapPin },
  ifc: { title: 'BIM/IFC модель', hint: 'Импорт IFC: элементы, объёмы и свойства; привязка ВОР и замечаний к модели', Icon: Box },
  'passport-ocr': { title: 'OCR паспортов', hint: 'Фото паспорта или сертификата → марка, ГОСТ, партия, дата, количество → партия ЖВК и входной контроль', Icon: PackageCheck },
  'typical-remarks': { title: 'Типовые замечания', hint: 'Библиотека формулировок с нормой, сроком и ответственным · голосовой ввод · локальные напоминания и Web Push', Icon: ClipboardList },
  passport: { title: 'Паспорт элемента', hint: 'Проверки, ВОР, КОКК, АОСР, дефицит материалов и замечания по выбранной конструкции', Icon: FileText },
  ppr: { title: 'ППР · Проект производства работ', hint: '14 разделов, графики движения рабочих и поступления материалов по дням, ПК и ТТК', Icon: ClipboardList },
  readiness: { title: 'Готовность объекта', hint: 'Шахматка «оси и этажи × виды работ» и сводка для планёрки', Icon: LayoutGrid },
  acts: { title: 'Акты АОСР', hint: 'Акты освидетельствования скрытых работ по СП и рабочей документации', Icon: FileText },
  blanks: { title: 'Бланки актов', hint: 'Пустые бланки по видам работ: заполнить в приложении или отправить на ноутбук', Icon: ClipboardList },
  'ttk-kokk': { title: 'ТТК и КОКК', hint: 'Технологические карты и карты операционного контроля по захватам', Icon: ClipboardList },
  vor: { title: 'ВОР и КС-6а', hint: 'Ведомость объёмов работ, приёмки и накопительная ведомость', Icon: ClipboardList },
  'm29-warehouse': { title: 'Склад М-29 и заявка', hint: 'Баланс материалов, перерасход и заявка снабжению', Icon: PackageCheck },
  'gost-2026': { title: 'Светофор ИД и АООК', hint: 'Комплектность исполнительной документации по элементам', Icon: CheckCircle2 },
  'ks-gantt': { title: 'КС-2/3/6/11/14 и график', hint: 'Формы КС, закрытие объекта КС-11/14, трудоёмкость и календарный график производства работ', Icon: Calendar },
  journal: { title: 'Замечания', hint: 'Замечания стройконтроля, фотофиксация и АОСР по записи', Icon: Camera },
  curing: { title: 'Прогрев бетона', hint: 'Журнал заливки, температуры и выдержки бетона', Icon: Thermometer },
  batches: { title: 'Входной контроль', hint: 'Партии материалов, паспорта и сертификаты', Icon: PackageCheck },
  welding: { title: 'Журнал сварки', hint: 'Сварные соединения, ВИК/УЗК и исполнители', Icon: Flame },
  geodetic: { title: 'Геодезия СП 70', hint: 'Исполнительная схема отклонений и допуски', Icon: Compass },
};

/** Соответствие экранов раздела областям доступа ролей команды ПТО. */
const DOC_TAB_AREA: Record<DocTab, DocumentArea> = {
  'id-kit': 'idKit',
  signing: 'signing',
  'doc-templates': 'templates',
  'id-exchange': 'exchange',
  'team-sync': 'team',
  photo: 'journals',
  'shift-report': 'journals',
  install: 'journals',
  tests: 'tests',
  notices: 'journals',
  supervision: 'journals',
  'excel-bridge': 'exchange',
  plans: 'journals',
  ifc: 'exchange',
  'passport-ocr': 'journals',
  'typical-remarks': 'journals',
  passport: 'readiness',
  ppr: 'ppr',
  readiness: 'readiness',
  acts: 'acts',
  blanks: 'acts',
  'ttk-kokk': 'kokk',
  vor: 'vor',
  'm29-warehouse': 'warehouse',
  'gost-2026': 'idKit',
  'ks-gantt': 'vor',
  journal: 'journals',
  curing: 'journals',
  batches: 'journals',
  welding: 'journals',
  geodetic: 'journals',
};


const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');
const uid = () => crypto.randomUUID();
const stamp = () => new Date().toISOString();
const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const escHtml = (text: string) => text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export function DocumentsWorkspace({
  projects,
  elements,
  registry,
  activeProjectId,
  onNotify,
}: {
  projects: Project[];
  elements: ConstructionElement[];
  registry?: ProjectRegistry;
  activeProjectId?: string;
  onNotify: (message: string) => void;
}) {
  const nav = useAppNav();
  const screen = (nav.screen ?? '') as DocTab | '';
  // На хабе раздела ни одна панель не открыта: экран выбирается карточкой.
  const tab: DocTab | '' = screen;
  const setTab = (next: DocTab) => nav.go('documents', next);

  // Переход на конкретный экран по запросу из другого модуля («На объекте сегодня», отчёт за смену и т.п.)
  useEffect(() => {
    const apply = (target: string | null | undefined) => {
      if (target && target in DOC_SCREEN_META) nav.go('documents', target);
    };
    try {
      const stored = window.localStorage.getItem('eo-doc-target-tab');
      if (stored) {
        window.localStorage.removeItem('eo-doc-target-tab');
        apply(stored);
      }
    } catch { /* ignore */ }
    const handler = (event: Event) => apply((event as CustomEvent<string>).detail);
    window.addEventListener('eo-doc-tab', handler);
    return () => window.removeEventListener('eo-doc-tab', handler);
  }, [nav.go]);
  const [projectId, setProjectId] = useState(activeProjectId || projects[0]?.id || '');
  const [passportElementId, setPassportElementId] = useState('');
  const [workItems, setWorkItems] = useState<WorkVolumeItem[]>([]);
  const [acceptances, setAcceptances] = useState<WorkAcceptanceEntry[]>([]);
  const [inspections, setInspections] = useState<FieldInspectionRecord[]>([]);
  const [attachments, setAttachments] = useState<FieldAttachment[]>([]);
  const [pourLogs, setPourLogs] = useState<ConcretePourLog[]>([]);
  const [batches, setBatches] = useState<MaterialBatchRecord[]>([]);
  const [geodeticPoints, setGeodeticPoints] = useState<GeodeticMeasurement[]>([]);
  const [weldingLogs, setWeldingLogs] = useState<WeldingLogEntry[]>([]);
  const [customTtkTemplates, setCustomTtkTemplates] = useState<CustomTtkTemplate[]>([]);
  const [kokkList, setKokkList] = useState<KokkInspectionRecord[]>([]);
  const [executiveActsList, setExecutiveActsList] = useState<ExecutiveActRecord[]>([]);
  const [projectSolids, setProjectSolids] = useState<SolidModel[]>([]);
  const [projectCalculations, setProjectCalculations] = useState<CalculationTask[]>([]);
  const [participantsTpl, setParticipantsTpl] = useState<ProjectParticipantsTemplate | null>(null);
  const [prefillAosr, setPrefillAosr] = useState<SmartAosrDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [teamMember, setTeamMember] = useState<TeamMember | null>(null);

  useEffect(() => {
    const refreshMember = () => {
      if (!projectId) {
        setTeamMember(null);
        return;
      }
      const team = loadProjectTeam(projectId);
      setTeamMember(team ? resolveCurrentMember(team, team.currentMemberId) : null);
    };
    refreshMember();
    window.addEventListener(TEAM_CHANGED_EVENT, refreshMember);
    return () => window.removeEventListener(TEAM_CHANGED_EVENT, refreshMember);
  }, [projectId, tab]);

  const activeRole = teamMember?.role ?? null;
  const tabAccess = tab ? getDocumentAccess(activeRole, DOC_TAB_AREA[tab]) : 'edit';
  const accessBlocked = Boolean(activeRole && tab && tabAccess === 'none');
  const accessReadOnly = Boolean(activeRole && tab && tabAccess === 'read');

  // Batch passport PDF/photo upload ref
  const batchFileRef = useRef<HTMLInputElement>(null);
  const [batchUploadTargetId, setBatchUploadTargetId] = useState<string>('');

  // Welding log form
  const [wDate, setWDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [wJoint, setWJoint] = useState('Узел У-1 (балка Б-1 к колонне К-1)');
  const [wSteel, setWSteel] = useState('С245 / С345');
  const [wElectrode, setWElectrode] = useState('УОНИ-13/55 Ø3 мм');
  const [wStamp, setWStamp] = useState('Клеймо № 12');
  const [wMethod, setWMethod] = useState<WeldingLogEntry['inspectionMethod']>('ВИК + УЗК');
  const [wResult, setWResult] = useState<WeldingLogEntry['result']>('accepted');
  const [wElemId, setWElemId] = useState('');

  // VOR + KS-6a period form
  const [code, setCode] = useState('ВОР-1');
  const [workName, setWorkName] = useState('');
  const [unitLabel, setUnitLabel] = useState<WorkUnitLabel>('м³');
  const [plannedQty, setPlannedQty] = useState('');
  const [completedQty, setCompletedQty] = useState('0');
  const [normMat, setNormMat] = useState('');
  const [actualMat, setActualMat] = useState('0');
  const [unitRate, setUnitRate] = useState('');
  const [workElementId, setWorkElementId] = useState('');
  const [workNote, setWorkNote] = useState('');
  const [ksFromDate, setKsFromDate] = useState('');
  const [ksToDate, setKsToDate] = useState('');
  const [accItemId, setAccItemId] = useState('');
  const [accDate, setAccDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [accQty, setAccQty] = useState('');
  const [accRef, setAccRef] = useState('');
  const [accPerformer, setAccPerformer] = useState('');

  // Inspection / AOSR form
  const [editingInspId, setEditingInspId] = useState<string | null>(null);
  const [inspKind, setInspKind] = useState<InspectionKind>('defect');
  const [inspTitle, setInspTitle] = useState('');
  const [inspAxis, setInspAxis] = useState('');
  const [inspNorm, setInspNorm] = useState('СП 63.13330 / СП 70.13330');
  const [inspResp, setInspResp] = useState('');
  const [inspDue, setInspDue] = useState('');
  const [inspElementId, setInspElementId] = useState('');
  const [inspDesc, setInspDesc] = useState('');
  const [pendingPhotos, setPendingPhotos] = useState<Array<{ fileName: string; mimeType: string; bytes: Uint8Array; sha256: string; dataBase64: string }>>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | InspectionStatus>('all');
  const fileRef = useRef<HTMLInputElement>(null);

  // Concrete curing form
  const [pourStruct, setPourStruct] = useState('');
  const [pourDate, setPourDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [pourClass, setPourClass] = useState<ConcreteClassId>('B25');
  const [pourVolume, setPourVolume] = useState('18');
  const [pourTargetPct, setPourTargetPct] = useState('70');
  const [pourElementId, setPourElementId] = useState('');
  const [pourNote, setPourNote] = useState('');
  const [tempDrafts, setTempDrafts] = useState<Record<string, { hours: string; temp: string; note: string }>>({});

  // Material batches form
  const [batchMat, setBatchMat] = useState('');
  const [batchSupplier, setBatchSupplier] = useState('');
  const [batchNum, setBatchNum] = useState('');
  const [batchInvoice, setBatchInvoice] = useState('');
  const [batchDate, setBatchDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchQty, setBatchQty] = useState('24');
  const [batchUnit, setBatchUnit] = useState<WorkUnitLabel>('м³');
  const [batchClass, setBatchClass] = useState('B25 W6 F150');
  const [batch7d, setBatch7d] = useState('');
  const [batch28d, setBatch28d] = useState('');
  const [batchElemId, setBatchElemId] = useState('');
  const [batchNote, setBatchNote] = useState('');

  // Geodetic survey form
  const [geoAxis, setGeoAxis] = useState('А/1');
  const [geoX, setGeoX] = useState('0');
  const [geoY, setGeoY] = useState('0');
  const [geoDx, setGeoDx] = useState('6');
  const [geoDy, setGeoDy] = useState('-4');
  const [geoDh, setGeoDh] = useState('5');
  const [geoAllowPlan, setGeoAllowPlan] = useState('15');
  const [geoAllowElev, setGeoAllowElev] = useState('15');
  const [geoElemId, setGeoElemId] = useState('');
  const [geoNote, setGeoNote] = useState('');

  useEffect(() => {
    if (activeProjectId && projects.some(p => p.id === activeProjectId)) setProjectId(activeProjectId);
    else if (!projects.some(p => p.id === projectId)) setProjectId(projects[0]?.id ?? '');
  }, [activeProjectId, projects, projectId]);

  const projectElements = useMemo(() => elements.filter(e => e.projectId === projectId), [elements, projectId]);
  useEffect(() => {
    if (!projectElements.some(e => e.id === passportElementId)) setPassportElementId(projectElements[0]?.id ?? '');
  }, [projectElements, passportElementId]);

  // Переход из быстрого поиска: выбрать элемент или подсветить запись нужного раздела.
  useRecordFocus(
    ['element', 'workItem', 'inspection', 'batch', 'pourLog', 'welding', 'geodetic'],
    target => {
      if (target.kind === 'element') {
        setPassportElementId(target.elementId ?? target.id);
      }
      if (target.kind === 'inspection') {
        setStatusFilter('all');
      }
      flashRecordElement(target.kind === 'element' ? target.elementId ?? target.id : target.id);
    },
    { accept: target => target.projectId === projectId, readyKey: projectId },
  );

  const summary = useMemo(() => summarizeWorkSchedule(workItems), [workItems]);
  const geoSummary = useMemo(() => summarizeGeodeticSurvey(geodeticPoints), [geodeticPoints]);
  const staleVorItems = useMemo(() => findStaleWorkItems(workItems, projectSolids), [workItems, projectSolids]);

  const refresh = async () => {
    if (!projectId) {
      setWorkItems([]); setAcceptances([]); setInspections([]); setAttachments([]); setPourLogs([]); setBatches([]); setGeodeticPoints([]); setWeldingLogs([]); setCustomTtkTemplates([]); setKokkList([]); setExecutiveActsList([]); setProjectSolids([]); setProjectCalculations([]); setParticipantsTpl(null);
      return;
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [w, acc, ins, att, pours, bt, geo, weld, ttks, kokks, actsRows, sols, tpl, calcs] = await Promise.all([
          ptoRepository.listWorkItems(projectId),
          ptoRepository.listAcceptances(projectId),
          ptoRepository.listInspections(projectId),
          ptoRepository.listAttachments(projectId),
          ptoRepository.listPourLogs(projectId),
          ptoRepository.listBatches(projectId),
          ptoRepository.listGeodetic(projectId),
          ptoRepository.listWeldingLogs(projectId),
          ptoRepository.listTtkTemplates(projectId),
          ptoRepository.listKokkInspections(projectId),
          ptoRepository.listActs(projectId),
          solidRepository.list(projectId),
          ptoRepository.getParticipantsTemplate(projectId),
          calculationRepository.list(),
        ]);
        const sortedW = w.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        setWorkItems(sortedW);
        setAccItemId(curr => sortedW.some(x => x.id === curr) ? curr : sortedW[0]?.id ?? '');
        setAcceptances(acc.sort((a, b) => b.acceptedDate.localeCompare(a.acceptedDate)));
        setInspections(ins.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        setAttachments(att);
        setPourLogs(pours.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        setBatches(bt.sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate)));
        setGeodeticPoints(geo.sort((a, b) => a.axisLabel.localeCompare(b.axisLabel)));
        setWeldingLogs(weld.sort((a, b) => b.weldDate.localeCompare(a.weldDate)));
        setCustomTtkTemplates(ttks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        setKokkList(kokks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
        setExecutiveActsList(actsRows.sort((a, b) => b.actDate.localeCompare(a.actDate)));
        setProjectSolids(sols);
        setProjectCalculations(calcs.filter(c => c.projectId === projectId));
        setParticipantsTpl(tpl ?? null);
        return;
      } catch (error) {
        // При холодном старте IndexedDB иногда отвечает с задержкой — одна повторная попытка.
        if (attempt === 0) {
          await new Promise(resolve => window.setTimeout(resolve, 250));
          continue;
        }
        throw error;
      }
    }
  };

  const launchSmartAosr = (draft: SmartAosrDraft) => {
    setPrefillAosr(draft);
    setTab('acts');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onBatchCertPicked = async (files: FileList | null) => {
    if (!files || files.length === 0 || !batchUploadTargetId || !projectId) return;
    setBusy(true);
    try {
      let count = 0;
      for (const f of Array.from(files)) {
        let bytes: Uint8Array;
        let fileName = f.name;
        let mimeType = f.type || 'application/pdf';
        if (f.type.startsWith('image/')) {
          const comp = await compressSiteImage(f);
          bytes = comp.bytes;
          fileName = comp.fileName;
          mimeType = comp.mimeType;
        } else {
          bytes = new Uint8Array(await f.arrayBuffer());
          if (bytes.length > 15 * 1024 * 1024) throw new Error(`Файл ${f.name} превышает 15 МБ.`);
        }
        const att: FieldAttachment = {
          id: uid(),
          projectId,
          ownerKind: 'batch',
          ownerId: batchUploadTargetId,
          fileName,
          mimeType,
          sizeBytes: bytes.length,
          sha256: await sha256Hex(bytes),
          dataBase64: bytesToBase64(bytes),
          createdAt: stamp(),
        };
        await ptoRepository.saveAttachment(att);
        count += 1;
      }
      await refresh();
      onNotify(`Приложено паспортов/сертификатов к партии: ${count}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить скан-копию паспорта.');
    } finally {
      setBusy(false);
      if (batchFileRef.current) batchFileRef.current.value = '';
    }
  };

  const createWeldingEntry = async () => {
    if (!projectId || !wJoint.trim()) { onNotify('Укажите стык/узел сварки.'); return; }
    const now = stamp();
    const entry: WeldingLogEntry = {
      id: uid(),
      projectId,
      elementId: wElemId || null,
      weldDate: wDate,
      jointLocation: wJoint.trim(),
      steelGrade: wSteel.trim(),
      electrodeOrWire: wElectrode.trim(),
      welderStamp: wStamp.trim(),
      inspectionMethod: wMethod,
      result: wResult,
      note: '',
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    await ptoRepository.saveWeldingLog(entry);
    await refresh();
    onNotify('Запись добавлена в журнал сварочных работ.');
  };

  const syncStaleVorFromSolids = async () => {
    const updates = syncWorkItemsWithSolids(workItems, projectSolids);
    if (!updates.length) return;
    setBusy(true);
    try {
      await ptoRepository.bulkSaveWorkItems(updates);
      await refresh();
      onNotify(`Синхронизировано устаревших позиций ВОР: ${updates.length}.`);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void refresh().catch(error => onNotify(error instanceof Error ? `Не удалось загрузить документы ПТО: ${error.message}` : 'Не удалось загрузить документы ПТО.'));
  }, [projectId]);

  useEffect(() => {
    if (tab !== 'passport' || !projectId) return;
    void calculationRepository.list()
      .then(calcs => setProjectCalculations(calcs.filter(c => c.projectId === projectId)))
      .catch(() => undefined);
  }, [tab, projectId]);

  const createWorkItem = async () => {
    if (!projectId) { onNotify('Сначала создайте проект.'); return; }
    const now = stamp();
    const planned = parseNum(plannedQty || '0');
    const completed = parseNum(completedQty || '0');
    const normM = normMat.trim() ? parseNum(normMat) : planned;
    const actM = actualMat.trim() ? parseNum(actualMat) : completed;
    const rate = unitRate.trim() ? parseNum(unitRate) : null;
    const item: WorkVolumeItem = {
      id: uid(), projectId, elementId: workElementId || null,
      code: code.trim() || `ВОР-${workItems.length + 1}`, name: workName.trim(), unitLabel,
      plannedQuantity: planned, completedQuantity: completed, normativeMaterialQty: normM, actualMaterialQty: actM,
      unitRateCost: rate, sourceSolidId: null, sourceSolidRevision: null, note: workNote.trim(),
      createdAt: now, updatedAt: now, revision: 1,
    };
    const v = validateWorkVolumeItem(item);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.saveWorkItem(item);
      setWorkName(''); setPlannedQty(''); setCompletedQty('0'); setNormMat(''); setActualMat('0'); setUnitRate(''); setWorkNote('');
      setCode(`ВОР-${workItems.length + 2}`);
      await refresh();
      onNotify('Позиция ведомости объёмов сохранена.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить позицию ВОР.');
    } finally { setBusy(false); }
  };

  const importFromSolids = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const solids = await solidRepository.list(projectId);
      const added = buildWorkItemsFromSolids(solids, workItems, projectId);
      if (added.length === 0) { onNotify('Новых 3D-моделей для импорта в ВОР не найдено.'); return; }
      await ptoRepository.bulkSaveWorkItems(added);
      await refresh();
      onNotify(`Импортировано позиций из 3D-моделей: ${added.length}.`);
    } catch {
      onNotify('Не удалось импортировать объёмы из моделей.');
    } finally { setBusy(false); }
  };

  const updateWorkFields = async (item: WorkVolumeItem, patch: Partial<Pick<WorkVolumeItem, 'plannedQuantity' | 'completedQuantity' | 'normativeMaterialQty' | 'actualMaterialQty' | 'unitRateCost'>>) => {
    const updated: WorkVolumeItem = { ...item, ...patch, updatedAt: stamp(), revision: item.revision + 1 };
    const v = validateWorkVolumeItem(updated);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    await ptoRepository.saveWorkItem(updated);
    await refresh();
    onNotify(`Обновлена позиция ${item.code}.`);
  };

  const addAcceptance = async () => {
    if (!projectId || !accItemId) { onNotify('Выберите позицию ВОР.'); return; }
    const entry: WorkAcceptanceEntry = {
      id: uid(), projectId, workItemId: accItemId, acceptedDate: accDate, quantity: parseNum(accQty),
      actRef: accRef.trim(), performer: accPerformer.trim(), note: '', createdAt: stamp(),
    };
    const v = validateWorkAcceptance(entry);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    await ptoRepository.addAcceptance(entry);
    setAccQty(''); setAccRef('');
    await refresh();
    onNotify('Акт приёмки КС-6а зафиксирован, итоговый факт пересчитан.');
  };

  const exportCsv = () => {
    const csv = workScheduleToCsv(workItems);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `vor-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const exportKs6aCsv = () => {
    const csv = acceptancesToCsv(acceptances, workItems, ksFromDate || undefined, ksToDate || undefined);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `ks6a-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url);
  };

  const printVorPdf = () => {
    const projName = projects.find(p => p.id === projectId)?.name ?? 'Проект';
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати PDF.'); return; }
    const rows = workItems.map(item => {
      const pct = item.plannedQuantity > 0 ? ((item.completedQuantity / item.plannedQuantity) * 100).toFixed(1) : '0.0';
      const diff = item.actualMaterialQty - item.normativeMaterialQty;
      return `<tr><td>${escHtml(item.code)}</td><td>${escHtml(item.name)}</td><td>${escHtml(item.unitLabel)}</td><td>${item.plannedQuantity}</td><td>${item.completedQuantity} (${pct}%)</td><td>${item.normativeMaterialQty}</td><td>${item.actualMaterialQty}</td><td>${diff > 0 ? '+' : ''}${diff.toFixed(3)}</td></tr>`;
    }).join('');
    w.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Ведомость объёмов работ</title><style>@page{size:A4 landscape;margin:12mm}body{font-family:Arial,sans-serif;font-size:10pt}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #999;padding:5px 7px;text-align:left}th{background:#f0f3f7}</style></head><body><h2>Ведомость объёмов работ и расхода материалов (ВОР / М-29)</h2><p>Проект: ${escHtml(projName)} · Позиций: ${workItems.length} · Среднее выполнение: ${summary.averageVolumeProgressPercent.toFixed(1)}%</p><table><thead><tr><th>Код</th><th>Наименование</th><th>Ед.</th><th>План</th><th>Факт (%)</th><th>Норма мат.</th><th>Факт мат.</th><th>Отклонение</th></tr></thead><tbody>${rows}</tbody></table><script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  const onFilesPicked = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const next: typeof pendingPhotos = [];
      for (const file of Array.from(files)) {
        const compressed = await compressSiteImage(file);
        const hash = await sha256Hex(compressed.bytes);
        next.push({ fileName: compressed.fileName, mimeType: compressed.mimeType, bytes: compressed.bytes, sha256: hash, dataBase64: bytesToBase64(compressed.bytes) });
      }
      setPendingPhotos(old => [...old, ...next]);
      onNotify(`Подготовлено фото/файлов: ${next.length}.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось обработать фото.');
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const resetInspForm = () => {
    setEditingInspId(null);
    setInspTitle(''); setInspAxis(''); setInspDesc(''); setInspResp(''); setInspDue(''); setPendingPhotos([]);
  };

  const saveInspection = async () => {
    if (!projectId) { onNotify('Сначала создайте проект.'); return; }
    const now = stamp();
    const existing = editingInspId ? inspections.find(i => i.id === editingInspId) ?? null : null;
    const recordId = existing?.id ?? uid();
    const createdAttachments: FieldAttachment[] = pendingPhotos.map(p => ({
      id: uid(), projectId, ownerKind: 'inspection', ownerId: recordId,
      fileName: p.fileName, mimeType: p.mimeType, sizeBytes: p.bytes.length, sha256: p.sha256, dataBase64: p.dataBase64, createdAt: now,
    }));
    const record: FieldInspectionRecord = {
      id: recordId, projectId, elementId: inspElementId || null, kind: inspKind,
      title: inspTitle.trim(), locationAxis: inspAxis.trim(), description: inspDesc.trim(),
      normativeRef: inspNorm.trim(), responsible: inspResp.trim(), dueDate: inspDue || null,
      status: existing?.status ?? 'open',
      attachmentIds: [...(existing?.attachmentIds ?? []), ...createdAttachments.map(a => a.id)],
      createdAt: existing?.createdAt ?? now, updatedAt: now, revision: (existing?.revision ?? 0) + 1,
    };
    const v = validateFieldInspection(record);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      for (const att of createdAttachments) await ptoRepository.saveAttachment(att);
      await ptoRepository.saveInspection(record);
      resetInspForm();
      await refresh();
      onNotify(existing ? 'Запись журнала обновлена.' : 'Запись журнала и фотофиксация сохранены.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить запись журнала.');
    } finally { setBusy(false); }
  };

  const startEditInspection = (rec: FieldInspectionRecord) => {
    setEditingInspId(rec.id); setInspKind(rec.kind); setInspElementId(rec.elementId ?? '');
    setInspTitle(rec.title); setInspAxis(rec.locationAxis); setInspNorm(rec.normativeRef);
    setInspResp(rec.responsible); setInspDue(rec.dueDate ?? ''); setInspDesc(rec.description);
    setPendingPhotos([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const changeInspectionStatus = async (record: FieldInspectionRecord, nextStatus: InspectionStatus) => {
    await ptoRepository.saveInspection({ ...record, status: nextStatus, updatedAt: stamp(), revision: record.revision + 1 });
    await refresh();
    onNotify(`Статус «${record.title}» → ${INSPECTION_STATUS_LABELS[nextStatus]}.`);
  };

  const printAosr344 = (rec: FieldInspectionRecord) => {
    const project = projects.find(p => p.id === projectId);
    const element = rec.elementId ? elements.find(e => e.id === rec.elementId) : null;
    const photos = attachments.filter(a => rec.attachmentIds.includes(a.id) && a.mimeType.startsWith('image/'));
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати бланка АОСР.'); return; }
    const photoHtml = photos.map(p => `<div style="display:inline-block;margin:6px;text-align:center"><img src="data:${escHtml(p.mimeType)};base64,${p.dataBase64}" style="max-width:210px;max-height:150px;border:1px solid #888"/><div style="font-size:8pt">${escHtml(p.fileName)}</div></div>`).join('');
    w.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>АОСР — ${escHtml(rec.title)}</title><style>@page{size:A4;margin:15mm}body{font-family:"Times New Roman",serif;font-size:11pt;line-height:1.4;color:#111}h1{font-size:13pt;text-align:center;margin:0}h2{font-size:11pt;text-align:center;margin:4px 0 14px;font-weight:normal}.line{border-bottom:1px solid #000;min-height:18px;padding:2px 4px;margin-bottom:8px}.lbl{font-size:9.5pt;color:#444}.sigs{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:22px}.sig{border-top:1px solid #000;padding-top:4px;font-size:9.5pt;margin-top:28px}</style></head><body><h1>АКТ ОСВИДЕТЕЛЬСТВОВАНИЯ СКРЫТЫХ РАБОТ</h1><h2>(шаблон по Приказу Минстроя России № 344/пр)</h2><div class="lbl">Объект капитального строительства</div><div class="line">${escHtml(project ? `${project.code} · ${project.name}` : '—')}</div><div class="lbl">1. К освидетельствованию предъявлены следующие работы</div><div class="line"><b>${escHtml(rec.title)}</b>${element ? ` (${escHtml(element.code)} · ${escHtml(element.name)})` : ''}</div><div class="lbl">2. Место выполнения (оси, отметки, захватка)</div><div class="line">${escHtml(rec.locationAxis || '—')}</div><div class="lbl">3. Работы выполнены по проектной документации и нормативным требованиям</div><div class="line">${escHtml(rec.normativeRef || 'СП 63.13330 / СП 70.13330')}</div><div class="lbl">4. Состав работ, применяемые материалы, замеры и описание</div><div class="line">${escHtml(rec.description || '—')}</div><div class="lbl">5. Ответственный производитель работ / срок / статус</div><div class="line">${escHtml(rec.responsible || '—')} · ${escHtml(INSPECTION_STATUS_LABELS[rec.status])}${rec.dueDate ? ` · дата ${escHtml(rec.dueDate)}` : ''}</div>${photoHtml ? `<div style="margin-top:12px"><div class="lbl">Приложение: фотофиксация</div>${photoHtml}</div>` : ''}<div class="sigs"><div><div class="sig">Представитель застройщика / технического заказчика (технадзор)</div><div class="sig">Представитель лица, осуществляющего подготовку проектной документации</div></div><div><div class="sig">Представитель лица, осуществляющего строительство (генподрядчик)</div><div class="sig">Представитель лица, выполнившего работы (производитель работ)</div></div></div><script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  const printJournalPdf = () => {
    const projName = projects.find(p => p.id === projectId)?.name ?? 'Проект';
    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати PDF.'); return; }
    const cards = filteredInspections.map(rec => {
      const photos = attachments.filter(a => rec.attachmentIds.includes(a.id) && a.mimeType.startsWith('image/'))
        .map(a => `<img src="data:${escHtml(a.mimeType)};base64,${a.dataBase64}" style="max-width:220px;max-height:150px;margin:4px;border:1px solid #ccc"/>`).join('');
      return `<div style="border:1px solid #888;padding:10px;margin-bottom:10px;page-break-inside:avoid"><b>${escHtml(INSPECTION_KIND_LABELS[rec.kind])}: ${escHtml(rec.title)}</b><div>Статус: ${escHtml(INSPECTION_STATUS_LABELS[rec.status])} · Оси/зона: ${escHtml(rec.locationAxis || '—')} · Ответств.: ${escHtml(rec.responsible || '—')} · Срок: ${escHtml(rec.dueDate || '—')}</div><p>${escHtml(rec.description)}</p>${photos ? `<div>${photos}</div>` : ''}</div>`;
    }).join('');
    w.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Журнал строительного контроля и АОСР</title><style>@page{size:A4;margin:12mm}body{font-family:Arial,sans-serif;font-size:10pt}</style></head><body><h2>Журнал замечаний, дефектов и актов (АОСР)</h2><p>Проект: ${escHtml(projName)} · Записей: ${filteredInspections.length}</p>${cards}<script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  const createPourLog = async () => {
    if (!projectId) { onNotify('Сначала создайте проект.'); return; }
    const now = stamp();
    const log: ConcretePourLog = {
      id: uid(), projectId, elementId: pourElementId || null, structureName: pourStruct.trim(),
      pourDate, concreteClass: pourClass, volumeM3: parseNum(pourVolume), targetStrengthPercent: parseNum(pourTargetPct),
      datumTempC: -10, readings: [], note: pourNote.trim(), createdAt: now, updatedAt: now, revision: 1,
    };
    const v = validateConcretePourLog(log);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    setBusy(true);
    try {
      await ptoRepository.savePourLog(log);
      setPourStruct(''); setPourNote('');
      await refresh();
      onNotify('Карточка бетонирования создана.');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось создать журнал бетонирования.'); }
    finally { setBusy(false); }
  };

  const addTempReading = async (log: ConcretePourLog) => {
    const draft = tempDrafts[log.id] ?? { hours: String((log.readings[log.readings.length - 1]?.hoursFromPour ?? 0) + 12), temp: '18', note: '' };
    const hoursFromPour = parseNum(draft.hours);
    const tempC = parseNum(draft.temp);
    const next: ConcretePourLog = {
      ...log,
      readings: [...log.readings, { id: uid(), hoursFromPour, tempC, note: draft.note.trim() }].sort((a, b) => a.hoursFromPour - b.hoursFromPour),
      updatedAt: stamp(), revision: log.revision + 1,
    };
    const v = validateConcretePourLog(next);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    await ptoRepository.savePourLog(next);
    setTempDrafts(old => ({ ...old, [log.id]: { hours: String(hoursFromPour + 12), temp: String(tempC), note: '' } }));
    await refresh();
    onNotify('Замер температуры бетона сохранён.');
  };

  const createBatch = async () => {
    if (!projectId) return;
    const now = stamp();
    const batch: MaterialBatchRecord = {
      id: uid(), projectId, elementId: batchElemId || null, materialName: batchMat.trim(),
      supplier: batchSupplier.trim(), batchNumber: batchNum.trim(), invoiceRef: batchInvoice.trim(),
      deliveryDate: batchDate, quantity: parseNum(batchQty), unitLabel: batchUnit,
      strength7dMPa: batch7d.trim() ? parseNum(batch7d) : null,
      strength28dMPa: batch28d.trim() ? parseNum(batch28d) : null,
      targetClass: batchClass.trim(), status: 'pending', note: batchNote.trim(),
      createdAt: now, updatedAt: now, revision: 1,
    };
    const v = validateMaterialBatch(batch);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    await ptoRepository.saveBatch(batch);
    setBatchMat(''); setBatchNum(''); setBatchInvoice(''); setBatch7d(''); setBatch28d(''); setBatchNote('');
    await refresh();
    onNotify('Партия материала зарегистрирована во входном контроле.');
  };

  const createGeodeticPoint = async () => {
    if (!projectId) return;
    const now = stamp();
    const pt: GeodeticMeasurement = {
      id: uid(), projectId, elementId: geoElemId || null, axisLabel: geoAxis.trim(),
      designXM: parseNum(geoX), designYM: parseNum(geoY),
      dxMm: parseNum(geoDx), dyMm: parseNum(geoDy), dhMm: parseNum(geoDh),
      allowedPlanMm: parseNum(geoAllowPlan), allowedElevMm: parseNum(geoAllowElev),
      measuredDate: new Date().toISOString().slice(0, 10), note: geoNote.trim(),
      createdAt: now, updatedAt: now, revision: 1,
    };
    const v = validateGeodeticMeasurement(pt);
    if (!v.valid) { onNotify(v.errors.join(' ')); return; }
    await ptoRepository.saveGeodetic(pt);
    setGeoNote('');
    await refresh();
    onNotify('Геодезический замер сохранён.');
  };

  const printElementPassport = async () => {
    const el = projectElements.find(e => e.id === passportElementId);
    const proj = projects.find(p => p.id === projectId);
    if (!el || !proj) { onNotify('Выберите конструктивный элемент для формирования паспорта.'); return; }
    const [solids, calcs] = await Promise.all([solidRepository.list(projectId), calculationRepository.list()]);
    const elSolids = solids.filter(s => s.elementId === el.id);
    const elCalcs = calcs.filter(c => c.elementId === el.id);
    const elVor = workItems.filter(w => w.elementId === el.id);
    const elPours = pourLogs.filter(p => p.elementId === el.id);
    const elGeo = geodeticPoints.filter(g => g.elementId === el.id);
    const elInsps = inspections.filter(i => i.elementId === el.id);
    const elBatches = batches.filter(b => b.elementId === el.id);

    const w = window.open('', '_blank');
    if (!w) { onNotify('Разрешите всплывающие окна для печати паспорта элемента.'); return; }
    w.document.write(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Паспорт ${escHtml(el.code)}</title><style>@page{size:A4;margin:14mm}body{font-family:Arial,sans-serif;font-size:10pt;color:#111}h1{font-size:14pt;margin:0 0 6px}h2{font-size:11.5pt;margin:14px 0 6px;border-bottom:1px solid #bbb;padding-bottom:2px}table{width:100%;border-collapse:collapse;margin:4px 0 8px}th,td{border:1px solid #bbb;padding:5px 7px;text-align:left}th{background:#f3f5f8}</style></head><body><h1>Паспорт строительной конструкции: ${escHtml(el.code)} · ${escHtml(el.name)}</h1><p>Проект: ${escHtml(proj.code)} · ${escHtml(proj.name)} · Тип: ${escHtml(el.elementType)} · Сформирован: ${new Date().toLocaleString('ru-RU')}</p><h2>1. Объёмные модели (3D)</h2>${elSolids.length ? `<ul>${elSolids.map(s => `<li>${escHtml(s.name)}: ${s.metrics.volumeM3.toFixed(3)} м³, ${s.metrics.massKg.toFixed(1)} кг (${escHtml(s.materialNameSnapshot)})</li>`).join('')}</ul>` : '<p>Нет привязанных 3D-моделей.</p>'}<h2>2. Сохранённые расчёты</h2>${elCalcs.length ? `<ul>${elCalcs.map(c => `<li>${escHtml(c.title)} (р${c.revision}, ${c.status})</li>`).join('')}</ul>` : '<p>Нет привязанных расчётов.</p>'}<h2>3. ВОР и выполнение</h2>${elVor.length ? `<table><thead><tr><th>Код</th><th>Работа</th><th>План</th><th>Факт</th></tr></thead><tbody>${elVor.map(v => `<tr><td>${escHtml(v.code)}</td><td>${escHtml(v.name)}</td><td>${v.plannedQuantity} ${escHtml(v.unitLabel)}</td><td>${v.completedQuantity} ${escHtml(v.unitLabel)}</td></tr>`).join('')}</tbody></table>` : '<p>Нет позиций ВОР.</p>'}<h2>4. Бетонирование и входной контроль</h2>${elPours.length ? `<ul>${elPours.map(p => { const ev = evaluateConcreteMaturity(p); return `<li>${escHtml(p.structureName)} (${p.concreteClass}, ${p.pourDate}): зрелость ${ev.maturityDegHours.toFixed(0)} °C·ч (~${ev.estimatedPercentR28.toFixed(0)}% R28)</li>`; }).join('')}</ul>` : ''}${elBatches.length ? `<ul>${elBatches.map(b => `<li>Партия ${escHtml(b.batchNumber)}: ${escHtml(b.materialName)} (${escHtml(BATCH_STATUS_LABELS[b.status])})</li>`).join('')}</ul>` : ''}${(!elPours.length && !elBatches.length) ? '<p>Нет записей бетонирования и партий.</p>' : ''}<h2>5. Геодезический контроль</h2>${elGeo.length ? `<ul>${elGeo.map(g => { const ev = evaluateGeodeticPoint(g); return `<li>Ось ${escHtml(g.axisLabel)}: ΔX=${g.dxMm} мм, ΔY=${g.dyMm} мм, ΔH=${g.dhMm} мм (${ev.passes ? 'В ДОПУСКЕ' : 'ПРЕВЫШЕНИЕ'})</li>`; }).join('')}</ul>` : '<p>Нет геодезических замеров.</p>'}<h2>6. Журнал замечаний и АОСР</h2>${elInsps.length ? `<ul>${elInsps.map(i => `<li>[${escHtml(INSPECTION_KIND_LABELS[i.kind])}] ${escHtml(i.title)} — ${escHtml(INSPECTION_STATUS_LABELS[i.status])}</li>`).join('')}</ul>` : '<p>Замечаний и актов не зафиксировано.</p>'}<script>window.onload=()=>window.print()<\/script></body></html>`);
    w.document.close();
  };

  const filteredInspections = useMemo(
    () => (statusFilter === 'all' ? inspections : inspections.filter(i => i.status === statusFilter)),
    [inspections, statusFilter],
  );

  const geodeticSvg = useMemo(() => {
    if (!geodeticPoints.length) return null;
    const minX = Math.min(...geodeticPoints.map(p => p.designXM));
    const maxX = Math.max(...geodeticPoints.map(p => p.designXM));
    const minY = Math.min(...geodeticPoints.map(p => p.designYM));
    const maxY = Math.max(...geodeticPoints.map(p => p.designYM));
    const span = Math.max(maxX - minX, maxY - minY, 2);
    const pad = span * 0.25;
    const W = 820, H = 340;
    const scale = Math.min((W - 90) / (maxX - minX + 2 * pad), (H - 70) / (maxY - minY + 2 * pad));
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const toSvg = (x: number, y: number) => ({ x: W / 2 + (x - cx) * scale, y: H / 2 - (y - cy) * scale });
    const vecScale = 1.8; // px per mm of deviation
    return { W, H, toSvg, vecScale };
  }, [geodeticPoints]);

  const screenMeta = screen ? DOC_SCREEN_META[screen] : null;

  const projectStrip = projects.length === 0 ? null : (
    <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
      <div className="form-grid">
        <label>
          Активный проект
          <select value={projectId} onChange={e => setProjectId(e.target.value)}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label>
          Паспорт конструкции (сводка по элементу)
          <div className="inline-fact-edit" style={{ width: '100%' }}>
            <select value={passportElementId} onChange={e => setPassportElementId(e.target.value)} style={{ flex: 1 }}>
              <option value="">— выберите элемент —</option>
              {projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}
            </select>
            <button className="secondary-button compact-button" disabled={!passportElementId} onClick={() => void printElementPassport()}>
              <FileText size={14} /> Паспорт PDF
            </button>
          </div>
        </label>
      </div>
      <div className="team-strip">
        {teamMember ? (
          <>
            <span>Вы на этом устройстве: <b>{teamMember.name}</b> · {TEAM_ROLE_LABELS[teamMember.role]}</span>
            <button type="button" className="text-button" onClick={() => setTab('team-sync')}>Роли и доступ</button>
          </>
        ) : (
          <button type="button" className="text-button" onClick={() => setTab('team-sync')}>
            Настроить роли команды и облачную синхронизацию →
          </button>
        )}
      </div>
    </section>
  );

  const docCards: { id: DocTab; title: string; detail: string; Icon: typeof FileText }[] = [
    { id: 'id-kit', title: 'Комплект ИД', detail: 'Единый том ИД · готовность, блокеры, ZIP-сборка', Icon: FolderArchive },
    { id: 'signing', title: 'Подписание и согласование', detail: 'Сроки и ответственные · напоминания · журнал · ЭП и QR', Icon: Edit3 },
    { id: 'doc-templates', title: 'Шаблоны документов', detail: 'Под заказчика · реквизиты, формулировки, состав полей', Icon: FileText },
    { id: 'id-exchange', title: 'Обмен и интеграция ИД', detail: 'XML, PDF/A, ЭЦП/ЭДО · DWG/DXF · API', Icon: Send },
    { id: 'team-sync', title: 'Синхронизация и роли', detail: 'Облако между устройствами · роли ПТО · доступ и подписание', Icon: Cloud },
    { id: 'photo', title: 'Фотофиксация', detail: 'Геометка и время · оси, этажи, элементы · альбомы и до/после · QR', Icon: Camera },
    { id: 'shift-report', title: 'Отчёт за смену', detail: 'Сводка за день · Word/PDF · сохранение в документы', Icon: FileCheck2 },
    { id: 'install', title: 'Журнал монтажных работ', detail: 'ЖБ и стальные конструкции · строповка · допуски СП 70 · геодезия', Icon: HardHat },
    { id: 'tests', title: 'Протоколы испытаний', detail: 'Бетон ГОСТ 18105 · давление · изоляция · грунт · Word/PDF', Icon: ClipboardList },
    { id: 'notices', title: 'Извещения о работах', detail: 'Начало, окончание, приостановка и возобновление · СП 48.13330', Icon: Send },
    { id: 'supervision', title: 'Авторский надзор', detail: 'Журнал авторского надзора · реестр предписаний · Word/PDF', Icon: FileText },
    { id: 'excel-bridge', title: 'Excel-мост и 1С', detail: 'Шаблоны импорта · выгрузка всех реестров · КС-2/КС-3/М-29 для 1С', Icon: FileSpreadsheet },
    { id: 'plans', title: 'Планы и замечания', detail: 'PDF/растр-подложка · пины замечаний и фото · масштаб и зум · версии планов', Icon: MapPin },
    { id: 'ifc', title: 'BIM/IFC модель', detail: 'Импорт IFC · объёмы и свойства · привязка ВОР и замечаний', Icon: Box },
    { id: 'passport-ocr', title: 'OCR паспортов', detail: 'Фото паспорта → поля → партия ЖВК и входной контроль', Icon: PackageCheck },
    { id: 'typical-remarks', title: 'Типовые замечания', detail: 'Формулировки с нормой и сроком · голос · напоминания и Web Push', Icon: ClipboardList },
    { id: 'passport', title: 'Паспорт элемента', detail: 'Проверки, ВОР, КОКК, АОСР и замечания по конструкции', Icon: FileText },
    { id: 'ppr', title: 'ППР', detail: '14 разделов · графики по дням · ПК и ТТК', Icon: ClipboardList },
    { id: 'readiness', title: 'Готовность объекта', detail: 'Шахматка осей и этажей · сводка для планёрки', Icon: LayoutGrid },
    { id: 'acts', title: 'Акты АОСР', detail: `${executiveActsList.length} акт(ов) · бланки СП / РД`, Icon: FileText },
    { id: 'blanks', title: 'Бланки актов', detail: 'Пустые бланки по видам работ · Word / Excel', Icon: ClipboardList },
    { id: 'ttk-kokk', title: 'ТТК и КОКК', detail: `${kokkList.length} КОКК · карты и схемы`, Icon: ClipboardList },
    { id: 'vor', title: 'ВОР и КС-6а', detail: `${workItems.length} позиций · приёмки`, Icon: ClipboardList },
    { id: 'm29-warehouse', title: 'Склад М-29 и заявка', detail: 'Баланс материалов и дозаказ', Icon: PackageCheck },
    { id: 'gost-2026', title: 'Светофор ИД и АООК', detail: 'Комплектность ИД по элементам', Icon: CheckCircle2 },
    { id: 'ks-gantt', title: 'КС-2/3/6/11/14 и график', detail: 'Формы КС · приёмка объекта КС-11/14 · график работ', Icon: Calendar },
    { id: 'journal', title: 'Замечания', detail: `${inspections.length} записей · фото`, Icon: Camera },
    { id: 'curing', title: 'Прогрев бетона', detail: `${pourLogs.length} заливок · температура`, Icon: Thermometer },
    { id: 'batches', title: 'Входной контроль', detail: `${batches.length} партий · паспорта`, Icon: PackageCheck },
    { id: 'welding', title: 'Журнал сварки', detail: `${weldingLogs.length} соединений`, Icon: Flame },
    { id: 'geodetic', title: 'Геодезия СП 70', detail: `${geodeticPoints.length} точек · схема`, Icon: Compass },
  ];

  return (
    <>
      {screenMeta ? (
        <ScreenHeader
          kicker="ПТО · Строительный контроль"
          title={screenMeta.title}
          subtitle={screenMeta.hint}
          onBack={() => nav.back()}
        />
      ) : (
        <div className="page-heading">
          <div>
            <div className="breadcrumb">ПТО · Строительный контроль</div>
            <h1>Документы, ВОР и полевой журнал</h1>
            <p>Ведомость ВОР и приёмки КС-6а, входной контроль партий, геодезическая схема СП 70, прогрев бетона и бланки АОСР № 344/пр.</p>
          </div>
        </div>
      )}

      {!screenMeta && (
        <>
          {projectStrip}
          <div className="quick-grid">
            {docCards.map(card => {
              const cardAccess = getDocumentAccess(activeRole, DOC_TAB_AREA[card.id]);
              const locked = Boolean(activeRole && cardAccess === 'none');
              const readOnly = Boolean(activeRole && cardAccess === 'read');
              return (
                <button
                  key={card.id}
                  type="button"
                  className={`quick-action ${locked ? 'quick-action-locked' : ''}`}
                  onClick={() => {
                    if (locked) {
                      onNotify(`Раздел «${card.title}» недоступен для роли «${activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}».`);
                      return;
                    }
                    setTab(card.id);
                  }}
                >
                  <span className="quick-icon"><card.Icon size={19} /></span>
                  <span>
                    <b>{card.title}{locked ? ' · нет доступа' : readOnly ? ' · просмотр' : ''}</b>
                    <small>{card.detail}</small>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {projects.length === 0 ? (
        <>
          <div className="info-banner" style={{ marginBottom: 12 }}>
            <b>Проект ещё не создан.</b> Для ВОР, актов и карт КОКК создайте проект в разделе «Проекты и объекты». Библиотека ТТК доступна уже сейчас — для просмотра.
          </div>
          {screen === 'ttk-kokk' && (
          <TtkKokkPanel
            project={undefined}
            elements={[]}
            customTemplates={[]}
            kokkList={[]}
            batches={[]}
            geodeticPoints={[]}
            pourLogs={[]}
            attachments={[]}
            onLaunchAosr={() => undefined}
            onNotify={onNotify}
            onChanged={refresh}
          />
          )}
          {tab === 'id-kit' && (
            <IdKitPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'signing' && (
            <SigningPanel
              projectId=""
              projectName="Проект не выбран"
              onNotify={onNotify}
            />
          )}
          {tab === 'doc-templates' && (
            <DocTemplatesPanel
              projectId=""
              projectName="Проект не выбран"
              onNotify={onNotify}
            />
          )}
          {tab === 'id-exchange' && (
            <IdExchangePanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              onNotify={onNotify}
            />
          )}
          {tab === 'team-sync' && (
            <TeamSyncPanel
              projectId=""
              projectName="Проект не выбран"
              onNotify={onNotify}
            />
          )}
          {tab === 'photo' && (
            <PhotoFixationPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              levels={[]}
              onNotify={onNotify}
            />
          )}
          {tab === 'shift-report' && (
            <ShiftReportPanel
              projectId=""
              projectName="Проект не выбран"
              projects={[]}
              participants={null}
              onSelectProject={() => undefined}
              onNotify={onNotify}
            />
          )}
          {tab === 'readiness' && (
            <ObjectReadinessPanel
              projectName="Проект не выбран"
              elements={[]}
              levels={[]}
              kokkList={[]}
              acts={[]}
              inspections={[]}
              geodeticPoints={[]}
              pourLogs={[]}
              weldingLogs={[]}
              batches={[]}
              workItems={[]}
              acceptances={[]}
              customTemplates={[]}
              onNotify={onNotify}
            />
          )}
          {tab === 'ppr' && (
            <PprPanel
              projectId=""
              projectName="Проект не выбран"
              workItems={[]}
              customTemplates={[]}
              kokkList={[]}
              batches={[]}
              geodeticPoints={[]}
              pourLogs={[]}
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'blanks' && <BlankFormsPanel onNotify={onNotify} />}
          {tab === 'notices' && (
            <NoticesPanel
              projectId=""
              projectName="Проект не выбран"
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'supervision' && (
            <AuthorSupervisionPanel
              projectId=""
              projectName="Проект не выбран"
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'excel-bridge' && (
            <ExcelBridgePanel
              projectId=""
              projectName="Проект не выбран"
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'plans' && (
            <PlanMarkupPanel
              projectId=""
              projectName="Проект не выбран"
              onNotify={onNotify}
            />
          )}
          {tab === 'ifc' && (
            <IfcModelPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              onNotify={onNotify}
            />
          )}
          {tab === 'passport-ocr' && (
            <PassportOcrPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              onNotify={onNotify}
            />
          )}
          {tab === 'typical-remarks' && (
            <TypicalRemarksPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              onNotify={onNotify}
            />
          )}
          {tab === 'tests' && (
            <TestReportsPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              acts={[]}
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'install' && (
            <InstallLogPanel
              projectId=""
              projectName="Проект не выбран"
              elements={[]}
              geodeticPoints={[]}
              participants={null}
              onNotify={onNotify}
            />
          )}
          {tab === 'passport' && (
            <ElementPassportPanel
              projectName="Проект не выбран"
              elements={[]}
              selectedElementId=""
              onSelectElement={() => undefined}
              calculations={[]}
              workItems={[]}
              acceptances={[]}
              batches={[]}
              kokkList={[]}
              acts={[]}
              inspections={[]}
              onNotify={onNotify}
            />
          )}
        </>
      ) : (
        <>
          {screenMeta && projectStrip}

          {accessBlocked ? (
            <section className="surface-card settings-section access-denied-card">
              <div className="card-title">
                <div>
                  <span className="kicker">ДОСТУП ОГРАНИЧЕН РОЛЬЮ</span>
                  <h3>Раздел недоступен для роли «{activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}»</h3>
                </div>
                <Lock size={18} />
              </div>
              <p className="muted-copy">
                Роль «{activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}» не имеет доступа к разделу «{tab ? DOCUMENT_AREA_LABELS[DOC_TAB_AREA[tab]] : ''}».
                Откройте «Синхронизация и роли команды», чтобы изменить роль или состав команды.
              </p>
              <div className="section-actions" style={{ marginTop: 10 }}>
                <button type="button" className="secondary-button" onClick={() => setTab('team-sync')}>Роли и синхронизация</button>
              </div>
            </section>
          ) : (
            <>
              {accessReadOnly && tab !== 'signing' && tab !== 'team-sync' && (
                <div className="info-banner" style={{ marginBottom: 12 }}>
                  <b>Режим просмотра.</b> Роль «{activeRole ? TEAM_ROLE_LABELS[activeRole] : ''}» просматривает раздел без права изменения документов.
                </div>
              )}

          {tab === 'id-kit' && (
            <IdKitPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              objectName={registry?.objects.find(o => o.projectId === projectId)?.name}
              elements={projectElements}
              participants={participantsTpl}
              onNotify={onNotify}
            />
          )}

          {tab === 'signing' && (
            <SigningPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              onNotify={onNotify}
            />
          )}

          {tab === 'doc-templates' && (
            <DocTemplatesPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'id-exchange' && (
            <IdExchangePanel
              projectId={projectId}
              project={projects.find(p => p.id === projectId)}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'team-sync' && (
            <TeamSyncPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              projectCode={projects.find(p => p.id === projectId)?.code ?? ''}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'photo' && (
            <PhotoFixationPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              levels={(registry?.levels ?? []).filter(level => level.projectId === projectId)}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'shift-report' && (
            <ShiftReportPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              projects={projects}
              objectName={registry?.objects.find(o => o.projectId === projectId)?.name}
              objectAddress={registry?.objects.find(o => o.projectId === projectId)?.address}
              participants={participantsTpl}
              onSelectProject={setProjectId}
              onNotify={onNotify}
            />
          )}

          {tab === 'ppr' && (
            <PprPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              workItems={workItems}
              customTemplates={customTtkTemplates}
              kokkList={kokkList}
              batches={batches}
              geodeticPoints={geodeticPoints}
              pourLogs={pourLogs}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'readiness' && (
            <ObjectReadinessPanel
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              levels={(registry?.levels ?? []).filter(l => l.projectId === projectId)}
              kokkList={kokkList}
              acts={executiveActsList}
              inspections={inspections}
              geodeticPoints={geodeticPoints}
              pourLogs={pourLogs}
              weldingLogs={weldingLogs}
              batches={batches}
              workItems={workItems}
              acceptances={acceptances}
              customTemplates={customTtkTemplates}
              onNotify={onNotify}
            />
          )}

          {tab === 'blanks' && (
            <BlankFormsPanel project={projects.find(p => p.id === projectId)} onNotify={onNotify} />
          )}

          {tab === 'notices' && (
            <NoticesPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              objectName={registry?.objects.find(o => o.projectId === projectId)?.name}
              objectAddress={registry?.objects.find(o => o.projectId === projectId)?.address}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'supervision' && (
            <AuthorSupervisionPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              objectName={registry?.objects.find(o => o.projectId === projectId)?.name}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'excel-bridge' && (
            <ExcelBridgePanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              objectName={registry?.objects.find(o => o.projectId === projectId)?.name}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'plans' && (
            <PlanMarkupPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'ifc' && (
            <IfcModelPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'passport-ocr' && (
            <PassportOcrPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'typical-remarks' && (
            <TypicalRemarksPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'tests' && (
            <TestReportsPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              acts={executiveActsList}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'install' && (
            <InstallLogPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              objectName={registry?.objects.find(o => o.projectId === projectId)?.name}
              elements={projectElements}
              geodeticPoints={geodeticPoints}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'passport' && (
            <ElementPassportPanel
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              selectedElementId={passportElementId}
              onSelectElement={setPassportElementId}
              calculations={projectCalculations}
              workItems={workItems}
              acceptances={acceptances}
              batches={batches}
              kokkList={kokkList}
              acts={executiveActsList}
              inspections={inspections}
              onNotify={onNotify}
            />
          )}

          {tab === 'ttk-kokk' && (
            <TtkKokkPanel
              project={projects.find(p => p.id === projectId)}
              elements={projectElements}
              customTemplates={customTtkTemplates}
              kokkList={kokkList}
              batches={batches}
              geodeticPoints={geodeticPoints}
              pourLogs={pourLogs}
              attachments={attachments}
              onLaunchAosr={launchSmartAosr}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'm29-warehouse' && (
            <WarehouseM29Panel
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              workItems={workItems}
              acceptances={acceptances}
              batches={batches}
              onNotify={onNotify}
            />
          )}

          {tab === 'gost-2026' && (
            <Pto2026CompliancePanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              batches={batches}
              kokkList={kokkList}
              pourLogs={pourLogs}
              weldingLogs={weldingLogs}
              geodeticPoints={geodeticPoints}
              inspections={inspections}
              acts={executiveActsList}
              workItems={workItems}
              attachments={attachments}
              participants={participantsTpl}
              onNotify={onNotify}
              onChanged={refresh}
              onOpenActsTab={() => setTab('acts')}
            />
          )}

          {tab === 'ks-gantt' && (
            <PtoScheduleAndKsPanel
              projectId={projectId}
              projectName={projects.find(p => p.id === projectId)?.name ?? 'Проект'}
              elements={projectElements}
              registry={registry}
              workItems={workItems}
              acceptances={acceptances}
              batches={batches}
              inspections={inspections}
              geodeticPoints={geodeticPoints}
              weldingLogs={weldingLogs}
              participants={participantsTpl}
              onNotify={onNotify}
              onWorkAdded={refresh}
            />
          )}

          {tab === 'acts' && projects.find(p => p.id === projectId) && (
            <ExecutiveActsPanel
              project={projects.find(p => p.id === projectId)!}
              elements={projectElements}
              registry={registry}
              workItems={workItems}
              batches={batches}
              geodeticPoints={geodeticPoints}
              inspections={inspections}
              pourLogs={pourLogs}
              weldingLogs={weldingLogs}
              attachments={attachments}
              prefillDraft={prefillAosr}
              onClearPrefill={() => setPrefillAosr(null)}
              onNotify={onNotify}
              onChanged={refresh}
            />
          )}

          {tab === 'vor' && (
            <>
              <div className="metric-grid" style={{ marginBottom: 16 }}>
                <div className="metric-card"><span>Позиций в ВОР</span><b>{summary.itemCount}</b><small>По выбранному проекту</small></div>
                <div className="metric-card"><span>Среднее выполнение</span><b>{fmt(summary.averageVolumeProgressPercent, 1)}%</b><small>По физическим объёмам</small></div>
                <div className="metric-card"><span>Стоимость план / факт</span><b>{summary.plannedCost !== null ? `${fmt(summary.completedCost ?? 0, 0)} / ${fmt(summary.plannedCost, 0)}` : '—'}</b><small>{summary.completionByCostPercent !== null ? `${fmt(summary.completionByCostPercent, 1)}% освоено` : 'Задайте расценки'}</small></div>
                <div className="metric-card"><span>Позиций с перерасходом</span><b>{summary.overconsumedItems}</b><small>Актов КС-6а: {acceptances.length}</small></div>
              </div>

              <section className="surface-card settings-section">
                <div className="card-title">
                  <div><span className="kicker">ВЕДОМОСТЬ ОБЪЁМОВ РАБОТ</span><h3>Добавить позицию или загрузить из 3D-моделей</h3></div>
                  <button className="secondary-button" disabled={busy} onClick={() => void importFromSolids()}><Import size={15} /> Импорт из 3D-моделей</button>
                </div>
                <div className="form-grid">
                  <label>Код / шифр<input value={code} onChange={e => setCode(e.target.value)} /></label>
                  <label>Единица<select value={unitLabel} onChange={e => setUnitLabel(e.target.value as WorkUnitLabel)}>{WORK_UNIT_LABELS.map(u => <option key={u} value={u}>{u}</option>)}</select></label>
                  <label className="form-wide">Наименование работы / конструкции<input value={workName} onChange={e => setWorkName(e.target.value)} placeholder="Например, Бетонирование плиты перекрытия Пм-1" /></label>
                  <label>Объём по плану<input inputMode="decimal" value={plannedQty} onChange={e => setPlannedQty(e.target.value)} placeholder="48.5" /></label>
                  <label>Выполнено факт<input inputMode="decimal" value={completedQty} onChange={e => setCompletedQty(e.target.value)} /></label>
                  <label>Норма расхода мат. (М-29)<input inputMode="decimal" value={normMat} onChange={e => setNormMat(e.target.value)} placeholder="Авто = план" /></label>
                  <label>Факт расхода материала<input inputMode="decimal" value={actualMat} onChange={e => setActualMat(e.target.value)} /></label>
                  <label>Расценка за единицу (опц.)<input inputMode="decimal" value={unitRate} onChange={e => setUnitRate(e.target.value)} /></label>
                  <label>Элемент проекта<select value={workElementId} onChange={e => setWorkElementId(e.target.value)}><option value="">Без привязки</option>{projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                  <label className="form-wide">Примечание<input value={workNote} onChange={e => setWorkNote(e.target.value)} placeholder="Основание: лист КЖ-5, накладная…" /></label>
                  <button className="primary-button" disabled={busy} onClick={() => void createWorkItem()}><Plus size={16} /> Добавить в ВОР</button>
                </div>
              </section>

              <section className="surface-card settings-section">
                <div className="card-title">
                  <div><span className="kicker">РЕЕСТР ВОР И М-29</span><h3>Позиции · {workItems.length}</h3></div>
                  <div className="section-actions">
                    {staleVorItems.length > 0 && (
                      <button className="primary-button" disabled={busy} onClick={() => void syncStaleVorFromSolids()}>
                        <Import size={15} /> Обновить устаревшие ({staleVorItems.length})
                      </button>
                    )}
                    <button className="secondary-button" disabled={workItems.length === 0} onClick={exportCsv}><Download size={15} /> ВОР CSV</button>
                    <button className="secondary-button" disabled={workItems.length === 0} onClick={printVorPdf}><FileText size={15} /> Печать / PDF</button>
                  </div>
                </div>
                {staleVorItems.length > 0 && (
                  <div className="info-banner" style={{ marginBottom: 12 }}>
                    <b>Обнаружены изменения в 3D-моделях:</b> у {staleVorItems.length} позиций ВОР объёмы устарели ({staleVorItems.map(s => `${s.item.code}: р${s.previousRevision}→р${s.solid.revision} (${s.currentVolumeM3} м³)`).join(', ')}). Нажмите «Обновить устаревшие» для пересчёта плана и нормы.
                  </div>
                )}
                {workItems.length === 0 ? <p className="muted-copy">Позиций пока нет. Добавьте вручную или импортируйте из 3D-моделей.</p> : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Код</th><th>Работа</th><th>План</th><th>Факт (за период)</th><th>Норма / факт мат.</th><th>Расценка</th><th>Откл.</th><th></th></tr></thead>
                      <tbody>
                        {workItems.map(item => {
                          const diff = item.actualMaterialQty - item.normativeMaterialQty;
                          const pct = item.plannedQuantity > 0 ? Math.min(999, (item.completedQuantity / item.plannedQuantity) * 100) : 0;
                          const periodSum = sumAcceptancesForItem(acceptances, item.id, ksFromDate || undefined, ksToDate || undefined);
                          return (
                            <tr key={item.id} data-record-id={item.id}>
                              <td>{item.code}</td>
                              <td>{item.name}<small className="muted-copy">{item.note || '—'}</small></td>
                              <td>
                                <div className="inline-fact-edit">
                                  <input aria-label={`План ${item.code}`} type="number" step="0.01" defaultValue={item.plannedQuantity} onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v !== item.plannedQuantity) void updateWorkFields(item, { plannedQuantity: v }); }} />
                                  <span>{item.unitLabel}</span>
                                </div>
                              </td>
                              <td>
                                <div className="inline-fact-edit">
                                  <input aria-label={`Факт ${item.code}`} type="number" step="0.01" value={item.completedQuantity} onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0) void updateWorkFields(item, { completedQuantity: v }); }} />
                                  <small>{fmt(pct, 0)}%{periodSum > 0 ? ` (КС: ${fmt(periodSum, 2)})` : ''}</small>
                                </div>
                              </td>
                              <td>
                                <div className="inline-fact-edit">
                                  <input aria-label={`Норма материала ${item.code}`} type="number" step="0.01" defaultValue={item.normativeMaterialQty} onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v !== item.normativeMaterialQty) void updateWorkFields(item, { normativeMaterialQty: v }); }} />
                                  <span>/</span>
                                  <input aria-label={`Факт материала ${item.code}`} type="number" step="0.01" defaultValue={item.actualMaterialQty} onBlur={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= 0 && v !== item.actualMaterialQty) void updateWorkFields(item, { actualMaterialQty: v }); }} />
                                </div>
                              </td>
                              <td>
                                <div className="inline-fact-edit">
                                  <input aria-label={`Расценка ${item.code}`} type="number" step="1" placeholder="—" defaultValue={item.unitRateCost ?? ''} onBlur={e => { const raw = e.target.value.trim(); const v = raw === '' ? null : Number(raw); if ((v === null || (Number.isFinite(v) && v >= 0)) && v !== item.unitRateCost) void updateWorkFields(item, { unitRateCost: v }); }} />
                                </div>
                              </td>
                              <td style={{ color: diff > 1e-6 ? '#ff8e86' : '#8be3bc' }}>{diff > 0 ? '+' : ''}{fmt(diff, 2)}</td>
                              <td style={{ display: 'flex', gap: 6 }}>
                                <button
                                  className="secondary-button compact-button"
                                  title="Создать АОСР из позиции ВОР"
                                  onClick={() => launchSmartAosr(buildDraftActFromWorkItem({
                                    item,
                                    batches,
                                    elementLabel: projectElements.find(el => el.id === item.elementId)?.name,
                                  }))}
                                ><FilePlus2 size={14} /> В АОСР</button>
                                <button className="mini-icon-button danger" title="Удалить" onClick={() => { if (window.confirm(`Удалить «${item.name}»?`)) void ptoRepository.deleteWorkItem(item.id).then(refresh); }}><Trash2 size={14} /></button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {workItems.length > 0 && (
                  <div className="load-case-detail">
                    <div className="card-title" style={{ marginBottom: 12 }}>
                      <div><span className="kicker">НАКОПИТЕЛЬНАЯ ВЕДОМОСТЬ КС-6а</span><h4>Фиксация сменных/месячных приёмок работ</h4></div>
                      <button className="secondary-button" disabled={acceptances.length === 0} onClick={exportKs6aCsv}><Download size={14} /> Выгрузить КС-6а CSV</button>
                    </div>
                    <div className="form-grid">
                      <label>Позиция ВОР<select value={accItemId} onChange={e => setAccItemId(e.target.value)}>{workItems.map(w => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}</select></label>
                      <label>Дата приёмки<input type="date" value={accDate} onChange={e => setAccDate(e.target.value)} /></label>
                      <label>Принятый объём<input inputMode="decimal" value={accQty} onChange={e => setAccQty(e.target.value)} placeholder="Например, 12.5" /></label>
                      <label>Основание (акт / журнал)<input value={accRef} onChange={e => setAccRef(e.target.value)} placeholder="АОСР-14 / КС-6" /></label>
                      <label>Принял / исполнитель<input value={accPerformer} onChange={e => setAccPerformer(e.target.value)} placeholder="Ф.И.О." /></label>
                      <button className="primary-button" onClick={() => void addAcceptance()}><Plus size={15} /> Зафиксировать приёмку</button>
                    </div>
                    <div className="form-grid" style={{ marginTop: 12 }}>
                      <label>Фильтр периода: с<input type="date" value={ksFromDate} onChange={e => setKsFromDate(e.target.value)} /></label>
                      <label>по<input type="date" value={ksToDate} onChange={e => setKsToDate(e.target.value)} /></label>
                    </div>
                    {acceptances.length > 0 && (
                      <div className="table-wrap" style={{ marginTop: 10 }}>
                        <table className="data-table">
                          <thead><tr><th>Дата</th><th>Позиция</th><th>Объём</th><th>Акт</th><th>Исполнитель</th><th></th></tr></thead>
                          <tbody>
                            {acceptances
                              .filter(a => (!ksFromDate || a.acceptedDate >= ksFromDate) && (!ksToDate || a.acceptedDate <= ksToDate))
                              .map(a => {
                                const wItem = workItems.find(x => x.id === a.workItemId);
                                return (
                                  <tr key={a.id}>
                                    <td>{a.acceptedDate}</td>
                                    <td>{wItem ? `${wItem.code} · ${wItem.name}` : a.workItemId}</td>
                                    <td><b>{fmt(a.quantity, 3)}</b> {wItem?.unitLabel ?? ''}</td>
                                    <td>{a.actRef || '—'}</td>
                                    <td>{a.performer || '—'}</td>
                                    <td><button className="mini-icon-button danger" title="Удалить приёмку" aria-label="Удалить приёмку" onClick={() => void ptoRepository.deleteAcceptance(a.id).then(refresh)}><Trash2 size={13} /></button></td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'journal' && (
            <>
              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">СТРОИТЕЛЬНЫЙ КОНТРОЛЬ</span><h3>{editingInspId ? 'Редактирование записи журнала' : 'Новое замечание, АОСР или входной контроль'}</h3></div></div>
                <div className="form-grid">
                  <label>Тип записи<select value={inspKind} onChange={e => setInspKind(e.target.value as InspectionKind)}>{Object.entries(INSPECTION_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                  <label>Конструктивный элемент<select value={inspElementId} onChange={e => setInspElementId(e.target.value)}><option value="">Без привязки</option>{projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                  <label className="form-wide">Заголовок / суть<input value={inspTitle} onChange={e => setInspTitle(e.target.value)} placeholder="Например, Армирование плиты перекрытия 2 этажа" /></label>
                  <label>Оси / отметка / зона<input value={inspAxis} onChange={e => setInspAxis(e.target.value)} placeholder="Оси А–Б / 1–4, +3.300" /></label>
                  <label>Нормативное основание<input value={inspNorm} onChange={e => setInspNorm(e.target.value)} /></label>
                  <label>Ответственный<input value={inspResp} onChange={e => setInspResp(e.target.value)} placeholder="Прораб / подрядчик" /></label>
                  <label>Срок устранения / дата<input type="date" value={inspDue} onChange={e => setInspDue(e.target.value)} /></label>
                  <label className="form-wide">Описание / предписание / материалы<textarea rows={2} value={inspDesc} onChange={e => setInspDesc(e.target.value)} placeholder="Фактический замер, сертификаты, требование проекта…" /></label>
                </div>
                <div className="section-actions" style={{ marginTop: 12 }}>
                  <button className="secondary-button" disabled={busy} onClick={() => fileRef.current?.click()}><Camera size={15} /> Прикрепить фото ({pendingPhotos.length})</button>
                  <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={e => void onFilesPicked(e.target.files)} />
                  <button className="primary-button" disabled={busy} onClick={() => void saveInspection()}><Plus size={16} /> {editingInspId ? 'Сохранить изменения' : 'Сохранить в журнал'}</button>
                  {editingInspId && <button className="secondary-button" onClick={resetInspForm}>Отмена</button>}
                </div>
                {pendingPhotos.length > 0 && (
                  <div className="photo-strip">
                    {pendingPhotos.map((p, idx) => (
                      <div className="photo-thumb" key={idx}>
                        <img src={`data:${p.mimeType};base64,${p.dataBase64}`} alt={p.fileName} />
                        <small>{p.fileName} ({Math.round(p.bytes.length / 1024)} КБ)</small>
                        <button className="mini-icon-button danger" title="Убрать фото" aria-label="Убрать фото" onClick={() => setPendingPhotos(old => old.filter((_, i) => i !== idx))}><Trash2 size={13} /></button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="surface-card settings-section">
                <div className="card-title">
                  <div><span className="kicker">ЖУРНАЛ ПЛОЩАДКИ</span><h3>Записи · {filteredInspections.length}</h3></div>
                  <div className="section-actions">
                    <select aria-label="Фильтр по статусу" value={statusFilter} onChange={e => setStatusFilter(e.target.value as 'all' | InspectionStatus)} style={{ minHeight: 38, padding: '4px 10px', borderRadius: 8 }}>
                      <option value="all">Все статусы</option>
                      {Object.entries(INSPECTION_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <button
                      className="secondary-button"
                      disabled={!projects.some(p => p.id === projectId)}
                      onClick={() => {
                        const proj = projects.find(p => p.id === projectId);
                        if (!proj) return;
                        const xml = buildOjrMinstroyXml({ project: proj, inspections, pourLogs, weldingLogs });
                        const fname = `OJR-${proj.code || 'project'}.xml`;
                        void deliverExportFile(new Blob([xml], { type: 'application/xml;charset=utf-8' }), fname, false, 'ОЖР XML').then(() => onNotify(`XML ОЖР (${fname}) выгружен.`));
                      }}
                    >
                      <Download size={15} /> XML ОЖР (№ 1026/пр)
                    </button>
                    <button className="secondary-button" disabled={filteredInspections.length === 0} onClick={printJournalPdf}><FileText size={15} /> Сводный PDF</button>
                  </div>
                </div>
                {filteredInspections.length === 0 ? <p className="muted-copy">Записей с выбранным фильтром нет.</p> : (
                  <div className="geometry-list">
                    {filteredInspections.map(rec => {
                      const photos = attachments.filter(a => rec.attachmentIds.includes(a.id));
                      return (
                        <article className="geometry-item" key={rec.id} data-record-id={rec.id}>
                          <div className="geometry-item-head">
                            <div>
                              <b>{rec.title}</b>
                              <small>{INSPECTION_KIND_LABELS[rec.kind]} · {rec.locationAxis || 'Зона не указана'} · {rec.responsible || 'Ответств. не задан'}{rec.dueDate ? ` · до ${rec.dueDate}` : ''}</small>
                            </div>
                            <div className="section-actions">
                              <button className="secondary-button compact-button" onClick={() => launchSmartAosr(buildDraftActFromInspection({ inspection: rec }))}><FilePlus2 size={14} /> Создать АОСР</button>
                              {rec.kind === 'aosr' && <button className="secondary-button compact-button" onClick={() => printAosr344(rec)}><FileText size={14} /> Бланк АОСР</button>}
                              <button className="mini-icon-button" title="Редактировать" onClick={() => startEditInspection(rec)}><Edit3 size={14} /></button>
                              <select aria-label={`Статус ${rec.title}`} value={rec.status} onChange={e => void changeInspectionStatus(rec, e.target.value as InspectionStatus)}>
                                {Object.entries(INSPECTION_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                              </select>
                              <button className="mini-icon-button danger" title="Удалить" onClick={() => { if (window.confirm(`Удалить запись «${rec.title}»?`)) void ptoRepository.deleteInspection(rec.id).then(refresh); }}><Trash2 size={14} /></button>
                            </div>
                          </div>
                          {rec.description && <p className="muted-copy" style={{ margin: '8px 0' }}>{rec.description}</p>}
                          {photos.length > 0 && (
                            <div className="photo-strip">
                              {photos.map(ph => <div className="photo-thumb" key={ph.id}><img src={`data:${ph.mimeType};base64,${ph.dataBase64}`} alt={ph.fileName} /><small>{ph.fileName}</small></div>)}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'curing' && (
            <>
              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">ЖУРНАЛ БЕТОНИРОВАНИЯ И ПРОГРЕВА · НЕРС-СОЛ</span><h3>Зарегистрировать захватку бетонирования</h3></div><Thermometer size={18} /></div>
                <div className="form-grid">
                  <label className="form-wide">Конструкция / захватка<input value={pourStruct} onChange={e => setPourStruct(e.target.value)} placeholder="Например, Плита перекрытия +3.300, оси 1-4/А-В" /></label>
                  <label>Дата укладки<input type="date" value={pourDate} onChange={e => setPourDate(e.target.value)} /></label>
                  <label>Класс бетона<select value={pourClass} onChange={e => setPourClass(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
                  <label>Объём уложенного бетона, м³<input inputMode="decimal" value={pourVolume} onChange={e => setPourVolume(e.target.value)} /></label>
                  <label>Целевая прочность (распалубка), % R28<input inputMode="numeric" value={pourTargetPct} onChange={e => setPourTargetPct(e.target.value)} /></label>
                  <label>Элемент проекта<select value={pourElementId} onChange={e => setPourElementId(e.target.value)}><option value="">Без привязки</option>{projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                  <label className="form-wide">Метод ухода / прогрева<input value={pourNote} onChange={e => setPourNote(e.target.value)} placeholder="Прогрев ПНСВ / тепляк / укрытие плёнкой…" /></label>
                  <button className="primary-button" disabled={busy} onClick={() => void createPourLog()}><Plus size={16} /> Открыть карту прогрева</button>
                </div>
              </section>

              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">ТЕМПЕРАТУРНЫЕ КАРТЫ И ЗРЕЛОСТЬ</span><h3>Захватки · {pourLogs.length}</h3></div></div>
                {pourLogs.length === 0 ? <p className="muted-copy">Карт бетонирования пока нет.</p> : (
                  <div className="geometry-list">
                    {pourLogs.map(log => {
                      const evalRes = evaluateConcreteMaturity(log);
                      const draft = tempDrafts[log.id] ?? { hours: String((log.readings[log.readings.length - 1]?.hoursFromPour ?? 0) + 12), temp: '20', note: '' };
                      return (
                        <article className="geometry-item" key={log.id} data-record-id={log.id}>
                          <div className="geometry-item-head">
                            <div>
                              <b>{log.structureName} ({log.concreteClass}, {fmt(log.volumeM3, 1)} м³)</b>
                              <small>Заливка: {log.pourDate} · Цель: {log.targetStrengthPercent}% R28{log.note ? ` · ${log.note}` : ''}</small>
                            </div>
                            <div className="section-actions">
                              <span className={`status-pill ${evalRes.targetReached ? 'verified' : 'warning'}`}>{evalRes.targetReached ? `Набрано ~${fmt(evalRes.estimatedPercentR28, 0)}% R28` : `Прогрев: ~${fmt(evalRes.estimatedPercentR28, 0)}% / ${log.targetStrengthPercent}%`}</span>
                              <button
                                className={evalRes.targetReached ? 'primary-button compact-button' : 'secondary-button compact-button'}
                                onClick={() => launchSmartAosr(buildDraftActFromPourLog({ pour: log, batches, geodeticPoints }))}
                              ><FilePlus2 size={14} /> Создать АОСР</button>
                              <button className="mini-icon-button danger" title="Удалить" onClick={() => { if (window.confirm(`Удалить карту «${log.structureName}»?`)) void ptoRepository.deletePourLog(log.id).then(refresh); }}><Trash2 size={14} /></button>
                            </div>
                          </div>
                          <div className="geometry-metrics">
                            <span>Время: {fmt(evalRes.totalHours, 1)} ч</span>
                            <span>Зрелость: {fmt(evalRes.maturityDegHours, 0)} °C·ч</span>
                            <span>Мин. темп.: {evalRes.minRecordedTempC !== null ? `${fmt(evalRes.minRecordedTempC, 1)} °C` : '—'}</span>
                            <span>{evalRes.targetReached ? 'Целевая прочность достигнута' : evalRes.estimatedRemainingHoursAtLastTemp !== null ? `Осталось при посл. T: ~${fmt(evalRes.estimatedRemainingHoursAtLastTemp, 0)} ч` : 'Добавьте замер > −10 °C'}</span>
                          </div>
                          <div className="form-grid" style={{ marginTop: 12 }}>
                            <label>Часов от заливки<input inputMode="decimal" value={draft.hours} onChange={e => setTempDrafts(old => ({ ...old, [log.id]: { ...draft, hours: e.target.value } }))} /></label>
                            <label>Температура в теле бетона, °C<input inputMode="decimal" value={draft.temp} onChange={e => setTempDrafts(old => ({ ...old, [log.id]: { ...draft, temp: e.target.value } }))} /></label>
                            <label className="form-wide">Комментарий замера<input value={draft.note} onChange={e => setTempDrafts(old => ({ ...old, [log.id]: { ...draft, note: e.target.value } }))} /></label>
                            <button className="secondary-button" onClick={() => void addTempReading(log)}><Plus size={15} /> Добавить замер</button>
                          </div>
                          {log.readings.length > 0 && (
                            <div className="table-wrap" style={{ marginTop: 10 }}>
                              <table className="data-table"><thead><tr><th>Время, ч</th><th>Температура, °C</th><th>Примечание</th></tr></thead><tbody>{log.readings.map(r => <tr key={r.id}><td>{fmt(r.hoursFromPour, 1)} ч</td><td>{fmt(r.tempC, 1)} °C</td><td>{r.note || '—'}</td></tr>)}</tbody></table>
                            </div>
                          )}
                          <div className="info-banner" style={{ marginTop: 10 }}>{evalRes.warnings.map((w, idx) => <div key={idx}>• {w}</div>)}</div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'batches' && (
            <>
              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">ВХОДНОЙ КОНТРОЛЬ МАТЕРИАЛОВ</span><h3>Зарегистрировать партию, паспорт или протокол испытаний</h3></div><PackageCheck size={18} /></div>
                <div className="form-grid">
                  <label className="form-wide">Материал / изделие<input value={batchMat} onChange={e => setBatchMat(e.target.value)} placeholder="Например, Бетонная смесь БСГ В25 П4 или Арматура Ø16 А500С" /></label>
                  <label>Поставщик / РБУ<input value={batchSupplier} onChange={e => setBatchSupplier(e.target.value)} placeholder="ООО «Бетон-Строй»" /></label>
                  <label>№ партии / плавки<input value={batchNum} onChange={e => setBatchNum(e.target.value)} placeholder="П-114" /></label>
                  <label>Паспорт / ТТН<input value={batchInvoice} onChange={e => setBatchInvoice(e.target.value)} placeholder="№ 452 от 12.12" /></label>
                  <label>Дата поставки<input type="date" value={batchDate} onChange={e => setBatchDate(e.target.value)} /></label>
                  <label>Количество<input inputMode="decimal" value={batchQty} onChange={e => setBatchQty(e.target.value)} /></label>
                  <label>Ед. изм.<select value={batchUnit} onChange={e => setBatchUnit(e.target.value as WorkUnitLabel)}>{WORK_UNIT_LABELS.map(u => <option key={u} value={u}>{u}</option>)}</select></label>
                  <label>Проектная марка / класс<input value={batchClass} onChange={e => setBatchClass(e.target.value)} /></label>
                  <label>Испытание 7 сут, МПа<input inputMode="decimal" value={batch7d} onChange={e => setBatch7d(e.target.value)} placeholder="опционально" /></label>
                  <label>Испытание 28 сут, МПа<input inputMode="decimal" value={batch28d} onChange={e => setBatch28d(e.target.value)} placeholder="опционально" /></label>
                  <label>Элемент проекта<select value={batchElemId} onChange={e => setBatchElemId(e.target.value)}><option value="">Без привязки</option>{projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                  <label className="form-wide">Примечание<input value={batchNote} onChange={e => setBatchNote(e.target.value)} /></label>
                  <button className="primary-button" onClick={() => void createBatch()}><Plus size={15} /> Добавить партию</button>
                </div>
              </section>

              <section className="surface-card settings-section">
                <div className="card-title">
                  <div><span className="kicker">РЕЕСТР ПАРТИЙ И ПАСПОРТОВ (PDF / ФОТО)</span><h3>Поставки и протоколы · {batches.length}</h3></div>
                  <button
                    className="secondary-button compact-button"
                    disabled={!projects.some(p => p.id === projectId) || batches.length === 0}
                    onClick={() => {
                      const proj = projects.find(p => p.id === projectId);
                      if (!proj) return;
                      const xml = buildJvkMinstroyXml({ project: proj, batches });
                      const fname = `JVK-${proj.code || 'project'}.xml`;
                      void deliverExportFile(new Blob([xml], { type: 'application/xml;charset=utf-8' }), fname, false, 'ЖВК XML').then(() => onNotify(`XML ЖВК (${fname}) выгружен.`));
                    }}
                  >
                    <Download size={14} /> XML ЖВК (№ 344/пр)
                  </button>
                </div>
                <input ref={batchFileRef} type="file" accept=".pdf,application/pdf,image/*" multiple hidden onChange={e => void onBatchCertPicked(e.target.files)} />
                {batches.length === 0 ? <p className="muted-copy">Партий пока нет.</p> : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Дата</th><th>Материал / класс</th><th>Партия / паспорт</th><th>Сканы паспортов</th><th>Кубики 7 / 28, МПа</th><th>Статус</th><th></th></tr></thead>
                      <tbody>
                        {batches.map(b => {
                          const scans = attachments.filter(a => a.ownerKind === 'batch' && a.ownerId === b.id);
                          return (
                            <tr key={b.id} data-record-id={b.id}>
                              <td>{b.deliveryDate}</td>
                              <td><b>{b.materialName}</b><small className="muted-copy">{b.targetClass} · {b.supplier || '—'} · {fmt(b.quantity, 2)} {b.unitLabel}</small></td>
                              <td>{b.batchNumber || '—'} / {b.invoiceRef || '—'}</td>
                              <td>
                                <div className="section-actions">
                                  <button className="secondary-button compact-button" onClick={() => { setBatchUploadTargetId(b.id); batchFileRef.current?.click(); }}>
                                    <Upload size={13} /> Прикрепить PDF/фото
                                  </button>
                                  {scans.map(sc => (
                                    <button
                                      key={sc.id}
                                      className="text-button"
                                      onClick={() => void deliverExportFile(new Blob([base64ToBytes(sc.dataBase64)], { type: sc.mimeType }), sc.fileName, false, sc.fileName)}
                                    >
                                      {sc.fileName}
                                    </button>
                                  ))}
                                </div>
                              </td>
                              <td>{b.strength7dMPa ?? '—'} / <b>{b.strength28dMPa ?? '—'}</b></td>
                              <td>
                                <select
                                  aria-label={`Статус партии ${b.materialName}`}
                                  value={b.status}
                                  onChange={e => void ptoRepository.saveBatch({ ...b, status: e.target.value as MaterialBatchStatus, updatedAt: stamp(), revision: b.revision + 1 }).then(refresh)}
                                >
                                  {Object.entries(BATCH_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                                </select>
                              </td>
                              <td><button className="mini-icon-button danger" title="Удалить партию" aria-label="Удалить партию" onClick={() => void ptoRepository.deleteBatch(b.id).then(refresh)}><Trash2 size={14} /></button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'welding' && (
            <>
              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">ЖУРНАЛ СВАРОЧНЫХ РАБОТ</span><h3>Регистрация стыков и контроля (ВИК / УЗК / РК)</h3></div><div className="section-actions"><ToleranceQuickCard topic="welding" buttonLabel="Допуски швов" /><Flame size={18} /></div></div>
                <div className="form-grid">
                  <label>Дата сварки<input type="date" value={wDate} onChange={e => setWDate(e.target.value)} /></label>
                  <label>Элемент проекта<select value={wElemId} onChange={e => setWElemId(e.target.value)}><option value="">Без привязки</option>{projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                  <label className="form-wide">Стык / конструкция / оси<input value={wJoint} onChange={e => setWJoint(e.target.value)} /></label>
                  <label>Марка стали<input value={wSteel} onChange={e => setWSteel(e.target.value)} /></label>
                  <label>Электрод / проволока<input value={wElectrode} onChange={e => setWElectrode(e.target.value)} /></label>
                  <label>Клеймо / ФИО сварщика<input value={wStamp} onChange={e => setWStamp(e.target.value)} /></label>
                  <label>Метод контроля<select value={wMethod} onChange={e => setWMethod(e.target.value as WeldingLogEntry['inspectionMethod'])}><option value="ВИК">ВИК</option><option value="ВИК + УЗК">ВИК + УЗК</option><option value="УЗК">УЗК</option><option value="РК">РК</option></select></label>
                  <label>Результат<select value={wResult} onChange={e => setWResult(e.target.value as WeldingLogEntry['result'])}><option value="accepted">Принят / годен</option><option value="rework">Требует исправления</option></select></label>
                  <button className="primary-button" onClick={() => void createWeldingEntry()}><Plus size={15} /> Записать стык</button>
                </div>
              </section>
              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">РЕЕСТР СТЫКОВ</span><h3>Сварочные работы · {weldingLogs.length}</h3></div></div>
                {weldingLogs.length === 0 ? <p className="muted-copy">Записей сварки пока нет.</p> : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Дата</th><th>Узел / стык</th><th>Сталь / электрод</th><th>Клеймо</th><th>Контроль</th><th>Статус</th><th></th></tr></thead>
                      <tbody>
                        {weldingLogs.map(w => (
                          <tr key={w.id} data-record-id={w.id}>
                            <td>{w.weldDate}</td>
                            <td><b>{w.jointLocation}</b></td>
                            <td>{w.steelGrade} · {w.electrodeOrWire}</td>
                            <td>{w.welderStamp}</td>
                            <td>{w.inspectionMethod}</td>
                            <td>
                              <select value={w.result} onChange={e => void ptoRepository.saveWeldingLog({ ...w, result: e.target.value as WeldingLogEntry['result'], updatedAt: stamp(), revision: w.revision + 1 }).then(refresh)}>
                                <option value="accepted">Годен</option>
                                <option value="rework">Исправление</option>
                              </select>
                            </td>
                            <td><button className="mini-icon-button danger" title="Удалить запись сварки" aria-label="Удалить запись сварки" onClick={() => void ptoRepository.deleteWeldingLog(w.id).then(refresh)}><Trash2 size={14} /></button></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {tab === 'geodetic' && (
            <>
              <div className="metric-grid" style={{ marginBottom: 16 }}>
                <div className="metric-card"><span>Точек замера</span><b>{geoSummary.total}</b><small>По исполнительной схеме</small></div>
                <div className="metric-card"><span>В допуске</span><b>{geoSummary.passing}</b><small>Отклонения в норме</small></div>
                <div className="metric-card"><span>Вне допуска</span><b>{geoSummary.failing}</b><small>Требуют согласования / правки</small></div>
                <div className="metric-card"><span>Макс. план / высота</span><b>{fmt(geoSummary.maxRadialMm, 1)} / {fmt(geoSummary.maxAbsElevMm, 1)} мм</b><small>Радиальное / ΔH</small></div>
              </div>

              <section className="surface-card settings-section">
                <div className="card-title"><div><span className="kicker">ГЕОДЕЗИЧЕСКАЯ ИСПОЛНИТЕЛЬНАЯ СХЕМА (СП 70)</span><h3>Добавить замер смещения элемента / оси</h3></div><div className="section-actions"><ToleranceQuickCard topic="geodesy" /><Compass size={18} /></div></div>
                <div className="form-grid">
                  <label>Оси / марка точки<input value={geoAxis} onChange={e => setGeoAxis(e.target.value)} placeholder="А/1 (К-1)" /></label>
                  <label>Элемент проекта<select value={geoElemId} onChange={e => setGeoElemId(e.target.value)}><option value="">Без привязки</option>{projectElements.map(el => <option key={el.id} value={el.id}>{el.code} · {el.name}</option>)}</select></label>
                  <label>Проектная координата X, м<input inputMode="decimal" value={geoX} onChange={e => setGeoX(e.target.value)} /></label>
                  <label>Проектная координата Y, м<input inputMode="decimal" value={geoY} onChange={e => setGeoY(e.target.value)} /></label>
                  <label>Факт. смещение ΔX, мм<input inputMode="decimal" value={geoDx} onChange={e => setGeoDx(e.target.value)} /></label>
                  <label>Факт. смещение ΔY, мм<input inputMode="decimal" value={geoDy} onChange={e => setGeoDy(e.target.value)} /></label>
                  <label>Отклонение отметки ΔH, мм<input inputMode="decimal" value={geoDh} onChange={e => setGeoDh(e.target.value)} /></label>
                  <label>Допуск в плане, мм<input inputMode="decimal" value={geoAllowPlan} onChange={e => setGeoAllowPlan(e.target.value)} /></label>
                  <label>Допуск по высоте, мм<input inputMode="decimal" value={geoAllowElev} onChange={e => setGeoAllowElev(e.target.value)} /></label>
                  <label>Примечание<input value={geoNote} onChange={e => setGeoNote(e.target.value)} /></label>
                  <button className="primary-button" onClick={() => void createGeodeticPoint()}><Plus size={15} /> Добавить точку замера</button>
                </div>

                {geodeticSvg && (
                  <div className="structural-diagram-card">
                    <div className="structural-diagram-bar"><span>Схема отклонений в плане (векторы увеличены)</span></div>
                    <svg viewBox={`0 0 ${geodeticSvg.W} ${geodeticSvg.H}`} className="structural-svg" role="img" aria-label="Исполнительная геодезическая схема">
                      {geodeticPoints.map(pt => {
                        const base = geodeticSvg.toSvg(pt.designXM, pt.designYM);
                        const ev = evaluateGeodeticPoint(pt);
                        const col = ev.passes ? '#4ade80' : '#f87171';
                        const tx = base.x + pt.dxMm * geodeticSvg.vecScale;
                        const ty = base.y - pt.dyMm * geodeticSvg.vecScale;
                        return (
                          <g key={pt.id}>
                            <line x1={base.x - 6} y1={base.y} x2={base.x + 6} y2={base.y} stroke="#64748b" strokeWidth={1.2} />
                            <line x1={base.x} y1={base.y - 6} x2={base.x} y2={base.y + 6} stroke="#64748b" strokeWidth={1.2} />
                            <line x1={base.x} y1={base.y} x2={tx} y2={ty} stroke={col} strokeWidth={2.5} />
                            <circle cx={tx} cy={ty} r={4} fill={col} />
                            <text x={base.x + 8} y={base.y - 8} fontSize="11" fill="currentColor">{pt.axisLabel} ({pt.dxMm}; {pt.dyMm} мм)</text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                )}

                {geodeticPoints.length > 0 && (
                  <div className="table-wrap" style={{ marginTop: 14 }}>
                    <table className="data-table">
                      <thead><tr><th>Оси / точка</th><th>Коорд. X; Y, м</th><th>ΔX / ΔY / r, мм</th><th>ΔH, мм</th><th>Допуск (план / выс.)</th><th>Статус</th><th></th></tr></thead>
                      <tbody>
                        {geodeticPoints.map(pt => {
                          const ev = evaluateGeodeticPoint(pt);
                          return (
                            <tr key={pt.id} data-record-id={pt.id}>
                              <td><b>{pt.axisLabel}</b></td>
                              <td>{fmt(pt.designXM, 2)}; {fmt(pt.designYM, 2)}</td>
                              <td>{pt.dxMm} / {pt.dyMm} / <b>{fmt(ev.radialPlanMm, 1)}</b></td>
                              <td>{pt.dhMm}</td>
                              <td>{pt.allowedPlanMm} / {pt.allowedElevMm} мм</td>
                              <td><span className={`status-pill ${ev.passes ? 'verified' : 'warning'}`}>{ev.passes ? 'В допуске' : 'Превышение'}</span></td>
                              <td><button className="mini-icon-button danger" title="Удалить замер" aria-label="Удалить замер" onClick={() => void ptoRepository.deleteGeodetic(pt.id).then(refresh)}><Trash2 size={14} /></button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
            </>
          )}
        </>
      )}
    </>
  );
}
