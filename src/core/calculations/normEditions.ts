import type { CalculationStep, CalculationTask } from './model';
import {
  NORM_CATALOG,
  NORM_CATALOG_ACTUALITY_LABEL,
  extractNormReferences,
  findNormCatalogEntry,
  formatNormDate,
  formatNormEdition,
  getCurrentNormCatalogEntry,
  type NormCatalogEntry,
} from '../norms/normCatalog';

export interface SpEditionRegistryEntry {
  /** Действующая редакция с учётом изменений: «СП 63.13330.2018 (с Изм. № 1, 2)». */
  edition: string;
  title: string;
  designation: string;
  status: NormCatalogEntry['status'];
  verified: boolean;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  supersededBy?: string;
  amendmentsSummary: string;
}

/**
 * Справочник действующих редакций СП, применяемых расчётными модулями.
 * Строится из встроенного каталога нормативной базы (актуальность 25.12.2026).
 * Ключ — обозначение без года издания («СП 63.13330»).
 */
export const SP_EDITION_REGISTRY: Record<string, SpEditionRegistryEntry> = (() => {
  const registry: Record<string, SpEditionRegistryEntry> = {};
  for (const item of NORM_CATALOG) {
    if (item.type !== 'SP' || registry[item.key]) continue;
    const current = getCurrentNormCatalogEntry(item.key);
    if (!current) continue;
    registry[item.key] = {
      edition: formatNormEdition(current),
      title: current.title,
      designation: current.designation,
      status: current.status,
      verified: current.verified,
      effectiveFrom: current.effectiveFrom,
      effectiveTo: current.effectiveTo,
      supersededBy: current.supersededBy,
      amendmentsSummary: current.amendments.map(a => a.number ? `Изм. № ${a.number}` : (a.order ?? '')).filter(Boolean).join('; '),
    };
  }
  return registry;
})();

const VERIFICATION_LABELS: Record<string, string> = {
  verified: 'Проверен',
  unverified: 'Не проверен',
  superseded: 'Заменён',
  derived: 'Справочно (редакция по модулю)',
};

const SP_PATTERN = /СП\s*(\d+(?:\.\d+)?)(?:\.(\d{4}))?/gi;

/** Нормализует обозначение СП без года издания: «СП 63.13330.2018 п. 8.1.8» → «СП 63.13330». */
export function normalizeSpDesignation(value: string): string | null {
  const match = value.match(/СП\s*(\d+(?:\.\d+)?)(?:\.(\d{4}))?/i);
  return match ? `СП ${match[1]}` : null;
}

/** Извлекает все обозначения СП из строки ссылки на норму. */
export function extractSpDesignations(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(SP_PATTERN)) {
    found.add(`СП ${match[1]}`);
  }
  return [...found];
}

export interface NormEditionUse {
  /** Обозначение без года: «СП 63.13330». */
  designation: string;
  /** Редакция с учётом изменений: «СП 63.13330.2018 (с Изм. № 1, 2)». */
  edition: string;
  title: string;
  /** Пункты и ссылки, где документ применён в шагах расчёта. */
  clauses: string[];
  /** Статус проверки редакции по снимку/модулю. */
  status: string;
  /** Машиночитаемый статус: действует, заменён, устаревшая редакция или требует сверки. */
  statusCode?: 'active' | 'superseded' | 'outdated' | 'unverified';
  /** Действующая редакция по каталогу (если в расчёте указана устаревшая). */
  currentEdition?: string;
  /** Текст предупреждения о замене/устаревшей редакции. */
  warning?: string;
}

interface ResolvedReference {
  key: string;
  entry: NormCatalogEntry | null;
  current: NormCatalogEntry | null;
  statusCode: 'active' | 'superseded' | 'outdated' | 'unverified' | null;
  warning: string | null;
  /** Обозначение заменяющего документа, если ссылка устарела или заменена. */
  replacement?: string | null;
}

function withYear(key: string, year: string): string {
  return key.startsWith('ГОСТ') ? `${key}-${year}` : `${key}.${year}`;
}

