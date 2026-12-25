import { buildDocx, type DocxBlock } from '../../infrastructure/export/ooxml';
import { getActTemplateMeta, type ExecutiveActRecord, type ProjectParticipantsTemplate } from './acts';
import {
  customerRequisiteFields,
  resolveDocTemplate,
  splitWordingParagraphs,
  type CustomerDocTemplate,
} from './docTemplates';

/** Вид протокола испытаний. */
export type TestReportKind = 'concrete' | 'pressure' | 'insulation' | 'soil';

export const TEST_REPORT_KIND_LABELS: Record<TestReportKind, string> = {
  concrete: 'Бетон · контрольные образцы (ГОСТ 18105)',
  pressure: 'Гидравлическое / пневматическое испытание',
  insulation: 'Испытание сопротивления изоляции',
  soil: 'Уплотнение грунта',
};

export const TEST_REPORT_KINDS: readonly TestReportKind[] = ['concrete', 'pressure', 'insulation', 'soil'];

export type TestReportVerdict = 'pass' | 'fail' | 'info';

export const TEST_REPORT_VERDICT_LABELS: Record<TestReportVerdict, string> = {
  pass: 'Проходит',
  fail: 'Не проходит',
  info: 'Справочно / ожидает',
};

export type PressureTestKind = 'hydraulic' | 'pneumatic';

export const PRESSURE_TEST_KIND_LABELS: Record<PressureTestKind, string> = {
  hydraulic: 'Гидравлическое (вода)',
  pneumatic: 'Пневматическое (воздух)',
};

