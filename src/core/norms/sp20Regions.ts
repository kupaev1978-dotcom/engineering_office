/**
 * Снеговые и ветровые районы по СП 20.13330.2016 (табл. 10.1, 11.1, карты приложения Е).
 * Значения районов по городам — справочные; на границе районов принимают больший,
 * для горных и прибрежных пунктов уточняют по картам и данным метеостанции.
 */

export type SnowRegionId = 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII' | 'VIII';
export type WindRegionId = 'Ia' | 'I' | 'II' | 'III' | 'IV' | 'V' | 'VI' | 'VII';

export interface SnowRegionSpec {
  id: SnowRegionId;
  sgKPa: number;
  sgKgM2: number;
}

export interface WindRegionSpec {
  id: WindRegionId;
  w0KPa: number;
  w0KgM2: number;
}

/** Таблица 10.1 СП 20.13330.2016: нормативное значение веса снегового покрова Sg. */
export const SP20_SNOW_REGIONS: readonly SnowRegionSpec[] = [
  { id: 'I', sgKPa: 0.5, sgKgM2: 50 },
  { id: 'II', sgKPa: 1.0, sgKgM2: 100 },
  { id: 'III', sgKPa: 1.5, sgKgM2: 150 },
  { id: 'IV', sgKPa: 2.0, sgKgM2: 200 },
  { id: 'V', sgKPa: 2.5, sgKgM2: 250 },
  { id: 'VI', sgKPa: 3.0, sgKgM2: 300 },
  { id: 'VII', sgKPa: 3.5, sgKgM2: 350 },
  { id: 'VIII', sgKPa: 4.0, sgKgM2: 400 },
];

/** Таблица 11.1 СП 20.13330.2016: нормативное значение ветрового давления W0. */
export const SP20_WIND_REGIONS: readonly WindRegionSpec[] = [
  { id: 'Ia', w0KPa: 0.17, w0KgM2: 17 },
  { id: 'I', w0KPa: 0.23, w0KgM2: 23 },
  { id: 'II', w0KPa: 0.30, w0KgM2: 30 },
  { id: 'III', w0KPa: 0.38, w0KgM2: 38 },
  { id: 'IV', w0KPa: 0.48, w0KgM2: 48 },
  { id: 'V', w0KPa: 0.60, w0KgM2: 60 },
  { id: 'VI', w0KPa: 0.73, w0KgM2: 73 },
  { id: 'VII', w0KPa: 0.85, w0KgM2: 85 },
];

export interface Sp20CityRegion {
  id: string;
  name: string;
  snowRegion: SnowRegionId;
  windRegion: WindRegionId;
}

