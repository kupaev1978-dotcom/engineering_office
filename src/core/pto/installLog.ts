import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import type { ProjectParticipantsTemplate } from './acts';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';

/** Вид монтируемой конструкции. */
export type InstallKind = 'slab' | 'panel' | 'stair' | 'truss' | 'beam';

export const INSTALL_KIND_LABELS: Record<InstallKind, string> = {
  slab: 'Плита перекрытия / покрытия (сборный ЖБ)',
  panel: 'Стеновая панель (сборный ЖБ)',
  stair: 'Лестничный марш / площадка (сборный ЖБ)',
  truss: 'Ферма покрытия (сталь)',
  beam: 'Балка / прогон (сталь)',
};

export const INSTALL_KIND_SHORT_LABELS: Record<InstallKind, string> = {
  slab: 'Плита',
  panel: 'Панель',
  stair: 'Марш',
  truss: 'Ферма',
  beam: 'Балка',
};

export const INSTALL_KINDS: readonly InstallKind[] = ['slab', 'panel', 'stair', 'truss', 'beam'];

export type InstallVerdict = 'pass' | 'fail' | 'info';

export const INSTALL_VERDICT_LABELS: Record<InstallVerdict, string> = {
  pass: 'Проходит',
  fail: 'Не проходит',
  info: 'Справочно / нет замеров',
};

export const INSTALL_LOG_NORM_REF = 'СП 70.13330.2012 (несущие и ограждающие конструкции), СП 126.13330.2017 (геодезические работы)';