export interface TestReportRecord {
  id: string;
  projectId: string;
  kind: TestReportKind;
  protocolNumber: string;
  protocolDate: string;
  objectName: string;
  elementId: string | null;
  /** Явная привязка к акту АОСР / АОУС; при пустом значении привязка идёт по элементу. */
  actId: string | null;
  locationAxis: string;
  normRef: string;
  labName: string;
  performer: string;
  conclusion: string;
  note: string;
  // Бетон (ГОСТ 18105)
  concreteClass: string;
  batchNumber: string;
  sampleCount: number | null;
  strength7dMPa: number | null;
  strength28dMPa: number | null;
  // Гидравлические / пневматические испытания
  pressureKind: PressureTestKind;
  testPressureMPa: number | null;
  holdMinutes: number | null;
  pressureDropMPa: number | null;
  allowedDropMPa: number | null;
  // Изоляция
  insulationResistanceMOhm: number | null;
  requiredResistanceMOhm: number | null;
  // Уплотнение грунта
  compactionFactor: number | null;
  requiredCompactionFactor: number | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface TestReportMetric {
  label: string;
  value: string;
}

export interface TestReportEvaluation {
  verdict: TestReportVerdict;
  verdictLabel: string;
  headline: string;
  metrics: TestReportMetric[];
  warnings: string[];
  slidingAverageMPa: number | null;
  requiredStrengthMPa: number | null;
  linkedActIds: string[];
}

const fmt = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/** Прочность бетона класса Bxx в МПа (R_норм = число класса). */
export function concreteClassStrengthMPa(concreteClass: string): number | null {
  const match = /^B\s*(\d+(?:[.,]\d+)?)/i.exec(concreteClass.trim());
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : null;
}

const AUTO_LINK_TEMPLATES = new Set(['aosr-344', 'aosr-rd11', 'aous-344', 'aook-344']);

/**
 * Связанные акты АОСР / АОУС: явная привязка actId, иначе автоматически по элементу
 * (акты освидетельствования скрытых работ, ответственных конструкций и участков сетей).
 */
export function resolveLinkedActs(
  record: Pick<TestReportRecord, 'actId' | 'elementId'>,
  acts: readonly ExecutiveActRecord[],
): ExecutiveActRecord[] {
  const explicit = record.actId ? acts.find(a => a.id === record.actId) : undefined;
  const auto = record.elementId
    ? acts.filter(a => a.elementId === record.elementId && AUTO_LINK_TEMPLATES.has(a.templateId))
    : [];
  if (explicit) return [explicit, ...auto.filter(a => a.id !== explicit.id)];
  return auto;
}

export function defaultTestReportNormRef(kind: TestReportKind): string {
  switch (kind) {
    case 'concrete': return 'ГОСТ 18105-2018, СП 63.13330.2018';
    case 'pressure': return 'СП 73.13330.2016, СП 30.13330.2020, ГОСТ 24054-80';
    case 'insulation': return 'ПУЭ гл. 1.8, ГОСТ 3345-76';
    default: return 'СП 45.13330.2017, ГОСТ 22733-2016';
  }
}

export function createTestReport(args: {
  projectId: string;
  projectName: string;
  objectName?: string;
  kind?: TestReportKind;
  elements?: readonly { id: string; code: string; name: string }[];
  participants?: ProjectParticipantsTemplate | null;
  number?: string | number;
  today?: string;
}): TestReportRecord {
  const now = new Date().toISOString();
  const today = args.today ?? now.slice(0, 10);
  const kind = args.kind ?? 'concrete';
  const firstElement = args.elements?.[0];
  return {
    id: globalThis.crypto.randomUUID(),
    projectId: args.projectId,
    kind,
    protocolNumber: String(args.number ?? '1'),
    protocolDate: today,
    objectName: (args.objectName ?? '').trim() || (args.participants?.objectFullName ?? '').trim() || args.projectName,
    elementId: firstElement?.id ?? null,
    actId: null,
    locationAxis: firstElement ? `${firstElement.code} · ${firstElement.name}` : '',
    normRef: defaultTestReportNormRef(kind),
    labName: 'Строительная лаборатория',
    performer: (args.participants?.repContractorQuality ?? '').trim() || (args.participants?.repContractor ?? '').trim(),
    conclusion: '',
    note: '',
    concreteClass: 'B25',
    batchNumber: '',
    sampleCount: 3,
    strength7dMPa: null,
    strength28dMPa: null,
    pressureKind: 'hydraulic',
    testPressureMPa: 1.0,
    holdMinutes: 10,
    pressureDropMPa: null,
    allowedDropMPa: 0.05,
    insulationResistanceMOhm: null,
    requiredResistanceMOhm: 0.5,
    compactionFactor: null,
    requiredCompactionFactor: 0.95,
    createdAt: now,
    updatedAt: now,
    revision: 1,
  };
}

export function validateTestReport(record: TestReportRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!record.projectId?.trim()) errors.push('Не указан проект протокола испытаний.');
  if (!TEST_REPORT_KINDS.includes(record.kind)) errors.push('Неизвестный вид испытания.');
  if (!record.protocolNumber?.trim()) errors.push('Укажите номер протокола.');
  if (!record.protocolDate?.trim() || Number.isNaN(Date.parse(record.protocolDate))) errors.push('Укажите корректную дату протокола.');
  if (!record.objectName?.trim()) errors.push('Укажите наименование объекта.');
  if (!record.normRef?.trim()) errors.push('Укажите нормативное основание испытания.');
  if (record.kind === 'concrete') {
    if (!record.concreteClass?.trim() || concreteClassStrengthMPa(record.concreteClass) === null) errors.push('Укажите класс бетона (например, B25).');
    if (record.strength7dMPa === null && record.strength28dMPa === null) errors.push('Укажите фактическую прочность на 7 или 28 суток.');
    if (record.strength7dMPa !== null && (!Number.isFinite(record.strength7dMPa) || record.strength7dMPa < 0)) errors.push('Прочность на 7 суток должна быть неотрицательной.');
    if (record.strength28dMPa !== null && (!Number.isFinite(record.strength28dMPa) || record.strength28dMPa < 0)) errors.push('Прочность на 28 суток должна быть неотрицательной.');
  } else if (record.kind === 'pressure') {
    if (record.testPressureMPa === null || !Number.isFinite(record.testPressureMPa) || record.testPressureMPa <= 0) errors.push('Укажите испытательное давление больше нуля.');
    if (record.holdMinutes === null || !Number.isFinite(record.holdMinutes) || record.holdMinutes <= 0) errors.push('Укажите время выдержки под давлением.');
    if (record.pressureDropMPa === null || !Number.isFinite(record.pressureDropMPa) || record.pressureDropMPa < 0) errors.push('Укажите фактическое падение давления.');
    if (record.allowedDropMPa === null || !Number.isFinite(record.allowedDropMPa) || record.allowedDropMPa < 0) errors.push('Укажите допустимое падение давления.');
  } else if (record.kind === 'insulation') {
    if (record.insulationResistanceMOhm === null || !Number.isFinite(record.insulationResistanceMOhm) || record.insulationResistanceMOhm < 0) errors.push('Укажите фактическое сопротивление изоляции, МОм.');
    if (record.requiredResistanceMOhm === null || !Number.isFinite(record.requiredResistanceMOhm) || record.requiredResistanceMOhm <= 0) errors.push('Укажите требуемое сопротивление изоляции, МОм.');
  } else if (record.kind === 'soil') {
    if (record.compactionFactor === null || !Number.isFinite(record.compactionFactor) || record.compactionFactor <= 0) errors.push('Укажите фактический коэффициент уплотнения.');
    if (record.requiredCompactionFactor === null || !Number.isFinite(record.requiredCompactionFactor) || record.requiredCompactionFactor <= 0) errors.push('Укажите требуемый коэффициент уплотнения.');
  }
  if (!Number.isInteger(record.revision) || record.revision < 1) errors.push('Некорректная ревизия протокола.');
  return { valid: errors.length === 0, errors };
}

