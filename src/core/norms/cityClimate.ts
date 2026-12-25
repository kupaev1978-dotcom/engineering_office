import {
  SP20_CITY_REGIONS,
  sp20SnowRegion,
  sp20WindRegion,
  type SnowRegionId,
  type WindRegionId,
  type Sp20CityRegion,
} from './sp20Regions';
import {
  SP131_2025_CITIES,
  type CityClimateSp131_2025,
  type ThermalHumidityZone,
} from '../field/buildingModules';
import type { SeismicityPoints } from '../structural/seismicSp14';

/**
 * Справочник климатических параметров по городам России:
 * снеговой и ветровой районы (СП 20.13330.2016), сейсмичность (СП 14.13330.2018),
 * температура холодной пятидневки, отопительный период, ГСОП и зона влажности (СП 131.13330.2025 / СП 50.13330.2024).
 * Данные справочные: на границе районов принимают больший, сейсмичность и климат уточняют по картам и изысканиям.
 */

/** Сейсмичность города в баллах: 6 означает «≤ 6» (вне сейсмоопасной зоны), 7/8/9 — расчётная балльность по картам СП 14. */
export type CitySeismicity = 6 | 7 | 8 | 9;

export interface CityClimateRecord {
  id: string;
  name: string;
  /** Название в справочнике СП 131, если отличается от канонического (например, «Кызыл-Озек (Горно-Алтайск)»). */
  altName?: string;
  region?: string;
  sp20Id?: string;
  sp131Id?: string;
  snowRegion?: SnowRegionId;
  sgKPa?: number;
  windRegion?: WindRegionId;
  w0KPa?: number;
  seismicityPoints: CitySeismicity;
  t5_092C?: number;
  zOt8Days?: number;
  tOt8C?: number;
  zOt10Days?: number;
  tOt10C?: number;
  /** ГСОП при t_в = 20 °C за период со среднесуточной t ≤ 8 °C, °C·сут. */
  gsop8At20C?: number;
  /** ГСОП при t_в = 20 °C за период со среднесуточной t ≤ 10 °C, °C·сут. */
  gsop10At20C?: number;
  phiColdMonthPct?: number;
  humidityZone?: ThermalHumidityZone;
  humidityZoneNote?: string;
  /** Исходная запись СП 131 (месячные температуры и давление пара для раздела 8 СП 50). */
  sp131?: CityClimateSp131_2025;
}

export const CITY_CLIMATE_SOURCE_NOTE =
  'Справочник объединяет данные СП 20.13330.2016 (снеговые и ветровые районы, табл. 10.1, 11.1 и прил. Е), '
  + 'СП 131.13330.2025 (температура наиболее холодной пятидневки 0,92, отопительный период при 8 и 10 °C, зона влажности, табл. 5.1, 7.1, 11.1) '
  + 'и ориентировочную сейсмичность по картам СП 14.13330.2018. Значения справочные: на границе районов принимают больший, '
  + 'сейсмичность, снег и ветер уточняют по картам СП 14 / СП 20 и данным местной метеостанции и изысканий.';

/** Нормализация названия города для сопоставления и поиска. */
export function normalizeCityName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[()]/g, ' ')
    .replace(/[-–—]/g, ' ')
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cityAliases(raw: string): string[] {
  const aliases = new Set<string>();
  const full = normalizeCityName(raw);
  if (full) aliases.add(full);
  const main = normalizeCityName(raw.split('(')[0] ?? '');
  if (main) aliases.add(main);
  const parenMatch = raw.match(/\(([^)]+)\)/);
  if (parenMatch?.[1]) {
    const inside = normalizeCityName(parenMatch[1]);
    if (inside) aliases.add(inside);
  }
  return [...aliases];
}

/**
 * Ориентировочная сейсмичность городов по картам СП 14.13330.2018 (карта A).
 * Города, не указанные здесь, отнесены к зоне ≤ 6 баллов.
 */
