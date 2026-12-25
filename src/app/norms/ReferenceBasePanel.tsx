import { useMemo, useState } from 'react';
import { BookOpen } from 'lucide-react';
import {
  SP20_CITY_REGIONS,
  SP20_SNOW_REGIONS,
  SP20_SOURCE_NOTE,
  SP20_WIND_REGIONS,
  lookupSp20ForCity,
  searchSp20Cities,
  snowSlopeMu,
  sp20SnowLoadForSlope,
} from '../../core/norms/sp20Regions';
import {
  DUCT_SOURCE_NOTE,
  FASTENER_ROWS,
  FASTENER_SOURCE_NOTE,
  JBI_ASSORTMENT,
  JBI_SOURCE_NOTE,
  PIPE_ASSORTMENT,
  PIPE_FAMILY_LABELS,
  PIPE_SOURCE_NOTE,
  RECT_DUCT_SIZES_MM,
  REFERENCE_COEFFICIENT_GROUPS,
  ROUND_DUCT_DIAMETERS_MM,
  TOLERANCE_SOURCE_NOTE,
  TOLERANCE_TOPIC_LABELS,
  ductFlowM3PerHour,
  ductRectAreaM2,
  ductRectPerimeterM,
  ductRoundAreaM2,
  roundPipeMassKgPerM,
  type PipeFamily,
} from '../../core/norms/referenceTables';
import { filterSiteTolerances, type ToleranceTopic } from '../../core/field/tolerancesGuide';

const num = (raw: string) => {
  const value = Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
};

const fmt = (value: number, digits = 2) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });

