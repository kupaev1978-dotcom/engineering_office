import { useEffect, useMemo, useState } from 'react';
import { Calendar, ClipboardList, FileSpreadsheet, FileText, Plus, Send, Timer, Trash2 } from 'lucide-react';
import type { ConstructionElement, ProjectRegistry } from '../../core/projects/model';
import type { ProjectParticipantsTemplate } from '../../core/pto/acts';
import type { FieldInspectionRecord, WeldingLogEntry, WorkScheduleTask, WorkVolumeItem } from '../../core/pto/model';
import type { GeodeticMeasurement } from '../../core/pto/geodeticSurvey';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import {
  buildKs2Xlsx,
  buildKs3Xlsx,
  buildKs6JournalXlsx,
  buildKsRowsFromAcceptances,
  buildMaterialRequisitionRows,
  buildMaterialRequisitionXlsx,
  buildVorByLevelSummary,
  calculatePtoEnvelopeQuantities,
  evaluateGanttSchedule,
} from '../../core/pto/formsKsAndSchedule';
import {
  buildKs11Docx,
  buildKs11Xlsx,
  buildKs14Docx,
  buildKs14Xlsx,
  buildKsClosingSummary,
} from '../../core/pto/ksClosingForms';
import {
  VOR_LABOR_NORMS,
  calculateVorLaborAndDuration,
  type VorWorkKindId,
} from '../../core/pto/laborAndDuration';
import {
  ENIR_STAGES,
  ENIR_WORKS,
  calculateEnirSchedule,
  type EnirStage,
} from '../../core/pto/enirWorks';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { exportCalculationReport } from '../calculations/reportExport';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { flashRecordElement, useRecordFocus } from '../navigation/recordFocus';

