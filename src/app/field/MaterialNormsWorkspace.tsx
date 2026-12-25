import { useMemo, useState } from 'react';
import { BookOpen, Droplets, FileSpreadsheet, FileText, Flame, Layers, PaintBucket, Ruler, Save, Send, Shield } from 'lucide-react';
import {
  calculateConcreteAndRebarConsumables,
  calculateFinishingAndScreedNorms,
  calculateLevelingElevation,
  calculateMasonryNorms,
  calculateSteelProtectionAndFireNorms,
  calculateWaterproofingNorms,
  calculateWinterWireHeatingPnsv,
  estimateSteelProfileHeatedPerimeterCm,
  FIELD_MATERIAL_NORMS_CATALOG,
  type FinishingSystemKind,
  type FireResistanceRating,
  type MasonryUnitType,
  type MaterialNormCategory,
  type MaterialVorDraftItem,
  type WaterproofingKind,
} from '../../core/field/materialNorms';
import { ALL_STEEL_PROFILES_CATALOG } from '../../core/structural/beamBending';
import type { ConcreteClassId } from '../../core/field/rebar';
import type { WorkVolumeItem } from '../../core/pto/model';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { ptoRepository } from '../../infrastructure/database/ptoRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';
import { ToleranceQuickCard } from './ToleranceQuickCard';
import { AssortmentPicker } from '../shared/AssortmentPicker';
import { CityClimatePicker } from '../shared/CityClimatePicker';
import { CITY_CLIMATE_WITH_SP131 } from '../../core/norms/cityClimate';

