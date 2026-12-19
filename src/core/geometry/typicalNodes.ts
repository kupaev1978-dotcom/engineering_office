import type { WorkUnitLabel } from '../pto/model';

/** Типовые узлы и примыкания библиотеки «Геометрия PRO». */
export type TypicalNodeKind = 'slab-on-wall' | 'roof-parapet' | 'steel-bolt-joint' | 'column-formwork';

export const TYPICAL_NODE_TITLES: Record<TypicalNodeKind, string> = {
  'slab-on-wall': 'Опирание плиты перекрытия на стену',
  'roof-parapet': 'Примыкание плоской кровли к парапету',
  'steel-bolt-joint': 'Узел КМ: болтовое соединение',
  'column-formwork': 'Опалубка монолитной колонны',
};

export interface TypicalNodeSpecItem {
  code: string;
  name: string;
  unitLabel: WorkUnitLabel;
  quantity: number;
  note: string;
}

export interface TypicalNodeStep {
  title: string;
  formula: string;
  substitution: string;
  result: string;
}

export interface TypicalNodeResult {
  kind: TypicalNodeKind;
  title: string;
  summary: string;
  spec: TypicalNodeSpecItem[];
  notes: string[];
  steps: TypicalNodeStep[];
}

function positive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${label}: значение должно быть больше нуля.`);
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** Опирание плиты перекрытия на стену: постель, гидроизоляция, торец плиты. */
export function computeSlabOnWallNode(args: {
  slabThicknessMm: number;
  bearingDepthMm: number;
  wallThicknessMm: number;
  lengthM: number;
}): TypicalNodeResult {
  positive(args.slabThicknessMm, 'Толщина плиты');
  positive(args.bearingDepthMm, 'Глубина опирания');
  positive(args.wallThicknessMm, 'Толщина стены');
  positive(args.lengthM, 'Длина участка');

  const bearingAreaM2 = args.lengthM * (args.bearingDepthMm / 1000);
  const mortarM3 = bearingAreaM2 * 0.02;
  const slabEndAreaM2 = args.lengthM * (args.slabThicknessMm / 1000);

  return {
    kind: 'slab-on-wall',
    title: TYPICAL_NODE_TITLES['slab-on-wall'],
    summary: `Опирание ${args.bearingDepthMm} мм на стену ${args.wallThicknessMm} мм · плита ${args.slabThicknessMm} мм · участок ${args.lengthM} м`,
    spec: [
      {
        code: 'УЗЛ-01',
        name: 'Цементно-песчаный раствор М100 (постель 20 мм) по опиранию плиты',
        unitLabel: 'м³',
        quantity: r3(mortarM3),
        note: `Площадь опирания ${r2(bearingAreaM2)} м²`,
      },
      {
        code: 'УЗЛ-02',
        name: 'Рулонная гидроизоляция (прокладка между плитой и стеной)',
        unitLabel: 'м²',
        quantity: r2(bearingAreaM2),
        note: 'Полоса по площади опирания',
      },
      {
        code: 'УЗЛ-03',
        name: 'Утепление торца плиты перекрытия',
        unitLabel: 'м²',
        quantity: r2(slabEndAreaM2),
        note: `Торец плиты высотой ${args.slabThicknessMm} мм по длине ${args.lengthM} м`,
      },
    ],
    notes: [
      'Глубину опирания плиты уточните по рабочему проекту (обычно не менее 100 мм на кирпичных стенах и не менее 70 мм на бетонных опорах).',
      'Расчёт даёт объёмы материалов узла; несущая способность опорной зоны проверяется отдельно.',
    ],
    steps: [
      {
        title: 'Площадь опирания плиты',
        formula: 'S = L · a',
        substitution: `S = ${args.lengthM} · ${args.bearingDepthMm}/1000 = ${r2(bearingAreaM2)} м²`,
        result: `${r2(bearingAreaM2)} м²`,
      },
      {
        title: 'Растворная постель 20 мм',
        formula: 'V = S · 0,02',
        substitution: `V = ${r2(bearingAreaM2)} · 0,02 = ${r3(mortarM3)} м³`,
        result: `${r3(mortarM3)} м³`,
      },
      {
        title: 'Площадь торца плиты под утепление',
        formula: 'S_тор = L · h_п',
        substitution: `S_тор = ${args.lengthM} · ${args.slabThicknessMm}/1000 = ${r2(slabEndAreaM2)} м²`,
        result: `${r2(slabEndAreaM2)} м²`,
      },
    ],
  };
}

/** Примыкание плоской кровли к парапету: мембрана, планка, герметик, утеплитель. */
export function computeRoofParapetNode(args: {
  upstandHeightMm: number;
  runLengthM: number;
  insulationThicknessMm: number;
}): TypicalNodeResult {
  positive(args.upstandHeightMm, 'Высота заведения на парапет');
  positive(args.runLengthM, 'Длина примыкания');
  positive(args.insulationThicknessMm, 'Толщина утеплителя');

  const apronM = 0.25;
  const membraneAreaM2 = args.runLengthM * (args.upstandHeightMm / 1000 + apronM);
  const insulationM3 = args.runLengthM * 1.0 * (args.insulationThicknessMm / 1000);

  return {
    kind: 'roof-parapet',
    title: TYPICAL_NODE_TITLES['roof-parapet'],
    summary: `Заведение ${args.upstandHeightMm} мм · полоса усиления 250 мм · участок ${args.runLengthM} м · утеплитель ${args.insulationThicknessMm} мм`,
    spec: [
      {
        code: 'УЗЛ-04',
        name: 'Гидроизоляционная мембрана (завод на парапет + полоса 250 мм)',
        unitLabel: 'м²',
        quantity: r2(membraneAreaM2),
        note: `Вертикально ${args.upstandHeightMm} мм + 250 мм по горизонтали`,
      },
      {
        code: 'УЗЛ-05',
        name: 'Прижимная планка (рейка) с крепежом',
        unitLabel: 'м',
        quantity: r2(args.runLengthM),
        note: 'Крепёж по решению проекта',
      },
      {
        code: 'УЗЛ-06',
        name: 'Герметик шва примыкания',
        unitLabel: 'м',
        quantity: r2(args.runLengthM),
        note: 'Шов по кромке планки',
      },
      {
        code: 'УЗЛ-07',
        name: 'Утеплитель примыкания (полоса усиления шириной 1 м)',
        unitLabel: 'м³',
        quantity: r3(insulationM3),
        note: `Толщина ${args.insulationThicknessMm} мм`,
      },
    ],
    notes: [
      'Высоту заведения гидроизоляции на парапет принимайте по проекту кровли (обычно не менее 300 мм от поверхности покрытия).',
      'Вокруг воронок и на углах примыкания предусмотрите дополнительный слой мембраны — он в объём не включён.',
    ],
    steps: [
      {
        title: 'Площадь мембраны на примыкание',
        formula: 'S = L · (H_парап / 1000 + 0,25)',
        substitution: `S = ${args.runLengthM} · (${args.upstandHeightMm}/1000 + 0,25) = ${r2(membraneAreaM2)} м²`,
        result: `${r2(membraneAreaM2)} м²`,
      },
      {
        title: 'Утеплитель полосы усиления',
        formula: 'V = L · 1,0 · t',
        substitution: `V = ${args.runLengthM} · 1,0 · ${args.insulationThicknessMm}/1000 = ${r3(insulationM3)} м³`,
        result: `${r3(insulationM3)} м³`,
      },
    ],
  };
}

/** Узел КМ: болтовое соединение — крепёж и пластина. */
export function computeSteelBoltJointNode(args: {
  boltDiameterMm: number;
  boltCount: number;
  plateThicknessMm: number;
  plateWidthMm: number;
  plateLengthMm: number;
}): TypicalNodeResult {
  positive(args.boltDiameterMm, 'Диаметр болта');
  positive(args.boltCount, 'Количество болтов');
  positive(args.plateThicknessMm, 'Толщина пластины');
  positive(args.plateWidthMm, 'Ширина пластины');
  positive(args.plateLengthMm, 'Длина пластины');

  const minPitchMm = 2.5 * args.boltDiameterMm;
  const minEdgeMm = 1.5 * args.boltDiameterMm;
  const plateMassKg = (args.plateThicknessMm / 1000) * (args.plateWidthMm / 1000) * (args.plateLengthMm / 1000) * 7850;
  const count = Math.round(args.boltCount);
  const d = args.boltDiameterMm;

  return {
    kind: 'steel-bolt-joint',
    title: TYPICAL_NODE_TITLES['steel-bolt-joint'],
    summary: `${count} болт. М${d} · пластина ${args.plateThicknessMm}×${args.plateWidthMm}×${args.plateLengthMm} мм`,
    spec: [
      { code: 'УЗЛ-08', name: `Болт М${d} высокопрочный`, unitLabel: 'шт', quantity: count, note: 'По классу прочности проекта' },
      { code: 'УЗЛ-09', name: `Гайка М${d}`, unitLabel: 'шт', quantity: count, note: 'Комплект с болтом' },
      { code: 'УЗЛ-10', name: `Шайба М${d}`, unitLabel: 'шт', quantity: count * 2, note: 'Две шайбы на болт' },
      {
        code: 'УЗЛ-11',
        name: `Пластина (накладка) ${args.plateThicknessMm}×${args.plateWidthMm}×${args.plateLengthMm} мм`,
        unitLabel: 'кг',
        quantity: r2(plateMassKg),
        note: 'Масса по плотности стали 7850 кг/м³',
      },
    ],
    notes: [
      `Минимальный шаг болтов 2,5·d = ${r2(minPitchMm)} мм, минимальное расстояние до края 1,5·d = ${r2(minEdgeMm)} мм — проверьте расстановку по СП 16.13330.`,
      'Несущую способность соединения проверяйте отдельно (срез, смятие, растяжение).',
    ],
    steps: [
      {
        title: 'Минимальный шаг болтов',
        formula: 'a_min = 2,5 · d',
        substitution: `a_min = 2,5 · ${d} = ${r2(minPitchMm)} мм`,
        result: `${r2(minPitchMm)} мм`,
      },
      {
        title: 'Минимальное расстояние до края',
        formula: 'b_min = 1,5 · d',
        substitution: `b_min = 1,5 · ${d} = ${r2(minEdgeMm)} мм`,
        result: `${r2(minEdgeMm)} мм`,
      },
      {
        title: 'Масса пластины',
        formula: 'm = t · b · l · 7850',
        substitution: `m = ${args.plateThicknessMm}/1000 · ${args.plateWidthMm}/1000 · ${args.plateLengthMm}/1000 · 7850 = ${r2(plateMassKg)} кг`,
        result: `${r2(plateMassKg)} кг`,
      },
    ],
  };
}

/** Опалубка монолитной колонны: площадь щитов, бетон, хомуты. */
export function computeColumnFormworkNode(args: {
  sectionAMm: number;
  sectionBMm: number;
  columnHeightM: number;
  clampStepMm: number;
}): TypicalNodeResult {
  positive(args.sectionAMm, 'Сечение a');
  positive(args.sectionBMm, 'Сечение b');
  positive(args.columnHeightM, 'Высота колонны');
  positive(args.clampStepMm, 'Шаг хомутов');

  const perimeterM = 2 * ((args.sectionAMm + args.sectionBMm) / 1000);
  const formworkAreaM2 = perimeterM * args.columnHeightM;
  const concreteM3 = (args.sectionAMm / 1000) * (args.sectionBMm / 1000) * args.columnHeightM;
  const clampCount = Math.floor((args.columnHeightM * 1000) / args.clampStepMm) + 1;

  return {
    kind: 'column-formwork',
    title: TYPICAL_NODE_TITLES['column-formwork'],
    summary: `Колонна ${args.sectionAMm}×${args.sectionBMm} мм · H=${args.columnHeightM} м · хомуты через ${args.clampStepMm} мм`,
    spec: [
      {
        code: 'УЗЛ-12',
        name: 'Опалубка колонны (щиты)',
        unitLabel: 'м²',
        quantity: r2(formworkAreaM2),
        note: `Периметр ${r2(perimeterM)} м × высота ${args.columnHeightM} м`,
      },
      {
        code: 'УЗЛ-13',
        name: 'Бетон колонны',
        unitLabel: 'м³',
        quantity: r3(concreteM3),
        note: `Сечение ${args.sectionAMm}×${args.sectionBMm} мм`,
      },
      {
        code: 'УЗЛ-14',
        name: 'Хомут (стяжка) опалубки',
        unitLabel: 'шт',
        quantity: clampCount,
        note: `Шаг ${args.clampStepMm} мм`,
      },
    ],
    notes: [
      'Шаг хомутов уточните по давлению бетонной смеси и расчёту опалубки (для колонн малого сечения шаг обычно 400–600 мм).',
      'Площадь щитов дана без запаса на нахлёсты; запас на монтаж и подгонку — 5–10 %.',
    ],
    steps: [
      {
        title: 'Периметр сечения колонны',
        formula: 'P = 2 · (a + b)',
        substitution: `P = 2 · (${args.sectionAMm} + ${args.sectionBMm})/1000 = ${r2(perimeterM)} м`,
        result: `${r2(perimeterM)} м`,
      },
      {
        title: 'Площадь опалубки',
        formula: 'S = P · H',
        substitution: `S = ${r2(perimeterM)} · ${args.columnHeightM} = ${r2(formworkAreaM2)} м²`,
        result: `${r2(formworkAreaM2)} м²`,
      },
      {
        title: 'Объём бетона колонны',
        formula: 'V = a · b · H',
        substitution: `V = ${args.sectionAMm}/1000 · ${args.sectionBMm}/1000 · ${args.columnHeightM} = ${r3(concreteM3)} м³`,
        result: `${r3(concreteM3)} м³`,
      },
      {
        title: 'Количество хомутов',
        formula: 'n = ⌊H·1000 / s⌋ + 1',
        substitution: `n = ⌊${args.columnHeightM * 1000} / ${args.clampStepMm}⌋ + 1 = ${clampCount} шт`,
        result: `${clampCount} шт`,
      },
    ],
  };
}
