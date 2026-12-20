import { useEffect, useMemo, useState } from 'react';
import { Droplets, FileSpreadsheet, FileText, Plus, Save, Send, Trash2, Zap } from 'lucide-react';
import {
  SITE_POWER_DEFAULTS,
  SITE_POWER_KIND_LABELS,
  SITE_POWER_KINDS,
  SITE_POWER_SOURCE_LABELS,
  SITE_WELFARE_DEFAULT_NORMS,
  WATER_PIPE_DIAMETERS_MM,
  buildSitePlanPprDocx,
  calculateSitePowerLoads,
  calculateSiteWarehouseAreas,
  calculateSiteWaterDemand,
  calculateSiteWelfareAreas,
  summarizeSiteMachinery,
  type SitePowerKind,
  type SitePowerSourceKind,
} from '../../core/field/sitePlan';
import type { WorkScheduleTask } from '../../core/pto/model';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { exportCalculationReport } from '../calculations/reportExport';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');
const uid = () => crypto.randomUUID();

type SitePlanSub = 'power' | 'water' | 'warehouses' | 'welfare' | 'machinery' | 'summary';

interface PowerRow {
  id: string;
  name: string;
  kind: SitePowerKind;
  ratedKW: string;
  demandFactor: string;
  cosPhi: string;
}

interface WaterRow {
  id: string;
  name: string;
  shiftLiters: string;
}

interface WarehouseRow {
  id: string;
  name: string;
  totalQuantity: string;
  totalDays: string;
  storageDays: string;
  normPerM2: string;
  usageFactor: string;
}

interface WelfareStageRow {
  id: string;
  name: string;
  workers: string;
}

const DEFAULT_POWER_ROWS: PowerRow[] = [
  { id: 'pv-crane', name: 'Башенный кран', kind: 'power', ratedKW: '45', demandFactor: String(SITE_POWER_DEFAULTS.power.demandFactor), cosPhi: String(SITE_POWER_DEFAULTS.power.cosPhi) },
  { id: 'pv-weld', name: 'Сварочный трансформатор', kind: 'technological', ratedKW: '25', demandFactor: String(SITE_POWER_DEFAULTS.technological.demandFactor), cosPhi: String(SITE_POWER_DEFAULTS.technological.cosPhi) },
  { id: 'pv-light', name: 'Прожекторы и освещение', kind: 'lighting', ratedKW: '8', demandFactor: String(SITE_POWER_DEFAULTS.lighting.demandFactor), cosPhi: String(SITE_POWER_DEFAULTS.lighting.cosPhi) },
];

const DEFAULT_WATER_ROWS: WaterRow[] = [
  { id: 'pv-concrete', name: 'Полив бетона и уход', shiftLiters: '2500' },
  { id: 'pv-wash', name: 'Промывка и заправка техники', shiftLiters: '800' },
];

const DEFAULT_WAREHOUSE_ROWS: WarehouseRow[] = [
  { id: 'wh-sand', name: 'Песок строительный', totalQuantity: '120', totalDays: '30', storageDays: '5', normPerM2: '2', usageFactor: '0.6' },
  { id: 'wh-rc', name: 'Сборные ЖБ изделия', totalQuantity: '60', totalDays: '45', storageDays: '7', normPerM2: '1.2', usageFactor: '0.55' },
  { id: 'wh-steel', name: 'Металлопрокат', totalQuantity: '30', totalDays: '60', storageDays: '10', normPerM2: '1.8', usageFactor: '0.5' },
];

const DEFAULT_WELFARE_STAGES: WelfareStageRow[] = [
  { id: 'wf-prep', name: 'Подготовительный период', workers: '12' },
  { id: 'wf-main', name: 'Основной период (монтаж каркаса)', workers: '45' },
  { id: 'wf-finish', name: 'Отделочный период', workers: '25' },
];

