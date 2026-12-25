import type { CalculationTask } from './model';
import { getCalculationVerificationSummary } from './operations';
import { runVerificationBenchmarkSuite, type VerificationBenchmarkCase, type VerificationBenchmarkSuiteReport } from './verificationBenchmarks';
import { collectNormEditions, collectNormWarnings, type NormEditionUse } from './normEditions';

export interface VerificationBenchmarkRef {
  id: string;
  domain: VerificationBenchmarkCase['domain'];
  title: string;
  referenceSource: string;
  passed: boolean;
}

export interface ReportScopeSummary {
  verification: ReturnType<typeof getCalculationVerificationSummary>;
  normEditions: NormEditionUse[];
  /** Предупреждения о выходе параметров за область применимости формул и таблиц. */
  scopeWarnings: string[];
  /** Допущения и оценочный характер методики (из предупреждений модуля). */
  methodNotes: string[];
  /** Верификационные эталоны, соответствующие расчётному ядру модуля. */
  benchmarks: VerificationBenchmarkRef[];
}

const asNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
};

let benchmarkCache: VerificationBenchmarkSuiteReport | null = null;
function benchmarkSuite(): VerificationBenchmarkSuiteReport | null {
  if (!benchmarkCache) {
    try {
      benchmarkCache = runVerificationBenchmarkSuite();
    } catch {
      return null;
    }
  }
  return benchmarkCache;
}

function benchmarkDomainsFor(task: CalculationTask): Array<VerificationBenchmarkCase['domain']> {
  const src = `${task.moduleId} ${task.title}`.toLowerCase();
  const domains = new Set<VerificationBenchmarkCase['domain']>();
  if (/теплорасч|теплотех|теплопотер|heat-loss|building-thermal|50\.13330|сп\s*50/.test(src)) domains.add('thermal-sp50');
  if (/beam-bending|балк|beam/.test(src) && !/рама|frame/.test(src)) domains.add('beam-euler');
  if (/frame-2d|рама|frame/.test(src)) domains.add('frame-2d');
  if (/axial|осев|ферм/.test(src)) domains.add('axial-truss');
  if (/steel|сп\s*16|16\.13330|buckl|устойчив|внецентр|сталь/.test(src)) domains.add('stability-sp16');
  if (/rc-slab|designer-rc-slab|сп\s*63.*плит|плит.*сп\s*63/.test(src)) domains.add('rc-slab');
  if (/rc-column|designer-rc-column|сп\s*63.*колонн|колонн.*сп\s*63/.test(src)) domains.add('rc-column');
  if (/masonry|кладк|сп\s*15|15\.13330/.test(src)) domains.add('masonry-sp15');
  if (/footing-bearing|foundation|фундамент|подошв|основан|сп\s*22|22\.13330/.test(src)) domains.add('foundation-sp22');
  if (/fire-resistance|огнест|2\.13130|468\.1325800|433\.1325800/.test(src)) domains.add('fire-sp2');
  if (/ventilation|вентиляц|воздухообмен|60\.13330/.test(src)) domains.add('ventilation-sp60');
  return [...domains];
}

/** Верификационные эталоны, закреплённые за расчётным модулем (библиотека самопроверки ядра). */
export function findVerificationBenchmarks(task: CalculationTask): VerificationBenchmarkRef[] {
  const domains = benchmarkDomainsFor(task);
  if (domains.length === 0) return [];
  const suite = benchmarkSuite();
  if (!suite) return [];
  return suite.cases
    .filter(item => domains.includes(item.domain))
    .map(item => ({ id: item.id, domain: item.domain, title: item.title, referenceSource: item.referenceSource, passed: item.passed }));
}

const SCOPE_MESSAGE_PATTERN = /(вне области|не применим|неприменим|вне табличн|коротк|не сертифицирован|выше 12 этажей|приближ[её]нн|за пределами)/i;

/**
 * Предупреждения о выходе за область применимости: явные критерии для модулей,
 * где область применения задана таблицами/формулами, плюс сообщения модуля
 * о приближениях и ограничениях методики.
 */
