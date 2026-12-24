/** Canonical values use coherent SI units: m, m², m³, kg, N, Pa, kg/m³, s and rad. */
export type DimensionId = 'length' | 'area' | 'volume' | 'mass' | 'force' | 'pressure' | 'density' | 'time' | 'angle';
export interface UnitDefinition {
  id: string;
  dimension: DimensionId;
  symbol: string;
  name: string;
  /** Multiplier from this unit to the canonical SI unit. */
  factor: number;
}

const definitions: UnitDefinition[] = [
  { id: 'mm', dimension: 'length', symbol: 'мм', name: 'Миллиметр', factor: 0.001 },
  { id: 'cm', dimension: 'length', symbol: 'см', name: 'Сантиметр', factor: 0.01 },
  { id: 'm', dimension: 'length', symbol: 'м', name: 'Метр', factor: 1 },
  { id: 'km', dimension: 'length', symbol: 'км', name: 'Километр', factor: 1000 },
  { id: 'mm2', dimension: 'area', symbol: 'мм²', name: 'Квадратный миллиметр', factor: 1e-6 },
  { id: 'cm2', dimension: 'area', symbol: 'см²', name: 'Квадратный сантиметр', factor: 1e-4 },
  { id: 'm2', dimension: 'area', symbol: 'м²', name: 'Квадратный метр', factor: 1 },
  { id: 'ha', dimension: 'area', symbol: 'га', name: 'Гектар', factor: 10000 },
  { id: 'mm3', dimension: 'volume', symbol: 'мм³', name: 'Кубический миллиметр', factor: 1e-9 },
  { id: 'cm3', dimension: 'volume', symbol: 'см³', name: 'Кубический сантиметр', factor: 1e-6 },
  { id: 'l', dimension: 'volume', symbol: 'л', name: 'Литр', factor: 0.001 },
  { id: 'm3', dimension: 'volume', symbol: 'м³', name: 'Кубический метр', factor: 1 },
  { id: 'mg', dimension: 'mass', symbol: 'мг', name: 'Миллиграмм', factor: 1e-6 },
  { id: 'g', dimension: 'mass', symbol: 'г', name: 'Грамм', factor: 0.001 },
  { id: 'kg', dimension: 'mass', symbol: 'кг', name: 'Килограмм', factor: 1 },
  { id: 't', dimension: 'mass', symbol: 'т', name: 'Тонна', factor: 1000 },
  { id: 'N', dimension: 'force', symbol: 'Н', name: 'Ньютон', factor: 1 },
  { id: 'kN', dimension: 'force', symbol: 'кН', name: 'Килоньютон', factor: 1000 },
  { id: 'MN', dimension: 'force', symbol: 'МН', name: 'Меганьютон', factor: 1e6 },
  { id: 'Pa', dimension: 'pressure', symbol: 'Па', name: 'Паскаль', factor: 1 },
  { id: 'kPa', dimension: 'pressure', symbol: 'кПа', name: 'Килопаскаль', factor: 1000 },
  { id: 'MPa', dimension: 'pressure', symbol: 'МПа', name: 'Мегапаскаль', factor: 1e6 },
  { id: 'GPa', dimension: 'pressure', symbol: 'ГПа', name: 'Гигапаскаль', factor: 1e9 },
  { id: 'Nmm2', dimension: 'pressure', symbol: 'Н/мм²', name: 'Ньютон на квадратный миллиметр', factor: 1e6 },
  { id: 'kgm3', dimension: 'density', symbol: 'кг/м³', name: 'Килограмм на кубический метр', factor: 1 },
  { id: 'tm3', dimension: 'density', symbol: 'т/м³', name: 'Тонна на кубический метр', factor: 1000 },
  { id: 's', dimension: 'time', symbol: 'с', name: 'Секунда', factor: 1 },
  { id: 'min', dimension: 'time', symbol: 'мин', name: 'Минута', factor: 60 },
  { id: 'h', dimension: 'time', symbol: 'ч', name: 'Час', factor: 3600 },
  { id: 'day', dimension: 'time', symbol: 'сут', name: 'Сутки', factor: 86400 },
  { id: 'rad', dimension: 'angle', symbol: 'рад', name: 'Радиан', factor: 1 },
  { id: 'deg', dimension: 'angle', symbol: '°', name: 'Градус', factor: Math.PI / 180 },
];

export const UNITS: readonly UnitDefinition[] = Object.freeze(definitions);
export const DIMENSIONS: readonly { id: DimensionId; label: string }[] = [
  { id: 'length', label: 'Длина' }, { id: 'area', label: 'Площадь' }, { id: 'volume', label: 'Объём' },
  { id: 'mass', label: 'Масса' }, { id: 'force', label: 'Сила' }, { id: 'pressure', label: 'Давление / напряжение' },
  { id: 'density', label: 'Плотность' }, { id: 'time', label: 'Время' }, { id: 'angle', label: 'Угол' },
];

export function getUnits(dimension: DimensionId): UnitDefinition[] {
  return UNITS.filter(unit => unit.dimension === dimension);
}
export function getUnit(unitId: string): UnitDefinition | undefined {
  return UNITS.find(unit => unit.id === unitId);
}
export function toBase(value: number, unitId: string): number {
  const unit = getUnit(unitId);
  if (!unit) throw new RangeError(`Неизвестная единица измерения: ${unitId}`);
  if (!Number.isFinite(value)) throw new TypeError('Значение должно быть конечным числом.');
  const result = value * unit.factor;
  if (!Number.isFinite(result)) throw new RangeError('Результат преобразования выходит за допустимый числовой диапазон.');
  return result;
}
export function fromBase(value: number, unitId: string): number {
  const unit = getUnit(unitId);
  if (!unit) throw new RangeError(`Неизвестная единица измерения: ${unitId}`);
  if (!Number.isFinite(value)) throw new TypeError('Значение должно быть конечным числом.');
  const result = value / unit.factor;
  if (!Number.isFinite(result)) throw new RangeError('Результат преобразования выходит за допустимый числовой диапазон.');
  return result;
}
export function convert(value: number, fromUnitId: string, toUnitId: string): number {
  const from = getUnit(fromUnitId);
  const to = getUnit(toUnitId);
  if (!from) throw new RangeError(`Неизвестная единица измерения: ${fromUnitId}`);
  if (!to) throw new RangeError(`Неизвестная единица измерения: ${toUnitId}`);
  if (from.dimension !== to.dimension) throw new TypeError(`Несовместимые размерности: ${from.dimension} и ${to.dimension}.`);
  return fromBase(toBase(value, fromUnitId), toUnitId);
}
export function formatQuantity(value: number, precision = 3, locale = 'ru-RU'): string {
  if (!Number.isFinite(value)) return '—';
  if (!Number.isInteger(precision) || precision < 0 || precision > 12) throw new RangeError('Точность должна быть целым числом от 0 до 12.');
  return new Intl.NumberFormat(locale, { maximumFractionDigits: precision, minimumFractionDigits: 0, useGrouping: true }).format(value);
}
export function parseQuantity(input: string): number | null {
  const normalized = input.trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Русское склонение существительного после числа: 1 проект, 2 проекта, 5 проектов. */
export function pluralizeRu(count: number, one: string, few: string, many: string): string {
  const n = Math.abs(Math.trunc(Number.isFinite(count) ? count : 0));
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** Готовая подпись счётчика: «3 проекта», «1 объект», «12 элементов». */
export function countLabel(count: number, one: string, few: string, many: string): string {
  return `${Number.isFinite(count) ? count : 0} ${pluralizeRu(count, one, few, many)}`;
}
