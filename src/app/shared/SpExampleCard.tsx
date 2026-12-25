import { FileText } from 'lucide-react';
import {
  compareSpExample,
  type SpExample,
} from '../../core/calculations/spExamples';

const fmt = (value: number, digits = 4) => (
  Number.isFinite(value) ? value.toLocaleString('ru-RU', { maximumFractionDigits: digits }) : '—'
);

/**
 * Блок «Пример из СП» на экранах расчётов: исходные данные, разобранное решение,
 * эталонный результат, кнопка подстановки и сравнение с фактическим расчётом.
 */
export function SpExampleCard({
  example,
  onApply,
  actualValues = {},
  applied = false,
}: {
  example: SpExample;
  onApply: () => void;
  actualValues?: Record<string, number | null | undefined>;
  applied?: boolean;
}) {
  const comparison = compareSpExample(example, actualValues);

  return (
    <div className="load-case-detail" style={{ marginTop: 12, padding: 12, borderRadius: 10 }}>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between', alignItems: 'start', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <span className="kicker">ПРИМЕР ИЗ СП</span>
          <h4 style={{ margin: '2px 0 4px', display: 'flex', alignItems: 'center', gap: 6 }}>
            <FileText size={15} /> {example.title}
          </h4>
          <small className="muted-copy" style={{ display: 'block' }}>Источник: {example.source}</small>
        </div>
        <button
          type="button"
          className={applied ? 'secondary-button' : 'primary-button'}
          onClick={onApply}
        >
          {applied ? 'Подставить пример заново' : 'Подставить пример'}
        </button>
      </div>

      <p className="muted-copy" style={{ margin: '8px 0' }}>{example.summary}</p>

      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th colSpan={2}>Исходные данные примера</th></tr></thead>
          <tbody>
            {example.given.map((item, index) => (
              <tr key={index}>
                <td>{item.label}</td>
                <td><b>{item.value}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="table-wrap" style={{ marginTop: 10 }}>
        <table className="data-table">
          <thead>
            <tr><th>Шаг</th><th>Формула и подстановка</th><th>Результат</th><th>Норма</th></tr>
          </thead>
          <tbody>
            {example.solution.map((step, index) => (
              <tr key={index}>
                <td>{step.title}</td>
                <td>
                  <code>{step.formula}</code>
                  <small className="muted-copy" style={{ display: 'block' }}>{step.substitution}</small>
                </td>
                <td><b>{step.result}</b></td>
                <td>{step.clauseRef ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="table-wrap" style={{ marginTop: 10 }}>
        <table className="data-table">
          <thead>
            <tr><th>Эталонный результат</th><th>Эталон</th><th>Расчёт</th><th>Отклонение</th><th>Статус</th></tr>
          </thead>
          <tbody>
            {comparison.checks.map(item => {
              const { check } = item;
              return (
                <tr key={check.key}>
                  <td>
                    <b>{check.label}</b>
                    {check.formula && <small className="muted-copy" style={{ display: 'block' }}>{check.formula}</small>}
                    {check.clauseRef && <small className="muted-copy" style={{ display: 'block' }}>{check.clauseRef}</small>}
                  </td>
                  <td>{fmt(check.expectedValue)} {check.unit}</td>
                  <td>
                    {item.actualValue !== null
                      ? <>{fmt(item.actualValue)} {check.unit}</>
                      : <span className="muted-copy">не рассчитано</span>}
                  </td>
                  <td>{item.absError !== null ? item.absError.toExponential(2) : '—'}</td>
                  <td>
                    {item.actualValue === null ? (
                      <span className="status-pill warning">ждёт расчёта</span>
                    ) : (
                      <span className={`status-pill ${item.passed ? 'verified' : 'warning'}`}>
                        {item.passed ? 'Совпадает' : 'Расхождение'}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {applied && comparison.allCalculated && (
        <div className={comparison.allPassed ? 'info-banner' : 'thermal-zone-note'} style={{ marginTop: 10 }}>
          {comparison.allPassed
            ? <><b>Сравнение с эталоном пройдено:</b> расчёт совпадает с примером СП / ГОСТ в пределах допусков.</>
            : <><b>Есть расхождение с эталоном:</b> проверьте, что поля заполнены примером и не изменены вручную.</>}
        </div>
      )}
      {!applied && (
        <p className="muted-copy" style={{ margin: '8px 0 0' }}>
          Нажмите «Подставить пример» — поля расчёта заполнятся, а здесь появится сравнение результата с эталоном.
        </p>
      )}
      {example.note && <p className="muted-copy" style={{ margin: '8px 0 0' }}>{example.note}</p>}
    </div>
  );
}