function replacementOf(resolved: ResolvedReference): string | undefined {
  if (resolved.statusCode === 'outdated') return resolved.current?.designation;
  return resolved.replacement ?? undefined;
}

function resolveReference(key: string, year: string | null, designation: string): ResolvedReference {
  const current = getCurrentNormCatalogEntry(key);
  if (!current) return { key, entry: null, current: null, statusCode: null, warning: null };
  const exact = year ? findNormCatalogEntry(designation) : current;
  if (exact && (exact.status === 'superseded' || exact.status === 'cancelled')) {
    const replacement = exact.supersededBy ?? (current.designation !== exact.designation ? current.designation : null);
    const replacementEntry = replacement ? findNormCatalogEntry(replacement) : null;
    const sinceDate = replacementEntry?.effectiveFrom ?? (current.designation !== exact.designation ? current.effectiveFrom : null);
    const since = sinceDate ? ` (действует с ${formatNormDate(sinceDate)})` : '';
    return {
      key,
      entry: exact,
      current,
      statusCode: 'superseded',
      replacement,
      warning: `Документ ${exact.designation} заменён${exact.supersededBy ? ` на ${exact.supersededBy}` : ''}${since}; в расчёте использована недействующая редакция — ${replacement ? `обновите ссылки и пересчитайте по ${replacement}` : 'обновите ссылки на действующую редакцию'}.`,
    };
  }
  if (exact && exact.designation !== current.designation) {
    return {
      key,
      entry: exact,
      current,
      statusCode: 'outdated',
      replacement: current.designation,
      warning: `В расчёте указана редакция ${exact.designation}; действующая редакция — ${formatNormEdition(current)}${current.effectiveFrom ? ` (введена ${formatNormDate(current.effectiveFrom)})` : ''}. Обновите ссылки и пересчитайте по действующей редакции.`,
    };
  }
  if (!exact && year && current.designation !== designation) {
    return {
      key,
      entry: null,
      current,
      statusCode: 'outdated',
      replacement: current.designation,
      warning: `В расчёте указана редакция ${designation}; действующая редакция — ${formatNormEdition(current)}${current.effectiveFrom ? ` (введена ${formatNormDate(current.effectiveFrom)})` : ''}. Обновите ссылки и пересчитайте по действующей редакции.`,
    };
  }
  const entry = exact ?? current;
  return {
    key,
    entry,
    current,
    statusCode: entry.verified ? 'active' : 'unverified',
    warning: null,
    replacement: null,
  };
}

/** Годы редакций, упомянутые в строке (например, «СП 131.13330.2020» или «2020»). */
function extractEditionYear(text: string): string | null {
  const match = text.match(/\b((?:19|20)\d{2})\b/);
  return match ? match[1] : null;
}

/** Собирает предупреждения о заменённых и устаревших редакциях, использованных в расчёте. */
export function collectNormWarnings(
  task: Pick<CalculationTask, 'currentSnapshot' | 'inputs' | 'title'>,
): string[] {
  const warnings = new Set<string>();
  const snap = task.currentSnapshot;

  const compactText = (value: string) => value.toLowerCase().replace(/[\s.\-–—]/g, '');
  const stepsText = (snap?.steps ?? []).map(step => step.clauseRef ?? '').join(' ');
  const considerWithReplacementCheck = (refs: ReturnType<typeof extractNormReferences>, sourceText: string) => {
    const compactSource = compactText(sourceText);
    for (const ref of refs) {
      const resolved = resolveReference(ref.key, ref.year, ref.designation);
      if (!resolved.warning) continue;
      const replacement = replacementOf(resolved);
      if (replacement) {
        const replacementRef = extractNormReferences(replacement)[0];
        if (replacementRef && compactSource.includes(compactText(replacementRef.designation))) continue;
      }
      warnings.add(resolved.warning);
    }
  };

  for (const doc of snap?.normativeDocuments ?? []) {
    const text = `${doc.designation} ${doc.edition ?? ''}`;
    const refs = extractNormReferences(text);
    for (const ref of refs) {
      let { year, designation } = ref;
      if (!year) {
        const editionYear = extractEditionYear(doc.edition ?? '');
        if (editionYear && findNormCatalogEntry(withYear(ref.key, editionYear))) {
          year = editionYear;
          designation = withYear(ref.key, editionYear);
        }
      }
      const resolved = resolveReference(ref.key, year, designation);
      if (!resolved.warning) continue;
      const replacement = replacementOf(resolved);
      if (replacement) {
        const replacementRef = extractNormReferences(replacement)[0];
        if (replacementRef && compactText(stepsText).includes(compactText(replacementRef.designation))) continue;
      }
      warnings.add(resolved.warning);
    }
  }

  for (const step of snap?.steps ?? []) {
    const clauseRef = (step.clauseRef ?? '').trim();
    if (!clauseRef) continue;
    considerWithReplacementCheck(extractNormReferences(clauseRef), clauseRef);
  }

  considerWithReplacementCheck(extractNormReferences(task.title ?? ''), task.title ?? '');

  return [...warnings];
}

