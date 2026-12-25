import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { isNavigationItemVisible } from './navigation';
import { ProjectsWorkspace } from './projects/ProjectsWorkspace';
import { EMPTY_PROJECT_REGISTRY, type ProjectRegistry } from '../core/projects/model';
import { PLATFORM_VERSION } from '../core/identity';
import { countLabel } from '../core/units/model';
import { buildSiteAlerts, type SiteAlert } from '../core/pto/alerts';
import { buildIdCompletenessReport } from '../core/pto/idPackage';
import { getActSignatureSummary } from '../core/pto/acts';
import { buildDayOneProgress, isIdKitAssembled, type DayOneFacts } from '../core/onboarding/dayOne';
import { DayOneStartCard } from './shared/DayOneStartCard';
import { PilotOverview } from './overview/PilotOverview';
import { buildPilotReadiness } from '../core/pilot/pilotMode';
import { readBrowserStorageEstimate } from '../infrastructure/storage/storageService';
import { projectRepository } from '../infrastructure/database/projectRepository';
import { calculationRepository } from '../infrastructure/database/calculationRepository';
import { geometryRepository } from '../infrastructure/database/geometryRepository';
import { solidRepository } from '../infrastructure/database/solidRepository';
import { ptoRepository } from '../infrastructure/database/ptoRepository';
import { WRITE_DENIED_EVENT } from '../infrastructure/access/writeGuard';
import { database, DATABASE_SCHEMA_VERSION } from '../infrastructure/database/database';
import { createBackup, readBackup } from '../infrastructure/backup/backupService';
import { exportProjectPackage, mergeProjectPackage } from '../infrastructure/backup/projectExchange';
import { P2pSyncPanel } from './P2pSyncPanel';
import { ErrorBoundary } from './ErrorBoundary';
import { useHashRoute } from './navigation/hashRoute';
import { AppNavProvider } from './navigation/AppNav';
import { requestRecordFocus } from './navigation/recordFocus';
import { GlobalSearchPalette } from './search/GlobalSearchPalette';
import { resolveSearchNavigation } from './search/searchNavigation';
import type { ProjectSearchRecord } from '../core/search/projectSearch';
import { SiteTodayHub } from './field/SiteTodayHub';
import { HelpGuideModal } from './HelpGuideModal';
import {
  Activity, Bell, BookOpen, Boxes, Building2, Calculator, Camera, Check,
  ChevronDown, ChevronRight, ClipboardList, Database, DraftingCompass, FileCheck2,
  FileText, HardDrive, HardHat, HelpCircle, Home, Menu, Moon, Plus, Ruler, Search,
  Settings, ShieldCheck, SlidersHorizontal, Sun, WifiOff, X
} from 'lucide-react';

const UnitsWorkspace = lazy(() => import('./units/UnitsWorkspace').then(m => ({ default: m.UnitsWorkspace })));
const CalculationsWorkspace = lazy(() => import('./calculations/CalculationsWorkspace').then(m => ({ default: m.CalculationsWorkspace })));
const NormsWorkspace = lazy(() => import('./norms/NormsWorkspace').then(m => ({ default: m.NormsWorkspace })));
const GeometryWorkspace = lazy(() => import('./geometry/GeometryWorkspace').then(m => ({ default: m.GeometryWorkspace })));
const MaterialsWorkspace = lazy(() => import('./geometry/MaterialsWorkspace').then(m => ({ default: m.MaterialsWorkspace })));
const LoadsWorkspace = lazy(() => import('./loads/LoadsWorkspace').then(m => ({ default: m.LoadsWorkspace })));
const FieldCalculatorsWorkspace = lazy(() => import('./field/FieldCalculatorsWorkspace').then(m => ({ default: m.FieldCalculatorsWorkspace })));
const DocumentsWorkspace = lazy(() => import('./documents/DocumentsWorkspace').then(m => ({ default: m.DocumentsWorkspace })));
const StorageWorkspace = lazy(() => import('./storage/StorageWorkspace').then(m => ({ default: m.StorageWorkspace })));
const SelfCheckWorkspace = lazy(() => import('./selfCheck/SelfCheckWorkspace').then(m => ({ default: m.SelfCheckWorkspace })));

type Workspace = 'constructor' | 'pto';
type ThemeMode = 'dark' | 'site-light';
type Page = 'overview' | 'projects' | 'geometry' | 'field' | 'loads' | 'calculations' | 'documents' | 'materials' | 'norms' | 'units' | 'storage' | 'self-check' | 'settings';

const THEME_STORAGE_KEY = 'eo-theme-mode';
const ACTIVE_PROJECT_KEY = 'eo-active-project-id';
const OVERVIEW_MODE_KEY = 'eo-overview-mode';

type OverviewMode = 'pilot' | 'full';

function readOverviewMode(): OverviewMode {
  try {
    return window.localStorage.getItem(OVERVIEW_MODE_KEY) === 'full' ? 'full' : 'pilot';
  } catch {
    return 'pilot';
  }
}

const pageMeta: Record<Page, { title: string; subtitle: string }> = {
  overview: { title: 'Обзор', subtitle: 'Сводка рабочего пространства и быстрый доступ к инструментам.' },
  projects: { title: 'Проекты и объекты', subtitle: 'Единая структура проектов, площадок, зданий, этажей и конструкций.' },
  geometry: { title: 'Геометрия PRO', subtitle: 'Геометрические параметры, DXF, слои, сечения и 3D-объёмы.' },
  field: { title: 'Полевые расчёты', subtitle: 'Быстрые расчёты арматуры, бетона, опалубки, котлована, строповки, уклонов и проверок СП.' },
  loads: { title: 'Нагрузки и МКЭ', subtitle: 'Воздействия, сочетания, расчётные схемы, 2D рама и осевой решатель, расчёт балки.' },
  calculations: { title: 'Расчёты', subtitle: 'Расчётные задачи, сравнение ревизий, печать отчётов и снимки с SHA-256.' },
  documents: { title: 'Документы и ПТО', subtitle: 'ВОР и приёмки КС-6а, входной контроль, геодезия СП 70, прогрев бетона и АОСР № 344/пр.' },
  materials: { title: 'Материалы', subtitle: 'Локальный каталог материалов, плотностей и стоимостных ориентиров.' },
  norms: { title: 'Нормативная база', subtitle: 'Реестр СП, ГОСТ, статусы проверки и проектные нормативные профили.' },
  units: { title: 'Единицы измерения', subtitle: 'Преобразование инженерных величин и контроль размерностей.' },
  storage: { title: 'Хранилище', subtitle: 'Объём фото, сканов, шаблонов и расчётов по объектам, свободное место браузера и разгрузка локальной базы.' },
  'self-check': { title: 'Самопроверка', subtitle: 'Сквозные сценарии на изолированном демо-проекте: набор, акт и подпись, Word, том ИД, запрет записи и слияние синхронизации.' },
  settings: { title: 'Настройки', subtitle: 'Параметры интерфейса, тема площадки, обмен проектами и резервные копии.' },
};