/**
 * Оценка протокола: вердикт, ключевые показатели и предупреждения.
 * Для бетона по ГОСТ 18105 оценка по скользящему среднему последних серий одного класса (оценочно).
 */
export function evaluateTestReport(args: {
  record: TestReportRecord;
  allReports?: readonly TestReportRecord[];
  acts?: readonly ExecutiveActRecord[];
}): TestReportEvaluation {
  const { record } = args;
  const linkedActIds = args.acts ? resolveLinkedActs(record, args.acts).map(a => a.id) : [];
  const metrics: TestReportMetric[] = [];
  const warnings: string[] = [];
  let verdict: TestReportVerdict = 'info';
  let headline = '';
  let slidingAverageMPa: number | null = null;
  let requiredStrengthMPa: number | null = null;

  if (record.kind === 'concrete') {
    requiredStrengthMPa = concreteClassStrengthMPa(record.concreteClass);
    if (record.strength7dMPa !== null) metrics.push({ label: 'Фактическая прочность на 7 сут, МПа', value: fmt(record.strength7dMPa, 2) });
    if (record.strength28dMPa !== null) metrics.push({ label: 'Фактическая прочность на 28 сут, МПа', value: fmt(record.strength28dMPa, 2) });
    if (record.sampleCount !== null) metrics.push({ label: 'Контрольных образцов (кубиков), шт.', value: fmt(record.sampleCount, 0) });
    if (record.batchNumber.trim()) metrics.push({ label: 'Партия / замес', value: record.batchNumber.trim() });
    if (requiredStrengthMPa !== null) metrics.push({ label: 'Требуемая прочность R_треб = R_норм класса, МПа', value: fmt(requiredStrengthMPa, 1) });

    if (requiredStrengthMPa === null) {
      warnings.push('Класс бетона не распознан: укажите класс вида B25.');
      headline = 'Класс бетона не распознан';
    } else if (record.strength28dMPa === null) {
      verdict = 'info';
      headline = `28 суток не испытаны (7 сут: ${record.strength7dMPa !== null ? `${fmt(record.strength7dMPa, 1)} МПа` : '—'})`;
      warnings.push('Оценка по ГОСТ 18105 выполняется после испытания образцов в проектном возрасте (28 сут).');
    } else {
      const sameClass = (args.allReports ?? [record])
        .filter(r =>
          r.kind === 'concrete'
          && r.id !== record.id
          && r.strength28dMPa !== null
          && (r.concreteClass.trim().toLowerCase() === record.concreteClass.trim().toLowerCase())
          && r.protocolDate <= record.protocolDate,
        )
        .sort((a, b) => b.protocolDate.localeCompare(a.protocolDate))
        .slice(0, 2);
      const windowValues = [record.strength28dMPa, ...sameClass.map(r => r.strength28dMPa as number)];
      slidingAverageMPa = windowValues.reduce((s, v) => s + v, 0) / windowValues.length;
      metrics.push({ label: `Скользящее среднее по ${windowValues.length} сер. (28 сут), МПа`, value: fmt(slidingAverageMPa, 2) });
      const minAllowed = requiredStrengthMPa * 0.85;
      metrics.push({ label: 'Минимально допустимая прочность серии (0,85·R_треб), МПа', value: fmt(minAllowed, 2) });
      const avgOk = slidingAverageMPa >= requiredStrengthMPa - 1e-9;
      const minOk = record.strength28dMPa >= minAllowed - 1e-9;
      verdict = avgOk && minOk ? 'pass' : 'fail';
      headline = `28 сут: ${fmt(record.strength28dMPa, 1)} МПа · скользящее среднее ${fmt(slidingAverageMPa, 1)} МПа при R_треб ${fmt(requiredStrengthMPa, 1)} МПа`;
      if (!avgOk) warnings.push('Скользящее среднее прочности ниже требуемой прочности класса — требуется усиленный контроль или пересмотр состава бетона.');
      if (!minOk) warnings.push('Прочность серии ниже 0,85·R_треб — по ГОСТ 18105 требуется дополнительный контроль партии.');
      warnings.push('Оценка по ГОСТ 18105 упрощённая (R_треб = R_норм класса, скользящее среднее по последним 3 сериям); уточните по коэффициенту вариации партии.');
    }
  } else if (record.kind === 'pressure') {
    metrics.push({ label: 'Вид испытания', value: PRESSURE_TEST_KIND_LABELS[record.pressureKind] });
    metrics.push({ label: 'Испытательное давление, МПа', value: record.testPressureMPa !== null ? fmt(record.testPressureMPa, 3) : '—' });
    metrics.push({ label: 'Время выдержки под давлением, мин', value: record.holdMinutes !== null ? fmt(record.holdMinutes, 0) : '—' });
    metrics.push({ label: 'Фактическое падение давления, МПа', value: record.pressureDropMPa !== null ? fmt(record.pressureDropMPa, 4) : '—' });
    metrics.push({ label: 'Допустимое падение давления, МПа', value: record.allowedDropMPa !== null ? fmt(record.allowedDropMPa, 4) : '—' });
    if (record.pressureDropMPa === null || record.allowedDropMPa === null || record.testPressureMPa === null) {
      verdict = 'info';
      headline = 'Заполните давление, выдержку и падение давления';
    } else {
      const passes = record.pressureDropMPa <= record.allowedDropMPa + 1e-9;
      verdict = passes ? 'pass' : 'fail';
      headline = `Падение давления ${fmt(record.pressureDropMPa, 3)} МПа ${passes ? '≤' : '>'} допустимого ${fmt(record.allowedDropMPa, 3)} МПа`;
      if (!passes) warnings.push('Падение давления превышает допустимое — проверьте герметичность стыков и арматуры.');
      if (record.holdMinutes !== null && record.holdMinutes < 10) warnings.push('Выдержка менее 10 мин — проверьте требование СП 73.13330 к времени испытания.');
    }
  } else if (record.kind === 'insulation') {
    metrics.push({ label: 'Фактическое сопротивление изоляции, МОм', value: record.insulationResistanceMOhm !== null ? fmt(record.insulationResistanceMOhm, 3) : '—' });
    metrics.push({ label: 'Требуемое сопротивление изоляции, МОм', value: record.requiredResistanceMOhm !== null ? fmt(record.requiredResistanceMOhm, 3) : '—' });
    if (record.insulationResistanceMOhm === null || record.requiredResistanceMOhm === null) {
      verdict = 'info';
      headline = 'Укажите фактическое и требуемое сопротивление изоляции';
    } else {
      const passes = record.insulationResistanceMOhm >= record.requiredResistanceMOhm - 1e-9;
      verdict = passes ? 'pass' : 'fail';
      headline = `R_из = ${fmt(record.insulationResistanceMOhm, 3)} МОм ${passes ? '≥' : '<'} ${fmt(record.requiredResistanceMOhm, 3)} МОм`;
      if (!passes) warnings.push('Сопротивление изоляции ниже нормы — требуется сушка или замена участка цепи.');
    }
  } else {
    metrics.push({ label: 'Фактический коэффициент уплотнения K_упл', value: record.compactionFactor !== null ? fmt(record.compactionFactor, 3) : '—' });
    metrics.push({ label: 'Требуемый коэффициент уплотнения', value: record.requiredCompactionFactor !== null ? fmt(record.requiredCompactionFactor, 3) : '—' });
    if (record.compactionFactor === null || record.requiredCompactionFactor === null) {
      verdict = 'info';
      headline = 'Укажите фактический и требуемый коэффициент уплотнения';
    } else {
      const passes = record.compactionFactor >= record.requiredCompactionFactor - 1e-9;
      verdict = passes ? 'pass' : 'fail';
      headline = `K_упл = ${fmt(record.compactionFactor, 3)} ${passes ? '≥' : '<'} ${fmt(record.requiredCompactionFactor, 3)}`;
      if (!passes) warnings.push('Коэффициент уплотнения ниже требуемого — требуется дополнительное уплотнение слоя.');
    }
  }

  if (args.acts && linkedActIds.length === 0) {
    warnings.push('Не найден связанный АОСР / АОУС: выберите акт вручную или привяжите протокол к элементу.');
  }

  return {
    verdict,
    verdictLabel: TEST_REPORT_VERDICT_LABELS[verdict],
    headline,
    metrics,
    warnings,
    slidingAverageMPa,
    requiredStrengthMPa,
    linkedActIds,
  };
}

