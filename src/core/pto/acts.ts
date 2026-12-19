export type ActFormTemplateId =
  | 'aosr-344'
  | 'aosr-rd11'
  | 'aook-344'
  | 'aous-344'
  | 'geo-sp126'
  | 'input-sp48';

export interface ActTemplateMeta {
  id: ActFormTemplateId;
  shortName: string;
  fullTitle: string;
  normativeTitle: string;
  appendixLabel: string;
  defaultNormRef: string;
  quickWorkPresets: readonly string[];
}

export const ACT_TEMPLATE_CATALOG: readonly ActTemplateMeta[] = [
  {
    id: 'aosr-344',
    shortName: 'АОСР (№ 344/пр)',
    fullTitle: 'АКТ ОСВИДЕТЕЛЬСТВОВАНИЯ СКРЫТЫХ РАБОТ',
    normativeTitle: 'Приказ Минстроя России от 16.05.2023 № 344/пр',
    appendixLabel: 'Приложение № 3 к Приказу № 344/пр',
    defaultNormRef: 'СП 63.13330.2018, СП 70.13330.2012, СП 48.13330.2019',
    quickWorkPresets: [
      'Армирование монолитной фундаментной плиты / ростверка',
      'Устройство гидроизоляции и защитной стяжки',
      'Армирование монолитных стен, колонн и перекрытий',
      'Устройство антикоррозионной / огнезащитной окраски металлоконструкций',
      'Уплотнение грунта основания и подготовка щебёночной подушки',
    ],
  },
  {
    id: 'aosr-rd11',
    shortName: 'АОСР (РД-11-02-2006)',
    fullTitle: 'АКТ ОСВИДЕТЕЛЬСТВОВАНИЯ СКРЫТЫХ РАБОТ',
    normativeTitle: 'РД-11-02-2006 (Приказ Ростехнадзора от 26.12.2006 № 1128)',
    appendixLabel: 'Приложение № 3 к РД-11-02-2006',
    defaultNormRef: 'СП 70.13330.2012, СП 45.13330.2017, СП 48.13330.2019',
    quickWorkPresets: [
      'Обратная засыпка пазух котлована с послойным уплотнением',
      'Монтаж и сварка закладных деталей и арматурных выпусков',
      'Утепление наружных стен / цоколя и устройство пароизоляции',
    ],
  },
  {
    id: 'aook-344',
    shortName: 'АООК (ответств. констр.)',
    fullTitle: 'АКТ ОСВИДЕТЕЛЬСТВОВАНИЯ ОТВЕТСТВЕННЫХ КОНСТРУКЦИЙ',
    normativeTitle: 'Приказ Минстроя России № 344/пр / РД-11-02-2006',
    appendixLabel: 'Приложение № 4 (ответственные конструкции)',
    defaultNormRef: 'СП 63.13330.2018, СП 16.13330.2017, СП 70.13330.2012',
    quickWorkPresets: [
      'Монолитные железобетонные колонны и ядро жёсткости этажа',
      'Монтаж стальных несущих колонн, ферм и связей покрытия',
      'Монолитное перекрытие в пролёте с набором проектной прочности',
    ],
  },
  {
    id: 'aous-344',
    shortName: 'АОУС (участки сетей)',
    fullTitle: 'АКТ ОСВИДЕТЕЛЬСТВОВАНИЯ УЧАСТКОВ СЕТЕЙ ИНЖЕНЕРНО-ТЕХНИЧЕСКОГО ОБЕСПЕЧЕНИЯ',
    normativeTitle: 'Приказ Минстроя России № 344/пр / РД-11-02-2006',
    appendixLabel: 'Приложение № 5 (инженерные сети)',
    defaultNormRef: 'СП 129.13330, СП 31.13330, СП 32.13330, СП 60.13330',
    quickWorkPresets: [
      'Укладка участка наружного водопровода / канализации с гидравлическим испытанием',
      'Монтаж и опрессовка стояков отопления / теплоснабжения',
      'Прокладка кабельной линии в траншее с сигнальной лентой',
    ],
  },
  {
    id: 'geo-sp126',
    shortName: 'Акт геодезии (СП 126)',
    fullTitle: 'АКТ ОСВИДЕТЕЛЬСТВОВАНИЯ ГЕОДЕЗИЧЕСКОЙ РАЗБИВОЧНОЙ ОСНОВЫ И ВЫНОСА ОСЕЙ',
    normativeTitle: 'СП 126.13330.2017, СП 70.13330.2012, СП 48.13330.2019',
    appendixLabel: 'Форма по СП 126.13330 / СП 48.13330',
    defaultNormRef: 'СП 126.13330.2017 (Геодезические работы в строительстве)',
    quickWorkPresets: [
      'Приёмка знаков геодезической разбивочной основы (ГРО) и реперов',
      'Вынос и закрепление основных осей здания на обновке',
      'Исполнительная геодезическая съёмка планово-высотного положения колонн/перекрытия',
    ],
  },
  {
    id: 'input-sp48',
    shortName: 'Входной контроль (СП 48)',
    fullTitle: 'АКТ О РЕЗУЛЬТАТАХ ВХОДНОГО КОНТРОЛЯ ИЗДЕЛИЙ, МАТЕРИАЛОВ И КОНСТРУКЦИЙ',
    normativeTitle: 'СП 48.13330.2019, ГОСТ 24297-2013',
    appendixLabel: 'Входной контроль на строительной площадке',
    defaultNormRef: 'СП 48.13330.2019 п. 7.1, ГОСТ 24297-2013',
    quickWorkPresets: [
      'Входной контроль партии бетонной смеси / ЖБИ изделий по паспортам качества',
      'Входной контроль арматурного проката и металлоконструкций (сертификаты, геометрия)',
      'Входной контроль гидроизоляционных, теплоизоляционных и кладочных материалов',
    ],
  },
];

