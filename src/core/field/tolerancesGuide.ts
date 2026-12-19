export type ToleranceTopic = 'geodesy' | 'concrete' | 'rebar' | 'welding' | 'masonry' | 'all';

export interface SiteToleranceRule {
  id: string;
  topic: Exclude<ToleranceTopic, 'all'>;
  parameter: string;
  limitValue: string;
  clauseRef: string;
  fieldCheckHint: string;
}

export const SITE_TOLERANCES_GUIDE: readonly SiteToleranceRule[] = [
  {
    id: 'geo-axes',
    topic: 'geodesy',
    parameter: 'Смещение осей фундаментов и монолитных стен (нижний ярус)',
    limitValue: '±10…15 мм',
    clauseRef: 'СП 70.13330 табл. 5.12 / табл. 4.1',
    fieldCheckHint: 'Проверять от знаков разбивочной основы (ГРО) на каждом захвате до сдачи АОСР.',
  },
  {
    id: 'geo-slab-level',
    topic: 'geodesy',
    parameter: 'Отметка верха монолитного перекрытия / низа плиты',
    limitValue: '±15 мм (локально на 2 м рейке ≤5 мм)',
    clauseRef: 'СП 70.13330 табл. 5.12',
    fieldCheckHint: 'Обязательная сетка нивелировки не реже чем через 3–4 м и у опорных зон.',
  },
  {
    id: 'geo-column-vert',
    topic: 'geodesy',
    parameter: 'Отклонение от вертикали стен/колонн на 1 этаж (до 4 м)',
    limitValue: '±10…15 мм',
    clauseRef: 'СП 70.13330 табл. 5.12 (ЖБ) / табл. 4.1 (МК)',
    fieldCheckHint: 'Для стальных колонн при высоте этажа до 4 м обычно строже: ±5…8 мм по РД.',
  },
  {
    id: 'geo-column-full',
    topic: 'geodesy',
    parameter: 'Вертикальность стальных колонн по всей высоте многоэтажного каркаса',
    limitValue: '±15…25 мм (не выше доп. РД)',
    clauseRef: 'СП 70.13330 табл. 4.1',
    fieldCheckHint: 'Фиксируется в исполнительной геодезической схеме до замоноличивания/обварки.',
  },
  {
    id: 'rc-cover',
    topic: 'rebar',
    parameter: 'Толщина защитного слоя бетона (допуск на отклонение)',
    limitValue: '−3…+10 мм (при C₀ ≥ 25 мм)',
    clauseRef: 'СП 70.13330 табл. 5.11 / СП 63',
    fieldCheckHint: 'Уменьшение защитного слоя на >3…5 мм критично для коррозии и огнестойкости!',
  },
  {
    id: 'rc-rebar-step',
    topic: 'rebar',
    parameter: 'Шаг стержней арматурных сеток / хомутов',
    limitValue: '±10…20 мм (по расчёту не реже проектного)',
    clauseRef: 'СП 70.13330 табл. 5.11',
    fieldCheckHint: 'Особенно строго проверять в зоне продавливания колонн и на опорах балок.',
  },
  {
    id: 'rc-lap',
    topic: 'rebar',
    parameter: 'Длина перепуска рабочей арматуры (без сварки)',
    limitValue: '−0 мм (уменьшение запрещено; допуск +50 мм)',
    clauseRef: 'СП 63.13330 / СП 70.13330',
    fieldCheckHint: 'Стыки в одной зоне не более 50% растянутых стержней с разбежкой ≥ 1.3·l_lap.',
  },
  {
    id: 'conc-drop',
    topic: 'concrete',
    parameter: 'Высота свободного сбрасывания бетонной смеси в стены/колонны',
    limitValue: '≤ 1.5–2.0 м (плиты ≤ 1.0 м)',
    clauseRef: 'СП 70.13330 п. 5.3',
    fieldCheckHint: 'При большей высоте — применять хоботы/виброжелоба во избежание расслоения.',
  },
  {
    id: 'conc-freeze',
    topic: 'concrete',
    parameter: 'Критическая прочность до замораживания бетона на морозе',
    limitValue: '≥ 50% (B15) / ≥ 40% (B20–B25) / ≥ 30% (B30+)',
    clauseRef: 'СП 70.13330 табл. 5.9',
    fieldCheckHint: 'Для замоноличивания стыков и преднапряжённых конструкций — до 70–100% R28.',
  },
  {
    id: 'weld-leg',
    topic: 'welding',
    parameter: 'Катет углового сварного шва k_f (уменьшение не допускается при расчёте)',
    limitValue: '−0…+1.5 мм (для k_f ≤ 5) / +2 мм (для k_f > 5)',
    clauseRef: 'ГОСТ 5264 / ГОСТ 23118 / СП 70',
    fieldCheckHint: 'Проверять шаблоном сварщика УШС-3 по всей длине стыка (ВИК 100%).',
  },
  {
    id: 'weld-undercut',
    topic: 'welding',
    parameter: 'Подрезы основного металла на расчётных швах',
    limitValue: '≤ 0.5 мм (при t ≤ 10 мм) / ≤ 1.0 мм (при t > 10 мм)',
    clauseRef: 'ГОСТ 23118 / СП 70.13330',
    fieldCheckHint: 'На динамических и растянутых поясах балок подрезы обычно недопустимы.',
  },
  {
    id: 'mas-joint',
    topic: 'masonry',
    parameter: 'Толщина горизонтальных швов кирпичной / газобетонной кладки',
    limitValue: 'Кирпич 12 мм (−2/+3) · Газобетон на клей 2–3 мм (±1)',
    clauseRef: 'СП 70.13330 / СП 15.13330',
    fieldCheckHint: 'Вертикальные отклонения углов и простенков не более ±10 мм на этаж.',
  },
];

export function filterSiteTolerances(topic: ToleranceTopic): SiteToleranceRule[] {
  if (topic === 'all') return [...SITE_TOLERANCES_GUIDE];
  return SITE_TOLERANCES_GUIDE.filter(rule => rule.topic === topic);
}
