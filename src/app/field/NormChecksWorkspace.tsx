import { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, Save, Send, ShieldCheck } from 'lucide-react';
import type { ConcreteClassId } from '../../core/field/rebar';
import {
  checkFootingBearing,
  checkRcShearAndCracking,
  checkSlabPunchingShear,
  checkSteelColumnBuckling,
  type SteelBucklingCurve,
} from '../../core/structural/normChecks';
import { createFieldCalculationRecord } from '../../core/field/calculationSnapshot';
import { buildCalculationDocx, buildCalculationXlsx } from '../../core/calculations/calculationExport';
import { SP_EXAMPLES, type SpExampleId } from '../../core/calculations/spExamples';
import { SpExampleCard } from '../shared/SpExampleCard';
import { calculationRepository } from '../../infrastructure/database/calculationRepository';
import { deliverExportFile } from '../../infrastructure/export/ooxml';

type CheckKind = 'rc-shear-crack' | 'punching' | 'steel-buckling' | 'footing';

const parseNum = (raw: string) => Number(raw.trim().replace(/\s+/g, '').replace(',', '.'));
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toLocaleString('ru-RU', { maximumFractionDigits: d }) : '—');

export function NormChecksWorkspace({
  projectId,
  elementId,
  onNotify,
  onCalculationSaved,
}: {
  projectId: string;
  elementId?: string;
  onNotify: (message: string) => void;
  onCalculationSaved?: () => void;
}) {
  const [kind, setKind] = useState<CheckKind>('rc-shear-crack');
  const [saving, setSaving] = useState(false);
  const [appliedExampleId, setAppliedExampleId] = useState<SpExampleId | null>(null);

  // 1. RC shear & cracks
  const [qForce, setQForce] = useState('120');
  const [mSer, setMSer] = useState('85');
  const [rcW, setRcW] = useState('250');
  const [rcH, setRcH] = useState('500');
  const [rcCover, setRcCover] = useState('40');
  const [rcClass, setRcClass] = useState<ConcreteClassId>('B25');
  const [stirDia, setStirDia] = useState('8');
  const [stirLegs, setStirLegs] = useState('2');
  const [stirStep, setStirStep] = useState('150');
  const [mainAs, setMainAs] = useState('1256');
  const [mainDia, setMainDia] = useState('20');
  const [crackLim, setCrackLim] = useState('0.3');

  // 2. Slab punching
  const [pForce, setPForce] = useState('340');
  const [pMx, setPMx] = useState('25');
  const [pMy, setPMy] = useState('10');
  const [colA, setColA] = useState('400');
  const [colB, setColB] = useState('400');
  const [slabH, setSlabH] = useState('220');
  const [slabCover, setSlabCover] = useState('35');
  const [slabClass, setSlabClass] = useState<ConcreteClassId>('B25');

  // 3. Steel column buckling
  const [colN, setColN] = useState('850');
  const [colLef, setColLef] = useState('4.2');
  const [colAcm2, setColAcm2] = useState('79.6');
  const [colImin, setColImin] = useState('2920');
  const [colRy, setColRy] = useState('240');
  const [colCurve, setColCurve] = useState<SteelBucklingCurve>('b');

  // 4. Footing bearing
  const [footN, setFootN] = useState('650');
  const [footMx, setFootMx] = useState('45');
  const [footMy, setFootMy] = useState('15');
  const [footB, setFootB] = useState('2.0');
  const [footL, setFootL] = useState('2.2');
  const [footD, setFootD] = useState('1.5');
  const [soilR, setSoilR] = useState('220');

  const computed = useMemo(() => {
    try {
      if (kind === 'rc-shear-crack') {
        const res = checkRcShearAndCracking({
          shearForceKN: parseNum(qForce),
          serviceMomentKNM: parseNum(mSer),
          widthMm: parseNum(rcW),
          heightMm: parseNum(rcH),
          coverMm: parseNum(rcCover),
          concreteClass: rcClass,
          stirrupDiaMm: parseNum(stirDia),
          stirrupLegs: parseNum(stirLegs),
          stirrupSpacingMm: parseNum(stirStep),
          mainRebarAreaMm2: parseNum(mainAs),
          mainBarDiaMm: parseNum(mainDia),
          crackLimitMm: parseNum(crackLim),
        });
        return { ok: true as const, kind: 'rc-shear-crack' as const, res };
      }
      if (kind === 'punching') {
        const res = checkSlabPunchingShear({
          forceKN: parseNum(pForce),
          momentXKNM: parseNum(pMx),
          momentYKNM: parseNum(pMy),
          columnAMm: parseNum(colA),
          columnBMm: parseNum(colB),
          slabThicknessMm: parseNum(slabH),
          coverMm: parseNum(slabCover),
          concreteClass: slabClass,
        });
        return { ok: true as const, kind: 'punching' as const, res };
      }
      if (kind === 'steel-buckling') {
        const res = checkSteelColumnBuckling({
          axialForceKN: parseNum(colN),
          effectiveLengthM: parseNum(colLef),
          areaCm2: parseNum(colAcm2),
          inertiaMinCm4: parseNum(colImin),
          ryMPa: parseNum(colRy),
          curve: colCurve,
        });
        return { ok: true as const, kind: 'steel-buckling' as const, res };
      }
      const res = checkFootingBearing({
        verticalLoadKN: parseNum(footN),
        momentXKNM: parseNum(footMx),
        momentYKNM: parseNum(footMy),
        widthBM: parseNum(footB),
        lengthLM: parseNum(footL),
        depthM: parseNum(footD),
        soilResistanceKPa: parseNum(soilR),
      });
      return { ok: true as const, kind: 'footing' as const, res };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : 'Проверьте числовые параметры.' };
    }
  }, [
    kind, qForce, mSer, rcW, rcH, rcCover, rcClass, stirDia, stirLegs, stirStep, mainAs, mainDia, crackLim,
    pForce, pMx, pMy, colA, colB, slabH, slabCover, slabClass,
    colN, colLef, colAcm2, colImin, colRy, colCurve,
    footN, footMx, footMy, footB, footL, footD, soilR,
  ]);

  const normSpExample = kind === 'steel-buckling'
    ? SP_EXAMPLES['steel-column-buckling']
    : kind === 'footing'
      ? SP_EXAMPLES['footing-bearing']
      : null;

  const applyNormSpExample = (exampleId: SpExampleId) => {
    const example = SP_EXAMPLES[exampleId];
    const i = example.inputs;
    const s = (key: string) => String(i[key] ?? '');
    if (exampleId === 'steel-column-buckling') {
      setKind('steel-buckling');
      setColN(s('N'));
      setColLef(s('lef'));
      setColAcm2(s('A'));
      setColImin(s('Imin'));
      setColRy(s('Ry'));
      setColCurve(s('curve') as SteelBucklingCurve);
    } else if (exampleId === 'footing-bearing') {
      setKind('footing');
      setFootN(s('N'));
      setFootMx(s('Mx'));
      setFootMy(s('My'));
      setFootB(s('B'));
      setFootL(s('L'));
      setFootD(s('D'));
      setSoilR(s('R'));
    }
    setAppliedExampleId(exampleId);
    onNotify('Пример из СП подставлен — поля заполнены, сравните расчёт с эталоном.');
  };

  const buildRecord = async (projId: string) => {
    if (!computed.ok) return null;
    let title = 'Проверка СП';
    let inputs: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string }> = [];
    let results: Array<{ key: string; label: string; value: number | string | boolean; unitId?: string; precision?: number }> = [];
    let steps: Array<{ stepTitle: string; formula: string; substitution?: string; result: string; clauseRef?: string }> = [];
    const warnings = computed.res.warnings;

    if (computed.kind === 'rc-shear-crack') {
      title = `СП 63 Срез и трещины ЖБ ${rcW}×${rcH} (${rcClass})`;
      inputs = [
        { key: 'Q', label: 'Поперечная сила Q', value: parseNum(qForce), unitId: 'kN' },
        { key: 'Mser', label: 'Нормативный момент Mser', value: parseNum(mSer), unitId: 'kN_m' },
        { key: 'stirrup', label: 'Хомуты', value: `${stirLegs}×Ø${stirDia} шаг ${stirStep} мм` },
      ];
      results = [
        { key: 'Qult', label: 'Несущая способность на срез', value: computed.res.totalShearCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'acrc', label: 'Ширина раскрытия трещин', value: computed.res.crackWidthMm, unitId: 'mm', precision: 3 },
        { key: 'passes', label: 'Условия Q и трещин выполнены', value: computed.res.shearPasses && computed.res.crackPasses },
      ];
      steps = [
        {
          stepTitle: 'Проверка сжатой бетонной полосы',
          formula: 'Q_max = 0.3 · Rb · b · h0',
          substitution: `b=${rcW} мм, h0=${computed.res.effectiveDepthMm} мм, класс ${rcClass}`,
          result: `${fmt(computed.res.maxConcreteStrutKN, 1)} кН`,
          clauseRef: 'СП 63.13330 п. 8.1.32',
        },
        {
          stepTitle: 'Несущая способность по наклонному сечению',
          formula: 'Q_ult = min(Q_max; Q_b + Q_sw)',
          substitution: `Q_b=${fmt(computed.res.concreteCapacityKN, 1)} + Q_sw=${fmt(computed.res.stirrupCapacityKN, 1)} кН`,
          result: `${fmt(computed.res.totalShearCapacityKN, 1)} кН`,
          clauseRef: 'СП 63.13330 п. 8.1.33',
        },
        {
          stepTitle: 'Ширина раскрытия нормальных трещин',
          formula: 'a_crc = φ1 · φ2 · φ3 · ψs · (σs / Es) · ls',
          substitution: `M_ser=${mSer} кН·м, M_crc=${fmt(computed.res.crackingMomentKNM, 1)} кН·м`,
          result: `${fmt(computed.res.crackWidthMm, 3)} мм`,
          clauseRef: 'СП 63.13330 п. 8.2.15',
        },
      ];
    } else if (computed.kind === 'punching') {
      title = `СП 63 Продавливание плиты h=${slabH} мм (${slabClass})`;
      inputs = [
        { key: 'F', label: 'Сила F', value: parseNum(pForce), unitId: 'kN' },
        { key: 'col', label: 'Колонна', value: `${colA}×${colB} мм` },
      ];
      results = [
        { key: 'Fbult', label: 'Несущая способность бетона Fb,ult', value: computed.res.concreteCapacityKN, unitId: 'kN', precision: 1 },
        { key: 'util', label: 'Коэффициент использования', value: computed.res.totalUtilization, precision: 3 },
        { key: 'passes', label: 'Продавливание обеспечено (без каркасов)', value: computed.res.passes },
      ];
      steps = [
        {
          stepTitle: 'Периметр расчётного контура',
          formula: 'u = 2 · ((a + h0) + (b + h0))',
          substitution: `a=${colA}, b=${colB}, h0=${computed.res.effectiveDepthMm} мм`,
          result: `${fmt(computed.res.perimeterMm, 0)} мм`,
          clauseRef: 'СП 63.13330 п. 8.1.46',
        },
        {
          stepTitle: 'Несущая способность бетона без поперечной арматуры',
          formula: 'F_b,ult = Rbt · u · h0',
          result: `${fmt(computed.res.concreteCapacityKN, 1)} кН`,
          clauseRef: 'СП 63.13330 п. 8.1.46',
        },
        {
          stepTitle: 'Суммарный коэффициент с учётом моментов',
          formula: 'K = F/F_b,ult + min(0.5·(Mx/Wx + My/Wy)/F_b,ult; 0.5·F/F_b,ult)',
          result: `${(computed.res.totalUtilization * 100).toFixed(1)}%`,
          clauseRef: 'СП 63.13330 п. 8.1.48',
        },
      ];
    } else if (computed.kind === 'steel-buckling') {
      title = `СП 16 Устойчивость стойки lef=${colLef} м`;
      inputs = [
        { key: 'N', label: 'Сжимающая сила N', value: parseNum(colN), unitId: 'kN' },
        { key: 'lef', label: 'Расчётная длина', value: parseNum(colLef), unitId: 'm' },
        { key: 'A', label: 'Площадь A (см²)', value: parseNum(colAcm2) },
      ];
      results = [
        { key: 'lambda', label: 'Гибкость λ', value: computed.res.slenderness, precision: 1 },
        { key: 'phi', label: 'Коэффициент устойчивости φ', value: computed.res.phi, precision: 3 },
        { key: 'util', label: 'Использование N/(φ·A·Ry)', value: computed.res.utilization, precision: 3 },
        { key: 'passes', label: 'Устойчивость обеспечена', value: computed.res.passes },
      ];
      steps = [
        {
          stepTitle: 'Расчётная и условная гибкость',
          formula: 'λ = lef / imin;  λ̄ = λ · √(Ry / E)',
          substitution: `imin=√(${colImin}/${colAcm2}) см, lef=${colLef} м`,
          result: `λ=${fmt(computed.res.slenderness, 1)}, λ̄=${fmt(computed.res.reducedSlenderness, 2)}`,
          clauseRef: 'СП 16.13330 п. 7.1.3',
        },
        {
          stepTitle: 'Коэффициент продольного изгиба φ',
          formula: 'φ = 0.5 · (δ − √(δ² − 39.48·λ̄²)) / λ̄²',
          substitution: `Кривая устойчивости «${colCurve}»`,
          result: `φ = ${fmt(computed.res.phi, 3)}`,
          clauseRef: 'СП 16.13330 табл. 7',
        },
        {
          stepTitle: 'Проверка устойчивости',
          formula: 'K = N / (φ · A · Ry · γc)',
          result: `${(computed.res.utilization * 100).toFixed(1)}%`,
          clauseRef: 'СП 16.13330 п. 7.1.3',
        },
      ];
    } else {
      title = `СП 22 Подошва фундамента ${footB}×${footL} м`;
      inputs = [
        { key: 'N', label: 'Вертикальная нагрузка N', value: parseNum(footN), unitId: 'kN' },
        { key: 'R', label: 'Расчётное сопротивление R', value: parseNum(soilR), unitId: 'kPa' },
      ];
      results = [
        { key: 'pAvg', label: 'Среднее давление p_avg', value: computed.res.pAvgKPa, unitId: 'kPa', precision: 1 },
        { key: 'pMax', label: 'Краевое давление p_max', value: computed.res.pMaxKPa, unitId: 'kPa', precision: 1 },
        { key: 'pMin', label: 'Мин. давление p_min', value: computed.res.pMinKPa, unitId: 'kPa', precision: 1 },
        { key: 'passes', label: 'Давление в норме без отрыва', value: computed.res.passes },
      ];
      steps = [
        {
          stepTitle: 'Суммарная нагрузка с весом фундамента и грунта',
          formula: 'N_tot = N + γ_cp · B · L · d',
          substitution: `B=${footB} м, L=${footL} м, d=${footD} м, γ_cp=20 кН/м³`,
          result: `${fmt(computed.res.totalLoadWithBackfillKN, 1)} кН`,
          clauseRef: 'СП 22.13330 п. 5.6',
        },
        {
          stepTitle: 'Среднее и краевое давления под подошвой',
          formula: 'p_avg = N_tot / A;  p_max,min = p_avg ± (|Mx|/Wx + |My|/Wy)',
          result: `avg=${fmt(computed.res.pAvgKPa, 1)}, max=${fmt(computed.res.pMaxKPa, 1)}, min=${fmt(computed.res.pMinKPa, 1)} кПа`,
          clauseRef: 'СП 22.13330 п. 5.6.27',
        },
      ];
    }

    return createFieldCalculationRecord({
      projectId: projId,
      elementId: elementId || null,
      moduleId: `norm-${kind}`,
      title,
      inputs,
      results,
      steps,
      warnings,
      workspace: 'constructor',
    });
  };

  const saveSnapshot = async () => {
    if (!projectId) { onNotify('Для сохранения снимка сначала создайте проект.'); return; }
    if (!computed.ok) return;
    setSaving(true);
    try {
      const rec = await buildRecord(projectId);
      if (!rec) return;
      await calculationRepository.save(rec.task, rec.revision);
      onCalculationSaved?.();
      onNotify('Результат конструктивной проверки сохранён в «Расчёты».');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Не удалось сохранить проверку.');
    } finally { setSaving(false); }
  };

  const exportNorm = async (format: 'docx' | 'xlsx', share: boolean) => {
    const rec = await buildRecord(projectId || 'standalone');
    if (!rec) return;
    const blob = format === 'docx'
      ? buildCalculationDocx(rec.task, 'Проверка СП', [rec.revision])
      : buildCalculationXlsx(rec.task, 'Проверка СП', [rec.revision]);
    const fileName = `norm-${kind}.${format}`;
    const outcome = await deliverExportFile(blob, fileName, share, rec.task.title);
    if (outcome === 'shared') onNotify(`Файл ${fileName} отправлен.`);
    else if (outcome === 'downloaded') onNotify(`Файл ${fileName} скачан.`);
  };

  return (
    <section className="surface-card settings-section">
      <div className="card-title">
        <div>
          <span className="kicker">КОНСТРУКТИВНЫЕ ПРОВЕРКИ СП 63 / СП 16 / СП 22</span>
          <h3>Срез, трещины, продавливание, устойчивость и фундамент</h3>
        </div>
        <ShieldCheck size={19} />
      </div>

      <div className="field-tab-bar" style={{ marginTop: 10 }}>
        <button className={`field-tab-btn ${kind === 'rc-shear-crack' ? 'active' : ''}`} onClick={() => { setKind('rc-shear-crack'); setAppliedExampleId(null); }}>СП 63 · Срез и трещины</button>
        <button className={`field-tab-btn ${kind === 'punching' ? 'active' : ''}`} onClick={() => { setKind('punching'); setAppliedExampleId(null); }}>СП 63 · Продавливание</button>
        <button className={`field-tab-btn ${kind === 'steel-buckling' ? 'active' : ''}`} onClick={() => { setKind('steel-buckling'); setAppliedExampleId(null); }}>СП 16 · Стойка</button>
        <button className={`field-tab-btn ${kind === 'footing' ? 'active' : ''}`} onClick={() => { setKind('footing'); setAppliedExampleId(null); }}>СП 22 · Фундамент</button>
      </div>

      {normSpExample && (
        <SpExampleCard
          example={normSpExample}
          onApply={() => applyNormSpExample(normSpExample.id)}
          applied={appliedExampleId === normSpExample.id}
          actualValues={computed.ok && computed.kind === 'steel-buckling'
            ? { slenderness: computed.res.slenderness }
            : computed.ok && computed.kind === 'footing'
              ? { pAvg: computed.res.pAvgKPa, pMax: computed.res.pMaxKPa }
              : {}}
        />
      )}

      {kind === 'rc-shear-crack' && (
        <div className="form-grid">
          <label>Поперечная сила Q, кН<input inputMode="decimal" value={qForce} onChange={e => setQForce(e.target.value)} /></label>
          <label>Нормат. момент Mser, кН·м<input inputMode="decimal" value={mSer} onChange={e => setMSer(e.target.value)} /></label>
          <label>Ширина b, мм<input inputMode="numeric" value={rcW} onChange={e => setRcW(e.target.value)} /></label>
          <label>Высота h, мм<input inputMode="numeric" value={rcH} onChange={e => setRcH(e.target.value)} /></label>
          <label>Привязка ц.т. арматуры a, мм<input inputMode="numeric" value={rcCover} onChange={e => setRcCover(e.target.value)} /></label>
          <label>Класс бетона<select value={rcClass} onChange={e => setRcClass(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>Диаметр хомутов, мм<input inputMode="numeric" value={stirDia} onChange={e => setStirDia(e.target.value)} /></label>
          <label>Число срезов (ветвей)<input inputMode="numeric" value={stirLegs} onChange={e => setStirLegs(e.target.value)} /></label>
          <label>Шаг хомутов sw, мм<input inputMode="numeric" value={stirStep} onChange={e => setStirStep(e.target.value)} /></label>
          <label>Площадь нижней арматуры As, мм²<input inputMode="decimal" value={mainAs} onChange={e => setMainAs(e.target.value)} /></label>
          <label>Диаметр продольных стержней, мм<input inputMode="numeric" value={mainDia} onChange={e => setMainDia(e.target.value)} /></label>
          <label>Допуск трещин [acrc], мм<input inputMode="decimal" value={crackLim} onChange={e => setCrackLim(e.target.value)} /></label>
        </div>
      )}

      {kind === 'punching' && (
        <div className="form-grid">
          <label>Сосредоточенная сила F, кН<input inputMode="decimal" value={pForce} onChange={e => setPForce(e.target.value)} /></label>
          <label>Класс бетона плиты<select value={slabClass} onChange={e => setSlabClass(e.target.value as ConcreteClassId)}>{(['B15', 'B20', 'B25', 'B30', 'B35', 'B40'] as ConcreteClassId[]).map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>Момент Mx, кН·м<input inputMode="decimal" value={pMx} onChange={e => setPMx(e.target.value)} /></label>
          <label>Момент My, кН·м<input inputMode="decimal" value={pMy} onChange={e => setPMy(e.target.value)} /></label>
          <label>Колонна a, мм<input inputMode="numeric" value={colA} onChange={e => setColA(e.target.value)} /></label>
          <label>Колонна b, мм<input inputMode="numeric" value={colB} onChange={e => setColB(e.target.value)} /></label>
          <label>Толщина плиты h, мм<input inputMode="numeric" value={slabH} onChange={e => setSlabH(e.target.value)} /></label>
          <label>Рабочая привязка a, мм<input inputMode="numeric" value={slabCover} onChange={e => setSlabCover(e.target.value)} /></label>
        </div>
      )}

      {kind === 'steel-buckling' && (
        <div className="form-grid">
          <label>Сжимающая сила N, кН<input inputMode="decimal" value={colN} onChange={e => setColN(e.target.value)} /></label>
          <label>Расчётная длина lef, м<input inputMode="decimal" value={colLef} onChange={e => setColLef(e.target.value)} /></label>
          <label>Площадь сечения A, см²<input inputMode="decimal" value={colAcm2} onChange={e => setColAcm2(e.target.value)} /></label>
          <label>Мин. момент инерции Imin, см⁴<input inputMode="decimal" value={colImin} onChange={e => setColImin(e.target.value)} /></label>
          <label>Расч. сопротивление Ry, МПа<input inputMode="decimal" value={colRy} onChange={e => setColRy(e.target.value)} /></label>
          <label>Кривая устойчивости (СП 16)<select value={colCurve} onChange={e => setColCurve(e.target.value as SteelBucklingCurve)}><option value="a">Тип a (замкнутые / толстостенные)</option><option value="b">Тип b (прокатные двутавры, стандарт)</option><option value="c">Тип c (составные / швеллеры)</option></select></label>
        </div>
      )}

      {kind === 'footing' && (
        <div className="form-grid">
          <label>Вертикальная нагрузка N, кН<input inputMode="decimal" value={footN} onChange={e => setFootN(e.target.value)} /></label>
          <label>Расчётное сопр. грунта R, кПа<input inputMode="decimal" value={soilR} onChange={e => setSoilR(e.target.value)} /></label>
          <label>Момент Mx, кН·м<input inputMode="decimal" value={footMx} onChange={e => setFootMx(e.target.value)} /></label>
          <label>Момент My, кН·м<input inputMode="decimal" value={footMy} onChange={e => setFootMy(e.target.value)} /></label>
          <label>Ширина подошвы B, м<input inputMode="decimal" value={footB} onChange={e => setFootB(e.target.value)} /></label>
          <label>Длина подошвы L, м<input inputMode="decimal" value={footL} onChange={e => setFootL(e.target.value)} /></label>
          <label className="form-wide">Глубина заложения d, м<input inputMode="decimal" value={footD} onChange={e => setFootD(e.target.value)} /></label>
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        {!computed.ok ? (
          <div className="project-form-errors"><p>{computed.error}</p></div>
        ) : (
          <>
            {computed.kind === 'rc-shear-crack' && (
              <div className="metric-grid">
                <div className="metric-card"><span>Несущ. способность Qult</span><b>{fmt(computed.res.totalShearCapacityKN, 1)} кН</b><small>Бетон: {fmt(computed.res.concreteCapacityKN, 1)} + хомуты: {fmt(computed.res.stirrupCapacityKN, 1)} кН</small></div>
                <div className="metric-card"><span>Проверка среза</span><b>{computed.res.shearPasses ? 'ПРОХОДИТ' : 'ПЕРЕГРУЗ'}</b><small>Предел полосы: {fmt(computed.res.maxConcreteStrutKN, 1)} кН</small></div>
                <div className="metric-card"><span>Ширина трещин acrc</span><b>{fmt(computed.res.crackWidthMm, 3)} мм</b><small>Mcrc = {fmt(computed.res.crackingMomentKNM, 1)} кН·м · [{computed.res.crackLimitMm} мм]</small></div>
                <div className="metric-card"><span>Трещиностойкость</span><b>{computed.res.crackPasses ? 'В ДОПУСКЕ' : 'ПРЕВЫШЕНИЕ'}</b><small>qsw = {fmt(computed.res.qswFactKNPerM, 1)} кН/м</small></div>
              </div>
            )}
            {computed.kind === 'punching' && (
              <div className="metric-grid">
                <div className="metric-card"><span>Контур u / h0</span><b>{fmt(computed.res.perimeterMm, 0)} / {fmt(computed.res.effectiveDepthMm, 0)} мм</b><small>Периметр 0.5h0</small></div>
                <div className="metric-card"><span>Бетон Fb,ult</span><b>{fmt(computed.res.concreteCapacityKN, 1)} кН</b><small>Без поперечной арматуры</small></div>
                <div className="metric-card"><span>Коэф. использования</span><b>{(computed.res.totalUtilization * 100).toFixed(1)}%</b><small>Сила: {(computed.res.loadRatio * 100).toFixed(1)}% + M: {(computed.res.momentAmplificationRatio * 100).toFixed(1)}%</small></div>
                <div className="metric-card"><span>Вердикт</span><b>{computed.res.passes ? 'ПРОХОДИТ' : 'НУЖНЫ ШПИЛЬКИ'}</b><small>≤ 100%</small></div>
              </div>
            )}
            {computed.kind === 'steel-buckling' && (
              <div className="metric-grid">
                <div className="metric-card"><span>Гибкость λ / φ</span><b>{fmt(computed.res.slenderness, 1)} / {fmt(computed.res.phi, 3)}</b><small>Условная: {fmt(computed.res.reducedSlenderness, 2)}</small></div>
                <div className="metric-card"><span>Напряжение σ / φRy</span><b>{fmt(computed.res.actualStressMPa, 1)} / {fmt(computed.res.criticalStressMPa, 1)} МПа</b><small>Осевое сжатие</small></div>
                <div className="metric-card"><span>Использование</span><b>{(computed.res.utilization * 100).toFixed(1)}%</b><small>{computed.res.passes ? 'Устойчивость обеспечена' : 'Превышение!'}</small></div>
              </div>
            )}
            {computed.kind === 'footing' && (
              <div className="metric-grid">
                <div className="metric-card"><span>Среднее давление p_avg</span><b>{fmt(computed.res.pAvgKPa, 1)} кПа</b><small>Предел R = {soilR} кПа</small></div>
                <div className="metric-card"><span>Краевые p_max / p_min</span><b>{fmt(computed.res.pMaxKPa, 1)} / {fmt(computed.res.pMinKPa, 1)} кПа</b><small>Предел 1.2R = {fmt(computed.res.edgeLimitKPa, 1)} кПа</small></div>
                <div className="metric-card"><span>Итог по подошве</span><b>{computed.res.passes ? 'ПРОХОДИТ' : computed.res.upliftDetected ? 'ОТРЫВ ПОДОШВЫ' : 'ПЕРЕГРУЗ'}</b><small>Площадь: {fmt(computed.res.areaM2, 2)} м²</small></div>
              </div>
            )}

            <div className="section-actions" style={{ marginTop: 12 }}>
              <button className="secondary-button" onClick={() => void exportNorm('docx', false)}><FileText size={15} /> Word (.docx)</button>
              <button className="secondary-button" onClick={() => void exportNorm('xlsx', false)}><FileSpreadsheet size={15} /> Excel (.xlsx)</button>
              <button className="secondary-button" onClick={() => void exportNorm('docx', true)}><Send size={15} /> На ноутбук</button>
              <button className="primary-button" disabled={saving || !projectId} onClick={() => void saveSnapshot()}>
                <Save size={16} /> {saving ? 'Сохранение…' : 'Сохранить проверку в «Расчёты»'}
              </button>
            </div>
            {computed.res.warnings.length > 0 && (
              <div className="info-banner">{computed.res.warnings.map((w, i) => <div key={i}>• {w}</div>)}</div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
