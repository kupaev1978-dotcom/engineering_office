import { describe, expect, it } from 'vitest';
import {
  SP20_CITY_REGIONS,
  SP20_SNOW_REGIONS,
  SP20_WIND_REGIONS,
  lookupSp20ForCity,
  searchSp20Cities,
  snowSlopeMu,
  sp20SnowLoadForSlope,
  sp20SnowRegion,
  sp20WindRegion,
} from '../src/core/norms/sp20Regions';
import {
  FASTENER_ROWS,
  JBI_ASSORTMENT,
  PIPE_ASSORTMENT,
  REFERENCE_COEFFICIENT_GROUPS,
  REFERENCE_TOLERANCES,
  RECT_DUCT_SIZES_MM,
  ROUND_DUCT_DIAMETERS_MM,
  ductFlowM3PerHour,
  ductRectAreaM2,
  ductRectPerimeterM,
  ductRoundAreaM2,
  roundPipeMassKgPerM,
} from '../src/core/norms/referenceTables';
import { BUILT_IN_MATERIALS } from '../src/core/geometry/solids/operations';

describe('СП 20: снеговые и ветровые районы по городам', () => {
  it('определяет районы и давления для Москвы, Санкт-Петербурга и Камчатки', () => {
    const moscow = lookupSp20ForCity('Москва')!;
    expect(moscow.snow.id).toBe('III');
    expect(moscow.snow.sgKPa).toBe(1.5);
    expect(moscow.wind.id).toBe('I');
    expect(moscow.wind.w0KPa).toBe(0.23);

    const spb = lookupSp20ForCity('санкт-петербург')!;
    expect(spb.snow.id).toBe('III');
    expect(spb.wind.id).toBe('II');
    expect(spb.wind.w0KPa).toBe(0.3);

    const kamchatka = lookupSp20ForCity('Петропавловск-Камчатский')!;
    expect(kamchatka.snow.id).toBe('VII');
    expect(kamchatka.snow.sgKPa).toBe(3.5);
    expect(kamchatka.wind.id).toBe('VII');
    expect(kamchatka.wind.w0KPa).toBe(0.85);

    expect(lookupSp20ForCity('Астрахань')!.snow.id).toBe('I');
    expect(lookupSp20ForCity('Сочи')!.wind.id).toBe('IV');
    expect(lookupSp20ForCity('Такого города нет')).toBeNull();
  });

  it('ищет города по части названия и содержит полные таблицы районов', () => {
    expect(searchSp20Cities('новосиб').map(c => c.name)).toContain('Новосибирск');
    expect(searchSp20Cities('москв').map(c => c.name)).toContain('Москва');
    expect(searchSp20Cities('').length).toBe(SP20_CITY_REGIONS.length);
    expect(SP20_CITY_REGIONS.length).toBeGreaterThanOrEqual(90);

    expect(SP20_SNOW_REGIONS.map(r => r.id)).toEqual(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);
    expect(sp20SnowRegion('VIII').sgKPa).toBe(4);
    expect(sp20WindRegion('Ia').w0KPa).toBe(0.17);
    expect(sp20WindRegion('VII').w0KPa).toBe(0.85);

    const snowIds = new Set(SP20_SNOW_REGIONS.map(r => r.id as string));
    const windIds = new Set(SP20_WIND_REGIONS.map(r => r.id as string));
    for (const city of SP20_CITY_REGIONS) {
      expect(snowIds.has(city.snowRegion)).toBe(true);
      expect(windIds.has(city.windRegion)).toBe(true);
    }
  });

  it('считает коэффициент μ и снеговую нагрузку по уклону покрытия', () => {
    expect(snowSlopeMu(0)).toBe(1);
    expect(snowSlopeMu(30)).toBe(1);
    expect(snowSlopeMu(45)).toBeCloseTo(0.5, 6);
    expect(snowSlopeMu(60)).toBe(0);
    expect(snowSlopeMu(75)).toBe(0);
    expect(() => snowSlopeMu(Number.NaN)).toThrow();

    const load = sp20SnowLoadForSlope(1.5, 45);
    expect(load.mu).toBeCloseTo(0.5, 6);
    expect(load.sNormKPa).toBeCloseTo(0.75, 6);
    expect(load.gammaF).toBe(1.4);
    expect(load.sDesignKPa).toBeCloseTo(1.05, 6);
  });
});