const SEISMICITY_BY_NAME: Readonly<Record<string, CitySeismicity>> = {
  'петропавловск камчатский': 9,
  'владикавказ': 8,
  'грозный': 8,
  'магас': 8,
  'назрань': 8,
  'махачкала': 8,
  'нальчик': 8,
  'черкесск': 8,
  'сочи': 8,
  'иркутск': 8,
  'улан удэ': 8,
  'чита': 8,
  'кызыл': 8,
  'южно сахалинск': 8,
  'ялта': 8,
  'владивосток': 7,
  'хабаровск': 7,
  'комсомольск на амуре': 7,
  'благовещенск': 7,
  'магадан': 7,
  'анадырь': 7,
  'горно алтайск': 7,
  'кызыл озек': 7,
  'абакан': 7,
  'братск': 7,
  'краснодар': 7,
  'новороссийск': 7,
  'майкоп': 7,
  'севастополь': 7,
  'симферополь': 7,
  'донецк': 7,
};

/** ГСОП = (t_в − t_от)·z_от по СП 131.13330 / СП 50.13330, °C·сут. */
export function cityGsop(tOtC: number, zOtDays: number, indoorTempC = 20): number {
  if (!Number.isFinite(tOtC) || !Number.isFinite(zOtDays) || !Number.isFinite(indoorTempC)) return 0;
  return Math.max(0, (indoorTempC - tOtC) * zOtDays);
}

export function cityClimateGsop(city: CityClimateRecord, indoorTempC = 20, period: 8 | 10 = 8): number | undefined {
  const tOt = period === 10 ? city.tOt10C : city.tOt8C;
  const zOt = period === 10 ? city.zOt10Days : city.zOt8Days;
  if (tOt === undefined || zOt === undefined) return undefined;
  return cityGsop(tOt, zOt, indoorTempC);
}

function makeRecord(sp20: Sp20CityRegion | undefined, sp131: CityClimateSp131_2025 | undefined): CityClimateRecord {
  if (!sp20 && !sp131) throw new Error('Для записи климатического справочника нужен город СП 20 или СП 131.');
  const name = sp20?.name ?? sp131!.name;
  const altName = sp20 && sp131 && sp131.name !== sp20.name ? sp131.name : undefined;
  const aliases = [
    ...(sp20 ? cityAliases(sp20.name) : []),
    ...(sp131 ? cityAliases(sp131.name) : []),
  ];
  const seismicityPoints = aliases
    .map(alias => SEISMICITY_BY_NAME[alias])
    .find((value): value is CitySeismicity => value !== undefined) ?? 6;
  const snow = sp20 ? sp20SnowRegion(sp20.snowRegion) : undefined;
  const wind = sp20 ? sp20WindRegion(sp20.windRegion) : undefined;
  const t5_092C = sp131?.t5_092C;
  const zOt8Days = sp131?.zOt8Days;
  const tOt8C = sp131?.tOt8C;
  const zOt10Days = sp131?.zOt10Days;
  const tOt10C = sp131?.tOt10C;
  const gsop8At20C = tOt8C !== undefined && zOt8Days !== undefined ? cityGsop(tOt8C, zOt8Days, 20) : undefined;
  const gsop10At20C = tOt10C !== undefined && zOt10Days !== undefined ? cityGsop(tOt10C, zOt10Days, 20) : undefined;
  return {
    id: sp20?.id ?? sp131!.id,
    name,
    altName,
    region: sp131?.region,
    sp20Id: sp20?.id,
    sp131Id: sp131?.id,
    snowRegion: sp20?.snowRegion,
    sgKPa: snow?.sgKPa,
    windRegion: sp20?.windRegion,
    w0KPa: wind?.w0KPa,
    seismicityPoints,
    t5_092C,
    zOt8Days,
    tOt8C,
    zOt10Days,
    tOt10C,
    gsop8At20C,
    gsop10At20C,
    phiColdMonthPct: sp131?.phiColdMonthPct,
    humidityZone: sp131?.humidityZone,
    humidityZoneNote: sp131?.humidityZoneNote,
    sp131,
  };
}

