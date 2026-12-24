import { describe, expect, it } from 'vitest';
import { convert, countLabel, DIMENSIONS, formatQuantity, fromBase, getUnits, parseQuantity, pluralizeRu, toBase } from '../src/core/units/model';

describe('engineering unit conversions', () => {
  it('converts length and preserves round trips', () => {
    expect(convert(1250, 'mm', 'm')).toBeCloseTo(1.25);
    expect(convert(2.4, 'm', 'cm')).toBeCloseTo(240);
    expect(convert(convert(123.456, 'mm', 'm'), 'm', 'mm')).toBeCloseTo(123.456);
  });
  it('converts area and volume by squared and cubed scale', () => {
    expect(convert(1, 'm2', 'cm2')).toBeCloseTo(10000);
    expect(convert(1, 'm3', 'l')).toBeCloseTo(1000);
    expect(convert(1, 'cm3', 'mm3')).toBeCloseTo(1000);
  });
  it('converts mass, force, stress and density', () => {
    expect(convert(1, 't', 'kg')).toBeCloseTo(1000);
    expect(convert(1, 'kN', 'N')).toBeCloseTo(1000);
    expect(convert(1, 'Nmm2', 'MPa')).toBeCloseTo(1);
    expect(convert(2.5, 'tm3', 'kgm3')).toBeCloseTo(2500);
  });
  it('converts time and angular units', () => {
    expect(convert(1, 'h', 's')).toBeCloseTo(3600);
    expect(convert(180, 'deg', 'rad')).toBeCloseTo(Math.PI);
  });
  it('rejects incompatible dimensions and unknown units', () => {
    expect(() => convert(1, 'm', 'kg')).toThrow(/Несовместимые размерности/);
    expect(() => convert(1, 'unknown', 'm')).toThrow(/Неизвестная единица/);
  });
  it('rejects non-finite values and invalid precision', () => {
    expect(() => toBase(Number.NaN, 'm')).toThrow(/конечным числом/);
    expect(() => fromBase(Number.POSITIVE_INFINITY, 'm')).toThrow(/конечным числом/);
    expect(() => toBase(Number.MAX_VALUE, 'km')).toThrow(/числовой диапазон/);
    expect(() => formatQuantity(1, 13)).toThrow(/от 0 до 12/);
  });
  it('formats numbers for Russian locale and parses decimal comma', () => {
    expect(formatQuantity(1234.56789, 2)).toBe('1 234,57');
    expect(parseQuantity('  -12,75  ')).toBe(-12.75);
    expect(parseQuantity('1,2,3')).toBeNull();
    expect(parseQuantity('Infinity')).toBeNull();
  });
  it('provides units for every listed dimension', () => {
    expect(DIMENSIONS).toHaveLength(9);
    for (const dimension of DIMENSIONS) expect(getUnits(dimension.id).length).toBeGreaterThan(0);
  });
  it('declines Russian nouns after numbers', () => {
    expect(countLabel(0, 'проект', 'проекта', 'проектов')).toBe('0 проектов');
    expect(countLabel(1, 'проект', 'проекта', 'проектов')).toBe('1 проект');
    expect(countLabel(2, 'проект', 'проекта', 'проектов')).toBe('2 проекта');
    expect(countLabel(5, 'проект', 'проекта', 'проектов')).toBe('5 проектов');
    expect(countLabel(11, 'проект', 'проекта', 'проектов')).toBe('11 проектов');
    expect(countLabel(21, 'проект', 'проекта', 'проектов')).toBe('21 проект');
    expect(countLabel(22, 'проект', 'проекта', 'проектов')).toBe('22 проекта');
    expect(countLabel(25, 'проект', 'проекта', 'проектов')).toBe('25 проектов');
    expect(pluralizeRu(3, 'элемент', 'элемента', 'элементов')).toBe('элемента');
    expect(countLabel(-2, 'объект', 'объекта', 'объектов')).toBe('-2 объекта');
    expect(countLabel(Number.NaN, 'уровень', 'уровня', 'уровней')).toBe('0 уровней');
  });
});