export interface InstallLogEntry {
  id: string;
  projectId: string;
  kind: InstallKind;
  logNumber: string;
  installDate: string;
  objectName: string;
  elementId: string | null;
  elementMark: string;
  locationAxis: string;
  // Строповка
  slingScheme: string;
  slingBranches: number | null;
  slingAngleDeg: number | null;
  elementMassT: number | null;
  slingSafeLoadT: number | null;
  // Временное закрепление
  tempFixMethod: string;
  tempFixChecked: boolean;
  // Отметки и допуски по СП 70
  designElevationM: number | null;
  actualElevationM: number | null;
  allowedElevationMm: number | null;
  planDeviationMm: number | null;
  allowedPlanMm: number | null;
  verticalDeviationMm: number | null;
  allowedVerticalMm: number | null;
  // Геодезический контроль
  geodeticChecked: boolean;
  geodeticRef: string;
  // Исполнители и примечание
  installer: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface InstallTolerances {
  allowedElevationMm: number;
  allowedPlanMm: number;
  allowedVerticalMm: number | null;
}

/**
 * Допуски по умолчанию — оценочно по СП 70.13330.2012 (табл. 4.1 — стальные конструкции,
 * табл. 5.12 — сборные ЖБ конструкции); уточняются проектом, РД и ППР.
 */
export function defaultInstallTolerances(kind: InstallKind): InstallTolerances {
  if (kind === 'panel') return { allowedElevationMm: 10, allowedPlanMm: 10, allowedVerticalMm: 10 };
  return { allowedElevationMm: 10, allowedPlanMm: 10, allowedVerticalMm: null };
}

export function createInstallLogEntry(args: {
  projectId: string;
  projectName: string;
  objectName?: string;
  elements?: readonly { id: string; code: string; name: string }[];
  participants?: ProjectParticipantsTemplate | null;
  kind?: InstallKind;
  number?: string | number;
  today?: string;
}): InstallLogEntry {
  const now = new Date().toISOString();
  const today = args.today ?? now.slice(0, 10);
  const kind = args.kind ?? 'slab';
  const tol = defaultInstallTolerances(kind);
  const first = args.elements?.[0];
  const p = args.participants ?? null;
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    kind,
    logNumber: String(args.number ?? '1'),
    installDate: today,
    objectName: (args.objectName ?? '').trim() || (p?.objectFullName ?? '').trim() || args.projectName,
    elementId: first?.id ?? null,
    elementMark: first?.code ?? '',
    locationAxis: '',
    slingScheme: '2СЦ · двухветвевой строп',
    slingBranches: 2,
    slingAngleDeg: 30,
    elementMassT: null,
    slingSafeLoadT: null,
    tempFixMethod: 'Инвентарные подкосы / связи по ППР',
    tempFixChecked: false,
    designElevationM: null,
    actualElevationM: null,
    allowedElevationMm: tol.allowedElevationMm,
    planDeviationMm: null,
    allowedPlanMm: tol.allowedPlanMm,
    verticalDeviationMm: null,
    allowedVerticalMm: tol.allowedVerticalMm,
    geodeticChecked: false,
    geodeticRef: '',
    installer: (p?.repContractor ?? '').trim(),
    note: '',
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

export function validateInstallLogEntry(e: InstallLogEntry): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!e.projectId?.trim()) errors.push('Не указан проект записи журнала.');
  if (!INSTALL_KINDS.includes(e.kind)) errors.push('Неизвестный вид монтируемой конструкции.');
  if (!e.logNumber?.trim()) errors.push('Укажите номер записи журнала.');
  if (!e.installDate?.trim() || Number.isNaN(Date.parse(e.installDate))) errors.push('Укажите корректную дату монтажа.');
  if (!e.objectName?.trim()) errors.push('Укажите наименование объекта.');
  if (!e.elementMark?.trim()) errors.push('Укажите марку / обозначение монтируемого элемента.');
  if (e.slingBranches !== null && (!Number.isInteger(e.slingBranches) || e.slingBranches < 1)) {
    errors.push('Число ветвей стропа должно быть целым числом не меньше 1.');
  }
  if (e.slingAngleDeg !== null && (!Number.isFinite(e.slingAngleDeg) || e.slingAngleDeg <= 0 || e.slingAngleDeg >= 90)) {
    errors.push('Угол наклона ветви стропа должен быть больше 0 и меньше 90°.');
  }
  if (e.elementMassT !== null && (!Number.isFinite(e.elementMassT) || e.elementMassT <= 0)) {
    errors.push('Масса элемента должна быть больше нуля.');
  }
  if (e.slingSafeLoadT !== null && (!Number.isFinite(e.slingSafeLoadT) || e.slingSafeLoadT <= 0)) {
    errors.push('Допускаемая нагрузка на ветвь стропа должна быть больше нуля.');
  }
  for (const [key, label] of [
    ['allowedElevationMm', 'Допуск по отметке'],
    ['allowedPlanMm', 'Допуск в плане'],
    ['allowedVerticalMm', 'Допуск по вертикали'],
  ] as const) {
    const v = e[key];
    if (v !== null && (!Number.isFinite(v) || v <= 0)) errors.push(`${label} должен быть больше нуля.`);
  }
  for (const [key, label] of [
    ['designElevationM', 'Проектная отметка'],
    ['actualElevationM', 'Фактическая отметка'],
    ['planDeviationMm', 'Смещение в плане'],
    ['verticalDeviationMm', 'Отклонение от вертикали'],
  ] as const) {
    const v = e[key];
    if (v !== null && !Number.isFinite(v)) errors.push(`${label} должно быть числом.`);
  }
  if (!Number.isInteger(e.revision) || e.revision < 1) errors.push('Некорректная ревизия записи журнала.');
  return { valid: errors.length === 0, errors };
}

export function nextInstallLogNumber(entries: readonly InstallLogEntry[]): string {
  const numbers = entries
    .map(e => Number(String(e.logNumber).replace(',', '.').trim()))
    .filter(n => Number.isFinite(n) && n > 0);
  return String((numbers.length ? Math.max(...numbers) : 0) + 1);
}

