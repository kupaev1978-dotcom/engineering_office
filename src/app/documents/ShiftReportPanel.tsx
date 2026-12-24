import { useEffect, useMemo, useState } from 'react';
import { Calendar, FileText, Printer, Save, Trash2 } from 'lucide-react';
import type { Project } from '../../core/projects/model';
import type { FieldInspectionRecord, WeldingLogEntry, WorkVolumeItem } from '../../core/pto/model';
import type { ConcretePourLog } from '../../core/pto/concreteMaturity';
import type { WorkAcceptanceEntry } from '../../core/pto/workLogs';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { ConstructionNoticeRecord } from '../../core/pto/notices';
import type { TestReportRecord } from '../../core/pto/testReports';
import type { InstallLogEntry } from '../../core/pto/installLog';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import { resolveCustomerDocTemplate } from '../../core/pto/docTemplates';
import type { PprDocumentRecord } from '../../core/pto/ppr';
import type { ProjectSearchKind } from '../../core/search/projectSearch';
import {
  buildShiftReport,
  buildShiftReportDocx,
  buildShiftReportPrintHtml,
  createShiftReportDocument,
  type ShiftReportData,
  type ShiftReportItem,
} from '../../core/pto/shiftReport';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';
import { useAppNav } from '../navigation/AppNav';
import { requestRecordFocus } from '../navigation/recordFocus';

interface ShiftSourceData {
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  pourLogs: ConcretePourLog[];
  inspections: FieldInspectionRecord[];
  testReports: TestReportRecord[];
  geodeticPoints: GeodeticMeasurement[];
  notices: ConstructionNoticeRecord[];
  weldingLogs: WeldingLogEntry[];
  installLogs: InstallLogEntry[];
}

const FOCUS_SCREENS: Partial<Record<ProjectSearchKind, string>> = {
  workItem: 'vor',
  pourLog: 'curing',
  inspection: 'journal',
  testReport: 'tests',
  geodetic: 'geodetic',
  notice: 'notices',
  welding: 'welding',
  install: 'install',
};

const fmt = (value: number, digits = 1): string => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

const todayIso = (): string => new Date().toISOString().slice(0, 10);

