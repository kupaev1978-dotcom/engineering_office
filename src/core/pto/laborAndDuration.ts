import type { CalculationStep } from '../calculations/model';
import type { WorkScheduleTask, WorkVolumeItem } from './model';
import { evaluateGanttSchedule } from './formsKsAndSchedule';

/** Виды работ для подбора укрупнённой нормы времени и состава звена. */
export type VorWorkKindId =
  | 'earthworks'
  | 'concrete'
  | 'rebar'
  | 'formwork'
  | 'masonry'
  | 'plaster'
  | 'roofing'
  | 'tiling'
  | 'painting'
  | 'steel'
  | 'insulation'
  | 'pipes'
  | 'generic';

export interface VorLaborNorm {
  id: VorWorkKindId;
  label: string;
  unit: string;
  /** Укрупнённая норма затрат труда рабочих, чел.-ч на единицу объёма. */
  laborHoursPerUnit: number;
  /** Укрупнённая норма времени работы машин и механизмов, маш.-ч на единицу объёма. */
  machineHoursPerUnit: number;
  /** Профессия / состав звена. */
  crewTrade: string;
  /** Состав звена по норме, чел. */
  crewSize: number;
  /** Ключевые слова для автоматического подбора вида работ по наименованию позиции ВОР. */
  keywords: string[];
}

/** Библиотека укрупнённых норм времени и состава звена (ориентировочно, для планирования). */
export const VOR_LABOR_NORMS: Record<VorWorkKindId, VorLaborNorm> = {
  earthworks: {
    id: 'earthworks',
    label: 'Земляные работы (механизированная разработка)',
    unit: 'м³',
    laborHoursPerUnit: 0.04,
    machineHoursPerUnit: 0.04,
    crewTrade: 'Машинист экскаватора / бульдозерист',
    crewSize: 1,
    keywords: ['земл', 'котлован', 'грунт', 'выемк', 'насып', 'транше', 'разработк', 'планировк'],
  },
  concrete: {
    id: 'concrete',
    label: 'Бетонирование монолитных конструкций',
    unit: 'м³',
    laborHoursPerUnit: 0.32,
    machineHoursPerUnit: 0.08,
    crewTrade: 'Звено бетонщиков',
    crewSize: 4,
    keywords: ['бетон', 'бетонир', 'бетониров', 'заливк'],
  },
  rebar: {
    id: 'rebar',
    label: 'Армирование (монтаж арматуры и сеток)',
    unit: 'т',
    laborHoursPerUnit: 12,
    machineHoursPerUnit: 0.5,
    crewTrade: 'Звено арматурщиков',
    crewSize: 3,
    keywords: ['арматур', 'армир', 'сетк'],
  },
  formwork: {
    id: 'formwork',
    label: 'Установка и демонтаж опалубки',
    unit: 'м²',
    laborHoursPerUnit: 1.2,
    machineHoursPerUnit: 0.15,
    crewTrade: 'Плотники-опалубочники',
    crewSize: 3,
    keywords: ['опалубк'],
  },
  masonry: {
    id: 'masonry',
    label: 'Кладка стен из кирпича и блоков',
    unit: 'м³',
    laborHoursPerUnit: 3.5,
    machineHoursPerUnit: 0.4,
    crewTrade: 'Звено каменщиков',
    crewSize: 3,
    keywords: ['кладк', 'кирпич', 'блочн', 'газобетон', 'пенобетон', 'керамзитобетон'],
  },
  plaster: {
    id: 'plaster',
    label: 'Штукатурка стен и фасадные работы',
    unit: 'м²',
    laborHoursPerUnit: 0.4,
    machineHoursPerUnit: 0.08,
    crewTrade: 'Звено штукатуров',
    crewSize: 3,
    keywords: ['штукатур', 'фасад'],
  },
  roofing: {
    id: 'roofing',
    label: 'Устройство кровли и гидроизоляции',
    unit: 'м²',
    laborHoursPerUnit: 0.3,
    machineHoursPerUnit: 0.05,
    crewTrade: 'Звено кровельщиков',
    crewSize: 3,
    keywords: ['кровл', 'гидроизол'],
  },
  tiling: {
    id: 'tiling',
    label: 'Облицовка плиткой и отделка поверхностей',
    unit: 'м²',
    laborHoursPerUnit: 0.8,
    machineHoursPerUnit: 0.05,
    crewTrade: 'Звено облицовщиков',
    crewSize: 2,
    keywords: ['плитк', 'облицов', 'отделк'],
  },
  painting: {
    id: 'painting',
    label: 'Окраска и малярные работы',
    unit: 'м²',
    laborHoursPerUnit: 0.2,
    machineHoursPerUnit: 0.01,
    crewTrade: 'Звено маляров',
    crewSize: 2,
    keywords: ['окрас', 'покрас', 'маляр'],
  },
  steel: {
    id: 'steel',
    label: 'Монтаж металлоконструкций и сварка',
    unit: 'т',
    laborHoursPerUnit: 5,
    machineHoursPerUnit: 0.4,
    crewTrade: 'Звено монтажников / сварщиков',
    crewSize: 3,
    keywords: ['металл', 'сварк', 'ферм', 'балк'],
  },
  insulation: {
    id: 'insulation',
    label: 'Изоляция и защитные покрытия',
    unit: 'м²',
    laborHoursPerUnit: 0.3,
    machineHoursPerUnit: 0.02,
    crewTrade: 'Звено изолировщиков',
    crewSize: 2,
    keywords: ['изоляц', 'теплоизол', 'утеплен'],
  },
  pipes: {
    id: 'pipes',
    label: 'Прокладка и монтаж трубопроводов',
    unit: 'м',
    laborHoursPerUnit: 0.25,
    machineHoursPerUnit: 0.02,
    crewTrade: 'Звено сантехников',
    crewSize: 2,
    keywords: ['труб', 'водопровод', 'канализ', 'отоплен', 'воздуховод'],
  },
  generic: {
    id: 'generic',
    label: 'Прочие работы (укрупнённо)',
    unit: 'ед.',
    laborHoursPerUnit: 0.5,
    machineHoursPerUnit: 0.05,
    crewTrade: 'Бригада общестроительных работ',
    crewSize: 2,
    keywords: [],
  },
};

