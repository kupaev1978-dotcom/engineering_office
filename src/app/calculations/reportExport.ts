import type { CalculationRevision, CalculationTask } from '../../core/calculations/model';
import {
  buildCalculationReportDocx,
  buildCalculationReportHtml,
  type CalculationReportContext,
} from '../../core/calculations/calculationReport';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { printHtmlDocument } from '../../infrastructure/export/print';

/**
 * Экспорт расчётной записки: Word-файл с формулами и пунктами норм
 * или печатная версия A4 (PDF через диалог печати).
 */
export async function exportCalculationReport(args: {
  format: 'docx' | 'pdf';
  share?: boolean;
  task: CalculationTask;
  revisions: readonly CalculationRevision[];
  context: CalculationReportContext;
  onNotify: (message: string) => void;
}): Promise<void> {
  const { format, share = false, task, revisions, context, onNotify } = args;
  if (format === 'pdf') {
    const ok = printHtmlDocument(buildCalculationReportHtml(task, revisions, context));
    if (!ok) onNotify('Не удалось открыть печать отчёта в этом браузере.');
    return;
  }
  const blob = buildCalculationReportDocx(task, revisions, context);
  const safe = task.moduleId.replace(/[^\p{L}\p{N}-]+/gu, '_');
  const fileName = `report-${safe}-р${task.revision}.docx`;
  const outcome = await deliverExportFile(blob, fileName, share, `Отчёт: ${task.title}`);
  if (outcome === 'shared') onNotify(`Отчёт ${fileName} отправлен на ноутбук.`);
  else if (outcome === 'downloaded') onNotify(`Отчёт ${fileName} скачан.`);
}