export const SP20_CITY_REGIONS: readonly Sp20CityRegion[] = [
  { id: 'abakan', name: 'Абакан', snowRegion: 'II', windRegion: 'III' },
  { id: 'anadyr', name: 'Анадырь', snowRegion: 'IV', windRegion: 'VI' },
  { id: 'arkhangelsk', name: 'Архангельск', snowRegion: 'IV', windRegion: 'II' },
  { id: 'astrakhan', name: 'Астрахань', snowRegion: 'I', windRegion: 'III' },
  { id: 'barnaul', name: 'Барнаул', snowRegion: 'IV', windRegion: 'III' },
  { id: 'belgorod', name: 'Белгород', snowRegion: 'III', windRegion: 'II' },
  { id: 'birobidzhan', name: 'Биробиджан', snowRegion: 'II', windRegion: 'III' },
  { id: 'blagoveshchensk', name: 'Благовещенск', snowRegion: 'I', windRegion: 'III' },
  { id: 'bryansk', name: 'Брянск', snowRegion: 'III', windRegion: 'I' },
  { id: 'veliky-novgorod', name: 'Великий Новгород', snowRegion: 'III', windRegion: 'I' },
  { id: 'vladivostok', name: 'Владивосток', snowRegion: 'II', windRegion: 'IV' },
  { id: 'vladikavkaz', name: 'Владикавказ', snowRegion: 'II', windRegion: 'III' },
  { id: 'vladimir', name: 'Владимир', snowRegion: 'IV', windRegion: 'I' },
  { id: 'volgograd', name: 'Волгоград', snowRegion: 'II', windRegion: 'III' },
  { id: 'vologda', name: 'Вологда', snowRegion: 'IV', windRegion: 'I' },
  { id: 'voronezh', name: 'Воронеж', snowRegion: 'III', windRegion: 'II' },
  { id: 'gorno-altaysk', name: 'Горно-Алтайск', snowRegion: 'IV', windRegion: 'III' },
  { id: 'grozny', name: 'Грозный', snowRegion: 'II', windRegion: 'III' },
  { id: 'ekaterinburg', name: 'Екатеринбург', snowRegion: 'III', windRegion: 'I' },
  { id: 'ivanovo', name: 'Иваново', snowRegion: 'IV', windRegion: 'I' },
  { id: 'izhevsk', name: 'Ижевск', snowRegion: 'V', windRegion: 'I' },
  { id: 'irkutsk', name: 'Иркутск', snowRegion: 'II', windRegion: 'III' },
  { id: 'yoshkar-ola', name: 'Йошкар-Ола', snowRegion: 'IV', windRegion: 'I' },
  { id: 'kazan', name: 'Казань', snowRegion: 'IV', windRegion: 'II' },
  { id: 'kaliningrad', name: 'Калининград', snowRegion: 'II', windRegion: 'II' },
  { id: 'kaluga', name: 'Калуга', snowRegion: 'III', windRegion: 'I' },
  { id: 'kemerovo', name: 'Кемерово', snowRegion: 'IV', windRegion: 'III' },
  { id: 'kirov', name: 'Киров', snowRegion: 'V', windRegion: 'I' },
  { id: 'kostroma', name: 'Кострома', snowRegion: 'IV', windRegion: 'I' },
  { id: 'krasnodar', name: 'Краснодар', snowRegion: 'II', windRegion: 'IV' },
  { id: 'krasnoyarsk', name: 'Красноярск', snowRegion: 'III', windRegion: 'III' },
  { id: 'kurgan', name: 'Курган', snowRegion: 'III', windRegion: 'II' },
  { id: 'kursk', name: 'Курск', snowRegion: 'III', windRegion: 'II' },
  { id: 'kyzyl', name: 'Кызыл', snowRegion: 'I', windRegion: 'I' },
  { id: 'lipetsk', name: 'Липецк', snowRegion: 'III', windRegion: 'II' },
  { id: 'magadan', name: 'Магадан', snowRegion: 'IV', windRegion: 'V' },
  { id: 'magas', name: 'Магас', snowRegion: 'II', windRegion: 'III' },
  { id: 'magnitogorsk', name: 'Магнитогорск', snowRegion: 'III', windRegion: 'III' },
  { id: 'maykop', name: 'Майкоп', snowRegion: 'II', windRegion: 'II' },
  { id: 'makhachkala', name: 'Махачкала', snowRegion: 'II', windRegion: 'V' },
  { id: 'moscow', name: 'Москва', snowRegion: 'III', windRegion: 'I' },
  { id: 'murmansk', name: 'Мурманск', snowRegion: 'V', windRegion: 'IV' },
  { id: 'naberezhnye-chelny', name: 'Набережные Челны', snowRegion: 'IV', windRegion: 'II' },
  { id: 'nalchik', name: 'Нальчик', snowRegion: 'II', windRegion: 'III' },
  { id: 'naryan-mar', name: 'Нарьян-Мар', snowRegion: 'IV', windRegion: 'IV' },
  { id: 'nizhny-novgorod', name: 'Нижний Новгород', snowRegion: 'IV', windRegion: 'I' },
  { id: 'nizhny-tagil', name: 'Нижний Тагил', snowRegion: 'IV', windRegion: 'I' },
  { id: 'novokuznetsk', name: 'Новокузнецк', snowRegion: 'IV', windRegion: 'III' },
  { id: 'novosibirsk', name: 'Новосибирск', snowRegion: 'IV', windRegion: 'III' },
  { id: 'norilsk', name: 'Норильск', snowRegion: 'V', windRegion: 'IV' },
  { id: 'omsk', name: 'Омск', snowRegion: 'III', windRegion: 'II' },
  { id: 'oryol', name: 'Орёл', snowRegion: 'III', windRegion: 'I' },
  { id: 'orenburg', name: 'Оренбург', snowRegion: 'IV', windRegion: 'III' },
  { id: 'penza', name: 'Пенза', snowRegion: 'III', windRegion: 'II' },
  { id: 'perm', name: 'Пермь', snowRegion: 'V', windRegion: 'II' },
  { id: 'petrozavodsk', name: 'Петрозаводск', snowRegion: 'IV', windRegion: 'II' },
  { id: 'petropavlovsk-kamchatsky', name: 'Петропавловск-Камчатский', snowRegion: 'VII', windRegion: 'VII' },
  { id: 'pskov', name: 'Псков', snowRegion: 'III', windRegion: 'I' },
  { id: 'rostov-na-donu', name: 'Ростов-на-Дону', snowRegion: 'II', windRegion: 'III' },
  { id: 'ryazan', name: 'Рязань', snowRegion: 'III', windRegion: 'I' },
  { id: 'salekhard', name: 'Салехард', snowRegion: 'V', windRegion: 'III' },
  { id: 'samara', name: 'Самара', snowRegion: 'IV', windRegion: 'III' },
  { id: 'sankt-peterburg', name: 'Санкт-Петербург', snowRegion: 'III', windRegion: 'II' },
  { id: 'saransk', name: 'Саранск', snowRegion: 'IV', windRegion: 'II' },
  { id: 'saratov', name: 'Саратов', snowRegion: 'III', windRegion: 'III' },
  { id: 'sevastopol', name: 'Севастополь', snowRegion: 'I', windRegion: 'IV' },
  { id: 'simferopol', name: 'Симферополь', snowRegion: 'I', windRegion: 'III' },
  { id: 'smolensk', name: 'Смоленск', snowRegion: 'III', windRegion: 'I' },
  { id: 'sochi', name: 'Сочи', snowRegion: 'II', windRegion: 'IV' },
  { id: 'stavropol', name: 'Ставрополь', snowRegion: 'II', windRegion: 'III' },
  { id: 'surgut', name: 'Сургут', snowRegion: 'IV', windRegion: 'II' },
  { id: 'syktyvkar', name: 'Сыктывкар', snowRegion: 'V', windRegion: 'I' },
  { id: 'tambov', name: 'Тамбов', snowRegion: 'III', windRegion: 'II' },
  { id: 'tver', name: 'Тверь', snowRegion: 'IV', windRegion: 'I' },
  { id: 'tolyatti', name: 'Тольятти', snowRegion: 'IV', windRegion: 'III' },
  { id: 'tomsk', name: 'Томск', snowRegion: 'IV', windRegion: 'III' },
  { id: 'tula', name: 'Тула', snowRegion: 'III', windRegion: 'I' },
  { id: 'tyumen', name: 'Тюмень', snowRegion: 'III', windRegion: 'II' },
  { id: 'ulan-ude', name: 'Улан-Удэ', snowRegion: 'I', windRegion: 'III' },
  { id: 'ulyanovsk', name: 'Ульяновск', snowRegion: 'IV', windRegion: 'II' },
  { id: 'ufa', name: 'Уфа', snowRegion: 'V', windRegion: 'II' },
  { id: 'khabarovsk', name: 'Хабаровск', snowRegion: 'II', windRegion: 'III' },
  { id: 'khanty-mansiysk', name: 'Ханты-Мансийск', snowRegion: 'V', windRegion: 'II' },
  { id: 'cheboksary', name: 'Чебоксары', snowRegion: 'IV', windRegion: 'I' },
  { id: 'chelyabinsk', name: 'Челябинск', snowRegion: 'III', windRegion: 'II' },
  { id: 'cherkessk', name: 'Черкесск', snowRegion: 'II', windRegion: 'III' },
  { id: 'chita', name: 'Чита', snowRegion: 'I', windRegion: 'II' },
  { id: 'elista', name: 'Элиста', snowRegion: 'I', windRegion: 'III' },
  { id: 'yuzhno-sakhalinsk', name: 'Южно-Сахалинск', snowRegion: 'IV', windRegion: 'IV' },
  { id: 'yakutsk', name: 'Якутск', snowRegion: 'II', windRegion: 'I' },
  { id: 'yaroslavl', name: 'Ярославль', snowRegion: 'IV', windRegion: 'I' },
];