/** Автоматический подбор вида работ по наименованию позиции ВОР. */
export function detectVorWorkKind(name: string): VorWorkKindId {
  const lower = name.toLowerCase();
  // «Прокладка» содержит «кладк» — исключаем ложное срабатывание нормы кладки.
  const withoutLaying = lower.replace(/прокладк/g, '');
  for (const norm of Object.values(VOR_LABOR_NORMS)) {
    if (norm.id === 'generic') continue;
    const haystack = norm.id === 'masonry' ? withoutLaying : lower;
    if (norm.keywords.some(k => haystack.includes(k))) return norm.id;
  }
  return 'generic';
}

const DAY_MS = 86_400_000;

function shiftIsoDate(iso: string, days: number): string {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/** Число календарных дней между датами включительно (начало и окончание). */
export function inclusiveDaysBetween(startIso: string, endIso: string): number | null {
  const start = Date.parse(`${startIso}T00:00:00Z`);
  const end = Date.parse(`${endIso}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(1, Math.round((end - start) / DAY_MS) + 1);
}

export interface VorLaborRow {
  workItemId: string;
  code: string;
  name: string;
  unitLabel: string;
  kind: VorWorkKindId;
  kindLabel: string;
  kindAuto: boolean;
  unitMatches: boolean;
  quantity: number;
  quantitySource: 'planned' | 'completed';
  laborNormPerUnit: number;
  machineNormPerUnit: number;
  laborManHours: number;
  machineHours: number;
  crewTrade: string;
  crewSize: number;
  workers: number;
  shiftHours: number;
  shiftsPerDay: number;
  durationShifts: number;
  durationDays: number;
  scheduleTaskId: string | null;
  scheduleDurationDays: number | null;
  scheduleLaborManHours: number | null;
  scheduleProgressPercent: number | null;
  scheduleCovered: boolean | null;
  deficitDays: number;
  deficitManHours: number;
  plannedStartDate: string;
  plannedEndDate: string;
}

export interface VorLaborResult {
  rows: VorLaborRow[];
  skippedCodes: string[];
  totalLaborManHours: number;
  totalMachineHours: number;
  totalDurationShifts: number;
  totalDurationDays: number;
  maxItemDurationDays: number;
  scheduleTaskCount: number;
  scheduleLinkedCount: number;
  scheduleUnlinkedCount: number;
  scheduleCoveredCount: number;
  scheduleUnderprovidedCount: number;
  scheduleTotalDurationDays: number;
  scheduleTotalLaborManHours: number;
  scheduleTotalMachineHours: number;
  shiftHours: number;
  shiftsPerDay: number;
  workersOverride: number;
  startDate: string;
  warnings: string[];
  steps: CalculationStep[];
}

/**
 * Трудоёмкость и длительность по позициям ВОР: укрупнённые нормы времени и состав звена,
 * трудозатраты чел.-ч и маш.-ч, длительность при заданном числе рабочих и смен,
 * сверка с календарным графиком (ЕНиР/ГЭСН — обобщённо, ППР, СП 70.13330).
 */
export function calculateVorLaborAndDuration(args: {
  workItems: readonly WorkVolumeItem[];
  scheduleTasks?: readonly WorkScheduleTask[];
  kindOverrides?: Record<string, VorWorkKindId>;
  workersOverride?: number;
  shiftHours?: number;
  shiftsPerDay?: number;
  startDate?: string;
}): VorLaborResult {
  const shiftHours = args.shiftHours ?? 8;
  if (!Number.isFinite(shiftHours) || shiftHours <= 0 || shiftHours > 24) {
    throw new RangeError('Продолжительность смены, ч: значение должно быть больше нуля и не более 24.');
  }
  const shiftsPerDay = args.shiftsPerDay ?? 1;
  if (!Number.isInteger(shiftsPerDay) || shiftsPerDay < 1 || shiftsPerDay > 3) {
    throw new RangeError('Число смен в сутки должно быть целым от 1 до 3.');
  }
  const workersOverride = args.workersOverride ?? 0;
  if (!Number.isFinite(workersOverride) || workersOverride < 0) {
    throw new RangeError('Число рабочих: значение не может быть отрицательным.');
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  const startDate = args.startDate?.trim() ? args.startDate.trim() : todayIso;
  if (!Number.isFinite(Date.parse(`${startDate}T00:00:00Z`))) {
    throw new RangeError('Дата начала работ для графика указана неверно.');
  }

  const scheduleTasks = args.scheduleTasks ?? [];
  const taskByWorkItem = new Map<string, WorkScheduleTask>();
  for (const task of scheduleTasks) {
    if (task.workItemId && !taskByWorkItem.has(task.workItemId)) taskByWorkItem.set(task.workItemId, task);
  }

  const rows: VorLaborRow[] = [];
  const skippedCodes: string[] = [];
  const genericCodes: string[] = [];
  const unitMismatchCodes: string[] = [];
  let cursorDate = startDate;

  for (const item of args.workItems) {
    const quantity = item.plannedQuantity > 0 ? item.plannedQuantity : item.completedQuantity;
    const quantitySource: VorLaborRow['quantitySource'] = item.plannedQuantity > 0 ? 'planned' : 'completed';
    if (!(quantity > 0)) {
      skippedCodes.push(item.code);
      continue;
    }
    const override = args.kindOverrides?.[item.id];
    const autoKind = detectVorWorkKind(item.name);
    const kind = override && VOR_LABOR_NORMS[override] ? override : autoKind;
    const norm = VOR_LABOR_NORMS[kind];
    const kindAuto = !override;
    if (kind === 'generic') genericCodes.push(item.code);
    const unitMatches = norm.unit === item.unitLabel;
    if (!unitMatches) unitMismatchCodes.push(`${item.code} (${item.unitLabel} ≠ ${norm.unit})`);

    const laborManHours = quantity * norm.laborHoursPerUnit;
    const machineHours = quantity * norm.machineHoursPerUnit;
    const workers = workersOverride > 0 ? Math.max(1, Math.round(workersOverride)) : Math.max(1, norm.crewSize);
    const laborShifts = Math.max(1, Math.ceil(laborManHours / (workers * shiftHours) - 1e-9));
    const machineShifts = Math.max(1, Math.ceil(machineHours / shiftHours - 1e-9));
    const durationShifts = Math.max(laborShifts, machineShifts);
    const durationDays = Math.max(1, Math.ceil(durationShifts / shiftsPerDay - 1e-9));

    const task = taskByWorkItem.get(item.id) ?? null;
    const scheduleDurationDays = task ? inclusiveDaysBetween(task.startDate, task.endDate) : null;
    const scheduleLaborManHours = task ? task.laborManHours : null;
    const deficitDays = scheduleDurationDays !== null ? Math.max(0, durationDays - scheduleDurationDays) : 0;
    const deficitManHours = scheduleLaborManHours !== null
      ? Math.max(0, laborManHours - scheduleLaborManHours)
      : 0;
    const scheduleCovered = task
      ? deficitDays <= 0 && deficitManHours <= 0.05 + 1e-9
      : null;

    const plannedStartDate = cursorDate;
    const plannedEndDate = shiftIsoDate(plannedStartDate, durationDays - 1);
    cursorDate = shiftIsoDate(plannedEndDate, 1);

    rows.push({
      workItemId: item.id,
      code: item.code,
      name: item.name,
      unitLabel: item.unitLabel,
      kind,
      kindLabel: norm.label,
      kindAuto,
      unitMatches,
      quantity,
      quantitySource,
      laborNormPerUnit: norm.laborHoursPerUnit,
      machineNormPerUnit: norm.machineHoursPerUnit,
      laborManHours,
      machineHours,
      crewTrade: norm.crewTrade,
      crewSize: norm.crewSize,
      workers,
      shiftHours,
      shiftsPerDay,
      durationShifts,
      durationDays,
      scheduleTaskId: task?.id ?? null,
      scheduleDurationDays,
      scheduleLaborManHours,
      scheduleProgressPercent: task ? task.progressPercent : null,
      scheduleCovered,
      deficitDays,
      deficitManHours,
      plannedStartDate,
      plannedEndDate,
    });
  }

  const totalLaborManHours = rows.reduce((sum, r) => sum + r.laborManHours, 0);
  const totalMachineHours = rows.reduce((sum, r) => sum + r.machineHours, 0);
  const totalDurationShifts = rows.reduce((sum, r) => sum + r.durationShifts, 0);
  const totalDurationDays = rows.reduce((sum, r) => sum + r.durationDays, 0);
  const maxItemDurationDays = rows.reduce((max, r) => Math.max(max, r.durationDays), 0);

  const scheduleLinkedCount = rows.filter(r => r.scheduleTaskId !== null).length;
  const scheduleUnlinkedCount = rows.length - scheduleLinkedCount;
  const scheduleCoveredCount = rows.filter(r => r.scheduleCovered === true).length;
  const scheduleUnderprovidedCount = rows.filter(r => r.scheduleCovered === false).length;
  const gantt = evaluateGanttSchedule(scheduleTasks);

  const warnings: string[] = [
    'Трудозатраты рассчитаны по укрупнённым ориентировочным нормам времени и состава звена (ЕНиР / ГЭСН — обобщённо); нормы предназначены для планирования работ, графика и ППР, а не для сметных расчётов — уточните по действующим сборникам ЕНиР/ГЭСН/ФЕР и ППР (СП 70.13330).',
  ];
  if (genericCodes.length > 0) {
    warnings.push(`Вид работ не распознан для позиций ВОР: ${genericCodes.join(', ')} — принята укрупнённая норма «Прочие работы»; выберите вид работ вручную.`);
  }
  if (unitMismatchCodes.length > 0) {
    warnings.push(`Единица измерения позиций не совпадает с единицей нормы: ${unitMismatchCodes.join('; ')} — проверьте выбранный вид работ и норму.`);
  }
  if (skippedCodes.length > 0) {
    warnings.push(`Позиции ВОР без объёма (план и факт равны нулю) исключены из расчёта: ${skippedCodes.join(', ')}.`);
  }
  if (rows.length > 0) {
    if (scheduleTasks.length === 0) {
      warnings.push('Календарный график пуст — сверка не выполнена; нажмите «Заполнить график по ВОР», чтобы перенести длительности и объёмы в строки графика.');
    } else {
      if (scheduleUnderprovidedCount > 0) {
        const codes = rows.filter(r => r.scheduleCovered === false).map(r => r.code).join(', ');
        warnings.push(`Календарный график не обеспечивает трудоёмкость по позициям: ${codes} — требуется больше дней или трудозатрат; увеличьте сроки/число рабочих либо перепланируйте работы.`);
      }
      if (scheduleUnlinkedCount > 0) {
        const codes = rows.filter(r => r.scheduleTaskId === null).map(r => r.code).join(', ');
        warnings.push(`В календарном графике нет задач по позициям ВОР: ${codes} — сверка по ним не выполнена; нажмите «Заполнить график по ВОР».`);
      }
    }
  }
  if (shiftsPerDay > 1) {
    warnings.push(`Работы приняты в ${shiftsPerDay} смены в сутки — учтите ограничения по шуму, охране труда и согласованию ночных работ по ППР (СП 70.13330).`);
  }

  const notes = rows.filter(r => !r.kindAuto).map(r => `${r.code} → ${r.kindLabel}`).join('; ');
  const steps: CalculationStep[] = [
    {
      stepTitle: 'Трудозатраты по укрупнённым нормам',
      formula: 'Т_чел,i = Q_i·Н_вр,i;  Т_маш,i = Q_i·Н_маш,i',
      substitution: `позиций с объёмом: ${rows.length}; ΣТ_чел = Σ(Q_i·Н_вр,i) = ${totalLaborManHours.toFixed(1)} чел.-ч; ΣТ_маш = Σ(Q_i·Н_маш,i) = ${totalMachineHours.toFixed(1)} маш.-ч`,
      result: `Т_чел = ${totalLaborManHours.toFixed(1)} чел.-ч; Т_маш = ${totalMachineHours.toFixed(1)} маш.-ч`,
      clauseRef: 'ЕНиР / ГЭСН (укрупнённо) / ППР',
    },
    {
      stepTitle: 'Длительность при заданном числе рабочих и смен',
      formula: 'N_см,i = max(Т_чел,i/(N_раб,i·t_см); Т_маш,i/(N_маш·t_см));  Т_дн,i = N_см,i/k_см;  ΣТ_дн = ΣТ_дн,i',
      substitution: `t_см = ${shiftHours} ч; k_см = ${shiftsPerDay}; N_раб = ${workersOverride > 0 ? `${workersOverride} чел. (задано)` : 'по составу звена норм'}; N_маш = 1; ΣN_см = ${totalDurationShifts}; ΣТ_дн = ${totalDurationDays} дн; макс. позиция ${maxItemDurationDays} дн`,
      result: `ΣТ_дн = ${totalDurationDays} дн; ΣN_см = ${totalDurationShifts}`,
      clauseRef: 'СП 70.13330 / ППР',
    },
    {
      stepTitle: 'Сверка с календарным графиком',
      formula: 'Т_дн,i ≤ Т_гр,i;  Т_чел,i ≤ Т_чел.гр,i',
      substitution: `задач в графике: ${scheduleTasks.length}; связано с ВОР: ${scheduleLinkedCount}; обеспечено: ${scheduleCoveredCount}; не обеспечено: ${scheduleUnderprovidedCount}; без задач: ${scheduleUnlinkedCount}; график: ${gantt.totalDurationDays} дн, ${gantt.totalManHours.toFixed(0)} чел.-ч, ${gantt.totalMachineHours.toFixed(0)} маш.-ч`,
      result: `обеспечено ${scheduleCoveredCount} из ${rows.length} позиций`,
      clauseRef: 'ППР / КС-6 (РД-11-05-2007)',
    },
  ];
  if (notes) {
    steps[1] = { ...steps[1], substitution: `${steps[1].substitution}; нормы выбраны вручную: ${notes}` };
  }

  return {
    rows,
    skippedCodes,
    totalLaborManHours,
    totalMachineHours,
    totalDurationShifts,
    totalDurationDays,
    maxItemDurationDays,
    scheduleTaskCount: scheduleTasks.length,
    scheduleLinkedCount,
    scheduleUnlinkedCount,
    scheduleCoveredCount,
    scheduleUnderprovidedCount,
    scheduleTotalDurationDays: gantt.totalDurationDays,
    scheduleTotalLaborManHours: gantt.totalManHours,
    scheduleTotalMachineHours: gantt.totalMachineHours,
    shiftHours,
    shiftsPerDay,
    workersOverride,
    startDate,
    warnings,
    steps,
  };
}
