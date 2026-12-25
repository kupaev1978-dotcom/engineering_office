import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileArchive,
  FileText,
  RefreshCw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ConstructionElement, Project } from '../../core/projects/model';
import {
  getActSignatureSummary,
  type ExecutiveActRecord,
  type ProjectParticipantsTemplate,
} from '../../core/pto/acts';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { InstallLogEntry } from '../../core/pto/installLog';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../../core/pto/model';
import type { ConstructionNoticeRecord } from '../../core/pto/notices';
import type { TestReportRecord } from '../../core/pto/testReports';
import type { KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { MaterialBatchRecord } from '../../core/pto/workLogs';
import {
  ID_EXCHANGE_FORMAT_VERSION,
  analyzeSchemeFile,
  buildIdExchangeApiDescription,
  buildIdExchangeJson,
  buildIdExchangePackage,
  buildIdExchangePdfA,
  buildIdExchangeXml,
  inspectIdExchangePackage,
  planExchangeActImport,
  type IdExchangeInput,
  type IdExchangeInspection,
  type SchemeAnalysis,
} from '../../core/pto/idExchange';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { loadPdfFontBytes } from '../../infrastructure/export/pdf';
import { base64ToBytes, bytesToBase64, sha256Hex } from '../../infrastructure/media/imageCompression';
import { convertDwgToDxf, dwgConverterInstructions } from '../../core/geometry/editor/dwg';

interface IdExchangeSource {
  workItems: WorkVolumeItem[];
  acts: ExecutiveActRecord[];
  batches: MaterialBatchRecord[];
  inspections: FieldInspectionRecord[];
  geodetic: GeodeticMeasurement[];
  pours: ConcretePourLog[];
  welding: WeldingLogEntry[];
  kokk: KokkInspectionRecord[];
  tests: TestReportRecord[];
  notices: ConstructionNoticeRecord[];
  installs: InstallLogEntry[];
  attachments: FieldAttachment[];
  participants: ProjectParticipantsTemplate | null;
}

interface ApiConfig {
  endpointUrl: string;
  token: string;
  format: 'xml' | 'json';
}

interface ApiSendResult {
  at: string;
  ok: boolean;
  status: number;
  message: string;
}

const fmtSize = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
};

const fmtDateTime = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString('ru-RU');
};

