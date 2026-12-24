import { describe, expect, it } from 'vitest';
import {
  BUILTIN_TTK_TEMPLATES,
  createKokkFromTemplate,
  type TtkTemplate,
} from '../src/core/pto/ttkKokk';
import { buildTtkSchematicSvg, TTK_STAGE_SHORT_LABELS } from '../src/core/pto/ttkKokkSchematic';
import { buildKokkPrintHtml, buildTtkCardPrintHtml } from '../src/core/pto/ttkKokkExport';

function textsOf(svg: string): string {
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]).join(' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

describe('Схема контроля качества КОКК/ТТК', () => {
  it('строит полную схему со всеми контрольными точками для каждого встроенного шаблона ТТК', () => {
    expect(BUILTIN_TTK_TEMPLATES.length).toBeGreaterThanOrEqual(26);
    const distinct = new Set<string>();
    for (const tpl of BUILTIN_TTK_TEMPLATES) {
      const res = buildTtkSchematicSvg(tpl);
      expect(res.svg.startsWith('<svg')).toBe(true);
      expect(res.svg).toContain('</svg>');
      expect(res.svg).not.toContain('undefined');
      expect(res.svg).not.toContain('NaN');
      expect(res.svg).not.toContain('(−0 мм)');
      expect(res.controls).toBe(tpl.checks.length);
      expect(res.height).toBeGreaterThan(200);
      expect(res.svg).toContain(`Контрольные точки: ${tpl.checks.length}`);

      // На рисунке и в легенде — по маркеру на каждую точку (для первых 8 на рисунке).
      const circles = (res.svg.match(/<circle /g) ?? []).length;
      expect(circles).toBeGreaterThanOrEqual(tpl.checks.length * 2);

      // Все контрольные точки перечислены: первое слово параметра и допуск есть в тексте схемы.
      const text = textsOf(res.svg);
      for (const c of tpl.checks) {
        const firstWord = c.parameter.trim().split(/\s+/)[0];
        if (firstWord.length >= 4) expect(text).toContain(firstWord);
        const tolFirstWord = c.tolerance.trim().split(/\s+/)[0];
        if (tolFirstWord.length >= 4) expect(text).toContain(tolFirstWord);
      }
      distinct.add(res.svg);
    }
    // Каждый вид работ имеет свою пиктограмму, а не общую заглушку.
    const kinds = new Set(BUILTIN_TTK_TEMPLATES.map(t => t.svgSchematicType));
    expect(distinct.size).toBe(kinds.size);
    expect(kinds.size).toBe(BUILTIN_TTK_TEMPLATES.length);
    expect(kinds.size).toBeGreaterThanOrEqual(26);
  });

  it('показывает стадии контроля в схеме и не обрезает легенду молча', () => {
    expect(TTK_STAGE_SHORT_LABELS.incoming).toContain('входной');
    expect(TTK_STAGE_SHORT_LABELS.operational).toContain('операционный');
    expect(TTK_STAGE_SHORT_LABELS.acceptance).toContain('приёмочный');
    const tpl: TtkTemplate = BUILTIN_TTK_TEMPLATES[0];
    const svg = buildTtkSchematicSvg(tpl).svg;
    expect(svg).toContain('[Вх]');
    expect(svg).toContain('Вх — входной');
  });

  it('переносит длинные параметры и допуски в несколько строк, не выходя за ширину схемы', () => {
    const tpl: TtkTemplate = {
      ...BUILTIN_TTK_TEMPLATES[4],
      checks: [
        ...BUILTIN_TTK_TEMPLATES[4].checks,
        {
          id: 'long-1',
          stage: 'operational',
          parameter: 'Отклонение геометрических размеров опалубки и поддерживающих лесов от проектных значений в пределах захватки',
          tolerance: 'Не более 5 мм на 1 м высоты и не более ±10 мм на этаж при высоте этажа до 3,6 м',
          methodAndTool: 'Лазерный нивелир и рулетка',
          frequency: 'Каждый элемент',
          responsibleRole: 'Прораб',
          unitHint: 'мм',
          photoRequired: true,
        },
      ],
    };
    const res = buildTtkSchematicSvg(tpl);
    expect(res.controls).toBe(tpl.checks.length);
    expect(res.svg).not.toContain('undefined');
    // Все текстовые строки укладываются в ширину 360: координата x текста не превышает 60, ширина строк ~60 символов.
    const textLines = [...res.svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(m => m[1]);
    const legendLines = textLines.filter(l => !l.startsWith('[') && !l.startsWith('Контрольные') && !l.includes('Допуск'));
    for (const line of legendLines) {
      expect(line.length).toBeLessThanOrEqual(70);
    }
  });

  it('вставляет схему и легенду в печатные формы КОКК и ТТК', () => {
    const tpl = BUILTIN_TTK_TEMPLATES[3];
    const kokk = createKokkFromTemplate({
      template: tpl,
      projectId: 'p1',
      elementId: null,
      locationAxis: 'Оси А–Г',
      masterName: 'Иванов И.И.',
    });
    const kokkHtml = buildKokkPrintHtml({ kokk, template: tpl, projectName: 'ЖК Север' });
    expect(kokkHtml).toContain('Схема контроля качества');
    expect(kokkHtml).toContain('<svg');
    expect(kokkHtml).toContain('Контрольные точки (');

    const ttkHtml = buildTtkCardPrintHtml({ template: tpl, projectName: 'ЖК Север' });
    expect(ttkHtml).toContain('Схема контроля качества');
    expect(ttkHtml).toContain('<svg');
    expect(ttkHtml).toContain(`Схема контроля качества (${tpl.checks.length} точек)`);
  });
});
