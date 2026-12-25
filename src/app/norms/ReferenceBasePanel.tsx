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
  CITY_CLIMATE,
  CITY_CLIMATE_SOURCE_NOTE,
  citySeismicityLabel,
  findCityClimate,
  searchCityClimate,
} from '../../core/norms/cityClimate';
import {
  ESTIMATE_BASE_REGION_ID,
  ESTIMATE_COEFFICIENTS,
  ESTIMATE_RATE_GROUPS,
  ESTIMATE_RATES,
  ESTIMATE_SOURCE_NOTE,
  REGIONAL_INDEXES,
  estimateRateStructure,
  estimateUnitRate,
  findEstimateRate,
  findRegionalIndex,
  searchEstimateRates,
  searchRegionalIndexes,
} from '../../core/norms/estimateRates';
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
import {
  REBAR_ASSORTMENT,
  STEEL_ANGLE_CATALOG,
  STEEL_ASSORTMENT_SOURCE_NOTE,
  STEEL_CHANNEL_CATALOG,
  STEEL_GRADE_ASSORTMENT,
  STEEL_IBEAM_CATALOG,
  STEEL_PROFILE_FAMILY_LABELS,
  STEEL_TUBE_CATALOG,
  filterRebarAssortment,
  filterSteelProfiles,
  type SteelIBeamProfile,
  type SteelProfileFamily,
} from '../../core/norms/steelAssortment';

const num = (raw: string) => {
  const value = Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
};

const fmt = (value: number, digits = 2) => value.toLocaleString('ru-RU', { maximumFractionDigits: digits });

const HUMIDITY_ZONE_LABELS: Record<'dry' | 'normal' | 'wet', string> = {
  dry: 'сухая (3)',
  normal: 'нормальная (2)',
  wet: 'влажная (1)',
};

