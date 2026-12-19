import { describe, expect, it } from 'vitest';
import type { Drawing2D, DrawingEntity } from '../src/core/geometry/editor/model';
import { buildGostSheetSvg, type GostTitleBlockData } from '../src/core/geometry/gostSheet';

const titleBlockData: GostTitleBlockData = {
  designation: 'ЭО-01-КЖ1',
  name: 'План каркаса',
  organization: 'ООО «Проект»',
  stage: 'Р',
  sheet: 1,
  sheetCount: 2,
  developer: 'Иванов',
  checker: 'Петров',
  date: '20.12.2026',
};

const layers: Drawing2D['layers'] = [
  { id: 'l-main', name: 'Основной', color: '#279b78', visible: true, locked: false, order: 0 },
  { id: 'l-hidden', name: 'Скрытый', color: '#ff0000', visible: false, locked: false, order: 1 },
];

const rectEntities: DrawingEntity[] = [
  { id: 's1', kind: 'segment', name: 'Низ', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } },
  { id: 's2', kind: 'segment', name: 'Право', start: { x: 4, y: 0 }, end: { x: 4, y: 3 } },
  { id: 's3', kind: 'segment', name: 'Верх', start: { x: 4, y: 3 }, end: { x: 0, y: 3 } },
  { id: 's4', kind: 'segment', name: 'Лево', start: { x: 0, y: 3 }, end: { x: 0, y: 0 } },
  { id: 'p1', kind: 'point', name: 'Колонна К-1', position: { x: 0, y: 0 } },
  { id: 'p2', kind: 'point', name: 'Колонна К-2', position: { x: 4, y: 0 } },
  { id: 'p-hide', kind: 'point', name: 'Скрытая точка', position: { x: 100, y: 100 }, layerId: 'l-hidden' },
];

const makeDrawing = (entities: DrawingEntity[]): Drawing2D => ({
  id: 'drw-1',
  projectId: 'p1',
  name: 'План каркаса',
  unit: 'm',
  entities,
  layers,
  revision: 1,
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
});

describe('Оформление чертежа по ГОСТ 2.104', () => {
  it('строит лист A4 с рамкой, штампом формы 1, масштабом и выносками', () => {
    const result = buildGostSheetSvg(makeDrawing(rectEntities), {
      format: 'A4',
      titleBlock: 'form1',
      scale: 'auto',
      titleBlockData,
    });

    expect(result.svg).toContain('viewBox="0 0 297 210"');
    expect(result.svg).toContain('width="297mm"');
    // Рамка с полями 20/5 мм и основная надпись 185×55
    expect(result.svg).toContain('<rect x="20" y="5" width="272" height="200"');
    expect(result.svg).toContain('width="185" height="55"');
    expect(result.svg).toContain('ЭО-01-КЖ1');
    expect(result.svg).toContain('План каркаса');
    expect(result.svg).toContain('ООО «Проект»');
    expect(result.svg).toContain('Иванов');
    expect(result.svg).toContain('Петров');
    expect(result.svg).toContain('№ докум.');
    expect(result.svg).toContain('Разраб.');

    // Автоматический масштаб: 4×3 м в поле 259×133 мм — подходит 1:25, но не 1:20
    expect(result.scaleAuto).toBe(true);
    expect(result.scaleDenominator).toBe(25);
    expect(result.fits).toBe(true);
    expect(result.svg).toContain('1:25');

    // Выноски только по видимым точечным объектам
    expect(result.positions).toEqual([
      { number: 1, name: 'Колонна К-1' },
      { number: 2, name: 'Колонна К-2' },
    ]);
    expect(result.svg).toContain('>1</text>');
    expect(result.svg).toContain('>2</text>');
    expect(result.svg).not.toContain('Скрытая точка');
  });

  it('поддерживает форму 2а и формат A3, фиксированный масштаб не помещается — fits=false', () => {
    const a3 = buildGostSheetSvg(makeDrawing(rectEntities), {
      format: 'A3',
      titleBlock: 'form2a',
      scale: 'auto',
      titleBlockData,
    });
    expect(a3.svg).toContain('viewBox="0 0 420 297"');
    expect(a3.svg).toContain('width="185" height="15"');
    expect(a3.fits).toBe(true);

    const tooBig = buildGostSheetSvg(makeDrawing(rectEntities), {
      format: 'A4',
      titleBlock: 'form1',
      scale: 20,
      titleBlockData,
    });
    expect(tooBig.scaleAuto).toBe(false);
    expect(tooBig.scaleDenominator).toBe(20);
    expect(tooBig.fits).toBe(false);
  });

  it('монохром по умолчанию и цвета слоёв по флагу', () => {
    const mono = buildGostSheetSvg(makeDrawing(rectEntities), { format: 'A4', titleBlock: 'form1', scale: 'auto', titleBlockData });
    expect(mono.svg).not.toContain('#279b78');

    const colored = buildGostSheetSvg(makeDrawing(rectEntities), {
      format: 'A4', titleBlock: 'form1', scale: 'auto', titleBlockData, useLayerColors: true,
    });
    expect(colored.svg).not.toContain('#279b78'); // у отрезков слой не назначен — цвет по умолчанию чёрный
    const coloredWithLayer = buildGostSheetSvg(makeDrawing([{ ...rectEntities[0], layerId: 'l-main' }]), {
      format: 'A4', titleBlock: 'form1', scale: 'auto', titleBlockData, useLayerColors: true,
    });
    expect(coloredWithLayer.svg).toContain('#279b78');
  });
});