const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function PtoScheduleAndKsPanel({
  projectId,
  projectName,
  elements,
  registry,
  workItems,
  acceptances,
  batches,
  inspections,
  geodeticPoints,
  weldingLogs,
  participants,
  onNotify,
  onWorkAdded,
}: {
  projectId: string;
  projectName: string;
  elements: ConstructionElement[];
  registry?: ProjectRegistry;
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  batches: MaterialBatchRecord[];
  inspections: FieldInspectionRecord[];
  geodeticPoints: GeodeticMeasurement[];
  weldingLogs: WeldingLogEntry[];
  participants: ProjectParticipantsTemplate | null;
  onNotify: (msg: string) => void;
  onWorkAdded?: () => Promise<void> | void;
}) {
  // КС-2 / КС-3 / КС-6 parameters
  const [ksNum, setKsNum] = useState('1');
  const [ksDate, setKsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [overheadPct, setOverheadPct] = useState('12');
  const [profitPct, setProfitPct] = useState('8');
  const [vatPct, setVatPct] = useState('20');
  // Титульный лист общего журнала работ (раздел 1 РД 11-05-2007)
  const [journalNumber, setJournalNumber] = useState('1');
  const [journalIssued, setJournalIssued] = useState(() => new Date().toISOString().slice(0, 10));
  const [journalPermit, setJournalPermit] = useState('');
  const [journalStart, setJournalStart] = useState('');
  const [journalEnd, setJournalEnd] = useState('');

  // Завершающие формы КС-11 и КС-14
  const [closeObjectName, setCloseObjectName] = useState('');
  const [closeObjectAddress, setCloseObjectAddress] = useState('');
  const [closeBasis, setCloseBasis] = useState('Договор подряда (разрешение на строительство) № ___ от ___');
  const [closeProjectDocs, setCloseProjectDocs] = useState('Рабочая документация по проекту');
  const [closeStart, setCloseStart] = useState('');
  const [closeEnd, setCloseEnd] = useState('');
  const [closeEstimated, setCloseEstimated] = useState('');
  const [closeActual, setCloseActual] = useState('');
  const [closeConclusion, setCloseConclusion] = useState('Объект выполнен в соответствии с проектной документацией, требованиями технических регламентов, СП и ГОСТ. Приёмочная комиссия подтверждает готовность объекта к вводу в эксплуатацию.');
  const [ks11Num, setKs11Num] = useState('1');
  const [ks11Date, setKs11Date] = useState(() => new Date().toISOString().slice(0, 10));
  const [ks14Num, setKs14Num] = useState('1');
  const [ks14Date, setKs14Date] = useState(() => new Date().toISOString().slice(0, 10));

  // Envelope calculator (masonry / plaster / roof)
  const [envKind, setEnvKind] = useState<'masonry' | 'plaster-facade' | 'roof'>('masonry');
  const [envLen, setEnvLen] = useState('12');
  const [envHeight, setEnvHeight] = useState('3.2');
  const [envOpenings, setEnvOpenings] = useState('4.8');
  const [envThick, setEnvThick] = useState('0.25');
  const [envSlope, setEnvSlope] = useState('18');

  // Gantt schedule tasks
  const [scheduleTasks, setScheduleTasks] = useState<WorkScheduleTask[]>([]);
  const [gTitle, setGTitle] = useState('Устройство перекрытия 2 этажа');
  const [gWorkId, setGWorkId] = useState('');
  const [gStart, setGStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [gEnd, setGEnd] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [gProg, setGProg] = useState('35');
  const [gManHours, setGManHours] = useState('320');
  const [gMachHours, setGMachHours] = useState('24');
  const [gCrew, setGCrew] = useState('Звено бетонщиков (4 чел.)');

  // Labour intensity & duration by VOR (ЕНиР / ГЭСН — укрупнённо)
  const [laborKindOverride, setLaborKindOverride] = useState<Record<string, VorWorkKindId>>({});
  const [laborWorkers, setLaborWorkers] = useState('0');
  const [laborShiftHours, setLaborShiftHours] = useState('8');
  const [laborShiftsPerDay, setLaborShiftsPerDay] = useState('1');
  const [laborStart, setLaborStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [laborFilling, setLaborFilling] = useState(false);
  const [laborReporting, setLaborReporting] = useState(false);

  // Detailed ENiR work schedule (54 operations)
  const [enirQuantities, setEnirQuantities] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const w of ENIR_WORKS) initial[w.id] = String(w.defaultQuantity);
    return initial;
  });
  const [enirSelected, setEnirSelected] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const w of ENIR_WORKS) initial[w.id] = true;
    return initial;
  });
  const [enirStage, setEnirStage] = useState<EnirStage | 'all'>('all');
  const [enirSaving, setEnirSaving] = useState(false);

  useRecordFocus(
    ['schedule'],
    target => flashRecordElement(target.id),
    { accept: target => target.projectId === projectId, readyKey: projectId },
  );

  const refreshSchedule = async () => {
    if (!projectId) { setScheduleTasks([]); return; }
    const rows = await ptoRepository.listSchedule(projectId);
    setScheduleTasks(rows.sort((a, b) => a.startDate.localeCompare(b.startDate)));
  };

  useEffect(() => { void refreshSchedule(); }, [projectId]);

  const ksRows = useMemo(
    () => buildKsRowsFromAcceptances(workItems, acceptances, periodFrom || undefined, periodTo || undefined),
    [workItems, acceptances, periodFrom, periodTo],
  );

  const projectObject = useMemo(
    () => registry?.objects.find(o => o.projectId === projectId) ?? null,
    [registry, projectId],
  );
  const projectMeta = useMemo(
    () => registry?.projects.find(p => p.id === projectId) ?? null,
    [registry, projectId],
  );

  useEffect(() => {
    setCloseObjectName(projectObject?.name || projectName || '');
    setCloseObjectAddress(projectObject?.address || '');
  }, [projectId, projectObject?.name, projectObject?.address, projectName]);

  const autoCloseStart = useMemo(() => {
    const dates = [
      projectMeta?.createdAt.slice(0, 10),
      ...acceptances.map(a => a.acceptedDate),
      ...scheduleTasks.map(t => t.startDate),
      ...workItems.map(w => w.createdAt.slice(0, 10)),
    ].filter(Boolean).sort();
    return dates[0] ?? new Date().toISOString().slice(0, 10);
  }, [projectMeta, acceptances, scheduleTasks, workItems]);

  const autoCloseEnd = useMemo(() => {
    const dates = [
      ...acceptances.map(a => a.acceptedDate),
      ...scheduleTasks.map(t => t.endDate),
    ].filter(Boolean).sort();
    return dates[dates.length - 1] ?? new Date().toISOString().slice(0, 10);
  }, [acceptances, scheduleTasks]);

  const closingSummary = useMemo(() => buildKsClosingSummary({
    projectName,
    objectName: closeObjectName || projectObject?.name || projectName,
    objectAddress: closeObjectAddress,
    workItems,
    acceptances,
    batches,
    inspections,
  }), [projectName, closeObjectName, closeObjectAddress, projectObject?.name, workItems, acceptances, batches, inspections]);

  const envPreview = useMemo(() => {
    try {
      return calculatePtoEnvelopeQuantities({
        kind: envKind,
        grossLengthM: Number(envLen.replace(',', '.')),
        heightOrWidthM: Number(envHeight.replace(',', '.')),
        openingsAreaM2: Number(envOpenings.replace(',', '.')) || 0,
        thicknessM: Number(envThick.replace(',', '.')) || 0.25,
        slopeDeg: Number(envSlope.replace(',', '.')) || 0,
      });
    } catch {
      return null;
    }
  }, [envKind, envLen, envHeight, envOpenings, envThick, envSlope]);

  const gantt = useMemo(() => evaluateGanttSchedule(scheduleTasks), [scheduleTasks]);
  const levelRows = useMemo(() => buildVorByLevelSummary(workItems, registry), [workItems, registry]);
  const requisitionRows = useMemo(() => buildMaterialRequisitionRows(workItems, batches), [workItems, batches]);

  const journalAutoDates = useMemo(() => {
    const dates = [
      ...acceptances.map(a => a.acceptedDate),
      ...weldingLogs.map(w => w.weldDate),
      ...geodeticPoints.map(g => g.measuredDate),
      ...inspections.map(i => i.createdAt.slice(0, 10)),
    ].filter(Boolean).sort();
    return { start: dates[0] ?? '', end: dates[dates.length - 1] ?? '' };
  }, [acceptances, weldingLogs, geodeticPoints, inspections]);

  const journalSections = useMemo(() => {
    const personsFilled = [participants?.repContractor, participants?.repContractorQuality, participants?.repDeveloper, participants?.repDesigner, participants?.repSubcontractor]
      .filter(v => v?.trim()).length;
    return [
      { num: 1, name: 'титул', count: 1 },
      { num: 2, name: 'лица', count: personsFilled },
      { num: 3, name: 'работы', count: acceptances.length },
      { num: 4, name: 'сварка', count: weldingLogs.length },
      { num: 5, name: 'геодезия', count: geodeticPoints.length },
      { num: 6, name: 'стройконтроль', count: inspections.length },
      { num: 7, name: 'замечания', count: inspections.filter(i => i.kind === 'defect').length },
    ];
  }, [participants, acceptances, weldingLogs, geodeticPoints, inspections]);

  const laborComputed = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateVorLaborAndDuration({
          workItems,
          scheduleTasks,
          kindOverrides: laborKindOverride,
          workersOverride: Math.max(0, Number(laborWorkers.replace(',', '.')) || 0),
          shiftHours: Number(laborShiftHours.replace(',', '.')) || 8,
          shiftsPerDay: Math.max(1, Math.round(Number(laborShiftsPerDay) || 1)),
          startDate: laborStart,
        }),
      };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : 'Проверьте параметры расчёта трудоёмкости.',
      };
    }
  }, [workItems, scheduleTasks, laborKindOverride, laborWorkers, laborShiftHours, laborShiftsPerDay, laborStart]);

  const enirComputed = useMemo(() => {
    try {
      const items = ENIR_WORKS
        .filter(w => enirSelected[w.id] !== false)
        .map(w => ({ workId: w.id, quantity: Number((enirQuantities[w.id] ?? '').replace(',', '.')) }))
        .filter(it => Number.isFinite(it.quantity) && it.quantity > 0);
      return {
        ok: true as const,
        res: calculateEnirSchedule({
          items,
          workersOverride: Math.max(0, Number(laborWorkers.replace(',', '.')) || 0),
          shiftHours: Number(laborShiftHours.replace(',', '.')) || 8,
          shiftsPerDay: Math.max(1, Math.round(Number(laborShiftsPerDay) || 1)),
          startDate: laborStart,
        }),
      };
    } catch (error) {
      return {
        ok: false as const,
        error: error instanceof Error ? error.message : 'Проверьте параметры подробного графика.',
      };
    }
  }, [enirQuantities, enirSelected, laborWorkers, laborShiftHours, laborShiftsPerDay, laborStart]);

  const filteredEnirWorks = useMemo(
    () => (enirStage === 'all' ? ENIR_WORKS : ENIR_WORKS.filter(w => w.stage === enirStage)),
    [enirStage],
  );

  const enirRowsById = useMemo(() => {
    const map = new Map<string, { laborManHours: number; machineHours: number; durationShifts: number; durationDays: number; startDate: string; endDate: string }>();
    if (enirComputed.ok) {
      for (const row of enirComputed.res.rows) map.set(row.workId, row);
    }
    return map;
  }, [enirComputed]);

  const addEnirToSchedule = async () => {
    if (!projectId) { onNotify('Сначала выберите проект.'); return; }
    if (!enirComputed.ok) { onNotify(enirComputed.error); return; }
    if (enirComputed.res.rows.length === 0) { onNotify('Отметьте хотя бы одну работу ЕНиР с объёмом.'); return; }
    setEnirSaving(true);
    try {
      const existing = await ptoRepository.listSchedule(projectId);
      const now = new Date().toISOString();
      let created = 0;
      let updated = 0;
      for (const row of enirComputed.res.rows) {
        const taskTitle = `${row.paragraph} · ${row.title}`;
        const prev = existing.find(t => t.title === taskTitle);
        const task: WorkScheduleTask = {
          id: prev?.id ?? crypto.randomUUID(),
          projectId,
          workItemId: prev?.workItemId ?? null,
          elementId: prev?.elementId ?? null,
          title: taskTitle,
          startDate: row.startDate,
          endDate: row.endDate,
          progressPercent: prev?.progressPercent ?? 0,
          laborManHours: Number(row.laborManHours.toFixed(1)),
          machineHours: Number(row.machineHours.toFixed(1)),
          assignedCrew: `${row.crew} (${row.workers} чел.)`,
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
          revision: prev ? prev.revision + 1 : 1,
        };
        await ptoRepository.saveSchedule(task);
        if (prev) updated += 1;
        else created += 1;
      }
      await refreshSchedule();
      onNotify(`Подробный график ЕНиР добавлен: создано ${created}, обновлено ${updated} работ (${enirComputed.res.totalDurationDays} дн., ${enirComputed.res.totalLaborManHours.toFixed(1)} чел.-ч).`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось добавить работы ЕНиР в график.');
    } finally {
      setEnirSaving(false);
    }
  };

  const fillScheduleFromVor = async () => {
    if (!projectId) { onNotify('Сначала выберите проект.'); return; }
    if (!laborComputed.ok) { onNotify(laborComputed.error); return; }
    const rowsToSchedule = laborComputed.res.rows;
    if (rowsToSchedule.length === 0) { onNotify('В ВОР нет позиций с объёмом для заполнения графика.'); return; }
    setLaborFilling(true);
    try {
      const existing = await ptoRepository.listSchedule(projectId);
      const now = new Date().toISOString();
      let created = 0;
      let updated = 0;
      for (const row of rowsToSchedule) {
        const prev = existing.find(t => t.workItemId === row.workItemId);
        const item = workItems.find(w => w.id === row.workItemId);
        const progress = item && item.plannedQuantity > 0
          ? Math.min(100, Math.max(0, (item.completedQuantity / item.plannedQuantity) * 100))
          : 0;
        const task: WorkScheduleTask = {
          id: prev?.id ?? crypto.randomUUID(),
          projectId,
          workItemId: row.workItemId,
          elementId: item?.elementId ?? prev?.elementId ?? null,
          title: prev?.title ?? `${row.code} · ${row.name}`,
          startDate: row.plannedStartDate,
          endDate: row.plannedEndDate,
          progressPercent: prev?.progressPercent ?? Number(progress.toFixed(0)),
          laborManHours: Number(row.laborManHours.toFixed(1)),
          machineHours: Number(row.machineHours.toFixed(1)),
          assignedCrew: `${row.crewTrade} (${row.workers} чел.)`,
          createdAt: prev?.createdAt ?? now,
          updatedAt: now,
          revision: prev ? prev.revision + 1 : 1,
        };
        await ptoRepository.saveSchedule(task);
        if (prev) updated += 1;
        else created += 1;
      }
      await refreshSchedule();
      onNotify(`График заполнен по ВОР: создано ${created}, обновлено ${updated} задач — длительности, трудозатраты и объёмы (прогресс) перенесены.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось заполнить график по ВОР.');
    } finally {
      setLaborFilling(false);
    }
  };

  const exportLaborReport = async (format: 'docx' | 'pdf', share = false) => {
    if (!laborComputed.ok) { onNotify(laborComputed.error); return; }
    const res = laborComputed.res;
    setLaborReporting(true);
    try {
      const record = await createFieldCalculationRecord({
        projectId: projectId || 'pto-standalone',
        moduleId: 'pto-labor-duration-vor',
        title: `Трудоёмкость и длительность по ВОР (${res.rows.length} поз., ${res.totalDurationDays} дн.)`,
        workspace: 'pto',
        inputs: [
          { key: 'items', label: 'Позиций ВОР с объёмом', value: res.rows.length },
          { key: 'shiftHours', label: 'Продолжительность смены t_см, ч', value: res.shiftHours, unitId: 'h' },
          { key: 'shiftsPerDay', label: 'Смен в сутки k_см', value: res.shiftsPerDay },
          { key: 'workers', label: 'Число рабочих (0 — по составу звена)', value: res.workersOverride },
          { key: 'startDate', label: 'Начало работ для графика', value: res.startDate },
        ],
        results: [
          { key: 'labor', label: 'Трудозатраты по ВОР, чел.-ч', value: Number(res.totalLaborManHours.toFixed(1)) },
          { key: 'machine', label: 'Машино-часы, маш.-ч', value: Number(res.totalMachineHours.toFixed(1)) },
          { key: 'duration', label: 'Длительность при последовательном выполнении, дн.', value: res.totalDurationDays },
          { key: 'shifts', label: 'Смен всего', value: res.totalDurationShifts },
          { key: 'maxItem', label: 'Максимальная длительность позиции, дн.', value: res.maxItemDurationDays },
          { key: 'scheduleDays', label: 'Длительность по календарному графику, дн.', value: res.scheduleTotalDurationDays },
          { key: 'scheduleLabor', label: 'Трудозатраты по календарному графику, чел.-ч', value: Number(res.scheduleTotalLaborManHours.toFixed(1)) },
          { key: 'covered', label: 'Позиций обеспечено графиком', value: res.scheduleCoveredCount },
          { key: 'underprovided', label: 'Позиций не обеспечено графиком', value: res.scheduleUnderprovidedCount },
          ...res.rows.flatMap(r => [
            { key: `L-${r.code}`, label: `${r.code} · ${r.name}: трудозатраты, чел.-ч`, value: Number(r.laborManHours.toFixed(1)) },
            { key: `M-${r.code}`, label: `${r.code} · ${r.name}: маш.-часы, маш.-ч`, value: Number(r.machineHours.toFixed(1)) },
            { key: `D-${r.code}`, label: `${r.code} · ${r.name}: длительность, дн.`, value: r.durationDays },
          ]),
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
      await exportCalculationReport({
        format,
        share,
        task: record.task,
        revisions: [record.revision],
        context: {
          projectName: projectName || 'ПТО',
          objectName: projectName || undefined,
          executor: participants?.repContractor || undefined,
          checkedBy: participants?.repDeveloper || undefined,
        },
        onNotify,
      });
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось подготовить отчёт по трудоёмкости.');
    } finally {
      setLaborReporting(false);
    }
  };

  const exportRequisition = async (share: boolean) => {
    const blob = buildMaterialRequisitionXlsx({ projectName, requisitionRows, levelRows });
    const fileName = `zayavka-etazhi-${new Date().toISOString().slice(0, 10)}.xlsx`;
    const outcome = await deliverExportFile(blob, fileName, share, `Заявка и сводка ВОР по этажам`);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportKs = async (kind: 'ks2' | 'ks3' | 'ks6', share: boolean) => {
    const blob = kind === 'ks2'
      ? buildKs2Xlsx({
          projectName,
          actNumber: ksNum || '1',
          actDate: ksDate,
          periodFrom,
          periodTo,
          participants,
          rows: ksRows,
          overheadPct: Number(overheadPct) || 0,
          profitPct: Number(profitPct) || 0,
          vatPct: Number(vatPct) || 20,
        })
      : kind === 'ks3'
        ? buildKs3Xlsx({
            projectName,
            docNumber: ksNum || '1',
            docDate: ksDate,
            periodFrom,
            periodTo,
            participants,
            rows: ksRows,
            vatPct: Number(vatPct) || 20,
          })
        : buildKs6JournalXlsx({
            projectName,
            participants,
            workItems,
            acceptances,
            inspections,
            geodeticPoints,
            weldingLogs,
            elements,
            journalNumber: journalNumber.trim() || '1',
            objectAddress: closeObjectAddress.trim() || projectObject?.address || '',
            buildingPermit: journalPermit.trim(),
            constructionStart: journalStart || undefined,
            constructionEnd: journalEnd || undefined,
            journalIssuedDate: journalIssued || undefined,
          });
    const fileName = `${kind}-${projectName.replace(/[^\p{L}\p{N}-]+/gu, '_')}-${ksDate}.xlsx`;
    const res = await deliverExportFile(blob, fileName, share, `ПТО ${kind.toUpperCase()}`);
    if (res === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (res === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportClosing = async (form: 'ks11' | 'ks14', format: 'docx' | 'xlsx', share: boolean) => {
    const estimatedRaw = closeEstimated.trim() ? Number(closeEstimated.replace(',', '.')) : NaN;
    const actualRaw = closeActual.trim() ? Number(closeActual.replace(',', '.')) : NaN;
    const args = {
      summary: closingSummary,
      actNumber: form === 'ks11' ? (ks11Num.trim() || '1') : (ks14Num.trim() || '1'),
      actDate: form === 'ks11' ? ks11Date : ks14Date,
      objectName: closeObjectName.trim() || projectObject?.name || projectName,
      objectAddress: closeObjectAddress.trim(),
      basis: closeBasis.trim(),
      projectDocs: closeProjectDocs.trim(),
      startDate: closeStart || autoCloseStart,
      endDate: closeEnd || autoCloseEnd,
      estimatedCost: Number.isFinite(estimatedRaw) ? estimatedRaw : closingSummary.totals.plannedCost,
      actualCost: Number.isFinite(actualRaw) ? actualRaw : closingSummary.totals.completedCost,
      vatPct: Number(vatPct) || 0,
      conclusion: closeConclusion,
      participants,
    };
    const blob = form === 'ks11'
      ? (format === 'docx' ? buildKs11Docx(args) : buildKs11Xlsx(args))
      : (format === 'docx' ? buildKs14Docx(args) : buildKs14Xlsx(args));
    const safe = projectName.replace(/[^\p{L}\p{N}-]+/gu, '_') || 'project';
    const fileName = `${form}-${safe}-${args.actNumber.replace(/[^\p{L}\p{N}-]+/gu, '_')}.${format}`;
    const res = await deliverExportFile(blob, fileName, share, `ПТО ${form.toUpperCase()} · ${args.objectName}`);
    if (res === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (res === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const pushEnvelopeToVor = async () => {
    if (!projectId || !envPreview) return;
    const now = new Date().toISOString();
    const isMasonry = envPreview.kind === 'masonry';
    const item: WorkVolumeItem = {
      id: crypto.randomUUID(),
      projectId,
      elementId: elements[0]?.id ?? null,
      code: `ВОР-${workItems.length + 1}`,
      name: isMasonry ? `Кирпичная / блочная кладка (${envLen}×${envHeight} м)` : envPreview.kind === 'roof' ? `Устройство кровли (${envLen}×${envHeight} м)` : `Штукатурка / фасад (${envLen}×${envHeight} м)`,
      unitLabel: isMasonry ? 'м³' : 'м²',
      plannedQuantity: Number((isMasonry ? envPreview.volumeOrWeight : envPreview.netAreaM2).toFixed(2)),
      completedQuantity: 0,
      normativeMaterialQty: Number(envPreview.volumeOrWeight.toFixed(2)),
      actualMaterialQty: 0,
      unitRateCost: null,
      sourceSolidId: null,
      sourceSolidRevision: null,
      note: envPreview.materialNeedLabel,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    await ptoRepository.saveWorkItem(item);
    await onWorkAdded?.();
    onNotify('Позиция отделки/кладки добавлена в ВОР.');
  };

  const addGanttTask = async () => {
    if (!projectId || !gTitle.trim()) { onNotify('Укажите название работы для графика.'); return; }
    if (!gStart) { onNotify('Укажите дату начала работы — без неё график не построить.'); return; }
    const now = new Date().toISOString();
    const startDate = gStart;
    const endDate = !gEnd || gEnd < startDate ? startDate : gEnd;
    const task: WorkScheduleTask = {
      id: crypto.randomUUID(),
      projectId,
      workItemId: gWorkId || null,
      elementId: null,
      title: gTitle.trim(),
      startDate,
      endDate,
      progressPercent: Math.max(0, Math.min(100, Number(gProg) || 0)),
      laborManHours: Math.max(0, Number(gManHours) || 0),
      machineHours: Math.max(0, Number(gMachHours) || 0),
      assignedCrew: gCrew.trim(),
      createdAt: now,
      updatedAt: now,
      revision: 1,
    };
    await ptoRepository.saveSchedule(task);
    await refreshSchedule();
    onNotify('Задача добавлена в календарный график.');
  };

  return (
    <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СМЕТЫ И ОФИЦИАЛЬНЫЕ ФОРМЫ EXCEL (.XLSX)</span>
            <h3>КС-2, КС-3 и Общий журнал работ КС-6 (РД-11-05-2007)</h3>
            <p className="muted-copy">Автоматическая сборка из приёмок КС-6а и расценок ВОР (строк за период: {ksRows.length}). Общий журнал КС-6 выгружается одним файлом со всеми 7 разделами РД 11-05-2007: титул, список лиц, работы, сварка, геодезия, стройконтроль, замечания и предписания.</p>
          </div>
          <FileSpreadsheet size={19} />
        </div>
        <div className="form-grid">
          <label>Номер документа<input value={ksNum} onChange={e => setKsNum(e.target.value)} /></label>
          <label>Дата акта / справки<input type="date" value={ksDate} onChange={e => setKsDate(e.target.value)} /></label>
          <label>Период с<input type="date" value={periodFrom} onChange={e => setPeriodFrom(e.target.value)} /></label>
          <label>Период по<input type="date" value={periodTo} onChange={e => setPeriodTo(e.target.value)} /></label>
          <label>Накладные расходы, %<input inputMode="decimal" value={overheadPct} onChange={e => setOverheadPct(e.target.value)} /></label>
          <label>Сметная прибыль, %<input inputMode="decimal" value={profitPct} onChange={e => setProfitPct(e.target.value)} /></label>
          <label>НДС, %<input inputMode="decimal" value={vatPct} onChange={e => setVatPct(e.target.value)} /></label>
        </div>
        <div className="form-grid" style={{ marginTop: 12 }}>
          <label>Журнал КС-6 · номер<input value={journalNumber} onChange={e => setJournalNumber(e.target.value)} /></label>
          <label>Журнал КС-6 · дата выдачи<input type="date" value={journalIssued} onChange={e => setJournalIssued(e.target.value)} /></label>
          <label>Начало строительства<input type="date" value={journalStart} onChange={e => setJournalStart(e.target.value)} /><small className="muted-copy">по умолчанию: {journalAutoDates.start || '—'} (из данных журнала)</small></label>
          <label>Окончание строительства<input type="date" value={journalEnd} onChange={e => setJournalEnd(e.target.value)} /><small className="muted-copy">по умолчанию: {journalAutoDates.end || '—'} (из данных журнала)</small></label>
          <label className="form-wide">Разрешение на строительство (номер, дата, кем выдано)<input value={journalPermit} onChange={e => setJournalPermit(e.target.value)} placeholder="№ ___ от ___.___.____, выдано ___" /></label>
        </div>
        <div className="info-banner" style={{ marginTop: 10 }}>
          <b>Общий журнал работ КС-6 · разделы РД 11-05-2007:</b>{' '}
          {journalSections.map(s => `${s.num} ${s.name}: ${s.count}`).join(' · ')}.
          <small className="muted-copy" style={{ display: 'block' }}>Раздел 1 (титул) — из реквизитов сторон, адреса объекта и полей выше; раздел 2 (список лиц) — из шаблона участников; разделы 3–7 — из ВОР/КС-6а, журнала сварки, геодезии СП 70 и журнала замечаний.</small>
        </div>
        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="primary-button" disabled={ksRows.length === 0} onClick={() => void exportKs('ks2', false)}><FileSpreadsheet size={15} /> КС-2 (.xlsx)</button>
          <button className="primary-button" disabled={ksRows.length === 0} onClick={() => void exportKs('ks3', false)}><FileSpreadsheet size={15} /> КС-3 (.xlsx)</button>
          <button className="secondary-button" disabled={workItems.length === 0 && acceptances.length === 0 && inspections.length === 0 && geodeticPoints.length === 0 && weldingLogs.length === 0} onClick={() => void exportKs('ks6', false)}><FileSpreadsheet size={15} /> Общий журнал КС-6 · 7 разделов (.xlsx)</button>
          <button className="secondary-button" disabled={workItems.length === 0} onClick={() => void exportRequisition(false)}><FileSpreadsheet size={15} /> Сводка по этажам и Заявка (.xlsx)</button>
          <button className="secondary-button" disabled={ksRows.length === 0} onClick={() => void exportKs('ks2', true)}><Send size={15} /> КС-2 на ноутбук</button>
        </div>
        {levelRows.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Объект / Этаж</th><th>Поз. ВОР</th><th>Выполнение</th><th>План / Освоено, ₽</th></tr></thead>
              <tbody>
                {levelRows.map(l => (
                  <tr key={l.levelId}>
                    <td><b>{l.levelName}</b><small className="muted-copy">{l.objectName} · {l.buildingName}</small></td>
                    <td>{l.itemCount}</td>
                    <td>{fmt(l.avgProgressPercent, 1)}%</td>
                    <td>{fmt(l.plannedCost, 0)} / {fmt(l.completedCost, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ЗАВЕРШАЮЩИЕ ФОРМЫ · КС-11 И КС-14</span>
            <h3>Приёмка законченного строительством объекта и ввод в эксплуатацию</h3>
            <p className="muted-copy">
              Сводка по объекту к сдаче: выполненные работы и итоговая стоимость по КС-2 и КС-3, приёмки КС-6а, открытые замечания.
              Формы КС-11 и КС-14 выгружаются в Word и Excel с перечнем работ и реестром приёмок.
            </p>
          </div>
          <FileText size={19} />
        </div>

        <div className="metric-grid" style={{ marginTop: 12 }}>
          <div className="metric-card"><span>Готовность по стоимости</span><b>{fmt(closingSummary.totals.completionByCostPercent, 1)}%</b><small>План ВОР: {fmt(closingSummary.totals.plannedCost, 0)} ₽</small></div>
          <div className="metric-card"><span>Освоено / к сдаче</span><b>{fmt(closingSummary.totals.completedCost, 0)} ₽</b><small>Выполнено работ: {closingSummary.totals.completedWorksCount}</small></div>
          <div className="metric-card"><span>Приёмок КС-6а</span><b>{closingSummary.totals.acceptancesCount}</b><small>Позиций ВОР: {closingSummary.totals.workItemsCount}</small></div>
          <div className="metric-card"><span>Замечаний к сдаче</span><b>{closingSummary.readiness.issues.length}</b><small>{closingSummary.readiness.readyToClose ? 'Готово к закрытию' : 'Есть замечания'}</small></div>
        </div>

        {closingSummary.readiness.issues.length > 0 ? (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Что мешает закрыть объект ({closingSummary.readiness.issues.length}):</b>
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {closingSummary.readiness.issues.map((issue, idx) => <li key={idx}>{issue}</li>)}
            </ul>
          </div>
        ) : (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Объект готов к сдаче:</b> расценки заполнены, выполнение подтверждено приёмками, открытых замечаний и бракованных партий нет.
          </div>
        )}

        <div className="form-grid" style={{ marginTop: 12 }}>
          <label className="form-wide">Объект капитального строительства<input value={closeObjectName} onChange={e => setCloseObjectName(e.target.value)} /></label>
          <label className="form-wide">Адрес объекта<input value={closeObjectAddress} onChange={e => setCloseObjectAddress(e.target.value)} placeholder="Город, улица, № участка / этап" /></label>
          <label className="form-wide">Основание (договор подряда, разрешение на строительство)<input value={closeBasis} onChange={e => setCloseBasis(e.target.value)} /></label>
          <label className="form-wide">Проектно-сметная документация<input value={closeProjectDocs} onChange={e => setCloseProjectDocs(e.target.value)} /></label>
          <label>Начало строительства<input type="date" value={closeStart} onChange={e => setCloseStart(e.target.value)} /><small className="muted-copy">По умолчанию: {autoCloseStart}</small></label>
          <label>Окончание строительства<input type="date" value={closeEnd} onChange={e => setCloseEnd(e.target.value)} /><small className="muted-copy">По умолчанию: {autoCloseEnd}</small></label>
          <label>Сметная стоимость по ПСД, ₽ (авто = план ВОР)<input inputMode="decimal" value={closeEstimated} onChange={e => setCloseEstimated(e.target.value)} placeholder={fmt(closingSummary.totals.plannedCost, 2)} /></label>
          <label>Фактическая стоимость, ₽ (авто = освоено)<input inputMode="decimal" value={closeActual} onChange={e => setCloseActual(e.target.value)} placeholder={fmt(closingSummary.totals.completedCost, 2)} /></label>
          <label className="form-wide">Заключение приёмочной комиссии<textarea rows={2} value={closeConclusion} onChange={e => setCloseConclusion(e.target.value)} /></label>
        </div>

        <div className="form-grid" style={{ marginTop: 10 }}>
          <label>КС-11 · номер<input value={ks11Num} onChange={e => setKs11Num(e.target.value)} placeholder="1" /></label>
          <label>КС-11 · дата<input type="date" value={ks11Date} onChange={e => setKs11Date(e.target.value)} /></label>
          <label>КС-14 · номер<input value={ks14Num} onChange={e => setKs14Num(e.target.value)} placeholder="1" /></label>
          <label>КС-14 · дата<input type="date" value={ks14Date} onChange={e => setKs14Date(e.target.value)} /></label>
        </div>

        <div className="section-actions" style={{ marginTop: 12 }}>
          <button className="primary-button" disabled={closingSummary.totals.workItemsCount === 0 && closingSummary.totals.acceptancesCount === 0} onClick={() => void exportClosing('ks11', 'docx', false)}><FileText size={15} /> КС-11 Word (.docx)</button>
          <button className="secondary-button" disabled={closingSummary.totals.workItemsCount === 0 && closingSummary.totals.acceptancesCount === 0} onClick={() => void exportClosing('ks11', 'xlsx', false)}><FileSpreadsheet size={15} /> КС-11 Excel (.xlsx)</button>
          <button className="primary-button" disabled={closingSummary.totals.workItemsCount === 0 && closingSummary.totals.acceptancesCount === 0} onClick={() => void exportClosing('ks14', 'docx', false)}><FileText size={15} /> КС-14 Word (.docx)</button>
          <button className="secondary-button" disabled={closingSummary.totals.workItemsCount === 0 && closingSummary.totals.acceptancesCount === 0} onClick={() => void exportClosing('ks14', 'xlsx', false)}><FileSpreadsheet size={15} /> КС-14 Excel (.xlsx)</button>
          <button className="secondary-button" disabled={closingSummary.totals.workItemsCount === 0 && closingSummary.totals.acceptancesCount === 0} onClick={() => void exportClosing('ks11', 'docx', true)}><Send size={15} /> КС-11 на ноутбук</button>
        </div>

        {closingSummary.works.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Шифр</th><th>Работа</th><th>План</th><th>Выполнено (КС-2)</th><th>Цена, ₽</th><th>Стоимость по КС-2/КС-3, ₽</th></tr></thead>
              <tbody>
                {closingSummary.works.map(w => (
                  <tr key={w.code}>
                    <td><b>{w.code}</b></td>
                    <td>{w.name}</td>
                    <td>{fmt(w.plannedQty, 2)} {w.unit}</td>
                    <td>{fmt(w.completedQty, 2)} {w.unit}</td>
                    <td>{w.priced ? fmt(w.unitPrice, 2) : <span className="status-pill warning">нет расценки</span>}</td>
                    <td>{fmt(w.completedAmount, 2)}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={5}><b>ИТОГО по актам КС-2 / справкам КС-3</b></td>
                  <td><b>{fmt(closingSummary.totals.completedCost, 2)}</b></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div><span className="kicker">ОБЪЁМЫ КЛАДКИ, ОТДЕЛКИ, ФАСАДА И КРОВЛИ</span><h3>Калькулятор ПТО с добавлением в ВОР</h3></div>
        </div>
        <div className="form-grid">
          <label>Вид работ<select value={envKind} onChange={e => setEnvKind(e.target.value as typeof envKind)}><option value="masonry">Кладка стен (м³)</option><option value="plaster-facade">Штукатурка / фасад (м²)</option><option value="roof">Кровля с уклоном (м²)</option></select></label>
          <label>Длина / пролёт, м<input inputMode="decimal" value={envLen} onChange={e => setEnvLen(e.target.value)} /></label>
          <label>Высота / ширина, м<input inputMode="decimal" value={envHeight} onChange={e => setEnvHeight(e.target.value)} /></label>
          <label>Вычет проёмов, м²<input inputMode="decimal" value={envOpenings} onChange={e => setEnvOpenings(e.target.value)} /></label>
          {envKind === 'masonry' && <label>Толщина стены, м<input inputMode="decimal" value={envThick} onChange={e => setEnvThick(e.target.value)} /></label>}
          {envKind === 'roof' && <label>Уклон ската, °<input inputMode="decimal" value={envSlope} onChange={e => setEnvSlope(e.target.value)} /></label>}
        </div>
        {envPreview && (
          <div className="section-actions" style={{ marginTop: 10 }}>
            <span className="status-pill verified">{envPreview.materialNeedLabel}</span>
            <button className="secondary-button" onClick={() => void pushEnvelopeToVor()}><Plus size={15} /> Записать в ВОР</button>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div><span className="kicker">КАЛЕНДАРНЫЙ ГРАФИК (ГАНТ) И ТРУДОЗАТРАТЫ</span><h3>Сроки, чел.-часы, маш.-часы и отставания</h3></div>
          <Calendar size={19} />
        </div>
        <div className="metric-grid" style={{ marginBottom: 14 }}>
          <div className="metric-card"><span>Длительность графика</span><b>{gantt.totalDurationDays} дн.</b><small>{gantt.projectStart ?? '—'} → {gantt.projectEnd ?? '—'}</small></div>
          <div className="metric-card"><span>Трудоёмкость / техника</span><b>{fmt(gantt.totalManHours, 0)} чел.-ч</b><small>{fmt(gantt.totalMachineHours, 0)} маш.-ч</small></div>
          <div className="metric-card"><span>Отставание от плана</span><b>{gantt.delayedCount}</b><small>Задач с опозданием &gt; 5%</small></div>
        </div>
        {gantt.datesRepaired > 0 && (
          <div className="info-banner" style={{ marginTop: 10 }}>
            <b>Сроки восстановлены у задач: {gantt.datesRepaired}.</b> В графике были пустые или некорректные даты — для расчёта они заменены ближайшей известной датой (или сегодняшней), чтобы график открывался. Удалите такую задачу и добавьте её заново с корректными сроками.
          </div>
        )}
        <div className="form-grid">
          <label className="form-wide">Работа в графике<input value={gTitle} onChange={e => setGTitle(e.target.value)} /></label>
          <label>Позиция ВОР (опц.)<select value={gWorkId} onChange={e => setGWorkId(e.target.value)}><option value="">Не привязана</option>{workItems.map(w => <option key={w.id} value={w.id}>{w.code} · {w.name}</option>)}</select></label>
          <label>Начало<input type="date" value={gStart} onChange={e => setGStart(e.target.value)} /></label>
          <label>Окончание<input type="date" value={gEnd} onChange={e => setGEnd(e.target.value)} /></label>
          <label>Готовность факт, %<input inputMode="numeric" value={gProg} onChange={e => setGProg(e.target.value)} /></label>
          <label>Трудозатраты, чел.-ч<input inputMode="decimal" value={gManHours} onChange={e => setGManHours(e.target.value)} /></label>
          <label>Маш.-часы<input inputMode="decimal" value={gMachHours} onChange={e => setGMachHours(e.target.value)} /></label>
          <label>Бригада / звено<input value={gCrew} onChange={e => setGCrew(e.target.value)} /></label>
          <button className="primary-button" onClick={() => void addGanttTask()}><Plus size={15} /> Добавить в график</button>
        </div>

        {gantt.tasks.length > 0 && (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data-table">
              <thead><tr><th>Работа</th><th>Сроки</th><th>План / Факт</th><th>Ресурсы</th><th>Статус</th><th></th></tr></thead>
              <tbody>
                {gantt.tasks.map(t => (
                  <tr key={t.id} data-record-id={t.id}>
                    <td><b>{t.title}</b><small className="muted-copy">{t.assignedCrew || '—'}</small></td>
                    <td>{t.startDate} → {t.endDate}<small className="muted-copy">{t.durationDays} дн.{t.datesRepaired ? ' · сроки восстановлены' : ''}</small></td>
                    <td style={{ minWidth: 160 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input
                          aria-label={`Прогресс ${t.title}`}
                          type="number"
                          min={0}
                          max={100}
                          value={t.progressPercent}
                          onChange={e => void ptoRepository.saveSchedule({ ...t, progressPercent: Math.max(0, Math.min(100, Number(e.target.value) || 0)), updatedAt: new Date().toISOString(), revision: t.revision + 1 }).then(refreshSchedule)}
                          style={{ width: 64 }}
                        />%
                      </div>
                      <div style={{ height: 6, background: '#1e293b', borderRadius: 3, marginTop: 4, overflow: 'hidden' }}>
                        <div style={{ width: `${t.progressPercent}%`, height: '100%', background: t.isDelayed ? '#f97316' : '#22c55e' }} />
                      </div>
                    </td>
                    <td>{fmt(t.laborManHours, 0)} чел.-ч ({t.crewsNeeded} чел./см.)<small className="muted-copy">{fmt(t.machineHours, 0)} маш.-ч</small></td>
                    <td><span className={`status-pill ${t.isDelayed ? 'superseded' : 'verified'}`}>{t.isDelayed ? `Отставание ${t.lagPercent}%` : 'В графике'}</span></td>
                    <td><button className="mini-icon-button danger" title="Удалить задачу графика" aria-label="Удалить задачу графика" onClick={() => void ptoRepository.deleteSchedule(t.id).then(refreshSchedule)}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ТРУДОЁМКОСТЬ И ДЛИТЕЛЬНОСТЬ ПО ВОР · ЕНиР / ГЭСН (УКРУПНЁННО) · ППР</span>
            <h3>Трудозатраты, маш.-часы, сроки и сверка с календарным графиком</h3>
            <p className="muted-copy">Укрупнённые нормы времени и состав звена по видам работ; длительность при заданном числе рабочих и смен; кнопка «Заполнить график по ВОР» переносит длительности, трудозатраты и объёмы (прогресс) в строки графика.</p>
          </div>
          <Timer size={19} />
        </div>
        <div className="form-grid">
          <label>Число рабочих (0 — по составу звена)<input inputMode="numeric" value={laborWorkers} onChange={e => setLaborWorkers(e.target.value)} /></label>
          <label>Продолжительность смены t_см, ч<input inputMode="decimal" value={laborShiftHours} onChange={e => setLaborShiftHours(e.target.value)} /></label>
          <label>Смен в сутки k_см
            <select value={laborShiftsPerDay} onChange={e => setLaborShiftsPerDay(e.target.value)}>
              <option value="1">1 смена</option>
              <option value="2">2 смены</option>
              <option value="3">3 смены</option>
            </select>
          </label>
          <label>Начало работ для графика<input type="date" value={laborStart} onChange={e => setLaborStart(e.target.value)} /></label>
        </div>
        {!laborComputed.ok ? (
          <div className="project-form-errors" role="alert" style={{ marginTop: 10 }}><p>{laborComputed.error}</p></div>
        ) : (
          <>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Трудозатраты по ВОР</span><b>{fmt(laborComputed.res.totalLaborManHours, 1)} чел.-ч</b><small>Маш.-ч: {fmt(laborComputed.res.totalMachineHours, 1)} · позиций: {laborComputed.res.rows.length}</small></div>
              <div className="metric-card"><span>Длительность (последовательно)</span><b>{laborComputed.res.totalDurationDays} дн.</b><small>Смен: {laborComputed.res.totalDurationShifts} · макс. позиция {laborComputed.res.maxItemDurationDays} дн.</small></div>
              <div className="metric-card"><span>Календарный график</span><b>{laborComputed.res.scheduleTotalDurationDays} дн.</b><small>{fmt(laborComputed.res.scheduleTotalLaborManHours, 0)} чел.-ч · задач: {laborComputed.res.scheduleTaskCount}</small></div>
              <div className="metric-card"><span>Сверка с графиком</span><b>{laborComputed.res.scheduleCoveredCount} из {laborComputed.res.rows.length}</b><small>не обеспечено: {laborComputed.res.scheduleUnderprovidedCount} · без задач: {laborComputed.res.scheduleUnlinkedCount}</small></div>
            </div>
            <div className="section-actions" style={{ marginTop: 10 }}>
              <button className="primary-button" disabled={laborComputed.res.rows.length === 0 || laborFilling} onClick={() => void fillScheduleFromVor()}><Calendar size={15} /> {laborFilling ? 'Заполнение…' : 'Заполнить график по ВОР'}</button>
              <button className="secondary-button" disabled={laborReporting || laborComputed.res.rows.length === 0} onClick={() => void exportLaborReport('docx')}><FileText size={15} /> Отчёт (Word)</button>
              <button className="secondary-button" disabled={laborReporting || laborComputed.res.rows.length === 0} onClick={() => void exportLaborReport('pdf')}><FileText size={15} /> Отчёт (PDF)</button>
            </div>
            {laborComputed.res.rows.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Позиция ВОР</th><th>Вид работ (норма)</th><th>Объём</th><th>Норма чел.-ч / маш.-ч на ед.</th><th>Т_чел / Т_маш, ч</th><th>Звено, чел.</th><th>Длит., дн.</th><th>График, дн.</th><th>Сверка</th></tr></thead>
                  <tbody>
                    {laborComputed.res.rows.map(r => (
                      <tr key={r.workItemId}>
                        <td><b>{r.code}</b><small className="muted-copy" style={{ display: 'block' }}>{r.name}{r.quantitySource === 'completed' ? ' · объём по факту' : ''}</small></td>
                        <td style={{ minWidth: 150 }}>
                          <select
                            aria-label={`Вид работ ${r.code}`}
                            value={r.kind}
                            onChange={e => setLaborKindOverride(old => ({ ...old, [r.workItemId]: e.target.value as VorWorkKindId }))}
                          >
                            {(Object.keys(VOR_LABOR_NORMS) as VorWorkKindId[]).map(id => (
                              <option key={id} value={id}>{VOR_LABOR_NORMS[id].label}</option>
                            ))}
                          </select>
                          {!r.unitMatches && <small className="muted-copy" style={{ display: 'block' }}>Ед. нормы: {VOR_LABOR_NORMS[r.kind].unit}</small>}
                        </td>
                        <td>{fmt(r.quantity, 2)} {r.unitLabel}</td>
                        <td>{fmt(r.laborNormPerUnit, 2)} / {fmt(r.machineNormPerUnit, 2)}</td>
                        <td>{fmt(r.laborManHours, 1)} / {fmt(r.machineHours, 1)}</td>
                        <td>{r.workers} чел.<small className="muted-copy" style={{ display: 'block' }}>{r.crewTrade}</small></td>
                        <td>{r.durationDays} дн.<small className="muted-copy" style={{ display: 'block' }}>{r.durationShifts} см. × {r.shiftHours} ч</small></td>
                        <td>{r.scheduleDurationDays !== null ? `${r.scheduleDurationDays} дн.` : '—'}<small className="muted-copy" style={{ display: 'block' }}>{r.scheduleLaborManHours !== null ? `${fmt(r.scheduleLaborManHours, 0)} чел.-ч` : 'нет задачи'}</small></td>
                        <td>
                          {r.scheduleCovered === null
                            ? <span className="status-pill superseded">Нет в графике</span>
                            : r.scheduleCovered
                              ? <span className="status-pill verified">Обеспечено</span>
                              : <span className="status-pill warning">{r.deficitDays > 0 ? `+${r.deficitDays} дн.` : `+${fmt(r.deficitManHours, 0)} чел.-ч`}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
                <tbody>
                  {laborComputed.res.steps.map((s, idx) => (
                    <tr key={idx}>
                      <td>{s.stepTitle}</td>
                      <td><code>{s.formula}</code>{s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td>
                      <td><b>{s.result}</b></td>
                      <td>{s.clauseRef ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {laborComputed.res.warnings.length > 0 && (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Допущения и предупреждения:</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {laborComputed.res.warnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            )}
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead><tr><th>Вид работ (библиотека норм)</th><th>Ед.</th><th>Норма чел.-ч/ед.</th><th>Маш.-ч/ед.</th><th>Состав звена, чел.</th></tr></thead>
                <tbody>
                  {(Object.keys(VOR_LABOR_NORMS) as VorWorkKindId[]).map(id => (
                    <tr key={id}>
                      <td>{VOR_LABOR_NORMS[id].label}</td>
                      <td>{VOR_LABOR_NORMS[id].unit}</td>
                      <td>{VOR_LABOR_NORMS[id].laborHoursPerUnit}</td>
                      <td>{VOR_LABOR_NORMS[id].machineHoursPerUnit}</td>
                      <td>{VOR_LABOR_NORMS[id].crewSize} · {VOR_LABOR_NORMS[id].crewTrade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">ПОДРОБНЫЙ ГРАФИК ПРОИЗВОДСТВА РАБОТ · ЕНиР · {ENIR_WORKS.length} ОПЕРАЦИЙ</span>
            <h3>Пооперационный график по сборникам ЕНиР</h3>
            <p className="muted-copy">Нормы времени рабочих и машин, состав звена по ЕНиР, объёмы и сроки по операциям. Число рабочих, смена, сменность и дата начала — из блока «Трудоёмкость и длительность по ВОР» выше. Кнопка «Добавить выбранные в график» переносит операции в календарный график последовательно, с итогами по этапам.</p>
          </div>
          <ClipboardList size={19} />
        </div>
        <div className="form-grid">
          <label>Этап работ
            <select value={enirStage} onChange={e => setEnirStage(e.target.value as EnirStage | 'all')}>
              <option value="all">Все этапы ({ENIR_WORKS.length})</option>
              {ENIR_STAGES.map(stage => (
                <option key={stage} value={stage}>{stage} ({ENIR_WORKS.filter(w => w.stage === stage).length})</option>
              ))}
            </select>
          </label>
        </div>
        <div className="section-actions" style={{ marginTop: 10 }}>
          <button
            className="secondary-button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              for (const w of ENIR_WORKS) next[w.id] = true;
              setEnirSelected(next);
            }}
          >
            Отметить все
          </button>
          <button
            className="secondary-button"
            onClick={() => {
              const next: Record<string, boolean> = {};
              for (const w of ENIR_WORKS) next[w.id] = false;
              setEnirSelected(next);
            }}
          >
            Снять все
          </button>
          <button
            className="secondary-button"
            onClick={() => {
              const next: Record<string, string> = {};
              for (const w of ENIR_WORKS) next[w.id] = String(w.defaultQuantity);
              setEnirQuantities(next);
            }}
          >
            Типовые объёмы
          </button>
          {enirComputed.ok && (
            <button className="primary-button" disabled={enirComputed.res.rows.length === 0 || enirSaving} onClick={() => void addEnirToSchedule()}>
              <Calendar size={15} /> {enirSaving ? 'Добавление…' : `Добавить выбранные в график (${enirComputed.res.rows.length})`}
            </button>
          )}
        </div>
        {!enirComputed.ok ? (
          <div className="project-form-errors" role="alert" style={{ marginTop: 10 }}><p>{enirComputed.error}</p></div>
        ) : (
          <>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Операций в графике</span><b>{enirComputed.res.rows.length} из {ENIR_WORKS.length}</b><small>этапов: {enirComputed.res.stageTotals.length}</small></div>
              <div className="metric-card"><span>Трудозатраты ЕНиР</span><b>{fmt(enirComputed.res.totalLaborManHours, 1)} чел.-ч</b><small>Маш.-ч: {fmt(enirComputed.res.totalMachineHours, 1)}</small></div>
              <div className="metric-card"><span>Длительность подробного графика</span><b>{enirComputed.res.totalDurationDays} дн.</b><small>Смен: {enirComputed.res.totalDurationShifts} · старт {enirComputed.res.startDate}</small></div>
            </div>
            {filteredEnirWorks.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th></th><th>§ ЕНиР / операция</th><th>Ед.</th><th>Объём</th><th>Норма чел.-ч / маш.-ч</th><th>Т_чел / Т_маш, ч</th><th>Состав звена</th><th>Длит., дн.</th><th>Сроки</th></tr></thead>
                  <tbody>
                    {filteredEnirWorks.map(w => {
                      const row = enirRowsById.get(w.id);
                      const checked = enirSelected[w.id] !== false;
                      return (
                        <tr key={w.id}>
                          <td><input type="checkbox" aria-label={`Выбрать ${w.title}`} checked={checked} onChange={e => setEnirSelected(old => ({ ...old, [w.id]: e.target.checked }))} /></td>
                          <td style={{ minWidth: 200 }}>
                            <b>{w.paragraph}</b> <small className="muted-copy">({w.enir})</small>
                            <small className="muted-copy" style={{ display: 'block' }}>{w.title}</small>
                            <small className="muted-copy" style={{ display: 'block' }}>{w.stage}</small>
                          </td>
                          <td>{w.unit}</td>
                          <td>
                            <input
                              aria-label={`Объём ${w.title}`}
                              inputMode="decimal"
                              style={{ width: 72 }}
                              value={enirQuantities[w.id] ?? ''}
                              onChange={e => setEnirQuantities(old => ({ ...old, [w.id]: e.target.value }))}
                            />
                          </td>
                          <td>{fmt(w.laborNorm, 2)} / {fmt(w.machineNorm, 2)}</td>
                          <td>{row ? `${fmt(row.laborManHours, 1)} / ${fmt(row.machineHours, 1)}` : '—'}</td>
                          <td>{w.crew}<small className="muted-copy" style={{ display: 'block' }}>{w.crewSize} чел.</small></td>
                          <td>{row ? `${row.durationDays} дн.` : '—'}<small className="muted-copy" style={{ display: 'block' }}>{row ? `${row.durationShifts} см.` : ''}</small></td>
                          <td>{row ? `${row.startDate} → ${row.endDate}` : '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {enirComputed.res.stageTotals.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Этап</th><th>Операций</th><th>Т_чел, чел.-ч</th><th>Т_маш, маш.-ч</th><th>Длит., дн.</th></tr></thead>
                  <tbody>
                    {enirComputed.res.stageTotals.map(t => (
                      <tr key={t.stage}>
                        <td><b>{t.stage}</b></td>
                        <td>{t.count}</td>
                        <td>{fmt(t.laborManHours, 1)}</td>
                        <td>{fmt(t.machineHours, 1)}</td>
                        <td>{t.durationDays}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
                <tbody>
                  {enirComputed.res.steps.map((s, idx) => (
                    <tr key={idx}>
                      <td>{s.stepTitle}</td>
                      <td><code>{s.formula}</code>{s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td>
                      <td><b>{s.result}</b></td>
                      <td>{s.clauseRef ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {enirComputed.res.warnings.length > 0 && (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Допущения и предупреждения:</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {enirComputed.res.warnings.map((w, i) => <li key={i}>{w}</li>)}
                </ul>
              </div>
            )}
          </>
        )}
      </section>
    </>
  );
}
