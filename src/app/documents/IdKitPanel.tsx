import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileArchive,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Printer,
  RefreshCw,
} from 'lucide-react';
import type { ConstructionElement } from '../../core/projects/model';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { InstallLogEntry } from '../../core/pto/installLog';
import type { FieldAttachment, FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../../core/pto/model';
import type { ConstructionNoticeRecord } from '../../core/pto/notices';
import type { TestReportRecord } from '../../core/pto/testReports';
import type { KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { MaterialBatchRecord } from '../../core/pto/workLogs';
import type { ProjectSearchKind } from '../../core/search/projectSearch';
import {
  ID_KIT_CATEGORY_LABELS,
  ID_KIT_CATEGORY_ORDER,
  ID_KIT_SEVERITY_LABELS,
  buildIdKit,
  buildIdKitDocx,
  buildIdKitPrintHtml,
  buildIdKitXlsx,
  buildIdKitZip,
  countIdKitDocumentsByCategory,
  type IdKitCategoryId,
  type IdKitScreen,
} from '../../core/pto/idKit';
import { buildIdCompletenessReport } from '../../core/pto/idPackage';
import { markIdKitAssembled } from '../../core/onboarding/dayOne';
import { NextStepHint } from '../shared/NextStepHint';
import { resolveCustomerDocTemplate } from '../../core/pto/docTemplates';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';
import { useAppNav } from '../navigation/AppNav';
import { requestRecordFocus } from '../navigation/recordFocus';
import { IdTransferPanel } from './IdTransferPanel';

interface IdKitSource {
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
  batchScanOwnerIds: string[];
}

const TONE_PILL: Record<'ok' | 'warn' | 'bad' | 'info', string> = {
  ok: 'verified',
  warn: 'warning',
  bad: 'danger',
  info: 'warning',
};

/** Экран «Комплект ИД»: единый том исполнительной документации по объекту. */
export function IdKitPanel({
  projectId,
  projectName,
  objectName,
  elements,
  participants,
  onNotify,
}: {
  projectId: string;
  projectName: string;
  objectName?: string;
  elements: ConstructionElement[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
}) {
  const nav = useAppNav();
  const [source, setSource] = useState<IdKitSource | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAllBlockers, setShowAllBlockers] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<IdKitCategoryId | 'all'>('all');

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
        const [workItems, acts, batches, inspections, geodetic, pours, welding, kokk, tests, notices, installs] = await Promise.all([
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
        ]);
        const batchScanOwnerIds = await ptoRepository.listAttachmentOwnerIds(batches.map(batch => batch.id));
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
          batchScanOwnerIds,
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
    setShowAllBlockers(false);
    setCategoryFilter('all');
    void load(projectId);
  }, [projectId]);

  const model = useMemo(
    () => (source
      ? buildIdKit({
        elements,
        workItems: source.workItems,
        acts: source.acts,
        batches: source.batches,
        batchScanOwnerIds: source.batchScanOwnerIds,
        inspections: source.inspections,
        geodeticPoints: source.geodetic,
        pourLogs: source.pours,
        weldingLogs: source.welding,
        kokkList: source.kokk,
        testReports: source.tests,
        notices: source.notices,
        installLogs: source.installs,
      })
      : null),
    [source, elements],
  );

  // Акт приёма-передачи использует ту же опись, что и экран «Светофор ИД и АООК».
  const transferReport = useMemo(() => {
    if (!source || !projectId) return null;
    const synthetic: FieldAttachment[] = source.batchScanOwnerIds.map(ownerId => ({
      id: `scan:${ownerId}`,
      projectId,
      ownerKind: 'batch',
      ownerId,
      fileName: '',
      mimeType: '',
      sizeBytes: 0,
      sha256: '',
      dataBase64: '',
      createdAt: '',
    }));
    return buildIdCompletenessReport({
      acts: source.acts,
      workItems: source.workItems,
      batches: source.batches,
      attachments: synthetic,
      inspections: source.inspections,
      geodeticPoints: source.geodetic,
      pourLogs: source.pours,
      weldingLogs: source.welding,
    });
  }, [source, projectId]);

  const categoryCounts = useMemo(
    () => (model ? countIdKitDocumentsByCategory(model.documents) : null),
    [model],
  );

  const visibleDocuments = useMemo(() => {
    if (!model) return [];
    return categoryFilter === 'all'
      ? model.documents
      : model.documents.filter(doc => doc.categoryId === categoryFilter);
  }, [model, categoryFilter]);

  const goTo = (screen: IdKitScreen, focus?: { kind?: ProjectSearchKind; id?: string; elementId?: string | null }) => {
    if (focus?.kind && focus.id) {
      requestRecordFocus({
        kind: focus.kind,
        id: focus.id,
        projectId,
        elementId: focus.elementId ?? null,
      });
    }
    nav.go('documents', screen);
  };

  const safeProject = projectName.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'project';

  const exportDocx = async () => {
    if (!model) return;
    setBusy(true);
    try {
      const blob = buildIdKitDocx(projectName, model, participants);
      await deliverExportFile(blob, `Комплект-ИД-${safeProject}.docx`, false, 'Сводка комплекта ИД');
      onNotify('Сводка комплекта ИД (Word .docx) выгружена.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить сводку комплекта ИД.');
    } finally {
      setBusy(false);
    }
  };

  const exportXlsx = async () => {
    if (!model) return;
    setBusy(true);
    try {
      const blob = buildIdKitXlsx(projectName, model);
      await deliverExportFile(blob, `Комплект-ИД-${safeProject}.xlsx`, false, 'Реестр комплекта ИД');
      onNotify('Реестр комплекта ИД (Excel .xlsx) выгружен.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить реестр комплекта ИД.');
    } finally {
      setBusy(false);
    }
  };

  const printPdf = () => {
    if (!model) return;
    const ok = printHtmlDocument(buildIdKitPrintHtml(projectName, model, participants));
    if (!ok) onNotify('Не удалось открыть печать сводки комплекта ИД в этом браузере.');
  };

  const exportZip = async () => {
    if (!model || !source) return;
    setBusy(true);
    try {
      const attachments = await ptoRepository.listAttachments(projectId);
      const blob = await buildIdKitZip({
        projectName,
        objectName: objectName || participants?.objectFullName,
        participants,
        elements,
        workItems: source.workItems,
        acts: source.acts,
        batches: source.batches,
        attachments,
        inspections: source.inspections,
        geodeticPoints: source.geodetic,
        pourLogs: source.pours,
        weldingLogs: source.welding,
        kokkList: source.kokk,
        testReports: source.tests,
        notices: source.notices,
        installLogs: source.installs,
        docTemplate: resolveCustomerDocTemplate(participants),
      });
      await deliverExportFile(blob, `Комплект-ИД-${safeProject}.zip`, false, 'Архив комплекта ИД');
      markIdKitAssembled(projectId);
      onNotify('Полный ZIP-том комплекта ИД собран и выгружен.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось собрать ZIP-том комплекта ИД.');
    } finally {
      setBusy(false);
    }
  };

  if (!projectId) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЕДИНЫЙ КОМПЛЕКТ ИД</span>
            <h3>Комплект ИД по объекту</h3>
          </div>
          <FolderArchive size={18} />
        </div>
        <p className="muted-copy">
          Создайте проект и добавьте акты, партии материалов, протоколы и журналы — комплект ИД соберётся автоматически.
        </p>
      </section>
    );
  }

  if (loadError) {
    return (
      <div className="info-banner">
        <b>Не удалось загрузить комплект ИД.</b> {loadError}
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button type="button" className="secondary-button" onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Повторить
          </button>
        </div>
      </div>
    );
  }

  if (!model) {
    if (loading) return <p className="muted-copy">Загрузка комплекта ИД…</p>;
    return (
      <NextStepHint
        title="Данных комплекта ИД пока нет"
        actionLabel="Открыть ВОР"
        onAction={() => nav.go('documents', 'vor')}
      >
        Добавьте позиции ВОР и оформите первый акт АОСР — комплект ИД по объекту соберётся автоматически.
      </NextStepHint>
    );
  }

  const s = model.summary;
  const shownBlockers = showAllBlockers ? model.blockers : model.blockers.slice(0, 8);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* 1. СВОДКА КОМПЛЕКТА */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЕДИНЫЙ КОМПЛЕКТ ИД · ГОСТ Р 70108-2025</span>
            <h3>Готовность комплекта к сдаче — {s.readinessPercent}%</h3>
            <p className="muted-copy">
              {s.statusLabel}. Экран собирает акты, паспорта, протоколы, КОКК, геодезию, журналы и извещения в один том
              и показывает, что мешает сдаче.
            </p>
          </div>
          <FolderArchive size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card">
            <span>Готовность комплекта</span>
            <b>{s.readinessPercent}%</b>
            <small>{s.statusLabel}</small>
          </div>
          <div className="metric-card">
            <span>Документов в томе ИД</span>
            <b>{s.documentsCount}</b>
            <small>~{s.pagesEstimate} листов</small>
          </div>
          <div className="metric-card">
            <span>Что мешает сдаче</span>
            <b>{model.blockers.length}</b>
            <small>Критичных: {s.blockersCritical} · предупреждений: {s.blockersWarning}</small>
          </div>
          <div className="metric-card">
            <span>Элементов готово</span>
            <b>{s.elementsReady} из {s.elementsTotal}</b>
            <small>Заблокировано замечаниями: {s.elementsBlocked}</small>
          </div>
        </div>

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" disabled={busy} onClick={() => void exportDocx()}>
            <FileText size={15} /> Сводка Word
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={() => void exportXlsx()}>
            <FileSpreadsheet size={15} /> Сводка Excel
          </button>
          <button type="button" className="secondary-button" disabled={busy} onClick={printPdf}>
            <Printer size={15} /> PDF
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={busy || s.documentsCount === 0}
            onClick={() => void exportZip()}
          >
            <FileArchive size={15} /> {busy ? 'Сборка…' : 'Собрать ZIP-том ИД'}
          </button>
          <button type="button" className="secondary-button" disabled={loading || busy} onClick={() => void load(projectId)}>
            <RefreshCw size={15} /> Обновить
          </button>
        </div>
      </section>

      {/* 2. ЧТО МЕШАЕТ СДАЧЕ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЧТО МЕШАЕТ СДАЧЕ</span>
            <h3>Блокеры комплекта — {model.blockers.length}</h3>
          </div>
          <AlertTriangle size={18} />
        </div>
        {model.blockers.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Блокеров нет — комплект можно передавать заказчику.
          </p>
        ) : (
          <div className="geometry-list" style={{ marginTop: 8 }}>
            {shownBlockers.map(blocker => (
              <button
                key={blocker.id}
                type="button"
                className="kit-blocker"
                onClick={() => goTo(
                  blocker.screen,
                  blocker.focusKind && blocker.focusId
                    ? { kind: blocker.focusKind, id: blocker.focusId, elementId: blocker.elementId }
                    : undefined,
                )}
              >
                <span className={`status-pill ${blocker.severity === 'critical' ? 'danger' : 'warning'}`}>
                  {ID_KIT_SEVERITY_LABELS[blocker.severity]}
                </span>
                <b>{blocker.title}</b>
                <small>{blocker.detail}</small>
                <span className="kit-blocker-jump">Открыть запись →</span>
              </button>
            ))}
          </div>
        )}
        {model.blockers.length > 8 && (
          <div className="section-actions" style={{ marginTop: 10 }}>
            <button type="button" className="secondary-button compact-button" onClick={() => setShowAllBlockers(value => !value)}>
              {showAllBlockers ? 'Свернуть список' : `Показать все (${model.blockers.length})`}
            </button>
          </div>
        )}
      </section>

      {/* 3. ТРЕБОВАНИЯ К КОМПЛЕКТУ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ТРЕБОВАНИЯ К КОМПЛЕКТУ</span>
            <h3>Выполнено требований — {s.requirementsDone} из {s.requirementsTotal}</h3>
          </div>
          <CheckCircle2 size={18} />
        </div>
        <div className="geometry-list" style={{ marginTop: 8 }}>
          {model.requirements.map(req => (
            <button key={req.id} type="button" className="kit-requirement" onClick={() => goTo(req.screen)}>
              <div className="kit-requirement-head">
                <b>{req.title}</b>
                <span className={`status-pill ${req.done ? 'verified' : req.ratio >= 0.6 ? 'warning' : 'danger'}`}>
                  {req.done ? 'Выполнено' : `${req.doneCount} из ${req.totalCount}`}
                </span>
              </div>
              <div className="kit-progress">
                <span style={{ width: `${Math.round(Math.min(1, Math.max(0, req.ratio)) * 100)}%` }} />
              </div>
              <small>{req.description}</small>
            </button>
          ))}
        </div>
      </section>

      {/* 4. МАТРИЦА ПО ЭЛЕМЕНТАМ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">МАТРИЦА КОМПЛЕКТНОСТИ ПО ЭЛЕМЕНТАМ</span>
            <h3>Готовность конструкций — {s.elementsReady} из {s.elementsTotal}</h3>
          </div>
        </div>
        {model.elements.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Добавьте конструктивные элементы в разделе «Проекты и объекты» — матрица покажет готовность каждой колонны,
            плиты или перекрытия.
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Элемент</th>
                  <th>АОСР</th>
                  <th>КОКК</th>
                  <th>ЖБР / ВИК</th>
                  <th>Геод.</th>
                  <th>Испыт.</th>
                  <th>Замеч.</th>
                  <th>Итог</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {model.elements.map(row => (
                  <tr key={row.elementId}>
                    <td><b>{row.elementCode}</b> · {row.elementName}</td>
                    <td>{row.hasAosrAllSigned ? '✓' : `— (${row.aosrCount})`}</td>
                    <td>{row.hasKokkPassed ? '✓' : '—'}</td>
                    <td>{row.hasPourOrWeldingDone ? '✓' : '—'}</td>
                    <td>{row.hasGeodeticDone ? '✓' : '—'}</td>
                    <td>{row.testsCount > 0 ? row.testsCount : '—'}</td>
                    <td style={{ color: row.openDefectsCount > 0 ? '#f87171' : '#4ade80' }}>
                      {row.openDefectsCount > 0 ? `✕ (${row.openDefectsCount})` : '0'}
                    </td>
                    <td>
                      <span className={`status-pill ${row.status === 'ready' ? 'verified' : row.status === 'blocked' ? 'danger' : 'warning'}`}>
                        {row.status === 'ready' ? '✓ 100%' : row.status === 'blocked' ? `✕ ${row.readinessPct}%` : `• ${row.readinessPct}%`}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => goTo('passport', { kind: 'element', id: row.elementId, elementId: row.elementId })}
                      >
                        <FileText size={13} /> Паспорт
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 5. РЕЕСТР ДОКУМЕНТОВ */}
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">РЕЕСТР ДОКУМЕНТОВ КОМПЛЕКТА</span>
            <h3>Документы тома ИД — {visibleDocuments.length}</h3>
          </div>
          <select
            aria-label="Фильтр по разделу комплекта"
            value={categoryFilter}
            onChange={event => setCategoryFilter(event.target.value as IdKitCategoryId | 'all')}
            style={{ minHeight: 38, padding: '4px 10px', borderRadius: 8 }}
          >
            <option value="all">Все разделы ({model.documents.length})</option>
            {ID_KIT_CATEGORY_ORDER.filter(cat => (categoryCounts?.[cat] ?? 0) > 0).map(cat => (
              <option key={cat} value={cat}>
                {ID_KIT_CATEGORY_LABELS[cat]} ({categoryCounts?.[cat] ?? 0})
              </option>
            ))}
          </select>
        </div>
        {visibleDocuments.length === 0 ? (
          <p className="muted-copy" style={{ marginTop: 8 }}>
            {model.documents.length === 0
              ? 'По объекту пока нет документов ИД. Добавьте акты АОСР, партии материалов, протоколы испытаний и журналы.'
              : 'В выбранном разделе документов нет.'}
          </p>
        ) : (
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Раздел</th>
                  <th>Номер и дата</th>
                  <th>Документ</th>
                  <th>Статус</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {visibleDocuments.map(doc => (
                  <tr key={doc.key} data-record-id={doc.recordId}>
                    <td>{ID_KIT_CATEGORY_LABELS[doc.categoryId]}</td>
                    <td>{doc.number}</td>
                    <td>
                      <b>{doc.title}</b>
                      <small className="muted-copy"> {doc.format} · ~{doc.pagesEstimate} л.</small>
                    </td>
                    <td>
                      <span className={`status-pill ${TONE_PILL[doc.statusTone]}`}>{doc.statusLabel}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => goTo(doc.screen, { kind: doc.kind, id: doc.recordId, elementId: doc.elementId })}
                      >
                        Открыть
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 6. ПЕРЕДАЧА ЗАКАЗЧИКУ */}
      {transferReport && (
        <IdTransferPanel
          projectId={projectId}
          projectName={projectName}
          report={transferReport}
          participants={participants}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