/** Экран «Обмен и интеграция ИД»: XML/PDF/A/ЭЦП-ЭДО, импорт DWG/DXF и API для внешних систем. */
export function IdExchangePanel({
  projectId,
  project,
  projectName,
  elements,
  onNotify,
  onChanged,
}: {
  projectId: string;
  project?: Project;
  projectName: string;
  elements: ConstructionElement[];
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [source, setSource] = useState<IdExchangeSource | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [inspection, setInspection] = useState<IdExchangeInspection | null>(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [schemeAnalysis, setSchemeAnalysis] = useState<Record<string, SchemeAnalysis>>({});
  const [previewSchemeId, setPreviewSchemeId] = useState<string | null>(null);
  const [apiConfig, setApiConfig] = useState<ApiConfig>({ endpointUrl: '', token: '', format: 'xml' });
  const [lastSend, setLastSend] = useState<ApiSendResult | null>(null);
  const [dwgConverterUrl, setDwgConverterUrl] = useState('');
  const [dwgConverterToken, setDwgConverterToken] = useState('');
  const dwgConverterUrlKey = `eo-dwg-converter-url:${projectId}`;
  const dwgConverterTokenKey = `eo-dwg-converter-token:${projectId}`;

  const packageInputRef = useRef<HTMLInputElement>(null);
  const schemeInputRef = useRef<HTMLInputElement>(null);
  const apiStorageKey = `eo-id-exchange-api:${projectId}`;
  const lastSendKey = `eo-id-exchange-api-last:${projectId}`;

  const load = async (targetProjectId: string) => {
    if (!targetProjectId) {
      setSource(null);
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [
          workItems,
          acts,
          batches,
          inspections,
          geodetic,
          pours,
          welding,
          kokk,
          tests,
          notices,
          installs,
          attachments,
          participants,
        ] = await Promise.all([
          ptoRepository.listWorkItems(targetProjectId),
          ptoRepository.listActs(targetProjectId),
          ptoRepository.listBatches(targetProjectId),
          ptoRepository.listInspections(targetProjectId),
          ptoRepository.listGeodetic(targetProjectId),
          ptoRepository.listPourLogs(targetProjectId),
          ptoRepository.listWeldingLogs(targetProjectId),
          ptoRepository.listKokkInspections(targetProjectId),
          ptoRepository.listTestReports(targetProjectId),
          ptoRepository.listNotices(targetProjectId),
          ptoRepository.listInstallLogs(targetProjectId),
          ptoRepository.listAttachments(targetProjectId),
          ptoRepository.getParticipantsTemplate(targetProjectId),
        ]);
        setSource({
          workItems,
          acts,
          batches,
          inspections,
          geodetic,
          pours,
          welding,
          kokk,
          tests,
          notices,
          installs,
          attachments,
          participants: participants ?? null,
        });
        setLoadError('');
        setLoading(false);
        return;
      } catch (error) {
        if (attempt === 0) {
          await new Promise(resolve => window.setTimeout(resolve, 250));
          continue;
        }
        setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить данные комплекта ИД.');
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setInspection(null);
    setSchemeAnalysis({});
    setPreviewSchemeId(null);
    try {
      setDwgConverterUrl(window.localStorage.getItem(`eo-dwg-converter-url:${projectId}`) ?? '');
      setDwgConverterToken(window.localStorage.getItem(`eo-dwg-converter-token:${projectId}`) ?? '');
    } catch { /* localStorage может быть недоступен */ }
    try {
      const raw = window.localStorage.getItem(`eo-id-exchange-api:${projectId}`);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ApiConfig>;
        setApiConfig({
          endpointUrl: typeof parsed.endpointUrl === 'string' ? parsed.endpointUrl : '',
          token: typeof parsed.token === 'string' ? parsed.token : '',
          format: parsed.format === 'json' ? 'json' : 'xml',
        });
      } else {
        setApiConfig({ endpointUrl: '', token: '', format: 'xml' });
      }
      const rawLast = window.localStorage.getItem(`eo-id-exchange-api-last:${projectId}`);
      setLastSend(rawLast ? JSON.parse(rawLast) as ApiSendResult : null);
    } catch {
      setApiConfig({ endpointUrl: '', token: '', format: 'xml' });
      setLastSend(null);
    }
    void load(projectId);
  }, [projectId]);

  const schemes = useMemo(
    () => (source?.attachments ?? []).filter(att => att.ownerKind === 'scheme'),
    [source],
  );

  const exchangeInput = (): IdExchangeInput => {
    if (!source) throw new Error('Данные проекта ещё не загружены.');
    const projectForInput: Project = project ?? {
      id: projectId,
      code: '',
      name: projectName,
      description: '',
      status: 'active',
      defaultUnitSystem: 'metric',
      createdAt: '',
      updatedAt: '',
    };
    return {
      project: projectForInput,
      objectName: source.participants?.objectFullName || projectName,
      participants: source.participants,
      elements,
      workItems: source.workItems,
      acts: source.acts,
      batches: source.batches,
      inspections: source.inspections,
      geodeticPoints: source.geodetic,
      pourLogs: source.pours,
      weldingLogs: source.welding,
      kokkList: source.kokk,
      testReports: source.tests,
      notices: source.notices,
      installLogs: source.installs,
      attachments: source.attachments,
    };
  };

  const patchApiConfig = (partial: Partial<ApiConfig>) => {
    setApiConfig(prev => {
      const next = { ...prev, ...partial };
      try { window.localStorage.setItem(apiStorageKey, JSON.stringify(next)); } catch { /* ignore storage errors */ }
      return next;
    });
  };

  const saveLastSend = (result: ApiSendResult) => {
    setLastSend(result);
    try { window.localStorage.setItem(lastSendKey, JSON.stringify(result)); } catch { /* ignore storage errors */ }
  };

  const safeProject = (project?.code || projectName || 'project').replace(/[^\p{L}\p{N}.-]+/gu, '_').slice(0, 40);
  const today = new Date().toISOString().slice(0, 10);

  const loadFontOrWarn = async (): Promise<Uint8Array | null> => {
    try {
      return await loadPdfFontBytes();
    } catch (error) {
      onNotify(error instanceof Error ? `${error.message} PDF/A будет пропущен.` : 'Не удалось загрузить шрифт для PDF/A.');
      return null;
    }
  };

  const exportPackage = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const fontBytes = await loadFontOrWarn();
      const result = await buildIdExchangePackage({ input: exchangeInput(), fontBytes });
      await deliverExportFile(result.blob, result.fileName, false, 'Пакет обмена ИД');
      const parts = [`файлов: ${result.files.length}`, result.hasPdfA ? 'PDF/A включён' : 'без PDF/A', result.hasSchemes ? 'схемы включены' : 'без схем'];
      onNotify(`Пакет обмена ИД ${result.fileName} сформирован (${parts.join(', ')}).`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сформировать пакет обмена ИД.');
    } finally {
      setBusy(false);
    }
  };

  const exportXml = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const xml = buildIdExchangeXml({ input: exchangeInput() });
      const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
      await deliverExportFile(blob, `ID-exchange-${safeProject}-${today}.xml`, false, 'XML-пакет обмена ИД');
      onNotify('XML-пакет обмена ИД (опись и подписи) выгружен.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить XML-пакет.');
    } finally {
      setBusy(false);
    }
  };

  const exportPdfA = async () => {
    if (!source) return;
    setBusy(true);
    try {
      const fontBytes = await loadFontOrWarn();
      if (!fontBytes) return;
      const bytes = buildIdExchangePdfA({ input: exchangeInput(), fontBytes });
      const blob = new Blob([bytes], { type: 'application/pdf' });
      await deliverExportFile(blob, `Том_ИД_${safeProject}-${today}.pdf`, false, 'Том ИД PDF/A');
      onNotify('Том ИД в PDF/A выгружен (PDF 1.4, встроенный шрифт, XMP-метаданные PDF/A-1b).');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сформировать PDF/A.');
    } finally {
      setBusy(false);
    }
  };

  const exportApiDoc = async () => {
    try {
      const blob = new Blob([buildIdExchangeApiDescription()], { type: 'text/markdown;charset=utf-8' });
      await deliverExportFile(blob, 'ID-Exchange-API.md', false, 'Описание API обмена ИД');
      onNotify('Описание API обмена ИД сохранено (ID-Exchange-API.md).');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить описание API.');
    }
  };

  const inspectPackage = async (file: File | undefined) => {
    if (!file) return;
    setInspectBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await inspectIdExchangePackage(file.name, bytes);
      setInspection(result);
      onNotify(result.ok
        ? `Пакет проверен: документов ${result.summary.documents}, актов ${result.summary.acts}, файлов сверено ${result.filesVerified}.`
        : `Пакет проверен с замечаниями: ${result.errors[0] ?? 'см. список ошибок'}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось проверить пакет обмена.');
    } finally {
      setInspectBusy(false);
      if (packageInputRef.current) packageInputRef.current.value = '';
    }
  };

  const importFromInspection = async () => {
    if (!inspection || !source) return;
    setBusy(true);
    try {
      const existingActs = await ptoRepository.listActs(projectId);
      const plan = planExchangeActImport({ incoming: inspection.acts, existing: existingActs, targetProjectId: projectId });
      for (const act of plan.toSave) await ptoRepository.saveAct(act);

      let schemesAdded = 0;
      for (const schemeFile of inspection.schemeFiles) {
        const duplicate = schemes.some(att => att.fileName === schemeFile.fileName && att.sizeBytes === schemeFile.sizeBytes);
        if (duplicate) continue;
        const attachment: FieldAttachment = {
          id: crypto.randomUUID(),
          projectId,
          ownerKind: 'scheme',
          ownerId: projectId,
          fileName: schemeFile.fileName,
          mimeType: schemeFile.fileName.toLowerCase().endsWith('.dwg') ? 'application/acad' : 'application/dxf',
          sizeBytes: schemeFile.sizeBytes,
          sha256: await sha256Hex(base64ToBytes(schemeFile.dataBase64)),
          dataBase64: schemeFile.dataBase64,
          createdAt: new Date().toISOString(),
        };
        await ptoRepository.saveAttachment(attachment);
        schemesAdded += 1;
      }

      await load(projectId);
      await onChanged?.();
      onNotify(
        `Загрузка в проект: актов добавлено ${plan.added}, обновлено ${plan.updated}, пропущено ${plan.skipped}${schemesAdded > 0 ? `; схем добавлено ${schemesAdded}` : ''}.`,
      );
      if (plan.invalid.length > 0) onNotify(`Не импортированы акты: ${plan.invalid[0]}${plan.invalid.length > 1 ? ` (и ещё ${plan.invalid.length - 1})` : ''}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось загрузить акты из пакета.');
    } finally {
      setBusy(false);
    }
  };

  const importSchemeFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !projectId) return;
    setBusy(true);
    try {
      let added = 0;
      const warnings: string[] = [];
      for (const file of Array.from(files)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const analysis = analyzeSchemeFile(file.name, bytes);
        warnings.push(...analysis.warnings);
        const attachment: FieldAttachment = {
          id: crypto.randomUUID(),
          projectId,
          ownerKind: 'scheme',
          ownerId: projectId,
          fileName: file.name,
          mimeType: analysis.format === 'dwg' ? 'application/acad' : 'application/dxf',
          sizeBytes: bytes.length,
          sha256: await sha256Hex(bytes),
          dataBase64: bytesToBase64(bytes),
          createdAt: new Date().toISOString(),
        };
        await ptoRepository.saveAttachment(attachment);
        setSchemeAnalysis(prev => ({ ...prev, [attachment.id]: analysis }));
        added += 1;
      }
      await load(projectId);
      await onChanged?.();
      const detail = warnings.length > 0 ? ` ${warnings[0]}` : '';
      onNotify(`Импортировано схем: ${added}.${detail}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось импортировать схемы.');
    } finally {
      setBusy(false);
      if (schemeInputRef.current) schemeInputRef.current.value = '';
    }
  };

  const analyzeExistingScheme = (att: FieldAttachment): SchemeAnalysis => {
    const cached = schemeAnalysis[att.id];
    if (cached) return cached;
    const analysis = analyzeSchemeFile(att.fileName, base64ToBytes(att.dataBase64));
    setSchemeAnalysis(prev => ({ ...prev, [att.id]: analysis }));
    return analysis;
  };

  const removeScheme = async (att: FieldAttachment) => {
    if (!window.confirm(`Удалить схему «${att.fileName}»?`)) return;
    setBusy(true);
    try {
      await ptoRepository.deleteAttachment(att.id);
      await load(projectId);
      await onChanged?.();
      onNotify(`Схема «${att.fileName}» удалена.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить схему.');
    } finally {
      setBusy(false);
    }
  };

  const patchDwgConverter = (patch: { url?: string; token?: string }) => {
    if (patch.url !== undefined) {
      setDwgConverterUrl(patch.url);
      try { window.localStorage.setItem(dwgConverterUrlKey, patch.url); } catch { /* ignore */ }
    }
    if (patch.token !== undefined) {
      setDwgConverterToken(patch.token);
      try { window.localStorage.setItem(dwgConverterTokenKey, patch.token); } catch { /* ignore */ }
    }
  };

  const convertSchemeDwg = async (att: FieldAttachment) => {
    const url = dwgConverterUrl.trim();
    if (!url) {
      onNotify('Укажите URL конвертера DWG → DXF или загрузите DXF, сохранённый из DWG в настольной программе.');
      return;
    }
    setBusy(true);
    try {
      const converted = await convertDwgToDxf({
        fileName: att.fileName,
        bytes: base64ToBytes(att.dataBase64),
        endpointUrl: url,
        token: dwgConverterToken,
      });
      const dxfName = att.fileName.replace(/\.dwg$/i, '.dxf');
      const dxfBytes = new TextEncoder().encode(converted.dxfText);
      const analysis = analyzeSchemeFile(dxfName, dxfBytes);
      const attachment: FieldAttachment = {
        id: crypto.randomUUID(),
        projectId,
        ownerKind: 'scheme',
        ownerId: projectId,
        fileName: dxfName,
        mimeType: 'application/dxf',
        sizeBytes: dxfBytes.length,
        sha256: await sha256Hex(dxfBytes),
        dataBase64: bytesToBase64(dxfBytes),
        createdAt: new Date().toISOString(),
      };
      await ptoRepository.saveAttachment(attachment);
      setSchemeAnalysis(prev => ({ ...prev, [attachment.id]: analysis }));
      await load(projectId);
      await onChanged?.();
      const warnings = [...converted.warnings, ...analysis.warnings];
      onNotify(`DWG сконвертирован в DXF: примитивов ${analysis.entityCount ?? 0}, слоёв ${analysis.layerCount}, блоков ${analysis.blockCount}, размеров ${analysis.dimensionCount}.${warnings.length ? ` ${warnings[0]}` : ''}`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сконвертировать DWG через указанный URL.');
    } finally {
      setBusy(false);
    }
  };

  const sendToApi = async () => {
    if (!source) return;
    const url = apiConfig.endpointUrl.trim();
    if (!url) { onNotify('Укажите URL приёмника API.'); return; }
    if (!/^https:\/\//i.test(url)) { onNotify('Адрес приёмника API должен начинаться с https://'); return; }
    setBusy(true);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 20000);
    try {
      const input = exchangeInput();
      const isXml = apiConfig.format === 'xml';
      const body = isXml
        ? buildIdExchangeXml({ input })
        : JSON.stringify(buildIdExchangeJson({ input }), null, 2);
      const headers: Record<string, string> = {
        'Content-Type': isXml ? 'application/xml; charset=utf-8' : 'application/json; charset=utf-8',
        'X-Id-Exchange-Format': ID_EXCHANGE_FORMAT_VERSION,
      };
      if (apiConfig.token.trim()) headers.Authorization = `Bearer ${apiConfig.token.trim()}`;
      const response = await fetch(url, { method: 'POST', headers, body, signal: controller.signal });
      const responseText = await response.text().catch(() => '');
      const result: ApiSendResult = {
        at: new Date().toISOString(),
        ok: response.ok,
        status: response.status,
        message: responseText.trim().slice(0, 300) || (response.ok ? 'Пакет принят приёмником.' : 'Приёмник вернул ошибку.'),
      };
      saveLastSend(result);
      onNotify(response.ok
        ? `Пакет ИД отправлен во внешний API (код ${response.status}).`
        : `Приёмник ответил кодом ${response.status}. Проверьте формат и права доступа.`);
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === 'AbortError';
      const result: ApiSendResult = {
        at: new Date().toISOString(),
        ok: false,
        status: 0,
        message: aborted ? 'Превышено время ожидания (20 с).' : (error instanceof Error ? error.message : 'Ошибка сети.'),
      };
      saveLastSend(result);
      onNotify(aborted
        ? 'Превышено время ожидания ответа API.'
        : 'Не удалось отправить пакет: проверьте адрес, доступность и CORS на стороне приёмника.');
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОБМЕН И ИНТЕГРАЦИИ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ</span>
            <h3>Обмен комплектом ИД</h3>
          </div>
          <Send size={18} />
        </div>
        <p className="muted-copy">
          Создайте проект — здесь можно будет выгружать и загружать комплект ИД в XML, PDF/A и ЭЦП/ЭДО, импортировать
          схемы DWG/DXF и передавать документы во внешние системы заказчика через API.
        </p>
      </section>
    );
  }

  if (loadError) {
    return (
      <div className="info-banner">
        <b>Не удалось загрузить данные обмена ИД.</b> {loadError}
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Повторить
          </button>
        </div>
      </div>
    );
  }

  const signedActs = source ? source.acts.filter(act => getActSignatureSummary(act).allSigned).length : 0;
  const totalActs = source?.acts.length ?? 0;
  const readyToImport = Boolean(inspection && (inspection.acts.length > 0 || inspection.schemeFiles.length > 0));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОБМЕН И ИНТЕГРАЦИИ ИСПОЛНИТЕЛЬНОЙ ДОКУМЕНТАЦИИ</span>
            <h3>Комплект ИД — {projectName}</h3>
            <p className="muted-copy">
              Открытые форматы для передачи заказчику и во внешние системы: пакет обмена с XML-описью и реестром
              подписей/ЭЦП, том ИД в PDF/A, загрузка встречного пакета, импорт схем DWG/DXF и API для приёма документов.
            </p>
          </div>
          <Send size={19} />
        </div>
        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Акты для обмена</span>
            <b>{totalActs}</b>
            <small>Подписано всеми сторонами: {signedActs}</small>
          </div>
          <div className="metric-card">
            <span>Протоколы и журналы</span>
            <b>{(source?.tests.length ?? 0) + (source?.installs.length ?? 0)}</b>
            <small>Протоколы испытаний и журнал монтажа</small>
          </div>
          <div className="metric-card">
            <span>Схемы DWG/DXF</span>
            <b>{schemes.length}</b>
            <small>Импортировано в проект</small>
          </div>
          <div className="metric-card">
            <span>Формат обмена</span>
            <b>v{ID_EXCHANGE_FORMAT_VERSION}</b>
            <small>XML · PDF/A · ЭЦП/ЭДО · API</small>
          </div>
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="secondary-button" disabled={loading || busy} onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Обновить данные
          </button>
        </div>
      </section>

      {/* 1. ВЫГРУЗКА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ВЫГРУЗКА КОМПЛЕКТА ИД</span>
            <h3>Открытые форматы: XML, PDF/A, ЭЦП/ЭДО</h3>
            <p className="muted-copy">
              Пакет обмена содержит manifest.xml с контрольными суммами SHA-256, опись и реестр подписей/ЭЦП (XML),
              акты в XML, ОЖР и ЖВК, том ИД в PDF/A и приложенные схемы.
            </p>
          </div>
          <FileArchive size={18} />
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" disabled={busy || !source} onClick={() => void exportPackage()}>
            <FileArchive size={15} /> Пакет обмена (.zip: XML + PDF/A + ЭЦП)
          </button>
          <button type="button" className="secondary-button" disabled={busy || !source} onClick={() => void exportXml()}>
            <Download size={15} /> Опись и подписи (.xml)
          </button>
          <button type="button" className="secondary-button" disabled={busy || !source} onClick={() => void exportPdfA()}>
            <Download size={15} /> Том ИД (PDF/A)
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => void exportApiDoc()}>
            <FileText size={15} /> Описание API (.md)
          </button>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          PDF/A: PDF 1.4 со встроенным шрифтом LiberationSans, XMP-метаданными PDF/A-1b (pdfaid:part=1,
          conformance=B), без шифрования и прозрачности. Реестр подписей содержит коды ЭП сторон, даты подписания,
          признак получения оригинала, контрольный код и строку QR-подтверждения по каждому акту.
        </p>
      </section>

      {/* 2. ЗАГРУЗКА ПАКЕТА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЗАГРУЗКА КОМПЛЕКТА ИД</span>
            <h3>Проверка и импорт пакета обмена (.zip или .xml)</h3>
          </div>
          <Upload size={18} />
        </div>
        <input
          ref={packageInputRef}
          type="file"
          accept=".zip,.xml,application/zip,application/xml,text/xml"
          hidden
          onChange={event => void inspectPackage(event.target.files?.[0])}
        />
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" disabled={inspectBusy || busy} onClick={() => packageInputRef.current?.click()}>
            <Upload size={15} /> {inspectBusy ? 'Проверка…' : 'Выбрать пакет для проверки'}
          </button>
          {inspection && (
            <button type="button" className="secondary-button" onClick={() => setInspection(null)}>
              Очистить
            </button>
          )}
        </div>

        {inspection && (
          <div className="exchange-inspection">
            <div className="field-inline-head">
              <div>
                <b>{inspection.ok ? 'Пакет корректен' : 'В пакете есть замечания'}</b>
                <small className="muted-copy">
                  {inspection.sourceKind === 'zip' ? 'ZIP-пакет обмена' : 'XML-файл'} · формат {inspection.formatVersion || '—'}
                  {inspection.generatedAt ? ` · сформирован ${fmtDateTime(inspection.generatedAt)}` : ''}
                </small>
              </div>
              <span className={`status-pill ${inspection.ok ? 'verified' : 'warning'}`}>
                {inspection.ok ? 'Проверен' : 'Требует внимания'}
              </span>
            </div>
            {(inspection.projectName || inspection.objectName) && (
              <p className="muted-copy" style={{ margin: '4px 0 0' }}>
                <b>{inspection.projectName || 'Проект не указан'}</b>
                {inspection.objectName ? ` · ${inspection.objectName}` : ''}
                {inspection.projectCode ? ` · ${inspection.projectCode}` : ''}
              </p>
            )}
            <div className="metric-grid" style={{ marginTop: 10 }}>
              <div className="metric-card"><span>Документов в описи</span><b>{inspection.summary.documents}</b><small>Готовность: {inspection.summary.readinessPercent}%</small></div>
              <div className="metric-card"><span>Актов к импорту</span><b>{inspection.acts.length}</b><small>Подписано в пакете: {inspection.summary.actsSigned}</small></div>
              <div className="metric-card"><span>Подписей ЭП</span><b>{inspection.summary.esignCodes}</b><small>Код подтверждён: {inspection.summary.esignValid}</small></div>
              <div className="metric-card">
                <span>Файлов сверено</span>
                <b>{inspection.filesVerified}{inspection.files.length > 0 ? ` / ${inspection.files.length}` : ''}</b>
                <small>
                  Расхождений: {inspection.filesMismatched.length} · отсутствует: {inspection.filesMissing.length}
                </small>
              </div>
            </div>
            {inspection.filesMismatched.length > 0 && (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Контрольные суммы не совпали:</b> {inspection.filesMismatched.join(', ')}
              </div>
            )}
            {inspection.errors.length > 0 && (
              <div className="info-banner exchange-error" style={{ marginTop: 10 }}>
                <b>Ошибки:</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {inspection.errors.map((error, index) => <li key={index}>{error}</li>)}
                </ul>
              </div>
            )}
            {inspection.warnings.length > 0 && (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Предупреждения:</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {inspection.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </div>
            )}
            {inspection.documents.length > 0 && (
              <details style={{ marginTop: 10 }}>
                <summary>Состав описи ({inspection.documents.length})</summary>
                <div className="exchange-doc-list">
                  {inspection.documents.slice(0, 100).map((doc, index) => (
                    <div key={`${doc.key}-${index}`} className="exchange-doc-row">
                      <b>{doc.number || 'б/н'}</b> · {doc.title}
                      <small> {doc.status}</small>
                    </div>
                  ))}
                </div>
              </details>
            )}
            <div className="section-actions" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="primary-button"
                disabled={busy || !readyToImport}
                onClick={() => void importFromInspection()}
              >
                <Download size={15} /> Загрузить в проект{inspection.acts.length > 0 ? ` (актов: ${inspection.acts.length})` : ''}
                {inspection.schemeFiles.length > 0 ? ` + схем: ${inspection.schemeFiles.length}` : ''}
              </button>
              {!readyToImport && (
                <span className="muted-copy">
                  {inspection.acts.length === 0 && inspection.schemeFiles.length === 0
                    ? 'В этом файле нет актов и схем для импорта — только опись и подписи.'
                    : 'Нет данных для загрузки.'}
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 3. СХЕМЫ DWG/DXF */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СХЕМЫ DWG / DXF</span>
            <h3>Импорт схем для комплекта ИД — {schemes.length}</h3>
            <p className="muted-copy">
              DXF разбирается полностью: слои (имя, цвет, видимость), блоки (INSERT с масштабом, поворотом и массивами),
              линейные размеры, окружности/дуги и единицы чертежа с пересчётом в метры. Бинарный DWG сохраняется как схема
              и конвертируется в DXF через указанный ниже HTTP-конвертер. Схемы включаются в пакет обмена и в ZIP-том ИД.
            </p>
          </div>
          <FileText size={18} />
        </div>
        <div className="form-grid" style={{ marginTop: 10 }}>
          <label className="form-wide">URL конвертера DWG → DXF (принимает DWG POST, возвращает DXF)
            <input
              value={dwgConverterUrl}
              onChange={event => patchDwgConverter({ url: event.target.value })}
              placeholder="https://converter.example.ru/api/dwg-to-dxf"
            />
          </label>
          <label>Токен конвертера (Bearer, опционально)
            <input
              value={dwgConverterToken}
              onChange={event => patchDwgConverter({ token: event.target.value })}
              placeholder="Ключ доступа"
              autoComplete="off"
            />
          </label>
        </div>
        <p className="muted-copy" style={{ marginTop: 6 }}>{dwgConverterInstructions()[1]}</p>
        <input
          ref={schemeInputRef}
          type="file"
          accept=".dxf,.dwg,application/dxf,application/acad"
          multiple
          hidden
          onChange={event => void importSchemeFiles(event.target.files)}
        />
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="primary-button" disabled={busy} onClick={() => schemeInputRef.current?.click()}>
            <Upload size={15} /> Импортировать DXF / DWG
          </button>
        </div>
        {schemes.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Схем пока нет. Импортируйте исполнительную схему в DXF (или DWG) — она появится в списке и попадёт в
            пакет обмена комплекта ИД.
          </p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 10 }}>
            {schemes.map(att => {
              const analysis = schemeAnalysis[att.id];
              const previewOpen = previewSchemeId === att.id;
              let previewSvg = analysis?.previewSvg ?? null;
              if (previewOpen && !previewSvg) {
                previewSvg = analyzeExistingScheme(att).previewSvg;
              }
              return (
                <article key={att.id} className="geometry-item" data-record-id={att.id}>
                  <div className="geometry-item-head">
                    <div>
                      <b>{att.fileName}</b>
                      <small>
                        {att.fileName.toLowerCase().endsWith('.dwg') ? 'DWG' : 'DXF'} · {fmtSize(att.sizeBytes)}
                        {analysis?.entityCount !== null && analysis?.entityCount !== undefined
                          ? ` · примитивов: ${analysis.entityCount} (точек ${analysis.pointCount}, отрезков ${analysis.segmentCount}, полилиний ${analysis.polylineCount})`
                          : ''}
                        {analysis && analysis.layerCount > 0 ? ` · слоёв ${analysis.layerCount}, блоков ${analysis.blockCount}, размеров ${analysis.dimensionCount}` : ''}
                        {analysis?.bounds ? ` · поле ${analysis.bounds.width} × ${analysis.bounds.height}` : ''}
                      </small>
                    </div>
                    <div className="section-actions">
                      {att.fileName.toLowerCase().endsWith('.dwg') && (
                        <button
                          type="button"
                          className="secondary-button compact-button"
                          disabled={busy}
                          onClick={() => void convertSchemeDwg(att)}
                        >
                          <RefreshCw size={14} /> DWG → DXF
                        </button>
                      )}
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => {
                          if (previewOpen) {
                            setPreviewSchemeId(null);
                          } else {
                            analyzeExistingScheme(att);
                            setPreviewSchemeId(att.id);
                          }
                        }}
                      >
                        {previewOpen ? 'Скрыть' : 'Просмотр'}
                      </button>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => void deliverExportFile(
                          new Blob([base64ToBytes(att.dataBase64)], { type: att.mimeType || 'application/octet-stream' }),
                          att.fileName,
                          false,
                          att.fileName,
                        )}
                      >
                        <Download size={14} /> Скачать
                      </button>
                      <button
                        type="button"
                        className="mini-icon-button danger"
                        title="Удалить схему"
                        aria-label={`Удалить схему ${att.fileName}`}
                        disabled={busy}
                        onClick={() => void removeScheme(att)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  {previewOpen && (
                    <div className="exchange-scheme-preview">
                      {previewSvg ? (
                        <div dangerouslySetInnerHTML={{ __html: previewSvg }} />
                      ) : (
                        <p className="muted-copy">
                          Предпросмотр для DWG недоступен — файл сохранён как схема. Для разбора примитивов
                          пересохраните чертёж в DXF.
                        </p>
                      )}
                      {analysis && analysis.warnings.length > 0 && (
                        <small className="muted-copy">{analysis.warnings.join(' ')}</small>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. API */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">API ДЛЯ ВНЕШНИХ СИСТЕМ ЗАКАЗЧИКА</span>
            <h3>Передача документов ИД по HTTP</h3>
            <p className="muted-copy">
              Приложение отправляет пакет обмена методом POST на ваш URL (XML или JSON). Приёмник должен разрешать
              CORS для этого приложения и принимать заголовок Authorization, если задан токен.
            </p>
          </div>
          <Send size={18} />
        </div>
        <div className="form-grid" style={{ marginTop: 8 }}>
          <label className="form-wide">URL приёмника API (https)
            <input
              value={apiConfig.endpointUrl}
              onChange={event => patchApiConfig({ endpointUrl: event.target.value })}
              placeholder="https://id.example.ru/api/engineering-office/receive"
            />
          </label>
          <label>Токен доступа (Bearer, опционально)
            <input
              value={apiConfig.token}
              onChange={event => patchApiConfig({ token: event.target.value })}
              placeholder="Ключ доступа приёмника"
              autoComplete="off"
            />
          </label>
          <label>Формат тела запроса
            <select value={apiConfig.format} onChange={event => patchApiConfig({ format: event.target.value === 'json' ? 'json' : 'xml' })}>
              <option value="xml">XML · IdExchangePackage</option>
              <option value="json">JSON · id-exchange/1.0</option>
            </select>
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" disabled={busy || !source} onClick={() => void sendToApi()}>
            <Send size={15} /> Отправить комплект во внешний API
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => void exportApiDoc()}>
            <FileText size={15} /> Инструкция и схема API (.md)
          </button>
        </div>
        {lastSend && (
          <div className={`info-banner ${lastSend.ok ? 'exchange-api-ok' : 'exchange-error'}`} style={{ marginTop: 10 }}>
            <b>{lastSend.ok ? 'Последняя отправка: успешно' : 'Последняя отправка: ошибка'}</b>
            {' '}· {fmtDateTime(lastSend.at)}{lastSend.status ? ` · код ${lastSend.status}` : ''}
            <div>{lastSend.message}</div>
          </div>
        )}
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Если браузер сообщает о сетевой ошибке, проверьте доступность адреса и настройку CORS на стороне приёмника
          (заголовки Access-Control-Allow-Origin, Access-Control-Allow-Headers). Описание форматов и примеров — в
          файле «Описание API (.md)».
        </p>
      </section>

      {source && (
        <div className="info-banner">
          <CheckCircle2 size={14} style={{ verticalAlign: 'text-bottom' }} /> Пакет обмена формируется по данным проекта
          на этом устройстве и не отправляется в интернет, кроме явной кнопки отправки во внешний API.
          {' '}<AlertTriangle size={13} style={{ verticalAlign: 'text-bottom' }} /> Токен API хранится только в
          локальном хранилище этого устройства.
        </div>
      )}
    </div>
  );
}
