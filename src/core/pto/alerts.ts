import type { FieldInspectionRecord, WorkVolumeItem } from './model';
import { evaluateConcreteMaturity, type ConcretePourLog } from './concreteMaturity';
import { evaluateGeodeticPoint, type GeodeticMeasurement } from './geodeticSurvey';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from './workLogs';
import type { SolidModel } from '../geometry/solids/model';
import type { GeometryModel } from '../geometry/model';
import type { CalculationTask } from '../calculations/model';
import { findStaleCalculationTasks, findStaleWorkItems } from './operations';
import type { IdCompletenessReport } from './idPackage';
import { buildIdTransferView, type IdTransferRecord } from './idTransfer';
import { getActSignatureSummary, getActTemplateMeta, type ExecutiveActRecord } from './acts';
import { buildActSigningView } from './signing';
import { resolveLinkedActs, TEST_REPORT_KIND_LABELS, type TestReportRecord } from './testReports';
import type { ProjectSearchKind } from '../search/projectSearch';

export interface SiteAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  targetPage: 'documents' | 'calculations';
  title: string;
  detail: string;
  /** Просроченный сигнал показывается первым в списке и на «Обзоре». */
  overdue?: boolean;
  /** Экран раздела, если сигнал ведёт к конкретному инструменту. */
  screen?: string;
  /** Запись, которую нужно подсветить после перехода из сигнала. */
  focus?: { kind: ProjectSearchKind; id: string };
}

const DAY_MS = 86_400_000;

function isoDateMs(iso: string): number | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isFinite(ms) ? ms : null;
}