describe('сортаменты ЖБИ, труб, воздуховодов и крепежа', () => {
  it('содержит типовые ЖБИ и трубы с массой по геометрии сечения', () => {
    expect(JBI_ASSORTMENT.some(i => i.group === 'slab')).toBe(true);
    expect(JBI_ASSORTMENT.some(i => i.group === 'pile')).toBe(true);
    expect(JBI_ASSORTMENT.some(i => i.group === 'ring')).toBe(true);
    expect(JBI_ASSORTMENT.every(i => i.massT > 0 && i.mark && i.standard)).toBe(true);

    expect(roundPipeMassKgPerM(108, 4)).toBeCloseTo(10.26, 2);
    expect(roundPipeMassKgPerM(57, 3)).toBeCloseTo(3.99, 1);
    expect(() => roundPipeMassKgPerM(20, 10)).toThrow();

    const families = new Set(PIPE_ASSORTMENT.map(p => p.family));
    expect(families).toEqual(new Set(['steel-vgp', 'steel-welded', 'ppr', 'pe']));
    expect(PIPE_ASSORTMENT.length).toBeGreaterThanOrEqual(35);
    expect(PIPE_ASSORTMENT.every(p => p.innerMm > 0 && p.massKgPerM > 0)).toBe(true);
  });

  it('содержит круглые и прямоугольные воздуховоды с пересчётом расхода', () => {
    expect(ROUND_DUCT_DIAMETERS_MM).toContain(200);
    expect(RECT_DUCT_SIZES_MM.some(s => s.widthMm === 500 && s.heightMm === 300)).toBe(true);

    const roundArea = ductRoundAreaM2(200);
    expect(roundArea).toBeCloseTo(Math.PI * 0.1 ** 2, 6);
    expect(ductFlowM3PerHour(roundArea, 5)).toBeCloseTo(565.49, 1);

    const rectArea = ductRectAreaM2(500, 300);
    expect(rectArea).toBeCloseTo(0.15, 6);
    expect(ductRectPerimeterM(500, 300)).toBeCloseTo(1.6, 6);
    expect(ductFlowM3PerHour(rectArea, 5)).toBeCloseTo(2700, 0);
  });

  it('содержит фундаментные и химические анкеры, болты по резьбе и анкеры в кладку', () => {
    expect(FASTENER_ROWS.some(r => r.group === 'anchor' && r.mark.includes('М20'))).toBe(true);
    const bolt20 = FASTENER_ROWS.find(r => r.group === 'bolt' && r.mark === 'М20');
    expect(bolt20?.areaMm2).toBe(245);
    expect(bolt20?.strengthA).toContain('800');
    expect(FASTENER_ROWS.some(r => r.group === 'masonry-anchor')).toBe(true);
  });
});

describe('табличные коэффициенты, допуски и источники материалов', () => {
  it('содержит коэффициенты СП 20, СП 16, СП 14, СП 24, СП 2.13130 и СП 50', () => {
    const ids = REFERENCE_COEFFICIENT_GROUPS.map(g => g.id);
    expect(ids).toEqual(expect.arrayContaining(['loads', 'steel-bolts', 'seismic', 'foundations', 'fire', 'thermal']));
    const loads = REFERENCE_COEFFICIENT_GROUPS.find(g => g.id === 'loads')!;
    expect(loads.rows.find(r => r.id === 'gf-snow')?.value).toBe('1,4');
    const seismic = REFERENCE_COEFFICIENT_GROUPS.find(g => g.id === 'seismic')!;
    expect(seismic.rows.some(r => r.id === 'seismic-k-7')).toBe(true);
    expect(seismic.rows.some(r => r.id === 'seismic-s-II')).toBe(true);
    const fire = REFERENCE_COEFFICIENT_GROUPS.find(g => g.id === 'fire')!;
    expect(fire.rows.some(r => r.id === 'fire-II' && r.value.includes('R90'))).toBe(true);
    expect(REFERENCE_COEFFICIENT_GROUPS.every(g => g.rows.every(r => r.clause.trim().length > 0))).toBe(true);
  });

  it('содержит допуски СП 70 по геодезии, бетону, армированию, сварке и кладке', () => {
    expect(REFERENCE_TOLERANCES.length).toBeGreaterThanOrEqual(10);
    const topics = new Set(REFERENCE_TOLERANCES.map(t => t.topic));
    expect(topics).toEqual(new Set(['geodesy', 'concrete', 'rebar', 'welding', 'masonry']));
    expect(REFERENCE_TOLERANCES.every(t => t.clauseRef && t.limitValue)).toBe(true);
  });

  it('указывает источник и версию для встроенных материалов', () => {
    expect(BUILT_IN_MATERIALS.length).toBeGreaterThanOrEqual(5);
    for (const material of BUILT_IN_MATERIALS) {
      expect(material.source?.trim()).toBeTruthy();
      expect(material.version?.trim()).toBeTruthy();
    }
  });
});