function linkedActsText(record: TestReportRecord, linkedActs: readonly ExecutiveActRecord[]): string {
  const resolved = linkedActs.length > 0
    ? linkedActs
    : (record.actId ? [] : []);
  if (resolved.length === 0) return '—';
  return resolved
    .map(a => `${getActTemplateMeta(a.templateId).shortName} № ${a.actNumber} от ${a.actDate}`)
    .join('; ');
}

/** Протокол испытаний в Word (.docx) с авто-привязкой к АОСР / АОУС. */
export function buildTestReportDocx(args: {
  record: TestReportRecord;
  evaluation: TestReportEvaluation;
  linkedActs?: readonly ExecutiveActRecord[];
  participants?: ProjectParticipantsTemplate | null;
  docTemplate?: CustomerDocTemplate | null;
}): Blob {
  const { record, evaluation } = args;
  const linked = args.linkedActs ?? [];
  const p = args.participants ?? null;
  const docTpl = resolveDocTemplate(args.docTemplate);
  const reqFields = docTpl.fields.testCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const testWording = splitWordingParagraphs(docTpl.testWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const blocks: DocxBlock[] = [
    ...(docTpl.headerNote
      ? [{ kind: 'paragraph' as const, text: docTpl.headerNote, align: 'center' as const, bold: true, small: true }]
      : []),
    {
      kind: 'title',
      text: 'ПРОТОКОЛ ИСПЫТАНИЙ',
      subtitle: TEST_REPORT_KIND_LABELS[record.kind],
    },
    { kind: 'field', label: 'Номер и дата протокола', value: `№ ${record.protocolNumber} от ${record.protocolDate}` },
    { kind: 'field', label: 'Объект капитального строительства', value: record.objectName || '—' },
    ...reqFields.map(req => ({ kind: 'field' as const, label: req.label, value: req.value })),
    { kind: 'field', label: 'Конструкция / элемент / оси', value: record.locationAxis.trim() || '—' },
    { kind: 'field', label: 'Нормативное основание', value: record.normRef.trim() || '—' },
    { kind: 'field', label: 'Лаборатория / исполнитель испытаний', value: `${record.labName.trim() || '—'}${record.performer.trim() ? ` · ${record.performer.trim()}` : ''}` },
    { kind: 'field', label: 'Привязка к АОСР / АОУС', value: linkedActsText(record, linked) },
    { kind: 'heading', text: '1. Результаты испытаний', level: 1 },
    {
      kind: 'table',
      headers: ['Показатель', 'Значение'],
      colWidthsPct: [64, 36],
      rows: evaluation.metrics.length > 0
        ? evaluation.metrics.map(m => [m.label, m.value])
        : [['Показатели не заполнены', '—']],
    },
    { kind: 'heading', text: '2. Заключение', level: 1 },
    { kind: 'paragraph', text: `Оценка: ${evaluation.verdictLabel}. ${evaluation.headline}` },
    ...(record.conclusion.trim() ? [{ kind: 'paragraph' as const, text: record.conclusion.trim() }] : []),
    ...(record.note.trim() ? [{ kind: 'paragraph' as const, text: `Примечание: ${record.note.trim()}` }] : []),
    ...(testWording.length > 0
      ? [
        { kind: 'heading' as const, text: 'Дополнительные требования заказчика', level: 1 as const },
        ...testWording.map(text => ({ kind: 'paragraph' as const, text })),
      ]
      : []),
    ...(signingOrder.length > 0
      ? [
        { kind: 'heading' as const, text: 'Порядок подписания и согласования', level: 1 as const },
        ...signingOrder.map(text => ({ kind: 'paragraph' as const, text })),
      ]
      : []),
    ...(docTpl.fields.testWarnings && evaluation.warnings.length > 0
      ? [
        { kind: 'heading' as const, text: 'Допущения и предупреждения', level: 1 as const },
        ...evaluation.warnings.map((w, i) => ({ kind: 'paragraph' as const, text: `${i + 1}. ${w}` })),
      ]
      : []),
    {
      kind: 'signatures',
      items: [
        { role: 'Исполнитель испытаний / лаборант', signer: record.performer.trim(), basis: record.labName.trim() || undefined },
        { role: 'Представитель стройконтроля', signer: (p?.repContractorQuality || p?.repContractor || '').trim(), basis: p?.repContractorQualityBasis || p?.repContractorBasis || undefined },
        { role: 'Застройщик / технический заказчик', signer: (p?.repDeveloper || '').trim(), basis: p?.repDeveloperBasis || undefined },
      ],
    },
  ];
  return buildDocx({ blocks });
}

const esc = (text: unknown) => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Печатная форма A4 протокола испытаний (PDF через печать браузера). */
export function buildTestReportPrintHtml(args: {
  record: TestReportRecord;
  evaluation: TestReportEvaluation;
  linkedActs?: readonly ExecutiveActRecord[];
  dateLabel?: string;
  docTemplate?: CustomerDocTemplate | null;
}): string {
  const { record, evaluation } = args;
  const printed = args.dateLabel ?? new Date().toLocaleDateString('ru-RU');
  const docTpl = resolveDocTemplate(args.docTemplate);
  const reqFields = docTpl.fields.testCustomerRequisites ? customerRequisiteFields(docTpl) : [];
  const testWording = splitWordingParagraphs(docTpl.testWording);
  const signingOrder = splitWordingParagraphs(docTpl.signingOrder);
  const headerNoteHtml = docTpl.headerNote
    ? `<div style="text-align:center;font-weight:700;font-size:10pt;margin-bottom:6px">${esc(docTpl.headerNote)}</div>`
    : '';
  const reqFieldsHtml = reqFields
    .map(req => `<tr><td>${esc(req.label)}</td><td>${esc(req.value)}</td></tr>`)
    .join('');
  const wordingHtml = testWording.length > 0
    ? `<h2>Дополнительные требования заказчика</h2>${testWording.map(line => `<p>${esc(line)}</p>`).join('')}`
    : '';
  const signingOrderHtml = signingOrder.length > 0
    ? `<h2>Порядок подписания и согласования</h2>${signingOrder.map(line => `<p>${esc(line)}</p>`).join('')}`
    : '';
  const metricsHtml = evaluation.metrics.length > 0
    ? evaluation.metrics.map(m => `<tr><td>${esc(m.label)}</td><td><b>${esc(m.value)}</b></td></tr>`).join('')
    : '<tr><td>Показатели не заполнены</td><td>—</td></tr>';
  const warningsHtml = docTpl.fields.testWarnings && evaluation.warnings.length > 0
    ? `<h2>Допущения и предупреждения</h2><ol>${evaluation.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ol>`
    : '';
  const verdictClass = evaluation.verdict === 'pass' ? 'ok' : evaluation.verdict === 'fail' ? 'bad' : 'info';
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Протокол испытаний № ${esc(record.protocolNumber)}</title>
<style>
@page { size: A4; margin: 14mm; }
body { font-family: "Times New Roman", serif; font-size: 10.5pt; line-height: 1.4; color: #111; margin: 0; }
.noprint { padding: 6px 0; }
.head { display: flex; justify-content: space-between; font-size: 9pt; color: #444; border-bottom: 1px solid #999; padding-bottom: 3px; margin-bottom: 8px; }
h1 { font-size: 15pt; text-align: center; margin: 4px 0 2px; }
.sub { text-align: center; font-size: 10pt; color: #333; margin-bottom: 12px; }
h2 { font-size: 11.5pt; margin: 12px 0 6px; border-bottom: 1px solid #bbb; padding-bottom: 2px; }
table { width: 100%; border-collapse: collapse; margin-bottom: 8px; font-size: 9.5pt; }
th, td { border: 1px solid #777; padding: 4px 6px; vertical-align: top; text-align: left; }
th { background: #eef2f7; font-weight: 600; }
table.fields td:first-child { width: 40%; font-weight: 600; background: #f3f5f8; }
td.${verdictClass} { background: ${evaluation.verdict === 'pass' ? '#d1fae5' : evaluation.verdict === 'fail' ? '#fee2e2' : '#f1f5f9'}; font-weight: 600; }
ol { margin: 4px 0 8px; padding-left: 20px; }
li { margin-bottom: 3px; }
.sign { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin-top: 22px; font-size: 9.5pt; }
.sign .line { border-bottom: 1px solid #333; height: 22px; margin-bottom: 3px; }
.sign .basis { font-size: 8.5pt; color: #555; min-height: 12px; }
@media print { .noprint { display: none; } }
</style></head><body>
<div class="noprint"><button onclick="window.print()" style="font-size:14px;padding:8px 14px">Печать / Сохранить в PDF</button></div>
<div class="head"><span>Инженерный офис PRO · протоколы испытаний</span><span>${esc(printed)}</span></div>
${headerNoteHtml}
<h1>ПРОТОКОЛ ИСПЫТАНИЙ № ${esc(record.protocolNumber)}</h1>
<div class="sub">${esc(TEST_REPORT_KIND_LABELS[record.kind])} · от ${esc(record.protocolDate)}</div>
<table class="fields">
<tr><td>Объект капитального строительства</td><td>${esc(record.objectName)}</td></tr>
${reqFieldsHtml}
<tr><td>Конструкция / элемент / оси</td><td>${esc(record.locationAxis || '—')}</td></tr>
<tr><td>Нормативное основание</td><td>${esc(record.normRef || '—')}</td></tr>
<tr><td>Лаборатория / исполнитель</td><td>${esc(record.labName || '—')}${record.performer ? ` · ${esc(record.performer)}` : ''}</td></tr>
<tr><td>Привязка к АОСР / АОУС</td><td>${esc(linkedActsText(record, args.linkedActs ?? []))}</td></tr>
<tr><td>Оценка результата</td><td class="${verdictClass}">${esc(evaluation.verdictLabel)} · ${esc(evaluation.headline)}</td></tr>
</table>
<h2>1. Результаты испытаний</h2>
<table><thead><tr><th>Показатель</th><th>Значение</th></tr></thead><tbody>${metricsHtml}</tbody></table>
<h2>2. Заключение</h2>
<p>${esc(record.conclusion.trim() || `${evaluation.verdictLabel}. ${evaluation.headline}`)}</p>
${record.note.trim() ? `<p>Примечание: ${esc(record.note.trim())}</p>` : ''}
${wordingHtml}
${signingOrderHtml}
${warningsHtml}
<div class="sign">
  <div>
    <div class="basis">Исполнитель испытаний / лаборант</div>
    <div class="line"></div>
    <div>${esc(record.performer || 'подпись, Ф.И.О.')}</div>
    <div class="basis">${esc(record.labName || 'лаборатория')}</div>
  </div>
  <div>
    <div class="basis">Представитель стройконтроля / заказчика</div>
    <div class="line"></div>
    <div>${esc('подпись, Ф.И.О.')}</div>
    <div class="basis">АОСР / АОУС приложен согласно реестру</div>
  </div>
</div>
</body></html>`;
}