/** Хронологический порядок записей журнала: по дате, затем по номеру записи. */
export function sortInstallLogEntries(entries: readonly InstallLogEntry[]): InstallLogEntry[] {
  const num = (raw: string) => {
    const n = Number(String(raw).replace(',', '.').trim());
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  };
  return entries.slice().sort((a, b) =>
    a.installDate.localeCompare(b.installDate)
    || num(a.logNumber) - num(b.logNumber)
    || a.logNumber.localeCompare(b.logNumber)
    || a.createdAt.localeCompare(b.createdAt),
  );
}

const fmt = (value: number | null | undefined, digits = 2) => (
  value != null && Number.isFinite(value)
    ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits })
    : '—'
);

const signedFmt = (value: number, digits = 1) => {
  const rounded = Number(value.toFixed(digits));
  const text = Math.abs(rounded).toLocaleString('ru-RU', { maximumFractionDigits: digits });
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : ''}${text}`;
};

export interface InstallLogMetric {
  label: string;
  value: string;
}

export interface InstallLogEvaluation {
  verdict: InstallVerdict;
  verdictLabel: string;
  headline: string;
  elevationDeviationMm: number | null;
  slingBranchLoadT: number | null;
  tolerancesChecked: boolean;
  slingCalculated: boolean;
  slingPasses: boolean | null;
  linkedGeodeticCount: number;
  linkedGeodeticFailing: number;
  metrics: InstallLogMetric[];
  warnings: string[];
}

/**
 * Оценка записи журнала монтажных работ: строповка (усилие в ветви стропа),
 * временное закрепление, отметки и допуски по СП 70, геодезический контроль по элементу.
 */
export function evaluateInstallLogEntry(args: {
  entry: InstallLogEntry;
  geodeticPoints?: readonly GeodeticMeasurement[];
}): InstallLogEvaluation {
  const e = args.entry;
  const metrics: InstallLogMetric[] = [];
  const warnings: string[] = [];

  metrics.push({ label: 'Вид конструкции', value: INSTALL_KIND_LABELS[e.kind] });
  metrics.push({ label: 'Запись журнала', value: `№ ${e.logNumber} от ${e.installDate}` });
  if (e.elementMark.trim()) metrics.push({ label: 'Марка элемента', value: e.elementMark.trim() });
  if (e.locationAxis.trim()) metrics.push({ label: 'Место монтажа (оси, этаж)', value: e.locationAxis.trim() });

  // Строповка
  let slingBranchLoadT: number | null = null;
  let slingPasses: boolean | null = null;
  const hasMass = e.elementMassT !== null;
  const hasBranches = e.slingBranches !== null;
  const hasAngle = e.slingAngleDeg !== null;
  if (hasMass && hasBranches && hasAngle) {
    const mass = e.elementMassT as number;
    const branches = e.slingBranches as number;
    const angle = e.slingAngleDeg as number;
    if (mass > 0 && branches >= 1 && angle > 0 && angle < 90) {
      slingBranchLoadT = mass / (branches * Math.cos((angle * Math.PI) / 180));
      metrics.push({ label: 'Нагрузка на ветвь стропа, т', value: fmt(slingBranchLoadT, 2) });
      if (e.slingSafeLoadT !== null) {
        slingPasses = slingBranchLoadT <= e.slingSafeLoadT + 1e-9;
        metrics.push({ label: 'Допускаемая нагрузка на ветвь, т', value: fmt(e.slingSafeLoadT, 2) });
        if (!slingPasses) {
          warnings.push(
            `Нагрузка на ветвь стропа ${fmt(slingBranchLoadT, 2)} т превышает допускаемую ${fmt(e.slingSafeLoadT, 2)} т — примените строп большей грузоподъёмности или траверсу.`,
          );
        }
      } else {
        warnings.push('Не задана допускаемая нагрузка на ветвь стропа — сверьте строп с паспортом и ППР.');
      }
      if (angle > 45) {
        warnings.push(`Угол наклона ветви стропа ${fmt(angle, 0)}° более 45° — увеличьте число ветвей или примените траверсу.`);
      }
    }
  } else if (hasMass || e.slingSafeLoadT !== null) {
    warnings.push('Для проверки строповки укажите массу элемента, число ветвей и угол наклона ветви.');
  }
  if (e.slingScheme.trim()) {
    metrics.push({ label: 'Схема строповки', value: e.slingScheme.trim() });
  }

  // Временное закрепление
  if (e.tempFixChecked) {
    metrics.push({ label: 'Временное закрепление', value: `${e.tempFixMethod.trim() || 'по ППР'} · проверено` });
  } else {
    warnings.push('Временное закрепление не отмечено как выполненное и проверенное — до снятия убедитесь в устойчивости системы по ППР (СП 70.13330).');
  }

  // Отметки и допуски по СП 70
  let elevationDeviationMm: number | null = null;
  if (e.designElevationM !== null && e.actualElevationM !== null) {
    elevationDeviationMm = Math.round((e.actualElevationM - e.designElevationM) * 1000 * 10) / 10;
  }
  const toleranceChecks: boolean[] = [];
  const parts: string[] = [];

  if (elevationDeviationMm !== null && e.allowedElevationMm !== null) {
    const passes = Math.abs(elevationDeviationMm) <= e.allowedElevationMm + 1e-9;
    toleranceChecks.push(passes);
    metrics.push({ label: 'Проектная / фактическая отметка, м', value: `${fmt(e.designElevationM, 3)} / ${fmt(e.actualElevationM, 3)}` });
    metrics.push({ label: 'Отклонение отметки, мм', value: `${signedFmt(elevationDeviationMm, 1)} при допуске ±${fmt(e.allowedElevationMm, 0)} мм` });
    parts.push(`Δh = ${signedFmt(elevationDeviationMm, 1)} мм (допуск ±${fmt(e.allowedElevationMm, 0)} мм)`);
    if (!passes) {
      warnings.push(`Отклонение отметки ${signedFmt(elevationDeviationMm, 1)} мм превышает допуск ±${fmt(e.allowedElevationMm, 0)} мм (СП 70.13330).`);
    }
  } else if (elevationDeviationMm !== null) {
    warnings.push('Не задан допуск по отметке — отклонение не проверено.');
  }

  if (e.planDeviationMm !== null) {
    const absPlan = Math.abs(e.planDeviationMm);
    if (e.allowedPlanMm !== null) {
      const passes = absPlan <= e.allowedPlanMm + 1e-9;
      toleranceChecks.push(passes);
      metrics.push({ label: 'Смещение в плане, мм', value: `${fmt(absPlan, 1)} при допуске ${fmt(e.allowedPlanMm, 0)} мм` });
      parts.push(`план ${fmt(absPlan, 1)} мм (допуск ${fmt(e.allowedPlanMm, 0)} мм)`);
      if (!passes) {
        warnings.push(`Смещение от осей в плане ${fmt(absPlan, 1)} мм превышает допуск ${fmt(e.allowedPlanMm, 0)} мм (СП 70.13330).`);
      }
    } else {
      warnings.push('Не задан допуск смещения в плане — отклонение не проверено.');
    }
  }

  if (e.verticalDeviationMm !== null) {
    const absVert = Math.abs(e.verticalDeviationMm);
    if (e.allowedVerticalMm !== null) {
      const passes = absVert <= e.allowedVerticalMm + 1e-9;
      toleranceChecks.push(passes);
      metrics.push({ label: 'Отклонение от вертикали, мм', value: `${fmt(absVert, 1)} при допуске ${fmt(e.allowedVerticalMm, 0)} мм` });
      parts.push(`вертикаль ${fmt(absVert, 1)} мм (допуск ${fmt(e.allowedVerticalMm, 0)} мм)`);
      if (!passes) {
        warnings.push(`Отклонение от вертикали ${fmt(absVert, 1)} мм превышает допуск ${fmt(e.allowedVerticalMm, 0)} мм (СП 70.13330).`);
      }
    } else {
      warnings.push('Не задан допуск по вертикали — отклонение не проверено.');
    }
  }

  const tolerancesChecked = toleranceChecks.length > 0;
  const tolerancesPass = tolerancesChecked ? toleranceChecks.every(Boolean) : null;
  const headline = tolerancesChecked ? parts.join(' · ') : 'Замеры отметок и допусков не внесены';

  // Геодезический контроль
  const linkedPoints = e.elementId
    ? (args.geodeticPoints ?? []).filter(p => p.elementId === e.elementId)
    : [];
  let linkedGeodeticFailing = 0;
  for (const p of linkedPoints) {
    if (!evaluateGeodeticPoint(p).passes) linkedGeodeticFailing += 1;
  }
  if (linkedPoints.length > 0) {
    metrics.push({
      label: 'Геодезические замеры по элементу',
      value: `${linkedPoints.length} шт. · не проходят ${linkedGeodeticFailing}`,
    });
    if (linkedGeodeticFailing > 0) {
      warnings.push(`По элементу не проходят геодезические замеры: ${linkedGeodeticFailing} из ${linkedPoints.length} — сверьте оси и отметки по исполнительной схеме.`);
    }
  } else if (!e.geodeticChecked) {
    warnings.push('Геодезический контроль не отмечен — внесите исполнительную схему или привяжите замеры к элементу.');
  }
  if (e.geodeticChecked) {
    metrics.push({ label: 'Геодезическая исполнительная схема', value: e.geodeticRef.trim() || 'выполнен' });
  }

  const failed =
    toleranceChecks.some(passes => !passes)
    || slingPasses === false
    || linkedGeodeticFailing > 0;
  let verdict: InstallVerdict;
  if (failed) verdict = 'fail';
  else if (tolerancesChecked && tolerancesPass) verdict = 'pass';
  else verdict = 'info';

  return {
    verdict,
    verdictLabel: INSTALL_VERDICT_LABELS[verdict],
    headline,
    elevationDeviationMm,
    slingBranchLoadT,
    tolerancesChecked,
    slingCalculated: slingBranchLoadT !== null,
    slingPasses,
    linkedGeodeticCount: linkedPoints.length,
    linkedGeodeticFailing,
    metrics,
    warnings,
  };
}

export interface InstallLogSummary {
  total: number;
  passed: number;
  failed: number;
  info: number;
  withoutGeodetic: number;
  byKind: Record<InstallKind, number>;
}

export function summarizeInstallLog(
  entries: readonly InstallLogEntry[],
  geodeticPoints: readonly GeodeticMeasurement[] = [],
): InstallLogSummary {
  const byKind: Record<InstallKind, number> = { slab: 0, panel: 0, stair: 0, truss: 0, beam: 0 };
  let passed = 0;
  let failed = 0;
  let info = 0;
  let withoutGeodetic = 0;
  for (const e of entries) {
    byKind[e.kind] += 1;
    const ev = evaluateInstallLogEntry({ entry: e, geodeticPoints });
    if (ev.verdict === 'pass') passed += 1;
    else if (ev.verdict === 'fail') failed += 1;
    else info += 1;
    const hasLinked = e.elementId !== null && geodeticPoints.some(p => p.elementId === e.elementId);
    if (!e.geodeticChecked && !hasLinked) withoutGeodetic += 1;
  }
  return { total: entries.length, passed, failed, info, withoutGeodetic, byKind };
}

function slingText(e: InstallLogEntry, ev: InstallLogEvaluation): string {
  const parts: string[] = [];
  if (e.slingScheme.trim()) parts.push(e.slingScheme.trim());
  if (ev.slingBranchLoadT !== null) parts.push(`${fmt(ev.slingBranchLoadT, 2)} т/ветвь`);
  if (e.slingAngleDeg !== null) parts.push(`${fmt(e.slingAngleDeg, 0)}°`);
  if (e.slingSafeLoadT !== null) parts.push(`доп. ${fmt(e.slingSafeLoadT, 2)} т`);
  return parts.join(' · ') || '—';
}

function tempFixText(e: InstallLogEntry): string {
  return `${e.tempFixMethod.trim() || '—'} · ${e.tempFixChecked ? 'проверено' : 'не проверено'}`;
}

function geodeticText(e: InstallLogEntry, ev: InstallLogEvaluation): string {
  const parts: string[] = [];
  if (e.geodeticChecked) parts.push('выполнен');
  if (e.geodeticRef.trim()) parts.push(e.geodeticRef.trim());
  if (ev.linkedGeodeticCount > 0) {
    parts.push(`замеров ${ev.linkedGeodeticCount}${ev.linkedGeodeticFailing ? ` (не проходят ${ev.linkedGeodeticFailing})` : ''}`);
  }
  return parts.join(' · ') || 'не отмечен';
}

function periodText(entries: readonly InstallLogEntry[]): string {
  if (entries.length === 0) return '—';
  const dates = entries.map(e => e.installDate).filter(Boolean).sort();
  if (dates.length === 0) return '—';
  return dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} — ${dates[dates.length - 1]}`;
}