function buildCityClimate(): CityClimateRecord[] {
  const sp131ByAlias = new Map<string, CityClimateSp131_2025>();
  for (const city of SP131_2025_CITIES) {
    for (const alias of cityAliases(city.name)) {
      if (!sp131ByAlias.has(alias)) sp131ByAlias.set(alias, city);
    }
  }
  const usedSp131 = new Set<string>();
  const records: CityClimateRecord[] = [];
  for (const sp20 of SP20_CITY_REGIONS) {
    let matched: CityClimateSp131_2025 | undefined;
    for (const alias of cityAliases(sp20.name)) {
      const found = sp131ByAlias.get(alias);
      if (found) {
        matched = found;
        break;
      }
    }
    if (matched) usedSp131.add(matched.id);
    records.push(makeRecord(sp20, matched));
  }
  for (const sp131 of SP131_2025_CITIES) {
    if (usedSp131.has(sp131.id)) continue;
    records.push(makeRecord(undefined, sp131));
  }
  return records;
}

/** Объединённый справочник городов: СП 20 + СП 131 + сейсмичность СП 14. */
export const CITY_CLIMATE: readonly CityClimateRecord[] = buildCityClimate();

/** Города, для которых есть снеговой и ветровой районы СП 20. */
export const CITY_CLIMATE_WITH_SNOW_WIND: readonly CityClimateRecord[] = CITY_CLIMATE.filter(
  city => city.sgKPa !== undefined && city.w0KPa !== undefined,
);

/** Города, для которых есть климатические данные СП 131 (t₅, отопительный период, влажность). */
export const CITY_CLIMATE_WITH_SP131: readonly CityClimateRecord[] = CITY_CLIMATE.filter(
  city => city.t5_092C !== undefined && city.zOt8Days !== undefined && city.tOt8C !== undefined,
);

export function findCityClimate(id: string): CityClimateRecord | undefined {
  const key = id.trim();
  if (!key) return undefined;
  return CITY_CLIMATE.find(city => city.id === key || city.sp20Id === key || city.sp131Id === key);
}

/** Поиск города по названию, региону или псевдониму (без учёта регистра, ё/е, дефисов и скобок). */
export function searchCityClimate(
  query: string,
  options: readonly CityClimateRecord[] = CITY_CLIMATE,
): CityClimateRecord[] {
  const q = normalizeCityName(query);
  if (!q) return [...options];
  const exact = options.filter(city => {
    const names = [city.name, city.altName ?? '', city.sp131?.name ?? ''];
    return names.some(name => name && cityAliases(name).some(alias => alias === q));
  });
  if (exact.length) return exact;
  return options.filter(city => {
    const haystack = normalizeCityName(
      `${city.name} ${city.altName ?? ''} ${city.region ?? ''} ${city.sp131?.name ?? ''} ${city.sp20Id ?? ''} ${city.sp131Id ?? ''}`,
    );
    return haystack.includes(q);
  });
}

/** Расчётная балльность для калькулятора СП 14: для зоны ≤ 6 принимается минимальное 7 с оговоркой. */
export function effectiveSeismicityPoints(city: CityClimateRecord): SeismicityPoints {
  return city.seismicityPoints === 6 ? 7 : city.seismicityPoints;
}

export function citySeismicityLabel(points: CitySeismicity): string {
  return points === 6 ? '≤ 6' : String(points);
}

export function citySeismicityNote(city: CityClimateRecord): string {
  if (city.seismicityPoints === 6) {
    return `${city.name}: по картам СП 14.13330.2018 сейсмичность ≤ 6 баллов (вне сейсмоопасной зоны); `
      + 'в расчёте принято минимальное 7 баллов — уточните по картам СП 14 и изысканиям площадки.';
  }
  return `${city.name}: сейсмичность ${city.seismicityPoints} баллов (справочно по картам СП 14.13330.2018) — `
    + 'уточните по картам СП 14 и изысканиям площадки.';
}