export function getActTemplateMeta(id: ActFormTemplateId): ActTemplateMeta {
  return ACT_TEMPLATE_CATALOG.find(t => t.id === id) ?? ACT_TEMPLATE_CATALOG[0];
}

export interface ProjectParticipantsTemplate {
  projectId: string;
  objectFullName: string;
  developerOrg: string;
  contractorOrg: string;
  subcontractorOrg: string;
  designerOrg: string;
  repDeveloper: string;
  repDeveloperBasis: string;
  repContractor: string;
  repContractorBasis: string;
  repContractorQuality: string;
  repContractorQualityBasis: string;
  repDesigner: string;
  repDesignerBasis: string;
  repSubcontractor: string;
  repSubcontractorBasis: string;
  updatedAt: string;
  revision: number;
}

export interface ExecutiveActRecord {
  id: string;
  projectId: string;
  elementId: string | null;
  templateId: ActFormTemplateId;
  actNumber: string;
  actDate: string;
  objectName: string;
  locationAxis: string;
  workDescription: string;
  projectDocsRef: string;
  materialsAndCerts: string;
  testingAndSurveys: string;
  startDate: string;
  endDate: string;
  normComplianceRef: string;
  nextWorkAllowed: string;
  attachmentsNote: string;
  copiesCount: number;
  developerOrg: string;
  contractorOrg: string;
  subcontractorOrg: string;
  designerOrg: string;
  repDeveloper: string;
  repDeveloperBasis: string;
  repContractor: string;
  repContractorBasis: string;
  repContractorQuality: string;
  repContractorQualityBasis: string;
  repDesigner: string;
  repDesignerBasis: string;
  repSubcontractor: string;
  repSubcontractorBasis: string;
  attachmentIds: string[];
  status: 'draft' | 'signed';
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export function validateExecutiveAct(act: ExecutiveActRecord): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!act.id?.trim() || !act.projectId?.trim()) errors.push('Укажите проект и идентификатор акта.');
  if (!act.actNumber?.trim()) errors.push('Укажите номер акта (например, № 1 или б/н).');
  if (!act.actDate?.trim()) errors.push('Укажите дату составления акта.');
  if (!act.workDescription?.trim()) errors.push('Заполните наименование освидетельствуемых работ / конструкций.');
  if (!Number.isInteger(act.copiesCount) || act.copiesCount < 1 || act.copiesCount > 20) {
    errors.push('Число экземпляров должно быть от 1 до 20.');
  }
  if (!Number.isInteger(act.revision) || act.revision < 1) errors.push('Некорректная ревизия акта.');
  return { valid: errors.length === 0, errors };
}

export function emptyParticipantsTemplate(projectId: string, objectFullName = ''): ProjectParticipantsTemplate {
  return {
    projectId,
    objectFullName,
    developerOrg: '',
    contractorOrg: '',
    subcontractorOrg: '',
    designerOrg: '',
    repDeveloper: '',
    repDeveloperBasis: '',
    repContractor: '',
    repContractorBasis: '',
    repContractorQuality: '',
    repContractorQualityBasis: '',
    repDesigner: '',
    repDesignerBasis: '',
    repSubcontractor: '',
    repSubcontractorBasis: '',
    updatedAt: new Date().toISOString(),
    revision: 1,
  };
}
