import type { FieldInspectionRecord, WorkVolumeItem } from './model';
import { evaluateConcreteMaturity, type ConcretePourLog } from './concreteMaturity';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import type { MaterialBatchRecord } from './workLogs';
import type { SolidModel } from '../geometry/solids/model';
import type { GeometryModel } from '../geometry/model';
import type { CalculationTask } from '../calculations/model';
import { findStaleCalculationTasks, findStaleWorkItems } from './operations';
import type { IdCompletenessReport } from './idPackage';
import { buildIdTransferView, type IdTransferRecord } from './idTransfer';

export interface SiteAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  targetPage: 'documents' | 'calculations';
  title: string;
  detail: string;
}

export function buildSiteAlerts(args: {
  projectId: string;
  inspections: readonly FieldInspectionRecord[];
  pourLogs: readonly ConcretePourLog[];
  workItems: readonly WorkVolumeItem[];
  geodeticPoints: readonly GeodeticMeasurement[];
  batches: readonly MaterialBatchRecord[];
  solids?: readonly SolidModel[];
  geometries?: readonly GeometryModel[];
  calculations?: readonly CalculationTask[];
  /** Опись ИД и акт приёма-передачи: непереданные и непринятые документы попадают в сигналы. */
  idTransfer?: { record: IdTransferRecord | null; report: IdCompletenessReport } | null;
  todayIso?: string;
}): SiteAlert[] {
  const today = args.todayIso ?? new Date().toISOString().slice(0, 10);
  const alerts: SiteAlert[] = [];

  for (const ins of args.inspections) {
    if (ins.projectId !== args.projectId) continue;
    if ((ins.status === 'open' || ins.status === 'in_progress') && ins.dueDate && ins.dueDate < today) {
      alerts.push({
        id: `insp-overdue-${ins.id}`,
        severity: 'critical',
        targetPage: 'documents',
        title: `Просрочено замечание: ${ins.title}`,
        detail: `Срок: ${ins.dueDate} · ${ins.responsible || 'Ответственный не задан'}`,
      });
    }
  }

  for (const pour of args.pourLogs) {
    if (pour.projectId !== args.projectId) continue;
    const ev = evaluateConcreteMaturity(pour);
    if (ev.frostRiskBeforeCritical) {
      alerts.push({
        id: `pour-frost-${pour.id}`,
        severity: 'critical',
        targetPage: 'documents',
        title: `Риск замораживания бетона: ${pour.structureName}`,
        detail: `Зафиксировано ≤ 0 °C до набора 40% R28 (${pour.concreteClass})`,
      });
    } else if (ev.targetReached) {
      alerts.push({
        id: `pour-ready-${pour.id}`,
        severity: 'info',
        targetPage: 'documents',
        title: `Готовность к распалубке: ${pour.structureName}`,
        detail: `Оценка зрелости ~${ev.estimatedPercentR28.toFixed(0)}% ≥ цели ${pour.targetStrengthPercent}%`,
      });
    }
  }

  for (const pt of args.geodeticPoints) {
    if (pt.projectId !== args.projectId) continue;
    const ev = evaluateGeodeticPoint(pt);
    if (!ev.passes) {
      alerts.push({
        id: `geo-fail-${pt.id}`,
        severity: 'warning',
        targetPage: 'documents',
        title: `Геодезическое превышение: ${pt.axisLabel}`,
        detail: `План ${ev.radialPlanMm.toFixed(1)} мм (допуск ${pt.allowedPlanMm}), ΔH=${pt.dhMm} мм`,
      });
    }
  }

  for (const item of args.workItems) {
    if (item.projectId !== args.projectId) continue;
    if (item.actualMaterialQty > item.normativeMaterialQty + 1e-6) {
      alerts.push({
        id: `vor-over-${item.id}`,
        severity: 'warning',
        targetPage: 'documents',
        title: `Перерасход материала по ${item.code}`,
        detail: `${item.name}: факт ${item.actualMaterialQty} > нормы ${item.normativeMaterialQty} ${item.unitLabel}`,
      });
    }
  }

  for (const batch of args.batches) {
    if (batch.projectId !== args.projectId) continue;
    if (batch.status === 'rejected') {
      alerts.push({
        id: `batch-rej-${batch.id}`,
        severity: 'critical',
        targetPage: 'documents',
        title: `Забракована партия: ${batch.materialName}`,
        detail: `Партия ${batch.batchNumber || '—'} · ${batch.supplier || 'поставщик не указан'}`,
      });
    }
  }

  if (args.solids && args.solids.length > 0) {
    const projectVor = args.workItems.filter(w => w.projectId === args.projectId);
    const staleVor = findStaleWorkItems(projectVor, args.solids);
    for (const st of staleVor) {
      alerts.push({
        id: `stale-vor-${st.item.id}`,
        severity: 'warning',
        targetPage: 'documents',
        title: `Устарел объём ВОР (${st.item.code}): ${st.item.name}`,
        detail: `3D-модель «${st.solid.name}» обновлена (р${st.previousRevision} → р${st.solid.revision}, ${st.currentVolumeM3} м³)`,
      });
    }
  }

  if (args.calculations && args.geometries && args.solids) {
    const projectCalcs = args.calculations.filter(c => c.projectId === args.projectId);
    const staleCalcs = findStaleCalculationTasks(projectCalcs, args.geometries, args.solids);
    for (const sc of staleCalcs) {
      alerts.push({
        id: `stale-calc-${sc.task.id}`,
        severity: 'warning',
        targetPage: 'calculations',
        title: `Устарела геометрия в расчёте: ${sc.task.title}`,
        detail: `Модель «${sc.sourceName}» обновлена (р${sc.referencedRevision} → р${sc.latestRevision})`,
      });
    }
  }

  if (args.idTransfer) {
    const view = buildIdTransferView({ report: args.idTransfer.report, record: args.idTransfer.record });
    const pending = view.summary.notTransferred;
    if (pending.length > 0) {
      alerts.push({
        id: 'id-transfer-pending',
        severity: 'warning',
        targetPage: 'documents',
        title: `Не передано документов ИД: ${pending.length}`,
        detail: pending.slice(0, 3).map(r => `${r.numberAndDate} — ${r.title}`).join('; ') + (pending.length > 3 ? '…' : ''),
      });
    } else if (view.summary.total > 0 && view.summary.notAccepted.length > 0) {
      const transferredOnly = view.rows.filter(r => r.status === 'transferred');
      alerts.push({
        id: 'id-transfer-not-accepted',
        severity: 'info',
        targetPage: 'documents',
        title: `Документы переданы, но не приняты заказчиком: ${transferredOnly.length}`,
        detail: transferredOnly.slice(0, 3).map(r => `${r.numberAndDate} — ${r.title}`).join('; ') + (transferredOnly.length > 3 ? '…' : ''),
      });
    }
  }

  const order = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.severity] - order[b.severity]);
}