/** Нормативно-справочная база: СП 20 (снег и ветер по городам), сортаменты, коэффициенты и допуски. */
export function ReferenceBasePanel() {
  const [section, setSection] = useState<'sp20' | 'assortments' | 'coefficients' | 'tolerances'>('sp20');

  return (
    <>
      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div>
            <span className="kicker">НОРМАТИВНО-СПРАВОЧНАЯ БАЗА · СПРАВОЧНО</span>
            <h3>Снег и ветер по СП 20, сортаменты, коэффициенты и допуски</h3>
            <p className="muted-copy">
              Снеговые и ветровые районы по городам России, типовые сортаменты ЖБИ, труб, воздуховодов и крепежа,
              табличные коэффициенты и предельные отклонения с указанием источника. Значения справочные — уточняйте по действующим редакциям СП, ГОСТ и проекту.
            </p>
          </div>
          <BookOpen size={19} />
        </div>
        <div className="quick-chip-row" style={{ marginTop: 12 }}>
          {([
            ['sp20', 'СП 20 · Снег и ветер'],
            ['assortments', 'Сортаменты ЖБИ, труб, воздуховодов, крепежа'],
            ['coefficients', 'Табличные коэффициенты'],
            ['tolerances', 'Допуски'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="quick-chip"
              style={section === id ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
              onClick={() => setSection(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {section === 'sp20' && <Sp20Section />}
      {section === 'assortments' && <AssortmentsSection />}
      {section === 'coefficients' && <CoefficientsSection />}
      {section === 'tolerances' && <TolerancesSection />}
    </>
  );
}

function Sp20Section() {
  const [query, setQuery] = useState('');
  const [cityId, setCityId] = useState<string>('moscow');
  const [slopeText, setSlopeText] = useState('30');

  const matches = useMemo(() => searchSp20Cities(query).slice(0, 8), [query]);
  const city = SP20_CITY_REGIONS.find(c => c.id === cityId) ?? SP20_CITY_REGIONS[0];
  const lookup = lookupSp20ForCity(city.name)!;
  const slope = num(slopeText) ?? 30;
  const mu = snowSlopeMu(slope);
  const snowLoad = sp20SnowLoadForSlope(lookup.snow.sgKPa, slope);

  return (
    <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
      <div className="card-title"><div><span className="kicker">СП 20.13330.2016 (с Изм. № 1–6) · СНЕГ И ВЕТЕР</span><h3>Район по городу и снеговая нагрузка на покрытие</h3></div></div>
      <div className="form-grid" style={{ marginTop: 12 }}>
        <label>Поиск города<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Например: Москва, Новосибирск, Сочи…" /></label>
        <label>Город (справочник 91 город)
          <select value={cityId} onChange={e => setCityId(e.target.value)}>
            {SP20_CITY_REGIONS.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Уклон покрытия, °<input inputMode="decimal" value={slopeText} onChange={e => setSlopeText(e.target.value)} /></label>
      </div>
      {query.trim() && (
        <div className="quick-chip-row" style={{ marginTop: 8 }}>
          {matches.length === 0
            ? <span className="muted-copy">Город не найден — выберите ближайший из списка или воспользуйтесь картой 1 приложения Е СП 20.</span>
            : matches.map(c => (
              <button key={c.id} type="button" className="quick-chip" onClick={() => { setCityId(c.id); setQuery(''); }}>
                {c.name} · снег {c.snowRegion} · ветер {c.windRegion}
              </button>
            ))}
        </div>
      )}

      <div className="metric-grid" style={{ marginTop: 12 }}>
        <div className="metric-card"><span>Снеговой район</span><b>{lookup.snow.id}</b><small>Sg = {fmt(lookup.snow.sgKPa, 1)} кПа · {lookup.snow.sgKgM2} кгс/м²</small></div>
        <div className="metric-card"><span>Ветровой район</span><b>{lookup.wind.id}</b><small>W0 = {fmt(lookup.wind.w0KPa, 2)} кПа · {lookup.wind.w0KgM2} кгс/м²</small></div>
        <div className="metric-card"><span>Коэффициент μ при уклоне {fmt(slope, 0)}°</span><b>{fmt(mu, 2)}</b><small>1,0 до 30° · 0,5 при 45° · 0 от 60°</small></div>
        <div className="metric-card"><span>Снеговая нагрузка</span><b>{fmt(snowLoad.sNormKPa, 2)} кПа</b><small>расчётная {fmt(snowLoad.sDesignKPa, 2)} кПа (γ_f = {snowLoad.gammaF})</small></div>
      </div>

      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data-table">
          <thead><tr><th>Снеговой район</th><th>Sg, кПа</th><th>Sg, кгс/м²</th><th>Ветровой район</th><th>W0, кПа</th><th>W0, кгс/м²</th></tr></thead>
          <tbody>
            {SP20_SNOW_REGIONS.map((s, index) => {
              const w = SP20_WIND_REGIONS[index];
              return (
                <tr key={s.id}>
                  <td><b>{s.id}</b></td><td>{fmt(s.sgKPa, 1)}</td><td>{s.sgKgM2}</td>
                  <td>{w ? <b>{w.id}</b> : '—'}</td><td>{w ? fmt(w.w0KPa, 2) : '—'}</td><td>{w ? w.w0KgM2 : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted-copy" style={{ marginTop: 6 }}>Ветровые районы: Ia ({fmt(0.17, 2)}), I ({fmt(0.23, 2)}), II ({fmt(0.30, 2)}), III ({fmt(0.38, 2)}), IV ({fmt(0.48, 2)}), V ({fmt(0.60, 2)}), VI ({fmt(0.73, 2)}), VII ({fmt(0.85, 2)}) кПа.</p>
      </div>
      <p className="muted-copy" style={{ marginTop: 8 }}>{SP20_SOURCE_NOTE}</p>
    </section>
  );
}

function AssortmentsSection() {
  const [tab, setTab] = useState<'jbi' | 'pipes' | 'ducts' | 'fasteners'>('jbi');
  const [pipeFamily, setPipeFamily] = useState<PipeFamily | 'all'>('all');
  const [ductVelocity, setDuctVelocity] = useState('5');
  const velocity = Math.max(0, num(ductVelocity) ?? 0);

  const pipes = useMemo(
    () => (pipeFamily === 'all' ? PIPE_ASSORTMENT : PIPE_ASSORTMENT.filter(p => p.family === pipeFamily)),
    [pipeFamily],
  );

  return (
    <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
      <div className="card-title"><div><span className="kicker">СОРТАМЕНТЫ</span><h3>ЖБИ, трубы, воздуховоды и крепёж</h3></div></div>
      <div className="quick-chip-row" style={{ marginTop: 12 }}>
        {([
          ['jbi', 'ЖБИ'],
          ['pipes', 'Трубы'],
          ['ducts', 'Воздуховоды'],
          ['fasteners', 'Крепёж'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="quick-chip"
            style={tab === id ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'jbi' && (
        <>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Группа</th><th>Марка</th><th>Стандарт</th><th>Габариты</th><th>Масса, т</th><th>Примечание</th></tr></thead>
              <tbody>
                {JBI_ASSORTMENT.map(item => (
                  <tr key={item.id}>
                    <td>{item.groupLabel}</td>
                    <td><b>{item.mark}</b></td>
                    <td>{item.standard}</td>
                    <td>{item.sizeLabel}</td>
                    <td>{fmt(item.massT, 2)}</td>
                    <td>{item.note ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>{JBI_SOURCE_NOTE}</p>
        </>
      )}

      {tab === 'pipes' && (
        <>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Семейство труб
              <select value={pipeFamily} onChange={e => setPipeFamily(e.target.value as PipeFamily | 'all')}>
                <option value="all">Все семейства ({PIPE_ASSORTMENT.length})</option>
                {(Object.keys(PIPE_FAMILY_LABELS) as PipeFamily[]).map(f => <option key={f} value={f}>{PIPE_FAMILY_LABELS[f]}</option>)}
              </select>
            </label>
          </div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>Труба</th><th>Стандарт</th><th>Наружный Ø, мм</th><th>Стенка, мм</th><th>Внутр. Ø, мм</th><th>Масса 1 м, кг</th></tr></thead>
              <tbody>
                {pipes.map(item => (
                  <tr key={item.id}>
                    <td><b>{item.label}</b></td>
                    <td>{item.standard}</td>
                    <td>{fmt(item.outerMm, 1)}</td>
                    <td>{fmt(item.wallMm, 2)}</td>
                    <td>{fmt(item.innerMm, 1)}</td>
                    <td>{fmt(item.massKgPerM, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>{PIPE_SOURCE_NOTE} Проверка формулы: Ø108×4 → {fmt(roundPipeMassKgPerM(108, 4), 2)} кг/м.</p>
        </>
      )}

      {tab === 'ducts' && (
        <>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Скорость воздуха для пересчёта расхода, м/с<input inputMode="decimal" value={ductVelocity} onChange={e => setDuctVelocity(e.target.value)} /></label>
          </div>
          <h4 style={{ marginTop: 12 }}>Круглые воздуховоды</h4>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table">
              <thead><tr><th>Диаметр, мм</th><th>Площадь, м²</th><th>Расход при v = {fmt(velocity, 1)} м/с, м³/ч</th></tr></thead>
              <tbody>
                {ROUND_DUCT_DIAMETERS_MM.map(d => {
                  const area = ductRoundAreaM2(d);
                  return <tr key={d}><td><b>Ø {d}</b></td><td>{fmt(area, 4)}</td><td>{fmt(ductFlowM3PerHour(area, velocity), 0)}</td></tr>;
                })}
              </tbody>
            </table>
          </div>
          <h4 style={{ marginTop: 14 }}>Прямоугольные воздуховоды</h4>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table">
              <thead><tr><th>Сечение, мм</th><th>Площадь, м²</th><th>Периметр, м</th><th>Расход при v = {fmt(velocity, 1)} м/с, м³/ч</th></tr></thead>
              <tbody>
                {RECT_DUCT_SIZES_MM.map(size => {
                  const area = ductRectAreaM2(size.widthMm, size.heightMm);
                  return (
                    <tr key={`${size.widthMm}x${size.heightMm}`}>
                      <td><b>{size.widthMm} × {size.heightMm}</b></td>
                      <td>{fmt(area, 3)}</td>
                      <td>{fmt(ductRectPerimeterM(size.widthMm, size.heightMm), 2)}</td>
                      <td>{fmt(ductFlowM3PerHour(area, velocity), 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>{DUCT_SOURCE_NOTE}</p>
        </>
      )}

      {tab === 'fasteners' && (
        <>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Группа</th><th>Обозначение</th><th>Стандарт</th><th>Ø, мм</th><th>A, мм²</th><th>Прочность (А)</th><th>Прочность (Б)</th></tr></thead>
              <tbody>
                {FASTENER_ROWS.map(row => (
                  <tr key={row.id}>
                    <td>{row.groupLabel}</td>
                    <td><b>{row.mark}</b></td>
                    <td>{row.standard}</td>
                    <td>{row.diameterMm ?? '—'}</td>
                    <td>{row.areaMm2 ?? '—'}</td>
                    <td>{row.strengthA}</td>
                    <td>{row.strengthB}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>{FASTENER_SOURCE_NOTE}</p>
        </>
      )}
    </section>
  );
}

function CoefficientsSection() {
  return (
    <>
      {REFERENCE_COEFFICIENT_GROUPS.map(group => (
        <section key={group.id} className="surface-card settings-section" style={{ marginBottom: 16 }}>
          <div className="card-title"><div><span className="kicker">{group.norm}</span><h3>{group.title}</h3></div></div>
          <div className="table-wrap" style={{ marginTop: 10 }}>
            <table className="data-table">
              <thead><tr><th>Показатель</th><th>Обозначение</th><th>Значение</th><th>Основание</th></tr></thead>
              <tbody>
                {group.rows.map(row => (
                  <tr key={row.id}>
                    <td>{row.label}</td>
                    <td><b>{row.symbol}</b></td>
                    <td>{row.value}</td>
                    <td>{row.clause}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </>
  );
}

function TolerancesSection() {
  const [topic, setTopic] = useState<ToleranceTopic>('all');
  const rules = filterSiteTolerances(topic);
  return (
    <section className="surface-card settings-section">
      <div className="card-title"><div><span className="kicker">ДОПУСКИ · СП 70 / СП 63 / СП 15 / СП 126</span><h3>Предельные отклонения и допуски</h3></div></div>
      <div className="quick-chip-row" style={{ marginTop: 12 }}>
        {(['all', 'geodesy', 'concrete', 'rebar', 'welding', 'masonry'] as const).map(id => (
          <button
            key={id}
            type="button"
            className="quick-chip"
            style={topic === id ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
            onClick={() => setTopic(id)}
          >
            {id === 'all' ? 'Все допуски' : TOLERANCE_TOPIC_LABELS[id]}
          </button>
        ))}
      </div>
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data-table">
          <thead><tr><th>Параметр</th><th>Предельное значение</th><th>Основание</th><th>Контроль на площадке</th></tr></thead>
          <tbody>
            {rules.map(rule => (
              <tr key={rule.id}>
                <td><b>{TOLERANCE_TOPIC_LABELS[rule.topic]}</b><br />{rule.parameter}</td>
                <td>{rule.limitValue}</td>
                <td>{rule.clauseRef}</td>
                <td>{rule.fieldCheckHint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted-copy" style={{ marginTop: 8 }}>{TOLERANCE_SOURCE_NOTE}</p>
    </section>
  );
}
