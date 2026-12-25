import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import type { ExecutiveActRecord, ProjectParticipantsTemplate } from '../../core/pto/acts';
import {
  REGISTRY_KINDS,
  REGISTRY_LABELS,
  REGISTRY_SPECS,
  build1CExchangeXlsx,
  buildAllImportTemplatesXlsx,
  buildAllRegistriesXlsx,
  buildImportTemplateXlsx,
  buildKs2For1CCsv,
  buildKs2For1CXlsx,
  buildKs3For1CCsv,
  buildKs3For1CXlsx,
  buildM29For1CCsv,
  buildM29For1CXlsx,
  buildRegistryXlsx,
  importRegistryRecords,
  parseRegistryWorkbook,
  registryCount,
  type OneCExportArgs,
  type RegistryExportData,
  type RegistryKind,
} from '../../core/pto/excelBridge';
import { buildKsRowsFromAcceptances } from '../../core/pto/formsKsAndSchedule';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type {
  FieldInspectionRecord,
  WorkScheduleTask,
  WorkVolumeItem,
} from '../../core/pto/model';
import type { TestReportRecord } from '../../core/pto/testReports';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import { readXlsxWorkbook } from '../../core/pto/xlsxReader';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';

const safeName = (text: string): string => {
  const cleaned = text.replace(/[^\p{L}\p{N}-]+/gu, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'project';
}

/** Экран «Excel-мост и обмен с 1С»: шаблоны массового импорта, выгрузка всех реестров и формы КС-2/КС-3/М-29 для 1С. */
export function ExcelBridgePanel({
  projectId,
  projectName,
  objectName,
  participants,
  onNotify,
  onChanged,
}: {
  projectId: string;
  projectName: string;
  objectName?: string;
  participants: ProjectParticipantsTemplate | null;
  onNotify: (message: string) => void;
  onChanged?: () => Promise<void> | void;
}) {
  const [workItems, setWorkItems] = useState<WorkVolumeItem[]>([]);
  const [acceptances, setAcceptances] = useState<WorkAcceptanceEntry[]>([]);
  const [schedule, setSchedule] = useState<WorkScheduleTask[]>([]);
  const [acts, setActs] = useState<ExecutiveActRecord[]>([]);
  const [batches, setBatches] = useState<MaterialBatchRecord[]>([]);
  const [geodetic, setGeodetic] = useState<GeodeticMeasurement[]>([]);
  const [inspections, setInspections] = useState<FieldInspectionRecord[]>([]);
  const [testReports, setTestReports] = useState<TestReportRecord[]>([]);
  const [importKind, setImportKind] = useState<RegistryKind>('vor');
  const [importing, setImporting] = useState(false);
  const [importReport, setImportReport] = useState<{
    kind: RegistryKind;
    added: number;
    errors: string[];
    sheetName: string;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [docNumber, setDocNumber] = useState('1');
  const [docDate, setDocDate] = useState(today);
  const [periodFrom, setPeriodFrom] = useState(`${today.slice(0, 8)}01`);
  const [periodTo, setPeriodTo] = useState(today);

  const loadAll = async (): Promise<void> => {
    if (!projectId) {
      setWorkItems([]);
      setAcceptances([]);
      setSchedule([]);
      setActs([]);
      setBatches([]);
      setGeodetic([]);
      setInspections([]);
      setTestReports([]);
      return;
    }
    const [wi, acc, sch, actRows, batchRows, geoRows, insRows, testRows] = await Promise.all([
      ptoRepository.listWorkItems(projectId),
      ptoRepository.listAcceptances(projectId),
      ptoRepository.listSchedule(projectId),
      ptoRepository.listActs(projectId),
      ptoRepository.listBatches(projectId),
      ptoRepository.listGeodetic(projectId),
      ptoRepository.listInspections(projectId),
      ptoRepository.listTestReports(projectId),
    ]);
    setWorkItems(wi);
    setAcceptances(acc);
    setSchedule(sch);
    setActs(actRows);
    setBatches(batchRows);
    setGeodetic(geoRows);
    setInspections(insRows);
    setTestReports(testRows);
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!projectId) {
        if (active) {
          setWorkItems([]);
          setAcceptances([]);
          setSchedule([]);
          setActs([]);
          setBatches([]);
          setGeodetic([]);
          setInspections([]);
          setTestReports([]);
        }
        return;
      }
      try {
        if (!active) return;
        await loadAll();
      } catch {
        if (active) onNotify('Не удалось загрузить реестры проекта для Excel-моста.');
      }
    })();
    return () => { active = false; };
  }, [projectId]);

  const exportData: RegistryExportData = useMemo(() => ({
    projectName,
    workItems,
    schedule,
    acts,
    batches,
    geodetic,
    inspections,
    testReports,
  }), [projectName, workItems, schedule, acts, batches, geodetic, inspections, testReports]);

  const ksRowCount = useMemo(
    () => buildKsRowsFromAcceptances(workItems, acceptances, periodFrom || undefined, periodTo || undefined).length,
    [workItems, acceptances, periodFrom, periodTo],
  );

  const oneCArgs: OneCExportArgs = useMemo(() => ({
    projectName,
    participants,
    workItems,
    acceptances,
    batches,
    actNumber: docNumber.trim() || '1',
    actDate: docDate,
    periodFrom,
    periodTo,
  }), [projectName, participants, workItems, acceptances, batches, docNumber, docDate, periodFrom, periodTo]);

  const download = async (blob: Blob, fileName: string, title: string): Promise<void> => {
    try {
      const outcome = await deliverExportFile(blob, fileName, false, title);
      if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
      else if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить файл.');
    }
  };

  const importFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    if (!projectId) {
      onNotify('Для импорта выберите проект.');
      return;
    }
    setImporting(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sheets = await readXlsxWorkbook(bytes);
      const { result, sheetName } = parseRegistryWorkbook(importKind, sheets);
      const outcome = importRegistryRecords(importKind, result.rows, {
        projectId,
        projectName,
        objectName,
        participants,
        workItems,
        now: new Date().toISOString(),
      });
      const errors = [...result.errors, ...outcome.errors];
      if (outcome.records.length > 0) {
        switch (importKind) {
          case 'vor':
            await ptoRepository.bulkSaveWorkItems(outcome.records as WorkVolumeItem[]);
            break;
          case 'schedule':
            for (const record of outcome.records) await ptoRepository.saveSchedule(record as WorkScheduleTask);
            break;
          case 'acts':
            for (const record of outcome.records) await ptoRepository.saveAct(record as ExecutiveActRecord);
            break;
          case 'batches':
            for (const record of outcome.records) await ptoRepository.saveBatch(record as MaterialBatchRecord);
            break;
          case 'geodetic':
            for (const record of outcome.records) await ptoRepository.saveGeodetic(record as GeodeticMeasurement);
            break;
          case 'inspections':
            for (const record of outcome.records) await ptoRepository.saveInspection(record as FieldInspectionRecord);
            break;
          case 'test-reports':
            for (const record of outcome.records) await ptoRepository.saveTestReport(record as TestReportRecord);
            break;
        }
        await loadAll();
        await onChanged?.();
      }
      setImportReport({ kind: importKind, added: outcome.records.length, errors, sheetName });
      if (outcome.records.length > 0) {
        onNotify(`Импортировано в реестр «${REGISTRY_LABELS[importKind]}»: ${outcome.records.length} записей${errors.length > 0 ? `, замечаний: ${errors.length}` : ''}.`);
      } else {
        onNotify(errors.length > 0
          ? `Записи не импортированы: ${errors[0]}`
          : 'В файле нет строк данных для импорта.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось прочитать файл Excel.';
      setImportReport({ kind: importKind, added: 0, errors: [message], sheetName: '' });
      onNotify(message);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const allRegistriesCount = REGISTRY_KINDS.reduce((sum, kind) => sum + registryCount(kind, exportData), 0);

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="metric-grid">
        <div className="metric-card">
          <span>Позиций ВОР</span>
          <b>{workItems.length}</b>
          <small>приёмок КС-6а: {acceptances.length}</small>
        </div>
        <div className="metric-card">
          <span>Задач графика</span>
          <b>{schedule.length}</b>
          <small>актов АОСР: {acts.length}</small>
        </div>
        <div className="metric-card">
          <span>Партий входного контроля</span>
          <b>{batches.length}</b>
          <small>точек геодезии: {geodetic.length}</small>
        </div>
        <div className="metric-card">
          <span>Замечаний и протоколов</span>
          <b>{inspections.length + testReports.length}</b>
          <small>замечаний: {inspections.length} · протоколов: {testReports.length}</small>
        </div>
      </div>

      <section className="surface-card settings-section">
        <div className="field-inline-head">
          <div>
            <span className="kicker">ШАБЛОНЫ МАССОВОГО ИМПОРТА EXCEL</span>
            <h3>Шаблоны реестров и загрузка заполненного файла</h3>
          </div>
          <div className="section-actions">
            <button
              type="button"
              className="primary-button"
              onClick={() => void download(buildAllImportTemplatesXlsx(), 'Шаблоны_импорта_ПТО.xlsx', 'Шаблоны импорта реестров ПТО')}
            >
              <FileSpreadsheet size={15} /> Все шаблоны (.xlsx)
            </button>
          </div>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Каждый шаблон содержит лист «Данные» с заголовками колонок и лист «Подсказки» с примером заполнения и правилами.
          Заполните файл в Excel и загрузите его в разделе импорта ниже — корректные строки добавятся в реестр проекта,
          ошибки по строкам покажутся списком.
        </p>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Реестр</th>
                <th>Записей</th>
                <th>Шаблон импорта</th>
                <th>Выгрузка реестра</th>
              </tr>
            </thead>
            <tbody>
              {REGISTRY_KINDS.map(kind => (
                <tr key={kind}>
                  <td><b>{REGISTRY_LABELS[kind]}</b></td>
                  <td>{registryCount(kind, exportData)}</td>
                  <td>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void download(
                        buildImportTemplateXlsx(kind),
                        `Шаблон_${safeName(REGISTRY_LABELS[kind])}.xlsx`,
                        `Шаблон импорта · ${REGISTRY_LABELS[kind]}`,
                      )}
                    >
                      <Download size={14} /> Шаблон .xlsx
                    </button>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={registryCount(kind, exportData) === 0}
                      onClick={() => void download(
                        buildRegistryXlsx(kind, exportData),
                        `Реестр_${safeName(REGISTRY_LABELS[kind])}_${safeName(projectName)}.xlsx`,
                        `Реестр · ${REGISTRY_LABELS[kind]}`,
                      )}
                    >
                      <FileSpreadsheet size={14} /> Реестр .xlsx
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ИМПОРТ ИЗ EXCEL</span>
            <h3>Загрузить заполненный шаблон</h3>
          </div>
          <Upload size={18} />
        </div>
        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label>
            Реестр для импорта
            <select value={importKind} onChange={e => setImportKind(e.target.value as RegistryKind)}>
              {REGISTRY_KINDS.map(kind => (
                <option key={kind} value={kind}>{REGISTRY_LABELS[kind]}</option>
              ))}
            </select>
          </label>
          <label>
            Файл Excel (.xlsx)
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={!projectId || importing}
              onChange={e => void importFile(e.target.files?.[0])}
            />
          </label>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Колонки шаблона «{REGISTRY_LABELS[importKind]}»: {REGISTRY_SPECS[importKind].columns.map(c => c.title).join(', ')}.
        </p>
        {!projectId && (
          <p className="muted-copy" style={{ marginTop: 6 }}>
            Для импорта выберите проект — строки добавляются в реестры проекта. Шаблоны можно скачивать в любом случае.
          </p>
        )}
        {importing && <p className="muted-copy" style={{ marginTop: 8 }}>Чтение файла Excel…</p>}
        {importReport && (
          <div style={{ marginTop: 10 }}>
            <p className="muted-copy">
              {importReport.sheetName ? `Лист «${importReport.sheetName}» · ` : ''}
              Реестр «{REGISTRY_LABELS[importReport.kind]}»: добавлено записей — {importReport.added}.
            </p>
            {importReport.errors.length > 0 && (
              <div className="info-banner" style={{ marginTop: 8 }}>
                <b>Замечания импорта ({importReport.errors.length}):</b>
                <ul style={{ margin: '6px 0 0 18px' }}>
                  {importReport.errors.slice(0, 20).map((message, index) => (
                    <li key={index}>{message}</li>
                  ))}
                </ul>
                {importReport.errors.length > 20 && (
                  <p className="muted-copy">…и ещё {importReport.errors.length - 20}.</p>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="field-inline-head">
          <div>
            <span className="kicker">ВЫГРУЗКА ВСЕХ РЕЕСТРОВ В EXCEL</span>
            <h3>Реестры проекта одной книгой</h3>
          </div>
          <div className="section-actions">
            <button
              type="button"
              className="primary-button"
              disabled={!projectId || allRegistriesCount === 0}
              onClick={() => void download(
                buildAllRegistriesXlsx(exportData),
                `Реестры_${safeName(projectName)}.xlsx`,
                `Реестры ПТО (${projectName})`,
              )}
            >
              <FileSpreadsheet size={15} /> Все реестры (.xlsx)
            </button>
          </div>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Одна книга Excel: лист «Сводка» и листы ВОР, График работ, Акты АОСР, Партии (входной контроль), Геодезия,
          Замечания и Протоколы испытаний. Заголовки колонок совпадают с шаблонами импорта — выгрузку можно
          отредактировать и загрузить обратно через импорт.
        </p>
        <p className="muted-copy" style={{ marginTop: 6 }}>
          Всего записей в реестрах: {allRegistriesCount}. Отдельные реестры выгружаются кнопками в таблице шаблонов выше.
        </p>
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ОБМЕН С 1С · КС-2, КС-3, М-29</span>
            <h3>Выгрузка форм в формате для загрузки в 1С</h3>
          </div>
          <FileSpreadsheet size={18} />
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          Таблицы содержат колонки, пригодные для загрузки в 1С:Бухгалтерия, 1С:УНФ и 1С:ERP через «Загрузку данных из
          табличного документа»: Наименование, ЕдИзм, Количество, Цена, Сумма и итоговые суммы. В файлах .xlsx есть шапка
          документа и лист «Инструкция 1С» с сопоставлением колонок.
        </p>
        <div className="form-grid mobile-single-col" style={{ marginTop: 12 }}>
          <label>
            Номер документа КС-2/КС-3
            <input value={docNumber} onChange={e => setDocNumber(e.target.value)} placeholder="1" />
          </label>
          <label>
            Дата документа
            <input type="date" value={docDate} onChange={e => setDocDate(e.target.value)} />
          </label>
          <label>
            Период с
            <input type="date" value={periodFrom} onChange={e => setPeriodFrom(e.target.value)} />
          </label>
          <label>
            Период по
            <input type="date" value={periodTo} onChange={e => setPeriodTo(e.target.value)} />
          </label>
        </div>

        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Форма</th>
                <th>Строк / позиций</th>
                <th>Excel для 1С</th>
                <th>CSV для 1С</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><b>КС-2</b><small className="muted-copy"> Акт о приёмке выполненных работ</small></td>
                <td>{ksRowCount}</td>
                <td>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!projectId || ksRowCount === 0}
                    onClick={() => void download(
                      buildKs2For1CXlsx(oneCArgs),
                      `КС-2_1С_${safeName(projectName)}.xlsx`,
                      `КС-2 для 1С (${projectName})`,
                    )}
                  >
                    <Download size={14} /> .xlsx
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!projectId || ksRowCount === 0}
                    onClick={() => void download(
                      buildKs2For1CCsv(oneCArgs),
                      `КС-2_1С_${safeName(projectName)}.csv`,
                      `КС-2 для 1С (${projectName})`,
                    )}
                  >
                    <Download size={14} /> .csv
                  </button>
                </td>
              </tr>
              <tr>
                <td><b>КС-3</b><small className="muted-copy"> Справка о стоимости работ и затрат</small></td>
                <td>{ksRowCount}</td>
                <td>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!projectId || ksRowCount === 0}
                    onClick={() => void download(
                      buildKs3For1CXlsx(oneCArgs),
                      `КС-3_1С_${safeName(projectName)}.xlsx`,
                      `КС-3 для 1С (${projectName})`,
                    )}
                  >
                    <Download size={14} /> .xlsx
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!projectId || ksRowCount === 0}
                    onClick={() => void download(
                      buildKs3For1CCsv(oneCArgs),
                      `КС-3_1С_${safeName(projectName)}.csv`,
                      `КС-3 для 1С (${projectName})`,
                    )}
                  >
                    <Download size={14} /> .csv
                  </button>
                </td>
              </tr>
              <tr>
                <td><b>М-29</b><small className="muted-copy"> Отчёт о расходе материалов</small></td>
                <td>{workItems.length}</td>
                <td>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!projectId || workItems.length === 0}
                    onClick={() => void download(
                      buildM29For1CXlsx(oneCArgs),
                      `М-29_1С_${safeName(projectName)}.xlsx`,
                      `М-29 для 1С (${projectName})`,
                    )}
                  >
                    <Download size={14} /> .xlsx
                  </button>
                </td>
                <td>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!projectId || workItems.length === 0}
                    onClick={() => void download(
                      buildM29For1CCsv(oneCArgs),
                      `М-29_1С_${safeName(projectName)}.csv`,
                      `М-29 для 1С (${projectName})`,
                    )}
                  >
                    <Download size={14} /> .csv
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="section-actions" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="primary-button"
            disabled={!projectId || (ksRowCount === 0 && workItems.length === 0)}
            onClick={() => void download(
              build1CExchangeXlsx(oneCArgs),
              `Обмен_1С_КС2_КС3_М29_${safeName(projectName)}.xlsx`,
              `Обмен с 1С (${projectName})`,
            )}
          >
            <FileSpreadsheet size={15} /> Все формы для 1С (.xlsx)
          </button>
        </div>
        <p className="muted-copy" style={{ marginTop: 8 }}>
          CSV-файлы содержат только табличную часть без шапки документа: разделитель «;», кодировка UTF-8 с BOM,
          дробные числа с запятой. Если в файле КС-2/КС-3 нет строк, проверьте приёмки КС-6а или заполненный объём
          «Выполнено» в ВОР за выбранный период.
        </p>
      </section>
    </div>
  );
}