export function assessScopeWarnings(task: CalculationTask): string[] {
  const snap = task.currentSnapshot;
  const inputs = new Map((snap?.inputs ?? task.inputs).map(item => [item.key, item] as const));
  const out: string[] = [];
  const src = `${task.moduleId} ${task.title}`.toLowerCase();

  if (/seismic|сейсм/.test(src)) {
    const floors = asNumber(inputs.get('floors')?.value);
    const floorHeight = asNumber(inputs.get('floorHeight')?.value);
    if (floors !== null && (floors > 16 || (floorHeight !== null && floors * floorHeight > 60))) {
      const height = floorHeight !== null ? `, H = ${(floors * floorHeight).toFixed(1)} м` : '';
      out.push(`Вне области применимости упрощённой консольной методики первого тона по СП 14.13330: ${floors} эт.${height} (ориентир — до 16 этажей и 60 м) — требуется расчёт по пространственной модели и спектрам.`);
    }
    const t1 = asNumber(snap?.results.find(r => r.key === 'T1')?.value);
    if (t1 !== null && t1 > 2) {
      out.push(`Период основного тона T₁ = ${t1.toFixed(2)} с > 2 с — коэффициент динамичности принят по спаду спектра; уточните по рисунку 5.3 СП 14.13330.`);
    }
  }

  if (/fire|огнест/.test(src)) {
    const thickness = asNumber(inputs.get('thickness')?.value);
    const axis = asNumber(inputs.get('axis')?.value);
    const thicknessLabel = String(inputs.get('thickness')?.label ?? '');
    if (thickness !== null && axis !== null) {
      const isSlab = /плит/i.test(thicknessLabel);
      const maxSection = isSlab ? 175 : 450;
      const maxAxis = isSlab ? 45 : 55;
      if (thickness > maxSection || axis > maxAxis) {
        out.push(`Толщина/размер сечения ${thickness} мм и защитный слой a = ${axis} мм выходят за табличный диапазон СП 468.1325800.2019 (${isSlab ? 'плита' : 'колонна'}: h ≤ ${maxSection} мм, a ≤ ${maxAxis} мм) — предел принят по верхней границе таблицы.`);
      }
    }
    const area = asNumber(inputs.get('area')?.value);
    const perimeter = asNumber(inputs.get('perimeter')?.value);
    if (area !== null && perimeter !== null && perimeter > 0) {
      const reducedThickness = (10 * area) / perimeter;
      if (reducedThickness > 20) {
        out.push(`Приведённая толщина металла t_пр = ${reducedThickness.toFixed(1)} мм > 20 мм — за пределами табличной аппроксимации СП 2.13130 / СП 433.1325800.2019; уточните по сертификату огнезащиты.`);
      }
    }
  }

  for (const message of snap?.messages ?? []) {
    if (message.severity === 'info') continue;
    if (SCOPE_MESSAGE_PATTERN.test(message.message)) out.push(message.message);
  }

  for (const warning of collectNormWarnings(task)) out.push(warning);

  return [...new Set(out)];
}

/** Допущения методики: предупреждения модуля об оценочном характере и принятых упрощениях. */
export function extractMethodNotes(task: CalculationTask): string[] {
  const scope = new Set(assessScopeWarnings(task));
  const notes: string[] = [];
  for (const message of task.currentSnapshot?.messages ?? []) {
    if (message.severity === 'info') continue;
    if (scope.has(message.message)) continue;
    if (/оценочн|упрощ[её]н|принят[оа]\s|допущен/i.test(message.message) && !/НЕ ПРОХОДИТ/.test(message.message)) {
      notes.push(message.message);
    }
  }
  return [...new Set(notes)];
}

/** Сводка для отчёта: статус, редакции СП, границы применимости и эталоны. */
export function buildReportScopeSummary(task: CalculationTask): ReportScopeSummary {
  return {
    verification: getCalculationVerificationSummary(task),
    normEditions: collectNormEditions(task),
    scopeWarnings: assessScopeWarnings(task),
    methodNotes: extractMethodNotes(task),
    benchmarks: findVerificationBenchmarks(task),
  };
}