function statusForEntry(entry: NormCatalogEntry, resolved: ResolvedReference): { status: string; statusCode: NormEditionUse['statusCode'] } {
  if (resolved.statusCode === 'superseded') {
    const target = replacementOf(resolved);
    return { status: target ? `Заменён — действует ${target}` : 'Заменён', statusCode: 'superseded' };
  }
  if (resolved.statusCode === 'outdated' && resolved.current) {
    return { status: `Устаревшая редакция — действует ${resolved.current.designation}`, statusCode: 'outdated' };
  }
  if (resolved.statusCode === 'unverified' || !entry.verified) {
    return { status: `Справочно (требует сверки, каталог от ${NORM_CATALOG_ACTUALITY_LABEL})`, statusCode: 'unverified' };
  }
  return { status: `Справочно (каталог от ${NORM_CATALOG_ACTUALITY_LABEL})`, statusCode: 'active' };
}

/**
 * Собирает перечень нормативных документов и их редакций для расчёта:
 * из снимка (normativeDocuments) и из ссылок шагов (clauseRef).
 * Редакции выводятся с учётом изменений по встроенному каталогу нормативной базы.
 */
export function collectNormEditions(
  task: Pick<CalculationTask, 'currentSnapshot' | 'inputs' | 'title'>,
): NormEditionUse[] {
  const snap = task.currentSnapshot;
  const map = new Map<string, NormEditionUse>();

  for (const doc of snap?.normativeDocuments ?? []) {
    const refs = extractNormReferences(`${doc.designation} ${doc.edition ?? ''}`);
    const ref = refs[0];
    const key = ref?.key ?? normalizeSpDesignation(doc.designation) ?? doc.designation;
    let year = ref?.year ?? null;
    let designation = ref?.designation ?? doc.designation;
    if (ref && !year) {
      const editionYear = extractEditionYear(doc.edition ?? '');
      if (editionYear && findNormCatalogEntry(withYear(ref.key, editionYear))) {
        year = editionYear;
        designation = withYear(ref.key, editionYear);
      }
    }
    const resolved = ref ? resolveReference(ref.key, year, designation) : { key, entry: null, current: null, statusCode: null, warning: null };
    const entry = resolved.entry ?? resolved.current;
    const statusBase = VERIFICATION_LABELS[doc.verification] ?? (doc.verification?.trim() || 'Не проверен');
    let status = statusBase;
    let statusCode: NormEditionUse['statusCode'];
    let warning: string | undefined;
    if (resolved.statusCode === 'superseded' || resolved.statusCode === 'outdated') {
      const target = replacementOf(resolved);
      status = resolved.statusCode === 'superseded'
        ? (target ? `Заменён — действует ${target}` : 'Заменён')
        : `Устаревшая редакция — действует ${target ?? 'новая редакция'}`;
      statusCode = resolved.statusCode;
      warning = resolved.warning ?? undefined;
    } else if (doc.verification === 'derived' && entry) {
      const info = statusForEntry(entry, resolved);
      status = info.status;
      statusCode = info.statusCode;
    } else if (doc.verification === 'verified') {
      statusCode = 'active';
    } else if (doc.verification === 'superseded') {
      statusCode = 'superseded';
    } else {
      statusCode = entry ? (entry.verified ? 'active' : 'unverified') : 'unverified';
    }
    map.set(key, {
      designation: key,
      edition: doc.edition?.trim() || (entry ? formatNormEdition(entry) : 'редакция не указана'),
      title: entry?.title ?? '',
      clauses: [],
      status,
      statusCode,
      currentEdition: resolved.current ? formatNormEdition(resolved.current) : undefined,
      warning,
    });
  }

  for (const step of snap?.steps ?? []) {
    const clauseRef = (step.clauseRef ?? '').trim();
    if (!clauseRef) continue;
    for (const ref of extractNormReferences(clauseRef)) {
      const resolved = resolveReference(ref.key, ref.year, ref.designation);
      const entry = resolved.entry ?? resolved.current;
      let use = map.get(ref.key);
      if (!use) {
        let edition: string;
        if (resolved.statusCode === 'superseded' && resolved.entry) edition = formatNormEdition(resolved.entry);
        else if (resolved.current) edition = formatNormEdition(resolved.current);
        else edition = 'редакция не указана — сверьте с нормативной базой';
        const statusInfo = entry
          ? statusForEntry(entry, resolved)
          : { status: VERIFICATION_LABELS.unverified, statusCode: 'unverified' as const };
        use = {
          designation: ref.key,
          edition,
          title: entry?.title ?? '',
          clauses: [],
          status: statusInfo.status,
          statusCode: statusInfo.statusCode,
          currentEdition: resolved.current ? formatNormEdition(resolved.current) : undefined,
          warning: resolved.warning ?? undefined,
        };
        map.set(ref.key, use);
      }
      if (!use.clauses.includes(clauseRef)) use.clauses.push(clauseRef);
      if (use && (resolved.statusCode === 'superseded' || resolved.statusCode === 'outdated') && use.statusCode !== resolved.statusCode) {
        const target = replacementOf(resolved);
        use.status = resolved.statusCode === 'superseded'
          ? (target ? `Заменён — действует ${target}` : 'Заменён')
          : `Устаревшая редакция — действует ${target ?? 'новая редакция'}`;
        use.statusCode = resolved.statusCode;
        use.warning = resolved.warning ?? use.warning;
        use.currentEdition = resolved.current ? formatNormEdition(resolved.current) : use.currentEdition;
        if (resolved.entry) use.edition = formatNormEdition(resolved.entry);
      }
    }
  }

  for (const entry of map.values()) {
    if (entry.clauses.length === 0) {
      const fromTitle = extractNormReferences(task.title ?? '');
      for (const ref of fromTitle) {
        if (ref.key === entry.designation) entry.clauses.push('упомянут в наименовании расчёта');
      }
    }
  }

  return [...map.values()].sort((a, b) => a.designation.localeCompare(b.designation, 'ru'));
}

/** Документы для снимка (normativeDocuments), выведенные из пунктов норм шагов расчёта. */
export function deriveNormDocumentsFromSteps(
  steps: readonly CalculationStep[],
): Array<{ id: string; designation: string; edition: string; verification: string }> {
  const found = new Map<string, { id: string; designation: string; edition: string; verification: string }>();
  for (const step of steps) {
    for (const ref of extractNormReferences(step.clauseRef ?? '')) {
      if (found.has(ref.key)) continue;
      const target = ref.year
        ? findNormCatalogEntry(ref.designation) ?? getCurrentNormCatalogEntry(ref.key)
        : getCurrentNormCatalogEntry(ref.key);
      if (!target) continue;
      found.set(ref.key, {
        id: `${target.type === 'SP' ? 'sp' : 'gost'}:${ref.key}`,
        designation: ref.key,
        edition: formatNormEdition(target),
        verification: 'derived',
      });
    }
  }
  return [...found.values()];
}