type SubNormTab =
  | 'finishing-vor'
  | 'waterproofing-vor'
  | 'steel-fire-vor'
  | 'masonry'
  | 'concrete-mix'
  | 'pnsv'
  | 'leveling'
  | 'catalog';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function MaterialNormsWorkspace({
  projectId,
  elementId,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  onNotify: (msg: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [sub, setSub] = useState<SubNormTab>('finishing-vor');
  const [catFilter, setCatFilter] = useState<'all' | MaterialNormCategory>('all');
  const [saving, setSaving] = useState(false);
  const [sendingVor, setSendingVor] = useState(false);

  // 1. Отделка и стяжка -> ВОР
  const [finSys, setFinSys] = useState<FinishingSystemKind>('plaster-gypsum');
  const [finGross, setFinGross] = useState('160');
  const [finOpen, setFinOpen] = useState('22');
  const [finThick, setFinThick] = useState('20');
  const [finRate, setFinRate] = useState('');
  const [finPerim, setFinPerim] = useState('48');
  const [finWaste, setFinWaste] = useState('5');

  // 2. Гидроизоляция -> ВОР
  const [wpKind, setWpKind] = useState<WaterproofingKind>('cement-2k');
  const [wpArea, setWpArea] = useState('85');
  const [wpJointM, setWpJointM] = useState('42');
  const [wpRate, setWpRate] = useState('');
  const [wpPrimerRate, setWpPrimerRate] = useState('');
  const [wpWaste, setWpWaste] = useState('5');

  // 3. Огнезащита и АКЗ МК -> ВОР
  const [stProfileId, setStProfileId] = useState('25B1');
  const [stAreaCm2, setStAreaCm2] = useState('32.7');
  const [stPerimCm, setStPerimCm] = useState('94.2');
  const [stTons, setStTons] = useState('8.5');
  const [stExplicitArea, setStExplicitArea] = useState('');
  const [stFireRating, setStFireRating] = useState<FireResistanceRating>('R45');
  const [stDft, setStDft] = useState('100');
  const [stVsPct, setStVsPct] = useState('55');
  const [stFireRate, setStFireRate] = useState('');
  const [stLossPct, setStLossPct] = useState('18');

  // 4. Кладка
  const [masUnit, setMasUnit] = useState<MasonryUnitType>('aac-625x250');
  const [masGross, setMasGross] = useState('120');
  const [masOpen, setMasOpen] = useState('18');
  const [masThick, setMasThick] = useState('300');
  const [masJoint, setMasJoint] = useState('2.5');
  const [masWaste, setMasWaste] = useState('4');

  // 5. Расходники бетона и армирования
  const [cmClass, setCmClass] = useState<ConcreteClassId>('B25');
  const [cmVol, setCmVol] = useState('32');
  const [cmRebarT, setCmRebarT] = useState('3.8');
  const [cmAreaM2, setCmAreaM2] = useState('180');
  const [cmPmdPct, setCmPmdPct] = useState('2.0');
  const [cmWirePerT, setCmWirePerT] = useState('12.5');
  const [cmChairsM2, setCmChairsM2] = useState('5');

  // 6. Зимний прогрев ПНСВ
  const [pnCityId, setPnCityId] = useState('');
  const [pnTout, setPnTout] = useState('-15');
  const [pnVol, setPnVol] = useState('24');
  const [pnPud, setPnPud] = useState('650');
  const [pnVolt, setPnVolt] = useState<55 | 65 | 75 | 85 | 95>(65);
  const [pnQTarget, setPnQTarget] = useState('32');

  // 7. Полевой нивелир
  const [lvBench, setLvBench] = useState('100.000');
  const [lvBackMm, setLvBackMm] = useState('1420');
  const [lvForeMm, setLvForeMm] = useState('1395');
  const [lvDesign, setLvDesign] = useState('100.020');
  const [lvAllowMm, setLvAllowMm] = useState('15');

  const handleSteelProfilePick = (id: string) => {
    setStProfileId(id);
    const p = ALL_STEEL_PROFILES_CATALOG.find(item => item.id === id);
    if (p) {
      setStAreaCm2(String(p.areaCm2));
      setStPerimCm(estimateSteelProfileHeatedPerimeterCm(p).toFixed(1));
    }
  };

  const computed = useMemo(() => {
    try {
      if (sub === 'finishing-vor') {
        return {
          ok: true as const,
          kind: 'finishing-vor' as const,
          res: calculateFinishingAndScreedNorms({
            system: finSys,
            grossAreaM2: parseNum(finGross),
            openingsAreaM2: parseNum(finOpen || '0'),
            thicknessMm: parseNum(finThick),
            customRateKgPerM2: finRate.trim() ? parseNum(finRate) : undefined,
            perimeterOrEdgeM: finPerim.trim() ? parseNum(finPerim) : undefined,
            wastePercent: parseNum(finWaste || '0'),
          }),
        };
      }
      if (sub === 'waterproofing-vor') {
        return {
          ok: true as const,
          kind: 'waterproofing-vor' as const,
          res: calculateWaterproofingNorms({
            kind: wpKind,
            areaM2: parseNum(wpArea),
            jointPerimeterM: parseNum(wpJointM || '0'),
            customMainRate: wpRate.trim() ? parseNum(wpRate) : undefined,
            customPrimerRateKgPerM2: wpPrimerRate.trim() ? parseNum(wpPrimerRate) : undefined,
            wastePercent: parseNum(wpWaste || '0'),
          }),
        };
      }
      if (sub === 'steel-fire-vor') {
        const prof = ALL_STEEL_PROFILES_CATALOG.find(item => item.id === stProfileId);
        return {
          ok: true as const,
          kind: 'steel-fire-vor' as const,
          res: calculateSteelProtectionAndFireNorms({
            areaCm2: parseNum(stAreaCm2),
            heatedPerimeterCm: parseNum(stPerimCm),
            steelMassTons: parseNum(stTons),
            explicitAreaM2: stExplicitArea.trim() ? parseNum(stExplicitArea) : null,
            fireRating: stFireRating,
            primerDftMicrons: parseNum(stDft),
            primerVolumeSolidsPct: parseNum(stVsPct || '55'),
            customFireRateKgPerM2: stFireRate.trim() ? parseNum(stFireRate) : null,
            sprayLossPercent: parseNum(stLossPct || '0'),
            profileLabel: stProfileId === 'manual' ? 'ручное сечение' : (prof?.name ?? stProfileId),
          }),
        };
      }
      if (sub === 'masonry') {
        return {
          ok: true as const,
          kind: 'masonry' as const,
          res: calculateMasonryNorms({
            unitType: masUnit,
            grossAreaM2: parseNum(masGross),
            openingsAreaM2: parseNum(masOpen),
            wallThicknessMm: parseNum(masThick),
            jointMm: parseNum(masJoint),
            wastePercent: parseNum(masWaste),
          }),
        };
      }
      if (sub === 'concrete-mix') {
        return {
          ok: true as const,
          kind: 'concrete-mix' as const,
          res: calculateConcreteAndRebarConsumables({
            concreteClass: cmClass,
            volumeM3: parseNum(cmVol),
            rebarTons: parseNum(cmRebarT),
            reinforcedAreaM2: parseNum(cmAreaM2),
            antiFreezePctOfCement: parseNum(cmPmdPct),
            wireKgPerTon: parseNum(cmWirePerT),
            chairsPerM2: parseNum(cmChairsM2),
          }),
        };
      }
      if (sub === 'pnsv') {
        return {
          ok: true as const,
          kind: 'pnsv' as const,
          res: calculateWinterWireHeatingPnsv({
            concreteVolumeM3: parseNum(pnVol),
            specificPowerWPerM3: parseNum(pnPud),
            stepVoltageV: pnVolt,
            targetHeatPerMeterW: parseNum(pnQTarget),
            outdoorTempC: pnTout.trim() !== '' && Number.isFinite(parseNum(pnTout)) ? parseNum(pnTout) : undefined,
          }),
        };
      }
      if (sub === 'leveling') {
        return {
          ok: true as const,
          kind: 'leveling' as const,
          res: calculateLevelingElevation({
            benchmarkElevationM: parseNum(lvBench),
            backsightMm: parseNum(lvBackMm),
            foresightMm: parseNum(lvForeMm),
            designElevationM: parseNum(lvDesign),
            allowedDeviationMm: parseNum(lvAllowMm),
          }),
        };
      }
      return { ok: true as const, kind: 'catalog' as const };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : 'Проверьте числовые значения.' };
    }
  }, [
    sub, finSys, finGross, finOpen, finThick, finRate, finPerim, finWaste,
    wpKind, wpArea, wpJointM, wpRate, wpPrimerRate, wpWaste,
    stProfileId, stAreaCm2, stPerimCm, stTons, stExplicitArea, stFireRating, stDft, stVsPct, stFireRate, stLossPct,
    masUnit, masGross, masOpen, masThick, masJoint, masWaste,
    cmClass, cmVol, cmRebarT, cmAreaM2, cmPmdPct, cmWirePerT, cmChairsM2,
    pnVol, pnPud, pnVolt, pnQTarget, pnTout,
    lvBench, lvBackMm, lvForeMm, lvDesign, lvAllowMm,
  ]);

  const activeVorItems: MaterialVorDraftItem[] = useMemo(() => {
    if (!computed.ok || computed.kind === 'catalog') return [];
    if ('vorItems' in computed.res) return computed.res.vorItems;
    if (computed.kind === 'masonry') {
      const m = computed.res;
      return [
        { code: 'КЛД-МАТ', name: `Кладка стен (${masThick} мм): блоки / кирпич`, unitLabel: 'шт', plannedQuantity: m.unitsWithWasteCount, normativeMaterialQty: m.unitsNetCount, note: `Объём ${m.wallVolumeM3.toFixed(2)} м³, мешков клея/раствора: ${m.bags25KgCount}` },
        { code: 'КЛД-СМ', name: 'Кладочный клей / сухая смесь', unitLabel: 'кг', plannedQuantity: Number(m.mortarOrGlueKg.toFixed(1)), normativeMaterialQty: Number(m.mortarOrGlueKg.toFixed(1)), note: `${m.bags25KgCount} мешк. по 25 кг` },
      ];
    }
    return [];
  }, [computed, masThick]);

  const sendVorItems = async (itemsToSave: readonly MaterialVorDraftItem[], sourceLabel: string) => {
    if (!projectId) { onNotify('Выберите проект для передачи позиций в ВОР / ПТО.'); return; }
    if (itemsToSave.length === 0) return;
    setSendingVor(true);
    try {
      const existing = await ptoRepository.listWorkItems(projectId);
      const nowIso = new Date().toISOString();
      const baseIdx = existing.length;
      const rows: WorkVolumeItem[] = itemsToSave.map((draft, i) => ({
        id: crypto.randomUUID(),
        projectId,
        elementId: elementId || null,
        code: `${draft.code}-${baseIdx + i + 1}`,
        name: draft.name,
        unitLabel: draft.unitLabel,
        plannedQuantity: draft.plannedQuantity,
        completedQuantity: 0,
        normativeMaterialQty: draft.normativeMaterialQty,
        actualMaterialQty: 0,
        unitRateCost: null,
        sourceSolidId: null,
        sourceSolidRevision: null,
        note: `${sourceLabel}: ${draft.note}`,
        createdAt: nowIso,
        updatedAt: nowIso,
        revision: 1,
      }));
      await ptoRepository.bulkSaveWorkItems(rows);
      onNotify(`В ВОР / ПТО проекта передано позиций: ${rows.length}.`);
    } finally {
      setSendingVor(false);
    }
  };

  const buildSnapshot = async (projId: string) => {
    if (!computed.ok || computed.kind === 'catalog') return null;
    const titleMap: Record<Exclude<SubNormTab, 'catalog'>, string> = {
      'finishing-vor': `Нормы расхода: отделка / стяжка (${finGross} м²)`,
      'waterproofing-vor': `Нормы расхода: гидроизоляция (${wpArea} м²)`,
      'steel-fire-vor': `Огнезащита ${stFireRating} и АКЗ МК (${stTons} т)`,
      masonry: `Нормы расхода: кладка (${masGross} м², ${masThick} мм)`,
      'concrete-mix': `Расход бетона/ПМД и арм. расходников (${cmVol} м³ ${cmClass})`,
      pnsv: `Прогрев бетона ПНСВ-1.2 (${pnVol} м³, ${pnVolt} В)`,
      leveling: `Нивелировка площадки (H_пр=${lvDesign} м)`,
    };
    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: `site-norms-${computed.kind}`,
      title: titleMap[computed.kind],
      inputs: [],
      results: computed.res.steps.map((s, idx) => ({ key: `r${idx}`, label: s.stepTitle, value: s.result })),
      steps: computed.res.steps,
      warnings: computed.res.warnings,
    });
  };

  const saveCalc = async () => {
    if (!projectId) { onNotify('Выберите проект для сохранения снимка.'); return; }
    const rec = await buildSnapshot(projectId);
    if (!rec) return;
    setSaving(true);
    try {
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Полевой расчёт сохранён в журнал «Расчёты».');
    } finally { setSaving(false); }
  };

  const exportCalc = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildSnapshot(projectId || 'standalone');
    if (!rec) return;
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, 'Полевые нормы и расчёты', [rec.revision])
      : buildCalculationXlsx(rec.task, 'Полевые нормы и расчёты', [rec.revision]);
    const fileName = `${rec.task.moduleId}.${format}`;
    const res = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (res === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (res === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">СПРАВОЧНИК НОРМ РАСХОДА, ОТДЕЛКА, ГИ И ОГНЕЗАЩИТА МК → ВОР / ПТО</span>
          <h3>Материалы площадки, огнезащита металлоконструкций, ПНСВ и нивелир</h3>
        </div>
      </div>

      <div className="field-tab-bar" style={{ marginTop: 10 }}>
        <button className={`field-tab-btn ${sub === 'finishing-vor' ? 'active' : ''}`} onClick={() => setSub('finishing-vor')}><PaintBucket size={15} /> Отделка / стяжка → ВОР</button>
        <button className={`field-tab-btn ${sub === 'waterproofing-vor' ? 'active' : ''}`} onClick={() => setSub('waterproofing-vor')}><Droplets size={15} /> Гидроизоляция → ВОР</button>
        <button className={`field-tab-btn ${sub === 'steel-fire-vor' ? 'active' : ''}`} onClick={() => setSub('steel-fire-vor')}><Shield size={15} /> Огнезащита и АКЗ МК → ВОР</button>
        <button className={`field-tab-btn ${sub === 'masonry' ? 'active' : ''}`} onClick={() => setSub('masonry')}><Layers size={15} /> Кладка → ВОР</button>
        <button className={`field-tab-btn ${sub === 'concrete-mix' ? 'active' : ''}`} onClick={() => setSub('concrete-mix')}><Layers size={15} /> Бетон, ПМД, проволока</button>
        <button className={`field-tab-btn ${sub === 'pnsv' ? 'active' : ''}`} onClick={() => setSub('pnsv')}><Flame size={15} /> Прогрев ПНСВ-1.2</button>
        <button className={`field-tab-btn ${sub === 'leveling' ? 'active' : ''}`} onClick={() => setSub('leveling')}><Ruler size={15} /> Нивелир (ГИ)</button>
        <button className={`field-tab-btn ${sub === 'catalog' ? 'active' : ''}`} onClick={() => setSub('catalog')}><BookOpen size={15} /> Справочник норм</button>
      </div>

      {sub === 'finishing-vor' && (
        <div className="form-grid">
          <label>Вид отделочных работ
            <select value={finSys} onChange={e => { const v = e.target.value as FinishingSystemKind; setFinSys(v); setFinThick(v === 'screed-cps' ? '50' : v === 'screed-self-level' ? '10' : v === 'tile-cladding' ? '8' : v === 'putty-paint' ? '1.5' : '20'); }}>
              <option value="plaster-gypsum">Штукатурка гипсовая (9 кг/м² на 10 мм)</option>
              <option value="plaster-cement">Штукатурка цементно-песчаная (18 кг/м² на 10 мм)</option>
              <option value="screed-cps">Стяжка пола ЦПС М150–М200 (19.5 кг/м² на 10 мм)</option>
              <option value="screed-self-level">Наливной пол (16 кг/м² на 10 мм)</option>
              <option value="tile-cladding">Облицовка плиткой (клей гребёнкой + затирка)</option>
              <option value="putty-paint">Шпаклёвка финишная + грунт + краска 2 слоя</option>
            </select>
          </label>
          <label>Общая площадь, м²<input inputMode="decimal" value={finGross} onChange={e => setFinGross(e.target.value)} /></label>
          <label>Вычет проёмов, м²<input inputMode="decimal" value={finOpen} onChange={e => setFinOpen(e.target.value)} /></label>
          <label>{finSys === 'tile-cladding' ? 'Зуб гребёнки, мм' : 'Толщина слоя, мм'}<input inputMode="decimal" value={finThick} onChange={e => setFinThick(e.target.value)} /></label>
          <label>Своя норма расхода, кг/м² (пусто = справ.)<input inputMode="decimal" value={finRate} onChange={e => setFinRate(e.target.value)} placeholder="Из справочника" /></label>
          <label>Периметр (демпфер) / маяки, м<input inputMode="decimal" value={finPerim} onChange={e => setFinPerim(e.target.value)} /></label>
          <label>Запас на потери, %<input inputMode="decimal" value={finWaste} onChange={e => setFinWaste(e.target.value)} /></label>
        </div>
      )}

      {sub === 'waterproofing-vor' && (
        <div className="form-grid">
          <label>Система гидроизоляции (ГИ)
            <select value={wpKind} onChange={e => setWpKind(e.target.value as WaterproofingKind)}>
              <option value="cement-2k">Обмазочная цементно-полимерная 2К (2 слоя, 3.2 кг/м²)</option>
              <option value="bitumen-mastic">Мастика битумно-полимерная (2 слоя, 2.6 кг/м²)</option>
              <option value="roll-1layer">Рулонная наплавляемая ГИ (1 слой, нахлёст 15%)</option>
              <option value="roll-2layers">Рулонная наплавляемая ГИ (2 слоя, нахлёст 15%)</option>
            </select>
          </label>
          <label>Площадь гидроизоляции, м²<input inputMode="decimal" value={wpArea} onChange={e => setWpArea(e.target.value)} /></label>
          <label>Углы / примыкания для ленты, м<input inputMode="decimal" value={wpJointM} onChange={e => setWpJointM(e.target.value)} /></label>
          <label>{wpKind.startsWith('roll') ? 'Коэф. расхода с нахлёстом (1.15)' : 'Норма состава, кг/м² (пусто = справ.)'}<input inputMode="decimal" value={wpRate} onChange={e => setWpRate(e.target.value)} placeholder="По умолчанию" /></label>
          <label>Норма праймера / грунта, кг/м²<input inputMode="decimal" value={wpPrimerRate} onChange={e => setWpPrimerRate(e.target.value)} placeholder="0.16 / 0.35" /></label>
          <label>Запас на подрезку/потери, %<input inputMode="decimal" value={wpWaste} onChange={e => setWpWaste(e.target.value)} /></label>
        </div>
      )}

      {sub === 'steel-fire-vor' && (
        <div className="form-grid">
          <AssortmentPicker
            label="Профиль МК из сортамента"
            wide
            value={stProfileId}
            options={[
              ...ALL_STEEL_PROFILES_CATALOG.map(p => ({
                id: p.id,
                label: `${p.name} · A=${p.areaCm2} см² · ${p.massKgPerM} кг/м`,
                details: `Ix=${p.ixCm4} см⁴ · Wx=${p.wxCm3} см³${p.standard ? ` · ${p.standard}` : ''}`,
              })),
              { id: 'manual', label: 'Задать сечение A и P_обогр вручную' },
            ]}
            onChange={handleSteelProfilePick}
            searchPlaceholder="Поиск профиля: 30Б1, швеллер 20П, труба 100…"
          />
          <label>Площадь сечения A, см²<input inputMode="decimal" value={stAreaCm2} onChange={e => { setStProfileId('manual'); setStAreaCm2(e.target.value); }} /></label>
          <label>Периметр обогрева P_обогр, см<input inputMode="decimal" value={stPerimCm} onChange={e => { setStProfileId('manual'); setStPerimCm(e.target.value); }} /></label>
          <label>Масса металлоконструкций, т<input inputMode="decimal" value={stTons} onChange={e => setStTons(e.target.value)} /></label>
          <label>Явная площадь окраски, м² (пусто = по т)<input inputMode="decimal" value={stExplicitArea} onChange={e => setStExplicitArea(e.target.value)} placeholder="Авто по тоннажу и ПТМ" /></label>
          <label>Требуемая огнестойкость (СП 2.13130)
            <select value={stFireRating} onChange={e => setStFireRating(e.target.value as FireResistanceRating)}>
              {(['R15', 'R30', 'R45', 'R60', 'R90'] as FireResistanceRating[]).map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </label>
          <label>ТСП грунта, мкм<input inputMode="numeric" value={stDft} onChange={e => setStDft(e.target.value)} /></label>
          <label>Сухой остаток грунта VS, %<input inputMode="decimal" value={stVsPct} onChange={e => setStVsPct(e.target.value)} /></label>
          <label>Расход огнезащиты по сертификату, кг/м²<input inputMode="decimal" value={stFireRate} onChange={e => setStFireRate(e.target.value)} placeholder="Пусто = ориентир по ПТМ" /></label>
          <label>Потери на распыление/монтаж, %<input inputMode="decimal" value={stLossPct} onChange={e => setStLossPct(e.target.value)} /></label>
        </div>
      )}

      {sub === 'masonry' && (
        <div className="form-grid">
          <label>Материал кладки
            <select value={masUnit} onChange={e => { const v = e.target.value as MasonryUnitType; setMasUnit(v); setMasJoint(v === 'aac-625x250' ? '2.5' : '10'); }}>
              <option value="aac-625x250">Газобетон 625×250 (клей 2–3 мм)</option>
              <option value="brick-single">Кирпич одинарный 1 НФ (250×120×65)</option>
              <option value="brick-15nf">Кирпич полуторный 1.5 НФ (250×120×88)</option>
              <option value="brick-double">Кирпич/камень двойной 2.1 НФ (250×120×138)</option>
            </select>
          </label>
          <label>Площадь стен общая, м²<input inputMode="decimal" value={masGross} onChange={e => setMasGross(e.target.value)} /></label>
          <label>Вычет проёмов, м²<input inputMode="decimal" value={masOpen} onChange={e => setMasOpen(e.target.value)} /></label>
          <label>Толщина стены, мм<input inputMode="numeric" value={masThick} onChange={e => setMasThick(e.target.value)} /></label>
          <label>Толщина шва, мм<input inputMode="decimal" value={masJoint} onChange={e => setMasJoint(e.target.value)} /></label>
          <label>Запас на подрезку/бой, %<input inputMode="decimal" value={masWaste} onChange={e => setMasWaste(e.target.value)} /></label>
        </div>
      )}

      {sub === 'concrete-mix' && (
        <div className="form-grid">
          <label>Класс бетона<select value={cmClass} onChange={e => setCmClass(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>Объём бетона, м³<input inputMode="decimal" value={cmVol} onChange={e => setCmVol(e.target.value)} /></label>
          <label>Масса арматуры, т<input inputMode="decimal" value={cmRebarT} onChange={e => setCmRebarT(e.target.value)} /></label>
          <label>Площадь армирования, м²<input inputMode="decimal" value={cmAreaM2} onChange={e => setCmAreaM2(e.target.value)} /></label>
          <label>Доля ПМД от цемента, %<input inputMode="decimal" value={cmPmdPct} onChange={e => setCmPmdPct(e.target.value)} /></label>
          <label>Норма вязальной проволоки, кг/т<input inputMode="decimal" value={cmWirePerT} onChange={e => setCmWirePerT(e.target.value)} /></label>
          <label>Фиксаторы защит. слоя, шт/м²<input inputMode="decimal" value={cmChairsM2} onChange={e => setCmChairsM2(e.target.value)} /></label>
        </div>
      )}

      {sub === 'pnsv' && (
        <div className="form-grid">
          <CityClimatePicker
            label="Город (СП 131 · зимнее бетонирование)"
            wide
            value={pnCityId || undefined}
            options={CITY_CLIMATE_WITH_SP131}
            onSelect={city => {
              setPnCityId(city.id);
              if (city.t5_092C !== undefined) setPnTout(String(city.t5_092C));
            }}
            placeholder="Например: Москва, Новосибирск, Якутск…"
            hint="Расчётная температура холодного периода подставлена по СП 131.13330; t_н можно править вручную."
          />
          <label>Расчётная температура наружного воздуха t_н, °C<input inputMode="decimal" value={pnTout} onChange={e => setPnTout(e.target.value)} /></label>
          <label>Объём конструкции, м³<input inputMode="decimal" value={pnVol} onChange={e => setPnVol(e.target.value)} /></label>
          <label>Удельная мощность прогрева, Вт/м³<input inputMode="decimal" value={pnPud} onChange={e => setPnPud(e.target.value)} /></label>
          <label>Ступень напряжения КТПТО-80, В
            <select value={pnVolt} onChange={e => setPnVolt(Number(e.target.value) as 55 | 65 | 75 | 85 | 95)}>
              {[55, 65, 75, 85, 95].map(v => <option key={v} value={v}>{v} В</option>)}
            </select>
          </label>
          <label>Целевое тепловыделение нити, Вт/м (≤35)<input inputMode="decimal" value={pnQTarget} onChange={e => setPnQTarget(e.target.value)} /></label>
        </div>
      )}

      {sub === 'leveling' && (
        <>
          <div className="section-actions" style={{ marginTop: 8 }}>
            <ToleranceQuickCard topic="geodesy" buttonLabel="Допуски СП 70 для нивелировки" />
          </div>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label>Отметка репера H_реп, м<input inputMode="decimal" value={lvBench} onChange={e => setLvBench(e.target.value)} /></label>
            <label>Задний отсчёт по рейке a, мм<input inputMode="decimal" value={lvBackMm} onChange={e => setLvBackMm(e.target.value)} /></label>
            <label>Отсчёт на конструкции b, мм<input inputMode="decimal" value={lvForeMm} onChange={e => setLvForeMm(e.target.value)} /></label>
            <label>Проектная отметка H_пр, м<input inputMode="decimal" value={lvDesign} onChange={e => setLvDesign(e.target.value)} /></label>
            <label>Допуск СП 70, ±мм<input inputMode="decimal" value={lvAllowMm} onChange={e => setLvAllowMm(e.target.value)} /></label>
          </div>
        </>
      )}

      {sub === 'catalog' ? (
        <div style={{ marginTop: 10 }}>
          <div className="section-actions" style={{ marginBottom: 10 }}>
            {[
              { id: 'all', lbl: `Все нормы (${FIELD_MATERIAL_NORMS_CATALOG.length})` },
              { id: 'finishing', lbl: 'Отделка и стяжки' },
              { id: 'waterproofing', lbl: 'Гидроизоляция' },
              { id: 'steel-fire', lbl: 'Огнезащита МК и сварка' },
              { id: 'masonry', lbl: 'Кладка' },
              { id: 'concrete-rebar', lbl: 'Бетон и арматура' },
            ].map(item => (
              <button
                key={item.id}
                type="button"
                className={catFilter === item.id ? 'primary-button compact-button' : 'secondary-button compact-button'}
                onClick={() => setCatFilter(item.id as typeof catFilter)}
              >
                {item.lbl}
              </button>
            ))}
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Позиция / материал</th><th>Ед.</th><th>База</th><th>Норма расхода (справочно)</th><th>Примечание</th><th></th></tr></thead>
              <tbody>
                {FIELD_MATERIAL_NORMS_CATALOG.filter(x => catFilter === 'all' || x.category === catFilter).map(item => (
                  <tr key={item.id}>
                    <td><b>{item.name}</b></td>
                    <td>{item.unitMeasure}</td>
                    <td>{item.basis}</td>
                    <td>{item.normPerBasis}</td>
                    <td>{item.note}</td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button compact-button"
                        onClick={() => {
                          if (item.category === 'finishing') setSub('finishing-vor');
                          else if (item.category === 'waterproofing') setSub('waterproofing-vor');
                          else if (item.category === 'steel-fire') setSub('steel-fire-vor');
                          else if (item.category === 'masonry') setSub('masonry');
                          else setSub('concrete-mix');
                        }}
                      >
                        Рассчитать → ВОР
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="status-note" style={{ marginTop: 8 }}>
            Нормы носят ориентировочный характер для заказа на площадке; списание материалов ПТО ведётся по утверждённым ТТК, ГЭСН и сертификатам производителей.
          </div>
        </div>
      ) : !computed.ok ? (
        <div className="project-form-errors" style={{ marginTop: 14 }}><p>{computed.error}</p></div>
      ) : computed.kind !== 'catalog' && (
        <>
          {computed.kind === 'finishing-vor' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Чистая площадь работ</span><b>{fmt(computed.res.netAreaM2, 2)} м²</b><small>За вычетом проёмов</small></div>
              <div className="metric-card"><span>Сухая смесь / клей</span><b>{fmt(computed.res.dryMixOrAdhesiveKg, 1)} кг</b><small>~{computed.res.bags25KgCount} мешк. по 25 кг</small></div>
              <div className="metric-card"><span>Грунтовка (+5%)</span><b>{fmt(computed.res.primerKg, 1)} кг</b><small>По основанию</small></div>
              <div className="metric-card"><span>Сопутствующие материалы</span><b>{computed.res.vorItems.length} поз.</b><small>{computed.res.extraMaterialSummary}</small></div>
            </div>
          )}
          {computed.kind === 'waterproofing-vor' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Площадь ГИ</span><b>{fmt(computed.res.areaM2, 2)} м²</b><small>Поверхность покрытия</small></div>
              <div className="metric-card"><span>Основной материал ГИ</span><b>{fmt(computed.res.mainMaterialQty, 2)} {computed.res.mainMaterialUnit}</b><small>{computed.res.rolls10M2Count ? `~${computed.res.rolls10M2Count} рул. по 10 м²` : 'За 2 слоя с запасом'}</small></div>
              <div className="metric-card"><span>Праймер / грунт</span><b>{fmt(computed.res.primerKg, 1)} кг</b><small>Подготовка основания</small></div>
              <div className="metric-card"><span>Гидролента по швам</span><b>{fmt(computed.res.jointTapeM, 1)} м</b><small>Примыкания (+10%)</small></div>
            </div>
          )}
          {computed.kind === 'steel-fire-vor' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Приведённая толщина ПТМ</span><b>{fmt(computed.res.reducedThicknessMm, 2)} мм</b><small>Уд. площадь {fmt(computed.res.specificSurfaceM2PerTon, 1)} м²/т</small></div>
              <div className="metric-card"><span>Площадь окраски МК</span><b>{fmt(computed.res.paintAreaM2, 1)} м²</b><small>Масса МК: {stTons} т</small></div>
              <div className="metric-card"><span>Грунт АКЗ (ТСП {stDft} мкм)</span><b>{fmt(computed.res.primerOrderKg, 1)} кг</b><small>Теор. {fmt(computed.res.primerTheoreticalKgPerM2, 3)} кг/м² (+{stLossPct}%)</small></div>
              <div className="metric-card"><span>Огнезащита ({stFireRating})</span><b>{fmt(computed.res.firePaintOrderKg, 1)} кг</b><small>{fmt(computed.res.firePaintRateKgPerM2, 2)} кг/м² (по сертификату!)</small></div>
            </div>
          )}
          {computed.kind === 'masonry' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Объём кладки (чисто)</span><b>{fmt(computed.res.wallVolumeM3, 2)} м³</b><small>Площадь: {fmt(computed.res.netAreaM2, 1)} м²</small></div>
              <div className="metric-card"><span>Кирпич / блоки к заказу</span><b>{computed.res.unitsWithWasteCount} шт</b><small>Чисто: {computed.res.unitsNetCount} шт</small></div>
              <div className="metric-card"><span>Клей / раствор (+5%)</span><b>{computed.res.bags25KgCount} мешк.</b><small>{fmt(computed.res.mortarOrGlueKg, 0)} кг ({fmt(computed.res.mortarOrGlueM3, 2)} м³)</small></div>
              <div className="metric-card"><span>Кладочная сетка</span><b>{fmt(computed.res.meshAreaM2, 1)} м²</b><small>Оценка армирования швов</small></div>
            </div>
          )}
          {computed.kind === 'concrete-mix' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Цемент / Песок / Щебень</span><b>{fmt(computed.res.cementKg / 1000, 2)} т Ц</b><small>П={fmt(computed.res.sandKg / 1000, 1)}т · Щ={fmt(computed.res.gravelKg / 1000, 1)}т · В={fmt(computed.res.waterLiters, 0)}л</small></div>
              <div className="metric-card"><span>Противомороз. добавка ПМД</span><b>{fmt(computed.res.antiFreezeAdditiveKg, 1)} кг</b><small>{cmPmdPct}% от массы цемента</small></div>
              <div className="metric-card"><span>Вязальная проволока</span><b>{fmt(computed.res.bindingWireKg, 1)} кг</b><small>Для {cmRebarT} т арматуры</small></div>
              <div className="metric-card"><span>Фиксаторы защит. слоя</span><b>{computed.res.rebarChairsCount} шт</b><small>На {cmAreaM2} м²</small></div>
            </div>
          )}
          {computed.kind === 'pnsv' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Мощность / нагрузка КТПТО</span><b>{fmt(computed.res.totalPowerKW, 1)} кВт</b><small>{fmt(computed.res.ktptoLoadKVA, 1)} кВА ({computed.res.transformersNeeded} пост КТПТО-80)</small></div>
              <div className="metric-card"><span>Длина 1 петли ПНСВ</span><b>{fmt(computed.res.loopLengthM, 1)} м</b><small>Ток {fmt(computed.res.loopCurrentA, 1)} А · {fmt(computed.res.wireSpecificPowerWPerM, 1)} Вт/м</small></div>
              <div className="metric-card"><span>Число петель</span><b>{computed.res.loopsCount} шт</b><small>Мощность петли {fmt(computed.res.loopPowerW, 0)} Вт</small></div>
              <div className="metric-card"><span>Провод ПНСВ (+5%)</span><b>{fmt(computed.res.totalPnsvWireM, 0)} м</b><small>Бухты по ~1000 м: {(computed.res.totalPnsvWireM / 1000).toFixed(2)}</small></div>
            </div>
          )}
          {computed.kind === 'leveling' && (
            <div className="metric-grid" style={{ marginTop: 12 }}>
              <div className="metric-card"><span>Горизонт инструмента ГИ</span><b>{fmt(computed.res.instrumentHorizonM, 4)} м</b><small>Репер + задний отсчёт</small></div>
              <div className="metric-card"><span>Фактическая отметка</span><b>{fmt(computed.res.actualElevationM, 4)} м</b><small>Проект: {lvDesign} м</small></div>
              <div className="metric-card"><span>Отклонение Δh</span><b>{computed.res.deviationMm > 0 ? '+' : ''}{fmt(computed.res.deviationMm, 1)} мм</b><small>Допуск ±{lvAllowMm} мм</small></div>
              <div className="metric-card"><span>Контроль по СП 70</span><b>{computed.res.passesTolerance ? 'В ДОПУСКЕ' : 'ПРЕВЫШЕНИЕ'}</b><small>Сверьте с исполнительной схемой</small></div>
            </div>
          )}

          {activeVorItems.length > 0 && (
            <div className="thermal-search-box" style={{ marginTop: 12 }}>
              <div className="field-inline-head">
                <div>
                  <span className="kicker">СПЕЦИФИКАЦИЯ ДЛЯ ПЕРЕДАЧИ В ВОР / ПТО</span>
                  <h4 style={{ margin: '2px 0 0' }}>Позиции материалов и работ ({activeVorItems.length})</h4>
                </div>
                <button
                  type="button"
                  className="primary-button compact-button"
                  disabled={sendingVor || !projectId}
                  onClick={() => void sendVorItems(activeVorItems, `Нормы (${sub})`)}
                >
                  <Save size={14} /> {sendingVor ? 'Передача…' : 'Передать в ВОР / ПТО'}
                </button>
              </div>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="data-table">
                  <thead><tr><th>Код</th><th>Позиция ВОР / ресурс</th><th>Ед.</th><th>План / норма</th><th>Примечание</th></tr></thead>
                  <tbody>
                    {activeVorItems.map(item => (
                      <tr key={item.code}>
                        <td><code>{item.code}</code></td>
                        <td>{item.name}</td>
                        <td>{item.unitLabel}</td>
                        <td><b>{fmt(item.plannedQuantity, 2)}</b></td>
                        <td>{item.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {computed.res.warnings.length > 0 && (
            <div className="info-banner" style={{ marginTop: 10 }}>
              {computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}
            </div>
          )}
          <div className="section-actions" style={{ marginTop: 12 }}>
            <button className="secondary-button" onClick={() => void exportCalc('docx', false)}><FileText size={15} /> Word (.docx)</button>
            <button className="secondary-button" onClick={() => void exportCalc('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
            <button className="secondary-button" onClick={() => void exportCalc('docx', true)}><Send size={15} /> На ноутбук</button>
            <button className="primary-button" disabled={saving || !projectId} onClick={() => void saveCalc()}>
              <Save size={15} /> {saving ? 'Сохранение…' : 'Сохранить в «Расчёты»'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