const navItems: { id: Page; label: string; icon: typeof Home; group: string; workspaces?: Workspace[] }[] = [
  { id: 'overview', label: 'Обзор', icon: Home, group: 'Рабочее' },
  { id: 'projects', label: 'Проекты и объекты', icon: Building2, group: 'Рабочее' },
  { id: 'field', label: 'Полевые расчёты', icon: HardHat, group: 'Инструменты' },
  { id: 'geometry', label: 'Геометрия PRO', icon: Ruler, group: 'Инструменты' },
  { id: 'loads', label: 'Нагрузки и МКЭ', icon: Activity, group: 'Инструменты', workspaces: ['constructor'] },
  { id: 'calculations', label: 'Расчёты', icon: Calculator, group: 'Инструменты', workspaces: ['constructor'] },
  { id: 'documents', label: 'Документы и ПТО', icon: FileText, group: 'Инструменты' },
  { id: 'materials', label: 'Материалы', icon: Boxes, group: 'Справочники' },
  { id: 'norms', label: 'Нормативная база', icon: BookOpen, group: 'Справочники' },
  { id: 'units', label: 'Единицы измерения', icon: Ruler, group: 'Справочники' },
  { id: 'storage', label: 'Хранилище', icon: HardDrive, group: 'Справочники' },
  { id: 'self-check', label: 'Самопроверка', icon: FileCheck2, group: 'Справочники' },
];

const workspaceInfo: Record<Workspace, { label: string; short: string; icon: typeof DraftingCompass; description: string }> = {
  constructor: { label: 'Конструктор', short: 'К', icon: DraftingCompass, description: 'Расчёт 2D рам/ферм, балок, геометрия и конструктивные проверки' },
  pto: { label: 'ПТО / Площадка', short: 'П', icon: ClipboardList, description: 'ВОР, КС-6а, входной контроль, геодезия, прогрев бетона и фотофиксация' },
};

function readInitialTheme(): ThemeMode {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === 'site-light' ? 'site-light' : 'dark';
  } catch {
    return 'dark';
  }
}

