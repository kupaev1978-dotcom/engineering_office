import type { ElementType } from './model';
import type { ActFormTemplateId } from '../pto/acts';
import type { WorkUnitLabel } from '../pto/model';
import type { NoticeKind } from '../pto/notices';

/** Категория стартового набора (тип объекта). */
export type StarterKitCategory = 'industrial' | 'residential' | 'public' | 'infrastructure' | 'mep' | 'reconstruction';

export const STARTER_KIT_CATEGORIES: readonly { id: StarterKitCategory; label: string }[] = [
  { id: 'industrial', label: 'Промышленные' },
  { id: 'residential', label: 'Жилые' },
  { id: 'public', label: 'Общественные' },
  { id: 'infrastructure', label: 'Дороги и инфраструктура' },
  { id: 'mep', label: 'Инженерные сети' },
  { id: 'reconstruction', label: 'Реконструкция и ремонт' },
];

export const STARTER_KIT_CATEGORY_LABELS: Record<StarterKitCategory, string> = {
  industrial: 'Промышленные',
  residential: 'Жилые',
  public: 'Общественные',
  infrastructure: 'Дороги и инфраструктура',
  mep: 'Инженерные сети',
  reconstruction: 'Реконструкция и ремонт',
};

export interface StarterKitLevel {
  name: string;
  elevationMm: number;
}

export interface StarterKitElement {
  code: string;
  name: string;
  type: ElementType;
  /** Название уровня из `levels`, к которому привязан элемент. */
  level?: string | null;
}

export interface StarterKitWork {
  name: string;
  unit: WorkUnitLabel;
  quantity: number;
  /** Расценка за единицу, руб. */
  cost: number;
  durationDays: number;
  /** Состав звена, например «Бетонщики 6 чел.» — число чел. читается в трудоёмкость. */
  crew: string;
  /** Марка элемента из `elements`. */
  element?: string | null;
  /** Процент выполнения для демонстрации хода работ. */
  completedPercent?: number;
  note?: string;
}

export interface StarterKitKokk {
  ttkId: string;
  axis: string;
  element?: string | null;
}

export interface StarterKitAct {
  templateId: ActFormTemplateId;
  work: string;
  axis: string;
  element?: string | null;
  norm?: string;
}

export interface StarterKitBatch {
  materialName: string;
  supplier: string;
  batchNumber: string;
  quantity: number;
  unitLabel: WorkUnitLabel;
  targetClass?: string;
  strength7MPa?: number | null;
  strength28MPa?: number | null;
  element?: string | null;
}

export interface StarterKitRemark {
  remarkId: string;
  axis: string;
  element?: string | null;
}

export interface StarterKit {
  id: string;
  /** Шифр проекта по умолчанию (при совпадении добавляется суффикс). */
  code: string;
  name: string;
  category: StarterKitCategory;
  /** Тип объекта коротко: «Промышленное здание», «ИЖС», «Реконструкция»… */
  objectType: string;
  objectName: string;
  description: string;
  address: string;
  tags: readonly string[];
  building: { name: string; purpose: string };
  levels: readonly StarterKitLevel[];
  elements: readonly StarterKitElement[];
  works: readonly StarterKitWork[];
  /** Встроенные ТТК из библиотеки: идут в ППР и программу контроля качества. */
  ttkIds: readonly string[];
  kokk: readonly StarterKitKokk[];
  acts: readonly StarterKitAct[];
  batches?: readonly StarterKitBatch[];
  notices?: readonly NoticeKind[];
  remarks?: readonly StarterKitRemark[];
}

export const skLevel = (name: string, elevationMm: number): StarterKitLevel => ({ name, elevationMm });

export const skElement = (
  code: string,
  name: string,
  type: ElementType,
  level: string | null = null,
): StarterKitElement => ({ code, name, type, level });

export const skWork = (
  name: string,
  unit: WorkUnitLabel,
  quantity: number,
  cost: number,
  durationDays: number,
  crew: string,
  element: string | null = null,
  completedPercent = 0,
): StarterKitWork => ({ name, unit, quantity, cost, durationDays, crew, element, completedPercent });

export const skKokk = (ttkId: string, axis: string, element: string | null = null): StarterKitKokk => ({ ttkId, axis, element });

export const skAct = (
  templateId: ActFormTemplateId,
  work: string,
  axis: string,
  element: string | null = null,
  norm = '',
): StarterKitAct => ({ templateId, work, axis, element, norm });

export const skBatch = (
  materialName: string,
  supplier: string,
  batchNumber: string,
  quantity: number,
  unitLabel: WorkUnitLabel,
  options: { targetClass?: string; strength7MPa?: number | null; strength28MPa?: number | null; element?: string | null } = {},
): StarterKitBatch => ({
  materialName,
  supplier,
  batchNumber,
  quantity,
  unitLabel,
  targetClass: options.targetClass ?? '',
  strength7MPa: options.strength7MPa ?? null,
  strength28MPa: options.strength28MPa ?? null,
  element: options.element ?? null,
});

export const skRemark = (remarkId: string, axis: string, element: string | null = null): StarterKitRemark => ({ remarkId, axis, element });