export const SP20_SOURCE_NOTE = 'СП 20.13330.2016 «Нагрузки и воздействия» (с Изм. № 1–6, последнее — от 05.09.2024), табл. 10.1 (Sg), табл. 11.1 (W0), приложение Е (карты 1 и 3), приложение Б (коэффициент μ). Районы по городам — справочные: на границе районов принимают больший, для горных и прибрежных пунктов уточняют по картам и данным метеостанции.';

export function sp20SnowRegion(id: SnowRegionId): SnowRegionSpec {
  const found = SP20_SNOW_REGIONS.find(r => r.id === id);
  if (!found) throw new RangeError(`Неизвестный снеговой район: ${id}`);
  return found;
}

export function sp20WindRegion(id: WindRegionId): WindRegionSpec {
  const found = SP20_WIND_REGIONS.find(r => r.id === id);
  if (!found) throw new RangeError(`Неизвестный ветровой район: ${id}`);
  return found;
}

/** Поиск города по названию (точное или частичное совпадение без учёта регистра). */
export function searchSp20Cities(query: string): Sp20CityRegion[] {
  const q = query.trim().toLowerCase().replace(/ё/g, 'е');
  if (!q) return [...SP20_CITY_REGIONS];
  const exact = SP20_CITY_REGIONS.filter(c => c.name.toLowerCase().replace(/ё/g, 'е') === q);
  if (exact.length) return exact;
  return SP20_CITY_REGIONS.filter(c => c.name.toLowerCase().replace(/ё/g, 'е').includes(q));
}