function formatBytesMb(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '—';
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

type DayOneStats = Omit<DayOneFacts, 'projectCount'>;

const EMPTY_DAY_ONE_STATS: DayOneStats = {
  activeProjectId: '',
  workItemCount: 0,
  actCount: 0,
  signedActCount: 0,
  idKitDocumentsCount: 0,
  idTransferSaved: false,
  idKitAssembled: false,
};

function OverviewDashboard({
  workspace,
  registry,
  activeProjectId,
  onSelectProject,
  onNavigate,
  onDataChanged,
  onNotify,
  onAction,
  projectCount,
  calculationCount,
  workItemCount,
  inspectionCount,
  storageUsageText,
  alerts,
  onOpenAlert,
  onOpenAlerts,
  dayOneStats,
}: {
  workspace: Workspace;
  registry: ProjectRegistry;
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onNavigate: (page: Page, screen?: string) => void;
  onDataChanged: () => void;
  onNotify: (msg: string) => void;
  onAction: () => void;
  projectCount: number;
  calculationCount: number;
  workItemCount: number;
  inspectionCount: number;
  storageUsageText: string;
  alerts: SiteAlert[];
  onOpenAlert: (alert: SiteAlert) => void;
  onOpenAlerts: () => void;
  dayOneStats: DayOneStats;
}) {
  const meta = pageMeta.overview;
  const WIcon = workspaceInfo[workspace].icon;
  const [overviewMode, setOverviewMode] = useState<OverviewMode>(readOverviewMode);
  const dayOneProgress = useMemo(
    () => buildDayOneProgress({ projectCount, ...dayOneStats }),
    [projectCount, dayOneStats],
  );
  const pilotReadiness = useMemo(() => buildPilotReadiness(dayOneProgress), [dayOneProgress]);
  const activeProject = registry.projects.find(project => project.id === activeProjectId) ?? null;
  const activeElementCount = activeProject
    ? registry.elements.filter(element => element.projectId === activeProject.id).length
    : 0;
  const setOverviewModePersisted = (next: OverviewMode) => {
    setOverviewMode(next);
    try { window.localStorage.setItem(OVERVIEW_MODE_KEY, next); } catch { /* ignore storage errors */ }
  };
  const overdueAlertCount = alerts.filter(a => a.overdue).length;
  const criticalAlertCount = alerts.filter(a => a.severity === 'critical').length;
  const warningAlertCount = alerts.filter(a => a.severity === 'warning').length;
  return (
    <>
      <div className="page-heading">
        <div>
          <div className="breadcrumb">{workspaceInfo[workspace].label} <ChevronRight size={13} /> {meta.title}</div>
          <h1>{meta.title}</h1>
          <p>{overviewMode === 'pilot' ? 'Пилотный режим: короткий путь от ВОР до акта и тома ИД. Полный обзор — одной кнопкой.' : meta.subtitle}</p>
        </div>
        <div className="section-actions">
          <button type="button" className="secondary-button" onClick={() => setOverviewModePersisted(overviewMode === 'pilot' ? 'full' : 'pilot')}>
            {overviewMode === 'pilot' ? <><SlidersHorizontal size={15} /> Полный обзор</> : <><Home size={15} /> Пилотный режим</>}
          </button>
          {overviewMode === 'full' && (
            <button className="primary-button" onClick={onAction}><Plus size={17} /> Создать проект</button>
          )}
        </div>
      </div>
      {overviewMode === 'pilot' ? (
        <PilotOverview
          project={activeProject}
          projectCount={projectCount}
          elementCount={activeElementCount}
          readiness={pilotReadiness}
          workItemCount={dayOneStats.workItemCount}
          actCount={dayOneStats.actCount}
          signedActCount={dayOneStats.signedActCount}
          idKitDocumentsCount={dayOneStats.idKitDocumentsCount}
          onOpenProjects={() => onNavigate('projects')}
          onOpenDocuments={screen => onNavigate('documents', screen)}
          onOpenTarget={target => (
            target.page === 'projects'
              ? onNavigate('projects')
              : onNavigate('documents', target.screen)
          )}
          onShowFull={() => setOverviewModePersisted('full')}
        />
      ) : (
      <>
      <DayOneStartCard
        progress={dayOneProgress}
        onOpenStep={step => (
          step.target.page === 'projects'
            ? onNavigate('projects')
            : onNavigate('documents', step.target.screen)
        )}
      />
      <SiteTodayHub
        projects={registry.projects}
        elements={registry.elements}
        activeProjectId={activeProjectId}
        onSelectProject={onSelectProject}
        onNavigate={p => onNavigate(p)}
        onDataChanged={onDataChanged}
        onNotify={onNotify}
      />
      <div className="welcome-card">
        <div className="welcome-copy">
          <span className="kicker">РАБОЧЕЕ ПРОСТРАНСТВО</span>
          <h2>{workspaceInfo[workspace].label}</h2>
          <p>{workspaceInfo[workspace].description}. Все данные, чертежи, ведомости и журналы работают автономно на устройстве.</p>
          <button className="text-button" onClick={() => window.dispatchEvent(new CustomEvent('eo:navigate', { detail: 'field' }))}>
            Открыть полевые расчёты <ChevronRight size={15} />
          </button>
        </div>
        <div className="welcome-art"><WIcon size={74} strokeWidth={1.15} /><span className="art-ring ring-one" /><span className="art-ring ring-two" /></div>
      </div>
      <div className="metric-grid">
        <Metric icon={Building2} label="Проекты" value={String(projectCount)} hint={projectCount === 0 ? 'Создайте первый объект' : 'Сохранены локально'} />
        <Metric icon={Calculator} label="Расчёты" value={String(calculationCount)} hint="Снимки и задачи с SHA-256" />
        <Metric icon={FileText} label="ВОР / Журнал ПТО" value={`${workItemCount} / ${inspectionCount}`} hint="Позиции ВОР и записи АОСР" />
        <Metric icon={Database} label="Хранилище" value={storageUsageText} hint={`IndexedDB v${DATABASE_SCHEMA_VERSION} (offline-first)`} />
      </div>
      <div className="content-grid">
        <section className="surface-card">
          <div className="card-title"><div><span className="kicker">БЫСТРЫЙ ДОСТУП НА ПЛОЩАДКЕ</span><h3>Основные инструменты</h3></div><SlidersHorizontal size={18} /></div>
          <div className="quick-grid">
            <QuickAction icon={HardHat} title="Полевые расчёты" detail="Арматура, бетон, грунт, СП 63/16/22" onClick={() => window.dispatchEvent(new CustomEvent('eo:navigate', { detail: 'field' }))} />
            <QuickAction icon={Camera} title="Документы ПТО и фото" detail="ВОР, КС-6а, геодезия, прогрев, АОСР" onClick={() => window.dispatchEvent(new CustomEvent('eo:navigate', { detail: 'documents' }))} />
            <QuickAction icon={Ruler} title="Геометрия PRO" detail="2D/DXF, слои, сечения Ix/Wx, 3D-объёмы" onClick={() => window.dispatchEvent(new CustomEvent('eo:navigate', { detail: 'geometry' }))} />
            <QuickAction icon={Activity} title={workspace === 'constructor' ? 'Нагрузки и МКЭ' : 'Проекты и объекты'} detail={workspace === 'constructor' ? '2D рама, фермы, балка и сортамент' : 'Иерархия объекта и шаблон'} onClick={() => window.dispatchEvent(new CustomEvent('eo:navigate', { detail: workspace === 'constructor' ? 'loads' : 'projects' }))} />
          </div>
        </section>
        <section className="surface-card status-card">
          <div className="card-title"><div><span className="kicker">СИГНАЛЫ ПО АКТИВНОМУ ОБЪЕКТУ</span><h3>Контроль площадки ({alerts.length})</h3></div><ShieldCheck size={18} /></div>
          {alerts.length === 0 ? (
            <>
              <div className="status-line"><span className="status-dot" /> Просроченных замечаний и критических отклонений нет</div>
              <div className="status-line"><span className="status-dot" /> Незакрытых документов и долгов по приёмке нет</div>
              <div className="status-line"><span className="status-dot" /> Локальная база IndexedDB v{DATABASE_SCHEMA_VERSION} активна</div>
              <div className="status-line"><span className="status-dot" /> Доступен обмен проектами без перезаписи</div>
            </>
          ) : (
            <>
              <div className="status-line">
                <span className="status-dot" />
                Сигналов: {alerts.length} · просрочено: {overdueAlertCount} · критично: {criticalAlertCount} · предупреждений: {warningAlertCount}
              </div>
              {alerts.slice(0, 4).map(a => (
                <button
                  type="button"
                  className={`alert-line alert-line-button ${a.severity}`}
                  key={a.id}
                  onClick={() => onOpenAlert(a)}
                >
                  <b>{a.title}</b>
                  <small>{a.detail}</small>
                  <span className="alert-line-jump">Открыть запись →</span>
                </button>
              ))}
              <button type="button" className="text-button status-alerts-link" onClick={onOpenAlerts}>
                Все сигналы ({alerts.length}) <ChevronRight size={14} />
              </button>
            </>
          )}
          <div className="status-note">Справочные коэффициенты СП/ГОСТ требуют сверки с рабочим проектом.</div>
        </section>
      </div>
      </>
      )}
    </>
  );
}

function Metric({ icon: Icon, label, value, hint }: { icon: typeof Home; label: string; value: string; hint: string }) {
  return <div className="metric-card"><div className="metric-top"><span>{label}</span><Icon size={17} /></div><b>{value}</b><small>{hint}</small></div>;
}
function QuickAction({ icon: Icon, title, detail, onClick }: { icon: typeof Home; title: string; detail: string; onClick: () => void }) {
  return <button className="quick-action" onClick={onClick}><span className="quick-icon"><Icon size={19} /></span><span><b>{title}</b><small>{detail}</small></span><ChevronRight size={16} /></button>;
}

function SettingsPanel({
  registry,
  activeProjectId,
  theme,
  onThemeChange,
  storageEstimate,
  onRestore,
  onMerged,
  onNotify,
  onOpenStorage,
}: {
  registry: ProjectRegistry;
  activeProjectId: string;
  theme: ThemeMode;
  onThemeChange: (next: ThemeMode) => void;
  storageEstimate: { usage?: number; quota?: number } | null;
  onRestore: (data: Awaited<ReturnType<typeof readBackup>>) => Promise<void>;
  onMerged: () => Promise<void>;
  onNotify: (message: string) => void;
  onOpenStorage: () => void;
}) {
  const [compact, setCompact] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [exportProjId, setExportProjId] = useState(activeProjectId || registry.projects[0]?.id || '');
  const fileRef = useRef<HTMLInputElement>(null);
  const mergeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeProjectId && registry.projects.some(p => p.id === activeProjectId)) setExportProjId(activeProjectId);
    else if (!registry.projects.some(p => p.id === exportProjId)) setExportProjId(registry.projects[0]?.id ?? '');
  }, [activeProjectId, registry.projects, exportProjId]);

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportBackup = async () => {
    setBackupBusy(true);
    try {
      const blob = await createBackup(registry);
      downloadBlob(blob, `engineering-office-pro-backup-${new Date().toISOString().slice(0, 10)}.zip`);
      onNotify('Полная резервная копия создана.');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось создать резервную копию.'); }
    finally { setBackupBusy(false); }
  };

  const importBackup = async (file?: File) => {
    if (!file) return;
    setBackupBusy(true);
    try {
      const restored = await readBackup(file);
      const count = restored.registry.projects.length;
      if (!window.confirm(`Восстановить полную резервную копию от ${new Date(restored.createdAt).toLocaleString('ru-RU')}? Текущие данные будут заменены. Проектов: ${count}.`)) return;
      await onRestore(restored);
      onNotify(`Данные восстановлены целиком. Проектов: ${count}.`);
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось восстановить резервную копию.'); }
    finally { setBackupBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const exportOneProject = async () => {
    if (!exportProjId) { onNotify('Выберите проект для выгрузки.'); return; }
    setBackupBusy(true);
    try {
      const pkg = await exportProjectPackage(registry, exportProjId);
      downloadBlob(pkg.blob, pkg.fileName);
      onNotify('Пакет выбранного проекта выгружен.');
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось выгрузить пакет проекта.'); }
    finally { setBackupBusy(false); }
  };

  const mergeOneProject = async (file?: File) => {
    if (!file) return;
    setBackupBusy(true);
    try {
      const rep = await mergeProjectPackage(file);
      await onMerged();
      onNotify(`Слияние «${rep.projectName}»: добавлено ${rep.added}, обновлено ${rep.updated}, пропущено устар. ${rep.skippedOlder}.`);
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Не удалось объединить пакет проекта.'); }
    finally { setBackupBusy(false); if (mergeRef.current) mergeRef.current.value = ''; }
  };

  const usagePct = storageEstimate?.usage && storageEstimate?.quota ? ((storageEstimate.usage / storageEstimate.quota) * 100).toFixed(2) : null;
  return (
    <div className={`settings-layout ${compact ? 'compact' : ''}`}>
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ИНТЕРФЕЙС И ПЛОЩАДКА</span><h3>Отображение</h3></div><Settings size={18} /></div>
        <SettingToggle title="Светлая высококонтрастная тема (площадка / солнце)" description="Улучшает читаемость на улице при ярком дневном освещении." value={theme === 'site-light'} onChange={v => onThemeChange(v ? 'site-light' : 'dark')} />
        <SettingToggle title="Компактный режим" description="Уменьшить вертикальные отступы в списках и карточках." value={compact} onChange={setCompact} />
      </section>
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ХРАНЕНИЕ И ДАННЫЕ</span><h3>Локальная работа</h3></div><Database size={18} /></div>
        <div className="setting-row"><div><b>Режим приложения</b><span>Offline-first · PWA</span></div><span className="setting-value">Включён</span></div>
        <div className="setting-row"><div><b>Хранилище IndexedDB</b><span>{storageEstimate ? `${formatBytesMb(storageEstimate.usage)} из ${formatBytesMb(storageEstimate.quota)}${usagePct ? ` (${usagePct}%)` : ''}` : 'Локальная база в браузере'}</span></div><span className="setting-value">Активно</span></div>
        <div className="setting-row"><div><b>Сохранённые данные</b><span>{countLabel(registry.projects.length, 'проект', 'проекта', 'проектов')} · {countLabel(registry.objects.length, 'объект', 'объекта', 'объектов')} · {countLabel(registry.buildings.length, 'здание', 'здания', 'зданий')} · {countLabel(registry.levels.length, 'уровень', 'уровня', 'уровней')} · {countLabel(registry.elements.length, 'элемент', 'элемента', 'элементов')}</span></div><span className="setting-value">Локально</span></div>
        <div className="setting-row"><div><b>Разгрузка базы</b><span>Объём вложений по объектам, сжатие фото, удаление вложений и выгрузка архивом.</span></div><button type="button" className="secondary-button compact-button" onClick={onOpenStorage}><HardDrive size={14} /> Открыть хранилище</button></div>
      </section>
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ОБМЕН ПРОЕКТАМИ (ОБЪЕКТ — ОФИС)</span><h3>Выборочный экспорт и умное слияние</h3></div><Building2 size={18} /></div>
        <p className="backup-description">Позволяет передать один проект между устройствами и объединить изменения по номеру ревизии и дате без удаления других проектов на устройстве.</p>
        {registry.projects.length > 0 && (
          <div className="form-grid" style={{ marginBottom: 12 }}>
            <label className="form-wide">Проект для выгрузки
              <select value={exportProjId} onChange={e => setExportProjId(e.target.value)}>
                {registry.projects.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
              </select>
            </label>
          </div>
        )}
        <div className="backup-actions">
          <button className="primary-button" onClick={exportOneProject} disabled={backupBusy || !exportProjId}><FileText size={15} /> Выгрузить проект</button>
          <button className="secondary-button" onClick={() => mergeRef.current?.click()} disabled={backupBusy}><Database size={15} /> Объединить из ZIP</button>
          <input ref={mergeRef} type="file" accept=".zip,application/zip" hidden onChange={event => void mergeOneProject(event.target.files?.[0])} />
        </div>
      </section>
      <P2pSyncPanel registry={registry} selectedProjectId={exportProjId} onNotify={onNotify} onProjectMerged={onMerged} />
      <section className="surface-card settings-section">
        <div className="card-title"><div><span className="kicker">ПОЛНАЯ КОПИЯ БАЗЫ</span><h3>Резервное копирование</h3></div><ShieldCheck size={18} /></div>
        <p className="backup-description">Полный ZIP-архив содержит все проекты, расчёты, ВОР, КС-6а, партии, геодезию, фотофиксацию и манифест SHA-256. Восстановление заменяет всю базу целиком.</p>
        <div className="backup-actions">
          <button className="primary-button" onClick={exportBackup} disabled={backupBusy}><FileText size={15} /> {backupBusy ? 'Обработка…' : 'Полная ZIP-копия'}</button>
          <button className="secondary-button" onClick={() => fileRef.current?.click()} disabled={backupBusy}><Database size={15} /> Заменить базу из ZIP</button>
          <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={event => void importBackup(event.target.files?.[0])} />
        </div>
        <small className="backup-footnote">Версия платформы: {PLATFORM_VERSION} · База данных IndexedDB v{DATABASE_SCHEMA_VERSION}.</small>
      </section>
    </div>
  );
}

function SettingToggle({ title, description, value, onChange }: { title: string; description: string; value: boolean; onChange: (v: boolean) => void }) {
  return <div className="setting-row"><div><b>{title}</b><span>{description}</span></div><button className={`switch ${value ? 'on' : ''}`} role="switch" aria-label={title} aria-checked={value} onClick={() => onChange(!value)}><i /></button></div>;
}

export function App() {
  const [workspace, setWorkspace] = useState<Workspace>('constructor');
  const { route, go, back } = useHashRoute('overview');
  const page: Page = (route.page in pageMeta ? route.page : 'overview') as Page;
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(readInitialTheme);
  const [projectRegistry, setProjectRegistry] = useState<ProjectRegistry>(() => ({ ...EMPTY_PROJECT_REGISTRY }));
  const [activeProjectId, setActiveProjectId] = useState<string>(() => {
    try { return window.localStorage.getItem(ACTIVE_PROJECT_KEY) ?? ''; } catch { return ''; }
  });
  const [calculationCount, setCalculationCount] = useState(0);
  const [workItemCount, setWorkItemCount] = useState(0);
  const [inspectionCount, setInspectionCount] = useState(0);
  const [dayOneStats, setDayOneStats] = useState<DayOneStats>(EMPTY_DAY_ONE_STATS);
  const [alerts, setAlerts] = useState<SiteAlert[]>([]);
  const [storageEstimate, setStorageEstimate] = useState<{ usage?: number; quota?: number } | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [storageError, setStorageError] = useState('');
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'site-light' ? '#eef2f6' : '#0a111c');
    try { window.localStorage.setItem(THEME_STORAGE_KEY, theme); } catch { /* ignore storage errors */ }
  }, [theme]);

  const refreshCounts = async (projId = activeProjectId) => {
    try {
      const [calculations, workItems, inspections, pourLogs, geodeticPoints, batches, solids, geometries, executiveActs, weldingLogs, idTransfers, testReports, acceptances] = await Promise.all([
        calculationRepository.list(),
        ptoRepository.listWorkItems(),
        ptoRepository.listInspections(),
        ptoRepository.listPourLogs(),
        ptoRepository.listGeodetic(),
        ptoRepository.listBatches(),
        solidRepository.list(),
        geometryRepository.list(),
        ptoRepository.listActs(),
        ptoRepository.listWeldingLogs(),
        ptoRepository.listIdTransfers(),
        ptoRepository.listTestReports(),
        ptoRepository.listAcceptances(),
      ]);
      setCalculationCount(calculations.length);
      setWorkItemCount(workItems.length);
      setInspectionCount(inspections.length);
      let batchScanOwnerIds: string[] | undefined;
      if (projId) {
        const batchIds = batches
          .filter(batch => batch.projectId === projId && batch.status !== 'rejected')
          .map(batch => batch.id);
        if (batchIds.length === 0) {
          batchScanOwnerIds = [];
        } else {
          try {
            batchScanOwnerIds = await ptoRepository.listAttachmentOwnerIds(batchIds);
          } catch {
            // Без списка сканов сигнал о партиях не строим, чтобы не давать ложных срабатываний.
            batchScanOwnerIds = undefined;
          }
        }
      }
      const projectWorkItems = projId ? workItems.filter(w => w.projectId === projId) : [];
      const projectActs = projId ? executiveActs.filter(a => a.projectId === projId) : [];
      const idTransfer = projId
        ? {
          record: idTransfers.find(t => t.projectId === projId) ?? null,
          report: buildIdCompletenessReport({
            acts: projectActs,
            workItems: projectWorkItems,
            batches: batches.filter(b => b.projectId === projId),
            attachments: [],
            inspections: inspections.filter(i => i.projectId === projId),
            geodeticPoints: geodeticPoints.filter(g => g.projectId === projId),
            pourLogs: pourLogs.filter(p => p.projectId === projId),
            weldingLogs: weldingLogs.filter(w => w.projectId === projId),
          }),
        }
        : null;
      setDayOneStats(projId ? {
        activeProjectId: projId,
        workItemCount: projectWorkItems.length,
        actCount: projectActs.length,
        signedActCount: projectActs.filter(act => act.status === 'signed' || getActSignatureSummary(act).allSigned).length,
        idKitDocumentsCount: idTransfer?.report.entries.length ?? 0,
        idTransferSaved: Boolean(idTransfer?.record),
        idKitAssembled: isIdKitAssembled(projId),
      } : EMPTY_DAY_ONE_STATS);
      setAlerts(projId ? buildSiteAlerts({
        projectId: projId,
        inspections,
        pourLogs,
        workItems,
        geodeticPoints,
        batches,
        solids,
        geometries,
        calculations,
        acts: executiveActs,
        testReports,
        acceptances,
        batchScanOwnerIds,
        idTransfer,
      }) : []);
    } catch (error) {
      // Сводка по базе — вспомогательная: её сбой не должен ломать экран и давать необработанный отказ.
      console.error('Не удалось обновить сводку по локальной базе', error);
    }
    const est = await readBrowserStorageEstimate();
    if (est) setStorageEstimate(est);
  };

  useEffect(() => {
    let active = true;
    projectRepository.load().then(async registry => {
      if (!active) return;
      setProjectRegistry(registry);
      const initialProj = registry.projects.some(p => p.id === activeProjectId)
        ? activeProjectId
        : (registry.projects[0]?.id ?? '');
      await refreshCounts(initialProj);
      if (active) setStorageReady(true);
    }).catch(error => {
      if (active) { setStorageError(error instanceof Error ? error.message : 'Не удалось открыть локальную базу данных.'); setStorageReady(true); }
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (projectRegistry.projects.length === 0) {
      if (activeProjectId !== '') setActiveProjectId('');
      return;
    }
    if (!projectRegistry.projects.some(p => p.id === activeProjectId)) {
      setActiveProjectId(projectRegistry.projects[0].id);
    }
  }, [projectRegistry.projects, activeProjectId]);

  useEffect(() => {
    try { window.localStorage.setItem(ACTIVE_PROJECT_KEY, activeProjectId); } catch { /* ignore storage errors */ }
    if (storageReady) void refreshCounts(activeProjectId).catch(() => undefined);
  }, [activeProjectId, page, storageReady]);

  useEffect(() => () => { if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current); }, []);
  useEffect(() => {
    const handler = (event: Event) => {
      const target = (event as CustomEvent<Page>).detail;
      if (target in pageMeta) go(target);
    };
    window.addEventListener('eo:navigate', handler);
    return () => window.removeEventListener('eo:navigate', handler);
  }, [go]);
  useEffect(() => {
    if (!(route.page in pageMeta)) go('overview');
  }, [route.page, go]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen(value => !value);
      }
      if (event.key === 'Escape') { setSearchOpen(false); setSidebarOpen(false); setAlertsOpen(false); setHelpOpen(false); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const visibleNav = useMemo(
    () => navItems.filter(item => isNavigationItemVisible(workspace, item)),
    [workspace],
  );
  const navGroups = [...new Set(visibleNav.map(item => item.group))];
  const notify = (message: string) => {
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(''), 3600);
  };
  // Запрос записи в режиме просмотра отклонён хранилищем — показываем причину.
  useEffect(() => {
    const onWriteDenied = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      if (!message) return;
      if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
      setToast(message);
      toastTimer.current = window.setTimeout(() => setToast(''), 4200);
    };
    window.addEventListener(WRITE_DENIED_EVENT, onWriteDenied);
    return () => window.removeEventListener(WRITE_DENIED_EVENT, onWriteDenied);
  }, []);
  const navigate = (next: Page, screen?: string) => { go(next, screen); setSidebarOpen(false); setSearchOpen(false); setAlertsOpen(false); };
  const openSearchResult = (record: ProjectSearchRecord) => {
    const plan = resolveSearchNavigation(record);
    setActiveProjectId(record.projectId);
    if (plan.focus) requestRecordFocus(plan.focus);
    go(plan.page, plan.screen);
    setSidebarOpen(false);
    setSearchOpen(false);
    setAlertsOpen(false);
  };
  const openSearchSection = (pageId: string) => {
    if (pageId in pageMeta) navigate(pageId as Page);
  };
  const openAlert = (alert: SiteAlert) => {
    setAlertsOpen(false);
    setSidebarOpen(false);
    setSearchOpen(false);
    if (alert.focus) {
      requestRecordFocus({
        kind: alert.focus.kind,
        id: alert.focus.id,
        projectId: activeProjectId,
        elementId: alert.focus.kind === 'element' ? alert.focus.id : null,
      });
    }
    go(alert.targetPage, alert.screen);
  };
  const demoAction = () => go('projects');

  const saveRegistry = async (restored: Awaited<ReturnType<typeof readBackup>>) => {
    await database.transaction('rw', [database.projects, database.objects, database.buildings, database.levels, database.elements, database.calculations, database.calculationRevisions, database.normDocuments, database.normProfiles, database.geometryModels, database.geometryRevisions, database.drawings2D, database.drawingRevisions, database.sectionModels, database.sectionRevisions, database.materials, database.solidModels, database.solidRevisions, database.loadCases, database.loadActions, database.loadCaseRevisions, database.loadActionRevisions, database.loadCombinations, database.loadCombinationRevisions, database.structuralModels, database.structuralModelRevisions, database.structuralLoadAssignments, database.structuralLoadAssignmentRevisions, database.ptoWorkItems, database.fieldInspections, database.fieldAttachments, database.concretePourLogs, database.workAcceptances, database.materialBatches, database.geodeticMeasurements, database.executiveActs, database.projectParticipants, database.ptoScheduleItems, database.weldingLogs, database.drawingMarkups, database.ttkTemplates, database.kokkInspections, database.pprDocuments, database.idTransferActs, database.constructionNotices, database.testReports, database.installLogs, database.supervisionEntries, database.prescriptions, database.ifcModels], async () => {
      await Promise.all([database.projects.clear(), database.objects.clear(), database.buildings.clear(), database.levels.clear(), database.elements.clear()]);
      const registry = restored.registry;
      if (registry.projects.length) await database.projects.bulkPut(registry.projects);
      if (registry.objects.length) await database.objects.bulkPut(registry.objects);
      if (registry.buildings.length) await database.buildings.bulkPut(registry.buildings);
      if (registry.levels.length) await database.levels.bulkPut(registry.levels);
      if (registry.elements.length) await database.elements.bulkPut(registry.elements);
      await Promise.all([database.calculations.clear(), database.calculationRevisions.clear(), database.normDocuments.clear(), database.normProfiles.clear(), database.geometryModels.clear(), database.geometryRevisions.clear(), database.drawings2D.clear(), database.drawingRevisions.clear(), database.sectionModels.clear(), database.sectionRevisions.clear(), database.materials.clear(), database.solidModels.clear(), database.solidRevisions.clear(), database.loadCases.clear(), database.loadActions.clear(), database.loadCaseRevisions.clear(), database.loadActionRevisions.clear(), database.loadCombinations.clear(), database.loadCombinationRevisions.clear(), database.structuralModels.clear(), database.structuralModelRevisions.clear(), database.structuralLoadAssignments.clear(), database.structuralLoadAssignmentRevisions.clear(), database.ptoWorkItems.clear(), database.fieldInspections.clear(), database.fieldAttachments.clear(), database.concretePourLogs.clear(), database.workAcceptances.clear(), database.materialBatches.clear(), database.geodeticMeasurements.clear(), database.executiveActs.clear(), database.projectParticipants.clear(), database.ptoScheduleItems.clear(), database.weldingLogs.clear(), database.drawingMarkups.clear(), database.ttkTemplates.clear(), database.kokkInspections.clear(), database.pprDocuments.clear(), database.idTransferActs.clear(), database.constructionNotices.clear(), database.testReports.clear(), database.installLogs.clear(), database.supervisionEntries.clear(), database.prescriptions.clear(), database.ifcModels.clear()]);
      if (restored.calculations.length) await database.calculations.bulkPut(restored.calculations);
      if (restored.calculationRevisions.length) await database.calculationRevisions.bulkPut(restored.calculationRevisions);
      if (restored.normDocuments.length) await database.normDocuments.bulkPut(restored.normDocuments);
      if (restored.normProfiles.length) await database.normProfiles.bulkPut(restored.normProfiles);
      if (restored.geometryModels.length) await database.geometryModels.bulkPut(restored.geometryModels);
      if (restored.geometryRevisions.length) await database.geometryRevisions.bulkPut(restored.geometryRevisions);
      if (restored.drawings2D.length) await database.drawings2D.bulkPut(restored.drawings2D);
      if (restored.drawingRevisions.length) await database.drawingRevisions.bulkPut(restored.drawingRevisions);
      if (restored.sectionModels.length) await database.sectionModels.bulkPut(restored.sectionModels);
      if (restored.sectionRevisions.length) await database.sectionRevisions.bulkPut(restored.sectionRevisions);
      if (restored.materials.length) await database.materials.bulkPut(restored.materials);
      if (restored.solidModels.length) await database.solidModels.bulkPut(restored.solidModels);
      if (restored.solidRevisions.length) await database.solidRevisions.bulkPut(restored.solidRevisions);
      if (restored.loadCases.length) await database.loadCases.bulkPut(restored.loadCases);
      if (restored.loadActions.length) await database.loadActions.bulkPut(restored.loadActions);
      if (restored.loadCaseRevisions.length) await database.loadCaseRevisions.bulkPut(restored.loadCaseRevisions);
      if (restored.loadActionRevisions.length) await database.loadActionRevisions.bulkPut(restored.loadActionRevisions);
      if (restored.loadCombinations.length) await database.loadCombinations.bulkPut(restored.loadCombinations);
      if (restored.loadCombinationRevisions.length) await database.loadCombinationRevisions.bulkPut(restored.loadCombinationRevisions);
      if (restored.structuralModels.length) await database.structuralModels.bulkPut(restored.structuralModels);
      if (restored.structuralModelRevisions.length) await database.structuralModelRevisions.bulkPut(restored.structuralModelRevisions);
      if (restored.structuralLoadAssignments.length) await database.structuralLoadAssignments.bulkPut(restored.structuralLoadAssignments);
      if (restored.structuralLoadAssignmentRevisions.length) await database.structuralLoadAssignmentRevisions.bulkPut(restored.structuralLoadAssignmentRevisions);
      if (restored.ptoWorkItems.length) await database.ptoWorkItems.bulkPut(restored.ptoWorkItems);
      if (restored.fieldInspections.length) await database.fieldInspections.bulkPut(restored.fieldInspections);
      if (restored.fieldAttachments.length) await database.fieldAttachments.bulkPut(restored.fieldAttachments);
      if (restored.concretePourLogs.length) await database.concretePourLogs.bulkPut(restored.concretePourLogs);
      if (restored.workAcceptances.length) await database.workAcceptances.bulkPut(restored.workAcceptances);
      if (restored.materialBatches.length) await database.materialBatches.bulkPut(restored.materialBatches);
      if (restored.geodeticMeasurements.length) await database.geodeticMeasurements.bulkPut(restored.geodeticMeasurements);
      if (restored.executiveActs.length) await database.executiveActs.bulkPut(restored.executiveActs);
      if (restored.projectParticipants.length) await database.projectParticipants.bulkPut(restored.projectParticipants);
      if (restored.ptoScheduleItems.length) await database.ptoScheduleItems.bulkPut(restored.ptoScheduleItems);
      if (restored.weldingLogs.length) await database.weldingLogs.bulkPut(restored.weldingLogs);
      if (restored.drawingMarkups.length) await database.drawingMarkups.bulkPut(restored.drawingMarkups);
      if (restored.ttkTemplates.length) await database.ttkTemplates.bulkPut(restored.ttkTemplates);
      if (restored.kokkInspections.length) await database.kokkInspections.bulkPut(restored.kokkInspections);
      if (restored.pprDocuments.length) await database.pprDocuments.bulkPut(restored.pprDocuments);
      if (restored.idTransferActs.length) await database.idTransferActs.bulkPut(restored.idTransferActs);
      if (restored.constructionNotices.length) await database.constructionNotices.bulkPut(restored.constructionNotices);
      if (restored.testReports.length) await database.testReports.bulkPut(restored.testReports);
      if (restored.installLogs.length) await database.installLogs.bulkPut(restored.installLogs);
      if (restored.supervisionEntries.length) await database.supervisionEntries.bulkPut(restored.supervisionEntries);
      if (restored.prescriptions.length) await database.prescriptions.bulkPut(restored.prescriptions);
      if (restored.ifcModels.length) await database.ifcModels.bulkPut(restored.ifcModels);
    });
    setProjectRegistry(restored.registry);
    await refreshCounts(restored.registry.projects[0]?.id ?? '');
    setStorageError('');
  };

  const reloadAfterMerge = async () => {
    const reg = await projectRepository.load();
    setProjectRegistry(reg);
    await refreshCounts();
  };

  const handleRegistryChange = (next: ProjectRegistry) => {
    setProjectRegistry(next);
    void projectRepository.replace(next).then(() => {
      void refreshCounts();
      notify('Изменения сохранены в локальной базе данных.');
    }).catch(error => {
      void projectRepository.load().then(setProjectRegistry).catch(() => undefined);
      notify(`Не удалось сохранить изменения: ${error instanceof Error ? error.message : 'ошибка IndexedDB'}`);
    });
  };

  const current = pageMeta[page];
  const WorkspaceIcon = workspaceInfo[workspace].icon;
  const storageUsageText = storageEstimate?.usage !== undefined ? formatBytesMb(storageEstimate.usage) : 'Локально';
  const overdueAlertCount = alerts.filter(a => a.overdue).length;
  const criticalAlertCount = alerts.filter(a => a.severity === 'critical').length;
  const warningAlertCount = alerts.filter(a => a.severity === 'warning').length;

  return (
    <AppNavProvider value={{ page, screen: route.screen, go, back }}>
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark"><HardHat size={21} /></div>
          <div><b>Инженерный офис <em>PRO</em></b><small>Инженерная платформа</small></div>
          <button className="icon-button close-sidebar" aria-label="Закрыть меню" onClick={() => setSidebarOpen(false)}><X size={18} /></button>
        </div>
        <div className="workspace-switch">
          <span className="workspace-icon"><WorkspaceIcon size={18} /></span>
          <div><small>РАБОЧЕЕ ПРОСТРАНСТВО</small><b>{workspaceInfo[workspace].label}</b></div>
          <button className="icon-button" aria-label="Сменить рабочее пространство" onClick={() => { setWorkspace(workspace === 'constructor' ? 'pto' : 'constructor'); go('overview'); }}><ChevronDown size={17} /></button>
        </div>
        <div className="workspace-options">
          <button className={workspace === 'constructor' ? 'chosen' : ''} onClick={() => { setWorkspace('constructor'); go('overview'); }}><DraftingCompass size={16} /> Конструктор {workspace === 'constructor' && <Check size={14} />}</button>
          <button className={workspace === 'pto' ? 'chosen' : ''} onClick={() => { setWorkspace('pto'); go('overview'); }}><ClipboardList size={16} /> ПТО {workspace === 'pto' && <Check size={14} />}</button>
        </div>
        <div className="nav-tools">
          <button onClick={() => setSearchOpen(true)}><Search size={16} /> Быстрый поиск <kbd>⌘ K</kbd></button>
        </div>
        <nav className="main-nav">
          {visibleNav.length === 0 && <div className="nav-empty">Разделы не найдены</div>}
          {navGroups.map(group => (
            <div className="nav-group" key={group}>
              <span className="nav-label">{group}</span>
              {visibleNav.filter(item => item.group === group).map(item => {
                const Icon = item.icon;
                return (
                  <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => navigate(item.id)}>
                    <Icon size={17} /><span>{item.label}</span>{page === item.id && <span className="nav-active-mark" />}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="connection-card"><span className="connection-icon"><WifiOff size={16} /></span><div><b>Локальный режим</b><small>Работа без обязательной сети</small></div><span className="green-dot" /></div>
          <button className={`nav-item ${page === 'settings' ? 'active' : ''}`} onClick={() => navigate('settings')}><Settings size={17} /><span>Настройки</span></button>
          <button className="nav-item" onClick={() => { setHelpOpen(true); setSidebarOpen(false); }}><HelpCircle size={17} /><span>Справка</span></button>
          <div className="sidebar-version">ENGINEERING OFFICE PRO <span>{PLATFORM_VERSION}</span></div>
        </div>
      </aside>
      {sidebarOpen && <button className="sidebar-backdrop" aria-label="Закрыть меню" onClick={() => setSidebarOpen(false)} />}
      <div className="main-area">
        <header className="top-header">
          <div className="header-left">
            <button className="icon-button menu-button" aria-label="Открыть меню" onClick={() => setSidebarOpen(true)}><Menu size={20} /></button>
            <div className="mobile-brand"><HardHat size={18} /> <b>Инженер PRO</b></div>
            <div className="desktop-crumb"><span>{workspaceInfo[workspace].label}</span><ChevronRight size={14} /><b>{current.title}</b></div>
          </div>
          <div className="header-actions">
            {projectRegistry.projects.length > 0 && (
              <select
                className="header-project-select"
                aria-label="Активный проект"
                value={activeProjectId}
                onChange={e => setActiveProjectId(e.target.value)}
              >
                {projectRegistry.projects.map(p => <option key={p.id} value={p.id}>{p.code} · {p.name}</option>)}
              </select>
            )}
            <button
              className="icon-button theme-toggle-btn"
              aria-label="Справка по программе"
              title="Справка и инструкция"
              onClick={() => setHelpOpen(true)}
            >
              <HelpCircle size={18} />
            </button>
            <button
              className="icon-button theme-toggle-btn"
              aria-label={theme === 'site-light' ? 'Включить тёмную тему' : 'Включить светлую тему для площадки'}
              title={theme === 'site-light' ? 'Тёмная тема' : 'Светлая тема (солнце / площадка)'}
              onClick={() => setTheme(t => (t === 'dark' ? 'site-light' : 'dark'))}
            >
              {theme === 'site-light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
            <div className="online-indicator"><span /> Локальная работа</div>
            <button
              className="icon-button bell-button"
              aria-label={alerts.length > 0 ? `Оперативные сигналы: ${alerts.length}` : 'Оперативные сигналы'}
              onClick={() => setAlertsOpen(v => !v)}
            >
              <Bell size={18} />
              {alerts.length > 0 && <em className="alert-badge">{alerts.length}</em>}
            </button>
            <div className="user-avatar">И</div>
          </div>
        </header>
        <main className="page-content">
          {!storageReady ? (
            <div className="surface-card storage-loading">Открываем локальную базу данных…</div>
          ) : storageError ? (
            <div className="surface-card storage-error"><b>Проблема с локальным хранилищем</b><p>{storageError}</p><button className="secondary-button" onClick={() => window.location.reload()}>Повторить подключение</button></div>
          ) : (
            <ErrorBoundary resetKey={page}>
            <Suspense fallback={<div className="surface-card storage-loading">Загрузка инженерного модуля…</div>}>
              {page === 'projects' ? <ProjectsWorkspace registry={projectRegistry} onChange={handleRegistryChange} /> :
               page === 'units' ? <UnitsWorkspace /> :
               page === 'geometry' ? <GeometryWorkspace projects={projectRegistry.projects} elements={projectRegistry.elements} activeProjectId={activeProjectId} onNotify={notify} /> :
               page === 'field' ? <FieldCalculatorsWorkspace projects={projectRegistry.projects} elements={projectRegistry.elements} activeProjectId={activeProjectId} onNotify={notify} onCalculationSaved={() => void refreshCounts()} /> :
               page === 'loads' ? <LoadsWorkspace projects={projectRegistry.projects} elements={projectRegistry.elements} activeProjectId={activeProjectId} onNotify={notify} onCalculationSaved={() => void refreshCounts()} /> :
               page === 'documents' ? <DocumentsWorkspace projects={projectRegistry.projects} elements={projectRegistry.elements} registry={projectRegistry} activeProjectId={activeProjectId} onNotify={notify} /> :
               page === 'materials' ? <MaterialsWorkspace onNotify={notify} /> :
               page === 'calculations' ? <CalculationsWorkspace projects={projectRegistry.projects} activeProjectId={activeProjectId} onNotify={notify} onTasksChanged={() => void refreshCounts()} /> :
               page === 'norms' ? <NormsWorkspace onNotify={notify} /> :
               page === 'storage' ? <StorageWorkspace registry={projectRegistry} activeProjectId={activeProjectId} storageEstimate={storageEstimate} onDataChanged={() => void refreshCounts(activeProjectId)} onNotify={notify} /> :
               page === 'self-check' ? <SelfCheckWorkspace onNotify={notify} onDataChanged={() => void refreshCounts(activeProjectId)} /> :
               page === 'settings' ? <SettingsPanel registry={projectRegistry} activeProjectId={activeProjectId} theme={theme} onThemeChange={setTheme} storageEstimate={storageEstimate} onRestore={saveRegistry} onMerged={reloadAfterMerge} onNotify={notify} onOpenStorage={() => navigate('storage')} /> :
               <OverviewDashboard workspace={workspace} registry={projectRegistry} activeProjectId={activeProjectId} onSelectProject={setActiveProjectId} onNavigate={navigate} onDataChanged={() => void refreshCounts(activeProjectId)} onNotify={notify} onAction={demoAction} projectCount={projectRegistry.projects.length} calculationCount={calculationCount} workItemCount={workItemCount} inspectionCount={inspectionCount} storageUsageText={storageUsageText} alerts={alerts} onOpenAlert={openAlert} onOpenAlerts={() => setAlertsOpen(true)} dayOneStats={dayOneStats} />}
            </Suspense>
            </ErrorBoundary>
          )}
          <footer className="app-footer"><span>Инженерный офис PRO · {PLATFORM_VERSION}</span><span><ShieldCheck size={13} /> Площадка · ПТО · 2D МКЭ и конструктивные проверки</span></footer>
        </main>
        <nav className="mobile-bottom-nav">
          {([
            { id: 'overview', label: 'Обзор', icon: Home },
            { id: 'field', label: 'Калькулятор', icon: HardHat },
            { id: 'geometry', label: 'Геометрия', icon: Ruler },
            { id: 'documents', label: 'ПТО / Фото', icon: FileText },
          ] as const).map(item => {
            const Icon = item.icon;
            return <button key={item.id} className={page === item.id ? 'active' : ''} onClick={() => navigate(item.id)}><Icon size={19} /><span>{item.label}</span></button>;
          })}
          <button className={sidebarOpen ? 'active' : ''} onClick={() => setSidebarOpen(v => !v)}><Menu size={19} /><span>Меню</span></button>
        </nav>
      </div>

      {alertsOpen && (
        <div className="project-modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) setAlertsOpen(false); }}>
          <section className="project-modal" role="dialog" aria-modal="true" aria-label="Сигналы по активному объекту">
            <div className="project-modal-head">
              <div><span className="kicker">ОПЕРАТИВНЫЙ КОНТРОЛЬ</span><h2>Сигналы площадки ({alerts.length})</h2></div>
              <button className="icon-button" aria-label="Закрыть" onClick={() => setAlertsOpen(false)}><X size={18} /></button>
            </div>
            {alerts.length === 0 ? (
              <p className="muted-copy">По активному проекту нет просроченных замечаний, рисков замораживания бетона, превышений геодезии, перерасходов материалов и незакрытых документов.</p>
            ) : (
              <>
                <p className="muted-copy" style={{ marginBottom: 10 }}>
                  Активных сигналов: {alerts.length} · просрочено: {overdueAlertCount} · критично: {criticalAlertCount} · предупреждений: {warningAlertCount}.
                  Нажмите на сигнал, чтобы открыть запись.
                </p>
                <div className="geometry-list">
                  {alerts.map(a => (
                    <button
                      type="button"
                      className={`alert-line alert-line-button ${a.severity}`}
                      key={a.id}
                      onClick={() => openAlert(a)}
                    >
                      <b>{a.title}</b>
                      <small>{a.detail}</small>
                      <span className="alert-line-jump">Открыть запись →</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="project-modal-actions" style={{ marginTop: 14 }}>
              <button className="secondary-button" onClick={() => setAlertsOpen(false)}>Закрыть</button>
              <button className="primary-button" onClick={() => navigate('documents')}>Открыть «Документы и ПТО»</button>
            </div>
          </section>
        </div>
      )}

      <GlobalSearchPalette
        open={searchOpen}
        sections={visibleNav.map(item => ({ id: item.id, label: item.label, group: item.group }))}
        preferredProjectId={activeProjectId}
        onClose={() => setSearchOpen(false)}
        onOpenSection={openSearchSection}
        onOpenRecord={openSearchResult}
      />

      <HelpGuideModal open={helpOpen} onClose={() => setHelpOpen(false)} onNavigate={navigate} />

      {toast && <div className="toast" role="status"><span><Check size={16} /></span>{toast}<button aria-label="Закрыть" onClick={() => setToast('')}><X size={15} /></button></div>}
    </div>
    </AppNavProvider>
  );
}