function shiftIsoDate(iso: string, days: number): string {
  const ms = isoDateMs(iso);
  return ms === null ? iso : new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(fromIso: string, toIso: string): number | null {
  const from = isoDateMs(fromIso);
  const to = isoDateMs(toIso);
  return from === null || to === null ? null : Math.floor((to - from) / DAY_MS);
}

function shortText(text: string, max = 90): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function formatQty(value: number): string {
  return Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: 3 }) : '—';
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
  /** Акты АОСР: неподписанные старше 3 дней и выполненные работы ВОР без акта. */
  acts?: readonly ExecutiveActRecord[];
  /** Протоколы испытаний без привязки к АОСР. */
  testReports?: readonly TestReportRecord[];
  /** Приёмки КС-6а: отсутствие приёмки по работам, выполненным за смену. */
  acceptances?: readonly WorkAcceptanceEntry[];
  /** Идентификаторы партий материалов, к которым уже приложен скан паспорта/сертификата. */
  batchScanOwnerIds?: readonly string[];
  /** Опись ИД и акт приёма-передачи: непереданные и непринятые документы попадают в сигналы. */
  idTransfer?: { record: IdTransferRecord | null; report: IdCompletenessReport } | null;
  todayIso?: string;
}): SiteAlert[] {
  const today = args.todayIso ?? new Date().toISOString().slice(0, 10);
  const alerts: SiteAlert[] = [];

  for (const ins of args.inspections) {
    if (ins.projectId !== args.projectId) continue;
    if (ins.status !== 'open' && ins.status !== 'in_progress') continue;
    if (ins.dueDate && ins.dueDate < today) {
      alerts.push({
        id: `insp-overdue-${ins.id}`,
        severity: 'critical',
        overdue: true,
        targetPage: 'documents',
        screen: 'journal',
        focus: { kind: 'inspection', id: ins.id },
        title: `Просрочено замечание: ${ins.title}`,
        detail: `Срок: ${ins.dueDate} · ${ins.responsible || 'Ответственный не задан'}`,
      });
    } else if (ins.dueDate && ins.dueDate <= shiftIsoDate(today, 2)) {
      const daysLeft = Math.max(0, daysBetween(today, ins.dueDate) ?? 0);
      const when = daysLeft === 0 ? 'сегодня' : daysLeft === 1 ? 'через 1 день' : `через ${daysLeft} дн.`;
      alerts.push({
        id: `insp-due-soon-${ins.id}`,
        severity: 'warning',
        targetPage: 'documents',
        screen: 'journal',
        focus: { kind: 'inspection', id: ins.id },
        title: `Истекает срок замечания: ${ins.title}`,
        detail: `Срок ${ins.dueDate} (${when}) · ${ins.responsible || 'Ответственный не задан'}`,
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
        screen: 'curing',
        focus: { kind: 'pourLog', id: pour.id },
        title: `Риск замораживания бетона: ${pour.structureName}`,
        detail: `Зафиксировано ≤ 0 °C до набора 40% R28 (${pour.concreteClass})`,
      });
    } else if (ev.targetReached) {
      alerts.push({
        id: `pour-ready-${pour.id}`,
        severity: 'info',
        targetPage: 'documents',
        screen: 'curing',
        focus: { kind: 'pourLog', id: pour.id },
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
        screen: 'geodetic',
        focus: { kind: 'geodetic', id: pt.id },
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
        screen: 'vor',
        focus: { kind: 'workItem', id: item.id },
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
        screen: 'batches',
        focus: { kind: 'batch', id: batch.id },
        title: `Забракована партия: ${batch.materialName}`,
        detail: `Партия ${batch.batchNumber || '—'} · ${batch.supplier || 'поставщик не указан'}`,
      });
    }
  }

  const projectActs = args.acts ? args.acts.filter(act => act.projectId === args.projectId) : [];

  if (args.acts) {
    for (const act of projectActs) {
      if (getActSignatureSummary(act).allSigned) continue;
      const meta = getActTemplateMeta(act.templateId);
      const signingView = buildActSigningView(act, today);

      if (signingView.status === 'returned') {
        alerts.push({
          id: `act-returned-${act.id}`,
          severity: 'critical',
          targetPage: 'documents',
          screen: 'signing',
          focus: { kind: 'act', id: act.id },
          title: `Акт № ${act.actNumber} возвращён на доработку`,
          detail: `${signingView.returnedByLabel ? `${signingView.returnedByLabel}: ` : ''}${shortText(signingView.returnComment || 'причина не указана')} · ${shortText(act.workDescription)}`,
        });
        continue;
      }

      if (signingView.overdueCount > 0) {
        const overdueParties = signingView.parties.filter(party => party.overdue);
        alerts.push({
          id: `act-sign-overdue-${act.id}`,
          severity: 'critical',
          overdue: true,
          targetPage: 'documents',
          screen: 'signing',
          focus: { kind: 'act', id: act.id },
          title: `Просрочена подпись акта № ${act.actNumber}: ${overdueParties.length} стор.`,
          detail: `${overdueParties.map(party => `${party.shortLabel} (${party.signer || 'ответственный не назначен'}, срок ${party.dueDate})`).join('; ')} · ${shortText(act.workDescription)}`,
        });
        continue;
      }

      if (signingView.dueSoonCount > 0) {
        const soonParties = signingView.parties.filter(party => party.dueSoon);
        const nearestDays = Math.min(...soonParties.map(party => party.daysLeft ?? 0));
        const when = nearestDays <= 0 ? 'сегодня' : nearestDays === 1 ? 'через 1 день' : `через ${nearestDays} дн.`;
        alerts.push({
          id: `act-sign-soon-${act.id}`,
          severity: 'warning',
          targetPage: 'documents',
          screen: 'signing',
          focus: { kind: 'act', id: act.id },
          title: `Истекает срок подписи акта № ${act.actNumber}`,
          detail: `${soonParties.map(party => party.shortLabel).join(', ')} · срок ${soonParties[0]?.dueDate ?? ''} (${when}) · ${shortText(act.workDescription)}`,
        });
        continue;
      }

      const actDate = act.actDate.trim() || act.updatedAt.slice(0, 10);
      const age = daysBetween(actDate, today);
      if (age === null || age <= 3) continue;
      alerts.push({
        id: `act-unsigned-${act.id}`,
        severity: 'warning',
        overdue: true,
        targetPage: 'documents',
        screen: 'acts',
        focus: { kind: 'act', id: act.id },
        title: `Не подписан акт № ${act.actNumber} (${meta.shortName})`,
        detail: `Черновик ${age} дн. · от ${actDate} · ${shortText(act.workDescription)}`,
      });
    }

    const actElementIds = new Set(projectActs.map(act => act.elementId).filter((id): id is string => Boolean(id)));
    const actTexts = projectActs.map(act => (act.workDescription || '').toLowerCase());
    for (const item of args.workItems) {
      if (item.projectId !== args.projectId || item.completedQuantity <= 0) continue;
      const code = item.code.trim().toLowerCase();
      const linkedByElement = Boolean(item.elementId && actElementIds.has(item.elementId));
      const linkedByText = code.length >= 2 && actTexts.some(text => text.includes(code));
      if (linkedByElement || linkedByText) continue;
      alerts.push({
        id: `vor-no-act-${item.id}`,
        severity: 'warning',
        targetPage: 'documents',
        screen: 'vor',
        focus: { kind: 'workItem', id: item.id },
        title: `Выполнена работа без АОСР: ${item.code}`,
        detail: `${shortText(item.name)} · факт ${formatQty(item.completedQuantity)} ${item.unitLabel} из ${formatQty(item.plannedQuantity)} ${item.unitLabel}`,
      });
    }
  }

  if (args.batchScanOwnerIds) {
    const scanned = new Set(args.batchScanOwnerIds);
    for (const batch of args.batches) {
      if (batch.projectId !== args.projectId || batch.status === 'rejected') continue;
      if (scanned.has(batch.id)) continue;
      alerts.push({
        id: `batch-no-scan-${batch.id}`,
        severity: 'warning',
        targetPage: 'documents',
        screen: 'batches',
        focus: { kind: 'batch', id: batch.id },
        title: `Партия без скана паспорта: ${batch.materialName}`,
        detail: `Партия ${batch.batchNumber || 'б/н'} · ${batch.deliveryDate} · ${batch.supplier || 'поставщик не указан'}`,
      });
    }
  }

  if (args.testReports && args.acts) {
    for (const rec of args.testReports) {
      if (rec.projectId !== args.projectId) continue;
      if (resolveLinkedActs(rec, projectActs).length > 0) continue;
      alerts.push({
        id: `test-no-act-${rec.id}`,
        severity: 'warning',
        targetPage: 'documents',
        screen: 'tests',
        focus: { kind: 'testReport', id: rec.id },
        title: `Протокол испытаний без привязки к АОСР: № ${rec.protocolNumber}`,
        detail: `${rec.protocolDate} · ${TEST_REPORT_KIND_LABELS[rec.kind] ?? rec.kind} · ${rec.locationAxis || rec.objectName || 'объект не указан'}`,
      });
    }
  }

  if (args.acceptances) {
    const acceptedTotal = new Map<string, number>();
    const acceptedToday = new Set<string>();
    for (const acc of args.acceptances) {
      if (acc.projectId !== args.projectId) continue;
      acceptedTotal.set(acc.workItemId, (acceptedTotal.get(acc.workItemId) ?? 0) + (Number.isFinite(acc.quantity) ? acc.quantity : 0));
      if (acc.acceptedDate === today) acceptedToday.add(acc.workItemId);
    }
    for (const item of args.workItems) {
      if (item.projectId !== args.projectId || item.completedQuantity <= 0) continue;
      if (item.updatedAt.slice(0, 10) !== today) continue;
      const unaccepted = item.completedQuantity - (acceptedTotal.get(item.id) ?? 0);
      if (unaccepted <= 1e-6 || acceptedToday.has(item.id)) continue;
      alerts.push({
        id: `vor-no-ks6-${item.id}`,
        severity: 'warning',
        targetPage: 'documents',
        screen: 'vor',
        focus: { kind: 'workItem', id: item.id },
        title: `Нет приёмки КС-6а за смену: ${item.code}`,
        detail: `${shortText(item.name)} · выполнено ${formatQty(item.completedQuantity)} ${item.unitLabel} · не принято ${formatQty(unaccepted)} ${item.unitLabel}`,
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
        screen: 'vor',
        focus: { kind: 'workItem', id: st.item.id },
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
        focus: { kind: 'calculation', id: sc.task.id },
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
        screen: 'acts',
        title: `Не передано документов ИД: ${pending.length}`,
        detail: pending.slice(0, 3).map(r => `${r.numberAndDate} — ${r.title}`).join('; ') + (pending.length > 3 ? '…' : ''),
      });
    } else if (view.summary.total > 0 && view.summary.notAccepted.length > 0) {
      const transferredOnly = view.rows.filter(r => r.status === 'transferred');
      alerts.push({
        id: 'id-transfer-not-accepted',
        severity: 'info',
        targetPage: 'documents',
        screen: 'acts',
        title: `Документы переданы, но не приняты заказчиком: ${transferredOnly.length}`,
        detail: transferredOnly.slice(0, 3).map(r => `${r.numberAndDate} — ${r.title}`).join('; ') + (transferredOnly.length > 3 ? '…' : ''),
      });
    }
  }

  const order = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => (
    Number(Boolean(b.overdue)) - Number(Boolean(a.overdue))
    || order[a.severity] - order[b.severity]
    || a.title.localeCompare(b.title, 'ru')
  ));
}