/** Экран «Отчёт за смену»: сводка за день, итоги, подписи и экспорт в Word/PDF. */
export function ShiftReportPanel({
  projectId,
  projectName,
  projects,
  objectName,
  objectAddress,
  participants,
  onSelectProject,
  onNotify,
}: {
  projectId: string;
  projectName: string;
  projects: Project[];
  objectName?: string;
  objectAddress?: string;
  participants: ProjectParticipantsTemplate | null;
  onSelectProject: (id: string) => void;
  onNotify: (message: string) => void;
}) {
  const nav = useAppNav();
  const [date, setDate] = useState<string>(todayIso);
  const [data, setData] = useState<ShiftSourceData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [savedDocs, setSavedDocs] = useState<PprDocumentRecord[]>([]);
  const [savedId, setSavedId] = useState('');
  const [foremanName, setForemanName] = useState(participants?.repContractor ?? '');
  const [supervisorName, setSupervisorName] = useState(participants?.repContractorQuality || participants?.repDeveloper || '');
  const [busy, setBusy] = useState(false);

  const loadSavedDocs = async (targetProjectId: string) => {
    if (!targetProjectId) { setSavedDocs([]); return; }
    const docs = await ptoRepository.listPprDocs(targetProjectId);
    setSavedDocs(
      docs
        .filter(doc => doc.kind === 'shift-report' && doc.shiftReport)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    );
  };

  const refresh = async (targetProjectId = projectId) => {
    if (!targetProjectId) {
      setData(null);
      setSavedDocs([]);
      setLoadError('');
      setLoading(false);
      return;
    }
    setLoading(true);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const [
          workItems,
          acceptances,
          pourLogs,
          inspections,
          testReports,
          geodeticPoints,
          notices,
          weldingLogs,
          installLogs,
          pprDocs,
        ] = await Promise.all([
          ptoRepository.listWorkItems(targetProjectId),
          ptoRepository.listAcceptances(targetProjectId),
          ptoRepository.listPourLogs(targetProjectId),
          ptoRepository.listInspections(targetProjectId),
          ptoRepository.listTestReports(targetProjectId),
          ptoRepository.listGeodetic(targetProjectId),
          ptoRepository.listNotices(targetProjectId),
          ptoRepository.listWeldingLogs(targetProjectId),
          ptoRepository.listInstallLogs(targetProjectId),
          ptoRepository.listPprDocs(targetProjectId),
        ]);
        setData({
          workItems,
          acceptances,
          pourLogs,
          inspections,
          testReports,
          geodeticPoints,
          notices,
          weldingLogs,
          installLogs,
        });
        setSavedDocs(
          pprDocs
            .filter(doc => doc.kind === 'shift-report' && doc.shiftReport)
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        );
        setLoadError('');
        setLoading(false);
        return;
      } catch (error) {
        if (attempt === 0) {
          await new Promise(resolve => window.setTimeout(resolve, 250));
          continue;
        }
        setLoadError(error instanceof Error ? error.message : 'Не удалось загрузить данные за смену.');
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    setSavedId('');
    setDate(todayIso());
    void refresh(projectId);
  }, [projectId]);

  useEffect(() => {
    setForemanName(participants?.repContractor ?? '');
    setSupervisorName(participants?.repContractorQuality || participants?.repDeveloper || '');
  }, [projectId, participants?.repContractor, participants?.repContractorQuality, participants?.repDeveloper]);

  const currentReport = useMemo<ShiftReportData | null>(() => {
    if (!projectId || !data) return null;
    const project = projects.find(item => item.id === projectId);
    return buildShiftReport({
      projectId,
      projectName: project?.name || projectName,
      objectName,
      objectAddress,
      date,
      workItems: data.workItems,
      acceptances: data.acceptances,
      pourLogs: data.pourLogs,
      inspections: data.inspections,
      testReports: data.testReports,
      geodeticPoints: data.geodeticPoints,
      notices: data.notices,
      weldingLogs: data.weldingLogs,
      installLogs: data.installLogs,
      foremanName,
      supervisorName,
      participants,
    });
  }, [
    projectId,
    projects,
    projectName,
    objectName,
    objectAddress,
    date,
    data,
    foremanName,
    supervisorName,
    participants,
  ]);

  const selectedSaved = savedId ? savedDocs.find(doc => doc.id === savedId) ?? null : null;
  const displayedReport = selectedSaved?.shiftReport?.report ?? currentReport;
  const viewingSaved = Boolean(selectedSaved?.shiftReport);

  const chooseSaved = (id: string) => {
    if (!id) { setSavedId(''); return; }
    const doc = savedDocs.find(item => item.id === id);
    const snapshot = doc?.shiftReport;
    if (!snapshot) return;
    setSavedId(id);
    setDate(snapshot.date);
    setForemanName(snapshot.report.foremanName);
    setSupervisorName(snapshot.report.supervisorName);
  };

  const saveToDocuments = async () => {
    if (!currentReport) { onNotify('Сначала выберите проект и дату смены.'); return; }
    setBusy(true);
    try {
      const existing = savedDocs.find(
        doc => doc.shiftReport?.projectId === currentReport.projectId && doc.shiftReport?.date === currentReport.date,
      ) ?? null;
      const doc = createShiftReportDocument({ report: currentReport, existing });
      await ptoRepository.savePprDoc(doc);
      await loadSavedDocs(projectId);
      setSavedId('');
      onNotify(`Отчёт за смену сохранён в документы (ревизия ${doc.revision}).`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить отчёт за смену.');
    } finally {
      setBusy(false);
    }
  };

  const deleteSaved = async () => {
    if (!selectedSaved) return;
    if (!window.confirm(`Удалить сохранённый отчёт за смену от ${selectedSaved.shiftReport?.date ?? ''}?`)) return;
    setBusy(true);
    try {
      await ptoRepository.deletePprDoc(selectedSaved.id);
      setSavedId('');
      await loadSavedDocs(projectId);
      onNotify('Сохранённый отчёт за смену удалён из документов.');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось удалить сохранённый отчёт.');
    } finally {
      setBusy(false);
    }
  };

  const exportDocx = async () => {
    if (!displayedReport) return;
    setBusy(true);
    try {
      const blob = buildShiftReportDocx(displayedReport, resolveCustomerDocTemplate(participants));
      const safeName = (displayedReport.objectName || displayedReport.projectName || 'объект')
        .replace(/[^\p{L}\p{N}.-]+/gu, '_')
        .slice(0, 40);
      await deliverExportFile(
        blob,
        `Отчёт-за-смену_${displayedReport.date}_${safeName}.docx`,
        false,
        `Отчёт за смену ${displayedReport.date}`,
      );
      onNotify('Отчёт за смену выгружен в Word (.docx).');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить отчёт в Word.');
    } finally {
      setBusy(false);
    }
  };

  const printPdf = () => {
    if (!displayedReport) return;
    if (!printHtmlDocument(buildShiftReportPrintHtml(displayedReport, resolveCustomerDocTemplate(participants)))) {
      onNotify('Не удалось открыть печать отчёта за смену в этом браузере.');
    }
  };

  const openItem = (item: ShiftReportItem) => {
    if (!item.focus || !projectId) return;
    const screen = FOCUS_SCREENS[item.focus.kind];
    if (!screen) return;
    requestRecordFocus({ kind: item.focus.kind, id: item.focus.id, projectId });
    nav.go('documents', screen);
  };

  if (projects.length === 0) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ОТЧЁТ ПРОРАБА ЗА СМЕНУ</span><h3>Сводка за день</h3></div><Calendar size={19} /></div>
        <p className="muted-copy" style={{ marginTop: 10 }}>
          Сначала создайте проект в разделе «Проекты и объекты» — отчёт соберётся из ВОР, приёмок КС-6а, заливок,
          замечаний, протоколов, геодезии, извещений и журналов сварки и монтажа.
        </p>
      </section>
    );
  }

  if (loadError && !data) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ОТЧЁТ ПРОРАБА ЗА СМЕНУ</span><h3>Не удалось загрузить данные</h3></div><Calendar size={19} /></div>
        <p className="muted-copy" style={{ marginTop: 10 }}>{loadError}</p>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" onClick={() => void refresh()}>Повторить</button>
        </div>
      </section>
    );
  }

  if (loading && !data) {
    return <div className="surface-card storage-loading">Загружаем данные за смену…</div>;
  }

  if (!currentReport || !displayedReport) return null;

  const summary = displayedReport.summary;

  return (
    <div>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОТЧЁТ ПРОРАБА ЗА СМЕНУ</span>
            <h3>Сводка за день: работы, документы и контроль</h3>
            <p className="muted-copy">
              Выберите дату и объект — отчёт соберёт выполненные работы, приёмки КС-6а, заливки и прогрев, замечания,
              протоколы испытаний, геодезию, извещения и журналы сварки и монтажа. Пустые разделы помечаются «нет записей».
            </p>
          </div>
          <Calendar size={19} />
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <label>Дата смены
            <input
              type="date"
              value={date}
              onChange={event => { setDate(event.target.value); setSavedId(''); }}
            />
          </label>
          <label>Объект
            <select
              value={projectId}
              onChange={event => { onSelectProject(event.target.value); setSavedId(''); }}
            >
              {projects.map(project => (
                <option key={project.id} value={project.id}>{project.code} · {project.name}</option>
              ))}
            </select>
          </label>
          <label>Сохранённые отчёты в документах
            <select value={savedId} onChange={event => chooseSaved(event.target.value)}>
              <option value="">Текущие данные за дату</option>
              {savedDocs.map(doc => (
                <option key={doc.id} value={doc.id}>
                  {doc.shiftReport?.date} · р{doc.revision} · {doc.shiftReport?.report.objectName || doc.title}
                </option>
              ))}
            </select>
          </label>
          <div className="form-wide section-actions" style={{ alignItems: 'end' }}>
            <button
              type="button"
              className="secondary-button"
              onClick={() => { setDate(todayIso()); setSavedId(''); }}
            >
              <Calendar size={15} /> Сегодня
            </button>
            <button type="button" className="primary-button" disabled={busy || viewingSaved} onClick={() => void saveToDocuments()}>
              <Save size={15} /> {busy ? 'Сохранение…' : 'Сохранить в документы'}
            </button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => void exportDocx()}>
              <FileText size={15} /> Word (.docx)
            </button>
            <button type="button" className="secondary-button" disabled={busy} onClick={printPdf}>
              <Printer size={15} /> PDF / Печать
            </button>
            {selectedSaved && (
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void deleteSaved()}>
                <Trash2 size={15} /> Удалить сохранённый
              </button>
            )}
          </div>
        </div>

        {viewingSaved && selectedSaved && (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Показан сохранённый отчёт за {selectedSaved.shiftReport?.date} (ревизия {selectedSaved.revision}).</b>{' '}
            Он снят на {new Date(selectedSaved.updatedAt).toLocaleString('ru-RU')}. Чтобы собрать отчёт заново по текущим
            данным, выберите в списке «Текущие данные за дату».
          </div>
        )}
      </section>

      <div className="metric-grid" style={{ marginBottom: 16 }}>
        <div className="metric-card">
          <span>Выполнено работ</span>
          <b>{summary.worksDoneToday}</b>
          <small>Позиций ВОР с фактом: {summary.worksTotalWithProgress} · выполнение {fmt(summary.workProgressPercent)}%</small>
        </div>
        <div className="metric-card">
          <span>Приёмок КС-6а</span>
          <b>{summary.acceptancesToday}</b>
          <small>Нарастающим итогом: {summary.acceptancesTotal}</small>
        </div>
        <div className="metric-card">
          <span>Замечания: открыто / закрыто за смену</span>
          <b>{summary.defectsOpen} / {summary.defectsClosedToday}</b>
          <small>Выдано за смену: {summary.defectsIssuedToday} · просрочено: {summary.defectsOverdue}</small>
        </div>
        <div className="metric-card">
          <span>Заливок бетона</span>
          <b>{summary.poursToday}</b>
          <small>{fmt(summary.pourVolumeTodayM3)} м³ за смену · всего {fmt(summary.pourVolumeTotalM3)} м³</small>
        </div>
      </div>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ИТОГИ ДНЯ · {displayedReport.date}</span>
            <h3>За смену и нарастающим итогом</h3>
          </div>
          <FileText size={19} />
        </div>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead><tr><th>Вид записей</th><th>За смену</th><th>Нарастающим итогом</th></tr></thead>
            <tbody>
              {displayedReport.summaryRows.map(row => (
                <tr key={row.label}>
                  <td><b>{row.label}</b></td>
                  <td>{row.day}</td>
                  <td>{row.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {displayedReport.sections.map(section => (
        <section className="surface-card settings-section" key={section.id}>
          <div className="card-title">
            <div>
              <span className="kicker">РАЗДЕЛ ОТЧЁТА</span>
              <h3>{section.title}</h3>
              <p className="muted-copy">{section.dayLabel} · {section.totalLabel}</p>
            </div>
          </div>
          {section.items.length === 0 ? (
            <p className="muted-copy" style={{ marginTop: 10 }}>{section.emptyText}</p>
          ) : (
            <div className="geometry-list" style={{ marginTop: 10 }}>
              {section.items.map(item => (
                item.focus ? (
                  <button
                    key={item.id}
                    type="button"
                    className="geometry-item shift-report-item"
                    onClick={() => openItem(item)}
                  >
                    <b>{item.title}</b>
                    <small>{item.detail}</small>
                    <span className="shift-report-jump">Открыть запись →</span>
                  </button>
                ) : (
                  <div key={item.id} className="geometry-item shift-report-item">
                    <b>{item.title}</b>
                    <small>{item.detail}</small>
                  </div>
                )
              ))}
            </div>
          )}
        </section>
      ))}

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПОДПИСИ СМЕНЫ</span>
            <h3>Прораб и стройконтроль</h3>
            <p className="muted-copy">Имена попадут в Word и печатную форму PDF; строки подписи и даты остаются для подписания.</p>
          </div>
        </div>
        <div className="form-grid" style={{ marginTop: 12 }}>
          <label>Производитель работ (прораб)
            <input
              value={viewingSaved ? displayedReport.foremanName : foremanName}
              readOnly={viewingSaved}
              onChange={event => setForemanName(event.target.value)}
              placeholder="Фамилия И.О."
            />
          </label>
          <label>Стройконтроль
            <input
              value={viewingSaved ? displayedReport.supervisorName : supervisorName}
              readOnly={viewingSaved}
              onChange={event => setSupervisorName(event.target.value)}
              placeholder="Фамилия И.О."
            />
          </label>
        </div>
        <div className="shift-signature-lines">
          <div>
            <b>Производитель работ (прораб)</b>
            <span>{displayedReport.foremanName || '________________'}</span>
            <small>подпись · дата {displayedReport.date}</small>
          </div>
          <div>
            <b>Стройконтроль</b>
            <span>{displayedReport.supervisorName || '________________'}</span>
            <small>подпись · дата {displayedReport.date}</small>
          </div>
        </div>
      </section>
    </div>
  );
}