/** Нормативно-справочная база: СП 20 (снег и ветер по городам), климат по городам, сортаменты, коэффициенты и допуски. */
export function ReferenceBasePanel() {
  const [section, setSection] = useState<'sp20' | 'climate' | 'rates' | 'assortments' | 'coefficients' | 'tolerances'>('sp20');

  return (
    <>
      <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
        <div className="card-title">
          <div>
            <span className="kicker">НОРМАТИВНО-СПРАВОЧНАЯ БАЗА · СПРАВОЧНО</span>
            <h3>Снег и ветер по СП 20, климат по городам, расценки, сортаменты, коэффициенты и допуски</h3>
            <p className="muted-copy">
              Снеговые и ветровые районы по городам России, климатические данные СП 131 и сейсмичность СП 14,
              укрупнённые расценки с региональными индексами, типовые сортаменты ЖБИ, труб, воздуховодов и крепежа,
              табличные коэффициенты и предельные отклонения с указанием источника. Значения справочные — уточняйте по действующим редакциям СП, ГОСТ и проекту.
            </p>
          </div>
          <BookOpen size={19} />
        </div>
        <div className="quick-chip-row" style={{ marginTop: 12 }}>
          {([
            ['sp20', 'СП 20 · Снег и ветер'],
            ['climate', 'Климат по городам'],
            ['rates', 'Расценки и индексы'],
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
      {section === 'climate' && <CityClimateSection />}
      {section === 'rates' && <EstimateRatesSection />}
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

function CityClimateSection() {
  const [query, setQuery] = useState('');
  const [cityId, setCityId] = useState('moscow');
  const matches = useMemo(() => searchCityClimate(query).slice(0, 8), [query]);
  const rows = useMemo(() => searchCityClimate(query), [query]);
  const city = findCityClimate(cityId) ?? findCityClimate('moscow') ?? CITY_CLIMATE[0];

  return (
    <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
      <div className="card-title">
        <div>
          <span className="kicker">КЛИМАТ ПО ГОРОДАМ · СП 131 / СП 20 / СП 14 · СПРАВОЧНО</span>
          <h3>Снег, ветер, сейсмичность и отопительный период по городам России</h3>
          <p className="muted-copy">
            Единый справочник для подстановки исходных данных в расчёты снеговой и ветровой нагрузки, сейсмики,
            теплопотерь и зимнего бетонирования. Значения справочные и в расчётах доступны для ручной правки.
          </p>
        </div>
      </div>
      <div className="form-grid" style={{ marginTop: 12 }}>
        <label>Поиск города или региона
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Например: Москва, Крым, Якутск…" />
        </label>
        <label>Город (справочник {CITY_CLIMATE.length} городов)
          <select value={city.id} onChange={e => setCityId(e.target.value)}>
            {CITY_CLIMATE.map(c => (
              <option key={c.id} value={c.id}>{c.name}{c.region ? ` (${c.region})` : ''}</option>
            ))}
          </select>
        </label>
      </div>
      {query.trim() && (
        <div className="quick-chip-row" style={{ marginTop: 8 }}>
          {matches.length === 0
            ? <span className="muted-copy">Город не найден — выберите ближайший пункт из списка или воспользуйтесь картами СП 20 / СП 131 / СП 14.</span>
            : matches.map(c => (
              <button key={c.id} type="button" className="quick-chip" onClick={() => { setCityId(c.id); setQuery(''); }}>
                {c.name}{c.t5_092C !== undefined ? ` · t₅=${c.t5_092C}°C` : ''} · сейсм. {citySeismicityLabel(c.seismicityPoints)}
              </button>
            ))}
        </div>
      )}

      <div className="metric-grid" style={{ marginTop: 12 }}>
        <div className="metric-card">
          <span>Снеговой район</span>
          <b>{city.snowRegion ?? '—'}</b>
          <small>{city.sgKPa !== undefined ? `Sg = ${fmt(city.sgKPa, 1)} кПа` : 'нет данных СП 20 — уточните по карте 1 прил. Е'}</small>
        </div>
        <div className="metric-card">
          <span>Ветровой район</span>
          <b>{city.windRegion ?? '—'}</b>
          <small>{city.w0KPa !== undefined ? `W0 = ${fmt(city.w0KPa, 2)} кПа` : 'нет данных СП 20 — уточните по карте 3 прил. Е'}</small>
        </div>
        <div className="metric-card">
          <span>Сейсмичность (СП 14)</span>
          <b>{citySeismicityLabel(city.seismicityPoints)} балл.</b>
          <small>{city.seismicityPoints === 6 ? 'вне сейсмоопасной зоны; в расчёте принимают 7 — уточните' : 'по картам СП 14 · справочно'}</small>
        </div>
        <div className="metric-card">
          <span>t₅ холодной пятидневки (0,92)</span>
          <b>{city.t5_092C !== undefined ? `${city.t5_092C} °C` : '—'}</b>
          <small>{city.t5_092C !== undefined ? 'СП 131.13330.2025, табл. 5.1' : 'нет данных СП 131'}</small>
        </div>
        <div className="metric-card">
          <span>Отопительный период (≤ 8 °C)</span>
          <b>{city.zOt8Days !== undefined ? `${city.zOt8Days} сут` : '—'}</b>
          <small>
            {city.tOt8C !== undefined ? `t_от = ${city.tOt8C} °C` : 'нет данных СП 131'}
            {city.zOt10Days !== undefined && city.tOt10C !== undefined ? ` · ≤ 10 °C: ${city.zOt10Days} сут, ${city.tOt10C} °C` : ''}
          </small>
        </div>
        <div className="metric-card">
          <span>ГСОП при t_в = 20 °C</span>
          <b>{city.gsop8At20C !== undefined ? `${fmt(city.gsop8At20C, 0)} °C·сут` : '—'}</b>
          <small>
            {city.tOt8C !== undefined && city.zOt8Days !== undefined
              ? `(20 − (${city.tOt8C}))·${city.zOt8Days}`
              : 'период 8 °C'}
            {city.gsop10At20C !== undefined ? ` · 10 °C: ${fmt(city.gsop10At20C, 0)}` : ''}
          </small>
        </div>
        <div className="metric-card">
          <span>Зона влажности (СП 50)</span>
          <b>{city.humidityZone ? HUMIDITY_ZONE_LABELS[city.humidityZone] : '—'}</b>
          <small>{city.phiColdMonthPct !== undefined ? `влажность холодного месяца φ = ${city.phiColdMonthPct} %` : 'нет данных СП 131'}</small>
        </div>
      </div>
      {(city.altName || city.region) && (
        <p className="muted-copy" style={{ marginTop: 8 }}>
          {city.region ? `Регион: ${city.region}. ` : ''}
          {city.altName ? `В справочнике СП 131: ${city.altName}.` : ''}
        </p>
      )}
      {city.humidityZoneNote && (
        <div className="thermal-zone-note" style={{ marginTop: 8 }}>{city.humidityZoneNote}</div>
      )}

      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Город</th>
              <th>Регион</th>
              <th>Снег (район / Sg)</th>
              <th>Ветер (район / W0)</th>
              <th>Сейсм., балл</th>
              <th>t₅ (0,92), °C</th>
              <th>Отопит. период ≤ 8 °C</th>
              <th>Отопит. период ≤ 10 °C</th>
              <th>ГСОП (20 °C)</th>
              <th>Зона влажности</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(c => (
              <tr key={c.id}>
                <td>
                  <b>{c.name}</b>
                  {c.altName ? <><br /><small>{c.altName}</small></> : null}
                </td>
                <td>{c.region ?? '—'}</td>
                <td>{c.snowRegion !== undefined && c.sgKPa !== undefined ? `${c.snowRegion} · ${fmt(c.sgKPa, 1)} кПа` : '—'}</td>
                <td>{c.windRegion !== undefined && c.w0KPa !== undefined ? `${c.windRegion} · ${fmt(c.w0KPa, 2)} кПа` : '—'}</td>
                <td>{citySeismicityLabel(c.seismicityPoints)}</td>
                <td>{c.t5_092C !== undefined ? c.t5_092C : '—'}</td>
                <td>{c.tOt8C !== undefined && c.zOt8Days !== undefined ? `${c.tOt8C} °C / ${c.zOt8Days} сут` : '—'}</td>
                <td>{c.tOt10C !== undefined && c.zOt10Days !== undefined ? `${c.tOt10C} °C / ${c.zOt10Days} сут` : '—'}</td>
                <td>{c.gsop8At20C !== undefined ? fmt(c.gsop8At20C, 0) : '—'}</td>
                <td>{c.humidityZone ? HUMIDITY_ZONE_LABELS[c.humidityZone] : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted-copy" style={{ marginTop: 8 }}>
        {CITY_CLIMATE_SOURCE_NOTE} Показано городов: {rows.length} из {CITY_CLIMATE.length}.
      </p>
    </section>
  );
}

function EstimateRatesSection() {
  const [subTab, setSubTab] = useState<'rates' | 'regions'>('rates');
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string>('all');
  const [rateId, setRateId] = useState<string>(ESTIMATE_RATES[0].id);
  const [regionId, setRegionId] = useState<string>(ESTIMATE_BASE_REGION_ID);
  const [coeffRaw, setCoeffRaw] = useState('1');
  const [regionQuery, setRegionQuery] = useState('');
  const [regionSelectedId, setRegionSelectedId] = useState<string>('moscow');

  const rates = useMemo(() => searchEstimateRates(query, group), [query, group]);
  const selectedRate = findEstimateRate(rateId) ?? ESTIMATE_RATES[0];
  const region = findRegionalIndex(regionId);
  const coefficient = Math.max(0.01, num(coeffRaw) ?? 1);
  const appliedRate = estimateUnitRate(selectedRate, region.index, coefficient);
  const structure = estimateRateStructure(selectedRate, region.index, coefficient);
  const selectedRegion = findRegionalIndex(regionSelectedId);
  const regionRows = useMemo(() => searchRegionalIndexes(regionQuery), [regionQuery]);

  return (
    <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
      <div className="card-title">
        <div>
          <span className="kicker">УКРУПНЁННЫЕ РАСЦЕНКИ И РЕГИОНАЛЬНЫЕ ИНДЕКСЫ · СПРАВОЧНО</span>
          <h3>База расценок по видам работ, структура цены и индексы субъектов РФ</h3>
          <p className="muted-copy">
            Справочник используется в ВОР для подбора расценки, пересчёта сметной стоимости по субъекту и показа структуры цены.
            Укрупнённые расценки приведены в базовом уровне цен РФ без НДС; региональные индексы — к базовому уровню 1,0.
          </p>
        </div>
      </div>
      <div className="quick-chip-row" style={{ marginTop: 12 }}>
        {([
          ['rates', 'Расценки по видам работ'],
          ['regions', 'Региональные индексы и коэффициенты'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="quick-chip"
            style={subTab === id ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
            onClick={() => setSubTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'rates' && (
        <>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Поиск по коду, работе или группе
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Например: бетонирование, кладка, кабель…" />
            </label>
            <label>Группа работ
              <select value={group} onChange={e => setGroup(e.target.value)}>
                <option value="all">Все группы ({ESTIMATE_RATES.length})</option>
                {ESTIMATE_RATE_GROUPS.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="form-wide">Расценка для просмотра
              <select value={selectedRate.id} onChange={e => setRateId(e.target.value)}>
                {ESTIMATE_RATES.map(rate => (
                  <option key={rate.id} value={rate.id}>{rate.code} · {rate.name} · {rate.unit}</option>
                ))}
              </select>
            </label>
            <label>Субъект РФ (региональный индекс)
              <select value={region.id} onChange={e => setRegionId(e.target.value)}>
                {REGIONAL_INDEXES.map(entry => (
                  <option key={entry.id} value={entry.id}>{entry.subject} · {fmt(entry.index, 2)}</option>
                ))}
              </select>
            </label>
            <label>Коэффициент условий работ
              <input inputMode="decimal" value={coeffRaw} onChange={e => setCoeffRaw(e.target.value)} />
            </label>
          </div>

          <div className="metric-grid" style={{ marginTop: 12 }}>
            <div className="metric-card"><span>Базовая расценка</span><b>{fmt(selectedRate.baseRateRub, 2)} ₽/{selectedRate.unit}</b><small>{selectedRate.code} · {selectedRate.group}</small></div>
            <div className="metric-card"><span>С учётом индекса и коэффициента</span><b>{fmt(appliedRate, 2)} ₽/{selectedRate.unit}</b><small>{region.subject} · ×{fmt(region.index, 2)} × ×{fmt(coefficient, 2)}</small></div>
            <div className="metric-card"><span>Прямые затраты (материалы + труд + механизмы)</span><b>{fmt(structure.materialsRub + structure.laborRub + structure.machineryRub, 2)} ₽</b><small>Накладные {fmt(structure.overheadRub, 2)} ₽ · прибыль {fmt(structure.profitRub, 2)} ₽</small></div>
          </div>

          <h4 style={{ marginTop: 14 }}>Структура цены: {selectedRate.name}</h4>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table">
              <thead><tr><th>Статья затрат</th><th>Доля, %</th><th>Сумма в расценке, ₽</th></tr></thead>
              <tbody>
                <tr><td>Материалы</td><td>{selectedRate.shares.materialsPct}</td><td>{fmt(structure.materialsRub, 2)}</td></tr>
                <tr><td>Оплата труда</td><td>{selectedRate.shares.laborPct}</td><td>{fmt(structure.laborRub, 2)}</td></tr>
                <tr><td>Эксплуатация машин и механизмов</td><td>{selectedRate.shares.machineryPct}</td><td>{fmt(structure.machineryRub, 2)}</td></tr>
                <tr><td>Накладные расходы</td><td>{selectedRate.shares.overheadPct}</td><td>{fmt(structure.overheadRub, 2)}</td></tr>
                <tr><td>Сметная прибыль</td><td>{selectedRate.shares.profitPct}</td><td>{fmt(structure.profitRub, 2)}</td></tr>
                <tr><td><b>Итого</b></td><td><b>100</b></td><td><b>{fmt(appliedRate, 2)}</b></td></tr>
              </tbody>
            </table>
          </div>

          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Код</th><th>Группа</th><th>Наименование работы</th><th>Ед.</th><th>База, ₽</th><th>Структура (М/Т/Мх/НР/П), %</th><th>Примечание</th><th /></tr></thead>
              <tbody>
                {rates.map(rate => (
                  <tr key={rate.id}>
                    <td><b>{rate.code}</b></td>
                    <td>{rate.group}</td>
                    <td>{rate.name}</td>
                    <td>{rate.unit}</td>
                    <td>{fmt(rate.baseRateRub, 2)}</td>
                    <td>{rate.shares.materialsPct}/{rate.shares.laborPct}/{rate.shares.machineryPct}/{rate.shares.overheadPct}/{rate.shares.profitPct}</td>
                    <td>{rate.note ?? '—'}</td>
                    <td><button type="button" className="secondary-button compact-button" onClick={() => setRateId(rate.id)}>Структура</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Найдено расценок: {rates.length} из {ESTIMATE_RATES.length}. {ESTIMATE_SOURCE_NOTE}
          </p>
        </>
      )}

      {subTab === 'regions' && (
        <>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Поиск субъекта РФ или округа
              <input value={regionQuery} onChange={e => setRegionQuery(e.target.value)} placeholder="Например: Москва, Крым, Сибирь…" />
            </label>
            <label>Субъект РФ
              <select value={selectedRegion.id} onChange={e => setRegionSelectedId(e.target.value)}>
                {REGIONAL_INDEXES.map(entry => (
                  <option key={entry.id} value={entry.id}>{entry.subject} · {fmt(entry.index, 2)}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="metric-grid" style={{ marginTop: 12 }}>
            <div className="metric-card"><span>Субъект РФ</span><b>{selectedRegion.subject}</b><small>{selectedRegion.federalDistrict}</small></div>
            <div className="metric-card"><span>Региональный индекс</span><b>{fmt(selectedRegion.index, 2)}</b><small>к базовому уровню РФ (1,00)</small></div>
            <div className="metric-card"><span>Пример пересчёта</span><b>{fmt(estimateUnitRate(selectedRate, selectedRegion.index, 1), 2)} ₽/{selectedRate.unit}</b><small>{selectedRate.code} при коэффициенте 1,0</small></div>
          </div>
          {selectedRegion.note && <div className="thermal-zone-note" style={{ marginTop: 8 }}>{selectedRegion.note}</div>}

          <h4 style={{ marginTop: 14 }}>Региональные индексы субъектов РФ</h4>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table">
              <thead><tr><th>Субъект РФ</th><th>Федеральный округ</th><th>Индекс</th><th>Примечание</th></tr></thead>
              <tbody>
                {regionRows.map(entry => (
                  <tr key={entry.id}>
                    <td><b>{entry.subject}</b></td>
                    <td>{entry.federalDistrict}</td>
                    <td>{fmt(entry.index, 2)}</td>
                    <td>{entry.note ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 style={{ marginTop: 14 }}>Коэффициенты условий производства работ</h4>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table">
              <thead><tr><th>Условия работ</th><th>Коэффициент</th><th>Примечание</th></tr></thead>
              <tbody>
                {ESTIMATE_COEFFICIENTS.map(item => (
                  <tr key={item.id}>
                    <td><b>{item.label}</b></td>
                    <td>{fmt(item.coefficient, 2)}</td>
                    <td>{item.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Показано субъектов: {regionRows.length} из {REGIONAL_INDEXES.length}. {ESTIMATE_SOURCE_NOTE}
          </p>
        </>
      )}
    </section>
  );
}

function AssortmentsSection() {
  const [tab, setTab] = useState<'jbi' | 'steel' | 'rebar' | 'pipes' | 'ducts' | 'fasteners'>('jbi');
  const [pipeFamily, setPipeFamily] = useState<PipeFamily | 'all'>('all');
  const [ductVelocity, setDuctVelocity] = useState('5');
  const velocity = Math.max(0, num(ductVelocity) ?? 0);
  const [steelFamily, setSteelFamily] = useState<SteelProfileFamily>('i-beam');
  const [steelQuery, setSteelQuery] = useState('');
  const [rebarQuery, setRebarQuery] = useState('');
  const [jbiQuery, setJbiQuery] = useState('');

  const pipes = useMemo(
    () => (pipeFamily === 'all' ? PIPE_ASSORTMENT : PIPE_ASSORTMENT.filter(p => p.family === pipeFamily)),
    [pipeFamily],
  );

  const steelSource = useMemo<readonly SteelIBeamProfile[]>(() => (
    steelFamily === 'channel' ? STEEL_CHANNEL_CATALOG
      : steelFamily === 'tube' ? STEEL_TUBE_CATALOG
        : steelFamily === 'angle' ? STEEL_ANGLE_CATALOG
          : STEEL_IBEAM_CATALOG
  ), [steelFamily]);
  const steelRows = useMemo(() => filterSteelProfiles(steelSource, steelQuery), [steelSource, steelQuery]);
  const rebarRows = useMemo(() => filterRebarAssortment(rebarQuery), [rebarQuery]);
  const jbiRows = useMemo(() => {
    const q = jbiQuery.trim().toLowerCase();
    if (!q) return JBI_ASSORTMENT;
    return JBI_ASSORTMENT.filter(item => `${item.mark} ${item.standard} ${item.groupLabel}`.toLowerCase().includes(q));
  }, [jbiQuery]);

  return (
    <section className="surface-card settings-section" style={{ marginBottom: 16 }}>
      <div className="card-title"><div><span className="kicker">СОРТАМЕНТЫ</span><h3>ЖБИ, стальной прокат, арматура, трубы, воздуховоды и крепёж</h3></div></div>
      <div className="quick-chip-row" style={{ marginTop: 12 }}>
        {([
          ['jbi', 'ЖБИ'],
          ['steel', 'Стальной прокат'],
          ['rebar', 'Арматура'],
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
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Поиск по марке и стандарту
              <input value={jbiQuery} onChange={e => setJbiQuery(e.target.value)} placeholder="Например: ПК 60, свая, ГОСТ 9561" />
            </label>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Группа</th><th>Марка</th><th>Стандарт</th><th>Габариты</th><th>Масса, т</th><th>Примечание</th></tr></thead>
              <tbody>
                {jbiRows.map(item => (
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
          <p className="muted-copy" style={{ marginTop: 8 }}>{JBI_SOURCE_NOTE} Найдено позиций: {jbiRows.length}.</p>
        </>
      )}

      {tab === 'steel' && (
        <>
          <div className="quick-chip-row" style={{ marginTop: 12 }}>
            {(['i-beam', 'channel', 'angle', 'tube'] as SteelProfileFamily[]).map(family => (
              <button
                key={family}
                type="button"
                className="quick-chip"
                style={steelFamily === family ? { borderColor: '#60a5fa', color: '#ffffff' } : undefined}
                onClick={() => setSteelFamily(family)}
              >
                {STEEL_PROFILE_FAMILY_LABELS[family]} · {family === 'i-beam' ? STEEL_IBEAM_CATALOG.length : family === 'channel' ? STEEL_CHANNEL_CATALOG.length : family === 'angle' ? STEEL_ANGLE_CATALOG.length : STEEL_TUBE_CATALOG.length}
              </button>
            ))}
          </div>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Поиск по марке
              <input value={steelQuery} onChange={e => setSteelQuery(e.target.value)} placeholder="Например: 30Б1, Швеллер 20П, Труба 100" />
            </label>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Марка</th><th>h × b, мм</th><th>s / t, мм</th><th>A, см²</th><th>Ix, см⁴</th><th>Wx, см³</th><th>Iy, см⁴</th><th>Масса, кг/м</th><th>Стандарт</th></tr></thead>
              <tbody>
                {steelRows.map(p => (
                  <tr key={p.id}>
                    <td><b>{p.name}</b></td>
                    <td>{p.hMm} × {p.bMm}</td>
                    <td>{p.webThicknessMm ?? '—'} / {p.flangeThicknessMm ?? '—'}</td>
                    <td>{fmt(p.areaCm2, 2)}</td>
                    <td>{fmt(p.ixCm4, 1)}</td>
                    <td>{fmt(p.wxCm3, 1)}</td>
                    <td>{p.iyCm4 ? fmt(p.iyCm4, 1) : '—'}</td>
                    <td>{fmt(p.massKgPerM, 2)}</td>
                    <td>{p.standard ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>{STEEL_ASSORTMENT_SOURCE_NOTE} Найдено марок: {steelRows.length}.</p>
          <h4 style={{ marginTop: 14 }}>Расчётные сопротивления стали (справочно, толщины до 20 мм)</h4>
          <div className="table-wrap" style={{ marginTop: 6 }}>
            <table className="data-table">
              <thead><tr><th>Марка стали</th><th>Стандарт</th><th>Ry, МПа</th><th>Rs, МПа</th><th>Примечание</th></tr></thead>
              <tbody>
                {STEEL_GRADE_ASSORTMENT.map(g => (
                  <tr key={g.id}>
                    <td><b>{g.label}</b></td>
                    <td>{g.standard}</td>
                    <td>{g.ryMPa}</td>
                    <td>{g.rsMPa}</td>
                    <td>{g.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'rebar' && (
        <>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label>Поиск по диаметру
              <input value={rebarQuery} onChange={e => setRebarQuery(e.target.value)} placeholder="Например: 12, Ø20" />
            </label>
          </div>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data-table">
              <thead><tr><th>Диаметр, мм</th><th>A, мм²</th><th>Масса, кг/м</th><th>Rs А240, МПа</th><th>Rs А400, МПа</th><th>Rs А500С, МПа</th><th>Стандарт</th></tr></thead>
              <tbody>
                {rebarRows.map(item => (
                  <tr key={item.id}>
                    <td><b>Ø{item.diameterMm}</b></td>
                    <td>{fmt(item.areaMm2, 1)}</td>
                    <td>{fmt(item.massKgPerM, 3)}</td>
                    <td>{item.rsA240MPa}</td>
                    <td>{item.rsA400MPa}</td>
                    <td>{item.rsA500CMPa}</td>
                    <td>{item.standard}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted-copy" style={{ marginTop: 8 }}>
            Площадь и масса вычислены по номинальному диаметру (A = π·d²/4, ρ = 7850 кг/м³). Расчётные сопротивления растяжению — по СП 63.13330 (А240 — 210 МПа, А400 — 350 МПа, А500С — 435 МПа). Найдено диаметров: {rebarRows.length} из {REBAR_ASSORTMENT.length}.
          </p>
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