/** Районы и нормативные давления для города; null — если город не найден в справочнике. */
export function lookupSp20ForCity(query: string): {
  city: Sp20CityRegion;
  snow: SnowRegionSpec;
  wind: WindRegionSpec;
} | null {
  const [city] = searchSp20Cities(query);
  if (!city) return null;
  return { city, snow: sp20SnowRegion(city.snowRegion), wind: sp20WindRegion(city.windRegion) };
}

/** Коэффициент μ по уклону покрытия (прил. Б СП 20.13330.2016, схема Б.1): 1 до 30°, 0 от 60°. */
export function snowSlopeMu(slopeDeg: number): number {
  if (!Number.isFinite(slopeDeg)) throw new RangeError('Уклон покрытия должен быть числом.');
  const safe = Math.max(0, slopeDeg);
  if (safe <= 30) return 1;
  if (safe >= 60) return 0;
  return 1 - (safe - 30) / 30;
}

/** Снеговая нагрузка на покрытие по району и уклону: S₀ = μ·Sg; расчётная S = γf·S₀ (γf = 1,4). */
export function sp20SnowLoadForSlope(sgKPa: number, slopeDeg: number): {
  mu: number;
  sNormKPa: number;
  sDesignKPa: number;
  gammaF: number;
} {
  if (!Number.isFinite(sgKPa) || sgKPa < 0) throw new RangeError('Sg должно быть неотрицательным числом.');
  const mu = snowSlopeMu(slopeDeg);
  const sNormKPa = mu * sgKPa;
  const gammaF = 1.4;
  return { mu, sNormKPa, sDesignKPa: sNormKPa * gammaF, gammaF };
}
