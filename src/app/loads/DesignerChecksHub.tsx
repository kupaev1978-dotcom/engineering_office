import { Activity, Boxes, Building2, ChevronRight, Flame, Layers, ListChecks, ShieldCheck } from 'lucide-react';
import { DESIGNER_CHECKS_GROUPS, type DesignerGroupId } from './designerChecksGroups';

const GROUP_ICONS: Record<DesignerGroupId, typeof Layers> = {
  'loads-rc': Layers,
  'rc-shear': Activity,
  steel: Boxes,
  foundations: Building2,
  masonry: ShieldCheck,
  special: Flame,
};

/** Хаб «Проверок конструктора»: группы модулей СП и пакетный прогон по элементам. */
export function DesignerChecksHub({ onOpenGroup }: { onOpenGroup: (id: DesignerGroupId | 'batch') => void }) {
  return (
    <>
      <p className="muted-copy" style={{ margin: '4px 0 12px' }}>
        Выберите группу проверок — внутри только её модули. Пакетный режим прогоняет все применимые проверки СП по элементам проекта разом.
      </p>
      <div className="quick-grid">
        {DESIGNER_CHECKS_GROUPS.map(group => {
          const Icon = GROUP_ICONS[group.id];
          return (
            <button key={group.id} type="button" className="quick-action" onClick={() => onOpenGroup(group.id)}>
              <span className="quick-icon"><Icon size={19} /></span>
              <span>
                <b>{group.title}</b>
                <small>{group.detail} · модулей: {group.modules.length}</small>
              </span>
              <ChevronRight size={16} />
            </button>
          );
        })}
        <button type="button" className="quick-action" onClick={() => onOpenGroup('batch')}>
          <span className="quick-icon"><ListChecks size={19} /></span>
          <span>
            <b>Пакетный прогон по элементам</b>
            <small>Все применимые проверки СП по элементам проекта разом, сводная таблица и сохранение в «Расчёты»</small>
          </span>
          <ChevronRight size={16} />
        </button>
      </div>
    </>
  );
}
