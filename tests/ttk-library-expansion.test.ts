import { describe, expect, it } from 'vitest';
import {
  BUILTIN_TTK_TEMPLATES,
  createKokkFromTemplate,
  getTtkTemplateById,
} from '../src/core/pto/ttkKokk';
import { buildTtkSchematicSvg } from '../src/core/pto/ttkKokkSchematic';

describe('Расширенная библиотека типовых ТТК и КОКК', () => {
  it('добавляет типовые ТТК по новым видам работ с уникальными схемами и тремя стадиями контроля', () => {
    expect(BUILTIN_TTK_TEMPLATES.length).toBeGreaterThanOrEqual(26);
    const newCodes = ['ТТК-21', 'ТТК-22', 'ТТК-23', 'ТТК-24', 'ТТК-25', 'ТТК-26'];
    const codes = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.code));
    for (const code of newCodes) expect(codes.has(code)).toBe(true);

    const kinds = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.svgSchematicType));
    expect(kinds.size).toBe(BUILTIN_TTK_TEMPLATES.length);

    for (const tpl of BUILTIN_TTK_TEMPLATES) {
      expect(tpl.operations.length).toBeGreaterThanOrEqual(3);
      expect(tpl.safetyRules.length).toBeGreaterThanOrEqual(1);
      expect(tpl.checks.length).toBeGreaterThanOrEqual(4);
      expect(tpl.checks.length).toBeLessThanOrEqual(8);
      expect(tpl.checks.some(c => c.stage === 'incoming')).toBe(true);
      expect(tpl.checks.some(c => c.stage === 'acceptance')).toBe(true);
      expect((tpl.risksAndViolations ?? []).length).toBeGreaterThanOrEqual(1);
      const svg = buildTtkSchematicSvg(tpl).svg;
      expect(svg).toContain('</svg>');
      expect(svg).not.toContain('undefined');
    }

    const painting = getTtkTemplateById('ttk-23-painting-finishing');
    expect(painting?.code).toBe('ТТК-23');
    expect(painting?.title).toContain('Малярные работы');
    expect(painting?.checks.some(c => c.parameter.includes('шпаклевание') || c.parameter.includes('Шпаклевание') || c.parameter.toLowerCase().includes('шпакл'))).toBe(true);
  });

  it('открывает КОКК по новым типовым картам с контрольными точками', () => {    const tpl = getTtkTemplateById('ttk-25-ventilation-ducts')!;
    const kokk = createKokkFromTemplate({
      template: tpl,
      projectId: 'p1',
      elementId: null,
      locationAxis: 'Этаж 2 · Оси А–Б',
      masterName: 'Прораб Петров',
    });
    expect(kokk.ttkCode).toBe('ТТК-25');
    expect(kokk.entries).toHaveLength(tpl.checks.length);
    expect(kokk.entries.every(entry => entry.status === 'pending')).toBe(true);

    const sheetPile = getTtkTemplateById('ttk-26-sheet-pile')!;
    expect(sheetPile.category).toBe('foundations');
    const sheeting = createKokkFromTemplate({
      template: sheetPile,
      projectId: 'p1',
      elementId: null,
      locationAxis: 'Котлован · Ось 1',
      masterName: 'Прораб Петров',
    });
    expect(sheeting.entries.map(entry => entry.id)).toEqual(sheetPile.checks.map(check => check.id));
  });

  it('добавляет ТТК-27…ТТК-41 по инженерным системам, отделке, фасадам и земляным работам', () => {
    expect(BUILTIN_TTK_TEMPLATES.length).toBeGreaterThanOrEqual(41);
    const codes = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.code));
    const expected = [
      'ТТК-27', 'ТТК-28', 'ТТК-29', 'ТТК-30', 'ТТК-31', 'ТТК-32', 'ТТК-33',
      'ТТК-34', 'ТТК-35', 'ТТК-36', 'ТТК-37', 'ТТК-38', 'ТТК-39', 'ТТК-40', 'ТТК-41',
    ];
    for (const code of expected) expect(codes.has(code)).toBe(true);

    const kinds = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.svgSchematicType));
    expect(kinds.size).toBe(BUILTIN_TTK_TEMPLATES.length);

    for (const tpl of BUILTIN_TTK_TEMPLATES) {
      expect(tpl.operations.length).toBeGreaterThanOrEqual(3);
      expect(tpl.checks.length).toBeGreaterThanOrEqual(4);
      expect(tpl.checks.length).toBeLessThanOrEqual(8);
      expect(tpl.checks.some(c => c.stage === 'incoming')).toBe(true);
      expect(tpl.checks.some(c => c.stage === 'acceptance')).toBe(true);
      expect(buildTtkSchematicSvg(tpl).svg).toContain('</svg>');
    }

    const electrical = getTtkTemplateById('ttk-27-electrical-cable')!;
    expect(electrical.category).toBe('mep');
    expect(electrical.title).toContain('Электромонтажные работы');
    expect(buildTtkSchematicSvg(electrical).svg).toContain('Электромонтаж');
    const kokk = createKokkFromTemplate({
      template: electrical,
      projectId: 'p1',
      elementId: null,
      locationAxis: 'Этаж 1 · Оси 1–4',
      masterName: 'Прораб Петров',
    });
    expect(kokk.ttkCode).toBe('ТТК-27');
    expect(kokk.entries).toHaveLength(electrical.checks.length);

    const categories = new Set(BUILTIN_TTK_TEMPLATES.map(tpl => tpl.category));
    expect(categories.has('finishing')).toBe(true);
    expect(categories.has('envelope')).toBe(true);
    expect(categories.has('earthwork')).toBe(true);
    expect(categories.has('foundations')).toBe(true);
  });
});