/** Экран «Стройгенплан»: электро- и водоснабжение, склады, бытовки и техника стройплощадки. */
export function SitePlanWorkspace({
  projectId,
  elementId,
  projectName,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  projectName?: string;
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sub, setSub] = useState<SitePlanSub>('power');
  const [saving, setSaving] = useState(false);

  // Электроснабжение
  const [sourceKind, setSourceKind] = useState<SitePowerSourceKind>('transformer');
  const [reserveFactor, setReserveFactor] = useState('1.1');
  const [powerRows, setPowerRows] = useState<PowerRow[]>(DEFAULT_POWER_ROWS);

  // Водоснабжение
  const [waterRows, setWaterRows] = useState<WaterRow[]>(DEFAULT_WATER_ROWS);
  const [workers, setWorkers] = useState('30');
  const [householdNorm, setHouseholdNorm] = useState('25');
  const [demandFactor, setDemandFactor] = useState('1.5');
  const [fireFlow, setFireFlow] = useState('10');
  const [shiftHours, setShiftHours] = useState('8');
  const [waterVelocity, setWaterVelocity] = useState('1.5');

  // Склады
  const [warehouseRows, setWarehouseRows] = useState<WarehouseRow[]>(DEFAULT_WAREHOUSE_ROWS);

  // Бытовые помещения
  const [welfareStages, setWelfareStages] = useState<WelfareStageRow[]>(DEFAULT_WELFARE_STAGES);
  const [wfWardrobe, setWfWardrobe] = useState(String(SITE_WELFARE_DEFAULT_NORMS.wardrobeM2PerPerson));
  const [wfRest, setWfRest] = useState(String(SITE_WELFARE_DEFAULT_NORMS.restM2PerPerson));
  const [wfCanteen, setWfCanteen] = useState(String(SITE_WELFARE_DEFAULT_NORMS.canteenM2PerPerson));
  const [wfSanitary, setWfSanitary] = useState(String(SITE_WELFARE_DEFAULT_NORMS.sanitaryM2PerPerson));

  // Машины и механизмы по календарному графику проекта
  const [scheduleTasks, setScheduleTasks] = useState<WorkScheduleTask[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!projectId) {
      setScheduleTasks([]);
      return;
    }
    void ptoRepository.listSchedule(projectId)
      .then(rows => { if (!cancelled) setScheduleTasks(rows); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId]);

  const power = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSitePowerLoads({
          consumers: powerRows.map(r => ({
            id: r.id, name: r.name, kind: r.kind,
            ratedPowerKW: parseNum(r.ratedKW), demandFactor: parseNum(r.demandFactor), cosPhi: parseNum(r.cosPhi),
          })),
          sourceKind,
          reserveFactor: parseNum(reserveFactor),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры электроснабжения.' };
    }
  }, [powerRows, sourceKind, reserveFactor]);

  const water = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSiteWaterDemand({
          production: waterRows.map(r => ({ id: r.id, name: r.name, shiftLiters: parseNum(r.shiftLiters) })),
          workers: parseNum(workers),
          householdNormLPerPerson: parseNum(householdNorm),
          demandFactor: parseNum(demandFactor),
          fireFlowLPerSec: parseNum(fireFlow),
          shiftHours: parseNum(shiftHours),
          velocityMS: parseNum(waterVelocity),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры водоснабжения.' };
    }
  }, [waterRows, workers, householdNorm, demandFactor, fireFlow, shiftHours, waterVelocity]);

  const warehouse = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSiteWarehouseAreas({
          rows: warehouseRows.map(r => ({
            id: r.id, name: r.name,
            totalQuantity: parseNum(r.totalQuantity), totalDays: parseNum(r.totalDays),
            storageDays: parseNum(r.storageDays), normPerM2: parseNum(r.normPerM2),
            usageFactor: parseNum(r.usageFactor),
          })),
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры складов.' };
    }
  }, [warehouseRows]);

  const welfare = useMemo(() => {
    try {
      return {
        ok: true as const,
        res: calculateSiteWelfareAreas({
          stages: welfareStages.map(s => ({ id: s.id, name: s.name, workers: parseNum(s.workers) })),
          norms: {
            wardrobeM2PerPerson: parseNum(wfWardrobe),
            restM2PerPerson: parseNum(wfRest),
            canteenM2PerPerson: parseNum(wfCanteen),
            sanitaryM2PerPerson: parseNum(wfSanitary),
          },
        }),
      };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте параметры бытовых помещений.' };
    }
  }, [welfareStages, wfWardrobe, wfRest, wfCanteen, wfSanitary]);

  const machinery = useMemo(() => summarizeSiteMachinery(scheduleTasks), [scheduleTasks]);

  const patchPowerRow = (id: string, patch: Partial<PowerRow>) => setPowerRows(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addPowerRow = () => {
    const d = SITE_POWER_DEFAULTS.power;
    setPowerRows(rows => [...rows, { id: uid(), name: 'Новый потребитель', kind: 'power', ratedKW: '10', demandFactor: String(d.demandFactor), cosPhi: String(d.cosPhi) }]);
  };
  const removePowerRow = (id: string) => setPowerRows(rows => rows.filter(r => r.id !== id));

  const patchWaterRow = (id: string, patch: Partial<WaterRow>) => setWaterRows(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addWaterRow = () => setWaterRows(rows => [...rows, { id: uid(), name: 'Новый потребитель', shiftLiters: '500' }]);
  const removeWaterRow = (id: string) => setWaterRows(rows => rows.filter(r => r.id !== id));

  const patchWarehouseRow = (id: string, patch: Partial<WarehouseRow>) => setWarehouseRows(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addWarehouseRow = () => setWarehouseRows(rows => [...rows, { id: uid(), name: 'Новый материал', totalQuantity: '50', totalDays: '30', storageDays: '5', normPerM2: '1.5', usageFactor: '0.55' }]);
  const removeWarehouseRow = (id: string) => setWarehouseRows(rows => rows.filter(r => r.id !== id));

  const patchWelfareStage = (id: string, patch: Partial<WelfareStageRow>) => setWelfareStages(rows => rows.map(r => (r.id === id ? { ...r, ...patch } : r)));
  const addWelfareStage = () => setWelfareStages(rows => [...rows, { id: uid(), name: 'Новый этап', workers: '20' }]);
  const removeWelfareStage = (id: string) => setWelfareStages(rows => rows.filter(r => r.id !== id));

  const buildRecord = async (projId: string) => {
    if (sub === 'power') {
      if (!power.ok) return null;
      const res = power.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'site-plan-power',
        title: `Электроснабжение стройплощадки · ${fmt(res.requiredKVA, 1)} кВА`,
        inputs: [
          { key: 'sourceKind', label: 'Источник электроснабжения', value: SITE_POWER_SOURCE_LABELS[res.sourceKind] },
          { key: 'reserveFactor', label: 'Коэффициент запаса (сети и пуск)', value: res.reserveFactor },
          ...powerRows.map(r => ({ key: `p-${r.id}`, label: `${r.name.trim() || 'Потребитель'} (кВт · k_с · cosφ)`, value: `${r.ratedKW} · ${r.demandFactor} · ${r.cosPhi}` })),
        ],
        results: [
          { key: 'totalRated', label: 'Установленная мощность ΣP_уст', value: res.totalRatedKW, unitId: 'кВт', precision: 1 },
          { key: 'totalActive', label: 'Расчётная активная мощность ΣP', value: res.totalActiveKW, unitId: 'кВт', precision: 1 },
          { key: 'totalReactive', label: 'Расчётная реактивная мощность ΣQ', value: res.totalReactiveKvar, unitId: 'квар', precision: 1 },
          { key: 'totalFull', label: 'Полная расчётная мощность S', value: res.totalFullKVA, unitId: 'кВА', precision: 1 },
          { key: 'cosPhi', label: 'Средневзвешенный cosφ', value: res.averageCosPhi, precision: 3 },
          { key: 'required', label: 'Требуемая мощность источника S_тр', value: res.requiredKVA, unitId: 'кВА', precision: 1 },
          { key: 'selected', label: res.sourceKind === 'generator' ? 'Принятый дизель-генератор' : 'Принятый трансформатор (КТП)', value: res.selectedKVA, unitId: 'кВА', precision: 0 },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (sub === 'water') {
      if (!water.ok) return null;
      const res = water.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'site-plan-water',
        title: `Временное водоснабжение стройплощадки · ${fmt(res.totalFlowLPerSec, 2)} л/с`,
        inputs: [
          { key: 'workers', label: 'Численность работающих в смену', value: parseNum(workers) },
          { key: 'householdNorm', label: 'Норма хозяйственно-бытовых нужд, л/чел·смену', value: parseNum(householdNorm) },
          { key: 'demandFactor', label: 'Коэффициент неравномерности', value: res.demandFactor },
          { key: 'fireFlow', label: 'Расход на пожаротушение, л/с', value: res.fireFlowLPerSec },
          { key: 'shiftHours', label: 'Продолжительность смены, ч', value: res.shiftHours },
          { key: 'velocity', label: 'Расчётная скорость воды, м/с', value: res.velocityMS },
          ...waterRows.map(r => ({ key: `w-${r.id}`, label: `${r.name.trim() || 'Потребитель'} · расход в смену, л`, value: r.shiftLiters })),
        ],
        results: [
          { key: 'qProd', label: 'Производственные нужды Q_пр', value: res.productionFlowLPerSec, unitId: 'л/с', precision: 3 },
          { key: 'qHouse', label: 'Хозяйственно-бытовые нужды Q_хоз', value: res.householdFlowLPerSec, unitId: 'л/с', precision: 3 },
          { key: 'qFire', label: 'Противопожарные нужды Q_пож', value: res.fireFlowLPerSec, unitId: 'л/с', precision: 1 },
          { key: 'qTotal', label: 'Полный расход воды Q', value: res.totalFlowLPerSec, unitId: 'л/с', precision: 3 },
          { key: 'dDesign', label: 'Расчётный диаметр ввода', value: res.designDiameterMm, unitId: 'мм', precision: 1 },
          { key: 'dAdopted', label: 'Принятый диаметр ввода', value: res.adoptedDiameterMm, unitId: 'мм', precision: 0 },
          { key: 'vAdopted', label: 'Скорость воды в принятом диаметре', value: res.adoptedVelocityMS, unitId: 'м/с', precision: 2 },
          { key: 'vPasses', label: 'Скорость воды в пределах 2,0 м/с', value: res.velocityPasses },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (sub === 'warehouses') {
      if (!warehouse.ok) return null;
      const res = warehouse.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'site-plan-warehouses',
        title: `Склады стройплощадки · ${fmt(res.totalAreaM2, 1)} м²`,
        inputs: warehouseRows.map(r => ({
          key: `wh-${r.id}`,
          label: `${r.name.trim() || 'Материал'} · Q, Tраб/Tхр, норма, kисп`,
          value: `${r.totalQuantity} · ${r.totalDays}/${r.storageDays} · ${r.normPerM2} · ${r.usageFactor}`,
        })),
        results: [
          { key: 'stock', label: 'Запас материалов на срок', value: res.totalStock, unitId: 'ед.', precision: 2 },
          { key: 'useful', label: 'Полезная площадь складов', value: res.totalUsefulM2, unitId: 'м²', precision: 2 },
          { key: 'total', label: 'Общая площадь складов', value: res.totalAreaM2, unitId: 'м²', precision: 2 },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (sub === 'welfare') {
      if (!welfare.ok) return null;
      const res = welfare.res;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'site-plan-welfare',
        title: `Бытовые помещения стройплощадки · ${fmt(res.totalM2, 1)} м²`,
        inputs: [
          { key: 'peakWorkers', label: 'Расчётная численность работающих', value: res.peakWorkers },
          ...welfareStages.map(s => ({ key: `wf-${s.id}`, label: `Этап: ${s.name.trim() || 'Этап'}`, value: s.workers })),
        ],
        results: [
          { key: 'peak', label: 'Расчётная численность N_расч', value: res.peakWorkers, precision: 0 },
          { key: 'wardrobe', label: 'Гардеробные', value: res.wardrobeM2, unitId: 'м²', precision: 2 },
          { key: 'rest', label: 'Бытовки (отдых и обогрев)', value: res.restM2, unitId: 'м²', precision: 2 },
          { key: 'canteen', label: 'Столовая', value: res.canteenM2, unitId: 'м²', precision: 2 },
          { key: 'sanitary', label: 'Санузлы', value: res.sanitaryM2, unitId: 'м²', precision: 2 },
          { key: 'total', label: 'Итого площадь бытовых помещений', value: res.totalM2, unitId: 'м²', precision: 2 },
        ],
        steps: res.steps,
        warnings: res.warnings,
      });
    }
    if (sub === 'machinery') {
      if (machinery.rows.length === 0) return null;
      return createFieldCalculationRecord({
        projectId: projId,
        elementId: elementId || null,
        moduleId: 'site-plan-machinery',
        title: `Машины и механизмы по графику · ${fmt(machinery.totalMachineHours, 1)} маш.-ч`,
        inputs: scheduleTasks.map(t => ({ key: `ms-${t.id}`, label: `Задача графика: ${t.title}`, value: `${t.startDate} — ${t.endDate}` })),
        results: [
          { key: 'mach', label: 'Машино-часы по графику', value: machinery.totalMachineHours, unitId: 'маш.-ч', precision: 1 },
          { key: 'shifts', label: 'Машино-смены', value: machinery.machineShifts, unitId: 'маш.-см', precision: 2 },
          { key: 'avg', label: 'Средняя потребность в механизмах в смену', value: machinery.avgMachinesPerShift, unitId: 'маш.', precision: 2 },
          { key: 'labor', label: 'Трудозатраты по графику', value: machinery.totalManHours, unitId: 'чел.-ч', precision: 1 },
        ],
        steps: machinery.steps,
        warnings: machinery.warnings,
      });
    }
    // Сводная для ППР
    const results: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string; precision?: number }> = [];
    if (warehouse.ok) results.push({ key: 'wh', label: 'Общая площадь складов', value: warehouse.res.totalAreaM2, unitId: 'м²', precision: 2 });
    if (welfare.ok) results.push({ key: 'wf', label: 'Общая площадь бытовых помещений', value: welfare.res.totalM2, unitId: 'м²', precision: 2 });
    results.push(
      { key: 'mach', label: 'Машино-часы по календарному графику', value: machinery.totalMachineHours, unitId: 'маш.-ч', precision: 1 },
      { key: 'shifts', label: 'Машино-смены', value: machinery.machineShifts, unitId: 'маш.-см', precision: 2 },
    );
    const steps = [
      ...(warehouse.ok ? warehouse.res.steps : []),
      ...(welfare.ok ? welfare.res.steps : []),
      ...machinery.steps,
    ];
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: 'site-plan-ppr',
      title: 'Стройгенплан · площади и техника для ППР',
      inputs: [],
      results,
      steps,
      warnings: [
        ...(warehouse.ok ? warehouse.res.warnings : []),
        ...(welfare.ok ? welfare.res.warnings : []),
        ...machinery.warnings,
      ],
    });
  };

  const saveCalc = async () => {
    if (!projectId) { onNotify('Выберите проект для сохранения снимка.'); return; }
    const rec = await buildRecord(projectId);
    if (!rec) return;
    setSaving(true);
    try {
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Расчёт стройгенплана сохранён в журнал «Расчёты».');
    } finally {
      setSaving(false);
    }
  };

  const exportCalc = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, projectName ?? 'Стройгенплан', [rec.revision])
      : buildCalculationXlsx(rec.task, projectName ?? 'Стройгенплан', [rec.revision]);
    const fileName = `${rec.task.moduleId}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  const exportReport = async (format: 'docx' | 'pdf') => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    await exportCalculationReport({
      format,
      task: rec.task,
      revisions: [rec.revision],
      context: { projectName: projectName ?? 'Стройгенплан' },
      onNotify,
    });
  };

  const exportPprWord = async (share: boolean) => {
    const blob = buildSitePlanPprDocx({
      projectName: projectName ?? 'Стройгенплан',
      warehouse: warehouse.ok ? warehouse.res : null,
      welfare: welfare.ok ? welfare.res : null,
      machinery,
    });
    const outcome = await deliverExportFile(blob, 'site-plan-ppr.docx', share, 'Площади и техника стройплощадки (ППР)');
    if (outcome === 'shared') onNotify('Файл site-plan-ppr.docx отправлен на ноутбук.');
    else if (outcome === 'downloaded') onNotify('Файл site-plan-ppr.docx скачан.');
  };

  const activeOk = sub === 'power' ? power.ok
    : sub === 'water' ? water.ok
    : sub === 'warehouses' ? warehouse.ok
    : sub === 'welfare' ? welfare.ok
    : sub === 'machinery' ? machinery.rows.length > 0
    : true;

  const stepsBlock = (res: { steps: Array<{ stepTitle: string; formula: string; substitution?: string; result: string; clauseRef?: string }> }) => (
    <div className="table-wrap" style={{ marginTop: 12 }}>
      <table className="data-table">
        <thead><tr><th>Шаг расчёта</th><th>Формула</th><th>Результат</th><th>Норма</th></tr></thead>
        <tbody>
          {res.steps.map((s, idx) => (
            <tr key={idx}>
              <td>{s.stepTitle}</td>
              <td><code>{s.formula}</code>{s.substitution && <small className="muted-copy" style={{ display: 'block' }}>{s.substitution}</small>}</td>
              <td><b>{s.result}</b></td>
              <td>{s.clauseRef ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СТРОЙГЕНПЛАН · ПОС / ППР</span>
            <h3>Электро- и водоснабжение, склады, бытовки и техника стройплощадки</h3>
            <p className="muted-copy">
              Потребители и позиции вводятся строками — добавляйте и удаляйте их; расчёт даёт мощности, диаметры, площади и потребность в технике.
            </p>
          </div>
        </div>

        <div className="field-tab-bar" style={{ marginTop: 10 }}>
          <button className={`field-tab-btn ${sub === 'power' ? 'active' : ''}`} onClick={() => setSub('power')}><Zap size={15} /> Электроснабжение</button>
          <button className={`field-tab-btn ${sub === 'water' ? 'active' : ''}`} onClick={() => setSub('water')}><Droplets size={15} /> Водоснабжение</button>
          <button className={`field-tab-btn ${sub === 'warehouses' ? 'active' : ''}`} onClick={() => setSub('warehouses')}>Склады</button>
          <button className={`field-tab-btn ${sub === 'welfare' ? 'active' : ''}`} onClick={() => setSub('welfare')}>Бытовки</button>
          <button className={`field-tab-btn ${sub === 'machinery' ? 'active' : ''}`} onClick={() => setSub('machinery')}>Техника</button>
          <button className={`field-tab-btn ${sub === 'summary' ? 'active' : ''}`} onClick={() => setSub('summary')}>Сводная ППР</button>
        </div>

        {sub === 'power' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Источник электроснабжения
                <select value={sourceKind} onChange={e => setSourceKind(e.target.value as SitePowerSourceKind)}>
                  {(Object.keys(SITE_POWER_SOURCE_LABELS) as SitePowerSourceKind[]).map(k => (
                    <option key={k} value={k}>{SITE_POWER_SOURCE_LABELS[k]}</option>
                  ))}
                </select>
              </label>
              <label>Коэффициент запаса (сети и пуск)<input inputMode="decimal" value={reserveFactor} onChange={e => setReserveFactor(e.target.value)} /></label>
            </div>

            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead>
                  <tr><th>Потребитель</th><th>Вид</th><th>P_уст, кВт</th><th>k_с</th><th>cosφ</th><th /></tr>
                </thead>
                <tbody>
                  {powerRows.map(row => (
                    <tr key={row.id}>
                      <td><input style={{ minWidth: 140 }} aria-label="Наименование потребителя" value={row.name} onChange={e => patchPowerRow(row.id, { name: e.target.value })} /></td>
                      <td>
                        <select
                          aria-label="Вид потребителя"
                          value={row.kind}
                          onChange={e => {
                            const kind = e.target.value as SitePowerKind;
                            const d = SITE_POWER_DEFAULTS[kind];
                            patchPowerRow(row.id, { kind, demandFactor: String(d.demandFactor), cosPhi: String(d.cosPhi) });
                          }}
                        >
                          {SITE_POWER_KINDS.map(k => <option key={k} value={k}>{SITE_POWER_KIND_LABELS[k]}</option>)}
                        </select>
                      </td>
                      <td><input inputMode="decimal" style={{ width: 78 }} aria-label="Установленная мощность, кВт" value={row.ratedKW} onChange={e => patchPowerRow(row.id, { ratedKW: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="Коэффициент спроса" value={row.demandFactor} onChange={e => patchPowerRow(row.id, { demandFactor: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="cosφ" value={row.cosPhi} onChange={e => patchPowerRow(row.id, { cosPhi: e.target.value })} /></td>
                      <td>
                        <button type="button" className="secondary-button compact-button" onClick={() => removePowerRow(row.id)} aria-label={`Удалить ${row.name}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addPowerRow}><Plus size={15} /> Добавить потребителя</button>
            </div>

            {!power.ok ? (
              <div className="project-form-errors" role="alert" style={{ marginTop: 12 }}><p>{power.error}</p></div>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Расчётная активная мощность ΣP</span><b>{fmt(power.res.totalActiveKW, 1)} кВт</b><small>Установленная: {fmt(power.res.totalRatedKW, 1)} кВт</small></div>
                  <div className="metric-card"><span>Полная расчётная мощность S</span><b>{fmt(power.res.totalFullKVA, 1)} кВА</b><small>ΣQ = {fmt(power.res.totalReactiveKvar, 1)} квар · cosφср = {fmt(power.res.averageCosPhi, 2)}</small></div>
                  <div className="metric-card"><span>Требуемая мощность источника</span><b>{fmt(power.res.requiredKVA, 1)} кВА</b><small>Запас ×{fmt(power.res.reserveFactor, 2)}</small></div>
                  <div className="metric-card"><span>{power.res.sourceKind === 'generator' ? 'Дизель-генератор' : 'Трансформатор (КТП)'}</span><b>{fmt(power.res.selectedKVA, 0)} кВА</b><small>Запас {fmt(power.res.reservePercent, 0)} % · ряд {power.res.ratingsKVA[0]}…{power.res.ratingsKVA[power.res.ratingsKVA.length - 1]} кВА</small></div>
                </div>
                {stepsBlock(power.res)}
                {power.res.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {power.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : sub === 'water' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Численность работающих в смену, чел<input inputMode="decimal" value={workers} onChange={e => setWorkers(e.target.value)} /></label>
              <label>Норма хозяйственно-бытовых нужд, л/чел·смену<input inputMode="decimal" value={householdNorm} onChange={e => setHouseholdNorm(e.target.value)} /></label>
              <label>Коэффициент неравномерности k_н<input inputMode="decimal" value={demandFactor} onChange={e => setDemandFactor(e.target.value)} /></label>
              <label>Расход на пожаротушение, л/с<input inputMode="decimal" value={fireFlow} onChange={e => setFireFlow(e.target.value)} /></label>
              <label>Продолжительность смены, ч<input inputMode="decimal" value={shiftHours} onChange={e => setShiftHours(e.target.value)} /></label>
              <label>Расчётная скорость воды, м/с<input inputMode="decimal" value={waterVelocity} onChange={e => setWaterVelocity(e.target.value)} /></label>
            </div>

            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead>
                  <tr><th>Производственный потребитель</th><th>Расход в смену, л</th><th /></tr>
                </thead>
                <tbody>
                  {waterRows.map(row => (
                    <tr key={row.id}>
                      <td><input style={{ minWidth: 160 }} aria-label="Наименование потребителя воды" value={row.name} onChange={e => patchWaterRow(row.id, { name: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 96 }} aria-label="Расход в смену, л" value={row.shiftLiters} onChange={e => patchWaterRow(row.id, { shiftLiters: e.target.value })} /></td>
                      <td>
                        <button type="button" className="secondary-button compact-button" onClick={() => removeWaterRow(row.id)} aria-label={`Удалить ${row.name}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addWaterRow}><Plus size={15} /> Добавить потребителя</button>
            </div>

            {!water.ok ? (
              <div className="project-form-errors" role="alert" style={{ marginTop: 12 }}><p>{water.error}</p></div>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Полный расход воды Q</span><b>{fmt(water.res.totalFlowLPerSec, 2)} л/с</b><small>Q_пр {fmt(water.res.productionFlowLPerSec, 2)} · Q_хоз {fmt(water.res.householdFlowLPerSec, 2)} · Q_пож {fmt(water.res.fireFlowLPerSec, 1)} л/с</small></div>
                  <div className="metric-card"><span>Расчётный диаметр ввода</span><b>{fmt(water.res.designDiameterMm, 1)} мм</b><small>При скорости {fmt(water.res.velocityMS, 2)} м/с</small></div>
                  <div className="metric-card"><span>Принятый диаметр</span><b>Ø{fmt(water.res.adoptedDiameterMm, 0)} мм</b><small>Ряд: {WATER_PIPE_DIAMETERS_MM[0]}…{WATER_PIPE_DIAMETERS_MM[WATER_PIPE_DIAMETERS_MM.length - 1]} мм</small></div>
                  <div className="metric-card"><span>Скорость воды в трубе</span><b>{fmt(water.res.adoptedVelocityMS, 2)} м/с</b><small>{water.res.velocityPasses ? 'в пределах 2,0 м/с' : 'выше 2,0 м/с'}</small></div>
                </div>
                {stepsBlock(water.res)}
                {water.res.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {water.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : sub === 'warehouses' ? (
          <>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead>
                  <tr><th>Материал</th><th>Q_общ, ед.</th><th>T_раб, дн</th><th>T_хр, дн</th><th>Норма, ед./м²</th><th>k_исп</th><th /></tr>
                </thead>
                <tbody>
                  {warehouseRows.map(row => (
                    <tr key={row.id}>
                      <td><input style={{ minWidth: 150 }} aria-label="Материал склада" value={row.name} onChange={e => patchWarehouseRow(row.id, { name: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 72 }} aria-label="Общая потребность" value={row.totalQuantity} onChange={e => patchWarehouseRow(row.id, { totalQuantity: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="Период работ, дней" value={row.totalDays} onChange={e => patchWarehouseRow(row.id, { totalDays: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="Срок хранения, дней" value={row.storageDays} onChange={e => patchWarehouseRow(row.id, { storageDays: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 76 }} aria-label="Норма хранения на 1 м²" value={row.normPerM2} onChange={e => patchWarehouseRow(row.id, { normPerM2: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 62 }} aria-label="Коэффициент использования площади" value={row.usageFactor} onChange={e => patchWarehouseRow(row.id, { usageFactor: e.target.value })} /></td>
                      <td>
                        <button type="button" className="secondary-button compact-button" onClick={() => removeWarehouseRow(row.id)} aria-label={`Удалить ${row.name}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addWarehouseRow}><Plus size={15} /> Добавить позицию</button>
            </div>

            {!warehouse.ok ? (
              <div className="project-form-errors" role="alert" style={{ marginTop: 12 }}><p>{warehouse.error}</p></div>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Запас материалов на срок</span><b>{fmt(warehouse.res.totalStock, 2)} ед.</b><small>Σ по {warehouse.res.rows.length} позициям</small></div>
                  <div className="metric-card"><span>Полезная площадь складов</span><b>{fmt(warehouse.res.totalUsefulM2, 2)} м²</b><small>Q_зап / норма хранения</small></div>
                  <div className="metric-card"><span>Общая площадь складов</span><b>{fmt(warehouse.res.totalAreaM2, 2)} м²</b><small>С коэффициентом использования</small></div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Материал</th><th>Запас, ед.</th><th>Полезная, м²</th><th>Общая, м²</th></tr></thead>
                    <tbody>
                      {warehouse.res.rows.map(r => (
                        <tr key={r.id}><td>{r.name}</td><td>{fmt(r.stockQty, 2)}</td><td>{fmt(r.usefulM2, 2)}</td><td>{fmt(r.totalM2, 2)}</td></tr>
                      ))}
                      <tr><td><b>Итого</b></td><td><b>{fmt(warehouse.res.totalStock, 2)}</b></td><td><b>{fmt(warehouse.res.totalUsefulM2, 2)}</b></td><td><b>{fmt(warehouse.res.totalAreaM2, 2)}</b></td></tr>
                    </tbody>
                  </table>
                </div>
                {stepsBlock(warehouse.res)}
                {warehouse.res.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {warehouse.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : sub === 'welfare' ? (
          <>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <label>Гардеробные, м²/чел<input inputMode="decimal" value={wfWardrobe} onChange={e => setWfWardrobe(e.target.value)} /></label>
              <label>Бытовки (отдых и обогрев), м²/чел<input inputMode="decimal" value={wfRest} onChange={e => setWfRest(e.target.value)} /></label>
              <label>Столовая, м²/чел<input inputMode="decimal" value={wfCanteen} onChange={e => setWfCanteen(e.target.value)} /></label>
              <label>Санузлы, м²/чел<input inputMode="decimal" value={wfSanitary} onChange={e => setWfSanitary(e.target.value)} /></label>
            </div>

            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data-table">
                <thead>
                  <tr><th>Этап работ</th><th>Численность, чел</th><th /></tr>
                </thead>
                <tbody>
                  {welfareStages.map(row => (
                    <tr key={row.id}>
                      <td><input style={{ minWidth: 170 }} aria-label="Название этапа" value={row.name} onChange={e => patchWelfareStage(row.id, { name: e.target.value })} /></td>
                      <td><input inputMode="decimal" style={{ width: 82 }} aria-label="Численность работающих на этапе" value={row.workers} onChange={e => patchWelfareStage(row.id, { workers: e.target.value })} /></td>
                      <td>
                        <button type="button" className="secondary-button compact-button" onClick={() => removeWelfareStage(row.id)} aria-label={`Удалить ${row.name}`}>
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="section-actions" style={{ marginTop: 8 }}>
              <button type="button" className="secondary-button" onClick={addWelfareStage}><Plus size={15} /> Добавить этап</button>
            </div>

            {!welfare.ok ? (
              <div className="project-form-errors" role="alert" style={{ marginTop: 12 }}><p>{welfare.error}</p></div>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Расчётная численность N_расч</span><b>{fmt(welfare.res.peakWorkers, 0)} чел.</b><small>Максимум по этапам</small></div>
                  <div className="metric-card"><span>Гардеробные</span><b>{fmt(welfare.res.wardrobeM2, 2)} м²</b><small>{fmt(welfare.res.norms.wardrobeM2PerPerson, 2)} м²/чел</small></div>
                  <div className="metric-card"><span>Бытовки (отдых, обогрев)</span><b>{fmt(welfare.res.restM2, 2)} м²</b><small>{fmt(welfare.res.norms.restM2PerPerson, 2)} м²/чел</small></div>
                  <div className="metric-card"><span>Столовая и санузлы</span><b>{fmt(welfare.res.canteenM2 + welfare.res.sanitaryM2, 2)} м²</b><small>Столовая {fmt(welfare.res.canteenM2, 2)} · санузлы {fmt(welfare.res.sanitaryM2, 2)} м²</small></div>
                  <div className="metric-card" style={{ gridColumn: 'span 2' }}><span>Итого бытовые помещения</span><b>{fmt(welfare.res.totalM2, 2)} м²</b><small>По пиковой численности {fmt(welfare.res.peakWorkers, 0)} чел.</small></div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Этап</th><th>Численность, чел</th><th>Площадь бытовых, м²</th></tr></thead>
                    <tbody>
                      {welfare.res.stages.map(s => (
                        <tr key={s.id}><td>{s.name}</td><td>{fmt(s.workers, 0)}</td><td>{fmt(s.totalM2, 2)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {stepsBlock(welfare.res)}
                {welfare.res.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {welfare.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : sub === 'machinery' ? (
          <>
            {machinery.rows.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>
                Календарный график пуст: добавьте задачи в разделе «Документы и ПТО → КС-2/3/6 и график» (объёмы, сроки и машино-часы) — потребность в машинах и механизмах посчитается здесь автоматически.
              </p>
            ) : (
              <>
                <div className="metric-grid" style={{ marginTop: 12 }}>
                  <div className="metric-card"><span>Машино-часы по графику</span><b>{fmt(machinery.totalMachineHours, 1)} маш.-ч</b><small>По {machinery.rows.length} задачам</small></div>
                  <div className="metric-card"><span>Машино-смены</span><b>{fmt(machinery.machineShifts, 2)} маш.-см</b><small>ΣМ-ч / 8</small></div>
                  <div className="metric-card"><span>Средняя потребность в смену</span><b>{fmt(machinery.avgMachinesPerShift, 2)} маш.</b><small>При {fmt(machinery.totalDurationDays, 0)} дн. графика</small></div>
                  <div className="metric-card"><span>Трудозатраты по графику</span><b>{fmt(machinery.totalManHours, 1)} чел.-ч</b><small>Σ по задачам</small></div>
                </div>
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead><tr><th>Работа</th><th>Сроки</th><th>Дней</th><th>Маш.-ч</th><th>Чел.-ч</th><th>Бригада</th></tr></thead>
                    <tbody>
                      {machinery.rows.map(r => (
                        <tr key={r.id}>
                          <td>{r.title}</td>
                          <td>{r.startDate} — {r.endDate}</td>
                          <td>{r.durationDays}</td>
                          <td>{fmt(r.machineHours, 1)}</td>
                          <td>{fmt(r.laborManHours, 1)}</td>
                          <td>{r.assignedCrew || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {stepsBlock(machinery)}
                {machinery.warnings.length > 0 && (
                  <div className="info-banner" style={{ marginTop: 10 }}>
                    {machinery.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                  </div>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Площадь складов</span><b>{warehouse.ok ? `${fmt(warehouse.res.totalAreaM2, 1)} м²` : '—'}</b><small>Общая с коэффициентом использования</small></div>
              <div className="metric-card"><span>Бытовые помещения</span><b>{welfare.ok ? `${fmt(welfare.res.totalM2, 1)} м²` : '—'}</b><small>При численности {welfare.ok ? fmt(welfare.res.peakWorkers, 0) : '—'} чел.</small></div>
              <div className="metric-card"><span>Машины и механизмы</span><b>{fmt(machinery.totalMachineHours, 1)} маш.-ч</b><small>Маш.-смен {fmt(machinery.machineShifts, 2)}</small></div>
              <div className="metric-card"><span>Средняя потребность в механизмах</span><b>{fmt(machinery.avgMachinesPerShift, 2)} маш.</b><small>В смену по календарному графику</small></div>
            </div>

            {warehouse.ok && warehouse.res.rows.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Склад</th><th>Запас, ед.</th><th>Полезная, м²</th><th>Общая, м²</th></tr></thead>
                  <tbody>
                    {warehouse.res.rows.map(r => (
                      <tr key={r.id}><td>{r.name}</td><td>{fmt(r.stockQty, 2)}</td><td>{fmt(r.usefulM2, 2)}</td><td>{fmt(r.totalM2, 2)}</td></tr>
                    ))}
                    <tr><td><b>Итого склады</b></td><td><b>{fmt(warehouse.res.totalStock, 2)}</b></td><td><b>{fmt(warehouse.res.totalUsefulM2, 2)}</b></td><td><b>{fmt(warehouse.res.totalAreaM2, 2)}</b></td></tr>
                  </tbody>
                </table>
              </div>
            )}

            {machinery.rows.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Работа по графику</th><th>Маш.-ч</th><th>Чел.-ч</th></tr></thead>
                  <tbody>
                    {machinery.rows.map(r => (
                      <tr key={r.id}><td>{r.title}</td><td>{fmt(r.machineHours, 1)}</td><td>{fmt(r.laborManHours, 1)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="section-actions" style={{ marginTop: 12 }}>
              <button type="button" className="primary-button" onClick={() => void exportPprWord(false)}><FileText size={15} /> Word для ППР</button>
              <button type="button" className="secondary-button" onClick={() => void exportPprWord(true)}><Send size={15} /> Word на ноутбук</button>
            </div>
            <p className="muted-copy" style={{ marginTop: 8 }}>
              Таблица площадей складов, бытовых помещений и потребности в технике — для вставки в ППР (раздел «Стройгенплан»).
            </p>
          </>
        )}
      </section>

      <div className="section-actions" style={{ marginTop: 14 }}>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportCalc('docx', false)}>
          <FileText size={15} /> Word
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportCalc('xlsx', false)}>
          <FileSpreadsheet size={15} /> Excel
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportReport('docx')}>
          <FileText size={15} /> Отчёт
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportReport('pdf')}>
          <FileText size={15} /> Отчёт PDF
        </button>
        <button className="secondary-button" disabled={!activeOk} onClick={() => void exportCalc('docx', true)}>
          <Send size={15} /> На ноутбук
        </button>
        <button className="primary-button" disabled={saving || !activeOk} onClick={() => void saveCalc()}>
          <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
        </button>
      </div>
    </>
  );
}
