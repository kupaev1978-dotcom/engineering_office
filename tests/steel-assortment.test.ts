import { describe, expect, it } from 'vitest';
import {
  ALL_STEEL_PROFILES_CATALOG,
  REBAR_ASSORTMENT,
  STEEL_ANGLE_CATALOG,
  STEEL_ASSORTMENT_SOURCE_NOTE,
  STEEL_CHANNEL_CATALOG,
  STEEL_GRADE_ASSORTMENT,
  STEEL_IBEAM_CATALOG,
  STEEL_TUBE_CATALOG,
  filterRebarAssortment,
  filterSteelProfiles,
  findRebarAssortmentItem,
  findSteelProfile,
  profileMinInertiaCm4,
  steelBendingUtilization,
} from '../src/core/norms/steelAssortment';
import { ANCHOR_BOLT_SPECS } from '../src/core/structural/anchorsAndPunching';
import { FASTENER_ROWS, JBI_ASSORTMENT } from '../src/core/norms/referenceTables';

describe('сортаменты стального проката, арматуры, ЖБИ и крепежа', () => {
  it('содержит полные таблицы профилей с характеристиками без дублей', () => {
    expect(STEEL_IBEAM_CATALOG.length).toBeGreaterThanOrEqual(50);
    expect(STEEL_CHANNEL_CATALOG.length).toBeGreaterThanOrEqual(14);
    expect(STEEL_TUBE_CATALOG.length).toBeGreaterThanOrEqual(40);
    expect(STEEL_ANGLE_CATALOG.length).toBeGreaterThanOrEqual(24);
    expect(ALL_STEEL_PROFILES_CATALOG.length).toBeGreaterThanOrEqual(125);
    expect(STEEL_ASSORTMENT_SOURCE_NOTE).toContain('ГОСТ 35087-2024');

    const ids = ALL_STEEL_PROFILES_CATALOG.map(p => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const profile of ALL_STEEL_PROFILES_CATALOG) {
      expect(profile.areaCm2).toBeGreaterThan(0);
      expect(profile.ixCm4).toBeGreaterThan(0);
      expect(profile.wxCm3).toBeGreaterThan(0);
      expect(profile.massKgPerM).toBeGreaterThan(0);
      expect(profile.hMm).toBeGreaterThan(0);
      expect(profile.bMm).toBeGreaterThan(0);
      // масса согласована с площадью (ρ = 7850 кг/м³, допуск на округление и стандартные отклонения)
      expect(profile.massKgPerM / profile.areaCm2).toBeGreaterThan(0.65);
      expect(profile.massKgPerM / profile.areaCm2).toBeLessThan(0.95);
      expect(profile.standard).toBeTruthy();
    }

    // Для двутавров, швеллеров и труб Wx согласуется с Ix и высотой сечения
    for (const profile of [...STEEL_IBEAM_CATALOG, ...STEEL_CHANNEL_CATALOG, ...STEEL_TUBE_CATALOG]) {
      const derivedWx = (2 * profile.ixCm4) / (profile.hMm / 10);
      expect(Math.abs(derivedWx - profile.wxCm3) / profile.wxCm3).toBeLessThan(0.18);
    }
  });

  it('включает новые марки ГОСТ 35087-2024, швеллеры, уголки и профтрубы', () => {
    for (const mark of ['12Б1', '40Б2', '45Б1', '60Б2', '70Ш2', '40К5']) {
      expect(findSteelProfile(mark.replace('Б', 'B').replace('Ш', 'SH').replace('К', 'K'))?.name).toBe(mark);
    }
    expect(STEEL_CHANNEL_CATALOG.some(p => p.name === 'Швеллер 40П')).toBe(true);
    expect(STEEL_ANGLE_CATALOG.some(p => p.name === 'Уголок 200×200×16')).toBe(true);
    expect(STEEL_TUBE_CATALOG.some(p => p.name === 'Труба 300×300×10')).toBe(true);
    expect(STEEL_TUBE_CATALOG.some(p => p.name === 'Труба 400×200×12')).toBe(true);
    expect(findSteelProfile('30B1')?.areaCm2).toBe(42.0);
    expect(findSteelProfile('30B1')?.wxCm3).toBe(427.0);
  });

  it('ищет профили по марке, названию и стандарту', () => {
    expect(filterSteelProfiles(STEEL_IBEAM_CATALOG, '30Б1').map(p => p.name)).toContain('30Б1');
    expect(filterSteelProfiles(ALL_STEEL_PROFILES_CATALOG, 'швеллер 20п').some(p => p.name === 'Швеллер 20П')).toBe(true);
    const tubes100 = filterSteelProfiles(STEEL_TUBE_CATALOG, 'труба 100');
    expect(tubes100.length).toBeGreaterThanOrEqual(4);
    expect(tubes100.every(p => p.name.includes('Труба 100'))).toBe(true);
    expect(filterSteelProfiles(ALL_STEEL_PROFILES_CATALOG, '').length).toBe(ALL_STEEL_PROFILES_CATALOG.length);
    expect(filterSteelProfiles(ALL_STEEL_PROFILES_CATALOG, 'несуществующая марка')).toEqual([]);
  });

  it('вычисляет минимальный момент инерции и использование по изгибу', () => {
    const p30 = findSteelProfile('30B1')!;
    expect(profileMinInertiaCm4(p30)).toBe(442);
    const p20 = findSteelProfile('20B1')!;
    expect(steelBendingUtilization(p20, 50, 240)).toBeCloseTo((50 * 1000) / (185.3 * 240), 5);
    expect(steelBendingUtilization(p20, 50, 240)).toBeGreaterThan(1);
    expect(steelBendingUtilization(p20, 50, 240, 1.1)).toBeLessThan(steelBendingUtilization(p20, 50, 240, 1));
    expect(Number.isNaN(steelBendingUtilization(p20, 0, 240))).toBe(true);
    const tube = findSteelProfile('100x100x4')!;
    expect(profileMinInertiaCm4(tube)).toBe(226);
  });

  it('содержит полный ряд арматуры с площадью, массой и расчётными сопротивлениями', () => {
    expect(REBAR_ASSORTMENT).toHaveLength(14);
    const d20 = findRebarAssortmentItem(20)!;
    expect(d20.areaMm2).toBeCloseTo(Math.PI * 100, 1);
    expect(d20.massKgPerM).toBeCloseTo(2.466, 2);
    expect(d20.rsA240MPa).toBe(210);
    expect(d20.rsA400MPa).toBe(350);
    expect(d20.rsA500CMPa).toBe(435);
    expect(d20.standard).toBe('ГОСТ 34028-2016');
    expect(filterRebarAssortment('20').some(item => item.diameterMm === 20)).toBe(true);
    expect(filterRebarAssortment('Ø12').some(item => item.diameterMm === 12)).toBe(true);
    expect(findRebarAssortmentItem(99)).toBeNull();
    expect(STEEL_GRADE_ASSORTMENT.some(g => g.label === 'С245' && g.ryMPa === 240 && g.rsMPa === 139)).toBe(true);
  });

  it('расширяет ЖБИ и крепёж: новые марки и характеристики', () => {
    expect(JBI_ASSORTMENT.length).toBeGreaterThanOrEqual(30);
    expect(JBI_ASSORTMENT.some(i => i.mark === 'ПК 60-12-8')).toBe(true);
    expect(JBI_ASSORTMENT.some(i => i.mark === 'С 12.30-3')).toBe(true);
    expect(JBI_ASSORTMENT.every(i => i.massT > 0)).toBe(true);

    expect(ANCHOR_BOLT_SPECS.length).toBeGreaterThanOrEqual(15);
    expect(ANCHOR_BOLT_SPECS.some(b => b.id === 'M42-09G2S' && b.diameterMm === 42)).toBe(true);
    expect(ANCHOR_BOLT_SPECS.some(b => b.id === 'M10-Chem8.8' && b.stressAreaMm2 === 58)).toBe(true);
    expect(FASTENER_ROWS.some(r => r.group === 'bolt' && r.mark === 'М48' && r.areaMm2 === 1470)).toBe(true);
    expect(FASTENER_ROWS.some(r => r.group === 'anchor' && r.mark.includes('М42'))).toBe(true);
  });
});
