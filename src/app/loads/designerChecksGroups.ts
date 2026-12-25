/**
 * Группы «Проверок конструктора»: разнесение 27 модулей по подэкранам,
 * чтобы вместо общей ленты вкладок открывать только нужную группу.
 */
export type DesignerModule =
  | 'snow-wind-floor'
  | 'rc-slab'
  | 'rc-column'
  | 'nm-column'
  | 'cfrp-strengthening'
  | 'slab-punching'
  | 'anchors-base'
  | 'steel-joints'
  | 'geotech'
  | 'piles-sp24'
  | 'retaining-dxf'
  | 'timber-sp64'
  | 'advanced-mech'
  | 'rc-shear-crack'
  | 'rc-adopted-rebar'
  | 'rc-slab-transverse'
  | 'steel-buckling'
  | 'steel-eccentric'
  | 'steel-local'
  | 'steel-web-panel'
  | 'steel-corbel'
  | 'steel-friction'
  | 'footing-bearing'
  | 'masonry'
  | 'fire-resistance'
  | 'elastic-foundation'
  | 'seismic-sp14';

export type DesignerGroupId = 'loads-rc' | 'rc-shear' | 'steel' | 'foundations' | 'masonry' | 'special';

export interface DesignerChecksGroup {
  id: DesignerGroupId;
  title: string;
  detail: string;
  modules: readonly DesignerModule[];
}

export const DESIGNER_MODULE_LABELS: Record<DesignerModule, string> = {
  'snow-wind-floor': 'СП 20 · Снег/Ветер/Этажи',
  'rc-slab': 'СП 63 · Плита',
  'rc-column': 'СП 63 · Колонна',
  'nm-column': 'N–M Диаграмма',
  'cfrp-strengthening': 'Усиление УВМ (CFRP)',
  'slab-punching': 'СП 63 · Продавливание',
  'anchors-base': 'Анкеры: бетон и кладка',
  'steel-joints': 'СП 16 · Узлы КМ',
  geotech: 'СП 22/24 · Грунты/Сваи',
  'piles-sp24': 'СП 24 · Сваи: осадка и горизонт',
  'retaining-dxf': 'Подпорная L/T-стена + DXF',
  'timber-sp64': 'СП 64 · Дерево',
  'advanced-mech': 'Нелинейность / Динамика',
  'rc-shear-crack': 'СП 63 · Срез и трещины',
  'rc-adopted-rebar': 'СП 63 · Принятое армирование',
  'rc-slab-transverse': 'СП 63 · Срез плиты',
  'steel-buckling': 'СП 16 · Устойчивость',
  'steel-eccentric': 'СП 16 · Внецентренное сжатие',
  'steel-local': 'СП 16 · Местная устойчивость',
  'steel-web-panel': 'СП 16 · Отсек стенки',
  'steel-corbel': 'СП 16 · Консоль и кронштейн',
  'steel-friction': 'СП 16 · Фрикционный стык',
  'footing-bearing': 'СП 22 · Подошва фундамента',
  masonry: 'СП 15 · Кладка',
  'fire-resistance': 'СП 2.13130 · Огнестойкость',
  'elastic-foundation': 'СП 22 · Упругое основание',
  'seismic-sp14': 'СП 14 · Сейсмика',
};

export const DESIGNER_CHECKS_GROUPS: readonly DesignerChecksGroup[] = [
  {
    id: 'loads-rc',
    title: 'Нагрузки и ЖБ элементы',
    detail: 'Снег, ветер и этажи; ЖБ плита и колонна, N–M диаграмма, усиление УВМ (CFRP)',
    modules: ['snow-wind-floor', 'rc-slab', 'rc-column', 'nm-column', 'cfrp-strengthening'],
  },
  {
    id: 'rc-shear',
    title: 'ЖБ: продавливание, срез и армирование',
    detail: 'Продавливание плиты, срез и раскрытие трещин (хомуты, отгибы), принятое армирование, срез плиты',
    modules: ['slab-punching', 'rc-shear-crack', 'rc-adopted-rebar', 'rc-slab-transverse'],
  },
  {
    id: 'steel',
    title: 'Стальные конструкции · СП 16',
    detail: 'Узлы КМ, устойчивость колонны, внецентренное сжатие, местная устойчивость, отсек стенки, консоль, фрикционный стык',
    modules: ['steel-joints', 'steel-buckling', 'steel-eccentric', 'steel-local', 'steel-web-panel', 'steel-corbel', 'steel-friction'],
  },
  {
    id: 'foundations',
    title: 'Основания и фундаменты · СП 22/24',
    detail: 'Грунты и сваи, сваи СП 24 (осадка, горизонт, трение), подошва фундамента, упругое основание, подпорная стена с DXF',
    modules: ['geotech', 'piles-sp24', 'footing-bearing', 'elastic-foundation', 'retaining-dxf'],
  },
  {
    id: 'masonry',
    title: 'Кладка и анкеры · СП 15',
    detail: 'Простенок, смятие, перемычка, срез, устойчивость стены и анкер в кладку',
    modules: ['masonry', 'anchors-base'],
  },
  {
    id: 'special',
    title: 'Огнестойкость, сейсмика, дерево',
    detail: 'Огнестойкость СП 2.13130, сейсмика СП 14, дерево СП 64, нелинейность и динамика',
    modules: ['fire-resistance', 'seismic-sp14', 'timber-sp64', 'advanced-mech'],
  },
];

/** Находит группу по идентификатору из адреса (например, `checks-steel` → `steel`). */
export function getDesignerGroup(id: string | null | undefined): DesignerChecksGroup | null {
  if (!id || id === 'batch') return null;
  return DESIGNER_CHECKS_GROUPS.find(group => group.id === id) ?? null;
}
