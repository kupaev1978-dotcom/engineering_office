import { describe, expect, it } from 'vitest';
import {
  DESIGNER_CHECKS_GROUPS,
  DESIGNER_MODULE_LABELS,
  getDesignerGroup,
  type DesignerModule,
} from '../src/app/loads/designerChecksGroups';

const ALL_MODULES: readonly DesignerModule[] = [
  'snow-wind-floor', 'rc-slab', 'rc-column', 'nm-column', 'cfrp-strengthening',
  'slab-punching', 'anchors-base', 'steel-joints', 'geotech', 'piles-sp24', 'retaining-dxf',
  'timber-sp64', 'advanced-mech', 'rc-shear-crack', 'rc-adopted-rebar', 'rc-slab-transverse',
  'steel-buckling', 'steel-eccentric', 'steel-local', 'steel-web-panel', 'steel-corbel', 'steel-friction',
  'footing-bearing', 'masonry', 'fire-resistance', 'elastic-foundation', 'seismic-sp14',
];

describe('Группы «Проверок конструктора»', () => {
  it('распределяет все 27 модулей по группам ровно один раз', () => {
    const grouped = DESIGNER_CHECKS_GROUPS.flatMap(group => group.modules);
    expect(grouped).toHaveLength(ALL_MODULES.length);
    expect(new Set(grouped).size).toBe(ALL_MODULES.length);
    for (const mod of ALL_MODULES) expect(grouped).toContain(mod);
  });

  it('у каждой группы есть название, описание и хотя бы один модуль', () => {
    expect(DESIGNER_CHECKS_GROUPS.length).toBeGreaterThanOrEqual(4);
    expect(new Set(DESIGNER_CHECKS_GROUPS.map(g => g.id)).size).toBe(DESIGNER_CHECKS_GROUPS.length);
    for (const group of DESIGNER_CHECKS_GROUPS) {
      expect(group.title.length).toBeGreaterThan(3);
      expect(group.detail.length).toBeGreaterThan(3);
      expect(group.modules.length).toBeGreaterThan(0);
    }
  });

  it('даёт подписи для всех модулей и находит группу по идентификатору из адреса', () => {
    for (const mod of ALL_MODULES) {
      expect(DESIGNER_MODULE_LABELS[mod]?.length ?? 0).toBeGreaterThan(2);
    }
    expect(getDesignerGroup('steel')?.modules).toContain('steel-buckling');
    expect(getDesignerGroup('masonry')?.modules).toContain('masonry');
    expect(getDesignerGroup('batch')).toBeNull();
    expect(getDesignerGroup('unknown')).toBeNull();
    expect(getDesignerGroup(null)).toBeNull();
  });
});
