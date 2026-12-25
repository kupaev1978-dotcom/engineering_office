import { useMemo } from 'react';
import { FileText, Printer } from 'lucide-react';
import type { CalculationTask } from '../../core/calculations/model';
import type { ConstructionElement } from '../../core/projects/model';
import type { ExecutiveActRecord } from '../../core/pto/acts';
import {
  PASSPORT_CHECK_CATEGORY_LABELS,
  PASSPORT_ELEMENT_TYPE_LABELS,
  buildElementPassport,
  buildElementPassportPrintHtml,
  type PassportVerdict,
} from '../../core/pto/elementPassport';
import type { FieldInspectionRecord, WorkVolumeItem } from '../../core/pto/model';
import type { KokkInspectionRecord } from '../../core/pto/ttkKokk';
import type { MaterialBatchRecord, WorkAcceptanceEntry } from '../../core/pto/workLogs';
import { printHtmlDocument } from '../../infrastructure/export/print';

const fmt = (value: number, digits = 2) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

function fmtDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString('ru-RU');
}

const VERDICT_PILL: Record<PassportVerdict, string> = {
  pass: 'verified',
  fail: 'warning',
  info: '',
};

/** Экран «Паспорт элемента»: сводка проверок, ВОР, КОКК, АОСР и замечаний по элементу. */
export function ElementPassportPanel({
  projectName,
  elements,
  selectedElementId,
  onSelectElement,
  calculations,
  workItems,
  acceptances,
  batches,
  kokkList,
  acts,
  inspections,
  onNotify,
}: {
  projectName: string;
  elements: ConstructionElement[];
  selectedElementId: string;
  onSelectElement: (id: string) => void;
  calculations: CalculationTask[];
  workItems: WorkVolumeItem[];
  acceptances: WorkAcceptanceEntry[];
  batches: MaterialBatchRecord[];
  kokkList: KokkInspectionRecord[];
  acts: ExecutiveActRecord[];
  inspections: FieldInspectionRecord[];
  onNotify: (message: string) => void;
}) {
  const element = elements.find(e => e.id === selectedElementId) ?? null;

  const passport = useMemo(
    () => (element
      ? buildElementPassport({
        element,
        checks: calculations,
        workItems,
        acceptances,
        batches,
        kokkList,
        acts,
        inspections,
      })
      : null),
    [element, calculations, workItems, acceptances, batches, kokkList, acts, inspections],
  );

  const printPdf = () => {
    if (!passport) return;
    const ok = printHtmlDocument(buildElementPassportPrintHtml({ projectName, passport }));
    if (!ok) onNotify('Не удалось открыть печать паспорта элемента в этом браузере.');
  };

  if (elements.length === 0) {
    return (
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СВОДНЫЙ ПАСПОРТ · ПРОВЕРКИ И ИД</span>
            <h3>Паспорт конструктивного элемента</h3>
          </div>
          <FileText size={19} />
        </div>
        <p className="muted-copy" style={{ marginTop: 10 }}>
          В проекте ещё нет конструктивных элементов. Создайте колонну, плиту или балку в разделе «Проекты и объекты» —
          паспорт соберёт по элементу проверки, ВОР, КОКК, АОСР и замечания автоматически.
        </p>
      </section>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 16 }} data-record-id={selectedElementId || undefined}>
      <section className="surface-card settings-section">
        <div className="card-title">
          <div>
            <span className="kicker">СВОДНЫЙ ПАСПОРТ · ПРОВЕРКИ И ИД</span>
            <h3>Паспорт конструктивного элемента</h3>
            <p className="muted-copy">
              Выберите элемент — паспорт соберёт связанные проверки (прочность, устойчивость, огнестойкость, анкеры, консоль),
              позиции ВОР, дефицит материалов, КОКК, АОСР и открытые замечания.
            </p>
          </div>
          <FileText size={19} />
        </div>

        <div className="form-grid" style={{ marginTop: 12 }}>
          <label className="form-wide">
            Конструктивный элемент
            <select value={selectedElementId} onChange={e => onSelectElement(e.target.value)}>
              <option value="">— выберите элемент —</option>
              {elements.map(el => (
                <option key={el.id} value={el.id}>
                  {el.code} · {el.name} ({PASSPORT_ELEMENT_TYPE_LABELS[el.elementType]})
                </option>
              ))}
            </select>
          </label>
        </div>

        {!passport ? (
          <p className="muted-copy" style={{ marginTop: 12 }}>
            Элемент не выбран — выберите колонну, плиту, балку или другой элемент проекта.
          </p>
        ) : (
          <>
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card">
                <span>Статус элемента</span>
                <b>{passport.summary.statusLabel}</b>
                <small>{passport.element.elementTypeLabel} · {passport.element.code}</small>
              </div>
              <div className="metric-card">
                <span>Проверки: пройдено / всего</span>
                <b>{passport.summary.checksPassed} / {passport.summary.checksTotal}</b>
                <small>Не проходит: {passport.summary.checksFailed}</small>
              </div>
              <div className="metric-card">
                <span>Не проверено видов</span>
                <b>{passport.summary.categoriesMissing.length}</b>
                <small>{passport.summary.missingChecks.length ? passport.summary.missingChecks.join(', ') : 'Все обязательные проверки есть'}</small>
              </div>
              <div className="metric-card">
                <span>Сверено с РД / предварительных</span>
                <b>{passport.summary.checksVerifiedRd} / {passport.summary.checksPreliminary}</b>
                <small>{passport.summary.scopeWarnings.length ? `Выход за область применимости: ${passport.summary.scopeWarnings.length}` : 'Границы применимости — без замечаний'}</small>
              </div>
              <div className="metric-card">
                <span>Замечания / дефицит</span>
                <b>{passport.summary.openRemarksCount} / {passport.summary.materialDeficitCount}</b>
                <small>Просрочено замечаний: {passport.summary.overdueRemarksCount}</small>
              </div>
            </div>

            <div className="section-actions" style={{ marginTop: 12 }}>
              <button type="button" className="primary-button" onClick={printPdf}>
                <Printer size={15} /> Паспорт PDF для планёрки
              </button>
            </div>
          </>
        )}
      </section>

      {passport && (
        <>
          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">СВОДКА ДЛЯ ПЛАНЁРКИ</span>
                <h3>Что проверено / что не проверено / что не проходит</h3>
                <p className="muted-copy">
                  {passport.element.code} · {passport.element.name} · {passport.element.elementTypeLabel}
                </p>
              </div>
              <span className={`status-pill ${passport.summary.status === 'ready' ? 'verified' : 'warning'}`}>
                {passport.summary.statusLabel}
              </span>
            </div>

            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead><tr><th>Раздел</th><th>Состояние</th></tr></thead>
                <tbody>
                  <tr>
                    <td><b>Что проверено</b></td>
                    <td>
                      {passport.summary.categoriesChecked.length
                        ? passport.summary.categoriesChecked.map(c => PASSPORT_CHECK_CATEGORY_LABELS[c]).join(', ')
                        : 'Связанных проверок нет'}
                      {passport.summary.checksInfo > 0 ? ` · справочных расчётов: ${passport.summary.checksInfo}` : ''}
                    </td>
                  </tr>
                  <tr>
                    <td><b>Что не проверено</b></td>
                    <td>
                      {passport.summary.missingChecks.length
                        ? passport.summary.missingChecks.join(', ')
                        : 'Все обязательные виды проверок выполнены'}
                    </td>
                  </tr>
                  <tr>
                    <td><b>Статус проверок</b></td>
                    <td>
                      Сверено с РД: {passport.summary.checksVerifiedRd} · предварительных: {passport.summary.checksPreliminary}
                      {passport.summary.checksPreliminary > 0 ? ' (до сверки с рабочей документацией — предварительный расчёт)' : ''}
                    </td>
                  </tr>
                  <tr>
                    <td><b>Границы применимости</b></td>
                    <td>
                      {passport.summary.scopeWarnings.length
                        ? passport.summary.scopeWarnings.map(w => `${w.checkTitle}: ${w.message}`).join('; ')
                        : 'Выхода за область применимости не выявлено'}
                    </td>
                  </tr>
                  <tr>
                    <td><b>Что не проходит</b></td>
                    <td>
                      {passport.summary.failingChecks.length
                        ? passport.summary.failingChecks.map(c => `${c.categoryLabel}: ${c.title}`).join('; ')
                        : 'Проверок с отрицательным результатом нет'}
                    </td>
                  </tr>
                  <tr>
                    <td><b>КОКК / АОСР</b></td>
                    <td>
                      КОКК: {passport.summary.kokkPassed}/{passport.summary.kokkTotal} пройдено, отклонено {passport.summary.kokkRejected}, в работе {passport.summary.kokkInProgress} ·
                      АОСР: {passport.summary.actsSigned}/{passport.summary.actsTotal} подписано, черновиков {passport.summary.actsDraft}
                    </td>
                  </tr>
                  <tr>
                    <td><b>ВОР и материалы</b></td>
                    <td>
                      Позиций: {passport.summary.workItemsCount} · среднее выполнение {fmt(passport.summary.workProgressPct, 1)} % ·
                      дефицит по {passport.summary.materialDeficitCount} поз. · перерасход по {passport.summary.materialOverrunCount} поз.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {passport.summary.blockers.length > 0 ? (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Блокеры и открытые вопросы ({passport.summary.blockers.length}):</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {passport.summary.blockers.map((b, i) => <li key={i}>{b.text}</li>)}
                </ul>
              </div>
            ) : (
              <p className="muted-copy" style={{ marginTop: 10 }}>
                Блокеров нет — проверки выполнены, замечаний и дефицита материалов нет.
              </p>
            )}
              
            {passport.normEditions.length > 0 && (
              <>
                <h4 style={{ marginTop: 14 }}>Нормативные документы и редакции СП · {passport.normEditions.length}</h4>
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table className="data-table">
                    <thead><tr><th>Обозначение</th><th>Редакция</th><th>Пункты</th><th>Статус</th></tr></thead>
                    <tbody>
                      {passport.normEditions.map(e => (
                        <tr key={`${e.designation}|${e.edition}`}>
                          <td><b>{e.designation}</b></td>
                          <td>{e.edition}</td>
                          <td>{e.clauses.length ? e.clauses.join('; ') : (e.title || '—')}</td>
                          <td>{e.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className="muted-copy" style={{ marginTop: 8 }}>
              Редакции приведены по снимкам проверок и справочнику модулей; актуальность сверяйте по разделу «Нормативная база».
            </p>
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">СВЯЗАННЫЕ ПРОВЕРКИ</span>
                <h3>Расчёты и проверки элемента · {passport.checks.length}</h3>
                <p className="muted-copy">
                  Собираются сохранённые расчёты, привязанные к элементу в «Проверках конструктора» и пакетном режиме.
                </p>
              </div>
            </div>
            {passport.checks.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>
                Проверок по элементу нет. В «Проверках конструктора» выберите элемент в поле привязки перед сохранением в «Расчёты»,
                либо выполните пакетный прогон с отметкой этого элемента.
              </p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Вид</th><th>Проверка и результаты</th><th>Ревизия / дата</th><th>Вердикт</th><th>Использование</th></tr></thead>
                  <tbody>
                    {passport.checks.map(check => (
                      <tr key={check.id}>
                        <td>{check.categoryLabel}</td>
                        <td>
                          <b>{check.title}</b>
                          {check.headline ? <small className="muted-copy" style={{ display: 'block' }}>{check.headline}</small> : null}
                          {check.results.length > 0 && (
                            <details style={{ marginTop: 4 }}>
                              <summary style={{ cursor: 'pointer', fontSize: 12 }}>Результаты ({check.results.length})</summary>
                              <div className="table-wrap" style={{ marginTop: 6 }}>
                                <table className="data-table">
                                  <thead><tr><th>Показатель</th><th>Значение</th></tr></thead>
                                  <tbody>
                                    {check.results.map((r, idx) => (
                                      <tr key={idx}><td>{r.label}</td><td><b>{r.value}</b></td></tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </details>
                          )}
                          {check.warnings.length > 0 && (
                            <div className="info-banner" style={{ marginTop: 6 }}>
                              {check.warnings.map((w, idx) => <div key={idx}>• {w}</div>)}
                            </div>
                          )}
                          {check.scopeWarnings.length > 0 && (
                            <div className="info-banner" style={{ marginTop: 6 }}>
                              <b>Выход за область применимости:</b>
                              {check.scopeWarnings.map((w, idx) => <div key={idx}>• {w}</div>)}
                            </div>
                          )}
                          {check.benchmarks.length > 0 && (
                            <small className="muted-copy" style={{ display: 'block', marginTop: 6 }}>
                              Верификационный эталон: {check.benchmarks.map(b => `${b.id} (${b.passed ? 'пройден' : 'не пройден'})`).join(', ')}
                            </small>
                          )}
                        </td>
                        <td>
                          р{check.revision}
                          <small className="muted-copy" style={{ display: 'block' }}>{fmtDate(check.updatedAt)}</small>
                          <span className={`status-pill ${check.verificationState === 'verified-rd' ? 'verified' : 'warning'}`}>{check.verificationLabel}</span>
                        </td>
                        <td><span className={`status-pill ${VERDICT_PILL[check.verdict]}`}>{check.verdictLabel}</span></td>
                        <td>{check.utilizationPct !== null ? `${fmt(check.utilizationPct, 0)} %` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">ВОР И МАТЕРИАЛЫ</span>
                <h3>Позиции элемента · {passport.workItems.length} · дефицит · {passport.materialDeficit.length}</h3>
              </div>
            </div>
            {passport.workItems.length === 0 ? (
              <p className="muted-copy" style={{ marginTop: 10 }}>Позиций ВОР, привязанных к элементу, нет.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead><tr><th>Код</th><th>Работа</th><th>План</th><th>Факт</th><th>Норма / факт мат.</th><th>Поставлено ЖВК</th><th>К дозаказу</th></tr></thead>
                  <tbody>
                    {passport.workItems.map(w => (
                      <tr key={w.id}>
                        <td><b>{w.code}</b></td>
                        <td>{w.name}</td>
                        <td>{fmt(w.plannedQuantity, 2)} {w.unitLabel}</td>
                        <td>{fmt(w.completedQuantity, 2)} {w.unitLabel} <small className="muted-copy">({fmt(w.progressPct, 0)} %)</small></td>
                        <td>{fmt(w.normativeMaterialQty, 2)} / {fmt(w.actualMaterialQty, 2)}</td>
                        <td>{fmt(w.deliveredQty, 2)} {w.unitLabel}</td>
                        <td style={{ color: w.needToOrderQty > 1e-4 ? '#ff8e86' : undefined }}>
                          {w.needToOrderQty > 1e-4 ? `${fmt(w.needToOrderQty, 2)} ${w.unitLabel}` : '—'}
                          {w.needToOrderQty > 1e-4 && w.supplyPackHint ? <small className="muted-copy" style={{ display: 'block' }}>{w.supplyPackHint}</small> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {passport.materialDeficit.length > 0 && (
              <div className="info-banner" style={{ marginTop: 10 }}>
                <b>Дефицит материалов ({passport.materialDeficit.length}):</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {passport.materialDeficit.map(d => (
                    <li key={d.workItemId}>{d.name} ({d.code}) — заказать {fmt(d.needToOrderQty, 2)} {d.unitLabel}{d.supplyPackHint ? ` · ${d.supplyPackHint}` : ''}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="surface-card settings-section">
            <div className="card-title">
              <div>
                <span className="kicker">КОКК · АОСР · ЗАМЕЧАНИЯ</span>
                <h3>Исполнительная документация по элементу</h3>
              </div>
            </div>

            <h4 style={{ marginTop: 10 }}>Карты операционного контроля (КОКК) · {passport.kokk.length}</h4>
            {passport.kokk.length === 0 ? (
              <p className="muted-copy">КОКК по элементу не зарегистрированы.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>ТТК / карта</th><th>Зона</th><th>Дата</th><th>Отметки</th><th>Статус</th></tr></thead>
                  <tbody>
                    {passport.kokk.map(k => (
                      <tr key={k.id}>
                        <td><b>{k.ttkCode}</b><small className="muted-copy" style={{ display: 'block' }}>{k.ttkTitle}</small></td>
                        <td>{k.locationAxis || '—'}</td>
                        <td>{k.inspectionDate || '—'}</td>
                        <td>{k.passedChecks}/{k.totalChecks}</td>
                        <td><span className={`status-pill ${k.statusLabel === 'Пройдено' ? 'verified' : 'warning'}`}>{k.statusLabel}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h4 style={{ marginTop: 14 }}>Акты освидетельствования скрытых работ (АОСР) · {passport.acts.length}</h4>
            {passport.acts.length === 0 ? (
              <p className="muted-copy">АОСР по элементу не зарегистрированы.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>Акт</th><th>Дата</th><th>Работы</th><th>Зона</th><th>Статус</th></tr></thead>
                  <tbody>
                    {passport.acts.map(a => (
                      <tr key={a.id}>
                        <td><b>№ {a.actNumber}</b></td>
                        <td>{a.actDate}</td>
                        <td>{a.workDescription}</td>
                        <td>{a.locationAxis || '—'}</td>
                        <td><span className={`status-pill ${a.statusLabel === 'Подписан' ? 'verified' : 'warning'}`}>{a.statusLabel}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <h4 style={{ marginTop: 14 }}>Открытые замечания · {passport.remarks.length}{passport.closedRemarksCount ? ` (закрыто ${passport.closedRemarksCount})` : ''}</h4>
            {passport.remarks.length === 0 ? (
              <p className="muted-copy">Открытых замечаний по элементу нет.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>Замечание</th><th>Зона</th><th>Ответственный</th><th>Срок</th><th>Статус</th></tr></thead>
                  <tbody>
                    {passport.remarks.map(r => (
                      <tr key={r.id}>
                        <td><b>{r.title}</b>{r.description ? <small className="muted-copy" style={{ display: 'block' }}>{r.description}</small> : null}</td>
                        <td>{r.locationAxis || '—'}</td>
                        <td>{r.responsible || '—'}</td>
                        <td>{r.dueDate || '—'}</td>
                        <td><span className={`status-pill ${r.overdue ? 'warning' : ''}`}>{r.statusLabel}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {passport.batches.length > 0 && (
              <>
                <h4 style={{ marginTop: 14 }}>Входной контроль партий · {passport.batches.length}</h4>
                <div className="table-wrap" style={{ marginTop: 8 }}>
                  <table className="data-table">
                    <thead><tr><th>Дата</th><th>Материал</th><th>Партия / паспорт</th><th>Количество</th><th>Статус</th></tr></thead>
                    <tbody>
                      {passport.batches.map(b => (
                        <tr key={b.id}>
                          <td>{b.deliveryDate}</td>
                          <td>{b.materialName}</td>
                          <td>{b.batchNumber || '—'} / {b.invoiceRef || '—'}</td>
                          <td>{fmt(b.quantity, 2)} {b.unitLabel}</td>
                          <td>{b.statusLabel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