function journalWarnings(entries: readonly InstallLogEntry[], geodeticPoints?: readonly GeodeticMeasurement[]): string[] {
  const lines: string[] = [];
  for (const e of entries) {
    const ev = evaluateInstallLogEntry({ entry: e, geodeticPoints });
    for (const w of ev.warnings) lines.push(`№ ${e.logNumber} (${e.installDate}): ${w}`);
  }
  return lines;
}

/** Журнал монтажных работ в Word (.docx) — таблица записей, сводка, замечания и подписи. */
export function buildInstallLogDocx(args: {
  projectName: string;
  objectName: string;
  entries: readonly InstallLogEntry[];
  geodeticPoints?: readonly GeodeticMeasurement[];
  participants?: ProjectParticipantsTemplate | null;
}): Blob {
  const { entries } = args;
  const p = args.participants ?? null;
  const summary = summarizeInstallLog(entries, args.geodeticPoints);
  const warnings = journalWarnings(entries, args.geodeticPoints);

  const rows = entries.map(e => {
    const ev = evaluateInstallLogEntry({ entry: e, geodeticPoints: args.geodeticPoints });
    return [
      e.logNumber,
      e.installDate,
      `${INSTALL_KIND_SHORT_LABELS[e.kind]}${e.elementMark.trim() ? ` · ${e.elementMark.trim()}` : ''}`,
      e.locationAxis.trim() || '—',
      slingText(e, ev),
      tempFixText(e),
      ev.headline,
      geodeticText(e, ev),
      ev.verdictLabel,
    ];
  });

  const blocks: DocxBlock[] = [
    { kind: 'title', text: 'ЖУРНАЛ МОНТАЖНЫХ РАБОТ', subtitle: 'Сборные железобетонные и стальные конструкции · СП 70.13330.2012' },
    { kind: 'field', label: 'Объект капитального строительства', value: (args.objectName || '').trim() || '—' },
    { kind: 'field', label: 'Проект', value: args.projectName || '—' },
    { kind: 'field', label: 'Период ведения журнала', value: periodText(entries) },
    { kind: 'field', label: 'Нормативное основание', value: INSTALL_LOG_NORM_REF },
    { kind: 'heading', text: '1. Сводка записей', level: 1 },
    {
      kind: 'table',
      headers: ['Всего записей', 'Проходит', 'Не проходит', 'Справочно / нет замеров', 'Без геодезического контроля'],
      colWidthsPct: [20, 20, 20, 22, 18],
      rows: [[
        String(summary.total),
        String(summary.passed),
        String(summary.failed),
        String(summary.info),
        String(summary.withoutGeodetic),
      ]],
    },
    { kind: 'heading', text: '2. Ведомость монтажных работ', level: 1 },
    {
      kind: 'table',
      headers: ['№', 'Дата', 'Конструкция и марка', 'Место монтажа', 'Строповка', 'Временное закрепление', 'Отметки и допуски СП 70', 'Геодезический контроль', 'Результат'],
      colWidthsPct: [4, 8, 14, 12, 14, 12, 16, 12, 8],
      rows: rows.length > 0 ? rows : [['—', '—', 'Записей нет', '—', '—', '—', '—', '—', '—']],
    },
    { kind: 'heading', text: '3. Замечания и предупреждения', level: 1 },
    ...(warnings.length > 0
      ? warnings.map((w, i) => ({ kind: 'paragraph' as const, text: `${i + 1}. ${w}` }))
      : [{ kind: 'paragraph' as const, text: 'Замечаний и предупреждений нет.' }]),
    {
      kind: 'paragraph',
      small: true,
      italic: true,
      text: 'Допуски по умолчанию приняты оценочно по СП 70.13330.2012 (табл. 4.1 — стальные конструкции, табл. 5.12 — сборные ЖБ) и уточняются проектом, рабочей документацией и ППР.',
    },
    {
      kind: 'signatures',
      items: [
        { role: 'Производитель работ (монтажные работы)', signer: (p?.repContractor ?? '').trim(), basis: p?.repContractorBasis || undefined },
        { role: 'Геодезист / геодезический контроль', signer: '', basis: 'СП 126.13330.2017' },
        { role: 'Ответственный за строительный контроль', signer: (p?.repContractorQuality || p?.repContractor || '').trim(), basis: p?.repContractorQualityBasis || p?.repContractorBasis || undefined },
        { role: 'Представитель заказчика (застройщика)', signer: (p?.repDeveloper ?? '').trim(), basis: p?.repDeveloperBasis || undefined },
      ],
    },
  ];
  return buildDocx({ blocks, landscape: true });
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Печатная форма журнала монтажных работ A4 (альбомная) — PDF через печать браузера. */
export function buildInstallLogPrintHtml(args: {
  projectName: string;
  objectName: string;
  entries: readonly InstallLogEntry[];
  geodeticPoints?: readonly GeodeticMeasurement[];
  participants?: ProjectParticipantsTemplate | null;
  dateLabel?: string;
}): string {
  const { entries } = args;
  const p = args.participants ?? null;
  const printed = args.dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const summary = summarizeInstallLog(entries, args.geodeticPoints);
  const warnings = journalWarnings(entries, args.geodeticPoints);

  const rowsHtml = entries.length > 0
    ? entries.map(e => {
      const ev = evaluateInstallLogEntry({ entry: e, geodeticPoints: args.geodeticPoints });
      const verdictClass = ev.verdict === 'pass' ? 'ok' : ev.verdict === 'fail' ? 'bad' : 'info';
      return `<tr>
<td>${esc(e.logNumber)}<br><small>${esc(e.installDate)}</small></td>
<td><b>${esc(INSTALL_KIND_SHORT_LABELS[e.kind])}</b>${e.elementMark.trim() ? `<br><small>${esc(e.elementMark.trim())}</small>` : ''}</td>
<td>${esc(e.locationAxis.trim() || '—')}</td>
<td>${esc(slingText(e, ev))}</td>
<td>${esc(tempFixText(e))}</td>
<td class="${verdictClass}">${esc(ev.headline)}</td>
<td>${esc(geodeticText(e, ev))}</td>
<td class="${verdictClass}">${esc(ev.verdictLabel)}</td>
</tr>`;
    }).join('')
    : '<tr><td colspan="8">Записей журнала нет.</td></tr>';

  const warningsHtml = warnings.length > 0
    ? `<h2>3. Замечания и предупреждения</h2><ol>${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ol>`
    : '<h2>3. Замечания и предупреждения</h2><p>Замечаний и предупреждений нет.</p>';

  const signBlock = (role: string, signer: string, basis?: string) => `<div>
  <div class="basis">${esc(role)}</div>
  <div class="line"></div>
  <div>${esc(signer || 'подпись, Ф.И.О.')}</div>
  ${basis ? `<div class="basis">${esc(basis)}</div>` : ''}
</div>`;

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Журнал монтажных работ</title>
<style>
@page { size: A4 landscape; margin: 10mm; }
body { font-family: "Times New Roman", serif; font-size: 9.5pt; line-height: 1.35; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 6px; }
h1 { font-size: 15pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10pt; color: #333; margin-bottom: 10px; }
h2 { font-size: 11pt; margin: 10px 0 5px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 8.5pt; }
th, td { border: 1px solid #777; padding: 3px 4px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
table.fields td:first-child { width: 32%; font-weight: 600; background: #f3f5f8; }
table.summary td { text-align: center; font-weight: 600; }
td.ok { background: #d1fae5; font-weight: 600; }
td.bad { background: #fee2e2; font-weight: 600; }
td.info { background: #f1f5f9; font-weight: 600; }
ol { margin: 4px 0 8px; padding-left: 20px; }
li { margin-bottom: 2px; }
.note { font-size: 8pt; color: #555; font-style: italic; }
.sign { display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 14px; margin-top: 18px; font-size: 8.5pt; }
.sign .line { border-bottom: 1px solid #333; height: 20px; margin-bottom: 2px; }
.sign .basis { font-size: 7.5pt; color: #555; min-height: 11px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · журнал монтажных работ</span><span>${esc(printed)}</span></div>
<h1>ЖУРНАЛ МОНТАЖНЫХ РАБОТ</h1>
<div class="sub">Сборные железобетонные и стальные конструкции · СП 70.13330.2012</div>
<table class="fields">
<tr><td>Объект капитального строительства</td><td>${esc((args.objectName || '').trim() || '—')}</td></tr>
<tr><td>Проект</td><td>${esc(args.projectName || '—')}</td></tr>
<tr><td>Период ведения журнала</td><td>${esc(periodText(entries))}</td></tr>
<tr><td>Нормативное основание</td><td>${esc(INSTALL_LOG_NORM_REF)}</td></tr>
</table>
<h2>1. Сводка записей</h2>
<table class="summary"><thead><tr><th>Всего записей</th><th>Проходит</th><th>Не проходит</th><th>Справочно / нет замеров</th><th>Без геодезического контроля</th></tr></thead>
<tbody><tr><td>${summary.total}</td><td>${summary.passed}</td><td>${summary.failed}</td><td>${summary.info}</td><td>${summary.withoutGeodetic}</td></tr></tbody></table>
<h2>2. Ведомость монтажных работ</h2>
<table><thead><tr><th style="width:7%">№ / дата</th><th style="width:13%">Конструкция и марка</th><th style="width:12%">Место монтажа</th><th style="width:14%">Строповка</th><th style="width:11%">Временное закрепление</th><th style="width:17%">Отметки и допуски СП 70</th><th style="width:14%">Геодезический контроль</th><th style="width:12%">Результат</th></tr></thead>
<tbody>${rowsHtml}</tbody></table>
${warningsHtml}
<p class="note">Допуски по умолчанию приняты оценочно по СП 70.13330.2012 (табл. 4.1 — стальные конструкции, табл. 5.12 — сборные ЖБ) и уточняются проектом, рабочей документацией и ППР.</p>
<div class="sign">
${signBlock('Производитель работ (монтажные работы)', (p?.repContractor ?? '').trim(), p?.repContractorBasis)}
${signBlock('Геодезист / геодезический контроль', '', 'СП 126.13330.2017')}
${signBlock('Ответственный за строительный контроль', (p?.repContractorQuality || p?.repContractor || '').trim(), p?.repContractorQualityBasis || p?.repContractorBasis)}
${signBlock('Представитель заказчика (застройщика)', (p?.repDeveloper ?? '').trim(), p?.repDeveloperBasis)}
</div>
</body></html>`;
}
