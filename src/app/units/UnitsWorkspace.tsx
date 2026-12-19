import { useMemo, useState } from 'react';
import { ArrowDownUp, Calculator, Info, Ruler } from 'lucide-react';
import { convert, DIMENSIONS, formatQuantity, getUnits, parseQuantity, type DimensionId } from '../../core/units/model';

export function UnitsWorkspace() {
  const [dimension, setDimension] = useState<DimensionId>('length');
  const [valueText, setValueText] = useState('1000');
  const [fromId, setFromId] = useState('mm');
  const [toId, setToId] = useState('m');
  const [precision, setPrecision] = useState(3);
  const units = useMemo(() => getUnits(dimension), [dimension]);
  const value = parseQuantity(valueText);
  let result: number | null = null;
  let conversionError = '';
  if (value !== null) {
    try { result = convert(value, fromId, toId); }
    catch (error) { conversionError = error instanceof Error ? error.message : 'Не удалось выполнить преобразование.'; }
  }
  const chooseDimension = (next: DimensionId) => {
    const nextUnits = getUnits(next);
    setDimension(next);
    setFromId(nextUnits[0].id);
    setToId(nextUnits[Math.min(1, nextUnits.length - 1)].id);
  };
  const swap = () => { setFromId(toId); setToId(fromId); };
  return <div className="units-workspace">
    <div className="units-intro surface-card"><div className="units-intro-icon"><Ruler size={24}/></div><div><span className="kicker">ИНЖЕНЕРНЫЙ ИНСТРУМЕНТ</span><h2>Преобразование единиц</h2><p>Преобразование выполняется через согласованные базовые единицы СИ. Несовместимые размерности не смешиваются.</p></div></div>
    <section className="surface-card units-converter">
      <div className="card-title"><div><span className="kicker">КОНВЕРТЕР</span><h3>Перевод величин</h3></div><Calculator size={19}/></div>
      <label className="units-field"><span>Физическая величина</span><select value={dimension} onChange={event => chooseDimension(event.target.value as DimensionId)}>{DIMENSIONS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
      <div className="units-convert-grid">
        <label className="units-field"><span>Исходное значение</span><input inputMode="decimal" value={valueText} onChange={event => setValueText(event.target.value)} aria-label="Исходное значение" placeholder="Введите число"/><select value={fromId} onChange={event => setFromId(event.target.value)} aria-label="Исходная единица">{units.map(unit => <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>)}</select></label>
        <button className="units-swap" onClick={swap} aria-label="Поменять единицы местами" title="Поменять единицы местами"><ArrowDownUp size={18}/></button>
        <label className="units-field"><span>Результат</span><output className="units-result" aria-live="polite">{result === null ? '—' : formatQuantity(result, precision)}</output><select value={toId} onChange={event => setToId(event.target.value)} aria-label="Целевая единица">{units.map(unit => <option key={unit.id} value={unit.id}>{unit.name} ({unit.symbol})</option>)}</select></label>
      </div>
      {value === null && <p className="units-error">Введите корректное конечное число. Можно использовать запятую как десятичный разделитель.</p>}
      {conversionError && <p className="units-error">{conversionError}</p>}
      <div className="units-result-meta"><span>Точность отображения</span><select value={precision} onChange={event => setPrecision(Number(event.target.value))} aria-label="Точность результата">{[0,1,2,3,4,5,6,8,10,12].map(item => <option key={item} value={item}>{item} знаков</option>)}</select></div>
      <div className="units-formula"><Info size={15}/><span>Промежуточное значение переводится в базовую единицу размерности. Округление применяется только при отображении результата.</span></div>
    </section>
    <section className="surface-card units-catalog"><div className="card-title"><div><span className="kicker">СПРАВОЧНИК</span><h3>Поддерживаемые размерности</h3></div><Ruler size={18}/></div><div className="units-dimension-grid">{DIMENSIONS.map(item => <div key={item.id}><b>{item.label}</b><span>{getUnits(item.id).map(unit => unit.symbol).join(' · ')}</span></div>)}</div></section>
  </div>;
}
