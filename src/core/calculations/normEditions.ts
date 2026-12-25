import type { CalculationStep, CalculationTask } from './model';

/**
 * Справочник действующих редакций СП, применяемых расчётными модулями.
 * Ключ — обозначение без года издания («СП 63.13330»); редакция указана
 * справочно по данным модулей и подлежит сверке с разделом «Нормативная база».
 */
export const SP_EDITION_REGISTRY: Record<string, { edition: string; title: string }> = {
  'СП 2.13130': { edition: 'СП 2.13130.2020', title: 'Обеспечение огнестойкости объектов защиты' },
  'СП 10.13130': { edition: 'СП 10.13130.2020', title: 'Внутренний противопожарный водопровод' },
  'СП 14.13330': { edition: 'СП 14.13330.2018 (с изм.)', title: 'Строительство в сейсмических районах' },
  'СП 15.13330': { edition: 'СП 15.13330.2020 (с изм.)', title: 'Каменные и армокаменные конструкции' },
  'СП 16.13330': { edition: 'СП 16.13330.2017 (с изм.)', title: 'Стальные конструкции' },
  'СП 17.13330': { edition: 'СП 17.13330.2017 (с изм.)', title: 'Кровли' },
  'СП 20.13330': { edition: 'СП 20.13330.2016 (с изм.)', title: 'Нагрузки и воздействия' },
  'СП 22.13330': { edition: 'СП 22.13330.2016 (с изм.)', title: 'Основания зданий и сооружений' },
  'СП 24.13330': { edition: 'СП 24.13330.2021', title: 'Свайные фундаменты' },
  'СП 28.13330': { edition: 'СП 28.13330.2017 (с изм.)', title: 'Защита строительных конструкций от коррозии' },
  'СП 30.13330': { edition: 'СП 30.13330.2020', title: 'Внутренний водопровод и канализация зданий' },
  'СП 31.13330': { edition: 'СП 31.13330.2021', title: 'Водоснабжение. Наружные сети и сооружения' },
  'СП 44.13330': { edition: 'СП 44.13330.2011 (с изм.)', title: 'Административные и бытовые здания' },
  'СП 45.13330': { edition: 'СП 45.13330.2017', title: 'Земляные сооружения, основания и фундаменты' },
  'СП 48.13330': { edition: 'СП 48.13330.2019', title: 'Организация строительства' },
  'СП 50.13330': { edition: 'СП 50.13330.2024', title: 'Тепловая защита зданий' },
  'СП 60.13330': { edition: 'СП 60.13330.2020', title: 'Отопление, вентиляция и кондиционирование воздуха' },
  'СП 63.13330': { edition: 'СП 63.13330.2018 (с изм.)', title: 'Бетонные и железобетонные конструкции' },
  'СП 64.13330': { edition: 'СП 64.13330.2017 (с изм.)', title: 'Деревянные конструкции' },
  'СП 70.13330': { edition: 'СП 70.13330.2012 (с изм.)', title: 'Несущие и ограждающие конструкции' },
  'СП 76.13330': { edition: 'СП 76.13330.2016', title: 'Электротехнические устройства' },
  'СП 126.13330': { edition: 'СП 126.13330.2017', title: 'Геодезические работы в строительстве' },
  'СП 131.13330': { edition: 'СП 131.13330.2025', title: 'Строительная климатология' },
  'СП 164.1325800': { edition: 'СП 164.1325800.2014', title: 'Усиление железобетонных конструкций композитными материалами' },
  'СП 433.1325800': { edition: 'СП 433.1325800.2016', title: 'Огнезащита стальных конструкций' },
  'СП 468.1325800': { edition: 'СП 468.1325800.2019', title: 'Бетонные и железобетонные конструкции. Правила сохранения и восстановления' },
};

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
  /** Редакция с годом: «СП 63.13330.2018 (с изм.)». */
  edition: string;
  title: string;
  /** Пункты и ссылки, где документ применён в шагах расчёта. */
  clauses: string[];
  /** Статус проверки редакции по снимку/модулю. */
  status: string;
}

/**
 * Собирает перечень нормативных документов и их редакций для расчёта:
 * из снимка (normativeDocuments) и из ссылок шагов (clauseRef).
 */
export function collectNormEditions(
  task: Pick<CalculationTask, 'currentSnapshot' | 'inputs' | 'title'>,
): NormEditionUse[] {
  const snap = task.currentSnapshot;
  const map = new Map<string, NormEditionUse>();

  for (const doc of snap?.normativeDocuments ?? []) {
    const key = normalizeSpDesignation(doc.designation) ?? doc.designation;
    const reg = SP_EDITION_REGISTRY[key];
    map.set(key, {
      designation: key,
      edition: doc.edition?.trim() || reg?.edition || 'редакция не указана',
      title: reg?.title ?? '',
      clauses: [],
      status: VERIFICATION_LABELS[doc.verification] ?? (doc.verification?.trim() || 'Не проверен'),
    });
  }

  for (const step of snap?.steps ?? []) {
    const clauseRef = (step.clauseRef ?? '').trim();
    if (!clauseRef) continue;
    for (const key of extractSpDesignations(clauseRef)) {
      let entry = map.get(key);
      if (!entry) {
        const reg = SP_EDITION_REGISTRY[key];
        entry = {
          designation: key,
          edition: reg?.edition ?? 'редакция не указана — сверьте с нормативной базой',
          title: reg?.title ?? '',
          clauses: [],
          status: reg ? VERIFICATION_LABELS.derived : VERIFICATION_LABELS.unverified,
        };
        map.set(key, entry);
      }
      if (!entry.clauses.includes(clauseRef)) entry.clauses.push(clauseRef);
    }
  }

  for (const entry of map.values()) {
    if (entry.clauses.length === 0) {
      const fromTitle = extractSpDesignations(task.title ?? '');
      for (const key of fromTitle) {
        if (key === entry.designation) entry.clauses.push('упомянут в наименовании расчёта');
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
    for (const key of extractSpDesignations(step.clauseRef ?? '')) {
      if (found.has(key)) continue;
      const reg = SP_EDITION_REGISTRY[key];
      if (!reg) continue;
      found.set(key, { id: `sp:${key}`, designation: key, edition: reg.edition, verification: 'derived' });
    }
  }
  return [...found.values()];
}
